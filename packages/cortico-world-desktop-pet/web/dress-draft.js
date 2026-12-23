/**
 * The look being put together on the dressing page, apart from the one the pet wears: `{ skin, scale, from? }`, `from` the id
 * of the favourite it is an edit of, with its undo steps. Edits change the draft only; the page saves it, or puts a favourite on, and says so with `wore`.
 */
import { sameLook } from './looks.js';

const STEPS = 100;
const same = (a, b) => a.scale === b.scale && sameLook(a.skin, b.skin);

/** `worn`: the look the pet wears; `changed()` is called after every change. */
export function createDraft(worn, changed) {
  let now = worn, past = [], future = [], dragging = null;
  const to = (look) => { now = look; dragging = null; changed(); };
  return {
    get now() { return now; },
    get worn() { return worn; },
    get dirty() { return !same(now, worn); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Changes the draft; edits given the same `drag`, one after another, are one step to undo. */
    edit(look, drag = null) {
      const next = { ...now, ...look };
      if (same(next, now)) return;
      if (!drag || drag !== dragging) past = [...past, now].slice(-STEPS);
      future = [];
      now = next; dragging = drag;
      changed();
    },
    undo() { if (past.length) { future = [now, ...future]; to(past.pop()); } },
    redo() { if (future.length) { past = [...past, now]; to(future.shift()); } },
    /** The pet wears `look` now, put on from this page. */
    wore(look) { worn = look; changed(); },
    /**
     * The pet wears `look` now, changed elsewhere. A draft without changes follows it; one with changes stays as it
     * is, and the answer is true.
     */
    heard(look) {
      if (same(look, worn)) return false;
      const keep = !same(now, worn) && !same(now, look);
      worn = look;
      if (!keep) { now = look; past = []; future = []; dragging = null; }
      changed();
      return keep;
    },
  };
}
