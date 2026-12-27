import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

// Bază de date doar în memorie: testele nu ating database.sqlite.
// Importurile de mai jos vin după această linie, ca db.js să o vadă.
process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { User } = await import('../src/models.js');
const { app } = await import('../src/app.js');

let server;
let baseUrl;
const ana = { name: 'Ana', email: 'ana@test.ro', password: 'parola-buna' };

before(async () => {
  await sequelize.sync();
  await new Promise((resolve) => { server = app.listen(0, resolve); }); // 0 = orice port liber
  baseUrl = `http://localhost:${server.address().port}`;
  await post('/auth/register', ana);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

// Trimite o cerere și întoarce codul și răspunsul
async function send(path, options) {
  const res = await fetch(baseUrl + path, options);
  return { status: res.status, body: await res.json() };
}
const post = (path, data) => send(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});
const me = (token) => send('/auth/me', { headers: { Authorization: `Bearer ${token}` } });

test('înregistrarea creează contul și nu trimite parola înapoi', async () => {
  const res = await post('/auth/register', { ...ana, email: 'Ion@Test.ro' });
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.body), ['id', 'name', 'email']);
  assert.equal(res.body.email, 'ion@test.ro');
});

test('parola nu este salvată în clar', async () => {
  const user = await User.findOne({ where: { email: ana.email } });
  assert.ok(!user.passwordHash.includes(ana.password));
});

test('același email nu poate fi folosit de două ori', async () => {
  const res = await post('/auth/register', { ...ana, email: 'ANA@test.ro' });
  assert.equal(res.status, 409);
});

test('datele invalide sunt respinse', async () => {
  for (const wrong of [{ name: '' }, { email: 'nu-e-email' }, { password: 'scurta' }, { email: { a: 1 } }]) {
    const res = await post('/auth/register', { ...ana, email: 'alt@test.ro', ...wrong });
    assert.equal(res.status, 400, JSON.stringify(wrong));
    assert.ok(res.body.error);
  }
  assert.equal((await post('/auth/login', {})).status, 400);
});

test('tokenul de la login deschide ruta protejată', async () => {
  const login = await post('/auth/login', { email: ana.email, password: ana.password });
  assert.equal(login.status, 200);
  const res = await me(login.body.token);
  assert.equal(res.status, 200);
  assert.equal(res.body.email, ana.email);
});

test('parola greșită și emailul necunoscut dau același răspuns', async () => {
  const wrongPassword = await post('/auth/login', { email: ana.email, password: 'gresita123' });
  const unknownEmail = await post('/auth/login', { email: 'nimeni@test.ro', password: 'gresita123' });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongPassword, unknownEmail);
});

test('fără token, cu token falsificat sau expirat primești 401', async () => {
  const forged = jwt.sign({ id: 1 }, 'alt-secret');
  const expired = jwt.sign({ id: 1 }, process.env.JWT_SECRET, { expiresIn: -1 });
  assert.equal((await send('/auth/me')).status, 401);
  assert.equal((await me(forged)).status, 401);
  assert.equal((await me(expired)).status, 401);
  // vechea variantă falsă nu mai funcționează
  assert.equal((await send('/auth/me', { headers: { 'X-User-Id': '1' } })).status, 401);
});