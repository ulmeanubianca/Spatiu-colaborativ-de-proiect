import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect, stayConnected } from '../scripts/sse-client.js';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Board, Task } = await import('../src/models.js');
const { app } = await import('../src/app.js');

const CLIENTS = 20;
const COMMENTS = 20;
let server;
let baseUrl;
let project;
let commentsPath;
let ana;
const members = []; // 20 de membri diferiți

async function send(user, method, path, data, base = baseUrl) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
    body: data && JSON.stringify(data),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function createUser(name) {
  const account = { name, email: `${name}@test.ro`, password: 'parola-buna' };
  await send(null, 'POST', '/auth/register', account);
  const { body } = await send(null, 'POST', '/auth/login', account);
  return { id: body.user.id, email: account.email, token: body.token };
}

async function waitUntil(condition, message) {
  const start = performance.now();
  while (!condition()) {
    assert.ok(performance.now() - start < 5000, message);
    await sleep(5);
  }
}

// „Netul” lui Ion: un intermediar pe care îl putem opri și porni
async function startNetwork(port = 0) {
  const sockets = new Set();
  const proxy = net.createServer((socket) => {
    const target = net.connect(server.address().port, 'localhost');
    for (const [from, to] of [[socket, target], [target, socket]]) {
      sockets.add(from);
      from.on('error', () => {}).on('close', () => to.destroy());
      from.pipe(to);
    }
  });
  await new Promise((resolve) => { proxy.listen(port, resolve); });
  return {
    port: proxy.address().port,
    stop: () => new Promise((resolve) => {
      proxy.close(resolve);
      for (const socket of sockets) socket.destroy();
    }),
  };
}

before(async () => {
  await sequelize.sync();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
  ana = await createUser('ana');
  project = (await send(ana, 'POST', '/projects', { name: 'Tema TW' })).body;
  for (let i = 1; i <= CLIENTS; i += 1) {
    const member = await createUser(`membru${i}`);
    await send(ana, 'POST', `/projects/${project.id}/members`, { email: member.email });
    members.push(member);
  }
  const board = await Board.create({ name: 'Cod', projectId: project.id });
  const task = await Task.create({ title: 'Login', boardId: board.id });
  commentsPath = `/tasks/${task.id}/comments`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('20 de clienți primesc fiecare comentariu în mai puțin de 1 secundă', async (t) => {
  const stop = new AbortController();
  const delays = [];
  let sentAt;
  for (const member of members) {
    await connect({
      baseUrl,
      projectId: project.id,
      token: member.token,
      signal: stop.signal,
      onEvent: () => delays.push(performance.now() - sentAt),
    });
  }
  for (let i = 1; i <= COMMENTS; i += 1) {
    sentAt = performance.now(); // chiar înainte ca Ana să trimită comentariul
    await send(ana, 'POST', commentsPath, { text: `Comentariul ${i}` });
    await waitUntil(() => delays.length >= i * CLIENTS, 'un client nu a primit comentariul');
  }
  stop.abort();

  assert.equal(delays.length, CLIENTS * COMMENTS); // nimic pierdut, nimic dublat
  delays.sort((a, b) => a - b);
  const percentile = (p) => delays[Math.ceil(p * delays.length) - 1].toFixed(1);
  t.diagnostic(`${CLIENTS} clienți, ${delays.length} livrări: p50 ${percentile(0.5)} ms, p95 ${percentile(0.95)} ms, max ${percentile(1)} ms`);
  assert.ok(delays.at(-1) < 1000);
});

test('după ce revine netul, Ion vede și comentariul scris cât a lipsit', async (t) => {
  const [ion] = members;
  let network = await startNetwork();
  const ionUrl = `http://localhost:${network.port}`;
  const stop = new AbortController();
  const comments = new Map(); // după id: același comentariu nu apare de două ori
  let syncs = 0;
  let retries = 0;
  const running = stayConnected({
    baseUrl: ionUrl,
    projectId: project.id,
    token: ion.token,
    signal: stop.signal,
    retryMs: 50,
    onRetry: () => { retries += 1; },
    onEvent: (type, comment) => comments.set(comment.id, comment.text),
    onSync: async () => {
      const { body } = await send(ion, 'GET', commentsPath, undefined, ionUrl);
      for (const comment of body) comments.set(comment.id, comment.text);
      syncs += 1;
    },
  });
  const has = (text) => [...comments.values()].includes(text);
  await waitUntil(() => syncs === 1, 'Ion nu s-a conectat');

  await network.stop();
  await waitUntil(() => retries > 0, 'Ion nu a observat că a căzut netul');
  await send(ana, 'POST', commentsPath, { text: 'Scris cât Ion era offline' });
  assert.ok(!has('Scris cât Ion era offline'));

  const start = performance.now();
  network = await startNetwork(network.port);
  await waitUntil(() => has('Scris cât Ion era offline'), 'Ion nu a recuperat comentariul');
  t.diagnostic(`recuperat la ${(performance.now() - start).toFixed(0)} ms după revenirea netului`);

  await send(ana, 'POST', commentsPath, { text: 'Din nou în direct' });
  await waitUntil(() => has('Din nou în direct'), 'Ion nu mai primește evenimente');
  assert.equal(comments.size, (await send(ana, 'GET', commentsPath)).body.length);
  assert.equal(syncs, 2);

  stop.abort();
  await running;
  await network.stop();
});

test('un fir mut este considerat pierdut', async () => {
  const { closed } = await connect({
    baseUrl, projectId: project.id, token: ana.token, onEvent: () => {}, silenceMs: 200,
  });
  await assert.rejects(closed);
});

test('un membru scos nu se mai poate reconecta', async () => {
  const removed = members.at(-1);
  let connected = false;
  const running = stayConnected({
    baseUrl,
    projectId: project.id,
    token: removed.token,
    retryMs: 10,
    onEvent: () => {},
    onSync: async () => { connected = true; },
  });
  const stopped = assert.rejects(running, { status: 403 });
  await waitUntil(() => connected, 'membrul nu s-a conectat');
  await send(ana, 'DELETE', `/projects/${project.id}/members/${removed.id}`);
  await stopped;
});
