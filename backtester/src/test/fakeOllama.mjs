// A stand-in for Ollama over real HTTP, for tests and for trying the app without a model. It answers as the
// API describes: /api/show, /api/tags and /api/chat. No model is involved.

import http from 'node:http';

/** Tags the fake gives a note: each word below that the note holds. */
const KEYWORDS = ['supply', 'demand', 'breakout', 'sweep', 'early', 'stopped', 'target'];
export const keywordReply = (note) => JSON.stringify({ tags: KEYWORDS.filter((w) => note.toLowerCase().includes(w)) });

/**
 * @param {{ models?: string[], remote?: string[], reply?: (note: string, request: object) => unknown, port?: number }} [options]
 *   `remote` are models that stand for cloud ones. `reply` returns the model's answer as text, or a promise of
 *   it, or `{ status }` for a failure.
 */
export async function startFakeOllama({ models = ['qwen3.5:4b'], remote = [], reply = keywordReply, port = 0 } = {}) {
  const fake = { models, remote, reply, requests: [], url: '', stop: null, start: null };
  const named = (list, name) => list.includes(name) || list.includes(`${name}:latest`);
  const has = (name) => named(fake.models, name);
  const handle = async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : null;
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.url === '/api/tags') {
      return send(200, { models: [
        ...fake.models.map((name) => ({ name })),
        ...fake.remote.map((name) => ({ name, remote_host: 'https://ollama.com', remote_model: name })),
      ] });
    }
    if (req.url === '/api/show') {
      if (named(fake.remote, body.model)) return send(200, { remote_host: 'https://ollama.com', remote_model: body.model });
      return has(body.model) ? send(200, { capabilities: ['completion'] }) : send(404, { error: `model '${body.model}' not found` });
    }
    if (req.url === '/api/chat') {
      fake.requests.push(body);
      if (!has(body.model)) return send(404, { error: 'model not found' });
      const message = body.messages.at(-1).content;
      const note = JSON.parse(message.slice(message.indexOf(' note: ') + ' note: '.length));
      const answer = await fake.reply(note, body);
      if (typeof answer !== 'string') return send(answer.status, { error: 'the model failed' });
      return send(200, { model: body.model, message: { role: 'assistant', content: answer }, done: true });
    }
    return send(404, { error: 'not found' });
  };
  let server = null;
  fake.start = async () => {
    server = http.createServer((req, res) => void handle(req, res));
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    port = server.address().port;
    fake.url = `http://127.0.0.1:${port}`;
  };
  fake.stop = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  await fake.start();
  return fake;
}
