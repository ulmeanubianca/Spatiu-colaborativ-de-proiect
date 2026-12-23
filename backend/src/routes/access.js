import { Router } from 'express';
import { User } from '../models.js';
import { createToken, requireAuth } from '../auth.js';
import { checkPassword, hashPassword } from '../passwords.js';

export const router = Router();

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const cleanEmail = (email) => email.trim().toLowerCase();
// Alegem exact ce trimitem, ca passwordHash să nu iasă niciodată din server
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email });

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
