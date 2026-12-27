import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from '../scripts/sse-client.js';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Board, Task } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let anaProject; // Ana manager, Ion membru
let danProject; // doar Dan
let commentsPath;
const users = {};
const stop = new AbortController(); // închide toate conexiunile la final

async function send(user, method, path, data) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
    body: data && JSON.stringify(data),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// Conectează un utilizator și adună evenimentele primite
async function listen(user, project) {
  const events = [];
  const { closed } = await connect({
    baseUrl,
    projectId: project.id,
    token: user.token,
    signal: stop.signal,
    onEvent: (type, data) => events.push({ type, data }),
  });
  closed.catch(() => {}); // oprirea de la final nu e o eroare
  return { events, closed };
}

// Așteaptă până apar evenimentele, cel mult 1 secundă (obiectivul temei)
async function waitFor(events, count) {
  const start = performance.now();
  while (events.length < count) {
    assert.ok(performance.now() - start < 1000, 'evenimentul nu a ajuns în 1 secundă');
    await sleep(5);
  }
}

before(async () => {
  await sequelize.sync();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
  for (const name of ['ana', 'ion', 'dan']) {
    const account = { name, email: `${name}@test.ro`, password: 'parola-buna' };
    await send(null, 'POST', '/auth/register', account);
    const { body } = await send(null, 'POST', '/auth/login', account);
    users[name] = { id: body.user.id, token: body.token };
  }
  anaProject = (await send(users.ana, 'POST', '/projects', { name: 'Al Anei' })).body;
  danProject = (await send(users.dan, 'POST', '/projects', { name: 'Al lui Dan' })).body;
  await send(users.ana, 'POST', `/projects/${anaProject.id}/members`, { email: 'ion@test.ro' });
  const board = await Board.create({ name: 'Cod', projectId: anaProject.id });
  const task = await Task.create({ title: 'Login', boardId: board.id });
  commentsPath = `/tasks/${task.id}/comments`;
});

after(async () => {
  stop.abort();
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('un membru primește comentariul fără refresh, în mai puțin de 1 secundă', async () => {
  const ion = await listen(users.ion, anaProject);
  await send(users.ana, 'POST', commentsPath, { text: 'Salut' });
  await waitFor(ion.events, 1);
  assert.equal(ion.events[0].type, 'comment.created');
  assert.equal(ion.events[0].data.text, 'Salut');
});

test('fără login sau din afara proiectului nu te poți conecta', async () => {
  const path = `/projects/${anaProject.id}/events`;
  assert.equal((await send(null, 'GET', path)).status, 401);
  assert.equal((await send(users.dan, 'GET', path)).status, 403);
});

test('evenimentele unui proiect nu ajung în alt proiect', async () => {
  const dan = await listen(users.dan, danProject);
  await send(users.ana, 'POST', commentsPath, { text: 'Secret' });
  await send(users.dan, 'POST', `/projects/${danProject.id}/members`, { email: 'ana@test.ro' });
  await waitFor(dan.events, 1);
  // primul lucru primit e din proiectul lui, nu comentariul Anei
  assert.deepEqual(dan.events.map((e) => e.type), ['member.added']);
});

test('un membru scos este deconectat și nu mai primește nimic', async () => {
  const ana = await listen(users.ana, anaProject);
  const ion = await listen(users.ion, anaProject);
  await send(users.ana, 'DELETE', `/projects/${anaProject.id}/members/${users.ion.id}`);
  await ion.closed; // serverul a închis conexiunea
  await send(users.ana, 'POST', commentsPath, { text: 'Fără Ion' });
  await waitFor(ana.events, 2);
  assert.deepEqual(ana.events.map((e) => e.type), ['member.removed', 'comment.created']);
  assert.deepEqual(ion.events, []);
});
