// App state and every user action. Days are immutable values: each action computes a new Day
// with the pure functions in actions.ts, then `commit` swaps it in and queues a write.

import * as A from './actions';
import * as api from './account';
import { arrival } from './move';
import { API, complete, type Session, type SignedIn } from './account';
import { chime, notifyHidden, unlockOnFirstGesture, vibrate } from './alert';
import { diff, Hlc, merge, type Paths, stamp, timerOf, toPaths } from '../../shared/lww';
import { Boardo, type BoardoOp, cardsFor } from './boardo.svelte';
import * as db from './db';
import { cancelPush, preparePush, pushEndpoint, schedulePush } from './push';
import { quarterOf } from './goals';
import { type DueReview, dueQuarterly, dueWeekly } from './review';
import { type HeadsUp, pushPlan } from './reminders';
import { materialize } from './repeat';
import { isActive, isPartial, schedule, worked } from './schedule';
import {
  addDays,
  atMinutes,
  addMonths,
  dayDiff,
  keyDate,
  minutesInto,
  monthGrid,
  mondayOf,
  shortDate,
  todayKey,
} from './time';
import { Sync, type SyncStatus } from './sync';
import { activeDayKey } from './today';
import { newBuildOut, reloadToUpdate } from './update';
import type { Day, Goal, Item, List, Review, Series, Settings } from './types';
import { DEFAULT_SETTINGS, isDayKey, SOMEDAY, untimed, withMine } from './types';
import {
  type Celebration,
  type Screen,
  type Sheet,
  type ConfirmType,
  type Confirm,
  type Resched,
  type Drag,
  CONFIRM_MS,
  UNTIMED_CONFIRMS,
  NUDGE_MS,
  UP_NEXT_MS,
  SAVE_DELAY,
  UPDATE_ON_RETURN_MS,
  UPDATE_EVERY_MS,
  RECENT_DAYS,
  VIEW_KEY,
  type View,
  readView,
  type Msg,
  ALERTS_EVERY_MS,
  readThemeMirror,
  PAST_DAYS,
  stored,
  leftAtEnd,
} from './store/base';
import { alertsPart, type AlertsPart } from './store/alerts';
import { boardoPart, type BoardoPart } from './store/boardo';
import { savingPart, type SavingPart } from './store/saving';
import { timersPart, type TimersPart } from './store/timers';
import { tasksPart, type TasksPart } from './store/tasks';
import { dataPart, type DataPart } from './store/data';
import { goalsPart, type GoalsPart } from './store/goals';
import { accountPart, type AccountPart } from './store/account';
import { LIST_FILTER_KEY, listsPart, type ListsPart } from './store/lists';

export * from './store/base';

function readFilter(): string | null {
  try {
    return localStorage.getItem(LIST_FILTER_KEY);
  } catch {
    return null;
  }
}

