// Label display helpers and "@" autocomplete for title fields.

import { colorPair, labelQueryAt, nextLabelColor, normalizeLabelName, parseLabels } from '../lib/labels.js';
import { store } from '../store.js';
import { h } from './dom.js';

/** CSS variables for a label colour in both themes. */
export function labelColorStyle(hex) {
  const pair = colorPair(hex);
  return { '--label-light': pair.light, '--label-dark': pair.dark };
}

/** The title to show for an event: its title without known @labels. */
export function displayTitle(ev) {
  const { cleanTitle } = parseLabels(ev.title, store.labels);
  return cleanTitle || (ev.title || '').trim() || '(No title)';
}

/** Label objects for an event, in the order they appear in its title. */
export function eventLabels(ev) {
  const { labelIds } = parseLabels(ev.title, store.labels);
  return labelIds.map((id) => store.labels.find((l) => l.id === id)).filter(Boolean);
}

/** Small "● work" chips. */
export function labelChips(ev, { className = '' } = {}) {
  const labels = eventLabels(ev);
  if (!labels.length) return null;
  return h(
    'span',
    { class: `label-chips ${className}` },
    labels.map((l) => h('span', { class: 'label-chip', style: labelColorStyle(l.color) }, h('span', { class: 'label-dot' }), l.name)),
  );
}

export function labelChip(label) {
  return h('span', { class: 'label-chip', style: labelColorStyle(label.color) }, h('span', { class: 'label-dot' }), label.name);
}

/**
 * Shows matching labels while typing "@..." in a text input. Arrow keys move,
 * Enter/Tab picks, Esc closes. Offers to create a new label if none match.
 */
export function attachLabelAutocomplete(input) {
  const menu = h('div', { class: 'label-suggest', role: 'listbox', hidden: true });
  input.insertAdjacentElement('afterend', menu);
  let items = [];
  let active = 0;
  let query = null;

  const close = () => {
    menu.hidden = true;
    query = null;
  };

  const pick = (item) => {
    if (!query) return;
    let label = item.label;
    if (!label) {
      label = store.addLabel(item.create, nextLabelColor(store.labels), { quiet: true });
    }
    const v = input.value;
    const caret = input.selectionStart;
    const before = v.slice(0, query.start);
    const after = v.slice(caret).replace(/^\S*/, ''); // drop the rest of the partial word
    const insert = `@${label.name}${after.startsWith(' ') ? '' : ' '}`;
    input.value = before + insert + after;
    const pos = before.length + insert.length;
    input.setSelectionRange(pos, pos);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  };

  const update = () => {
    query = labelQueryAt(input.value, input.selectionStart);
    if (!query) return close();
    const q = query.query.toLowerCase();
    const matches = store.labels.filter((l) => l.name.toLowerCase().startsWith(q));
    items = matches.map((l) => ({ label: l }));
    const name = normalizeLabelName(query.query);
    if (name && !store.labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) items.push({ create: name });
    if (!items.length) return close();
    active = Math.min(active, items.length - 1);
    menu.replaceChildren(
      ...items.map((it, i) =>
        h(
          'div',
          {
            class: `label-option${i === active ? ' active' : ''}`,
            role: 'option',
            onmousedown: (e) => e.preventDefault(),
            onclick: () => pick(it),
          },
          it.label ? labelChip(it.label) : h('span', { class: 'label-create' }, `+ Create label "@${it.create}"`),
        ),
      ),
    );
    const r = input.getBoundingClientRect();
    menu.style.left = `${r.left}px`;
    menu.style.top = `${r.bottom + 2}px`;
    menu.style.minWidth = `${Math.min(260, r.width)}px`;
    menu.hidden = false;
  };

  input.addEventListener('input', () => {
    active = 0;
    update();
  });
  input.addEventListener('click', update);
  input.addEventListener('blur', () => setTimeout(close, 100));
  // Capture phase, so these keys don't also trigger the form's own Enter/Esc handling.
  input.addEventListener(
    'keydown',
    (e) => {
      if (menu.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        update();
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation();
        pick(items[active]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    true,
  );
}
