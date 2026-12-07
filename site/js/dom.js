// Small DOM helpers. Data only ever enters the page as text nodes or attributes, never as HTML.
import { safeUrl } from './core.js';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked' || k === 'indeterminate') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  // a <select> only accepts its value once the options exist
  if (tag === 'select' && props?.value !== undefined) el.value = props.value;
  return el;
}

export function link(url, text) {
  const href = safeUrl(url);
  return href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text || href) : null;
}

export const tagChips = (tags) => tags.map((t) => h('span', { class: 'tag' }, t));

export function download(filename, text, type = 'text/plain') {
  const blob = new Blob([type === 'text/csv' ? '﻿' : '', text], { type: `${type};charset=utf-8` });
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Modal built on <dialog>. Returns {close}. */
export function modal(title, ...body) {
  const dialog = h('dialog', { class: 'modal' });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    h('header', null, h('h2', null, title), h('button', { type: 'button', class: 'ghost', onClick: close, 'aria-label': 'Close' }, '✕')),
    h('div', { class: 'modal-body' }, body),
  );
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { close, dialog };
}

export function toast(message) {
  const el = h('div', { class: 'toast', role: 'status' }, message);
  (document.querySelector('dialog[open]') || document.body).append(el);
  setTimeout(() => el.remove(), 4000);
}
