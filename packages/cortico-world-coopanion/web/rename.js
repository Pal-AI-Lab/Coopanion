/**
 * Renaming in place, for the pet's pages and (bundled) the settings window: Enter or leaving the box takes the name,
 * Escape drops it, and Enter while an input method is composing belongs to the input method. `close` puts the name back
 * where the box was; `save` runs after it, for a new name only. A save that fails puts `was` back and says why beside it.
 */
export function renameIn(input, { was, close, save, signal }) {
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    close();
    if (keep && name && name !== was) save(name);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) finish(true);
    else if (event.key === 'Escape' && !event.isComposing) finish(false);
    event.stopPropagation();
  }, { signal });
  input.addEventListener('blur', () => finish(true), { signal });
  input.addEventListener('click', (event) => event.stopPropagation(), { signal });
  input.focus();
  input.select();
}
