// Shared pointer handling for day-based surfaces (month grid, all-day row):
// click/drag on empty days to select a range, click a bar to open it, drag a
// bar to move it to another day.

import { addDays, dateKey, diffDays, parseDateKey } from '../lib/dates.js';

const DRAG_THRESHOLD = 4;

/**
 * @param {HTMLElement} container element containing [data-date] cells and .bar elements
 * @param {object} o
 *   occById: Map<string, occurrence>
 *   onSelectRange({ start, end, rect, clear })   end is exclusive
 *   onOpen(occ, rect), onEdit(occ), onMove(occ, newStart, newEnd)
 *   onDayClick?(date, event)  optional hook; return true to stop default handling
 */
export function attachDayInteractions(container, o) {
  const cellAt = (x, y) => {
    for (const el of document.elementsFromPoint(x, y)) {
      if (!container.contains(el)) continue;
      const cell = el.closest('[data-date]');
      if (cell && container.contains(cell)) return cell;
    }
    return null;
  };

  const highlight = (from, to, cls) => {
    const a = dateKey(from);
    const b = dateKey(to);
    for (const cell of container.querySelectorAll('[data-date]')) {
      const k = cell.dataset.date;
      cell.classList.toggle(cls, k >= a && k <= b);
    }
  };
  const clearHighlight = (cls) => {
    for (const cell of container.querySelectorAll(`.${cls}`)) cell.classList.remove(cls);
  };

  container.addEventListener('dblclick', (e) => {
    const bar = e.target.closest('.bar');
    if (bar && o.occById.has(bar.dataset.occ)) o.onEdit(o.occById.get(bar.dataset.occ));
  });

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, a, .no-drag')) return;
    const bar = e.target.closest('.bar');
    const startCell = cellAt(e.clientX, e.clientY);
    if (!startCell) return;
    e.preventDefault();
    container.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const y0 = e.clientY;
    const anchor = parseDateKey(startCell.dataset.date);
    let current = anchor;
    let dragging = false;

    const occ = bar ? o.occById.get(bar.dataset.occ) : null;
    const lastDay = occ ? (occ.allDay ? addDays(occ.end, -1) : occ.end) : null;
    const span = occ ? Math.max(0, diffDays(occ.start, lastDay > occ.start ? lastDay : occ.start)) : 0;

    if (!occ) highlight(anchor, anchor, 'selecting');

    const move = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) > DRAG_THRESHOLD) {
        dragging = true;
        if (occ) container.querySelectorAll(`.bar[data-occ="${CSS.escape(bar.dataset.occ)}"]`).forEach((b) => b.classList.add('dragging'));
      }
      const cell = cellAt(ev.clientX, ev.clientY);
      if (!cell) return;
      current = parseDateKey(cell.dataset.date);
      if (occ) {
        if (dragging) {
          const delta = diffDays(anchor, current);
          const s = addDays(occ.start, delta);
          highlight(s, addDays(s, span), 'drop-target');
        }
      } else {
        const [a, b] = current < anchor ? [current, anchor] : [anchor, current];
        highlight(a, b, 'selecting');
      }
    };

    const up = () => {
      container.removeEventListener('pointermove', move);
      container.removeEventListener('pointerup', up);
      container.removeEventListener('pointercancel', up);
      if (occ) {
        clearHighlight('drop-target');
        container.querySelectorAll('.bar.dragging').forEach((b) => b.classList.remove('dragging'));
        const delta = diffDays(anchor, current);
        if (dragging && delta !== 0) {
          o.onMove(occ, addDays(occ.start, delta), addDays(occ.end, delta));
        } else if (!dragging) {
          o.onOpen(occ, bar.getBoundingClientRect());
        }
        return;
      }
      const [a, b] = current < anchor ? [current, anchor] : [anchor, current];
      const endCell = container.querySelector(`[data-date="${dateKey(current)}"]`) || startCell;
      o.onSelectRange({
        start: a,
        end: addDays(b, 1),
        rect: endCell.getBoundingClientRect(),
        clear: () => clearHighlight('selecting'),
      });
    };

    container.addEventListener('pointermove', move);
    container.addEventListener('pointerup', up);
    container.addEventListener('pointercancel', up);
  });
}
