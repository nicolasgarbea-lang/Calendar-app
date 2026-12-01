// Event labels written in titles with "@", e.g. "Physics @lecture" or "Report @work".
//
// The title text is the source of truth: an event has a label when its title
// contains "@name" and a label with that name exists (case-insensitive).
// Labels themselves are stored as [{ id, name, color }].

// Label colours: a colour-blind-checked categorical palette, used in this fixed
// order. Each has a light-theme and a dark-theme shade.
export const LABEL_COLORS = [
  { name: 'Blue', light: '#257de0', dark: '#338ced' },
  { name: 'Orange', light: '#f47230', dark: '#e76624' },
  { name: 'Aqua', light: '#00b894', dark: '#00a888' },
  { name: 'Yellow', light: '#f2a600', dark: '#d28e05' },
  { name: 'Magenta', light: '#ee7fac', dark: '#e24d8b' },
  { name: 'Green', light: '#008a17', dark: '#0aac23' },
  { name: 'Violet', light: '#6a4ce2', dark: '#9887ef' },
  { name: 'Red', light: '#ec4647', dark: '#eb6263' },
];

/** Neutral colour for "no label". */
export const UNLABELED = { light: '#a3a3a3', dark: '#6e6e6e' };

export function colorPair(hex) {
  return LABEL_COLORS.find((c) => c.light === hex || c.dark === hex) || { light: hex, dark: hex };
}

/** The next palette colour not used yet (in fixed order). */
export function nextLabelColor(labels) {
  const used = new Set(labels.map((l) => l.color));
  return (LABEL_COLORS.find((c) => !used.has(c.light)) || LABEL_COLORS[labels.length % LABEL_COLORS.length]).light;
}

const NAME_CHARS = '[\\p{L}\\p{N}_-]';
const TOKEN_RE = new RegExp(`(^|\\s)@(${NAME_CHARS}+)`, 'gu');

export function isValidLabelName(name) {
  return new RegExp(`^${NAME_CHARS}+$`, 'u').test(name);
}

/** Cleans what a user typed into a label name: strips "@" and spaces. */
export function normalizeLabelName(name) {
  return String(name || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, '-');
}

/**
 * Finds the labels in a title.
 * @returns {{ cleanTitle: string, labelIds: string[] }} cleanTitle has the known @labels removed
 */
export function parseLabels(title, labels) {
  const text = String(title || '');
  if (!labels?.length || !text.includes('@')) return { cleanTitle: text.trim(), labelIds: [] };
  const byName = new Map(labels.map((l) => [l.name.toLowerCase(), l]));
  const ids = [];
  const clean = text.replace(TOKEN_RE, (match, pre, name) => {
    const label = byName.get(name.toLowerCase());
    if (!label) return match;
    if (!ids.includes(label.id)) ids.push(label.id);
    return pre;
  });
  return { cleanTitle: clean.replace(/\s{2,}/g, ' ').trim(), labelIds: ids };
}

/** How many times "@name" appears in a text. */
export function countLabel(text, name) {
  let n = 0;
  String(text || '').replace(TOKEN_RE, (m, pre, found) => {
    if (found.toLowerCase() === name.toLowerCase()) n++;
    return m;
  });
  return n;
}

/** Replaces "@oldName" with "@newName" in a text. */
export function renameLabelInText(text, oldName, newName) {
  return String(text || '').replace(TOKEN_RE, (m, pre, found) =>
    found.toLowerCase() === oldName.toLowerCase() ? `${pre}@${newName}` : m,
  );
}

/** Removes "@name" from a text. */
export function removeLabelFromText(text, name) {
  return String(text || '')
    .replace(TOKEN_RE, (m, pre, found) => (found.toLowerCase() === name.toLowerCase() ? pre : m))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The partial "@nam" right before the caret, for autocomplete. */
export function labelQueryAt(text, caret) {
  const before = String(text || '').slice(0, caret);
  const m = new RegExp(`(^|\\s)@(${NAME_CHARS}*)$`, 'u').exec(before);
  if (!m) return null;
  return { query: m[2], start: before.length - m[2].length - 1 };
}
