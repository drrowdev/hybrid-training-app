const opened = new WeakMap<Element, string[]>();

const values = (form: Element) => Array.from(form.querySelectorAll<HTMLInputElement>("input, select, textarea, [aria-pressed]"),
  field => `${field.name}=${field.type === "radio" || field.type === "checkbox" ? field.checked
    : field.getAttribute("aria-pressed") ?? field.value}`);

// A form ref: remembers what the form held when it opened.
export function trackEdits(form: HTMLFormElement | null) {
  if (form && !opened.has(form)) opened.set(form, values(form));
}

// `except` names a field that only chose the way out, such as the goal's sport.
export function mayDiscard(root: Element | null, except?: string) {
  const compared = (fields: string[]) => JSON.stringify(except ? fields.filter(f => !f.startsWith(`${except}=`)) : fields);
  const changed = Array.from(root?.querySelectorAll("form") ?? []).some(form => {
    const before = opened.get(form);
    return !!before && compared(before) !== compared(values(form));
  });
  return !changed || confirm("Discard your changes?");
}
