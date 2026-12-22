import { Membership, ROLES } from './models.js';

// FALS, temporar: crede ce scrie în antetul X-User-Id
export function requireAuth(req, res, next) {
  const id = Number(req.get('X-User-Id'));
  if (process.env.NODE_ENV === 'production' || !id) {
    return res.status(401).json({ error: 'Neautentificat' });
  }
  req.user = { id };
  next(); // totul e în regulă, mergi mai departe
}

export async function hasProjectRole(userId, projectId, roles = ROLES) {
  const m = await Membership.findOne({ where: { userId, projectId } });
  return m !== null && roles.includes(m.role);
}