// The store is one class, its methods kept in files by subject (store/*.ts).
export interface Planner {
  listOf: ListsPart['listOf'];
  defaultList: ListsPart['defaultList'];
  saveList: ListsPart['saveList'];
  addList: ListsPart['addList'];
  editList: ListsPart['editList'];
  moveList: ListsPart['moveList'];
  removeList: ListsPart['removeList'];
  relist: ListsPart['relist'];
  setListFilter: ListsPart['setListFilter'];
  showsInFilter: ListsPart['showsInFilter'];
  alerts: AlertsPart['alerts'];
  endReminder: AlertsPart['endReminder'];
  reviewReminder: AlertsPart['reviewReminder'];
  habitReminders: AlertsPart['habitReminders'];
  habitRemindersOn: AlertsPart['habitRemindersOn'];
  headsUps: AlertsPart['headsUps'];
  planOf: AlertsPart['planOf'];
  headsUpNote: AlertsPart['headsUpNote'];
  dismissHeadsUp: AlertsPart['dismissHeadsUp'];
  openInBoardo: BoardoPart['openInBoardo'];
  followBoardo: BoardoPart['followBoardo'];
  startCard: BoardoPart['startCard'];
  markCardDone: BoardoPart['markCardDone'];
  setAside: BoardoPart['setAside'];
  flush: SavingPart['flush'];
  dropPending: SavingPart['dropPending'];
  saveRecord: SavingPart['saveRecord'];
  shareHabitsPlace: SavingPart['shareHabitsPlace'];
  saveFailed: SavingPart['saveFailed'];
  post: SavingPart['post'];
  onMessage: SavingPart['onMessage'];
  settleTimers: SavingPart['settleTimers'];
  fromAccount: SavingPart['fromAccount'];
  setCatchingUp: SavingPart['setCatchingUp'];
  whenCurrent: SavingPart['whenCurrent'];
  whenTaskCurrent: SavingPart['whenTaskCurrent'];
  runHeld: SavingPart['runHeld'];
  fillSeriesOrder: SavingPart['fillSeriesOrder'];
  rebuildUnstored: SavingPart['rebuildUnstored'];
  reloadAll: SavingPart['reloadAll'];
  askToStartDay: TimersPart['askToStartDay'];
  sayLocked: TimersPart['sayLocked'];
  startDay: TimersPart['startDay'];
  endDay: TimersPart['endDay'];
  endLeftDay: TimersPart['endLeftDay'];
  reopenDay: TimersPart['reopenDay'];
  toggleCheck: TimersPart['toggleCheck'];
  tapHabit: TimersPart['tapHabit'];
  setHabitProgress: TimersPart['setHabitProgress'];
  habitSaid: TimersPart['habitSaid'];
  completeOnboarding: TimersPart['completeOnboarding'];
  startItem: TimersPart['startItem'];
  opening: TimersPart['opening'];
  followNow: TimersPart['followNow'];
  finishElsewhere: TimersPart['finishElsewhere'];
  pause: TimersPart['pause'];
  resume: TimersPart['resume'];
  finish: TimersPart['finish'];
  done: TimersPart['done'];
  timeUpAt: TimersPart['timeUpAt'];
  finishedNow: TimersPart['finishedNow'];
  stillGoing: TimersPart['stillGoing'];
  finishAt: TimersPart['finishAt'];
  timeBounds: TimersPart['timeBounds'];
  retime: TimersPart['retime'];
  markDone: TimersPart['markDone'];
  markDoneNow: TimersPart['markDoneNow'];
  reopen: TimersPart['reopen'];
  skip: TimersPart['skip'];
  limitedSeries: TimersPart['limitedSeries'];
  skipLimited: TimersPart['skipLimited'];
  repeatCount: TimersPart['repeatCount'];
  usual: TimersPart['usual'];
  restore: TimersPart['restore'];
  postpone: TimersPart['postpone'];
  openResched: TimersPart['openResched'];
  reschedNow: TimersPart['reschedNow'];
  reschedLater: TimersPart['reschedLater'];
  moveToDay: TimersPart['moveToDay'];
  addTask: TasksPart['addTask'];
  addOnDay: TasksPart['addOnDay'];
  planSomeday: TasksPart['planSomeday'];
  edit: TasksPart['edit'];
  saveTask: TasksPart['saveTask'];
  setKind: TasksPart['setKind'];
  move: TasksPart['move'];
  placeOf: TasksPart['placeOf'];
  remove: TasksPart['remove'];
  removeWithLater: TasksPart['removeWithLater'];
  toggleSub: TasksPart['toggleSub'];
  addSubs: TasksPart['addSubs'];
  setSubs: TasksPart['setSubs'];
  setRepeat: TasksPart['setRepeat'];
  stopRepeating: TasksPart['stopRepeating'];
  queueSeriesSync: TasksPart['queueSeriesSync'];
  cancelSeriesSync: TasksPart['cancelSeriesSync'];
  syncSeries: TasksPart['syncSeries'];
  propagate: TasksPart['propagate'];
  laterDays: TasksPart['laterDays'];
  openDays: TasksPart['openDays'];
  unstartedFrom: TasksPart['unstartedFrom'];
  reorderQuestion: TasksPart['reorderQuestion'];
  reorderLaterDays: TasksPart['reorderLaterDays'];
  dragMove: TasksPart['dragMove'];
  commitDrag: TasksPart['commitDrag'];
  saveHours: TasksPart['saveHours'];
  dayStartBounds: TasksPart['dayStartBounds'];
  clearDay: TasksPart['clearDay'];
  loadSample: TasksPart['loadSample'];
  setSettings: DataPart['setSettings'];
  exportData: DataPart['exportData'];
  importFile: DataPart['importFile'];
  snapshots: DataPart['snapshots'];
  bringBack: DataPart['bringBack'];
  takeAccounts: DataPart['takeAccounts'];
  eraseAll: DataPart['eraseAll'];
  saveGoal: GoalsPart['saveGoal'];
  addGoal: GoalsPart['addGoal'];
  editGoal: GoalsPart['editGoal'];
  toggleMilestone: GoalsPart['toggleMilestone'];
  removeGoal: GoalsPart['removeGoal'];
  carryGoal: GoalsPart['carryGoal'];
  progressOf: GoalsPart['progressOf'];
  numbersFor: GoalsPart['numbersFor'];
  thisWeek: GoalsPart['thisWeek'];
  goalsFor: GoalsPart['goalsFor'];
  finishReview: GoalsPart['finishReview'];
  skipReview: GoalsPart['skipReview'];
  saveReview: GoalsPart['saveReview'];
  accountAction: AccountPart['accountAction'];
  signIn: AccountPart['signIn'];
  passkeyFromAutofill: AccountPart['passkeyFromAutofill'];
  sendSignInCode: AccountPart['sendSignInCode'];
  signInWithCode: AccountPart['signInWithCode'];
  signedIn: AccountPart['signedIn'];
  wipeDevice: AccountPart['wipeDevice'];
  arrive: AccountPart['arrive'];
  answerHandoff: AccountPart['answerHandoff'];
  leaveNothing: AccountPart['leaveNothing'];
  moveHome: AccountPart['moveHome'];
  keepSession: AccountPart['keepSession'];
  hasOwnPlan: AccountPart['hasOwnPlan'];
  joinAccount: AccountPart['joinAccount'];
  cancelJoin: AccountPart['cancelJoin'];
  loadSession: AccountPart['loadSession'];
  addPasskey: AccountPart['addPasskey'];
  removePasskey: AccountPart['removePasskey'];
  saveName: AccountPart['saveName'];
  isProved: AccountPart['isProved'];
  prove: AccountPart['prove'];
  sendEmailCode: AccountPart['sendEmailCode'];
  confirmEmail: AccountPart['confirmEmail'];
  signOutOthers: AccountPart['signOutOthers'];
  setUp: AccountPart['setUp'];
  updateUser: AccountPart['updateUser'];
  accountDetails: AccountPart['accountDetails'];
  signOut: AccountPart['signOut'];
  deleteAccount: AccountPart['deleteAccount'];
  forgetSession: AccountPart['forgetSession'];
  offerNotifications: AccountPart['offerNotifications'];
  answerNotifyPrompt: AccountPart['answerNotifyPrompt'];
  enableNotifications: AccountPart['enableNotifications'];
  disableNotifications: AccountPart['disableNotifications'];
}
export class Planner {
  ready = $state(false);
  failed = $state<string | null>(null);
  settings = $state.raw<Settings>({ ...DEFAULT_SETTINGS, themePref: readThemeMirror() });
  series = $state.raw<Series[]>([]);
  days = $state.raw<Record<string, Day>>({});
  /** Stored days before the ones loaded for the screen: for habit streaks and history. */
  past = $state.raw<Record<string, Day>>({});
  goals = $state.raw<Goal[]>([]);
  reviews = $state.raw<Review[]>([]);
  /** The person's lists as stored; `allLists` has My tasks among them, in order. */
  lists = $state.raw<List[]>([]);
  allLists = $derived(withMine(this.lists));
  /** Today shows only this list's tasks (null: all). Kept on this device. */
  listFilter = $state<string | null>(readFilter());
  today = $state(todayKey());
  /** The day on screen; in the week and month views, the day they're anchored on. */
  viewKey = $state(todayKey());
  view = $state<View>(readView());
  weekOff = $state(0);
  clock = $state(Date.now());

