import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

// Transformă parola într-un text din care nu poate fi citită înapoi
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex'); // diferit la fiecare cont
  const hash = await scryptAsync(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

// Repetă calculul cu aceeași sare și compară rezultatele
export async function checkPassword(password, saved) {
  const [salt, hash] = saved.split(':');
  const attempt = await scryptAsync(password, salt, 64);
  return timingSafeEqual(attempt, Buffer.from(hash, 'hex'));
}