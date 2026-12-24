import { appendFileSync } from 'node:fs';

// Preloaded into release-upload.mjs: answers each request from a fixed list, so no store is contacted.
const responses = JSON.parse(process.env.STORE_RESPONSES);
const wait = globalThis.setTimeout;

globalThis.fetch = async (url, options = {}) => {
  appendFileSync(process.env.STORE_REQUEST_LOG, `${options.method ?? 'GET'} ${new URL(url).pathname}\n`);
  const body = responses.shift();
  if (body === undefined) throw new Error('unexpected request');
  return Response.json(body);
};
globalThis.setTimeout = (callback) => wait(callback, 0);
