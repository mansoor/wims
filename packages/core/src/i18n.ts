/** English text is the key. A translation is a map from the English text to the other language. */
type Values = Record<string, string | number>;
let catalog: Record<string, string> = {};
let locale = 'en-US';

export function setLanguage(tag: string, entries: Record<string, string>) {
  locale = tag;
  catalog = entries;
}
export const currentLocale = () => locale;

export function t(text: string, values?: Values): string {
  const template = catalog[text] ?? text;
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

/** "1 item", "12 items". */
export const nItems = (n: number) => tn(n, '1 item', '{count} items');
export const nPlaces = (n: number) => tn(n, '1 place', '{count} places');

/** Picks the singular or plural text; `{count}` is filled in. */
export function tn(count: number, one: string, many: string, values: Values = {}): string {
  return t(count === 1 ? one : many, { count, ...values });
}
