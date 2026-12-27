# Serviciul extern simulat: email

Când un manager adaugă un membru, serverul îi trimite acestuia un email printr-un serviciu extern. Folosim un simulator local (`backend/simulator`), ca să putem reproduce erorile fără costuri.

## Contract
`POST {EMAIL_URL}/emails`
```json
{ "id": "uuid", "to": "ion@test.ro", "subject": "...", "text": "..." }
```
| Răspuns | Înseamnă | Ce face serverul nostru |
|---|---|---|
| 202 | email acceptat | gata |
| 400 | cerere greșită | renunță, repetarea nu ajută |
| 5xx, fără răspuns în 2 s sau serviciu oprit | problemă temporară | încearcă de cel mult 3 ori, cu pauze de 0,5 s și 1 s |

`id` este același la toate încercările. Serviciul recunoaște un email repetat și nu îl trimite de două ori.

## Decizii
- Adăugarea membrului nu depinde de email: membrul este salvat și managerul primește răspunsul imediat.
- În jurnal scriem că un email nu a plecat, dar fără adresă, pentru că este dată personală.

## Simularea erorilor
Începutul adresei alege comportamentul: `eroare...` răspunde 500, `lent...` nu răspunde, `instabil...` acceptă emailul, dar prima dată răspunde 503.

## Limite
Dacă toate încercările eșuează sau serverul se oprește între timp, emailul se pierde. O coadă salvată în baza de date ar rezolva asta, dar tema nu o cere.
