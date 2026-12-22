import express from 'express';

export const app = express();
app.use(express.json()); // citește datele JSON din cereri

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});