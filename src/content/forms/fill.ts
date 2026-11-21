type Ctl = HTMLInputElement | HTMLTextAreaElement;
export interface FillRecord { el: Ctl; prev: string; value: string; prevOutline: string }

/** Set a value the way a user would: through the native setter, then input/change events so React/Vue-controlled forms register it. */
export function setValue(el: Ctl, value: string) {
  const win = el.ownerDocument.defaultView as unknown as { HTMLTextAreaElement: typeof HTMLTextAreaElement; HTMLInputElement: typeof HTMLInputElement };
  const proto = el instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (set) set.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Fill one field and mark it so the user can see what was filled. Existing text is only replaced when `force` is set (the user explicitly asked for this field). */
export function fillField(el: Ctl, value: string, force = false): FillRecord | null {
  if (!value || (!force && el.value.trim())) return null;
  const rec: FillRecord = { el, prev: el.value, value, prevOutline: el.style.outline };
  setValue(el, value);
  el.style.outline = '2px solid #4f46e5';
  return rec;
}
/** Revert a fill; if the user edited the field since, their text is kept and only the highlight is removed. */
export function undoFill(r: FillRecord) {
  if (r.el.value === r.value) setValue(r.el, r.prev);
  r.el.style.outline = r.prevOutline;
}
