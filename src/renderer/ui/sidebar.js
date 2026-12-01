// "My calendars" list in the left pane: show/hide, rename, recolor, delete.

import { PALETTE, store } from '../store.js';
import { clear, h } from './dom.js';
import { confirmDialog, openPopover, promptDialog, toast } from './dialog.js';
import { icons } from './icons.js';

export function renderCalendarList(root, { onExport }) {
  const items = store.calendars.map((cal) => {
    const count = store.events.filter((e) => e.calendarId === cal.id).length;
    const checkbox = h('input', {
      type: 'checkbox',
      checked: cal.visible !== false,
      'aria-label': `Show ${cal.name}`,
      style: { '--cal': cal.color },
      onchange: (e) => store.updateCalendar(cal.id, { visible: e.target.checked }),
    });
    const moreBtn = h('button', {
      class: 'icon-btn small cal-more',
      title: 'Calendar options',
      'aria-label': `Options for ${cal.name}`,
      html: icons.more,
      onclick: (e) => openCalendarMenu(e.currentTarget, cal, count, onExport),
    });
    return h(
      'li',
      { class: 'cal-item', title: `${cal.name} · ${count} event${count === 1 ? '' : 's'}` },
      h('label', { class: 'cal-label' }, checkbox, h('span', { class: 'cal-name' }, cal.name)),
      moreBtn,
    );
  });
  clear(root).append(...items);
}

function openCalendarMenu(anchorEl, cal, count, onExport) {
  const swatches = h(
    'div',
    { class: 'swatches' },
    PALETTE.map((p) =>
      h('button', {
        class: `swatch${p.value === cal.color ? ' selected' : ''}`,
        style: { background: p.value },
        title: p.name,
        'aria-label': p.name,
        onclick: () => {
          store.updateCalendar(cal.id, { color: p.value });
          pop.close();
        },
      }),
    ),
  );

  const menuItem = (label, icon, onclick, cls = '') =>
    h('button', { class: `menu-item ${cls}`, onclick: () => { pop.close(); onclick(); } }, h('span', { html: icon }), label);

  const content = h(
    'div',
    { class: 'menu' },
    menuItem('Rename', icons.edit, async () => {
      const name = await promptDialog({ title: 'Rename calendar', value: cal.name, okLabel: 'Rename' });
      if (name) store.updateCalendar(cal.id, { name });
    }),
    menuItem('Export as .ics', icons.export, () => onExport(cal)),
    h('div', { class: 'menu-section-label' }, 'Color'),
    swatches,
    h('div', { class: 'menu-sep' }),
    menuItem(
      'Delete calendar',
      icons.delete,
      async () => {
        if (store.calendars.length <= 1) {
          toast('You need at least one calendar.');
          return;
        }
        const ok = await confirmDialog({
          title: `Delete "${cal.name}"?`,
          message: `This permanently removes the calendar and its ${count} event${count === 1 ? '' : 's'}.`,
          buttons: [
            { label: 'Cancel', value: false },
            { label: 'Delete', value: true, variant: 'danger' },
          ],
        });
        if (ok) {
          store.deleteCalendar(cal.id);
          toast(`Deleted "${cal.name}"`, { action: { label: 'Undo', onClick: () => store.undo() } });
        }
      },
      'danger',
    ),
  );
  const pop = openPopover(anchorEl.getBoundingClientRect(), content, { className: 'menu-popover' });
}
