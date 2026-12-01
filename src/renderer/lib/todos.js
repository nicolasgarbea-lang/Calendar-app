// To-do lists attached to events.
//
// Stored on the event as:
//   todos:    [{ id, text, done }]            (`done` is used for one-off events)
//   todoDone: { 'YYYY-MM-DD': [todoId, ...] } (completion per occurrence, for recurring events)
//
// A recurring event's task list is a template: every occurrence gets the same
// tasks, but ticking them off only affects that one occurrence.

/** The tasks of one occurrence, with their done state: [{ id, text, done }]. */
export function todosFor(event, occurrenceKey) {
  const list = event.todos || [];
  if (!list.length) return [];
  if (event.recurrence) {
    const done = new Set((event.todoDone || {})[occurrenceKey] || []);
    return list.map((t) => ({ id: t.id, text: t.text, done: done.has(t.id) }));
  }
  return list.map((t) => ({ id: t.id, text: t.text, done: !!t.done }));
}

/** { done, total } for one occurrence. */
export function todoProgress(event, occurrenceKey) {
  const items = todosFor(event, occurrenceKey);
  return { done: items.filter((t) => t.done).length, total: items.length };
}

/** Marks a task done/undone for one occurrence. Mutates the event. */
export function setTodoDone(event, occurrenceKey, todoId, done) {
  if (event.recurrence) {
    event.todoDone ||= {};
    const set = new Set(event.todoDone[occurrenceKey] || []);
    if (done) set.add(todoId);
    else set.delete(todoId);
    if (set.size) event.todoDone[occurrenceKey] = [...set];
    else delete event.todoDone[occurrenceKey];
  } else {
    const t = (event.todos || []).find((x) => x.id === todoId);
    if (t) t.done = !!done;
  }
}

/**
 * Replaces an event's task list (e.g. after editing it in the event form),
 * keeping per-occurrence completion only for tasks that still exist.
 */
export function replaceTodos(event, todos) {
  event.todos = todos.filter((t) => t.text.trim()).map((t) => ({ id: t.id, text: t.text.trim(), done: !!t.done }));
  if (event.recurrence) {
    for (const t of event.todos) delete t.done;
    const ids = new Set(event.todos.map((t) => t.id));
    for (const [key, list] of Object.entries(event.todoDone || {})) {
      const kept = list.filter((id) => ids.has(id));
      if (kept.length) event.todoDone[key] = kept;
      else delete event.todoDone[key];
    }
  } else {
    delete event.todoDone;
  }
}
