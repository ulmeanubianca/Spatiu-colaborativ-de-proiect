import { Sequelize } from 'sequelize';

// Baza de date este un singur fișier; testele pot folosi alta prin DB_FILE
export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: process.env.DB_FILE || 'database.sqlite',
  logging: false,
});
// SQLite permite o singură scriere odată, așa că salvările își așteaptă rândul
let queue = Promise.resolve();
export function inTurn(job) {
  const result = queue.then(job);
  queue = result.catch(() => {}); // o eroare nu trebuie să blocheze coada
  return result;
}