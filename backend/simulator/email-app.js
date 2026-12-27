import express from 'express';

// Un serviciu de email de probă: nu trimite nimic, doar ține minte ce a primit
export const sent = new Map(); // id-ul emailului → emailul
export const attempts = []; // adresa din fiecare cerere, ca să putem număra încercările

export const emailApp = express();
emailApp.use(express.json());

emailApp.get('/emails', (req, res) => res.json([...sent.values()]));

emailApp.post('/emails', (req, res) => {
  const { id, to, subject, text } = req.body ?? {};
  if (!id || !to || !subject || !text) return res.status(400).json({ error: 'Email incomplet' });
  attempts.push(to);

  // Începutul adresei alege ce problemă simulăm
  if (to.startsWith('eroare')) return res.status(500).json({ error: 'Eroare simulată' });
  if (to.startsWith('lent')) return; // nu răspunde niciodată

  const isNew = !sent.has(id); // același id înseamnă același email, trimis din nou
  if (isNew) {
    sent.set(id, { id, to, subject, text });
    console.log(`Email către ${to}: ${subject}`);
  }
  // „instabil”: prima dată primește emailul, dar răspunde cu eroare
  if (to.startsWith('instabil') && isNew) return res.status(503).json({ error: 'Încearcă din nou' });
  res.status(202).json({ id });
});
