// Modal dialogs, confirmation prompts, popovers and toasts.

import { h } from './dom.js';
import { icons } from './icons.js';

const modalStack = [];

/** Opens a modal dialog. Returns { el, body, close }. */
export function openModal({ title, content, footer, className = '', onClose, labelledBy } = {}) {
  const previousFocus = document.activeElement;
  const closeBtn = h('button', { class: 'icon-btn', title: 'Close', 'aria-label': 'Close', html: icons.close });
  const titleId = labelledBy || `modal-title-${Math.random().toString(36).slice(2)}`;
  const modal = h(
    'div',
    { class: `modal ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    title ? h('div', { class: 'modal-header' }, h('h2', { id: titleId }, title), closeBtn) : null,
    h('div', { class: 'modal-body' }, content),
    footer ? h('div', { class: 'modal-footer' }, footer) : null,
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, modal);
  let closed = false;

  const close = (result) => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    const i = modalStack.indexOf(entry);
    if (i >= 0) modalStack.splice(i, 1);
    // Restore focus after the current key event finishes, so an Enter that
    // closed the dialog can't also "click" the button that opened it.
    if (previousFocus && previousFocus.focus) setTimeout(() => previousFocus.focus());
    onClose?.(result);
  };
  const entry = { close, el: modal };
  modalStack.push(entry);

  closeBtn.addEventListener('click', () => close(null));
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop) close(null);
  });
  document.getElementById('overlay-root').append(backdrop);
  requestAnimationFrame(() => {
    const first = modal.querySelector('[autofocus], input, select, textarea, button.primary');
    (first || modal).focus?.();
  });
  return { el: modal, close };
}

export function hasOpenModal() {
  return modalStack.length > 0;
}

export function closeTopModal() {
  const top = modalStack[modalStack.length - 1];
  if (top) top.close(null);
  return !!top;
}

/**
 * Asks the user to choose. buttons: [{ label, value, variant: 'primary'|'danger'|undefined }]
 * Resolves to the chosen value, or null if dismissed.
 */
export function confirmDialog({ title, message, buttons }) {
  return new Promise((resolve) => {
    let m;
    const footer = buttons.map((b) =>
      h('button', { class: `btn ${b.variant || ''}`, onclick: () => m.close(b.value) }, b.label),
    );
    m = openModal({
      title,
      className: 'modal-small',
      content: message ? h('p', { class: 'modal-message' }, message) : null,
      footer,
      onClose: resolve,
    });
  });
}

/** Asks for a line of text. Resolves to the string, or null if cancelled. */
export function promptDialog({ title, label, value = '', placeholder = '', okLabel = 'OK' }) {
  return new Promise((resolve) => {
    let m;
    const input = h('input', { class: 'input', type: 'text', value, placeholder, 'aria-label': label || title });
    const submit = () => {
      const v = input.value.trim();
      if (v) m.close(v);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    m = openModal({
      title,
      className: 'modal-small',
      content: h('label', { class: 'field' }, label ? h('span', { class: 'field-label' }, label) : null, input),
      footer: [
        h('button', { class: 'btn', onclick: () => m.close(null) }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: submit }, okLabel),
      ],
      onClose: resolve,
    });
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  });
}

// ---------- Popovers ----------

let activePopover = null;

export function closePopover() {
  if (activePopover) activePopover.close();
}

export function hasPopover() {
  return !!activePopover;
}

/**
 * Shows floating content next to an anchor rectangle.
 * placement: 'side' (right, else left) or 'below'.
 */
export function openPopover(anchor, content, { className = '', placement = 'side', onClose } = {}) {
  closePopover();
  const el = h('div', { class: `popover ${className}`, role: 'dialog' }, content);
  document.getElementById('overlay-root').append(el);

  const position = () => {
    const r = anchor;
    const { innerWidth: vw, innerHeight: vh } = window;
    const w = el.offsetWidth;
    const ht = el.offsetHeight;
    const gap = 8;
    let left;
    let top;
    if (placement === 'below') {
      left = Math.min(Math.max(8, r.left), vw - w - 8);
      top = r.bottom + 4;
      if (top + ht > vh - 8) top = Math.max(8, r.top - ht - 4);
    } else {
      left = r.right + gap;
      if (left + w > vw - 8) left = r.left - w - gap;
      if (left < 8) left = Math.min(Math.max(8, r.left + (r.width - w) / 2), vw - w - 8);
      top = Math.min(Math.max(8, r.top), vh - ht - 8);
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };
  position();

  const onDown = (e) => {
    if (!el.contains(e.target) && !e.target.closest?.('.modal-backdrop')) close();
  };
  const onResize = () => close();
  setTimeout(() => document.addEventListener('pointerdown', onDown, true));
  window.addEventListener('resize', onResize);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.remove();
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('resize', onResize);
    if (activePopover === handle) activePopover = null;
    onClose?.();
  };
  const handle = { el, close, reposition: position };
  activePopover = handle;
  return handle;
}

// ---------- Toasts ----------

export function toast(message, { action, duration = 5000 } = {}) {
  const root = document.getElementById('toast-root');
  const el = h(
    'div',
    { class: 'toast', role: 'status' },
    h('span', null, message),
    action
      ? h(
          'button',
          {
            class: 'btn link',
            onclick: () => {
              action.onClick();
              el.remove();
            },
          },
          action.label,
        )
      : null,
  );
  root.append(el);
  while (root.children.length > 3) root.firstElementChild.remove();
  setTimeout(() => el.classList.add('leaving'), duration);
  setTimeout(() => el.remove(), duration + 300);
}
