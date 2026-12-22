# Registre des risques acceptés et des actions ouvertes

Créé le 18/10/2026 (audit AUD-09-016). Une ligne par risque : la décision, sa date, pourquoi, et **quand on la réexamine**.
Les dates de réexamen sont proposées (trois mois) et valent tant que le propriétaire ne les change pas. Cadre : `docs/PRODUIT.md`.

## Risques acceptés

| Risque | Décision | Date | Justification | Réexamen |
|---|---|---|---|---|
| Question secrète conservée : réponse devinable, enveloppe attaquable hors ligne (AUD-06-003) | Accepté, coût de dérivation relevé | 12/10/2026 | Commodité de récupération pour un usage familial (`DECISIONS` n°3) | 18/01/2027 |
| Session « Rester connecté » : clé de données et clé de synchro en clair dans `localStorage` (AUD-06-005) | Accepté ; depuis la v9.88.0 le risque est dit à l'écran (avertissement + confirmation à partir de 7 jours) | 12/10/2026 | Commodité ; appareil personnel supposé (`DECISIONS` n°37) | 18/01/2027 |
| Pas de rotation de la clé de données (AUD-06-006) | Annulé | 12/10/2026 | Un défaut de rechiffrement peut faire perdre des manuscrits ; risque jugé pire que le gain | 18/01/2027 |
| Données liées aux enveloppes sans données associées (AUD-06-007) | Annulé | 12/10/2026 | Gain faible, risque de migration | 18/01/2027 |
| Métadonnées en clair côté serveur : noms de profils, titres, statistiques (AUD-06-008) | Annulé | 12/10/2026 | Nécessaire au fonctionnement actuel de la bibliothèque | 18/01/2027 |
| **Clé de synchronisation exposée** : elle a séjourné dans un dossier synchronisé par OneDrive (versions antérieures non purgées) et **n'est pas changée** (AUD-06-012) | **Rotation refusée par le propriétaire, risque accepté ; décision en vigueur (confirmée le 18/10/2026)** | 12/10/2026 | Les données des profils sont protégées par une serrure par profil (jeton dérivé de la clé de données, v9.65.0) ; la clé seule permet surtout de lire l'annuaire des profils et de consommer les quotas | 18/01/2027 |
| Plafond CPU du plan gratuit non éprouvé en production pour les très gros contenus (AUD-07-018) | Partiellement traité (essai local 19,5 Mio OK, 21 Mio refusé) | 12/10/2026 | Un manuscrit réaliste est très en dessous | À la première erreur de synchro d'un gros manuscrit |
| Trois fichiers JS dépassent 120 Ko : `graphicnovel.js` (139 Ko), `router.js` (132 Ko), `library.js` (124 Ko). Plafond de 150 Ko vérifié par test ; découpage non fait (AUD-09-011) | Reporté | 18/10/2026 | Casse de nombreux tests qui lisent leur code source ; gain non visible tant qu'une seule personne maintient | 18/01/2027 |
| Trusted Types non activé : environ 160 `innerHTML` restent dans `js/` (AUD-06-022) | Reporté | 18/10/2026 | La CSP stricte (aucun script ni style en ligne) et DOMPurify couvrent l'essentiel ; l'activation exige d'assainir ces 160 sites | 18/01/2027 |
| Résumé de chapitre produit par l'IA, sans rappel préalable par l'auteur (AUD-10-019) | Refusé | 13/11/2026 | Le résumé IA reste un gain de temps facultatif | 18/02/2027 |
| Aucun objectif d'accompagnement de l'auteur écrit dans `docs/PRODUIT.md` (AUD-10-001) | Refusé | 19/11/2026 | Les critères actuels (données, sécurité, performances, accessibilité, évolution) suffisent pour un usage familial | 18/02/2027 |
| Pas de note « prochaine étape » pour reprendre après une interruption (AUD-10-016) | Refusé | 19/11/2026 | La reprise au curseur existe ; effet d'une note non étayé pour l'écriture longue (confiance faible de l'audit) | 18/02/2027 |
| Efficacité pédagogique non mesurée : pas de protocole de tests utilisateurs écrit (AUD-10-020) | Refusé | 19/11/2026 | Les tests avec 3 à 5 personnes restent une action ouverte du propriétaire (voir ci-dessous) | 18/02/2027 |
| Aucun jalon reconnu hors objectif du jour ni bilan de fin de séance (AUD-11-003, AUD-11-009) | Refusé (lot 3 annulé) | 19/11/2026 | Le propriétaire n'en veut pas ; l'objectif du jour, la série et le sprint suffisent | 18/02/2027 |
| Pas de carte « Reprendre » à l'accueil de la bibliothèque ni de pistes contextuelles pour découvrir les fonctions après l'accueil (AUD-11-006, AUD-11-010) | Refusé (lot 6 annulé) | 07/12/2026 | Le propriétaire n'en veut pas ; la reprise au curseur et les missions d'accueil suffisent | 07/03/2027 |
| Aucune contrainte d'écriture facultative contre la page blanche, aucun rappel `.ics` de reprise, aucune aide « envoyer à un lecteur » (AUD-11-012, 013, 014) | Refusé (lot 8 annulé) | 07/12/2026 | Le propriétaire n'en veut pas ; le choix sans notification reste cohérent avec la ligne du produit | 07/03/2027 |
| Stockage persistant du navigateur non demandé (`navigator.storage.persist()`), pas de mise en garde pour les profils sans synchronisation (AUD-12 / DEC-002) | Refusé | 07/12/2026 | Le propriétaire n'en veut pas ; la synchronisation, la sauvegarde GitHub et les exports restent les filets | 07/03/2027 |
| Pas de revue trimestrielle unique (risques, restauration, dépendances, quotas) ni de calendrier commun (AUD-12 DEC-007) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas ; les échéances existantes restent séparées (réexamens des risques, exercice de restauration trimestriel, tâche hebdomadaire de sauvegarde) | 08/03/2027 |
| Pas de kit de continuité pour les proches si le propriétaire est indisponible (AUD-12 DEC-017) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas ; les exports ouverts (DOCX, EPUB, JSON) restent le seul filet | 08/03/2027 |
| Pas de validation par de vraies personnes sur appareils réels, dont un lecteur d'écran (AUD-12 DEC-001) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de réexamen daté des risques de sécurité cumulés (18/01/2027) (AUD-12 DEC-008) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de spécification unique des indicateurs d'écriture (AUD-12 DEC-009) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de budget de taille du manuscrit pour les nouveaux champs d'écriture (AUD-12 DEC-010) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Parcours navigateur limités à Chromium (pas de WebKit, Firefox, ni format téléphone élargi) (AUD-12 DEC-011) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de mesure d'usage locale ni de décision sur la périphérie (AUD-12 DEC-014) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de mesure de performances ni de mémoire sur téléphone d'entrée de gamme (AUD-12 DEC-016) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Pas de relecture humaine de la cryptographie ni du Worker de synchronisation (AUD-12 DEC-026) | Refusé | 08/12/2026 | Le propriétaire n'en veut pas | 08/03/2027 |
| Un seul fournisseur d'IA (Google) : sa panne ou un blocage du compte coupe l'IA (AUD-12 DEC-018) | Accepté | 22/12/2026 | Repli de modèle en place ; un second fournisseur doublerait les destinataires des textes. Écriture, synchro et exports ne dépendent pas de l'IA | 22/03/2027 |
| `innerHTML` non inventoriés et pas de Trusted Types : un oubli d'échappement permettrait d'injecter du HTML, par exemple par un texte importé (AUD-12 DEC-015) | Refusé | 22/12/2026 | La CSP bloque les scripts insérés ; reste le faux formulaire ou le lien trompeur. Coût élevé pour un usage familial. À reprendre si le produit s'ouvre à d'autres foyers | 22/03/2027 |
| Pas de déverrouillage par clé d'accès (passkey) : pas de second facteur, la question secrète reste la porte la plus faible (AUD-12 DEC-027) | Refusé pour le moment, **à reconsidérer** | 22/12/2026 | Coût élevé (5 à 8 jours et essais sur plusieurs appareils) ; prise en charge variable selon les navigateurs, à vérifier avant tout projet | 18/01/2027, avec la question secrète |
| Une seule personne maintient le produit | Assumé | 18/10/2026 | Projet personnel | Sans objet ; limiter la surface fonctionnelle (AUD-09-010) |

Effet cumulé à garder en tête : la clé de synchro est exposée, la clé de données peut rester en clair en session, la question
secrète est faible. Pour qu'un tiers lise des écrits, il faut cumuler l'accès au serveur ET à l'enveloppe d'un profil (ou à
l'appareil). Ce n'est pas nul, mais c'est cohérent avec un usage familial (`docs/PRODUIT.md`).

## Actions ouvertes (à la charge du propriétaire ou à vérifier)

État vérifié le 18/10/2026 quand c'est possible depuis le poste ; « non vérifiable » sinon.

| Action | Origine | État |
|---|---|---|
| Jeton Cloudflare de la CI avec droit de lire D1 | AUD-07 lot 1 | **Fait** : le workflow « Surveillance du quota D1 » réussit (exécution du 17/10/2026) |
| Moniteur de disponibilité externe (UptimeRobot) sur `/health`, mot-clé `"ok":true`, 5 min | AUD-07-016 | `/health` répond `{"ok":true}` (07/12/2026) ; moniteur externe UptimeRobot : **créé le 07/12/2026** par l'assistant dans le compte du propriétaire (type mot-clé, `"ok":true` absent = incident, 5 min, alerte courriel ; un moniteur HTTP simple issu de l'inscription existe aussi) ; **« Up » confirmé le 07/12/2026** par capture d'écran du propriétaire |
| Copier `C:\Secrets\Plume\PASSPHRASE-SAUVEGARDE.txt` dans un gestionnaire de mots de passe ; lancer `node scripts/sauvegarder-d1.cjs` chaque semaine | AUD-07-017, AUD-12 DEC-003 | **Écart constaté le 07/12/2026** : la dernière sauvegarde datait du 16/10/2026 (objectif de reprise de 7 jours dépassé). Sauvegarde refaite le 07/12/2026 (`plume-sync-2026-12-07.sql.enc`). Régularité : **tâche planifiée Windows « Plume - sauvegarde hebdomadaire D1 »** créée le 07/12/2026 (lundi 10 h, rattrapage si le poste était éteint, journal `C:\Secrets\Plumeackups-d1\journal-sauvegarde.txt`, essai réussi, première exécution prévue le 14/12/2026) ; elle ne s'exécute que si le poste est allumé et la session ouverte : la revue trimestrielle (DEC-007) la contrôlera. Copie de la phrase secrète dans le gestionnaire de mots de passe (NordPass) : **Fait et vérifié le 07/12/2026** : la première saisie à la main était fausse (31 caractères au lieu de 43), remplacée par un collage ; comparaison avec le fichier sans afficher la phrase : identiques |
| Purger les anciennes versions OneDrive du fichier de clé | AUD-06-012 | Non fait, lié à la décision ci-dessus (rotation refusée) |
| Tests avec 3 à 5 vraies personnes, appareils réels, lecteurs d'écran | AUD-03-035, AUD-05, AUD-08-025 | Non fait (hors code) |
| Trusted Types (rapport) : repoussé « une fois les `innerHTML` assainis » | AUD-06-022 | **Refusé** le 22/12/2026 (AUD-12 DEC-015, voir « Risques acceptés ») |
| Roman graphique sur tablette : le placement libre des blocs est réservé aux écrans de plus de 900 px (AUD-09-015) ; l'aide du livre illustré l'annonce. À tester sur tablette réelle avant de coder un glisser tactile | AUD-09-015, AUD-08-025 | Non fait (hors code) |

## Comment tenir ce registre

À chaque décision « accepté / annulé / refusé » d'un audit : ajouter une ligne ici (risque, décision, date, justification,
réexamen). À chaque réexamen : confirmer ou rouvrir. Les bilans `docs/BILAN-AUDIT-0N.md` gardent le détail ; ce fichier est
la vue d'ensemble.
