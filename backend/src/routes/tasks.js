import { Router } from 'express';
import { Board, STATUSES, Task } from '../models.js';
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