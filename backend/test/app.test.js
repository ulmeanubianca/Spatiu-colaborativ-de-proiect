import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
const { app } = await import('../src/app.js');

let server;
let baseUrl;
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://localhost:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

test('serverul răspunde la /health și nu spune că folosește Express', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('CORS permite doar adresa interfeței noastre', async () => {
  const res = await fetch(`${baseUrl}/projects`, {
    method: 'OPTIONS', // întrebarea pe care o pune browserul înainte de cererea adevărată
    headers: { Origin: 'http://site-strain.ro', 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});

test('un JSON scris greșit primește 400, nu 500', async () => {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{greșit',
  });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).error);
});
