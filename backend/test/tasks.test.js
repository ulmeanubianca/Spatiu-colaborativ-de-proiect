import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Task } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let path; // adresa sarcinilor de pe panoul de probă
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
  const board = (await send(users.ana, 'POST', `/projects/${project.id}/boards`, { name: 'Cod' })).body;
  path = `/boards/${board.id}/tasks`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('un membru creează o sarcină asignată, în starea TODO', async () => {
  const res = await send(users.ion, 'POST', path, {
    title: '  Login  ', dueDate: '2027-01-10', assigneeId: users.ion.id, status: 'DONE',
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.title, 'Login');
  assert.equal(res.body.status, 'TODO');
  assert.equal(res.body.version, 1);
  assert.equal(res.body.assigneeId, users.ion.id);
});

test('datele invalide și străinii sunt respinși', async () => {
  const count = await Task.count();
  const invalid = [
    {}, { title: '  ' }, { title: 'X', description: 5 }, { title: 'X', dueDate: '2027-02-30' },
    { title: 'X', dueDate: 'mâine' }, { title: 'X', assigneeId: users.dan.id },
  ];
  for (const data of invalid) {
    assert.equal((await send(users.ana, 'POST', path, data)).status, 400);
  }
  assert.equal((await send(users.dan, 'POST', path, { title: 'X' })).status, 403);
  assert.equal((await send(users.dan, 'GET', path)).status, 403);
  assert.equal((await send(users.ana, 'GET', '/boards/999/tasks')).status, 404);
  assert.equal(await Task.count(), count);
});

test('lista se filtrează, se ordonează și se paginează', async () => {
  await send(users.ana, 'POST', path, { title: 'Baza de date' });
  await send(users.ana, 'POST', path, { title: 'Teste' });

  const first = await send(users.ana, 'GET', `${path}?sort=title&limit=2`);
  assert.deepEqual(first.body.items.map((t) => t.title), ['Baza de date', 'Login']);
  assert.equal(first.body.total, 3);
  assert.equal(first.body.pages, 2);

  const second = await send(users.ana, 'GET', `${path}?sort=title&limit=2&page=2`);
  assert.deepEqual(second.body.items.map((t) => t.title), ['Teste']);

  const mine = await send(users.ana, 'GET', `${path}?assigneeId=${users.ion.id}&status=TODO`);
  assert.deepEqual(mine.body.items.map((t) => t.title), ['Login']);
});

test('parametrii de căutare greșiți primesc 400', async () => {
  for (const query of ['status=ALTA', 'sort=parola', 'order=sus', 'page=0', 'limit=1000', 'assigneeId=abc']) {
    assert.equal((await send(users.ana, 'GET', `${path}?${query}`)).status, 400, query);
  }
});