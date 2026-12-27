import { Router } from 'express';
import { sequelize } from '../db.js';
import { Comment, Membership, Project, ROLES, Task, User } from '../models.js';
import { addClient, disconnectUser, emitProjectEvent } from '../events.js';
import { createToken, hasProjectRole, requireAuth } from '../auth.js';
import { checkPassword, hashPassword } from '../passwords.js';
import { sendEmail } from '../email.js';

export const router = Router();

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const cleanEmail = (email) => email.trim().toLowerCase();
// Alegem exact ce trimitem, ca passwordHash să nu iasă niciodată din server
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email });
const publicProject = (project, role) => ({
  id: project.id, name: project.name, description: project.description ?? null, role,
});
const publicComment = (comment) => ({
  id: comment.id,
  taskId: comment.taskId,
  text: comment.text,
  author: { id: comment.author.id, name: comment.author.name },
  createdAt: comment.createdAt,
});

router.post('/auth/register', async (req, res) => {
  const { name, email, password } = req.body ?? {};
  if (!isText(name) || !isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Numele, emailul și parola sunt obligatorii' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Parola trebuie să aibă cel puțin 8 caractere' });
  }
  try {
    const user = await User.create({
      name: name.trim(),
      email: cleanEmail(email),
      passwordHash: await hashPassword(password),
    });
    res.status(201).json(publicUser(user));
  } catch (err) {
    if (err.name !== 'SequelizeUniqueConstraintError') throw err; // o tratează app.js
    res.status(409).json({ error: 'Există deja un cont cu acest email' });
  }
});

router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Emailul și parola sunt obligatorii' });
  }
  const user = await User.findOne({ where: { email: cleanEmail(email) } });
  if (!user || !(await checkPassword(password, user.passwordHash))) {
    // același mesaj în ambele cazuri, ca să nu spunem ce anume a fost greșit
    return res.status(401).json({ error: 'Email sau parolă greșită' });
  }
  res.json({ token: createToken(user), user: publicUser(user) });
});

// Cine sunt eu? Prima rută păzită de requireAuth
router.get('/auth/me', requireAuth, async (req, res) => {
  const user = await User.findByPk(req.user.id);
  if (!user) return res.status(401).json({ error: 'Neautentificat' });
  res.json(publicUser(user));
})


// Proiectele mele, cu rolul pe care îl am în fiecare
router.get('/projects', requireAuth, async (req, res) => {
  const memberships = await Membership.findAll({
    where: { userId: req.user.id },
    include: 'project', // adu și proiectul de care ține fiecare rând
    order: [['projectId', 'ASC']],
  });
  res.json(memberships.map((m) => publicProject(m.project, m.role)));
});

// Cine creează proiectul devine managerul lui
router.post('/projects', requireAuth, async (req, res) => {
  const { name, description } = req.body ?? {};
  if (!isText(name)) {
    return res.status(400).json({ error: 'Numele proiectului este obligatoriu' });
  }
  // Tranzacție: se salvează ambele rânduri sau niciunul
  const project = await sequelize.transaction(async (transaction) => {
    const created = await Project.create({ name: name.trim(), description }, { transaction });
    await Membership.create(
      { userId: req.user.id, projectId: created.id, role: 'manager' },
      { transaction },
    );
    return created;
  });
  res.status(201).json(publicProject(project, 'manager'));
});

// Orice membru vede cine mai e în proiect
router.get('/projects/:id/members', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id))) {
    return res.status(403).json({ error: 'Nu ai acces la acest proiect' });
  }
  const memberships = await Membership.findAll({
    where: { projectId: req.params.id },
    include: 'user',
    order: [['id', 'ASC']],
  });
  res.json(memberships.map((m) => ({ ...publicUser(m.user), role: m.role })));
});

