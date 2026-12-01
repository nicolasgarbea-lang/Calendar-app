// Small SVG column chart (optionally stacked) with a legend, hover/focus
// tooltips and a table view. No chart library needed.

import { h } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

const BAR_MAX = 24; // px, columns never get thicker than this
const GAP = 2; // px of surface between stacked segments
const RADIUS = 4; // rounded data end

/** A "nice" axis maximum and tick step. */
function niceScale(max, steps) {
  const target = max / 4;
  const step = steps.find((s) => s >= target) ?? steps[steps.length - 1] * Math.ceil(target / steps[steps.length - 1]);
  return { step, max: Math.max(step, Math.ceil(max / step) * step) };
}

const COUNT_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
export const MINUTE_STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 360, 480, 600, 900, 1200, 1800, 2400, 3000, 6000, 12000];

function columnPath(x, top, w, bottom, rounded) {
  const r = rounded ? Math.min(RADIUS, w / 2, bottom - top) : 0;
  return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
}

/**
 * @param {HTMLElement} container must already be in the document (its width is measured)
 * @param {object} o
 *   categories: [{ label: axis text ('' to skip), title: tooltip heading }]
 *   series:     [{ id, name, light, dark }]   bottom-to-top stacking order
 *   value(i, seriesId) => number
 *   format(v) => string, tick(v) => string, steps: nice tick steps
 *   tooltipExtra?(i) => string   extra line in the tooltip
 *   ariaLabel: description of the chart
 */
export function columnChart(container, o) {
  container.replaceChildren();
  const { categories, series } = o;
  const width = Math.max(280, container.clientWidth);
  const height = 210;
  const m = { top: 10, right: 8, bottom: 26, left: 48 };
  const plotW = width - m.left - m.right;
  const plotH = height - m.top - m.bottom;
  const n = categories.length;

  const totals = categories.map((_, i) => series.reduce((sum, s) => sum + (o.value(i, s.id) || 0), 0));
  const { step, max } = niceScale(Math.max(...totals, 0) || 1, o.steps || COUNT_STEPS);
  const y = (v) => m.top + plotH - (v / max) * plotH;
  const band = plotW / n;
  const barW = Math.max(3, Math.min(BAR_MAX, band * 0.62));

  // Legend (only when there is more than one series).
  if (series.length >= 2) {
    container.append(
      h(
        'div',
        { class: 'chart-legend' },
        series.map((s) =>
          h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch', style: { '--c-light': s.light, '--c-dark': s.dark } }), s.name),
        ),
      ),
    );
  }

  const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': o.ariaLabel || '' });

  // Gridlines and y ticks.
  for (let v = 0; v <= max + 1e-9; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    root.append(svg('line', { x1: m.left, x2: width - m.right, y1: yy, y2: yy, class: v === 0 ? 'chart-baseline' : 'chart-grid' }));
    const t = svg('text', { x: m.left - 8, y: yy + 4, class: 'chart-tick', 'text-anchor': 'end' });
    t.textContent = (o.tick || String)(v);
    root.append(t);
  }

  // Columns.
  const groups = [];
  categories.forEach((cat, i) => {
    const g = svg('g', { class: 'chart-col' });
    const x = m.left + i * band + (band - barW) / 2;
    let base = y(0);
    const drawn = series.filter((s) => (o.value(i, s.id) || 0) > 0);
    drawn.forEach((s, k) => {
      const v = o.value(i, s.id);
      const segH = (v / max) * plotH;
      const bottom = k === 0 ? base : base - GAP;
      const top = Math.min(bottom - 1, base - segH);
      const isTop = k === drawn.length - 1;
      const p = svg('path', { d: columnPath(x, top, barW, bottom, isTop), class: 'series-fill' });
      p.style.setProperty('--c-light', s.light);
      p.style.setProperty('--c-dark', s.dark);
      g.append(p);
      base = top;
    });
    if (cat.label) {
      const t = svg('text', { x: m.left + i * band + band / 2, y: height - 8, class: 'chart-tick', 'text-anchor': 'middle' });
      t.textContent = cat.label;
      g.append(t);
    }
    // The whole band is the hover/focus target, not just the painted column.
    const hit = svg('rect', { x: m.left + i * band, y: m.top, width: band, height: plotH, class: 'chart-hit', tabindex: '0' });
    hit.setAttribute('aria-label', `${cat.title}: ${(o.format || String)(totals[i])}`);
    g.append(hit);
    groups.push({ g, hit, x: m.left + i * band + band / 2, top: base });
    root.append(g);
  });

  const plot = h('div', { class: 'chart-plot' }, root);
  const tip = h('div', { class: 'chart-tooltip', hidden: true });
  plot.append(tip);
  container.append(plot);

  const show = (i) => {
    groups.forEach((gr, j) => gr.g.classList.toggle('dim', j !== i));
    tip.replaceChildren(
      h('div', { class: 'tip-title' }, categories[i].title),
      series.length > 1 ? h('div', { class: 'tip-row total' }, h('strong', null, (o.format || String)(totals[i])), h('span', null, 'Total')) : null,
      ...series
        .slice()
        .reverse()
        .filter((s) => series.length === 1 || (o.value(i, s.id) || 0) > 0)
        .map((s) =>
          h(
            'div',
            { class: 'tip-row' },
            h('span', { class: 'tip-key', style: { '--c-light': s.light, '--c-dark': s.dark } }),
            h('strong', null, (o.format || String)(o.value(i, s.id) || 0)),
            series.length > 1 ? h('span', null, s.name) : null,
          ),
        ),
      o.tooltipExtra ? h('div', { class: 'tip-extra' }, o.tooltipExtra(i)) : null,
    );
    tip.hidden = false;
    const gx = groups[i].x;
    const tw = tip.offsetWidth;
    const left = Math.min(Math.max(0, gx - tw / 2), width - tw);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, groups[i].top - tip.offsetHeight - 8)}px`;
  };
  const hide = () => {
    tip.hidden = true;
    groups.forEach((gr) => gr.g.classList.remove('dim'));
  };
  groups.forEach((gr, i) => {
    gr.hit.addEventListener('pointerenter', () => show(i));
    gr.hit.addEventListener('focus', () => show(i));
    gr.hit.addEventListener('pointerleave', hide);
    gr.hit.addEventListener('blur', hide);
  });

  // Table view: every value, without needing to hover.
  container.append(
    h(
      'details',
      { class: 'chart-table' },
      h('summary', null, 'Show as table'),
      h(
        'table',
        null,
        h('thead', null, h('tr', null, h('th', null, ''), series.map((s) => h('th', null, s.name)), series.length > 1 ? h('th', null, 'Total') : null)),
        h(
          'tbody',
          null,
          categories.map((cat, i) =>
            h(
              'tr',
              null,
              h('th', null, cat.title),
              series.map((s) => h('td', null, (o.format || String)(o.value(i, s.id) || 0))),
              series.length > 1 ? h('td', null, (o.format || String)(totals[i])) : null,
            ),
          ),
        ),
      ),
    ),
  );
}
