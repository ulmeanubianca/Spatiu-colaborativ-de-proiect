import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const ATTEMPTS = 3;

// Trimite un email prin serviciul extern. Întoarce true sau false, nu aruncă erori:
// un email netrimis nu trebuie să strice operația care l-a cerut.
export async function sendEmail(email, { timeoutMs = 2000, waitMs = 500 } = {}) {
  const url = process.env.EMAIL_URL;
  if (!url) return false; // serviciul nu este configurat

  const id = randomUUID(); // același la toate încercările, ca să nu ajungă de două ori
  let reason;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(`${url}/emails`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...email }),
        signal: AbortSignal.timeout(timeoutMs), // nu așteptăm la nesfârșit
      });
      if (res.ok) return true;
      reason = `a răspuns ${res.status}`;
      if (res.status < 500) break; // cererea noastră e greșită, repetarea nu ajută
    } catch (err) {
      reason = err.name === 'TimeoutError' ? 'nu a răspuns la timp' : 'nu poate fi contactat';
    }
    if (attempt < ATTEMPTS) await sleep(waitMs * attempt);
  }
  console.error(`Email netrimis: serviciul ${reason}`); // fără adresă, e dată personală
  return false;
}