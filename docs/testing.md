# Testare

Rulare, din `backend`: `npm test` pentru teste, `npm run coverage` pentru teste și raport. Raportul detaliat apare în `backend/coverage/index.html`.

Testele folosesc o bază de date în memorie și porturi libere alese automat, deci nu ating datele de lucru.

## Partea A
| Fișier | Tip | Ce verifică |
|---|---|---|
| `unit.test.js` | unitate | hash-ul parolei, `requireAuth`, trimiterea evenimentelor |
| `app.test.js` | integrare | CORS, JSON greșit, `/health` |
| `auth.test.js` | integrare | înregistrare, login, token lipsă, falsificat sau expirat |
| `projects.test.js` | integrare | proiecte, membri, permisiuni pe rol și pe proiect |
| `comments.test.js` | integrare | comentarii, acces, autorul luat din token |
| `events.test.js` | integrare, RTM | evenimente doar pentru membri, izolare între proiecte |
| `rtm.test.js` | integrare, RTM | 20 de clienți, întârziere, căderea rețelei și reconectarea |
| `email.test.js` | unitate și integrare | serviciul extern: succes, eroare, fără răspuns, email dublu |
| `workflow.test.js` | unitate, STA | toate cele 16 combinații de stări, cine are voie să mute sarcina, sarcina neasignată |

## Partea B
| Fișier | Tip | Ce verifică |
|---|---|---|
| `boards.test.js` | integrare | creare și listare panouri, permisiuni |
| `tasks.test.js` | integrare | creare, asignare, date invalide, filtrare, ordonare, paginare |
| `states.test.js` | integrare, STA | tranziții permise și interzise, roluri, cine poate schimba asignarea, versiune, editări simultane, istoric |

## Coverage
Praguri: 70% instrucțiuni (statements) și 60% ramuri (branches). `npm run coverage` eșuează dacă scădem sub ele.

Rezultat pentru tot backendul, la 30.12.2026: 99,85% instrucțiuni, 94,94% ramuri.

Excluse din calcul:
- `src/server.js`: doar pornește serverul pe un port;
- `src/init-db.js`: comandă rulată manual, care doar creează tabelele;
- `scripts` și `simulator`: unelte de probă, nu fac parte din aplicație.

## Ce nu este testat și riscul
- Ping-ul trimis la 20 s nu are test automat, pentru că ar încetini rularea. Dacă s-ar strica, clienții s-ar reconecta inutil la 45 s, dar nu s-ar pierde date.
- Două cereri simultane de adăugare a aceluiași membru nu au test. Baza de date oprește dublura prin indexul unic pe utilizator și proiect.
- Expirarea tokenului cât timp o conexiune în timp real este deschisă: conexiunea rămâne activă până la închidere.
- Coverage-ul mare arată că rândurile au fost rulate, nu că toate situațiile au fost verificate.