  sheet = $state<Sheet | null>(null);
  screen = $state<Screen>({ type: 'today' });
  /** Where Settings goes back to. */
  private screenBefore: Screen = { type: 'today' };
  confirm = $state<Confirm | null>(null);
  resched = $state<Resched | null>(null);
  drag = $state<Drag | null>(null);
  hover = $state<string | null>(null);
  announce = $state('');
  importMsg = $state<{ err: boolean; t: string } | null>(null);
  /** The "get notified?" card, offered when a timer starts or a task gets a fixed time. */
  notifyPrompt = $state<'ask' | 'blocked' | null>(null);
  /** Heads-ups closed from the banner. */
  dismissedHeadsUps = $state.raw<string[]>([]);
  /** Signed in on this device: the plan syncs with the account. */
  session = $state.raw<Session | null>(null);
  syncStatus = $state<SyncStatus>('off');
  /** Just signed in on a device with its own plan: keep the account's, or add this one to it? */
  joinAsk = $state(false);
  /** A sign-in or account action is under way (buttons wait). */
  accountBusy = $state(false);
  /** The outcome of the last account action, to show in the account sheet. */
  accountMsg = $state<{ err: boolean; t: string } | null>(null);
  /** Just made an account here: offer a passkey for signing in next time. */
  offerPasskey = $state(false);
  /**
   * Arrived from the app's old address with a sign-in: asked "Continue as …?" before it's kept,
   * so a link made by someone else can't sign this device in to their account.
   */
  handoffAsk = $state.raw<SignedIn | null>(null);
  /** Signed in, but the account has no name or email yet, so it doesn't sync until it has. */
  get needsSetup(): boolean {
    return !!this.session && (this.syncStatus === 'paused' || !complete(this.session.user));
  }
  /**
   * The sign-in page instead of the app: there's no account on this device yet, or signing in
   * isn't finished (a name, which plan to keep, the passkey offer). Builds without the worker
   * (local development) have no accounts and go straight to the app.
   */
  get signInFirst(): boolean {
    if (!this.ready || !api.accountsAvailable()) return false;
    return !this.session || this.joinAsk || this.needsSetup || this.offerPasskey;
  }
  /** Something is typed on the sign-in page: a new build waits until signing in is done. */
  holdUpdates = false;
  /** When Today's plan last followed the now line (followNow()). */
  followedAt = 0;
  /** The last build at an old address, handing this copy over (moveHome()). */
  moving = $state<'saving' | 'offline' | 'unreachable' | 'going' | null>(null);
  /** init() has loaded the device's plan and sign-in. */
  started = false;
  /** Saving on this device is failing: 'full' (out of storage) or 'failed'. Cleared by a save that works. */
  saveError = $state<'full' | 'failed' | null>(null);
  saveTries = 0;
  /** The account sends this device's alerts (signed in and syncing). */
  private get accountAlerts(): boolean {
    return !!this.session && this.syncStatus !== 'paused';
  }

  day: Day = $derived(this.days[this.viewKey] ?? this.blankDay(this.viewKey));
  /** Tasks with no day yet, kept as a day of their own (SOMEDAY). */
  somedayDay: Day = $derived(this.days[SOMEDAY] ?? this.blankDay(SOMEDAY));
  someday = $derived(this.somedayDay.items);
  isToday = $derived(this.viewKey === this.today);
  /** The link to Boardo: project cards assigned to me, and the time I work on them. */
  boardo = new Boardo(
    db,
    (m) => this.say(m),
    () => this.session?.token ?? null,
    (askedAt) => this.followBoardo(askedAt),
  );
  /** Project cards from Boardo on the day on screen still to work on: they need the day started too. */
  private projectsToStart = $derived(
    this.boardo.connected &&
      this.boardo.boards > 0 &&
      cardsFor(this.viewKey, this.boardo.cards, this.today).some((r) => !r.ticked),
  );
  /** Ticking a check or starting a timer waits for Start my day. Earlier days are history and never wait. */
  waiting = $derived(this.day.dayStarted == null && this.viewKey >= this.today);
  /** An ended day is a record: it can be looked at but not changed (Today's can be reopened). */
  locked = $derived(this.day.dayEnded != null);
  /** Why an ended day can't be changed, and what to do about it. */
  lockedText = $derived(
    this.isToday
      ? 'This day has ended. Reopen it at the bottom of the day to make changes.'
      : 'This day has ended, so it stays as it was.',
  );
  /**
   * Shown after tapping a check or a Start button before the day has started (Start my day
   * answers it). `quiet`: a message only, without calling out the Start my day button.
   */
  /** A short message above the bottom bar; `undo` adds an Undo button to it (a habit tap). */
  nudge = $state<{
    text: string;
    at: number;
    quiet?: boolean;
    undo?: () => void;
    /** The button's word, when it isn't Undo. */
    label?: string;
    /** A second button. */
    also?: { label: string; on: () => void };
    /** How long it stays, when not NUDGE_MS. */
    ms?: number;
  } | null>(null);
  /**
   * Signed in, and not caught up with the account since opening or coming back after a while:
   * the plan on screen may be out of date, so timer taps wait (whenCurrent()). On 25 Oct 2026 a
   * phone opened 40 minutes out of date showed a task finished on the laptop as still running,
   * and Done tapped on it logged 41 minutes for it.
   */
  catchingUp = $state(false);
  held: { title: string; sig: () => string; was: string; run: () => void } | null = null;
  catchUpTimer: ReturnType<typeof setTimeout> | null = null;
  /** Records from the account being loaded into the store (fromAccount). */
  landing: Promise<void> = Promise.resolve();
  /** Now, in minutes since midnight of the viewed day. */
  n = $derived(minutesInto(this.viewKey, this.clock));
  /**
   * The clock to the minute, for what doesn't need the seconds (calendars, habit history, review
   * numbers): reading it, rather than `clock`, recomputes once a minute instead of 4 times a second.
   */
  minute = $derived(Math.floor(this.clock / 60_000) * 60_000);
  /**
   * The viewed day as the plan sees it. With a flexible start, today's plan (until the day is
   * started) runs from now for the usual day length.
   */
  planDay: Day = $derived(this.planOf(this.day));
  sch = $derived(schedule(this.planDay, this.n));
  /** Clock times on the plan: always on other days; on Today as the setting says. */
  timesShown = $derived(
    !this.isToday ||
      this.settings.showTimes === 'always' ||
      (this.settings.showTimes === 'started' && this.day.dayStarted != null),
  );
  /** Today still waits for Start my day (anything left to do but buffers, checks included). */
  startPending = $derived(
    this.isToday &&
      this.day.dayStarted == null &&
      (this.day.items.some((i) => i.status === 'todo' && i.kind !== 'buffer') || this.projectsToStart),
  );
  /** First visit: show the welcome until it's been completed or skipped. */
  showWelcome = $derived(this.ready && !this.settings.onboarded);
  celebrate = $state<Celebration | null>(null);
  /** After one is done: what to start next (NowBar.svelte), for a while. */
  upNext = $state<{ id: string; at: number } | null>(null);
  /** Being read: the armed confirm, and the message, don't time out meanwhile. */
  holdConfirm = false;
  holdNudge = false;
  /** When it was last being read (its `at` stays: a new one calls out Start my day again). */
  private nudgeRead = 0;
  /** The + was tapped on Goals: Goals opens a new goal (counts up, so each tap is heard). */
  goalAsked = $state(0);
  active = $derived(this.day.items.find(isActive) ?? null);
  /** A timer running or paused on a day other than the one on screen (e.g. left on last night). */
  elsewhere = $derived.by(() => this.activeOn((k) => k !== this.viewKey));
  /** A timer anywhere: on Habits, Goals, Review and Settings the plan isn't in sight at all. */
  activeAnywhere = $derived.by(() => this.activeOn(() => true));
  private activeOn(which: (key: string) => boolean): { key: string; it: Item } | null {
    for (const d of Object.values(this.days)) {
      if (!which(d.key)) continue;
      const it = d.items.find(isActive);
      if (it) return { key: d.key, it };
    }
    return null;
  }
  /**
   * The last day started before Today, if nobody ended it and it has something to decide about:
   * a timer left running, or tasks not done. Today asks about it (UnfinishedDay.svelte).
   */
  leftDay: Day | null = $derived.by(() => {
    if (this.catchingUp) return null;
    const last = Object.values(this.days)
      .filter((d) => isDayKey(d.key) && d.key < this.today && d.dayStarted != null)
      .sort((a, b) => (a.key < b.key ? 1 : -1))[0];
    if (!last || last.dayEnded != null || dayDiff(last.key, this.today) > RECENT_DAYS) return null;
    return last.items.some((i) => isActive(i) || leftAtEnd(i)) ? last : null;
  });
  /** The fixed-time task whose heads-up is due, until it starts (Today or the day after). */
  comingUp: HeadsUp | null = $derived.by(() => {
    const now = this.clock;
    return (
      this.headsUps().find(
        (h) => h.at <= now && now < h.startsAt && !this.dismissedHeadsUps.includes(h.tag + h.startsAt),
      ) ?? null
    );
  });
  weekKeys = $derived.by(() => {
    const mon = addDays(mondayOf(this.today), this.weekOff * 7);
    return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  });

