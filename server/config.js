import 'dotenv/config';
import { Settings } from './db.js';

const env = (k, d = '') => process.env[k] || d;
export const cfg = {
  port: Number(env('PORT', '3000')),
  geminiKey: () => env('GEMINI_API_KEY'),
  geminiImageModel: () => env('GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image'),
  geminiTextModel: () => env('GEMINI_TEXT_MODEL', 'gemini-2.5-flash'),
  anthropicKey: () => env('ANTHROPIC_API_KEY'),
  claudeModel: () => env('CLAUDE_MODEL', 'claude-sonnet-4-5'),
  claudeBin: () => env('CLAUDE_BIN', 'claude'),
  claudeCliModel: () => env('CLAUDE_CLI_MODEL', ''),
  agyBin: () => env('AGY_BIN', 'agy'),
  agyModel: () => env('AGY_MODEL', ''),
  agyTryonTimeout: () => Math.max(60, Number(env('AGY_TRYON_TIMEOUT', '600')) || 600), // seconds
  agySkipPermissions: () => /^(1|true|yes)$/i.test(env('AGY_SKIP_PERMISSIONS', '')),
  ollamaHost: () => env('OLLAMA_HOST', 'http://127.0.0.1:11434').replace(/\/$/, ''),
  ollamaVisionModel: () => Settings.all().ollama_vision_model || env('OLLAMA_VISION_MODEL', 'qwen2.5vl:7b'),
  ollamaImageModel: () => Settings.all().ollama_image_model || env('OLLAMA_IMAGE_MODEL', ''),
};

// User-selectable engines (stored in DB, changeable from the UI)
export const engines = () => {
  const s = Settings.all();
  return { brain: s.brain || 'rules', tryon: s.tryon || 'mock' };
};
