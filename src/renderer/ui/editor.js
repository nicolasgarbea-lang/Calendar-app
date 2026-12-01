// Full event form (title, time, repeat, location, reminder, notes...).

import { addDays, addMinutes, combine, dateKey, format, parseDateKey, timeValue } from '../lib/dates.js';
import { describeRecurrence, nthWeekdayOf } from '../lib/recurrence.js';
import { store } from '../store.js';
import { h } from './dom.js';
import { openModal } from './dialog.js';
import { icons } from './icons.js';

export const REMINDER_OPTIONS = [
  { value: '', label: "Don't remind me" },
  { value: '0', label: 'At time of event' },
  { value: '5', label: '5 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '120', label: '2 hours before' },
  { value: '720', label: '12 hours before' },
  { value: '1440', label: '1 day before' },
  { value: '10080', label: '1 week before' },
];

export const SHOW_AS_OPTIONS = [
  { value: 'free', label: 'Free' },
  { value: 'tentative', label: 'Tentative' },
  { value: 'busy', label: 'Busy' },
  { value: 'oof', label: 'Away' },
];

const NTH_LABELS = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };

const option = (value, label, selected) => h('option', { value, selected: String(value) === String(selected) }, label);

/**
 * @param {object} o
 *   heading: string
 *   draft: { title, calendarId, allDay, start: Date, end: Date, location, description,
 *            reminder, showAs, recurrence }
 *   allowRecurrence: boolean
 *   onSave(draft), onDelete?()
 */
