import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createToken, requireAuth } from '../src/auth.js';
import { addClient, disconnectUser, emitProjectEvent } from '../src/events.js';
import { checkPassword, hashPassword } from '../src/passwords.js';

// Teste de unitate: o singură funcție, fără server și fără bază de date

test('checkPassword acceptă doar parola corectă', async () => {
  const saved = await hashPassword('parola-buna');
  assert.equal(await checkPassword('parola-buna', saved), true);
  assert.equal(await checkPassword('parola-rea', saved), false);
});

test('aceeași parolă dă hash-uri diferite, datorită sării', async () => {
  assert.notEqual(await hashPassword('parola-buna'), await hashPassword('parola-buna'));
});

// Înlocuitori simpli pentru req și res, ca să testăm doar paznicul
function runRequireAuth(header) {
  const req = { get: () => header };
  const result = { req, passed: false, status: null };
  const res = { status(code) { result.status = code; return this; }, json() {} };
  requireAuth(req, res, () => { result.passed = true; });
  return result;
}

test('requireAuth lasă să treacă un token valid și reține cine ești', () => {
  const result = runRequireAuth(`Bearer ${createToken({ id: 7 })}`);
  assert.equal(result.passed, true);
  assert.deepEqual(result.req.user, { id: 7 });
});

test('requireAuth oprește cererile fără token bun', () => {
  for (const header of [undefined, 'Bearer', 'Bearer abc', `Basic ${createToken({ id: 7 })}`]) {
    const result = runRequireAuth(header);
    assert.equal(result.passed, false);
    assert.equal(result.status, 401);
  }
});

function fakeConnection() {
  const res = new EventEmitter();
  return Object.assign(res, { messages: [], ended: false, set() {}, write: (m) => res.messages.push(m), end() { res.ended = true; } });
}

test('evenimentul ajunge doar la proiectul lui, până la deconectare', () => {
  const ion = fakeConnection();
  const dan = fakeConnection();
  addClient(1, 10, ion);
  addClient(2, 20, dan);
  emitProjectEvent(1, 'test', { ok: true });
  assert.equal(ion.messages.at(-1), 'event: test\ndata: {"ok":true}\n\n');
  assert.equal(dan.messages.length, 1); // doar mesajul de conectare

  disconnectUser(1, 10);
  emitProjectEvent(1, 'test', { ok: true });
  assert.equal(ion.ended, true);
  assert.equal(ion.messages.length, 2);
  dan.emit('close');
});
