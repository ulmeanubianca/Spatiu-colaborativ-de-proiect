// Exemplu: node scripts/listen.js ana@test.ro parola-buna 1
import { stayConnected } from './sse-client.js';

const [email, password, projectId] = process.argv.slice(2);
const baseUrl = 'http://localhost:3000';

const login = await fetch(`${baseUrl}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const { token, error } = await login.json();
if (!token) throw new Error(error);

// Starea completă, cerută din nou la fiecare conectare
async function showMembers() {
  const res = await fetch(`${baseUrl}/projects/${projectId}/members`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Nu am putut cere membrii: ${res.status}`);
  const members = await res.json();
  console.log('Conectat. Membri acum:', members.map((m) => m.name).join(', '));
}

try {
  await stayConnected({
    baseUrl,
    projectId,
    token,
    onSync: showMembers,
    onEvent: (type, data) => console.log(type, data),
    onRetry: (ms) => console.log(`Conexiune pierdută, reîncerc în ${ms / 1000} s`),
  });
} catch (err) {
  console.log('M-am oprit:', err.message);
}
