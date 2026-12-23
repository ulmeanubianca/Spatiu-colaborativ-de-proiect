// Exemplu: node scripts/listen.js ana@test.ro parola-buna 1
import { connect } from './sse-client.js';

const [email, password, projectId] = process.argv.slice(2);
const baseUrl = 'http://localhost:3000';

const login = await fetch(`${baseUrl}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const { token, error } = await login.json();
if (!token) throw new Error(error);

const { closed } = await connect({
  baseUrl, projectId, token, onEvent: (type, data) => console.log(type, data),
});
console.log(`${email} ascultă proiectul ${projectId}. Oprești cu Ctrl+C.`);
await closed;
console.log('Serverul a închis conexiunea.');
