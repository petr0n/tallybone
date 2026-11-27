// app/src/dom.js — tiny DOM helpers shared by the screen modules.

// Build an element from a trusted HTML string (static markup only, never user
// input). Returns the first element node.
export function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content.firstElementChild;
}

// Escape text for use inside html(). Player names come from other phones, so
// anything a person typed goes through this (or textContent) — never raw.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

// localStorage throws in private mode and when storage is blocked; nothing the
// app keeps there is worth failing over.
export const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const safeDel = (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } };
