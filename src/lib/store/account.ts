// Signing in and out, the account and its passkeys, moving from the old address, and notifications.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as A from '../actions';
import * as api from '../account';
import { arrival, MOVED_TO, moveUrl, reachable } from '../move';
import { ApiError, cancelled, complete, passkeysAvailable, type Session, type SignedIn } from '../account';
import { requestNotifications } from '../alert';
import * as db from '../db';
import { hasNotifications, needsInstallForNotifications } from '../platform';
import { cancelPush, preparePush, unsubscribePush } from '../push';
import { addDays } from '../time';
import { SHARED_SETTINGS } from '../sync';
import { DEFAULT_SETTINGS } from '../types';
import type { Planner } from '../planner.svelte';

export const accountPart = {
  /** Run an account action: one at a time, with its error (if any) shown in the account sheet. */
  async accountAction(this: Planner, fn: () => Promise<void>): Promise<boolean> {
    if (this.accountBusy) return false;
    this.accountBusy = true;
    this.accountMsg = null;
    try {
      await fn();
      return true;
    } catch (e) {
      // Closing the browser's passkey prompt is an answer, not an error.
      if (!cancelled(e)) this.accountMsg = { err: true, t: e instanceof Error ? e.message : String(e) };
      if (e instanceof ApiError && e.status === 401 && this.session) await this.forgetSession();
      return false;
    } finally {
      this.accountBusy = false;
    }
  },

  signIn(this: Planner): Promise<boolean> {
    return this.accountAction(async () => this.signedIn(await api.signInWithPasskey()));
  },

  /**
   * Passkeys offered in the email field's suggestions: waits quietly until one is picked. A
   * prompt that's closed, or replaced by another, says nothing.
   */
  async passkeyFromAutofill(this: Planner): Promise<void> {
    if (this.session || !(await api.passkeyAutofill())) return;
    try {
      const r = await api.signInWithPasskey(true);
      if (this.session || this.accountBusy) return;
      this.accountBusy = true;
      try {
        await this.signedIn(r);
      } finally {
        this.accountBusy = false;
      }
    } catch (e) {
      if (!cancelled(e) && e instanceof ApiError && e.status) this.accountMsg = { err: true, t: e.message };
    }
  },

  /**
   * Email a code, to sign in or to make an account (the same either way). `human`: gets a
   * Turnstile token, where the server asks for one.
   */
  sendSignInCode(this: Planner, email: string, human?: () => Promise<string | undefined>): Promise<boolean> {
    return this.accountAction(async () => api.sendCode(email, undefined, human ? await human() : undefined));
  },

  signInWithCode(this: Planner, email: string, code: string): Promise<boolean> {
    return this.accountAction(async () => this.signedIn(await api.verifyCode(email, code)));
  },

  /**
   * Signed in on this device. A new account takes everything here. An existing one: a device
   * with nothing of its own just takes the account's plan; one with its own plan asks first.
   */
  async signedIn(this: Planner, r: SignedIn): Promise<void> {
    await this.flush();
    // Signing in where a sign-in is still syncing (a passkey on the sign-in page while asked
    // which plan to keep, say): stop it first. Otherwise what happens to this device's plan below
    // (wiped for another account, replaced by the account's) is recorded as changes to send, and
    // sent as deletions: on 23 Oct 2026 that wiped an account.
    this.sync.stop();
    const session: Session = { token: r.token, user: r.user, device: A.uid() };
    await db.clearSync();
    // Someone else's plan is on this device (they signed out): it goes, so it never reaches this
    // account. It's safe in theirs.
    const owner = await db.getMeta<string>('owner');
    if (owner && owner !== r.user.id) await this.wipeDevice();
    this.session = session;
    // A new account still gets the welcome's questions; an existing one already has its settings.
    if (!r.fresh && !this.settings.onboarded) this.setSettings({ onboarded: true });
    cancelPush(); // the account sends this device's notifications from now on
    if (!r.fresh && (await this.hasOwnPlan())) {
      const info = await api.accountInfo(r.token).catch(() => null);
      // Asked first; the sign-in is only kept once it's answered. Asked too when there was no
      // telling (no answer): merging this plan into one the account has can't be undone.
      if (!info || info.records) {
        this.joinAsk = true;
        return;
      }
      await db.markAll(this.hlc.now());
    }
    await this.keepSession(session);
    // A new account takes everything here; it goes up once it has a name (the next step).
    if (r.fresh) {
      await db.markAll(this.hlc.now());
      this.offerPasskey = passkeysAvailable();
    }
    await this.sync.start(session);
  },

  /**
   * Another account signs in where someone else's plan is: their days, repeating tasks, goals,
   * reviews, synced settings and Boardo cards go. What belongs to the device stays (theme,
   * sound, notifications, layouts).
   */
  async wipeDevice(this: Planner): Promise<void> {
    const shared = new Set<string>([...SHARED_SETTINGS, 'onboarded']);
    const kept = Object.fromEntries(Object.entries(this.settings).filter(([k]) => !shared.has(k)));
    this.dropPending();
    await db.replaceAll({ days: [], series: [], goals: [], reviews: [], settings: { ...DEFAULT_SETTINGS, ...kept } });
    await db.deleteMeta('shown').catch(() => {});
    await this.boardo.wipe();
    await this.reloadAll();
    this.post({ t: 'all' });
  },

  /**
   * Arrived from the app's old address with its device settings and, if signed in there, a
   * sign-in code. The code is used at once (it lasts two minutes), but the sign-in is only kept
   * once the person says it's theirs (`handoffAsk`). A device already signed in keeps its own;
   * if the code was for another account, it says so.
   */
  async arrive(this: Planner, came: NonNullable<ReturnType<typeof arrival>>): Promise<void> {
    const { notify, ...rest } = came.settings;
    this.setSettings(rest);
    // Notifications are allowed address by address: offered again here.
    if (notify) this.notifyPrompt = 'ask';
    const code = came.code;
    if (!code) return;
    await this.accountAction(async () => {
      const r = await api.finishHandoff(code);
      const mine = this.session;
      if (!mine) {
        this.handoffAsk = r;
        return;
      }
      await api.signOutRemote(r.token);
      if (mine.user.id !== r.user.id) {
        const t = `This device is signed in as ${mine.user.email ?? 'someone else'}. To use ${r.user.email ?? 'the other account'} here, sign out first.`;
        this.nudge = { text: t, at: Date.now(), quiet: true };
        this.say(t);
        throw new ApiError(409, t);
      }
    });
  },

  /** "Continue as …?" answered: keep the sign-in the old address handed over, or not. */
  async answerHandoff(this: Planner, keep: boolean): Promise<void> {
    const r = this.handoffAsk;
    if (!r) return;
    this.handoffAsk = null;
    if (!keep) {
      await api.signOutRemote(r.token);
      return;
    }
    // Arriving signed in: this device has seen the app before.
    await this.accountAction(async () => {
      this.setSettings({ onboarded: true });
      await this.signedIn(r);
    });
  },

  /**
   * The copy at the old address has handed over (a code is on its way to the new one): if
   * everything it had is on the account, its sign-in ends and its storage goes, so nothing that
   * still signs in, or holds the plan, stays at the old address. A copy whose changes didn't all
   * make it (an account not set up yet, records the account had no room for) keeps its storage,
   * and its sign-in ends anyway once the new address uses the code.
   */
  async leaveNothing(this: Planner, s: Session): Promise<void> {
    const pending = await db.getPending().catch(() => ({ unknown: true }));
    if (this.syncStatus !== 'live' || !(await this.sync.drained()) || Object.keys(pending).length) return;
    this.sync.stop();
    await api.signOutRemote(s.token, s.device);
    await db.destroy();
  },

  /**
   * The last build left at an old address (`MOVED_TO`): once everything changed here has reached
   * the account, go to the new address, taking this sign-in (a one-time code) and this device's
   * settings. Offline it waits, and says so.
   */
  async moveHome(this: Planner): Promise<void> {
    if (!MOVED_TO || this.moving === 'going') return;
    this.moving = 'saving';
    // The sign-in has to be loaded first, or this would leave without it.
    while (!this.started && !this.failed) await new Promise((r) => setTimeout(r, 100));
    const since = Date.now();
    for (;;) {
      const saved = await this.flush();
      const s = this.session;
      // An account not set up yet doesn't sync: it carries on at the new address as it is.
      const synced = !s || this.syncStatus === 'paused' || (await this.sync.drained());
      // Records the account won't take stay behind rather than keep everyone waiting.
      const stuck = this.syncStatus === 'live' && Date.now() - since > 30_000;
      // The new address has to answer from here before going there: a network's DNS can still
      // have it cached as missing for a while after it was made.
      const ready = saved && (synced || stuck);
      const there: boolean = ready ? await reachable() : false;
      if (ready && there) {
        try {
          const code = s ? (await api.startHandoff(s.token)).code : null;
          this.moving = 'going';
          if (s) await this.leaveNothing(s).catch(() => {});
          location.replace(moveUrl(code, this.settings));
          return;
        } catch (e) {
          // Signed out meanwhile: go anyway, to sign in there.
          if (e instanceof ApiError && e.status === 401) {
            this.moving = 'going';
            location.replace(moveUrl(null, this.settings));
            return;
          }
        }
      }
      // Offline, or online but the account's server or the new address can't be reached from here.
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const cut: boolean = this.syncStatus === 'offline' || (ready && !there);
      this.moving = offline ? 'offline' : cut ? 'unreachable' : 'saving';
      await new Promise((r) => setTimeout(r, 1000));
    }
  },

  /** Remember the sign-in on this device, for its other tabs and the next launch. */
  async keepSession(this: Planner, session: Session): Promise<void> {
    await db.putMeta('account', session);
    // Whose plan this device holds, so another account signing in here doesn't get it.
    await db.putMeta('owner', session.user.id);
    this.post({ t: 'account' });
  },

  /** Anything here worth keeping: a stored day with tasks on it, or a repeating task. */
  async hasOwnPlan(this: Planner): Promise<boolean> {
    const [days, series] = await Promise.all([db.getAllDays(), db.getAllSeries()]);
    return series.length > 0 || days.some((d) => d.items.length > 0);
  },

  /** The answer to joinAsk: use the account's plan here, or add this device's plan to it. */
  async joinAccount(this: Planner, keep: 'account' | 'both'): Promise<void> {
    const session = this.session;
    if (!session || !this.joinAsk) return;
    this.joinAsk = false;
    if (keep === 'account') {
      // This device's own days and repeating tasks go; its settings stay until the account's arrive.
      this.dropPending();
      await db.replaceAll({ days: [], series: [], settings: this.settings });
      await this.reloadAll();
      this.post({ t: 'all' });
    } else await db.markAll(this.hlc.now());
    await this.keepSession(session);
    this.accountMsg = { err: false, t: 'Signed in. Your plan now syncs with your other devices.' };
    await this.sync.start(session);
  },

  /** Not signing in after all (the join question was put aside). */
  async cancelJoin(this: Planner): Promise<void> {
    const s = this.session;
    if (!s || !this.joinAsk) return;
    await this.forgetSession();
    await api.signOutRemote(s.token, s.device);
  },

  /** Another tab signed in or out, or set the account up. */
  async loadSession(this: Planner): Promise<void> {
    const session = (await db.getMeta<Session>('account')) ?? null;
    if (session && session.token === this.session?.token) {
      const was = complete(this.session.user);
      this.session = session;
      if (!was && complete(session.user)) this.sync.resume();
      return;
    }
    if (session?.token === this.session?.token) return;
    this.sync.stop();
    // Signed out, or in as someone else, in another tab: what was open here is theirs no longer.
    this.sheet = null;
    this.confirm = null;
    this.session = session;
    if (session) await this.sync.start(session);
  },

  addPasskey(this: Planner): Promise<boolean> {
    const s = this.session;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      await api.addPasskey(s.token);
      this.offerPasskey = false;
      this.accountMsg = { err: false, t: 'Passkey added. Next time, sign in with it.' };
    });
  },

  removePasskey(this: Planner, id: string): Promise<boolean> {
    const s = this.session;
    this.confirm = null;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      await api.removePasskey(s.token, id);
      this.accountMsg = { err: false, t: 'Passkey removed.' };
    });
  },

  /** The account's name: asked for once it's made, and changeable after. */
  saveName(this: Planner, name: string): Promise<boolean> {
    const s = this.session;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      const r = await api.setName(s.token, name);
      const was = complete(s.user);
      await this.updateUser({ name: r.name });
      if ((!was || this.syncStatus === 'paused') && complete(this.session?.user)) this.setUp();
      else this.accountMsg = { err: false, t: 'Name saved.' };
    });
  },

  /** Ask to be shown it's you: has this sign-in done so just now? */
  async isProved(this: Planner): Promise<boolean> {
    const s = this.session;
    return !!s && (await api.isProved(s.token).catch(() => false));
  },

  /** Show it's you: with a passkey, or a code sent to the account's email. */
  prove(this: Planner, how: 'passkey' | 'send' | { code: string }): Promise<boolean> {
    const s = this.session;
    if (!s) return Promise.resolve(false);
    return this.accountAction(() =>
      how === 'passkey'
        ? api.proveWithPasskey(s.token)
        : how === 'send'
          ? api.sendProof(s.token)
          : api.proveWithCode(s.token, how.code),
    );
  },

  /** Email a code to add (or change) the account's email. */
  sendEmailCode(this: Planner, email: string): Promise<boolean> {
    const s = this.session;
    if (!s) return Promise.resolve(false);
    return this.accountAction(() => api.sendCode(email, s.token));
  },

  /**
   * Confirm the account's email with its code (and, for an account that has none, its name).
   * Changing it signs the account out on its other devices.
   */
  confirmEmail(this: Planner, email: string, code: string, name?: string): Promise<boolean> {
    const s = this.session;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      const was = complete(s.user);
      const before = s.user.email;
      const u = await api.verifyCode(email, code, s.token, name, s.device);
      await this.updateUser({ email: u.email, name: u.name });
      if ((!was || this.syncStatus === 'paused') && complete(this.session?.user)) this.setUp();
      else
        this.accountMsg = {
          err: false,
          t:
            before && before !== u.email
              ? 'Email saved. Your other devices were signed out: sign in there with the new email.'
              : 'Email saved.',
        };
    });
  },

  /** Sign the account out everywhere else: the other devices keep their copies but stop syncing. */
  signOutOthers(this: Planner): Promise<boolean> {
    const s = this.session;
    this.confirm = null;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      const { signedOut } = await api.signOutOthers(s.token, s.device);
      this.accountMsg = {
        err: false,
        t: signedOut
          ? `Signed out on ${signedOut === 1 ? 'one other device' : `${signedOut} other devices`}.`
          : 'No other device was signed in.',
      };
    });
  },

  /** The account now has a name and an email: sync picks up, with everything saved meanwhile. */
  setUp(this: Planner): void {
    this.accountMsg = { err: false, t: "You're all set. Your plan syncs with your other devices now." };
    this.sync.resume();
  },

  async updateUser(this: Planner, patch: Partial<Session['user']>): Promise<void> {
    if (!this.session) return;
    this.session = { ...this.session, user: { ...this.session.user, ...patch } };
    await db.putMeta('account', this.session);
    this.post({ t: 'account' });
  },

  /** The account's details (passkeys, email), fresh from the worker. */
  async accountDetails(this: Planner): Promise<api.AccountInfo | null> {
    const s = this.session;
    if (!s) return null;
    try {
      const info = await api.accountInfo(s.token);
      if (info.email !== s.user.email || info.name !== (s.user.name ?? null)) {
        const was = complete(s.user);
        await this.updateUser({ email: info.email, name: info.name });
        if (!was && complete(this.session?.user)) this.sync.resume();
      }
      return info;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401)
        await this.forgetSession('You were signed out on this device. Your plan is still here.');
      return null;
    }
  },

  /** Stop syncing on this device. The plan stays here, and on the account. */
  async signOut(this: Planner): Promise<void> {
    const s = this.session;
    this.confirm = null;
    if (!s) return;
    await this.flush();
    // Changes still on their way to the account get a few seconds to arrive first.
    for (let i = 0; i < 25 && this.syncStatus === 'live' && !(await this.sync.drained()); i++)
      await new Promise((r) => setTimeout(r, 200));
    await this.forgetSession('Signed out. This device keeps its copy of your plan.');
    await api.signOutRemote(s.token, s.device);
  },

  /** Delete the account and everything it holds. Each device keeps the copy it has. */
  deleteAccount(this: Planner): Promise<boolean> {
    const s = this.session;
    this.confirm = null;
    if (!s) return Promise.resolve(false);
    return this.accountAction(async () => {
      await api.deleteAccount(s.token);
      await this.forgetSession('Account deleted. This device keeps its copy of your plan.');
    });
  },

  async forgetSession(this: Planner, msg?: string): Promise<void> {
    this.sync.stop();
    this.boardo.stop();
    // The sign-in page comes up; signing in again starts on Today.
    this.openScreen({ type: 'today' });
    this.session = null;
    this.joinAsk = false;
    this.offerPasskey = false;
    this.pushScheduled = false;
    await db.clearSync();
    this.post({ t: 'account' });
    if (msg) {
      this.accountMsg = { err: false, t: msg };
      this.say(msg);
    }
  },

  /**
   * After a timer starts, suggest notifications unless they're on, refused, or snoozed. Only then:
   * until 1 Nov 2026 giving a task a fixed time asked too, which put the card on Week, Month and
   * other days before anything had started (the audit).
   */
  offerNotifications(this: Planner): void {
    const s = this.settings;
    if (s.notify || s.notifyAsk === 'never' || (s.notifyAskAfter && this.today < s.notifyAskAfter)) return;
    if (!hasNotifications() && !needsInstallForNotifications()) return;
    if (hasNotifications() && Notification.permission === 'denied') return;
    this.notifyPrompt = 'ask';
  },

  /** The three answers on the suggestion card. */
  async answerNotifyPrompt(this: Planner, a: 'on' | 'later' | 'never'): Promise<void> {
    if (a === 'on') {
      const ok = await this.enableNotifications();
      this.notifyPrompt = ok ? null : 'blocked';
      return;
    }
    this.notifyPrompt = null;
    if (a === 'later') this.setSettings({ notifyAskAfter: addDays(this.today, 1) });
    else this.setSettings({ notifyAsk: 'never', notify: false });
  },

  /** Ask the browser for permission (must run from a tap) and switch notifications on. */
  async enableNotifications(this: Planner): Promise<boolean> {
    const perm = await requestNotifications();
    if (perm !== 'granted') {
      this.setSettings({ notify: false });
      return false;
    }
    this.setSettings({ notify: true, notifyAskAfter: null });
    await preparePush();
    this.say('Notifications on');
    return true;
  },

  disableNotifications(this: Planner): void {
    // Turning them off in Settings is a clear answer: don't suggest them again.
    this.setSettings({ notify: false, notifyAsk: 'never' });
    void unsubscribePush();
    this.say('Notifications off');
  },
};

export type AccountPart = typeof accountPart;
