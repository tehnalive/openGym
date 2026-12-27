/* The Coach on OpenRouter's free models with a key of the server's own: a provider of the fork's, beside openGym's
 * `openrouter`, which is somebody's own key and may cost money.
 *
 * openGym's Coach files are as they came. The provider is added to its two tables here (config.js PROVIDERS,
 * adapters/index.js) and does all the fork asks for inside its adapter: only free models, only about training, one more
 * model when the first is out of requests. From the environment of the server, the key nowhere else:
 *
 *   OPENROUTER_API_KEY            without it the Coach stays off
 *   OPENROUTER_MODEL              the model, unless the admin card names another
 *   OPENROUTER_FALLBACK_MODEL     asked once when the first is out of requests, overloaded or gone
 *   OPENROUTER_ONLY_FREE          on unless switched off
 *   COACH_OPENROUTER_NO_TRAINING  only providers that do not collect prompts (free models mostly have none)
 *
 * Guide for the owner: docs/telegram/COACH.md. */
import fs from 'node:fs';
import path from 'node:path';
import { httpAdapter } from '../../coach/core/adapters/http.js';
import { chatCompletionsSpec } from '../../coach/core/adapters/openai.js';
import { PROVIDERS, load, reset, modelFor, optionsFor, isConnected } from '../../coach/config.js';
import ADAPTERS from '../../coach/adapters/index.js';
import { RULES, judged, withFlag, isQuestion } from './guard.js';

export const ID = 'openrouter-free';
export const BASE = 'https://openrouter.ai/api/v1';
// Checked against openrouter.ai/api/v1/models on 2026-10-30.
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const ANSWER_TOKENS = 4000;          // for a question in the chat; the model's hidden reasoning counts too
const FIRST_CAPS = { perProfileDaily: 5, instanceDaily: 20 };   // a free account has 50 requests a day, a job takes up to three

const env = name => (process.env[name] || '').trim();
const yes = name => /^(1|true|yes|on)$/i.test(env(name));

/* ---------- only free models ---------- */

export const onlyFree = () => !/^(0|false|no|off)$/i.test(env('OPENROUTER_ONLY_FREE'));
export const isFreeModel = id => id === 'openrouter/free' || /^[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]+:free$/i.test(String(id || ''));
const allowed = id => !onlyFree() || isFreeModel(id);

/** Why nothing may be sent, or null. Names variables and models, never the key. */
export function problem(model = env('OPENROUTER_MODEL') || DEFAULT_MODEL) {
  if (!env('OPENROUTER_API_KEY')) return 'OPENROUTER_API_KEY is not set in the server environment';
  const paid = [model, env('OPENROUTER_FALLBACK_MODEL')].find(m => m && !allowed(m));
  return paid ? `"${paid.slice(0, 80)}" is not a free model, and OPENROUTER_ONLY_FREE is on: the id must end in :free, or be openrouter/free` : null;
}

/* ---------- the adapter ---------- */

const chat = chatCompletionsSpec('openrouter', { maxTokensField: 'max_tokens', temperature: 0.2 });
const inner = httpAdapter({
  ...chat,
  headers: key => ({ ...chat.headers(key), 'x-title': 'Zhimolost' }),          // OpenRouter's app name; ASCII, nobody's data
  body: args => {
    // The last word on «only free», whoever chose the model: http.js looks for a stand-in when one is gone.
    if (!allowed(args.model)) throw new Error(`"${String(args.model).slice(0, 80)}" is not a free model`);
    // One model and nothing beside it (`models`, `route`, `plugins`): what OpenRouter falls back to by itself is billed.
    return { ...chat.body(args), ...(yes('COACH_OPENROUTER_NO_TRAINING') ? { provider: { data_collection: 'deny' } } : {}) };
  },
  readModels: data => chat.readModels(data).filter(allowed),
  preferModel: list => list.at(-1) || null
});

// http.js knows the provider by openGym's name for it, and gets the key here: the job's environment never carries it.
const asOpenrouter = cfg => ({ providerOptions: { openrouter: optionsFor(cfg, ID) } });
const key = () => ({ OPENROUTER_API_KEY: env('OPENROUTER_API_KEY') });

