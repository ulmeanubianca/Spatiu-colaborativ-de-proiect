// Cine ascultă acum: { projectId, userId, res } pentru fiecare conexiune deschisă
const clients = new Set();

// Păstrează conexiunea deschisă, ca să putem trimite evenimente prin ea
export function addClient(projectId, userId, res) {
  const client = { projectId: Number(projectId), userId: Number(userId), res };
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.write(': conectat\n\n'); // un comentariu, clientul îl ignoră
  clients.add(client);
  res.on('close', () => clients.delete(client)); // a închis pagina
}

// Trimite un eveniment tuturor celor care ascultă proiectul
export function emitProjectEvent(projectId, type, data) {
  const message = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    if (client.projectId === Number(projectId)) client.res.write(message);
  }
}

// Închide conexiunile cuiva care nu mai are acces la proiect
export function disconnectUser(projectId, userId) {
  for (const client of clients) {
    if (client.projectId === Number(projectId) && client.userId === Number(userId)) {
      clients.delete(client);
      client.res.end();
    }
  }
}

// La 20 de secunde trimitem un semn de viață, ca un client să știe că firul merge
const PING_MS = 20000;
setInterval(() => {
  for (const client of clients) client.res.write(': ping\n\n');
}, PING_MS).unref(); // nu ține programul pornit doar pentru asta