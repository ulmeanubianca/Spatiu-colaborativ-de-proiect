import jwt from 'jsonwebtoken';
import { Membership, ROLES } from './models.js';

const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error('Lipsește JWT_SECRET din fișierul .env');

// Legitimația primită la login; expiră după 8 ore
export function createToken(user) {
  return jwt.sign({ id: user.id }, SECRET, { expiresIn: '8h' });
}

// Paznicul: lasă cererea să treacă doar cu un token valid
export function requireAuth(req, res, next) {
  const [type, token] = (req.get('Authorization') ?? '').split(' ');
  try {
    if (type !== 'Bearer') throw new Error('Lipsește tokenul');
    const { id } = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
    req.user = { id };
  } catch {
    return res.status(401).json({ error: 'Neautentificat' });
  }
  next(); // totul e în regulă, mergi mai departe
}

export async function hasProjectRole(userId, projectId, roles = ROLES) {
  const m = await Membership.findOne({ where: { userId, projectId } });
  return m !== null && roles.includes(m.role);
}