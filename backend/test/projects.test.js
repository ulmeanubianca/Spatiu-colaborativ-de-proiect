import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { Membership, Project } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
let project; // proiectul Anei, cu Ion ca membru; Dan e din afară
const users = {}; // ana, ion, dan: fiecare cu id și token

// Trimite o cerere în numele unui utilizator
async function send(user, method, path, data) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
    body: data && JSON.stringify(data),
  });
  const text = await res.text(); // la 204 răspunsul e gol
  return { status: res.status, body: text ? JSON.parse(text) : null };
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
  project = (await send(users.ana, 'POST', '/projects', { name: 'Tema TW' })).body;
  await send(users.ana, 'POST', `/projects/${project.id}/members`, { email: 'ion@test.ro' });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('fără login nu poți vedea sau crea proiecte', async () => {
  assert.equal((await send(null, 'GET', '/projects')).status, 401);
  assert.equal((await send(null, 'POST', '/projects', { name: 'X' })).status, 401);
});

test('cine creează proiectul devine manager', async () => {
  assert.equal(project.role, 'manager');
  const res = await send(users.ana, 'GET', '/projects');
  assert.deepEqual(res.body, [{ id: project.id, name: 'Tema TW', description: null, role: 'manager' }]);
});

test('fiecare vede doar proiectele din care face parte', async () => {
  assert.equal((await send(users.ion, 'GET', '/projects')).body[0].role, 'member');
  assert.deepEqual((await send(users.dan, 'GET', '/projects')).body, []);
});

test('un proiect fără nume este respins', async () => {
  assert.equal((await send(users.ana, 'POST', '/projects', { name: ' ' })).status, 400);
});

test('dacă managerul nu poate fi salvat, nu rămâne nici proiectul', async (t) => {
  t.mock.method(Membership, 'create', async () => { throw new Error('eroare simulată'); });
  const before = await Project.count();
  assert.equal((await send(users.ana, 'POST', '/projects', { name: 'Pe jumătate' })).status, 500);
  assert.equal(await Project.count(), before);
});

test('membrii văd lista, cei din afară nu', async () => {
  const path = `/projects/${project.id}/members`;
  const res = await send(users.ion, 'GET', path);
  assert.deepEqual(res.body.map((m) => [m.name, m.role]), [['ana', 'manager'], ['ion', 'member']]);
  assert.ok(!('passwordHash' in res.body[0]));
  assert.equal((await send(users.dan, 'GET', path)).status, 403);
});

test('un membru obișnuit nu poate adăuga sau scoate pe nimeni', async () => {
  const path = `/projects/${project.id}/members`;
  assert.equal((await send(users.ion, 'POST', path, { email: 'dan@test.ro' })).status, 403);
  assert.equal((await send(users.ion, 'DELETE', `${path}/${users.ana.id}`)).status, 403);
});

test('managerul unui proiect nu are drepturi în alt proiect', async () => {
  await send(users.dan, 'POST', '/projects', { name: 'Al lui Dan' });
  const path = `/projects/${project.id}/members`;
  assert.equal((await send(users.dan, 'POST', path, { email: 'dan@test.ro' })).status, 403);
});

test('adăugarea greșită este respinsă', async () => {
  const path = `/projects/${project.id}/members`;
  assert.equal((await send(users.ana, 'POST', path, {})).status, 400);
  assert.equal((await send(users.ana, 'POST', path, { email: 'dan@test.ro', role: 'sef' })).status, 400);
  assert.equal((await send(users.ana, 'POST', path, { email: 'nimeni@test.ro' })).status, 404);
  assert.equal((await send(users.ana, 'POST', path, { email: 'ion@test.ro' })).status, 409);
});

test('managerul nu poate fi scos, deci proiectul are mereu un manager', async () => {
  const res = await send(users.ana, 'DELETE', `/projects/${project.id}/members/${users.ana.id}`);
  assert.equal(res.status, 409);
});

test('un membru scos pierde imediat accesul', async () => {
  const path = `/projects/${project.id}/members`;
  assert.equal((await send(users.ana, 'DELETE', `${path}/${users.ion.id}`)).status, 204);
  assert.equal((await send(users.ion, 'GET', path)).status, 403);
  assert.equal((await send(users.ana, 'DELETE', `${path}/${users.ion.id}`)).status, 404);
});
