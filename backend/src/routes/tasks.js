import { Router } from 'express';
import { inTurn, sequelize } from '../db.js';
import { Board, Membership, STATUSES, Task, TaskHistory } from '../models.js';
import { checkTransition } from '../workflow.js';
import { emitProjectEvent } from '../events.js';
import { hasProjectRole, requireAuth } from '../auth.js';

export const router = Router();

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const publicBoard = (board) => ({ id: board.id, projectId: board.projectId, name: board.name });
const publicTask = (task) => ({
  id: task.id,
  boardId: task.boardId,
  title: task.title,
  description: task.description ?? null,
  status: task.status,
  dueDate: task.dueDate ?? null,
  assigneeId: task.assigneeId ?? null,
  version: task.version,
});

// Dată reală, scrisă AAAA-LL-ZZ (respinge și 2027-02-30)
const isDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

// Caută panoul și verifică dacă utilizatorul e în proiectul lui
async function findBoard(req, res) {
  const board = await Board.findByPk(req.params.id);
  if (!board) {
    res.status(404).json({ error: 'Panoul nu există' });
    return null;
  }
  if (!(await hasProjectRole(req.user.id, board.projectId))) {
    res.status(403).json({ error: 'Nu ai acces la acest proiect' });
    return null;
  }
  return board;
}

// Orice membru vede panourile proiectului
router.get('/projects/:id/boards', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id))) {
    return res.status(403).json({ error: 'Nu ai acces la acest proiect' });
  }
  const boards = await Board.findAll({ where: { projectId: req.params.id }, order: [['id', 'ASC']] });
  res.json(boards.map(publicBoard));
});

// Doar managerul creează panouri
router.post('/projects/:id/boards', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id, ['manager']))) {
    return res.status(403).json({ error: 'Doar managerul poate crea panouri' });
  }
  const { name } = req.body ?? {};
  if (!isText(name)) {
    return res.status(400).json({ error: 'Numele panoului este obligatoriu' });
  }
  const board = await Board.create({ name: name.trim(), projectId: Number(req.params.id) });
  const result = publicBoard(board);
  emitProjectEvent(board.projectId, 'board.created', result);
  res.status(201).json(result);
});

const SORT_FIELDS = ['createdAt', 'dueDate', 'title'];

// Sarcinile unui panou, cu filtrare, ordonare și paginare
router.get('/boards/:id/tasks', requireAuth, async (req, res) => {
  const board = await findBoard(req, res);
  if (!board) return;

  const { status, assigneeId, sort = 'createdAt', order = 'asc' } = req.query;
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  if (
    (status !== undefined && !STATUSES.includes(status))
    || (assigneeId !== undefined && !Number.isInteger(Number(assigneeId)))
    || !SORT_FIELDS.includes(sort)
    || !['asc', 'desc'].includes(order)
    || !Number.isInteger(page) || page < 1
    || !Number.isInteger(limit) || limit < 1 || limit > 100
  ) {
    return res.status(400).json({ error: 'Parametri de căutare invalizi' });
  }

  const where = { boardId: board.id };
  if (status !== undefined) where.status = status;
  if (assigneeId !== undefined) where.assigneeId = Number(assigneeId);

  // Baza de date întoarce doar pagina cerută și numărul total
  const { rows, count } = await Task.findAndCountAll({
    where,
    order: [[sort, order], ['id', 'ASC']],
    limit,
    offset: (page - 1) * limit,
  });
  res.json({ items: rows.map(publicTask), total: count, page, pages: Math.ceil(count / limit) });
});

// Orice membru poate crea o sarcină; ea începe mereu în TODO
router.post('/boards/:id/tasks', requireAuth, async (req, res) => {
  const board = await findBoard(req, res);
  if (!board) return;

  const { title, description = null, dueDate = null, assigneeId = null } = req.body ?? {};
  if (!isText(title)) {
    return res.status(400).json({ error: 'Titlul sarcinii este obligatoriu' });
  }
  if (description !== null && typeof description !== 'string') {
    return res.status(400).json({ error: 'Descrierea trebuie să fie text' });
  }
  if (dueDate !== null && !isDate(dueDate)) {
    return res.status(400).json({ error: 'Termenul trebuie să fie o dată de forma AAAA-LL-ZZ' });
  }
  if (assigneeId !== null
    && (!Number.isInteger(assigneeId) || !(await hasProjectRole(assigneeId, board.projectId)))) {
    return res.status(400).json({ error: 'Poți asigna doar un membru al proiectului' });
  }

  const task = await Task.create({
    title: title.trim(), description, dueDate, assigneeId, boardId: board.id,
  });
  const result = publicTask(task);
  emitProjectEvent(board.projectId, 'task.created', result);
  res.status(201).json(result);
});

// Sarcina, proiectul ei și rolul meu în acel proiect
async function findTask(req, res) {
  const task = await Task.findByPk(req.params.id, { include: 'board' });
  if (!task) {
    res.status(404).json({ error: 'Sarcina nu există' });
    return null;
  }
  const { projectId } = task.board;
  const membership = await Membership.findOne({ where: { userId: req.user.id, projectId } });
  if (!membership) {
    res.status(403).json({ error: 'Nu ai acces la acest proiect' });
    return null;
  }
  return { task, projectId, role: membership.role };
}

