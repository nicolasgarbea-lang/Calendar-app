// The small month calendar in the left pane.

import { addDays, addMonths, dateKey, format, isSameDay, startOfMonth, startOfWeek } from '../lib/dates.js';
import { clear, h } from './dom.js';
import { icons } from './icons.js';

export class MiniCalendar {
  constructor(root, { onSelect }) {
    this.root = root;
    this.onSelect = onSelect;
    this.month = startOfMonth(new Date());
  }

  /** @param {{ selected: Date, rangeStart: Date, rangeEnd: Date, weekStartsOn: number, busyDays: Set<string> }} s */
  render(s) {
    this.state = s;
    const today = new Date();
    const gridStart = startOfWeek(this.month, s.weekStartsOn);

    const head = h(
      'div',
      { class: 'mini-head' },
      h('span', { class: 'mini-title' }, format.monthYear(this.month)),
      h('button', {
        class: 'icon-btn small',
        title: 'Previous month',
        'aria-label': 'Previous month',
        html: icons.chevronLeft,
        onclick: () => this.shift(-1),
      }),
      h('button', {
        class: 'icon-btn small',
        title: 'Next month',
        'aria-label': 'Next month',
        html: icons.chevronRight,
        onclick: () => this.shift(1),
      }),
    );

    const grid = h('div', { class: 'mini-grid', role: 'grid' });
    for (let i = 0; i < 7; i++) {
      grid.append(h('div', { class: 'mini-dow' }, format.weekdayNarrow(addDays(gridStart, i))));
    }
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i);
      const inRange = d >= s.rangeStart && d < s.rangeEnd;
      const cls = [
        'mini-day',
        d.getMonth() !== this.month.getMonth() && 'other',
        isSameDay(d, today) && 'today',
        inRange && 'in-range',
        inRange && isSameDay(d, s.rangeStart) && 'range-start',
        inRange && isSameDay(addDays(d, 1), s.rangeEnd) && 'range-end',
        isSameDay(d, s.selected) && 'selected',
        s.busyDays?.has(dateKey(d)) && 'busy',
      ]
        .filter(Boolean)
        .join(' ');
      grid.append(
        h(
          'button',
          { class: cls, title: format.fullDate(d), onclick: () => this.onSelect(d) },
          h('span', null, d.getDate()),
        ),
      );
    }
    clear(this.root).append(head, grid);
  }

  shift(n) {
    this.month = addMonths(this.month, n);
    this.render(this.state);
  }

  showMonthOf(d) {
    const m = startOfMonth(d);
    if (m.getTime() !== this.month.getTime()) this.month = m;
  }
}
