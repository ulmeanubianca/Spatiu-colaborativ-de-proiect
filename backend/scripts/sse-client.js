import { setTimeout as sleep } from 'node:timers/promises';

// Ascultă evenimentele unui proiect; apelează onEvent(tip, date) la fiecare.
// Dacă nu vine nimic timp de silenceMs (nici ping), considerăm că firul e mort.
export async function connect({ baseUrl, projectId, token, onEvent, signal, silenceMs = 45000 }) {
  const silence = new AbortController();
  const timer = setTimeout(() => silence.abort(), silenceMs);
  const signals = signal ? [signal, silence.signal] : [silence.signal];
  try {
    const res = await fetch(`${baseUrl}/projects/${projectId}/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.any(signals),
    });
    if (!res.ok) {
      throw Object.assign(new Error(`Serverul a răspuns ${res.status}`), { status: res.status });
    }
    // closed se termină odată cu conexiunea
    const closed = read(res.body, onEvent, () => timer.refresh()).finally(() => clearTimeout(timer));
    closed.catch(() => {}); // cine vrea să afle eroarea folosește await closed
    return { closed };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

// Ca și connect, dar se reconectează singur când cade firul
export async function stayConnected({ onSync, onRetry = () => {}, retryMs = 1000, signal, ...options }) {
  let wait = retryMs;
  while (!signal?.aborted) {
    const attempt = new AbortController(); // închide firul acestei încercări
    const signals = signal ? [signal, attempt.signal] : [attempt.signal];
    try {
      const { closed } = await connect({ ...options, signal: AbortSignal.any(signals) });
      await onSync(); // întâi ascultăm, apoi cerem datele: așa nu rămâne niciun gol
      wait = retryMs;
      await closed;
    } catch (err) {
      if (err.status === 401 || err.status === 403) throw err; // nu mai avem voie, ne oprim
    } finally {
      attempt.abort();
    }
    if (signal?.aborted) return;
    onRetry(wait);
    await sleep(wait);
    wait = Math.min(wait * 2, 30000); // așteptăm tot mai mult, să nu sufocăm serverul
  }
}

async function read(body, onEvent, onData) {
  let buffer = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    onData();
    buffer += chunk;
    const messages = buffer.split('\n\n'); // un rând gol desparte mesajele
    buffer = messages.pop(); // ultimul poate fi incomplet, îl păstrăm
    for (const message of messages) {
      const type = message.match(/^event: (.*)$/m)?.[1];
      const data = message.match(/^data: (.*)$/m)?.[1];
      if (type) onEvent(type, JSON.parse(data));
    }
  }
}
