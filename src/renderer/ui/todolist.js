// To-do list components: an editable list (event forms) and a checklist (event card).

import { uid } from '../store.js';
import { h } from './dom.js';
import { icons } from './icons.js';

/**
 * Editable task list. Type a task and press Enter to add it; pasting several
 * lines adds one task per line.
 * @param {Array<{id,text,done}>} initial
 * @param {object} o { showDone: show checkboxes, onEnterEmpty: called on Enter in an empty field }
 * @returns {{ el: HTMLElement, todos: Array, focus(): void }}
 */
export function todoEditor(initial = [], { showDone = true, onEnterEmpty } = {}) {
  const items = initial.map((t) => ({ id: t.id || uid(), text: t.text, done: !!t.done }));
  const list = h('ul', { class: 'todo-edit-list' });

  const addInput = h('input', {
    class: 'todo-add-input',
    type: 'text',
    placeholder: 'Add a to-do and press Enter',
    'aria-label': 'Add a to-do',
  });

  const render = () => {
    list.replaceChildren(
      ...items.map((t) => {
        const text = h('input', {
          class: `todo-text${t.done ? ' done' : ''}`,
          type: 'text',
          value: t.text,
          'aria-label': 'To-do',
          oninput: (e) => (t.text = e.target.value),
          onkeydown: (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addInput.focus();
            }
          },
        });
        return h(
          'li',
          { class: 'todo-edit-item' },
          showDone
            ? h('input', {
                type: 'checkbox',
                checked: t.done,
                'aria-label': `Done: ${t.text}`,
                onchange: (e) => {
                  t.done = e.target.checked;
                  text.classList.toggle('done', t.done);
                },
              })
            : h('span', { class: 'todo-bullet' }),
          text,
          h('button', {
            type: 'button',
            class: 'icon-btn small todo-remove',
            title: 'Remove',
            'aria-label': `Remove ${t.text}`,
            html: icons.close,
            onclick: () => {
              items.splice(items.indexOf(t), 1);
              render();
            },
          }),
        );
      }),
    );
  };

  const add = (text) => {
    const clean = text.trim();
    if (!clean) return false;
    items.push({ id: uid(), text: clean, done: false });
    return true;
  };

  addInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (add(addInput.value)) {
      addInput.value = '';
      render();
      list.lastElementChild?.scrollIntoView({ block: 'nearest' });
    } else {
      onEnterEmpty?.();
    }
  });
  addInput.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') || '';
    if (!text.includes('\n')) return;
    e.preventDefault();
    text.split(/\r?\n/).forEach(add);
    render();
  });

  render();
  const el = h(
    'div',
    { class: 'todo-editor' },
    list,
    h('div', { class: 'todo-add' }, h('span', { class: 'todo-add-icon', html: icons.add }), addInput),
  );
  return {
    el,
    focus: () => addInput.focus(),
    get todos() {
      // Include whatever is still typed in the "add" box.
      const pending = addInput.value.trim();
      const all = pending ? [...items, { id: uid(), text: pending, done: false }] : items;
      return all.filter((t) => t.text.trim()).map((t) => ({ ...t, text: t.text.trim() }));
    },
  };
}

/**
 * Read-only checklist where tasks can be ticked off.
 * @param {Array<{id,text,done}>} items
 * @param {(id: string, done: boolean) => void} onToggle
 */
export function todoChecklist(items, onToggle) {
  const progress = h('span', { class: 'todo-progress-text' });
  const bar = h('span', { class: 'todo-progress-bar' }, h('span', { class: 'fill' }));
  const update = () => {
    const done = items.filter((t) => t.done).length;
    progress.textContent = `${done} of ${items.length} done`;
    bar.firstChild.style.width = `${items.length ? (done / items.length) * 100 : 0}%`;
  };
  const list = h(
    'ul',
    { class: 'todo-checklist' },
    items.map((t) => {
      const label = h('span', { class: `todo-label${t.done ? ' done' : ''}` }, t.text);
      return h(
        'li',
        null,
        h(
          'label',
          { class: 'todo-check' },
          h('input', {
            type: 'checkbox',
            checked: t.done,
            onchange: (e) => {
              t.done = e.target.checked;
              label.classList.toggle('done', t.done);
              update();
              onToggle(t.id, t.done);
            },
          }),
          label,
        ),
      );
    }),
  );
  update();
  return h('div', { class: 'todo-block' }, h('div', { class: 'todo-head' }, progress, bar), list);
}
