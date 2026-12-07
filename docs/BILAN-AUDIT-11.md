# Bilan de l'audit AUD-11 (engagement, motivation, gamification, fidélisation)

Audit du 19/11/2026 : 17 constats (7 moyens, 7 faibles, 3 observations), note 65/100, niveau 3. Rapport : `Claude outputs/Audit-11/` (hors dépôt).
Tous les constats sont à traiter (décision du 19/11/2026), en 8 lots, protocole par lot et par push (validation avant code, version et
vérification après livraison, test réel sur copie locale après chaque push, noté dans chaque compte rendu).

| Lot | Version | Constats | Contenu | État |
|---|---|---|---|---|
| 1 | 9.97.0 | 001, 015, 017 | Objectif du jour atteint par mots nets OU 20 min de saisie (`dayGoalPct`), net signé dans la barre latérale, message d'objectif différé (3 s sans frappe, jamais en Focus/Lecture), mode « sans chiffres » (`hide-counters`, préférence d'appareil) ; `lot-aud11-1-indicateurs-du-jour.test.js` | livré |
| 2 | 9.98.0 | 005, 007 | Meilleure série et jours d'écriture sur 30 (`computeBestStreak`, `writingDaysIn`, message de reprise neutre), unité d'objectif au choix (`db.goalUnit` mots / minutes / aucun, `db.dailyMinutes`) ; `lot-aud11-2-serie-objectif.test.js` | livré |
| 3 | — | 003, 009 | Jalons factuels, bilan de séance | **annulé par le propriétaire le 19/11/2026** (voir `docs/RISQUES.md`) |
| 4 | 9.99.0 | 008, 011 | Historique des 20 derniers sprints (appareil) et comparaison à durée égale, sprint de 5 min ; créneau productif sur 90 jours glissants (`db.hourlyDays`, champ dérivé) ; `lot-aud11-4-sprint-creneau.test.js` | livré |
| 5 | 9.100.0 | 004, 016 | Section « Sur la durée » (12 semaines en graphique, 12 mois en liste, résumé depuis le début, `weeklyWordsSeries`, `monthlyStats`, `sinceStartSummary`), carte « Jours d'écriture (90 derniers) » ; `lot-aud11-5-duree.test.js` | livré |
| 6 | — | 006, 010 | Carte « Reprendre », pistes contextuelles | **annulé par le propriétaire le 07/12/2026** (voir `docs/RISQUES.md`) |
| 7 | 9.101.0 | 002 | Roman graphique : `trackActiveTime` dans `gnUpdateDailyStats` (jour d'écriture sans mot), objectif en pages `db.pageGoal` (champ « Pages visées », `gnGoalText`), carte de bibliothèque en pages (`entry.pageGoal`) ; sprint et barre du jour hors périmètre ; `lot-aud11-7-roman-graphique.test.js` + 1 parcours navigateur | livré |
| 8 | — | 012, 013, 014 | Suggestions du Coach, rappel .ics, aide à l'envoi à un lecteur | **annulé par le propriétaire le 07/12/2026** (voir `docs/RISQUES.md`) |

**Clôture le 07/12/2026 en v9.101.0** : 17 constats, 10 traités (001, 002, 004, 005, 007, 008, 011, 015, 016, 017), 7 refusés avec les lots 3, 6 et 8 annulés (003, 009, 006, 010, 012, 013, 014 ; voir `docs/RISQUES.md`). Aucun code applicatif ne reste à livrer pour AUD-11.
