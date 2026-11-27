// src/config.js
// Base URL used to build join links + QR codes (`${JOIN_URL_BASE}/?j=CODE`).
// Defaults to wherever the app is served from, so it is correct locally (LAN)
// and in production (tallybone.com) with no per-environment edit.
export const JOIN_URL_BASE =
  typeof location !== 'undefined' ? location.origin : 'https://tallybone.com';
