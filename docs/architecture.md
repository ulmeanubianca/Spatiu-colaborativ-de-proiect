# Arhitectură

```
Client (React, M3) --HTTP/JSON--> Express --Sequelize--> SQLite
        ^                            |
        +---- evenimente (SSE) ------+----HTTP----> serviciu de email (simulat)
```

## Partea A: acces, colaborare, timp real
| Fișier din `backend/src` | Rol |
|---|---|
| `server.js`, `app.js` | pornesc serverul; leagă rutele, CORS și tratarea erorilor |
| `auth.js`, `passwords.js` | token, verificarea rolului, hash-ul parolei |
| `routes/access.js` | conturi, proiecte, membri, comentarii, conexiunea în timp real |
| `events.js` | conexiunile deschise și trimiterea evenimentelor |
| `email.js` | apelul către serviciul extern, vezi [email-service.md](email-service.md) |
| `models.js`, `db.js` | tabelele și conexiunea la baza de date |

## Partea B: panouri, sarcini, stări
| Fișier din `backend/src` | Rol |
|---|---|
| `routes/tasks.js` | panouri, sarcini, modificări, istoric |
| `workflow.js` | tranzițiile permise între stări |

## Securitate
- **Parole:** salvate doar ca hash `scrypt`, cu sare diferită pentru fiecare cont.
- **Token:** JWT semnat cu `JWT_SECRET`, valabil 8 ore, trimis în antetul `Authorization: Bearer`. Nu folosim cookie-uri, deci browserul nu îl atașează singur la cererile făcute de alte site-uri.
- **Permisiuni:** rolul se citește din baza de date la fiecare cerere, nu din token. Un membru scos pierde accesul imediat, chiar dacă tokenul mai este valabil.
- **CORS:** doar interfața noastră (`CLIENT_URL`, implicit `http://localhost:5173`) poate citi răspunsurile din browser. CORS nu ține loc de autentificare: programele din afara browserului nu îl respectă.
- **Erori:** mereu în forma `{ "error": "mesaj" }`. La 500 clientul primește doar „Eroare de server”, iar detaliile rămân în jurnalul serverului.
- **Secrete:** în `.env`, care nu se urcă în Git.
- **Limite:** nu limităm numărul de încercări de login și nu putem anula un token înainte să expire.

## Decizii
- [ADR 001: timp real cu SSE](adr/001-rtm.md)
- [ADR 002: stările sarcinilor](adr/002-sta.md)