// Doar managerul adaugă membri, după emailul contului
router.post('/projects/:id/members', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id, ['manager']))) {
    return res.status(403).json({ error: 'Doar managerul poate adăuga membri' });
  }
  const { email, role = 'member' } = req.body ?? {};
  if (!isText(email) || !ROLES.includes(role)) {
    return res.status(400).json({ error: 'Emailul lipsește sau rolul nu este valid' });
  }
  const user = await User.findOne({ where: { email: cleanEmail(email) } });
  if (!user) return res.status(404).json({ error: 'Nu există un cont cu acest email' });
  try {
    await Membership.create({ userId: user.id, projectId: Number(req.params.id), role });
    emitProjectEvent(req.params.id, 'member.added', { userId: user.id, name: user.name, role });
        const project = await Project.findByPk(req.params.id);
    // Intenționat fără await: nu ținem managerul în loc după serviciul de email
    sendEmail({
      to: user.email,
      subject: `Ai fost adăugat în proiectul ${project.name}`,
      text: `Salut, ${user.name}! Rolul tău în proiect este: ${role}.`,
    });
    res.status(201).json({ ...publicUser(user), role });
  } catch (err) {
    if (err.name !== 'SequelizeUniqueConstraintError') throw err;
    res.status(409).json({ error: 'Persoana este deja în proiect' });
  }
});

// Doar managerul scoate membri; managerii nu pot fi scoși
router.delete('/projects/:id/members/:userId', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id, ['manager']))) {
    return res.status(403).json({ error: 'Doar managerul poate scoate membri' });
  }
  const { id: projectId, userId } = req.params;
  if (await hasProjectRole(userId, projectId, ['manager'])) {
    return res.status(409).json({ error: 'Un manager nu poate fi scos din proiect' });
  }
  const deleted = await Membership.destroy({ where: { projectId, userId, role: 'member' } });
  if (deleted === 0) return res.status(404).json({ error: 'Persoana nu este în proiect' });
  disconnectUser(projectId, userId); // nu mai primește nimic din acest moment
  emitProjectEvent(projectId, 'member.removed', { userId: Number(userId) });
  res.status(204).end(); // a mers, nu avem nimic de trimis înapoi
});


// Comentariile unei sarcini, de la cel mai vechi la cel mai nou
router.get('/tasks/:id/comments', requireAuth, async (req, res) => {
  const task = await Task.findByPk(req.params.id, { include: 'board' });
  if (!task) return res.status(404).json({ error: 'Sarcina nu există' });
  if (!(await hasProjectRole(req.user.id, task.board.projectId))) {
    return res.status(403).json({ error: 'Nu ai acces la acest proiect' });
  }
  const comments = await Comment.findAll({
    where: { taskId: task.id },
    include: 'author',
    order: [['id', 'ASC']],
  });
  res.json(comments.map(publicComment));
});

// Orice membru al proiectului poate comenta
router.post('/tasks/:id/comments', requireAuth, async (req, res) => {
  const task = await Task.findByPk(req.params.id, { include: 'board' });
  if (!task) return res.status(404).json({ error: 'Sarcina nu există' });
  if (!(await hasProjectRole(req.user.id, task.board.projectId))) {
    return res.status(403).json({ error: 'Nu ai acces la acest proiect' });
  }
  const { text } = req.body ?? {};
  if (!isText(text)) {
    return res.status(400).json({ error: 'Comentariul nu poate fi gol' });
  }
  const comment = await Comment.create({
    text: text.trim(),
    taskId: task.id,
    authorId: req.user.id, // din token, nu din ce trimite utilizatorul
  });
  await comment.reload({ include: 'author' }); // adu și numele autorului
  const result = publicComment(comment);
  emitProjectEvent(task.board.projectId, 'comment.created', result);
  res.status(201).json(result);
});


// Conexiunea în timp real: rămâne deschisă și primește evenimentele proiectului
router.get('/projects/:id/events', requireAuth, async (req, res) => {
  if (!(await hasProjectRole(req.user.id, req.params.id))) {
    return res.status(403).json({ error: 'Nu ai acces la acest proiect' });
  }
  addClient(req.params.id, req.user.id, res);
});