  stored = new Set<string>();
  pending = new Set<string>();
  /** What was done to days not saved yet (saves wait a moment), by key, as changes with clocks. */
  unsent = new Map<string, Paths>();
  /** The clock changes made here are stamped with (shared/lww.ts). */
  hlc = new Hlc(A.uid());
  saveTimer: ReturnType<typeof setTimeout> | null = null;
  seriesTimers = new Map<string, ReturnType<typeof setTimeout>>();
  alerted = new Set<string>();
  bc: BroadcastChannel | null = null;
  private iv: ReturnType<typeof setInterval> | null = null;
  private nav = 0;
  pushScheduled = false;
  /** Heads-ups due after this moment still need their chime (earlier ones had it, or were missed). */
  private remindFrom = Date.now();
  private updateCheckedAt = Date.now();
  /** A newer build is out: reload for it at the next quiet moment. */
  private updateReady = false;
  private reloading = false;
  private alertsCheckedAt = 0;
  sync = new Sync(API, {
    flush: async () => void (await this.flush()),
    changed: (ids) => this.fromAccount(ids),
    status: (st) => {
      this.syncStatus = st;
      // Can't catch up (offline, or the account isn't set up): what's here is all there is.
      if (st === 'offline' || st === 'paused' || st === 'off') this.setCatchingUp(false);
      // Connected to the account: Boardo's cards come through it.
      if (st === 'live') void this.boardo.online();
    },
    boardo: () => this.boardo.nudge(),
    current: (v) => this.setCatchingUp(!v),
    signedOut: () => void this.forgetSession('You were signed out on this device. Your plan is still here.'),
    alerts: () => pushPlan(this.alerts(), Date.now()),
    endpoint: () => (this.settings.notify ? pushEndpoint() : null),
    clock: () => this.hlc.now(),
    see: (c) => this.hlc.see(c),
    time: (ms) => this.hlc.sync(ms),
  });

  // ---------- lifecycle ----------

