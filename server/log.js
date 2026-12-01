// Simple app log: printed in Terminal and appended to data/logs/app.log (viewable with the Logs button).
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './db.js';

const dir = path.join(DATA, 'logs');
fs.mkdirSync(dir, { recursive: true });
export const LOG_FILE = path.join(dir, 'app.log');
const MAX = 2 * 1024 * 1024;

const fmt = (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

export function log(level, msg, extra) {
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${msg}${extra !== undefined ? ' | ' + fmt(extra) : ''}`;
  (level === 'error' ? console.error : console.log)(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX) fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch { /* logging must never break the app */ }
}

export function tail(n = 300) {
  try { return fs.readFileSync(LOG_FILE, 'utf8').trimEnd().split('\n').slice(-n).join('\n'); } catch { return ''; }
}

export const short = (s, n = 300) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
