import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Board } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let path; // adresa panourilor din proiectul de probă
const users = {}; // ana (manager), ion (membru), dan (din afară)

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
  for (const name of ['ana', 'ion', 'dan']) {
    const account = { name, email: `${name}@test.ro`, password: 'parola-buna' };
    await send(null, 'POST', '/auth/register', account);
    const { body } = await send(null, 'POST', '/auth/login', account);
    users[name] = { id: body.user.id, token: body.token };
  }
  const project = (await send(users.ana, 'POST', '/projects', { name: 'Tema TW' })).body;
  await send(users.ana, 'POST', `/projects/${project.id}/members`, { email: 'ion@test.ro' });
  path = `/projects/${project.id}/boards`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('managerul creează panouri, iar membrii le văd', async () => {
  const created = await send(users.ana, 'POST', path, { name: '  Cod  ' });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Cod');
  const list = await send(users.ion, 'GET', path);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.map((b) => b.name), ['Cod']);
});

test('membrul nu poate crea, iar străinul nu vede nimic', async () => {
  const count = await Board.count();
  assert.equal((await send(users.ion, 'POST', path, { name: 'X' })).status, 403);
  assert.equal((await send(users.dan, 'GET', path)).status, 403);
  assert.equal((await send(null, 'GET', path)).status, 401);
  assert.equal(await Board.count(), count);
});

test('numele gol este respins', async () => {
  assert.equal((await send(users.ana, 'POST', path, { name: '   ' })).status, 400);
  assert.equal((await send(users.ana, 'POST', path, {})).status, 400);
});