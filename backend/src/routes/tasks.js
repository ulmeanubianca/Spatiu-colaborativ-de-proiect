import { Router } from 'express';
import { Board } from '../models.js';
import { emitProjectEvent } from '../events.js';
import { hasProjectRole, requireAuth } from '../auth.js';

export const router = Router();

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const publicBoard = (board) => ({ id: board.id, projectId: board.projectId, name: board.name });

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