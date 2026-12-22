import { sequelize } from './db.js';
import './models.js';

await sequelize.sync(); // creează tabelele care lipsesc
console.log('Tabelele au fost create.');
await sequelize.close();
