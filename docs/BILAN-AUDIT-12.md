# Bilan de l'audit AUD-12 (méta-audit stratégique)

Audit du 07/12/2026 sur la v9.104.0 : 32 décisions (DEC-001 à DEC-032), score 60/100 aux notes d'audit, environ 74 estimé, verdict « mise en production possible sous conditions », aucune décision P0. Rapport : `Claude outputs/Audit-12/` (hors dépôt). Le rapport de l'audit 2 manquait : ses conclusions propres sont « non vérifiables ».

| Décision | Contenu | Version | État |
|---|---|---|---|
| DEC-002 | Stockage persistant et mise en garde sans synchronisation | — | **refusé par le propriétaire le 07/12/2026** (voir `docs/RISQUES.md`) |
| DEC-006 | Bulle « Configuration initiale » : défaut reproduit (ordinateur : bulle par-dessus les menus Compte et Aide déroulés ; téléphone : bulle flottante sur l'en-tête, visant un bouton caché). Menu ouvert = bulle retirée ; repli sur le bouton ⋯, bulle en bas ; 2 parcours navigateur | 10.0.0 | livré |
| DEC-003 | Écart constaté : dernière sauvegarde de la base le 16/10/2026 (objectif de 7 jours dépassé) ; sauvegarde chiffrée refaite le 07/12/2026 ; sauvegarde hebdomadaire automatisée par une tâche planifiée Windows (essai réussi) ; moniteur UptimeRobot créé et « Up » le 07/12/2026, et phrase secrète dans NordPass, vérifiée identique au fichier (la première saisie à la main était fausse) | doc | livré, actions faites |
| DEC-004 | Section « Cap » dans `docs/PRODUIT.md` : option A (outil familial durable, déclencheurs de réouverture) | doc | livré |
| DEC-007, DEC-017 | Revue trimestrielle unique ; kit de continuité | — | **refusés par le propriétaire le 08/12/2026** (voir `docs/RISQUES.md`) |
| Autres (DEC-001, 005 à 006, 008 à 016, 018 à 032) | Présentées dans le rapport | — | pas encore validées par le propriétaire |

Note de version : 10.0.0 est un choix du propriétaire (07/12/2026) ; aucune rupture de format de données.
