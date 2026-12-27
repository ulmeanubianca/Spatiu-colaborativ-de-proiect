# Utilizarea AI

## Instrumente
Claude, folosit pentru explicarea conceptelor, propuneri de cod și teste. Codul a fost adăugat manual în proiect, pas cu pas, și rulat local.

## Caz tehnic, persoana A: testele care nu se mai terminau
- **Cerință:** verificarea serviciului extern, inclusiv când nu răspunde.
- **Intervenția agentului:** a scris simulatorul de email și `email.test.js`.
- **Defect:** toate verificările treceau, dar `npm test` nu se încheia. La final se închideau conexiunile simulatorului, însă serverul lui continua să asculte, iar Node nu se oprește cât timp un server este pornit.
- **Remediere:** în `after`, pe lângă `emailServer.closeAllConnections()`, se apelează și `emailServer.close()`. Agentul a găsit și corectat defectul înainte să predea codul.
- **Verificarea mea:** Am rulat npm test cat timp emailServer.close() lipsea si am observat ca nu se incheia comanda. Dupa ce l-am pus la loc, partea de backend a trecut toate testele pana la final.
- **Ce am înțeles:** Trebuie gestionat cu atentie fiecare server, iar logica si cronologia pasilor sta la baza unei aplicatii corect dezvoltate, fara intreruperi inutile. De asemenea, un server pornit tine programul Node deschis, de aceea fiecare server pornit in teste trebuie inchis la un moment dat.

## Caz tehnic, persoana B
DE COMPLETAT de persoana B.
