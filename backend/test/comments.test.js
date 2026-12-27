import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Board, Comment, Task } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let path; // adresa comentariilor de la sarcina de probă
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
  // Panoul și sarcina le punem direct în tabele, fără rutele persoanei B
  const board = await Board.create({ name: 'Cod', projectId: project.id });
  const task = await Task.create({ title: 'Login', boardId: board.id });
  path = `/tasks/${task.id}/comments`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('membrii comentează și văd comentariile în ordine', async () => {
  const first = await send(users.ana, 'POST', path, { text: '  Am început  ' });
  assert.equal(first.status, 201);
  assert.equal(first.body.text, 'Am început');
  assert.deepEqual(first.body.author, { id: users.ana.id, name: 'ana' });
  await send(users.ion, 'POST', path, { text: 'Super!' });

  const list = await send(users.ion, 'GET', path);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.map((c) => [c.author.name, c.text]), [['ana', 'Am început'], ['ion', 'Super!']]);
});

test('cine nu e în proiect nu poate citi sau comenta', async () => {
  const before = await Comment.count();
  assert.equal((await send(users.dan, 'GET', path)).status, 403);
  assert.equal((await send(users.dan, 'POST', path, { text: 'Bună' })).status, 403);
  assert.equal((await send(null, 'GET', path)).status, 401);
  assert.equal(await Comment.count(), before);
});

test('comentariul gol și sarcina inexistentă sunt respinse', async () => {
  assert.equal((await send(users.ana, 'POST', path, { text: '   ' })).status, 400);
  assert.equal((await send(users.ana, 'POST', path, {})).status, 400);
  assert.equal((await send(users.ana, 'GET', '/tasks/999/comments')).status, 404);
  assert.equal((await send(users.ana, 'POST', '/tasks/999/comments', { text: 'Bună' })).status, 404);
});

test('nu poți comenta în numele altcuiva', async () => {
  const res = await send(users.ion, 'POST', path, { text: 'Eu sunt Ana', authorId: users.ana.id });
  assert.equal(res.status, 201);
  assert.equal(res.body.author.id, users.ion.id);
});
