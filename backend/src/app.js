import express from 'express';
import { router as accessRouter } from './routes/access.js';
import { router as tasksRouter } from './routes/tasks.js';

export const app = express();
app.use(express.json());

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use(accessRouter);
app.use(tasksRouter);

// Toate erorile au același format: { "error": "mesaj" }
app.use((err, req, res, next) => {
  const invalid = err.name.startsWith('Sequelize') && err.name.includes('Validation');
  const status = invalid ? 400 : err.status || 500;
  res.status(status).json({ error: status === 500 ? 'Eroare de server' : err.message });
});