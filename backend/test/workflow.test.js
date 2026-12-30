import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES } from '../src/models.js';
import { checkTransition } from '../src/workflow.js';
 
// Teste de unitate: doar regulile, fără server și fără bază de date
const ION = 1;
const EVA = 2;
const ANA = 3;
const manager = { userId: ANA, role: 'manager' };
const assignee = { userId: ION, role: 'member' };
const other = { userId: EVA, role: 'member' };
const task = (status, assigneeId = ION) => ({ status, assigneeId });
 
// Scrise separat de workflow.js, ca testul să prindă o regulă schimbată din greșeală
const ALLOWED = [
  'TODO>IN_PROGRESS', 'IN_PROGRESS>TODO', 'IN_PROGRESS>IN_REVIEW',
  'IN_REVIEW>IN_PROGRESS', 'IN_REVIEW>DONE', 'DONE>IN_PROGRESS',
];
 
test('managerul poate face exact tranzițiile permise', () => {
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      const result = checkTransition(task(from), to, manager);
      if (ALLOWED.includes(`${from}>${to}`)) assert.equal(result, null, `${from}>${to}`);
      else assert.equal(result.status, 409, `${from}>${to}`);
    }
  }
});
 
test('persoana asignată lucrează, dar nu aprobă și nu redeschide', () => {
  assert.equal(checkTransition(task('TODO'), 'IN_PROGRESS', assignee), null);
  assert.equal(checkTransition(task('IN_PROGRESS'), 'IN_REVIEW', assignee), null);
  assert.equal(checkTransition(task('IN_REVIEW'), 'DONE', assignee).status, 403);
  assert.equal(checkTransition(task('DONE'), 'IN_PROGRESS', assignee).status, 403);
});
 
test('alt membru nu poate muta sarcina', () => {
  assert.equal(checkTransition(task('TODO'), 'IN_PROGRESS', other).status, 403);
});
 
test('o sarcină neasignată nu poate fi începută', () => {
  assert.equal(checkTransition(task('TODO', null), 'IN_PROGRESS', manager).status, 409);
});
 