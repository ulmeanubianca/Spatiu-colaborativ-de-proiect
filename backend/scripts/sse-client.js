// Ascultă evenimentele unui proiect; apelează onEvent(tip, date) la fiecare.
// Folosit de listen.js și de teste.
export async function connect({ baseUrl, projectId, token, onEvent, signal }) {
  const res = await fetch(`${baseUrl}/projects/${projectId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!res.ok) throw new Error(`Serverul a răspuns ${res.status}`);
  return { closed: read(res.body, onEvent) }; // closed se termină odată cu conexiunea
}

async function read(body, onEvent) {
  let buffer = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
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