export function openEditor({ heading, draft, allowRecurrence = true, onSave, onDelete }) {
  const d = { ...draft, recurrence: draft.recurrence ? { ...draft.recurrence } : null };
  const weekStartsOn = store.settings.weekStartsOn;

  // ----- Fields -----
  const title = h('input', {
    class: 'input title-input',
    type: 'text',
    placeholder: 'Add a title',
    value: d.title || '',
    'aria-label': 'Title',
    autofocus: true,
  });

  const calendarSelect = h(
    'select',
    { class: 'input', 'aria-label': 'Calendar' },
    store.calendars.map((c) => option(c.id, c.name, d.calendarId)),
  );
  const calendarDot = h('span', { class: 'cal-dot' });
  const syncCalendarDot = () => {
    calendarDot.style.background = store.calendar(calendarSelect.value)?.color || '#0f6cbd';
  };

  const startDate = h('input', { class: 'input', type: 'date', 'aria-label': 'Start date' });
  const startTime = h('input', { class: 'input time', type: 'time', 'aria-label': 'Start time' });
  const endDate = h('input', { class: 'input', type: 'date', 'aria-label': 'End date' });
  const endTime = h('input', { class: 'input time', type: 'time', 'aria-label': 'End time' });
  const allDay = h('input', { type: 'checkbox', checked: !!d.allDay });
  const timeError = h('div', { class: 'field-error', hidden: true }, 'The end must be after the start.');

  const location = h('input', {
    class: 'input',
    type: 'text',
    placeholder: 'Add a location',
    value: d.location || '',
    'aria-label': 'Location',
  });
  const reminder = h(
    'select',
    { class: 'input', 'aria-label': 'Reminder' },
    REMINDER_OPTIONS.map((r) => option(r.value, r.label, d.reminder ?? '')),
  );
  const showAs = h(
    'select',
    { class: 'input', 'aria-label': 'Show as' },
    SHOW_AS_OPTIONS.map((s) => option(s.value, s.label, d.showAs || 'busy')),
  );
  const description = h('textarea', {
    class: 'input notes',
    placeholder: 'Add a description',
    rows: 5,
    'aria-label': 'Description',
  });
  description.value = d.description || '';

  // ----- Times -----
  const writeTimes = () => {
    startDate.value = dateKey(d.start);
    startTime.value = timeValue(d.start);
    // All-day ends are exclusive internally, but shown inclusively.
    const shownEnd = d.allDay ? addDays(d.end, -1) : d.end;
    endDate.value = dateKey(shownEnd < d.start ? d.start : shownEnd);
    endTime.value = timeValue(d.end);
    startTime.hidden = endTime.hidden = !!d.allDay;
  };
  const readTimes = () => {
    if (d.allDay) {
      d.start = parseDateKey(startDate.value);
      d.end = addDays(parseDateKey(endDate.value), 1);
    } else {
      d.start = combine(startDate.value, startTime.value);
      d.end = combine(endDate.value, endTime.value);
    }
  };
  const validate = () => {
    const bad = !(d.end > d.start) && !(d.end.getTime() === d.start.getTime() && !d.allDay);
    timeError.hidden = !bad;
    endDate.classList.toggle('invalid', bad);
    endTime.classList.toggle('invalid', bad);
    return !bad;
  };

  // Moving the start keeps the duration, like Outlook.
  const onStartChange = () => {
    if (!startDate.value || (!d.allDay && !startTime.value)) return;
    const duration = d.end - d.start;
    const newStart = d.allDay ? parseDateKey(startDate.value) : combine(startDate.value, startTime.value);
    d.start = newStart;
    d.end = new Date(newStart.getTime() + duration);
    if (d.allDay) d.end = parseDateKey(dateKey(d.end));
    writeTimes();
    validate();
    renderRepeat();
  };
  const onEndChange = () => {
    if (!endDate.value || (!d.allDay && !endTime.value)) return;
    readTimes();
    validate();
  };
  startDate.addEventListener('change', onStartChange);
  startTime.addEventListener('change', onStartChange);
  endDate.addEventListener('change', onEndChange);
  endTime.addEventListener('change', onEndChange);

  allDay.addEventListener('change', () => {
    d.allDay = allDay.checked;
    if (d.allDay) {
      d.start = parseDateKey(dateKey(d.start));
      const lastDay = parseDateKey(dateKey(addMinutes(d.end, -1)));
      d.end = addDays(lastDay < d.start ? d.start : lastDay, 1);
    } else {
      const s = new Date(d.start);
      s.setHours(9, 0, 0, 0);
      d.start = s;
      d.end = addMinutes(s, store.settings.defaultDuration || 30);
    }
    writeTimes();
    validate();
  });

  // ----- Repeat -----
  const repeatSelect = h(
    'select',
    { class: 'input', 'aria-label': 'Repeat' },
    option('none', "Don't repeat", d.recurrence ? d.recurrence.freq : 'none'),
    option('daily', 'Daily', d.recurrence?.freq),
    option('weekly', 'Weekly', d.recurrence?.freq),
    option('monthly', 'Monthly', d.recurrence?.freq),
    option('yearly', 'Yearly', d.recurrence?.freq),
  );
  const repeatPanel = h('div', { class: 'repeat-panel' });

  const unitFor = { daily: ['day', 'days'], weekly: ['week', 'weeks'], monthly: ['month', 'months'], yearly: ['year', 'years'] };

  function renderRepeat() {
    repeatPanel.replaceChildren();
    const r = d.recurrence;
    repeatPanel.hidden = !r;
    if (!r) return;

    const interval = h('input', {
      class: 'input narrow',
      type: 'number',
      min: 1,
      max: 99,
      value: r.interval || 1,
      'aria-label': 'Repeat interval',
      oninput: (e) => {
        r.interval = Math.max(1, Math.min(99, Number(e.target.value) || 1));
        summary.textContent = describeRecurrence(r, d.start);
      },
    });
    const [one, many] = unitFor[r.freq];
    repeatPanel.append(
      h('div', { class: 'repeat-row' }, h('span', null, 'Every'), interval, h('span', null, (r.interval || 1) > 1 ? many : `${one}(s)`)),
    );

    if (r.freq === 'weekly') {
      r.byDay = r.byDay && r.byDay.length ? r.byDay : [d.start.getDay()];
      const chips = h('div', { class: 'day-chips', role: 'group', 'aria-label': 'Days of the week' });
      for (let i = 0; i < 7; i++) {
        const wd = (weekStartsOn + i) % 7;
        const name = format.weekdayShort(new Date(2023, 0, 1 + wd));
        chips.append(
          h(
            'button',
            {
              type: 'button',
              class: `day-chip${r.byDay.includes(wd) ? ' on' : ''}`,
              'aria-pressed': String(r.byDay.includes(wd)),
              title: format.weekdayLong(new Date(2023, 0, 1 + wd)),
              onclick: (e) => {
                const on = r.byDay.includes(wd);
                if (on && r.byDay.length === 1) return; // keep at least one day
                r.byDay = on ? r.byDay.filter((x) => x !== wd) : [...r.byDay, wd];
                e.currentTarget.classList.toggle('on', !on);
                e.currentTarget.setAttribute('aria-pressed', String(!on));
                summary.textContent = describeRecurrence(r, d.start);
              },
            },
            name.slice(0, 2),
          ),
        );
      }
      repeatPanel.append(chips);
    }

    if (r.freq === 'monthly') {
      const { n, isLast } = nthWeekdayOf(d.start);
      const nth = n > 4 || (isLast && r.nth === -1) ? -1 : n;
      const wdName = format.weekdayLong(d.start);
      const name = `monthly-mode-${Math.random().toString(36).slice(2)}`;
      const mk = (value, label) =>
        h(
          'label',
          { class: 'radio' },
          h('input', {
            type: 'radio',
            name,
            value,
            checked: (r.monthlyMode || 'day') === value,
            onchange: () => {
              r.monthlyMode = value;
              if (value === 'weekday') {
                r.byDay = [d.start.getDay()];
                r.nth = nth;
              } else {
                delete r.byDay;
                delete r.nth;
              }
              summary.textContent = describeRecurrence(r, d.start);
            },
          }),
          label,
        );
      if (r.monthlyMode === 'weekday') {
        r.byDay = [d.start.getDay()];
        r.nth = nth;
      }
      repeatPanel.append(
        h(
          'div',
          { class: 'repeat-col' },
          mk('day', `On day ${d.start.getDate()}`),
          mk('weekday', `On the ${NTH_LABELS[nth]} ${wdName}`),
        ),
      );
    }

    // Ends
    const endMode = r.until ? 'until' : r.count ? 'count' : 'never';
    const untilInput = h('input', {
      class: 'input',
      type: 'date',
      value: r.until || dateKey(addDays(d.start, 90)),
      'aria-label': 'Repeat until',
      hidden: endMode !== 'until',
      onchange: (e) => {
        if (e.target.value) r.until = e.target.value;
        summary.textContent = describeRecurrence(r, d.start);
      },
    });
    const countInput = h('input', {
      class: 'input narrow',
      type: 'number',
      min: 1,
      max: 999,
      value: r.count || 10,
      'aria-label': 'Number of occurrences',
      hidden: endMode !== 'count',
      oninput: (e) => {
        r.count = Math.max(1, Number(e.target.value) || 1);
        summary.textContent = describeRecurrence(r, d.start);
      },
    });
    const timesLabel = h('span', { hidden: endMode !== 'count' }, 'times');
    const endSelect = h(
      'select',
      {
        class: 'input',
        'aria-label': 'Repeat ends',
        onchange: (e) => {
          delete r.until;
          delete r.count;
          if (e.target.value === 'until') r.until = untilInput.value;
          if (e.target.value === 'count') r.count = Number(countInput.value) || 10;
          untilInput.hidden = e.target.value !== 'until';
          countInput.hidden = timesLabel.hidden = e.target.value !== 'count';
          summary.textContent = describeRecurrence(r, d.start);
        },
      },
      option('never', 'No end date', endMode),
      option('until', 'End by', endMode),
      option('count', 'End after', endMode),
    );
    repeatPanel.append(
      h('div', { class: 'repeat-row' }, h('span', null, 'Ends'), endSelect, untilInput, countInput, timesLabel),
    );
    const summary = h('div', { class: 'repeat-summary' }, describeRecurrence(r, d.start));
    repeatPanel.append(summary);
  }

  repeatSelect.addEventListener('change', () => {
    const v = repeatSelect.value;
    d.recurrence = v === 'none' ? null : { freq: v, interval: 1, ...(v === 'monthly' ? { monthlyMode: 'day' } : {}) };
    renderRepeat();
  });

  // ----- Layout -----
  const row = (icon, ...content) => h('div', { class: 'form-row' }, h('span', { class: 'form-icon', html: icon }), h('div', { class: 'form-content' }, content));

  const content = h(
    'form',
    { class: 'event-form', onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'title-row' }, title),
    row(icons.calendar, h('div', { class: 'with-dot' }, calendarDot, calendarSelect)),
    row(
      icons.clock,
      h(
        'div',
        { class: 'time-grid' },
        h('span', { class: 'time-label' }, 'Start'),
        h('div', { class: 'time-inputs' }, startDate, startTime),
        h('span', { class: 'time-label' }, 'End'),
        h('div', { class: 'time-inputs' }, endDate, endTime),
      ),
      h('label', { class: 'checkbox' }, allDay, 'All day'),
      timeError,
    ),
    allowRecurrence ? row(icons.repeat, repeatSelect, repeatPanel) : null,
    row(icons.location, location),
    row(icons.bell, h('div', { class: 'inline-fields' }, reminder, h('span', { class: 'inline-label' }, 'Show as'), showAs)),
    row(icons.notes, description),
  );

  let modal;
  const save = () => {
    if (!startDate.value || !endDate.value) return;
    readTimes();
    if (!validate()) return;
    const result = {
      title: title.value.trim(),
      calendarId: calendarSelect.value,
      allDay: d.allDay,
      start: d.start,
      end: d.end,
      location: location.value.trim(),
      description: description.value.trim(),
      reminder: reminder.value === '' ? null : Number(reminder.value),
      showAs: showAs.value,
      recurrence: allowRecurrence ? cleanRecurrence(d.recurrence, d.start) : null,
    };
    modal.close(true);
    onSave(result);
  };

  const footer = [
    onDelete
      ? h(
          'button',
          { class: 'btn danger-subtle', type: 'button', onclick: () => { modal.close(false); onDelete(); } },
          h('span', { html: icons.delete }),
          'Delete',
        )
      : null,
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn', type: 'button', onclick: () => modal.close(false) }, 'Discard'),
    h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save'),
  ];

  content.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
      e.preventDefault();
      save();
    } else if (e.key === 'Enter' && e.target === title) {
      e.preventDefault();
      save();
    }
  });
  calendarSelect.addEventListener('change', syncCalendarDot);

  writeTimes();
  syncCalendarDot();
  renderRepeat();
  modal = openModal({ title: heading, content, footer, className: 'modal-editor' });
  return modal;
}

function cleanRecurrence(r, start) {
  if (!r) return null;
  const out = { freq: r.freq, interval: Math.max(1, r.interval || 1) };
  if (r.freq === 'weekly') out.byDay = r.byDay && r.byDay.length ? [...r.byDay] : [start.getDay()];
  if (r.freq === 'monthly') {
    out.monthlyMode = r.monthlyMode || 'day';
    if (out.monthlyMode === 'weekday') {
      out.byDay = [start.getDay()];
      out.nth = r.nth ?? nthWeekdayOf(start).n;
    }
  }
  if (r.until) out.until = r.until;
  else if (r.count) out.count = r.count;
  return out;
}
