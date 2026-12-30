import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Aici folosim un fișier temporar, ca aplicația reală: în memorie există o singură
// conexiune, iar două tranzacții în același timp s-ar încurca
const dbFile = join(tmpdir(), `states-${process.pid}.sqlite`);
process.env.DB_FILE = dbFile;
const { sequelize } = await import('../src/db.js');
const { TRANSITIONS } = await import('../src/workflow.js');
const { STATUSES } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let path; // adresa sarcinilor de pe panoul de probă
const users = {}; // ana (manager), ion și eva (membri), dan (din afară)

async function send(user, method, url, data) {
  const res = await fetch(baseUrl + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
    body: data && JSON.stringify(data),
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  await sequelize.sync();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
  for (const name of ['ana', 'ion', 'eva', 'dan']) {
    const account = { name, email: `${name}@test.ro`, password: 'parola-buna' };
    await send(null, 'POST', '/auth/register', account);
    const { body } = await send(null, 'POST', '/auth/login', account);
    users[name] = { id: body.user.id, token: body.token };
  }
  const project = (await send(users.ana, 'POST', '/projects', { name: 'Tema TW' })).body;
  await send(users.ana, 'POST', `/projects/${project.id}/members`, { email: 'ion@test.ro' });
  await send(users.ana, 'POST', `/projects/${project.id}/members`, { email: 'eva@test.ro' });
  const board = (await send(users.ana, 'POST', `/projects/${project.id}/boards`, { name: 'Cod' })).body;
  path = `/boards/${board.id}/tasks`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
  rmSync(dbFile, { force: true });
});

// O sarcină nouă, asignată lui Ion, și o funcție care îi schimbă starea
const newTask = async (extra = {}) => (
  await send(users.ana, 'POST', path, { title: 'Login', assigneeId: users.ion.id, ...extra })
).body;
const move = (user, task, status) => send(user, 'POST', `/tasks/${task.id}/status`, {
  status, version: task.version,
});

test('fluxul complet: TODO, IN_PROGRESS, IN_REVIEW, DONE și redeschidere', async () => {
  let task = await newTask();
  for (const [user, status] of [
    [users.ion, 'IN_PROGRESS'], [users.ion, 'IN_REVIEW'], [users.ana, 'DONE'], [users.ana, 'IN_PROGRESS'],
  ]) {
    const res = await move(user, task, status);
    assert.equal(res.status, 200, status);
    assert.equal(res.body.status, status);
    task = res.body;
  }
  assert.equal(task.version, 5);
});

test('tranzițiile nepermise din fiecare stare sunt respinse', async () => {
  const path4 = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
  let task = await newTask();
  for (const [index, from] of path4.entries()) {
    for (const to of STATUSES.filter((s) => !TRANSITIONS[from][s])) {
      assert.equal((await move(users.ana, task, to)).status, 409, `${from} -> ${to}`);
    }
    if (path4[index + 1]) task = (await move(users.ana, task, path4[index + 1])).body;
  }
});

test('doar cine are dreptul poate schimba starea', async () => {
  let task = await newTask();
  assert.equal((await move(users.eva, task, 'IN_PROGRESS')).status, 403); // nu e asignată ei
  assert.equal((await move(users.dan, task, 'IN_PROGRESS')).status, 403); // nu e în proiect
  task = (await move(users.ion, task, 'IN_PROGRESS')).body;
  task = (await move(users.ion, task, 'IN_REVIEW')).body;
  assert.equal((await move(users.ion, task, 'DONE')).status, 403); // doar managerul aprobă
});

test('o sarcină neasignată nu poate fi începută', async () => {
  const task = await newTask({ assigneeId: null });
  assert.equal((await move(users.ana, task, 'IN_PROGRESS')).status, 409);
});

test('cererea repetată și versiunea veche nu suprascriu nimic', async () => {
  const task = await newTask();
  assert.equal((await move(users.ion, task, 'IN_PROGRESS')).status, 200);
  assert.equal((await move(users.ion, task, 'IN_PROGRESS')).status, 409);
  const stale = await send(users.eva, 'PATCH', `/tasks/${task.id}`, { version: 1, title: 'Alt titlu' });
  assert.equal(stale.status, 409);
  assert.equal((await send(users.ana, 'GET', `/tasks/${task.id}`)).body.title, 'Login');
});

test('două editări în același timp: una reușește, cealaltă primește 409', async () => {
  const task = await newTask();
  const url = `/tasks/${task.id}`;
  const results = await Promise.all([
    send(users.ana, 'PATCH', url, { version: 1, title: 'De la Ana' }),
    send(users.ion, 'PATCH', url, { version: 1, title: 'De la Ion' }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = results.find((r) => r.status === 200).body;
  assert.equal((await send(users.ana, 'GET', url)).body.title, winner.title);
  assert.equal((await send(users.ana, 'GET', `${url}/history`)).body.length, 1);
});

test('20 de editări simultane: exact una reușește', async () => {
  const task = await newTask();
  const url = `/tasks/${task.id}`;
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (
    send(users.ana, 'PATCH', url, { version: 1, title: `Titlu ${i}` })
  )));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 19);
  assert.equal((await send(users.ana, 'GET', url)).body.version, 2);
});

test('istoricul arată cine și ce a modificat', async () => {
  const task = await newTask();
  await move(users.ion, task, 'IN_PROGRESS');
  const res = await send(users.eva, 'GET', `/tasks/${task.id}/history`);
  assert.equal(res.status, 200);
  const [entry] = res.body;
  assert.deepEqual([entry.field, entry.oldValue, entry.newValue, entry.user.name],
    ['status', 'TODO', 'IN_PROGRESS', 'ion']);
  assert.equal((await send(users.dan, 'GET', `/tasks/${task.id}/history`)).status, 403);
});

test('modificările invalide sunt respinse', async () => {
  let task = await newTask();
  const url = `/tasks/${task.id}`;
  const invalid = [
    {}, { version: 1, status: 'DONE' }, { version: 1, title: ' ' }, { version: 1, description: 5 },
    { version: 1, dueDate: 'azi' }, { version: 1, assigneeId: users.dan.id },
  ];
  for (const data of invalid) {
    assert.equal((await send(users.ana, 'PATCH', url, data)).status, 400);
  }
  assert.equal((await send(users.ana, 'POST', `${url}/status`, { status: 'ALTA', version: 1 })).status, 400);
  assert.equal((await send(users.ana, 'GET', '/tasks/999')).status, 404);
  // aceleași date: nu se schimbă nimic, versiunea rămâne
  assert.equal((await send(users.ana, 'PATCH', url, { version: 1, title: 'Login' })).body.version, 1);
  for (const status of ['IN_PROGRESS', 'IN_REVIEW']) task = (await move(users.ana, task, status)).body;
  assert.equal((await send(users.ana, 'PATCH', url, { version: 3, assigneeId: null })).status, 409);
  task = (await move(users.ana, task, 'DONE')).body;
  assert.equal((await send(users.ana, 'PATCH', url, { version: 4, title: 'Nou' })).status, 409);
});
test('un membru preia o sarcină liberă, dar nu o ia pe a altcuiva', async () => {
  const free = await newTask({ assigneeId: null });
  const taken = await newTask(); // asignată lui Ion
  const assign = (user, task, assigneeId) => (
    send(user, 'PATCH', `/tasks/${task.id}`, { version: task.version, assigneeId })
  );
  assert.equal((await assign(users.eva, free, users.eva.id)).status, 200);
  assert.equal((await assign(users.eva, taken, users.eva.id)).status, 403);
  assert.equal((await assign(users.ana, taken, users.eva.id)).status, 200);
});