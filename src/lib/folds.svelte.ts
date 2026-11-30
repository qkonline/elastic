// Which of the day's lists are folded to their title bar, kept on this device (days and screens
// rebuild the sections, so it lives here). A list nobody has folded or opened yet takes the
// default its section gives.

const KEY = 'elastic-day:folds';
/** Projects kept its own until 30 Nov 2026; its `shut` is read once as where it starts. */
const OLD_PROJECTS = 'elastic-day:projects-fold';

export type FoldId = 'checklist' | 'habits' | 'projects' | 'timeline' | 'someday' | `list:${string}`;

function read(): Partial<Record<FoldId, boolean>> {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (f && typeof f === 'object') return f;
    const old = JSON.parse(localStorage.getItem(OLD_PROJECTS) ?? 'null');
    return old?.shut === true ? { projects: false } : {};
  } catch {
    return {};
  }
}

let open = $state.raw(read());

/** Whether a list is open: as it was last left here, else `fallback`. */
export function isOpen(id: FoldId, fallback = true): boolean {
  return open[id] ?? fallback;
}

export function setOpen(id: FoldId, v: boolean): void {
  open = { ...open, [id]: v };
  try {
    localStorage.setItem(KEY, JSON.stringify(open));
  } catch {
    /* it just won't be remembered */
  }
}
