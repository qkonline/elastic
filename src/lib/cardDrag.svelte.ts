// Moving Today's cards (Checklist, Habits, Projects, Timeline) by their title bars: with a mouse,
// press and move 6px; on a touch screen, hold 350ms, then drag. The card follows the pointer and
// the others slide aside; letting go saves the order (Settings.cardOrder, shared). A tap without
// either still folds the card. Alt+Up/Down on a title bar moves it too.

import { planner as P } from './planner.svelte';
import { type CardId, cardOrder } from './types';

const MOUSE_PX = 6;
const HOLD_MS = 350;
/** A finger that moves this far before the hold is up is scrolling. */
const SLOP = 8;

class CardDragState {
  /** A card is being moved (day swipes and scrolling stand aside). */
  on = $state(false);
}
export const cardDrag = new CardDragState();

/** The cards on screen, top first, as Today draws them. */
function cardsOnScreen(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-card]')];
}

function save(order: CardId[], moved: CardId, word: string): void {
  const all = cardOrder(P.settings.cardOrder);
  // Cards not on screen (Habits mixed into the Checklist, no Projects) keep their places.
  const shown = new Set(order);
  const slots = all.map((c, i) => (shown.has(c) ? i : -1)).filter((i) => i >= 0);
  const next = [...all];
  slots.forEach((slot, i) => (next[slot] = order[i]));
  if (next.join() === all.join()) return;
  P.setSettings({ cardOrder: next });
  P.say(`${word} moved`);
}

/** Alt+Up/Down on a title bar: the card goes up or down one. */
export function moveCardBy(id: CardId, dir: -1 | 1, word: string): void {
  const order = cardsOnScreen().map((el) => el.dataset.card as CardId);
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  save(order, id, word);
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-card="${id}"] .fold`)?.focus({ preventScroll: false }),
  );
}

/** Attach to a title bar's button: `id` is its card. */
export function cardHandle(id: CardId, word: string) {
  return (el: HTMLElement) => {
    let start: { x: number; y: number; t: number; pointer: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cards: HTMLElement[] = [];
    let me: HTMLElement | null = null;
    let tops: number[] = [];
    let heights: number[] = [];
    let from = -1;
    let to = -1;
    let gap = 0;
    let swallow = false;

    const begin = () => {
      cards = cardsOnScreen();
      me = el.closest<HTMLElement>('[data-card]');
      from = me ? cards.indexOf(me) : -1;
      if (!me || from < 0 || cards.length < 2) return;
      tops = cards.map((c) => c.getBoundingClientRect().top + window.scrollY);
      heights = cards.map((c) => c.getBoundingClientRect().height);
      gap = from + 1 < cards.length ? tops[from + 1] - tops[from] - heights[from] : 14;
      to = from;
      cardDrag.on = true;
      swallow = true;
      me.classList.add('card-lifted');
      for (const c of cards) if (c !== me) c.classList.add('card-sliding');
      navigator.vibrate?.(10);
    };

    const follow = (y: number) => {
      if (!me || !start) return;
      const dy = y - start.y;
      me.style.translate = `0 ${dy}px`;
      // Where its middle now is among the others' middles.
      const mid = tops[from] + heights[from] / 2 + dy;
      let at = 0;
      for (let i = 0; i < cards.length; i++) {
        if (i === from) continue;
        if (mid > tops[i] + heights[i] / 2) at = i < from ? i + 1 : i;
      }
      if (mid < tops[0] + heights[0] / 2) at = 0;
      to = Math.max(0, Math.min(cards.length - 1, at));
      const room = heights[from] + gap;
      cards.forEach((c, i) => {
        if (i === from) return;
        const shift = from < to && i > from && i <= to ? -room : from > to && i >= to && i < from ? room : 0;
        c.style.translate = shift ? `0 ${shift}px` : '';
      });
    };

    const finish = (drop: boolean) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (cardDrag.on && me) {
        const order = cards.map((c) => c.dataset.card as CardId);
        for (const c of cards) {
          c.style.translate = '';
          c.classList.remove('card-lifted', 'card-sliding');
        }
        if (drop && to !== from) {
          const [moved] = order.splice(from, 1);
          order.splice(to, 0, moved);
          save(order, id, word);
        }
      }
      cardDrag.on = false;
      // Only the click that ends this press is swallowed (a touch drag ends with none).
      if (swallow) setTimeout(() => (swallow = false), 400);
      me = null;
      start = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('touchmove', noScroll);
    };

    const move = (e: PointerEvent) => {
      if (!start || e.pointerType !== start.pointer) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!cardDrag.on) {
        if (start.pointer === 'mouse') {
          if (Math.hypot(dx, dy) >= MOUSE_PX) begin();
        } else if (Math.hypot(dx, dy) > SLOP) return finish(false);
        if (!cardDrag.on) return;
      }
      follow(e.clientY);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    // While a card is held, the page doesn't scroll under the finger.
    const noScroll = (e: TouchEvent) => {
      if (cardDrag.on && e.cancelable) e.preventDefault();
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || P.locked) return;
      swallow = false;
      start = { x: e.clientX, y: e.clientY, t: Date.now(), pointer: e.pointerType };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('touchmove', noScroll, { passive: false });
      if (e.pointerType !== 'mouse')
        timer = setTimeout(() => {
          timer = null;
          if (start) begin();
        }, HOLD_MS);
    };
    // The tap that ends a drag isn't a fold.
    const click = (e: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // A long press on a phone would otherwise bring up the page's menu.
    const menu = (e: Event) => {
      if (cardDrag.on || timer) e.preventDefault();
    };
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || P.locked) return;
      e.preventDefault();
      moveCardBy(id, e.key === 'ArrowUp' ? -1 : 1, word);
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('click', click, true);
    el.addEventListener('contextmenu', menu);
    el.addEventListener('keydown', key);
    return () => {
      finish(false);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('click', click, true);
      el.removeEventListener('contextmenu', menu);
      el.removeEventListener('keydown', key);
    };
  };
}
