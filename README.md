# Spațiu colaborativ de proiect

Aplicație în care o echipă își gestionează proiectele, sarcinile și comentariile pe panouri comune. Modificările apar în timp real la toți membrii proiectului.

Proiect pentru disciplina Tehnologii Web, tema 2, cu pachetele arhitecturale **RTM** (colaborare în timp real) și **STA** (fluxuri cu stări).

**Stadiu:** backendul (M2) este funcțional. Interfața React urmează la M3.

## Echipa
| Persoana | Partea |
|---|---|
| Ulmeanu Bianca | A: conturi, proiecte, membri, comentarii, timp real (RTM), serviciul de email |
| Zegheru Teodora | B: panouri, sarcini, asignări, termene, istoric, stări (STA) |

## Tehnologii
JavaScript (module ES), Node.js, Express, Sequelize, SQLite.

## Instalare
Ai nevoie de Git și de Node.js 24 (versiunea cu care am lucrat).

```bash
git clone https://github.com/ulmeanubianca/Spatiu-colaborativ-de-proiect.git
cd Spatiu-colaborativ-de-proiect/backend
npm ci
cp .env.example .env
```

În `.env` înlocuiește valoarea lui `JWT_SECRET` cu un text lung și aleatoriu. Poți genera unul cu:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| Variabilă | Rol |
|---|---|
| `JWT_SECRET` | semnează tokenurile de login; obligatorie |
| `EMAIL_URL` | adresa serviciului de email; dacă lipsește, nu se trimit emailuri |
| `CLIENT_URL` | adresa interfeței permise prin CORS; implicit `http://localhost:5173` |

## Baza de date
Toate comenzile de aici înainte se rulează din `backend`.

```bash
npm run db:init   # creează tabelele
npm run db:seed   # adaugă datele de probă
```

Baza de date este fișierul `backend/database.sqlite`. Ca să o iei de la capăt, oprește serverul, șterge fișierul și rulează din nou cele două comenzi.

Conturi de probă, toate cu parola `parola-demo`:

| Email | Rol în „Aplicație demo” |
|---|---|
| `ana@demo.ro` | manager |
| `ion@demo.ro`, `eva@demo.ro` | membri |
| `dan@demo.ro` | nu este în proiect |

## Pornire
```bash
npm run email     # serviciul de email simulat, într-un terminal separat (opțional)
npm run dev       # dezvoltare: repornește la fiecare modificare
npm start         # producție: aceeași aplicație, fără repornire automată
```

Folosește fie `npm run dev`, fie `npm start`. Serverul pornește pe `http://localhost:3000`; verificare: `http://localhost:3000/health` răspunde `{"status":"ok"}`. Backendul nu are pas de build.

## Teste și coverage
```bash
npm test
npm run coverage
```

Testele folosesc baze de date separate, deci nu ating datele de lucru. Raportul detaliat apare în `backend/coverage/index.html`. Vezi [docs/testing.md](docs/testing.md).

## API
În afară de `/health`, înregistrare și login, toate rutele cer antetul `Authorization: Bearer <token>`. Erorile au forma `{ "error": "mesaj" }`.

| Metodă și rută | Ce face | Cine |
|---|---|---|
| `POST /auth/register` | creează un cont | oricine |
| `POST /auth/login` | întoarce tokenul | oricine |
| `GET /auth/me` | contul meu | autentificat |
| `GET /projects` | proiectele mele | autentificat |
| `POST /projects` | creează un proiect și devine managerul lui | autentificat |
| `GET /projects/:id/members` | lista membrilor | membru |
| `POST /projects/:id/members` | adaugă un membru | manager |
| `DELETE /projects/:id/members/:userId` | scoate un membru | manager |
| `GET /projects/:id/events` | evenimente în timp real (SSE) | membru |
| `GET /projects/:id/boards` | panourile proiectului | membru |
| `POST /projects/:id/boards` | creează un panou | manager |
| `GET /boards/:id/tasks` | sarcinile unui panou | membru |
| `POST /boards/:id/tasks` | creează o sarcină | membru |
| `GET /tasks/:id` | o sarcină | membru |
| `PATCH /tasks/:id` | modifică titlul, descrierea, termenul sau asignarea | membru; reasignarea doar managerul |
| `POST /tasks/:id/status` | schimbă starea | persoana asignată sau managerul |
| `GET /tasks/:id/history` | istoricul modificărilor | membru |
| `GET /tasks/:id/comments` | comentariile sarcinii | membru |
| `POST /tasks/:id/comments` | adaugă un comentariu | membru |

Lista sarcinilor acceptă `status`, `assigneeId`, `sort` (`createdAt`, `dueDate`, `title`), `order` (`asc`, `desc`), `page` și `limit` (cel mult 100). Exemplu: `/boards/1/tasks?status=TODO&sort=dueDate&page=1&limit=10`.

`PATCH /tasks/:id` și `POST /tasks/:id/status` cer și `version`, versiunea sarcinii pe care ai citit-o. Dacă altcineva a modificat-o între timp, răspunsul este 409.

## Stările unei sarcini
```
TODO <--> IN_PROGRESS <--> IN_REVIEW --> DONE
               ^                          |
               +------- redeschidere -----+
```

Doar managerul aprobă (`DONE`), trimite înapoi din `IN_REVIEW` sau redeschide o sarcină. O sarcină neasignată nu poate fi începută.

## Demonstrație
**Timp real (RTM).** După `npm run db:seed`, pe o bază de date nouă, cu serverul pornit, deschide un al doilea terminal în `backend`:

```bash
node scripts/listen.js ion@demo.ro parola-demo 1
```

Ultimul număr este `id`-ul proiectului. Orice modificare făcută de Ana în proiect apare imediat în acest terminal. Dacă oprești și repornești serverul, clientul se reconectează singur.

**Stări (STA).** `node --env-file=.env.test --test test/states.test.js test/workflow.test.js` rulează tranzițiile permise și interzise, rolurile și editările simultane.

Cereri gata scrise pentru extensia REST Client din VS Code: `backend/requests.http`.

## Documentație
- [Arhitectură și securitate](docs/architecture.md)
- [Testare](docs/testing.md)
- [ADR 001: timp real cu SSE](docs/adr/001-rtm.md)
- [ADR 002: stările sarcinilor](docs/adr/002-sta.md)
- [Serviciul de email simulat](docs/email-service.md)
- [Utilizarea AI](docs/ai-usage.md)