  async init(): Promise<void> {
    try {
      const [s, series, goals, reviews, lists] = await Promise.all([
        db.getSettings(),
        db.getAllSeries(),
        db.getGoals(),
        db.getReviews(),
        db.getLists(),
      ]);
      const seen = await db.latestClock().catch(() => undefined);
      if (seen) this.hlc.see(seen);
      this.goals = goals;
      this.reviews = reviews;
      this.lists = lists;
      this.settings = s ? stored(s) : { ...DEFAULT_SETTINGS, themePref: this.settings.themePref };
      this.series = series;
      // Yesterday has to be loaded first: if it's still going, it's Today.
      await this.loadRecent();
      await this.loadPast();
      this.today = activeDayKey(todayKey(), this.days, Date.now());
      this.viewKey = this.today;
      await this.ensureDay(this.today);
      await this.ensureDay(SOMEDAY);
      await this.fillSeriesOrder();
      await this.loadWeek();
      await this.ensureDay(addDays(this.today, 1)); // for heads-ups past midnight
      if (this.view === 'month') await this.loadMonth();
      if (!s && (this.stored.size || series.length)) this.setSettings({ onboarded: true });
      // Anything already over time when the page loads has had its alert.
      this.rungAlready();
      this.remindFrom = this.updateCheckedAt = Date.now();
      // The sign-in before the app shows, or a signed-in device would show the sign-in page first.
      this.session = (await db.getMeta<Session>('account').catch(() => undefined)) ?? null;
      // Once the sign-in is known, so that what it changes is sent.
      for (const k of [...this.stored]) await this.settleTimers(k);
      this.ready = true;
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
      return;
    }
    this.iv = setInterval(() => this.tick(), 250);
    // The app opens from the service worker's cache: ask straight away whether there's a newer
    // build, and take it now if nothing is under way (otherwise at the next quiet moment).
    this.settleUntil = Date.now() + 60_000;
    void this.checkForUpdate(true);
    const session = this.session;
    if (session) {
      // Signed in before devices noted whose plan they hold: it's this account's.
      await this.shareHabitsPlace();
      if (!(await db.getMeta('owner').catch(() => null))) void db.putMeta('owner', session.user.id);
      void this.boardo.load();
      void this.sync.start(session);
    }
    // Arrived from the app's old address: this device's settings, and its sign-in (move.ts).
    const came = arrival();
    if (came) void this.arrive(came);
    this.started = true;
    try {
      this.bc = new BroadcastChannel('elastic-day');
      this.bc.onmessage = (e) => void this.onMessage(e.data as Msg);
    } catch {
      /* no cross-tab sync */
    }
    if (typeof document === 'undefined') return;
    // After a reload a timer may already be running; the chime needs one user gesture first.
    unlockOnFirstGesture();
    // A push booked before the app was last closed isn't wanted while it's open (going into the
    // background books a fresh one), and could ring for a timer that has since changed.
    if (this.settings.notify) void preparePush().then((ok) => ok && !document.hidden && cancelPush());
    addEventListener('pagehide', () => void this.flush());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.onHidden() : this.onVisible()));
  }

  /**
   * Going into the background: save, and have the push worker ring at time's up and before
   * fixed times. What each push should say is stored for the service worker.
   */
  /** Timers already over time count as having rung (a push said so, or the moment has gone). */
  private rungAlready(): void {
    for (const d of Object.values(this.days))
      for (const it of d.items) if (isActive(it) && worked(it, minutesInto(d.key)) >= it.min) this.alerted.add(it.id);
  }

  /** When the page last went out of sight. */
  private hiddenAt = 0;

  private onHidden(): void {
    this.hiddenAt = Date.now();
    // A drag whose finger-up never came, or a reschedule panel left open, would otherwise keep
    // the plan from following the now line and a new build from loading, for good.
    this.drag = null;
    this.resched = null;
    this.updateIfQuiet();
    const unsaved = [...this.unsent].map(([key, paths]) => ({ kind: 'day' as const, key, paths }));
    void this.flush();
    // Signed in, the account sends the alerts, to every device of the account.
    this.sync.setVisible(false, unsaved);
    if (!this.settings.notify) return;
    const plan = pushPlan(this.alerts(), Date.now());
    // Signed in, the service worker asks the account what to show, and falls back on this.
    void db.putAlerts(plan).catch(() => {});
    // Signed in to an account that isn't set up yet, this device books its own, as signed out.
    if (this.accountAlerts) this.pushScheduled = !!pushEndpoint() && plan.length > 0;
    else this.pushScheduled = schedulePush(plan.map((g) => g.at));
  }

  /** Until when the app has only just opened or come back: the moment to take a new build. */
  private settleUntil = 0;

  private onVisible(): void {
    this.settleUntil = Date.now() + 60_000;
    this.sync.setVisible(true);
    // Sound may need another tap to come back after the background (iOS).
    unlockOnFirstGesture();
    if (this.pushScheduled && !this.accountAlerts) cancelPush();
    // Back after a while: what came due meanwhile came as a notification (booked here, or sent by
    // the account), or its moment has gone. Either way it doesn't chime now, all at once.
    if (this.pushScheduled || (this.accountAlerts && this.settings.notify) || Date.now() - this.hiddenAt > 120_000) {
      this.remindFrom = Date.now();
      this.rungAlready();
    }
    this.pushScheduled = false;
    this.tick();
    // Back in the app: the moment to pick up a newer build, before anything is under way.
    if (this.updateReady) this.updateIfQuiet();
    else if (Date.now() - this.updateCheckedAt > UPDATE_ON_RETURN_MS) void this.checkForUpdate(true);
  }

  /**
   * Ask the server whether a newer build is out. Reload for it straight away when the app has
   * just come back or is out of sight; otherwise (open and in use) at the next of those moments.
   */
  private async checkForUpdate(returning: boolean): Promise<void> {
    this.updateCheckedAt = Date.now();
    this.updateReady ||= await newBuildOut();
    if (returning || (typeof document !== 'undefined' && document.hidden)) this.updateIfQuiet();
  }

  /**
   * Pull to refresh: save, then (signed in) catch up with the account and send what's waiting,
   * fetch Boardo's cards and look for a new build, and say how it went. Signed out, the plan is
   * read again from this device. Nothing reloads the page (a reload can hang on a bad network).
   */
  async refresh(): Promise<void> {
    if (!(await this.flush())) return;
    this.settleUntil = Date.now() + 60_000;
    void this.checkForUpdate(true);
    if (!this.session) {
      await this.reloadAll();
      return this.say('Refreshed');
    }
    this.boardo.nudge();
    if (await this.sync.syncNow()) return this.say('Up to date');
    const text = "Can't reach your account right now. Your changes are saved here and go when it's back.";
    this.nudge = { text, at: Date.now() };
    this.say(text);
  }

  /** Save and reload for a newer build, unless a sheet, drag, question or celebration is up. */
  private updateIfQuiet(): void {
    if (!this.updateReady || this.reloading) return;
    if (this.sheet || this.drag || this.confirm || this.resched || this.celebrate || this.showWelcome) return;
    if (this.screen.type === 'settings') return;
    if (this.signInFirst && (this.holdUpdates || this.session || this.handoffAsk)) return;
    this.reloading = true;
    // Only once everything is saved: a reload would lose what isn't.
    void this.flush().then((ok) => {
      // Still here a while after reloading (iOS can drop the navigation of a page it freezes): let a
      // later moment try again.
      if (ok)
        return reloadToUpdate().then((went) => {
          if (went === false) {
            this.reloading = false;
            // Still arriving (its service worker is storing it): just after opening or coming
            // back, look again shortly; otherwise at the next quiet moment.
            if (Date.now() < this.settleUntil) setTimeout(() => this.updateIfQuiet(), 3000);
          } else setTimeout(() => (this.reloading = false), 20_000);
        });
      this.reloading = false;
    });
  }

  destroy(): void {
    if (this.iv) clearInterval(this.iv);
    // Nothing more from this store: pending saves would land in whatever database comes next.
    if (this.saveTimer) clearTimeout(this.saveTimer);
    for (const t of this.seriesTimers.values()) clearTimeout(t);
    this.bc?.close();
    this.sync.stop();
    this.boardo.destroy();
  }

  tick(): void {
    this.clock = Date.now();
    const tk = activeDayKey(todayKey(), this.days, this.clock);
    if (tk !== this.today) this.rollover(tk);
    // Clearing a day waits for an answer; the other confirms give up after a while.
    // Not while the pointer or keyboard is on it: they start over once that leaves.
    if (this.confirm && this.holdConfirm) this.confirm.at = Date.now();
    if (this.holdNudge) this.nudgeRead = Date.now();
    if (this.confirm && !UNTIMED_CONFIRMS.includes(this.confirm.type) && Date.now() - this.confirm.at > CONFIRM_MS) {
      this.confirm = null;
      this.say('Cancelled, nothing changed');
    }
    if (this.nudge && Date.now() - Math.max(this.nudge.at, this.nudgeRead) > (this.nudge.ms ?? NUDGE_MS))
      this.nudge = null;
    if (this.upNext && Date.now() - this.upNext.at > UP_NEXT_MS) this.upNext = null;
    if (this.clock - this.followedAt >= 1000) this.followNow();
    if (Date.now() - this.updateCheckedAt > UPDATE_EVERY_MS) void this.checkForUpdate(false);
    if (this.accountAlerts && this.clock - this.alertsCheckedAt > ALERTS_EVERY_MS) {
      this.alertsCheckedAt = this.clock;
      this.sync.alertsChanged();
    }
    for (const d of Object.values(this.days)) {
      for (const it of d.items) {
        if (it.status !== 'running' || it.card) continue;
        const over = worked(it, minutesInto(d.key, this.clock)) >= it.min;
        // Lengthening a task that already rang arms its alert again.
        if (!over) {
          this.alerted.delete(it.id);
          continue;
        }
        if (this.alerted.has(it.id)) continue;
        this.alerted.add(it.id);
        this.say(`Time's up for ${it.title}`);
        if (this.settings.alertOn) {
          chime();
          vibrate([180, 90, 180]);
        }
        // With a push booked, the push brings the notification. Showing one here as well gave
        // two on iPhones, where a page catching up after being frozen still counts as hidden.
        if (this.settings.notify && !this.pushScheduled) notifyHidden("Time's up", it.title, 'timer-' + it.id);
      }
    }
    // A heads-up rings once, as its time passes, and not once the task is due to start. With a
    // push booked, the push brings it.
    const from = this.remindFrom;
    this.remindFrom = this.clock;
    if (this.pushScheduled) return;
    for (const h of this.headsUps()) {
      if (h.at <= from || h.at > this.clock || this.clock >= h.startsAt) continue;
      const note = this.headsUpNote(h);
      this.say(`${note.title}: ${note.body}`);
      if (this.settings.alertOn) {
        chime([1175]);
        vibrate(180);
      }
      if (this.settings.notify) notifyHidden(note.title, note.body, note.tag);
    }
    const rv = this.reviewReminder();
    const end = this.endReminder();
    for (const r of [...this.habitReminders(), ...(rv ? [rv] : []), ...(end ? [end] : [])]) {
      if (r.at <= from || r.at > this.clock) continue;
      this.say(`${r.note.title}: ${r.note.body}`);
      if (this.settings.alertOn) {
        chime([1175]);
        vibrate(180);
      }
      if (this.settings.notify) notifyHidden(r.note.title, r.note.body, r.note.tag);
    }
  }

  /** Midnight passed with the app open: follow it to the new day (a timer left running shows as elsewhere). */
  private rollover(tk: string): void {
    const old = this.today;
    this.today = tk;
    this.weekOff = 0;
    void this.ensureDay(tk)
      .then(() => this.loadWeek())
      .then(() => this.ensureDay(addDays(tk, 1)));
    if (this.viewKey === old) void this.switchDay(tk);
  }

  // ---------- loading & saving ----------

  blankDay(key: string): Day {
    // Someday is a list, not a day: nothing repeats into it.
    if (key === SOMEDAY)
      return { key, dayStart: this.settings.defStart, wrap: this.settings.defWrap, dayStarted: null, items: [] };
    return materialize(key, this.series, this.settings.defStart, this.settings.defWrap, this.today);
  }

  /** Load a day from storage, or build it from repeating items (not stored until edited). */
  async ensureDay(key: string): Promise<Day> {
    const have = this.days[key];
    if (have) return have;
    const got = await db.getDay(key);
    if (this.days[key]) return this.days[key];
    if (got) this.stored.add(key);
    const d = got ?? this.blankDay(key);
    this.days = { ...this.days, [key]: d };
    return d;
  }

  async loadWeek(): Promise<void> {
    await Promise.all(this.weekKeys.map((k) => this.ensureDay(k)));
  }

  /** Load the last few stored days so a timer still running from one of them isn't lost. */
  private async loadRecent(): Promise<void> {
    const got = await db.getDays(addDays(this.today, -RECENT_DAYS), addDays(this.today, -1));
    const next = { ...this.days };
    for (const d of got) {
      if (next[d.key]) continue;
      next[d.key] = d;
      this.stored.add(d.key);
    }
    this.days = next;
  }

  /** Stored days further back, for habit history. Days loaded for the screen take precedence. */
  async loadPast(): Promise<void> {
    const got = await db.getDays(addDays(this.today, -PAST_DAYS), addDays(this.today, -1));
    this.past = Object.fromEntries(got.map((d) => [d.key, d]));
  }

  /** A day as last known: loaded, or from the stored past. */
  dayAt = (key: string): Day | undefined => this.days[key] ?? this.past[key];

  put(day: Day, was: Day | undefined = this.days[day.key]): void {
    day = this.runs(was, this.cardOps(was, day));
    // What was done, as changes: against the day as it was, stamped with now. Changes come from
    // here, never from storage, so nothing the app does to storage by itself is ever sent. A day
    // built from repeating tasks and never saved goes whole, but as built it counts as older
    // than anything done anywhere (ZERO): another device's edits to that day win over it, and
    // only what was done here is new.
    let change = stamp(diff('day', was ?? null, day), this.hlc.now());
    if (!this.stored.has(day.key)) change = merge(toPaths('day', was ?? null), change);
    this.unsent.set(day.key, merge(this.unsent.get(day.key) ?? {}, change));
    this.days = { ...this.days, [day.key]: day };
    this.stored.add(day.key);
    this.pending.add(day.key);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /**
   * Timer runs, marked for the merge (shared/lww.ts timerRank): a timer started here gets the
   * clock it starts at, and a change to a run that had already finished (its times corrected,
   * reopened) says it was made knowing that, so a finish from a device that hadn't heard the
   * timer stop doesn't beat it, nor it the first finish.
   */
  private runs(prev: Day | undefined, next: Day): Day {
    const before = new Map((prev?.items ?? []).map((i) => [i.id, i]));
    const ended = (i: Item) => i.status === 'done' || isPartial(i);
    let items = next.items;
    next.items.forEach((it, idx) => {
      const was = before.get(it.id);
      let cur = it;
      if (isActive(it)) {
        if (!was || !isActive(was)) cur = { ...it, run: this.hlc.now(), fix: undefined };
      } else if (ended(it) && it.endedAt != null) {
        if (it.run && !it.fix && was && ended(was) && timerOf(was) !== timerOf(it)) cur = { ...it, fix: true };
      } else if (it.run || it.fix) cur = { ...it, run: undefined, fix: undefined };
      if (cur !== it) {
        if (items === next.items) items = [...next.items];
        items[idx] = Object.fromEntries(Object.entries(cur).filter(([, v]) => v !== undefined)) as unknown as Item;
      }
    });
    return items === next.items ? next : { ...next, items };
  }

  /**
   * Work on Boardo cards that started, stopped, finished or reopened in this change goes to
   * Boardo (R8.22 to R8.27): a start opens a timer session (its id kept on the item while it
   * runs), anything that stops it closes the session, and Done marks my part done. Only changes
   * made here pass through, so another device's changes, synced in, never send twice.
   */
  private cardOps(prev: Day | undefined, next: Day): Day {
    if (!this.boardo.connected) return next;
    const before = new Map((prev?.items ?? []).filter((i) => i.card).map((i) => [i.id, i]));
    const ops: Omit<BoardoOp, 'id'>[] = [];
    const now = Date.now();
    const at = (m: number | null) => (m == null ? now : Math.min(now, atMinutes(next.key, m)));
    let items = next.items;
    next.items.forEach((it, idx) => {
      if (!it.card) return;
      const was = before.get(it.id);
      before.delete(it.id);
      const base = { board: it.card.board, cardId: it.card.id };
      const wasRunning = was?.status === 'running';
      const running = it.status === 'running';
      let cur = it;
      if (wasRunning && !running && was!.card?.session) {
        const end = it.status === 'paused' ? it.pausedAt : it.endedAt;
        ops.push({ ...base, type: 'stop', sessionId: was!.card.session, at: at(end) });
        cur = { ...cur, card: { ...it.card, session: null } };
      }
      if (!wasRunning && running) {
        const session = A.uid().replace(/[^A-Za-z0-9_-]/g, '');
        ops.push({ ...base, type: 'start', sessionId: session, at: now });
        cur = { ...cur, card: { ...it.card, session } };
      }
      if (it.status === 'done' && was?.status !== 'done')
        ops.push({ ...base, type: 'done', sessionId: 'done', at: at(it.endedAt) });
      // Not when Boardo is where it was reopened (followBoardo): it already knows.
      if (was?.status === 'done' && it.status !== 'done' && !this.openInBoardo(it.card.id))
        ops.push({ ...base, type: 'undone', sessionId: 'done', at: now });
      if (cur !== it) {
        if (items === next.items) items = [...next.items];
        items[idx] = cur;
      }
    });
    // Deleted while running: the session closes.
    for (const gone of before.values())
      if (gone.status === 'running' && gone.card?.session)
        ops.push({ board: gone.card.board, cardId: gone.card.id, type: 'stop', sessionId: gone.card.session, at: now });
    if (ops.length) void this.boardo.send(ops);
    return items === next.items ? next : { ...next, items };
  }

  /** whenCurrent() for the day as a whole: it waits on whether it has started, and its timers. */
  dayTimers = () => JSON.stringify([this.day.dayStarted, this.day.dayEnded, this.day.items.map(timerOf)]);

  // ---------- small helpers ----------

  say(m: string): void {
    this.announce = m;
  }

  /** A task on the day on screen, or else on Someday (its view edits it there). */
  item(id: string): Item | undefined {
    return A.find(this.day, id) ?? A.find(this.somedayDay, id);
  }

  /** Where a task is kept: the day on screen, or Someday. */
  keyOf(id: string): string {
    return !A.find(this.day, id) && A.find(this.somedayDay, id) ? SOMEDAY : this.viewKey;
  }

  /** A task can't be changed: it's on an ended day. Someday's never are. */
  lockedFor(id: string): boolean {
    return this.keyOf(id) !== SOMEDAY && this.locked;
  }

  /** Apply a pure action to the viewed day and store the result. An ended day stays as it is. */
  update(fn: (d: Day) => Day, msg?: string): void {
    if (this.locked) return;
    const next = fn(this.day);
    if (next !== this.day) this.put(next);
    if (msg) this.say(msg);
  }

  /**
   * Say what a change did, with a way back for a few seconds: what it did to these days is undone
   * entry by entry in them as they are then (A.takeBack), as an ordinary later change.
   */
  undoable(text: string, was: Day[], also?: { label: string; on: () => void }): void {
    const did = was.map((d) => this.days[d.key]);
    if (did.every((d, i) => d === was[i])) return;
    const undo = () => {
      this.nudge = null;
      if (this.whenCurrent(text, () => '', undo)) return;
      was.forEach((before, i) => {
        const now = this.days[before.key];
        if (!now || now.dayEnded != null) return;
        const next = A.takeBack(before, did[i], now);
        if (next !== now) this.put(next);
      });
      this.say('Undone');
    };
    this.nudge = also
      ? {
          text,
          at: Date.now(),
          quiet: true,
          ms: CONFIRM_MS,
          label: also.label,
          undo: also.on,
          also: { label: 'Undo', on: undo },
        }
      : { text, at: Date.now(), quiet: true, ms: CONFIRM_MS, undo };
  }

  /** update() on another loaded day (or Someday). An ended day stays as it is. */
  updateOn(key: string, fn: (d: Day) => Day, msg?: string): void {
    if (key === this.viewKey) return this.update(fn, msg);
    const d = this.days[key];
    if (!d || d.dayEnded != null) return;
    const next = fn(d);
    if (next !== d) this.put(next);
    if (msg) this.say(msg);
  }

  /** "today", "tomorrow" or "Mon 2 Nov": where a task went. */
  dayWords(key: string): string {
    if (key === SOMEDAY) return 'no day yet';
    if (key === this.today) return 'today';
    if (key === addDays(this.today, 1)) return 'tomorrow';
    return shortDate(keyDate(key));
  }

  /** Minutes since midnight of today (for defaults like a new fixed item's time). */
  nowToday(): number {
    return minutesInto(this.today, this.clock);
  }

  // ---------- navigation & UI state ----------

  async switchDay(key: string): Promise<void> {
    if (key === this.viewKey && this.days[key]) return;
    // Tapping through days quickly: only the last tap wins, whatever order the loads finish in.
    const nav = ++this.nav;
    await this.ensureDay(key);
    if (nav !== this.nav) return;
    this.fixBlankTitle();
    this.viewKey = key;
    this.sheet = null;
    this.confirm = null;
    this.nudge = null;
    this.resched = null;
    this.drag = null;
    this.hover = null;
    // Keep the week strip on the week of the day being shown (swiping can cross into the next).
    const week = Math.floor(dayDiff(mondayOf(this.today), key) / 7);
    if (week !== this.weekOff) {
      this.weekOff = week;
      void this.loadWeek();
    }
  }

  /** Day, week or month. */
  setView(v: View): void {
    this.view = v;
    this.sheet = null;
    this.confirm = null;
    this.nudge = null;
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage blocked */
    }
    if (v === 'month') void this.loadMonth();
    else void this.loadWeek();
  }

  /** The day a step back or forward lands on: a day, a week or a month, as the view goes. */
  stepKey(dir: -1 | 1): string {
    if (this.view === 'week') return addDays(this.viewKey, 7 * dir);
    if (this.view === 'month') return addMonths(this.viewKey, dir);
    return addDays(this.viewKey, dir);
  }

  async step(dir: -1 | 1): Promise<void> {
    await this.switchDay(this.stepKey(dir));
    if (this.view === 'month') await this.loadMonth();
  }

  /** The days the month view shows. */
  async loadMonth(): Promise<void> {
    await Promise.all(monthGrid(this.viewKey).map((k) => this.ensureDay(k)));
  }

  /** Open a day from the week or month view. */
  async openDay(key: string): Promise<void> {
    await this.switchDay(key);
    this.setView('day');
  }

  /** Open a task on another day (week or month view): that day becomes the anchor. */
  async openTaskOn(key: string, id: string): Promise<void> {
    if (key !== this.viewKey) await this.switchDay(key);
    this.openSheet({ type: 'task', id });
  }

  /** New task on a day (week or month view), at a time if one was picked (a fixed time). */
  async addOn(key: string, at?: number): Promise<void> {
    if (key !== this.viewKey) await this.switchDay(key);
    if (this.locked) return this.sayLocked();
    this.openSheet({ type: 'add', at });
  }

  /**
   * Move a task to another day, or to another time (`at`) on its own day, from the calendar.
   * A fixed time takes the new time. Any other task goes where `at` falls in that day's plan.
   * From a day that hasn't started it simply moves; from one under way it's set aside as moved
   * (with Undo), like Move to another day. Ended days stay as they are.
   */
  async moveItem(from: string, id: string, to: string, at?: number): Promise<void> {
    const src = await this.ensureDay(from);
    const dst = from === to ? src : await this.ensureDay(to);
    if (src.dayEnded != null || dst.dayEnded != null) return this.sayLocked();
    const it = A.find(src, id);
    if (!it || (untimed(it.kind) && from === to)) return;
    const n = minutesInto(to, this.clock);
    const snap = at == null ? null : Math.max(0, Math.round(at / 15) * 15);
    const place = (d: Day, item: Item): Day => {
      if (snap == null) return A.addItem(d, item, n);
      if (item.kind === 'fixed')
        return A.placeFixed(
          A.addItem({ ...d, items: d.items.filter((x) => x.id !== item.id) }, { ...item, fixedAt: snap }, n),
          item.id,
          n,
        );
      const rest = { ...d, items: d.items.filter((x) => x.id !== item.id) };
      const rows = schedule(this.planOf(rest), n).rows;
      const before = rows.find((r) => r.it.status === 'todo' && !untimed(r.it.kind) && r.start >= snap - 1e-6);
      const at_ = before ? rest.items.findIndex((x) => x.id === before.it.id) : rest.items.length;
      const items = [...rest.items];
      items.splice(at_, 0, item);
      return { ...rest, items };
    };
    if (from === to) {
      if (it.status !== 'todo') return;
      this.put(place(src, it));
      return;
    }
    if (src.dayStarted == null && it.status === 'todo') {
      this.put(A.remove(src, id));
      this.put(place(dst, A.freshCopy(it)));
    } else {
      const res = A.moveOut(src, id, to, minutesInto(from, this.clock));
      if (!res) return;
      this.put(res.day);
      this.put(place(dst, res.copy));
    }
    this.say(`${it.title} moved to ${shortDate(keyDate(to))}`);
  }

  backToToday(): void {
    this.weekOff = 0;
    void this.switchDay(this.today).then(() => (this.view === 'month' ? this.loadMonth() : this.loadWeek()));
  }

  shiftWeek(d: -1 | 1): void {
    this.weekOff += d;
    void this.loadWeek();
  }

  /** Show a screen in place of the plan (closing anything open over it). */
  openScreen(s: Screen): void {
    this.fixBlankTitle();
    this.sheet = null;
    this.confirm = null;
    this.nudge = null;
    this.importMsg = null;
    this.drag = null;
    if (s.type === 'settings' && this.screen.type !== 'settings') this.screenBefore = this.screen;
    this.screen = s;
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }

  /** Back from Settings to the screen it was opened from. */
  leaveSettings(): void {
    this.openScreen(this.screenBefore.type === 'settings' ? { type: 'today' } : this.screenBefore);
  }

  openSheet(s: Sheet): void {
    this.fixBlankTitle();
    this.sheet = s;
    this.confirm = null;
    this.nudge = null;
    this.importMsg = null;
    if (s.type === 'add') this.resched = null;
  }

  closeSheet(): void {
    this.fixBlankTitle();
    // Closing the account sheet past the passkey offer is a "Not now".
    if (this.sheet?.type === 'account' && complete(this.session?.user)) this.offerPasskey = false;
    this.sheet = null;
    this.confirm = null;
  }

  /** A title cleared in the task sheet becomes "Untitled" once the sheet goes away. */
  private fixBlankTitle(): void {
    if (this.sheet?.type !== 'task' && this.sheet?.type !== 'someday') return;
    const it = this.item(this.sheet.id);
    if (it && !it.title.trim()) this.edit(it.id, { title: 'Untitled' });
  }

  arm(type: ConfirmType, id: string): void {
    this.confirm = { type, id, at: Date.now() };
  }

  armed(type: ConfirmType, id: string): boolean {
    return !!this.confirm && this.confirm.type === type && this.confirm.id === id;
  }

  disarm(): void {
    this.confirm = null;
  }

  // ---------- timer ----------

  // ---------- correcting recorded times ----------

  counts = new Map<string, string | null>();

  // ---------- postpone / reschedule ----------

  // ---------- editing ----------

  // ---------- drag ----------

  // ---------- day ----------

  // ---------- settings & data ----------

  // ---------- goals ----------

  /** The quarter a day falls in, as '2026-Q4'. */
  quarterOf = quarterOf;

  // ---------- reviews ----------

  /** The review that's due now: the quarter's at its turn, otherwise the week's. */
  dueReview: DueReview | null = $derived.by(() => {
    const n = minutesInto(this.today, this.clock);
    const done = this.reviews;
    // Only for stretches the app was used in: a day was started.
    const used = (from: string, to: string) => {
      for (let k = from; k <= to && k <= this.today; k = addDays(k, 1))
        if (this.dayAt(k)?.dayStarted != null) return true;
      return false;
    };
    return (
      dueQuarterly(this.today, done, used) ??
      dueWeekly(this.today, n, this.settings.reviewDay, this.settings.reviewAt, done, used)
    );
  });

  // ---------- account ----------

  // ---------- notifications ----------
}

for (const part of [
  alertsPart,
  boardoPart,
  savingPart,
  timersPart,
  tasksPart,
  dataPart,
  goalsPart,
  accountPart,
  listsPart,
])
  Object.defineProperties(Planner.prototype, Object.getOwnPropertyDescriptors(part));

export const planner = new Planner();