const STALE = 'Sarcina a fost modificată între timp. Reîncarcă și încearcă din nou';

// Salvează doar dacă versiunea nu s-a schimbat și notează în istoric ce s-a modificat
async function saveTask(task, changes, userId) {
  return inTurn(() => sequelize.transaction(async (transaction) => {
    const [updated] = await Task.update(
      { ...changes, version: task.version + 1 },
      { where: { id: task.id, version: task.version }, transaction },
    );
    if (updated === 0) return false; // altcineva a salvat primul
    await TaskHistory.bulkCreate(Object.entries(changes).map(([field, value]) => ({
      taskId: task.id,
      userId,
      field,
      oldValue: task[field] === null ? null : String(task[field]),
      newValue: value === null ? null : String(value),
    })), { transaction, validate: true });
    return true;
  }));
}
// Salvează, anunță ceilalți membri și întoarce sarcina nouă
async function saveAndReply(req, res, { task, projectId }, changes) {
  if (!(await saveTask(task, changes, req.user.id))) {
    return res.status(409).json({ error: STALE });
  }
  await task.reload();
  const result = publicTask(task);
  emitProjectEvent(projectId, 'task.updated', result);
  res.json(result);
}

router.get('/tasks/:id', requireAuth, async (req, res) => {
  const found = await findTask(req, res);
  if (found) res.json(publicTask(found.task));
});

// Modifică detaliile sarcinii; starea se schimbă doar prin ruta de mai jos
router.patch('/tasks/:id', requireAuth, async (req, res) => {
  const found = await findTask(req, res);
  if (!found) return;
  const { task, projectId, role } = found;
  const body = req.body ?? {};
  const { version, title, description, dueDate, assigneeId } = body;

  if (!Number.isInteger(version)) {
    return res.status(400).json({ error: 'Versiunea sarcinii este obligatorie' });
  }
  if (version !== task.version) return res.status(409).json({ error: STALE });
  if (task.status === 'DONE') {
    return res.status(409).json({ error: 'O sarcină terminată nu mai poate fi modificată' });
  }
  if ('status' in body) {
    return res.status(400).json({ error: 'Starea se schimbă prin /tasks/:id/status' });
  }
  if (title !== undefined && !isText(title)) {
    return res.status(400).json({ error: 'Titlul nu poate fi gol' });
  }
  if (description !== undefined && description !== null && typeof description !== 'string') {
    return res.status(400).json({ error: 'Descrierea trebuie să fie text' });
  }
  if (dueDate !== undefined && dueDate !== null && !isDate(dueDate)) {
    return res.status(400).json({ error: 'Termenul trebuie să fie o dată de forma AAAA-LL-ZZ' });
  }
  if (assigneeId !== undefined && assigneeId !== null
    && (!Number.isInteger(assigneeId) || !(await hasProjectRole(assigneeId, projectId)))) {
    return res.status(400).json({ error: 'Poți asigna doar un membru al proiectului' });
  }
    // Un membru poate prelua o sarcină liberă; pe una deja asignată o mută doar managerul
  if (assigneeId !== undefined && assigneeId !== task.assigneeId
    && task.assigneeId !== null && role !== 'manager') {
    return res.status(403).json({ error: 'Doar managerul poate schimba persoana asignată' });
  }
  if (assigneeId === null && task.status !== 'TODO') {
    return res.status(409).json({ error: 'O sarcină începută trebuie să rămână asignată' });
  }

  // Păstrăm doar câmpurile trimise care chiar se schimbă
  const wanted = { title: title?.trim(), description, dueDate, assigneeId };
  const changes = Object.fromEntries(
    Object.entries(wanted).filter(([key, value]) => value !== undefined && value !== task[key]),
  );
  if (Object.keys(changes).length === 0) return res.json(publicTask(task));
  await saveAndReply(req, res, found, changes);
});

// Schimbă starea, după regulile din workflow.js
router.post('/tasks/:id/status', requireAuth, async (req, res) => {
  const found = await findTask(req, res);
  if (!found) return;
  const { task, role } = found;
  const { status, version } = req.body ?? {};

  if (!STATUSES.includes(status) || !Number.isInteger(version)) {
    return res.status(400).json({ error: 'Starea sau versiunea nu este validă' });
  }
  if (version !== task.version) return res.status(409).json({ error: STALE });
  const problem = checkTransition(task, status, { userId: req.user.id, role });
  if (problem) return res.status(problem.status).json({ error: problem.error });
  await saveAndReply(req, res, found, { status });
});

// Cine, ce și când a modificat
router.get('/tasks/:id/history', requireAuth, async (req, res) => {
  const found = await findTask(req, res);
  if (!found) return;
  const entries = await TaskHistory.findAll({
    where: { taskId: found.task.id },
    include: 'user',
    order: [['id', 'ASC']],
  });
  res.json(entries.map((e) => ({
    field: e.field,
    oldValue: e.oldValue,
    newValue: e.newValue,
    user: { id: e.user.id, name: e.user.name },
    createdAt: e.createdAt,
  })));
});