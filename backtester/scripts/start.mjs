// `npm start`: runs the local server and the app together. A server that crashes is started again, so
// the app is not left without it. If the app stops, or the server cannot start at all, both stop.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** A server that stops sooner than this never got going (its port is taken, say). */
const STARTED_MS = 5000;

const running = new Set();
let stopping = false;

function run(args, onExit) {
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
  running.add(child);
  child.on('exit', (code) => {
    running.delete(child);
    if (!stopping) onExit(code);
  });
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of running) child.kill();
}

function runServer() {
  const startedAt = Date.now();
  run(['server/index.mjs'], (code) => {
    if (Date.now() - startedAt < STARTED_MS) {
      console.error('The server could not run, so the app is stopping too.');
      stop(code || 1);
      return;
    }
    console.error('The server stopped. Starting it again.');
    runServer();
  });
}

runServer();
// A fixed port: browser data belongs to one address, so on another port trades would seem to be missing.
const args = process.argv.slice(2);
// Open to the home network, so that a phone can use the app. It has no password.
if (!args.some((arg) => arg.startsWith('--host'))) args.push('--host');
run(['node_modules/vite/bin/vite.js', '--strictPort', ...args], (code) => {
  console.error('The app stopped, so the server is stopping too.');
  stop(code || 1);
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
