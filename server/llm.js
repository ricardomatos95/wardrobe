// Thin wrappers over Claude / Gemini / Ollama for "give me JSON back" calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { log, short } from './log.js';
import sharp from 'sharp';
import { cfg } from './config.js';
import { DATA } from './db.js';

export async function imgB64(file, dir = 'images', max = 768) {
  const buf = await sharp(path.join(DATA, dir, file)).resize(max, max, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
  return buf.toString('base64');
}

export function extractJson(text) {
  const t = String(text).replace(/```json|```/g, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const m = t.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error('Model did not return JSON');
  return JSON.parse(m[0]);
}

async function post(url, body, headers = {}, timeout = 120000) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}: ${txt.slice(0, 300)}`);
  return JSON.parse(txt);
}

// Runs a subscription CLI (Claude Code / Antigravity) once in print mode and returns its parsed JSON envelope.
// API-key variables are removed so the CLI uses your logged-in plan instead of billing a key.
function runCli({ name, bin, args, cwd, strip, timeout, howto, label = '' }) {
  const env = { ...process.env };
  for (const k of strip) delete env[k];
  const started = Date.now();
  const secs = () => ((Date.now() - started) / 1000).toFixed(1);
  // Log the command without the (long) prompt text, which is logged separately in short form.
  const shown = args.map((a, i) => (args[i - 1] === '-p' ? `"${short(a, 120)}"` : a)).join(' ');
  log('info', `${name} start${label ? ' [' + label + ']' : ''}`, `${bin} ${shown} (cwd ${cwd}, timeout ${timeout / 1000}s)`);
  return new Promise((resolve, reject) => {
    // detached: own process group, so a timeout can stop the CLI and anything it started
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '', err = '', timedOut = false;
    const killAll = (sig) => { try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* already gone */ } } };
    const timer = setTimeout(() => {
      timedOut = true; killAll('SIGTERM'); setTimeout(() => killAll('SIGKILL'), 5000).unref();
      log('error', `${name} killed by the app after ${secs()}s (time limit ${timeout / 1000}s)`, { stdout: short(out, 2000), stderr: short(err, 2000) });
      reject(new Error(`${name} took longer than ${timeout / 1000}s and was stopped. See Logs.`));
    }, timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => {
      clearTimeout(timer);
      log('error', `${name} could not start`, e.message);
      reject(new Error(e.code === 'ENOENT' ? `"${bin}" not found. ${howto}` : e.message));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const detail = { seconds: Number(secs()), exit: code, signal, stdout: short(out, 2000), stderr: short(err, 2000) };
      if (timedOut) return; // already logged and rejected
      const line = out.trim().split('\n').reverse().find((l) => l.trim().startsWith('{'));
      let j; try { j = JSON.parse(line); } catch {
        log('error', `${name} returned no JSON after ${secs()}s`, detail);
        return reject(new Error(`${name} failed after ${secs()}s (exit ${code}): ${(err || out).trim().slice(0, 300) || 'no output. Run it once in Terminal to check you are logged in.'}`));
      }
      const ok = !(j.is_error || (j.status && j.status !== 'SUCCESS'));
      const model = j.modelUsage ? Object.keys(j.modelUsage).join(',') : j.model;
      const summary = { seconds: detail.seconds, exit: code, status: j.status || j.subtype, model, turns: j.num_turns,
        reply: short(j.result ?? j.response ?? '', 3000), error: j.error ? short(j.error, 1000) : undefined, stderr: detail.stderr || undefined };
      log(ok ? 'info' : 'error', `${name} ${ok ? 'done' : 'returned an error'} after ${secs()}s`, summary);
      resolve({ j, stderr: err, seconds: secs() });
    });
  });
}

async function runClaudeCli(args, cwd, timeout = 180000) {
  const { j } = await runCli({ name: 'Claude CLI', bin: cfg.claudeBin(), args, cwd, strip: ['ANTHROPIC_API_KEY'], timeout,
    howto: 'Install Claude Code, run "claude" once in Terminal to log in, or set CLAUDE_BIN in .env to its full path (run "which claude").' });
  if (j.is_error) throw new Error(`Claude CLI: ${String(j.result || j.subtype || 'error').slice(0, 300)}`);
  return j.result || '';
}

// Antigravity CLI ("agy"), Google's replacement for Gemini CLI on Google AI Pro / Ultra plans.
const NO_SHELL = 'Do not run any shell or terminal commands (no ls, pwd, cat, cp or similar): they are blocked here and will make the task fail. ' +
  'Use your file viewing tool on the exact absolute paths given.';
export async function runAgy(prompt, cwd, { timeout = 240000, write = false, label = 'stylist' } = {}) {
  // Antigravity's own limit (default 5m) is set just under the app's, so Antigravity reports a timeout itself.
  const args = ['-p', `${NO_SHELL}\n\n${prompt}`, '--output-format', 'json', '--add-dir', cwd, '--print-timeout', `${Math.max(30, Math.floor(timeout / 1000) - 15)}s`];
  if (write) args.push('--mode', 'accept-edits'); // lets it save the generated image into the temp folder
  if (cfg.agySkipPermissions()) args.push('--dangerously-skip-permissions');
  if (cfg.agyModel()) args.push('--model', cfg.agyModel());
  const { j, stderr, seconds } = await runCli({ name: 'Antigravity CLI', label, bin: cfg.agyBin(), args, cwd, strip: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], timeout,
    howto: 'Install Antigravity CLI, run "agy" once in Terminal to sign in with your Google account, or set AGY_BIN in .env to its full path (run "which agy").' });
  if (j.status && j.status !== 'SUCCESS') {
    const why = String(j.error || stderr || '').trim().slice(0, 300);
    const hint = /auth|login|sign.?in|token|keyring|keychain/i.test(why)
      ? ' (Antigravity is not signed in for background use. In Terminal run: agy -p "hi" — if that fails, run agy, sign in with your Google account, then retry.)'
      : /permission/i.test(why) && !cfg.agySkipPermissions()
        ? ' (Antigravity tried an action that needs approval. If this keeps happening, set AGY_SKIP_PERMISSIONS=1 in .env and restart.)' : '';
    throw new Error(`Antigravity CLI ${j.status} after ${seconds}s: ${why}${hint} See Logs for details.`);
  }
  return j.response || '';
}

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobe-'));
const writeImages = (dir, images) => images.map((data, i) => { const f = `image${i + 1}.jpg`; fs.writeFileSync(path.join(dir, f), Buffer.from(data, 'base64')); return f; });
const JSON_ONLY = '\n\nReply with only the JSON. No explanation, no markdown fences.';

export const llm = {
  async claude(prompt, images = []) {
    if (!cfg.anthropicKey()) throw new Error('ANTHROPIC_API_KEY is not set');
    const content = [...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: prompt }];
    const j = await post('https://api.anthropic.com/v1/messages', { model: cfg.claudeModel(), max_tokens: 3000, messages: [{ role: 'user', content }] },
      { 'x-api-key': cfg.anthropicKey(), 'anthropic-version': '2023-06-01' });
    return extractJson(j.content.map((c) => c.text || '').join(''));
  },
  async 'claude-cli'(prompt, images = []) {
    const dir = tempDir();
    try {
      const files = writeImages(dir, images).map((f) => path.join(dir, f));
      const full = (files.length ? `First use the Read tool to look at these image files: ${files.join(', ')}\n\n` : '') + prompt + JSON_ONLY;
      const args = ['-p', full, '--output-format', 'json', '--allowedTools', 'Read'];
      if (cfg.claudeCliModel()) args.push('--model', cfg.claudeCliModel());
      return extractJson(await runClaudeCli(args, dir));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  async 'gemini-cli'(prompt, images = []) {
    const dir = tempDir();
    try {
      const files = writeImages(dir, images).map((f) => path.join(dir, f));
      const full = (files.length ? `Look at ${files.length > 1 ? 'these image files' : 'this image file'}: ${files.join(', ')}. Do not change any files.\n\n` : '') + prompt + JSON_ONLY;
      return extractJson(await runAgy(full, dir));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  async gemini(prompt, images = []) {
    if (!cfg.geminiKey()) throw new Error('GEMINI_API_KEY is not set');
    const parts = [...images.map((data) => ({ inlineData: { mimeType: 'image/jpeg', data } })), { text: prompt }];
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiTextModel()}:generateContent`,
      { contents: [{ parts }], generationConfig: { responseMimeType: 'application/json' } }, { 'x-goog-api-key': cfg.geminiKey() });
    return extractJson(j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '');
  },
  async ollama(prompt, images = []) {
    const j = await post(`${cfg.ollamaHost()}/api/chat`, {
      model: cfg.ollamaVisionModel(), stream: false, format: 'json',
      messages: [{ role: 'user', content: prompt, ...(images.length ? { images } : {}) }],
    }, {}, 300000);
    return extractJson(j.message?.content || '');
  },
};
