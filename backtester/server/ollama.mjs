// The only way notes leave the server: Ollama on this computer. An address on another computer and a cloud
// model are refused before anything is sent.
//
// API: https://github.com/ollama/ollama/blob/main/docs/api.md

export const DEFAULT_URL = 'http://127.0.0.1:11434';
const ASK_MS = 5_000;
/** A first reply includes loading the model. */
export const REPLY_MS = 180_000;

/** Why Ollama cannot be used now. `kind` is 'address', 'cloud', 'not-running', 'no-model', 'timeout', 'busy' or 'error'. */
export class Unavailable extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/** Ollama marks a cloud model with a `:cloud` tag, or a tag ending in `-cloud`. */
export const isCloudName = (model) => /:([^/:]*-)?cloud\s*$/i.test(model);

/** The address to call, or a thrown Unavailable when it is not on this computer. */
export function localAddress(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  const host = parsed?.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host ?? '');
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !isLocal) {
    throw new Unavailable('address', `TAGGING_OLLAMA_URL is refused: "${url}" is not an address on this computer. Notes are only sent to Ollama here, such as ${DEFAULT_URL}.`);
  }
  if (host === 'localhost') parsed.hostname = '127.0.0.1';   // whatever the name resolves to
  return parsed.origin;
}

const cloudRefused = (model) => new Unavailable('cloud', `The tagging model "${model}" is a cloud model, so it is refused: notes must stay on this computer. Choose a local model.`);
const notInstalled = (model) => new Unavailable('no-model', `The model "${model}" is not installed. Run "ollama pull ${model}".`);

/** Why these settings may not be used at all, or null. Asks nothing of Ollama. */
export function settingsProblem(url, model) {
  try {
    localAddress(url);
    if (isCloudName(model)) throw cloudRefused(model);
    return null;
  } catch (e) {
    return { kind: e.kind, message: e.message };
  }
}

async function call(url, path, body, timeout) {
  const address = localAddress(url);
  try {
    const resp = await fetch(`${address}${path}`, {
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      redirect: 'error',   // a redirect could lead to another computer
      signal: AbortSignal.timeout(timeout),
    });
    return { status: resp.status, data: await resp.json().catch(() => null) };
  } catch (e) {
    if (e?.name === 'TimeoutError') throw new Unavailable('timeout', `Ollama did not answer within ${timeout / 1000} seconds.`);
    throw new Unavailable('not-running', `Ollama is not running at ${address}. Start it from the Start menu or the Applications folder, or run "ollama serve".`);
  }
}

/** Resolves when the model is installed here and runs here. Throws Unavailable otherwise. */
export async function checkModel(url, model) {
  if (isCloudName(model)) throw cloudRefused(model);
  const { status, data } = await call(url, '/api/show', { model }, ASK_MS);
  if (status === 404) throw notInstalled(model);
  if (status !== 200) throw new Unavailable('error', `Ollama could not be asked about "${model}": ${data?.error ?? `answer ${status}`}.`);
  // A local name can stand for a cloud model.
  if (data?.remote_host || data?.remote_model) throw cloudRefused(model);
}

/** The installed models that run on this computer. */
export async function localModels(url) {
  const { status, data } = await call(url, '/api/tags', null, ASK_MS);
  if (status !== 200) throw new Unavailable('error', `Ollama could not list its models: answer ${status}.`);
  return (data?.models ?? []).filter((m) => !m.remote_host && !m.remote_model && !isCloudName(m.name)).map((m) => m.name);
}

/** The model's reply to a chat, as text shaped by `format`. Call checkModel first. */
export async function chat(url, model, messages, format, timeout = REPLY_MS) {
  const { status, data } = await call(url, '/api/chat',
    { model, messages, format, stream: false, think: false, options: { temperature: 0 } }, timeout);
  if (status !== 200) throw new Unavailable(status === 503 ? 'busy' : 'error', `Ollama answered ${status}: ${data?.error ?? 'no reason'}`);
  return data?.message?.content ?? '';
}
