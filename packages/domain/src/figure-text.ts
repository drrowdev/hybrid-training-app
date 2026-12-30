/** Expand only complete, application-owned tokens. Callers verify the
 * source and enforce their own length and reference limits. */
export function expandFigureText(text: string, lookup: (key: string) => string) {
  return text.replace(/\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g, (_, key: string) => lookup(key));
}
