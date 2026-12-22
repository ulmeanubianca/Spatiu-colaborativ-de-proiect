import express from 'express';
import { requireAuth } from './auth.js';

export const app = express();
app.use(express.json()); // citește datele JSON din cereri

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/me', requireAuth, (req, res) => res.json(req.user));