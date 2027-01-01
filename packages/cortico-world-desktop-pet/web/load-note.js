/**
 * The note over the body's head about a figure that is not there: it would not load, or takes long to. The pet page and the
 * dressing page show the same one, each placing `el` over its own body. A click closes it.
 */
export function createLoadNote(el) {
  let figure = null;
  const clear = () => { figure = null; el.hidden = true; };
  el.addEventListener('click', clear);
  return {
    /** The id of the figure it is about, or null. */
    get figure() { return figure; },
    show(id, text) {
      figure = id;
      el.textContent = text;
      el.hidden = false;
    },
    clear,
  };
}
