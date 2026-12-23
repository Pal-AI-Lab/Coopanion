/** Small DOM helpers of the dressing page's modules. */
export function node(tag, cls = '', text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

/** A button; `label` is read aloud and shown as its hint. */
export function button(cls, label, onClick) {
  const b = node('button', cls);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

/** A button on a tile or a bubble, whose hint would only cover what is around it; `label` is read aloud. */
export function quietButton(cls, label, onClick) {
  const b = button(cls, label, onClick);
  b.removeAttribute('title');
  return b;
}

/** A button that shows its label. */
export function textButton(cls, label, onClick) {
  const b = node('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