// Out of requests (429) or credit (402), the model gone (404) or down (5xx). Not a refused key and not a timeout: another
// model mends neither.
const ASK_ANOTHER = /^(402|404|429|5\d\d)\b/;

export const adapter = {
  ...inner,
  id: ID,
  baseUrl: cfg => inner.baseUrl(asOpenrouter(cfg)),
  models: (cfg, _env, opts) => inner.models(asOpenrouter(cfg), key(), opts),
  async check(cfg, _env, opts) {
    const why = problem(modelFor(cfg, ID));
    return why ? { ok: false, error: why } : inner.check(asOpenrouter(cfg), key(), opts);
  },
  async invoke(opts) {
    const model = opts.model || env('OPENROUTER_MODEL') || DEFAULT_MODEL, next = env('OPENROUTER_FALLBACK_MODEL');
    const why = problem(model);
    if (why) return { code: -1, text: '', stderr: why, spawnError: true };
    const request = {
      ...opts, cfg: asOpenrouter(opts.cfg), env: key(),
      system: RULES + (opts.system ? '\n---\n\n' + opts.system : ''),
      schema: withFlag(opts.schema),
      ...(isQuestion(opts.schema) ? { maxTokens: Math.min(opts.maxTokens || ANSWER_TOKENS, ANSWER_TOKENS) } : {})
    };
    const ask = m => inner.invoke({ ...request, model: m }).catch(e => ({ code: 1, text: '', stderr: String(e && e.message).slice(0, 200) }));
    let r = await ask(model);
    if (r.code !== 0 && next && next !== model && !r.timedOut && !opts.signal?.aborted && ASK_ANOTHER.test(r.stderr)) r = await ask(next);
    return r.code === 0 ? { ...r, text: judged(opts.schema, r.text) } : r;
  }
};

/* ---------- into openGym's tables ---------- */

/** Called once when the server starts, before anything has read coach.json (reset: in case something has). */
export function connectCoach() {
  PROVIDERS[ID] = {
    label: 'OpenRouter Free', runtime: 'HTTPS', http: true, keyOptional: true,   // no key to paste: it is in the environment
    apiKeyEnv: null, oauthEnv: null, defaultModel: env('OPENROUTER_MODEL') || DEFAULT_MODEL
  };
  ADAPTERS[ID] = adapter;
  reset();
  const cfg = load();
  // openGym calls a provider without a stored key connected when it has an address. So this is the switch: the address is
  // there exactly while the key and free models are, whatever an earlier start left in coach.json.
  const why = problem(modelFor(cfg, ID));
  cfg.providerOptions = { ...cfg.providerOptions, [ID]: { ...optionsFor(cfg, ID), baseUrl: why ? '' : BASE } };
  if (why && env('OPENROUTER_API_KEY')) console.error('coach: OpenRouter Free is switched off, ' + why);
  // Never set up: this provider is the one the admin card starts with, on caps a free account can carry.
  if (!fs.existsSync(path.join(process.env.DATA_DIR || '/data', 'coach.json'))) { cfg.provider = ID; cfg.caps = { ...FIRST_CAPS }; }
}

/** What people must know before the first request: a free model's owner may keep what it is sent. A field of GET
 *  /api/config, shown by the app beside the question «Send your training to …?» (frontend fork/CoachNotice.jsx). */
export function coachNotice() {
  const cfg = load();
  if (cfg.provider !== ID || !isConnected()) return {};
  const model = String(modelFor(cfg)).slice(0, 80), free = isFreeModel(model);
  return { coach_notice: {
    ru: `Данные тренировок уходят на сервис OpenRouter (openrouter.ai), а оттуда в нейросеть: ${model}. `
      + (free ? 'Это бесплатная модель: её владелец может сохранять ваши запросы и использовать их для обучения. ' : 'Это платная модель; у неё свои правила хранения запросов. ')
      + 'Не пишите Тренеру ничего, чем не готовы поделиться. Имя в Telegram и ваш идентификатор не отправляются.',
    en: `Your training data goes to OpenRouter (openrouter.ai) and from there to the model ${model}. `
      + (free ? 'This is a free model: its operator may keep your requests and use them for training. ' : 'This is a paid model with its own retention rules. ')
      + 'Do not tell the Coach anything you are not happy to share. Your Telegram name and id are not sent.'
  } };
}
