# Bilan de l'audit AUD-12 (méta-audit stratégique)

Audit du 07/12/2026 sur la v9.104.0 : 32 décisions (DEC-001 à DEC-032), score 60/100 aux notes d'audit, environ 74 estimé, verdict « mise en production possible sous conditions », aucune décision P0. Rapport : `Claude outputs/Audit-12/` (hors dépôt). Le rapport de l'audit 2 manquait : ses conclusions propres sont « non vérifiables ».

| Décision | Contenu | Version | État |
|---|---|---|---|
| DEC-002 | Stockage persistant et mise en garde sans synchronisation | — | **refusé par le propriétaire le 07/12/2026** (voir `docs/RISQUES.md`) |
| DEC-006 | Bulle « Configuration initiale » : défaut reproduit (ordinateur : bulle par-dessus les menus Compte et Aide déroulés ; téléphone : bulle flottante sur l'en-tête, visant un bouton caché). Menu ouvert = bulle retirée ; repli sur le bouton ⋯, bulle en bas ; 2 parcours navigateur | 10.0.0 | livré |
| DEC-003 | Écart constaté : dernière sauvegarde de la base le 16/10/2026 (objectif de 7 jours dépassé) ; sauvegarde chiffrée refaite le 07/12/2026 ; sauvegarde hebdomadaire automatisée par une tâche planifiée Windows (essai réussi) ; moniteur UptimeRobot créé et « Up » le 07/12/2026, et phrase secrète dans NordPass, vérifiée identique au fichier (la première saisie à la main était fausse) | doc | livré, actions faites |
| DEC-004 | Section « Cap » dans `docs/PRODUIT.md` : option A (outil familial durable, déclencheurs de réouverture) | doc | livré |
| DEC-018 | Repli du fournisseur d'IA et du modèle | v10.3.0 (relais seul) | **livré** : repli de modèle `gemini-3.6-flash` vers `gemini-3.5-flash-lite` (404, 429/503), modèles en variables. Second fournisseur non retenu : risque accepté (`docs/RISQUES.md`). **Repli éprouvé en production le 22/12/2026** : faux nom de modèle principal posé le temps d'un appel réel (journal `ai_repli` 404 puis réponse 200 par le modèle de repli), puis configuration d'origine redéployée |
| DEC-025 | Arrêter la boucle d'audits internes, évaluation croisée | — | **refusé par le propriétaire le 22/12/2026** (voir `docs/RISQUES.md`) |
| DEC-019 | Cibles tactiles et barre d'outils étroite | v10.3.0 | **livré** : curseur Tension 16 → 24 px ; volet ouvert à 900 px la barre passe de 4 à 2 rangées (icônes seules, colonnes resserrées de 769 à 1100 px). Reste : 3 rangées entre 769 et 799 px, plage sans appareil courant (tablette portrait = 768 px, mise en page téléphone) |
| DEC-021 | Hygiène du dépôt | v10.2.0 (sans changement de version) | **clos le 08/12/2026** : `node_modules/` ignoré ; licence « tous droits réservés » (`UNLICENSED`, section Licence du README) |
| DEC-007, DEC-017 | Revue trimestrielle unique ; kit de continuité | — | **refusés par le propriétaire le 08/12/2026** (voir `docs/RISQUES.md`) |
| DEC-001, 008, 009, 010, 011, 014, 016, 026 | Validation humaine, réexamen sécurité, indicateurs, budget manuscrit, e2e multi-navigateurs, mesure d'usage, mobile bas de gamme, relecture crypto | — | **refusés par le propriétaire le 08/12/2026** (voir `docs/RISQUES.md`) |
| DEC-005 | Découper les trois gros fichiers | v10.1.0 et v10.2.0 (lots 1 et 2) | **clos le 08/12/2026** (voir `docs/DECISIONS.md`) : exports du roman graphique dans `js/gn-export.js` (`graphicnovel.js` 141 → 115 Ko) ; panneau Système et interface des conflits dans `js/lib-systeme.js` (`library.js` 124 → 111 Ko). La grille et l'étagère de `library.js` ne sont pas extraites : elles servent dès l'ouverture de la bibliothèque. `router.js` (131 Ko, dont le moteur de synchronisation) n'est volontairement pas touché ; la cible « moins de 100 Ko » est remplacée par un seuil de découpage à 140 Ko |
| Autres (DEC-012, 013, 015, 018 à 025, 027 à 032) | Présentées dans le rapport | — | pas encore validées par le propriétaire |

Note de version : 10.0.0 est un choix du propriétaire (07/12/2026) ; aucune rupture de format de données.
