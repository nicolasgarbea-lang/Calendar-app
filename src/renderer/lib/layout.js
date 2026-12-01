// Layout algorithms for placing events on screen.

/**
 * Side-by-side layout for overlapping timed events within one day column.
 * Input items need numeric `top` and `bottom` (e.g. minutes into the day).
 * Each item gets `col`, `cols` and `span` so that
 *   left  = col / cols
 *   width = span / cols
 */
export function layoutColumns(items) {
  const sorted = [...items].sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let cluster = [];
  let columns = []; // each column: array of items
  let clusterEnd = -Infinity;

  const finish = () => {
    const cols = columns.length;
    for (const it of cluster) {
      it.cols = cols;
      // Let an event stretch into free columns to its right.
      let span = 1;
      for (let c = it.col + 1; c < cols; c++) {
        const blocked = columns[c].some((o) => o.top < it.bottom && o.bottom > it.top);
        if (blocked) break;
        span++;
      }
      it.span = span;
    }
    cluster = [];
    columns = [];
  };

  for (const it of sorted) {
    if (it.top >= clusterEnd && cluster.length) finish();
    let placed = false;
    for (let c = 0; c < columns.length; c++) {
      const last = columns[c][columns[c].length - 1];
      if (last.bottom <= it.top) {
        columns[c].push(it);
        it.col = c;
        placed = true;
        break;
      }
    }
    if (!placed) {
      it.col = columns.length;
      columns.push([it]);
    }
    cluster.push(it);
    clusterEnd = cluster.length === 1 ? it.bottom : Math.max(clusterEnd, it.bottom);
  }
  if (cluster.length) finish();
  return sorted;
}

/**
 * Stacks multi-day bars into horizontal lanes.
 * Items need `startIdx` and `endIdx` (inclusive day indexes). Adds `lane`.
 */
export function layoutLanes(items) {
  const sorted = [...items].sort(
    (a, b) =>
      a.startIdx - b.startIdx ||
      b.endIdx - b.startIdx - (a.endIdx - a.startIdx) ||
      (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) ||
      a.start - b.start,
  );
  const lanes = []; // lanes[i] = array of occupied [startIdx, endIdx]
  for (const it of sorted) {
    let lane = 0;
    while (lanes[lane] && lanes[lane].some(([s, e]) => it.startIdx <= e && it.endIdx >= s)) lane++;
    (lanes[lane] ||= []).push([it.startIdx, it.endIdx]);
    it.lane = lane;
  }
  return { items: sorted, laneCount: lanes.length };
}
