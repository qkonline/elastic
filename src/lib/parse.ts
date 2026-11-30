// What a task's name says about it, read as it's typed in New task: a length ("30m", "1h",
// "1h30m", "90 min"), a time ("at 3pm", "at 15:30", "9:30am") and a list ("#Work"). Each is taken
// out of the name. Nothing is read unless it's a whole word.

import type { List } from './types';

export interface Quick {
  /** The name without what was read from it. */
  title: string;
  /** Minutes. */
  min?: number;
  /** Minutes into the day. */
  at?: number;
  listId?: string;
}

const LENGTH =
  /(^|\s)(?:(\d{1,2})\s*(?:h|hr|hrs|hour|hours)(?:\s*(\d{1,2})\s*(?:m|min|mins|minutes)?)?|(\d{1,3})\s*(?:m|min|mins|minutes))(?=\s|$)/i;
const AT =
  /(^|\s)(?:at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?|(\d{1,2})(?::(\d{2}))\s*(am|pm)?|(\d{1,2})\s*(am|pm))(?=\s|$)/i;
const TAG = /(^|\s)#([\p{L}\p{N}_-]+)(?=\s|$)/u;

const squash = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

/** The list a #tag names: its name without spaces, or the one list it starts. */
export function listByTag(tag: string, lists: List[]): List | undefined {
  const t = squash(tag);
  const exact = lists.find((l) => squash(l.name) === t);
  if (exact) return exact;
  const starts = lists.filter((l) => squash(l.name).startsWith(t));
  return starts.length === 1 ? starts[0] : undefined;
}

export function parseQuick(text: string, lists: List[], clock24 = false): Quick {
  let rest = ` ${text} `;
  const out: Quick = { title: text.trim() };

  const len = LENGTH.exec(rest);
  if (len) {
    const min = len[4] != null ? +len[4] : +len[2] * 60 + (len[3] != null ? +len[3] : 0);
    if (min > 0 && min <= 720) {
      out.min = min;
      rest = rest.replace(len[0], len[1]);
    }
  }

  const at = AT.exec(rest);
  if (at) {
    const h = +(at[2] ?? at[5] ?? at[8]);
    const m = +(at[3] ?? at[6] ?? 0);
    const half = (at[4] ?? at[7] ?? at[9])?.toLowerCase();
    let hour = h;
    if (half) hour = (h % 12) + (half === 'pm' ? 12 : 0);
    // "at 3" in a 12-hour day means the afternoon; before 8 it's rarely the morning.
    else if (!clock24 && at[2] != null && h >= 1 && h < 8) hour = h + 12;
    if (h <= 23 && m <= 59 && (!half || (h >= 1 && h <= 12))) {
      out.at = hour * 60 + m;
      rest = rest.replace(at[0], at[1]);
    }
  }

  const tag = TAG.exec(rest);
  if (tag) {
    const l = listByTag(tag[2], lists);
    if (l) {
      out.listId = l.id;
      rest = rest.replace(tag[0], tag[1]);
    }
  }

  const title = rest.replace(/\s+/g, ' ').trim();
  if (title && (out.min != null || out.at != null || out.listId)) out.title = title;
  else if (!title) return { title: text.trim() };
  return out;
}
