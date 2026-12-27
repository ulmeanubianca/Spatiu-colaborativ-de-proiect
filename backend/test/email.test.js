import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { attempts, emailApp, sent } from '../simulator/email-app.js';

process.env.DB_FILE = ':memory:';
const { sequelize } = await import('../src/db.js');
const { app } = await import('../src/app.js');
const { sendEmail } = await import('../src/email.js');

const quick = { timeoutMs: 100, waitMs: 10 }; // la teste nu așteptăm secunde întregi
const email = (to) => ({ to, subject: 'Salut', text: 'Bun venit' });
const emailsTo = (to) => [...sent.values()].filter((e) => e.to === to);

let server;
let emailServer;
let baseUrl;
let ana;
let project;

async function send(user, method, path, data) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
    body: data && JSON.stringify(data),
  });
  return { status: res.status, body: await res.json() };
}
const register = (name) => send(null, 'POST', '/auth/register', {
  name, email: `${name}@test.ro`, password: 'parola-buna',
});

before(async () => {
  await sequelize.sync();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  await new Promise((resolve) => { emailServer = emailApp.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
  process.env.EMAIL_URL = `http://localhost:${emailServer.address().port}`;
  await register('ana');
  ana = (await send(null, 'POST', '/auth/login', { email: 'ana@test.ro', password: 'parola-buna' })).body;
  project = (await send(ana, 'POST', '/projects', { name: 'Tema TW' })).body;
});

after(async () => {
  emailServer.closeAllConnections(); // și cele rămase fără răspuns
  await new Promise((resolve) => emailServer.close(resolve));
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
});

test('un membru adăugat primește email', async () => {
  await register('ion');
  const res = await send(ana, 'POST', `/projects/${project.id}/members`, { email: 'ion@test.ro' });
  assert.equal(res.status, 201);
  for (let i = 0; i < 100 && emailsTo('ion@test.ro').length === 0; i += 1) await sleep(10);
  assert.equal(emailsTo('ion@test.ro')[0].subject, 'Ai fost adăugat în proiectul Tema TW');
});

test('serviciul care nu răspunde nu blochează adăugarea', async () => {
  await register('lent');
  const start = performance.now();
  const res = await send(ana, 'POST', `/projects/${project.id}/members`, { email: 'lent@test.ro' });
  assert.equal(res.status, 201);
  assert.ok(performance.now() - start < 1000);
  const members = await send(ana, 'GET', `/projects/${project.id}/members`);
  assert.ok(members.body.some((m) => m.name === 'lent'));
});

test('la eroare încearcă de 3 ori, apoi renunță', async () => {
  assert.equal(await sendEmail(email('eroare@test.ro'), quick), false);
  assert.equal(attempts.filter((to) => to === 'eroare@test.ro').length, 3);
});

test('când nu vine niciun răspuns, renunță după timpul limită', async () => {
  assert.equal(await sendEmail(email('lent2@test.ro'), quick), false);
  assert.equal(attempts.filter((to) => to === 'lent2@test.ro').length, 3);
});

test('reîncercarea reușește și emailul nu ajunge de două ori', async () => {
  assert.equal(await sendEmail(email('instabil@test.ro'), { ...quick, timeoutMs: 2000 }), true);
  assert.equal(attempts.filter((to) => to === 'instabil@test.ro').length, 2);
  assert.equal(emailsTo('instabil@test.ro').length, 1);
});

test('o cerere greșită nu este repetată', async () => {
  const before = attempts.length;
  assert.equal(await sendEmail({ to: 'x@test.ro' }, quick), false);
  assert.equal(attempts.length, before);
});

test('serviciul oprit sau neconfigurat nu produce erori', async () => {
  const url = process.env.EMAIL_URL;
  process.env.EMAIL_URL = 'http://localhost:1';
  assert.equal(await sendEmail(email('ion@test.ro'), quick), false);
  delete process.env.EMAIL_URL;
  assert.equal(await sendEmail(email('ion@test.ro'), quick), false);
  process.env.EMAIL_URL = url;
});
