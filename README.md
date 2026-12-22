# Plume

Application web d'aide à l'écriture de romans, avec un module de **romans graphiques / livres illustrés**.
100 % côté client, **chiffrement local** (AES-GCM), multi-profils, synchronisation multi-appareils optionnelle
(Cloudflare Workers + D1), PWA installable. Déployée sur Cloudflare Pages : <https://plume-epique.pages.dev>.

> Version courante : voir `APP_VERSION` dans `js/router.js` (et `CACHE` dans `sw.js`, toujours identiques). Ce README
> décrit la **v10.6.0**. Ce qui a changé, version par version : [`docs/HISTORIQUE.md`](docs/HISTORIQUE.md).

## Documentation

| Document | Contenu |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | Architecture, conventions, règles de travail (lots, versions, tests locaux, mise à jour du README) |
| [`docs/PRODUIT.md`](docs/PRODUIT.md) | Public visé, échelle maximale, non-objectifs et cap (outil familial durable, déclencheurs de réouverture) : le cadre des audits et des décisions (AUD-09-007) |
| [`docs/GLOSSAIRE.md`](docs/GLOSSAIRE.md) | Les mots de l'interface (projet / manuscrit…), la voix et les règles d'écriture des messages (AUD-09-005) |
| [`docs/RISQUES.md`](docs/RISQUES.md) | Registre des risques acceptés (décision, date, réexamen) et des actions ouvertes (AUD-09-016) |
| [`docs/EXPLOITATION.md`](docs/EXPLOITATION.md) | Déployer, revenir en arrière, restaurer, changer la clé de synchro, quotas, journaux |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Choix d'architecture importants et leurs raisons |
| `docs/BILAN-AUDIT-01.md` à `docs/BILAN-AUDIT-12.md` | Bilan de chaque audit : constats, versions de correction, décisions |
| [`vendor/LISEZMOI.md`](vendor/LISEZMOI.md) | Librairies tierces servies localement et comment les mettre à jour |
| [`docs/HISTORIQUE.md`](docs/HISTORIQUE.md) | Journal des versions, et ancien README (historique et incidents jusqu'en juillet 2026) |

## Fonctionnalités

- **Écriture** : chapitres (statuts, étiquettes, notes de recherche, objectif de mots, fiches), éditeur riche (gras, italique,
  souligné, titres, surlignage), **mode Focus** (enregistré en continu), lecture linéaire, annuler/rétablir par chapitre,
  reprise à la dernière position.
- **Structure** : glisser-déposer, **scinder un chapitre** au curseur, **fusionner** avec le suivant, duplication, corbeille
  de chapitres (30 jours, position d'origine conservée).
- **Recherche** : recherche globale ; **rechercher/remplacer** avec casse, mot entier et mode « tout le manuscrit »
  (décompte, confirmation, copie de sauvegarde de chaque chapitre modifié).
- **Historique** : versions espacées sur un mois (copie en quittant un chapitre modifié, à la fermeture, avant une
  restauration, un remplacement global, une scission ou une fusion), comparaison et restauration.
- **Univers** : personnages, lieux, quêtes/intrigues (suppression avec nettoyage des liens), graphe de relations,
  **chronologie** modifiable, réordonnable et triable selon les chapitres.
- **Suivi** : objectifs journalier / hebdomadaire / mensuel, série de jours, sprint, estimation de date de fin. Comptage de
  mots à la manière de Word (« cœur », « l'homme » = 1 mot) ; le « jour » suit l'heure **locale**.
- **IA** (Gemini) : résumé du chapitre **lu en entier**, continuation, incohérences (chapitre, ou **tout le roman en deux
  temps** avec estimation, confirmation, annulation et plafond de 40 appels), noms, synonymes, chat. L'écran indique toujours
  la portion de texte réellement lue.
- **Import / export** : DOCX, PDF (Times, numéros de page), EPUB, ODT avec la **mise en forme** conservée ; fichier nommé
  d'après le manuscrit ; import DOCX/ODT **découpé en chapitres** d'après les titres ; sauvegarde JSON de toute la
  bibliothèque (réimport sans doublons) ; sauvegarde GitHub Gist chiffrée.
- **Bibliothèque** : manuscrits multiples, **corbeille de manuscrits de 30 jours** (restauration sur tous les appareils),
  profils multiples (suppression de profil propagée à tous les appareils).
- **Bibliothèque et exports** : « Exporter ce chapitre / le manuscrit » (menu Outils, **Ctrl+E**) ou ⋮ d'une carte ; panneau
  **Système** (Fichiers · Sauvegarde GitHub · Synchronisation).
- **Relecture** : en mode Lecture, « Noter la sélection » range une remarque dans le chapitre (jamais exportée) ; quatre passes
  par chapitre (structure, continuité, style, langue), datées.
- **Analyse** : analyse d'incohérences en liste (« Aller au chapitre », « Ignorer ») ; lisibilité (formule française de Kandel &
  Moles), répétitions ; modèle de plan facultatif sur la courbe de tension ; fiche de scène facultative ; chaque graphique a un
  équivalent texte.
- **Statistiques** : série avec un jour de répit et meilleure série, vue « Sur la durée » (12 semaines, 12 mois), sprint de 5, 15,
  25 ou 45 minutes ; objectif quotidien en mots, en minutes ou aucun ; compteurs masquables.
- **IA au choix** : « Produire » ou « Coach » (l'IA signale des points et pose une question, sans réécrire).
- **Premiers pas** : « clé de la famille » ou « cet appareil seulement » ; 3 missions validées par l'action ; projet d'exemple ;
  trois niveaux d'usage (Débuter, Écrire, Tout voir) qui masquent sans rien supprimer ; sauvegarde GitHub facultative.
- **Confort et apparence** (réglages propres à l'appareil) : thème, palette, police (dont Atkinson Hyperlegible), taille de
  l'interface, largeur, interligne, espacement, correcteur du navigateur (activé par défaut) ; « Langue du passage… ».
- **Accessibilité** : utilisation au clavier, champs nommés, fenêtres avec focus rendu, contrastes vérifiés par des tests,
  contraste forcé et animations réduites pris en charge ; impression du texte seul.
- **Roman graphique** : pages libres (images + texte), gabarits, cadrage, calques, corbeille de pages, historique de page,
  **mode Lecture** (feuilleter sans les outils), **rechercher et remplacer** sur toutes les pages (annulable en une fois),
  reformulation d'un bloc par l'IA, objectif en pages, exports PDF, ZIP, DOCX, EPUB, ODT. Parité avec le roman texte :
  `docs/PRODUIT.md`.

## Fonctionnement en bref

- **Pas de bundler** : tous les `js/*.js` sont des scripts classiques chargés dans un ordre précis par `index.html`
  (liste dans `CLAUDE.md`). Toute nouvelle librairie va dans `vendor/` (aucun CDN : `script-src 'self'`).
- **Données** : manuscrits chiffrés dans IndexedDB (une clé de données par profil, enveloppée par mot de passe,
  réponse secrète et code de récupération). Images du roman graphique : base séparée, **chiffrées** elles aussi.
- **Enregistrement** : local immédiat (0,6 s après la frappe, y compris en mode Focus) ; envoi en ligne **après une pause**
  (1 min) ou au plus tard 5 min en écriture continue, et immédiatement à la fermeture, au changement d'onglet ou de manuscrit.
- **Synchronisation** : Worker `plume-epique-sync` (`worker/sync-worker.js`), stockage **Cloudflare D1**
  (`plume-sync`), numéros de version par clé (refus 409 si la base est périmée), suppressions propagées par pierres
  tombales (manuscrits `deleted`, profils `deletedProfiles`), images synchronisées une fois chacune (clés `img_*`,
  fichiers chiffrés dans un bucket R2 privé : 5 Go au total, 2 Go par profil). Voir `docs/DECISIONS.md`.
- **IA** : Worker `plume-epique-ai` (`worker/worker.js`) relayant vers **Google Gemini** ; clé de synchronisation
  obligatoire, 30 000 caractères par demande au plus (l'application découpe les textes plus longs). Le texte envoyé
  transite en clair chez Google le temps du traitement (notice affichée).
- **Suppression d'un manuscrit** : « Mettre à la corbeille » (champ `trashedAt` dans l'index de bibliothèque, contenu
  conservé sur l'appareil et sur le serveur) ; au bout de 30 jours, ou via « Définitif » (retape du titre), suppression
  définitive par pierre tombale. Le serveur n'efface un manuscrit (et son historique de chat IA) que si l'index de
  bibliothèque le marque supprimé.
- **Sauvegardes** : exports DOCX/EPUB/ODT/PDF/JSON, sauvegarde GitHub Gist chiffrée (par paquets), sauvegarde de
  7 jours de la base D1 (Time Travel), corbeilles (chapitres et pages 30 jours, manuscrits 30 jours), historique espacé sur
  un mois.
- **Schéma** : la version de schéma des manuscrits est 17 ; des champs facultatifs ajoutés après (`wordCountRebased`,
  `trashedAt`…) sont ignorés sans danger par une version plus ancienne.

## Développement

```bash
npm install
npm test            # Vitest : ~1370 tests (client, Workers sur une vraie base SQLite, intégration à deux appareils)
npm run e2e         # parcours dans un vrai Chromium (ouverture d'un manuscrit, fenêtres, téléphone 375 px, roman graphique, axe-core) ; première fois : npx playwright install chromium
```

Pas de build, pas de linter. Les tests partagent un contexte applicatif global : `fileParallelism: false`.
La suite principale (`tests/vitest/suite.js`) charge `schema.js` avant tout : le comptage de mots, la date locale et les
pierres tombales y vivent pour être testés tels quels (aucune copie dans le harnais).

### Tester en réel sur une copie locale (jamais sur le site de production)

Deux « appareils » = deux ports `localhost` (stockages séparés) reliés à un Worker de synchro local avec une base D1
jetable et une clé de **test**. Utiliser des ports jamais servis auparavant (le stockage d'un port déjà utilisé conserve
d'anciens profils de test).

```bash
# 1. base D1 locale jetable (une seule fois)
npx wrangler d1 execute plume-sync -c worker/wrangler-sync.toml --local --persist-to .wrangler-test --file worker/sync-schema.sql
# 2. Worker de synchro local (clé de test)
npx wrangler dev -c worker/wrangler-sync.toml --local --persist-to .wrangler-test --port 8787 --var SYNC_KEY:test-key-local-12345 --var "CORS_EXTRA:http://localhost:*"
# 3. deux appareils (dans deux autres terminaux)
node scripts/dev-server.cjs 8084
node scripts/dev-server.cjs 8085
```

Le serveur de test applique la **vraie politique de sécurité** (`_headers`) : toute violation de la CSP apparaît en
console. Saisir la clé `test-key-local-12345` à l'écran de configuration, créer un profil de test. Après le test, arrêter
aussi les processus `workerd` laissés par `wrangler dev`.

## Déploiement

- **Site** : push sur `main` → Cloudflare Pages (publication automatique, ~1 min ; un navigateur déjà ouvert peut afficher
  l'ancienne version jusqu'à la bannière de mise à jour ou un second rechargement).
- **Workers** : push touchant `worker/**` → GitHub Actions : tests, contrôle à blanc, déploiement
  (`.github/workflows/deploy-workers.yml`). Procédures détaillées, retour arrière et incidents : `docs/EXPLOITATION.md`.
- **Version** : à chaque release, `APP_VERSION` (`js/router.js`) et `CACHE` (`sw.js`) sont bumpés ensemble.
- **Tous les appareils doivent être mis à jour** après une version qui ajoute un champ de synchronisation (v9.39.0 :
  corbeille de manuscrits, suppression de profil) : une version plus ancienne ignore ces champs.

## Sécurité (résumé)

CSP stricte (`_headers`) : scripts et styles **uniquement** du site, aucun CDN, aucun style ni script en ligne ;
tout HTML inséré est assaini (DOMPurify) ou échappé (`escapeHtml`). Worker de synchro : clé de synchronisation
(comparaison à temps constant, freinage des essais), liste blanche de clés, tailles bornées, CORS limité à l'application (v9.64.0), version minimale du client (426), journaux sans contenu. Serrure par profil (v9.65.0) : chaque profil a un jeton dérivé de sa clé de données, la clé de synchro seule n'ouvre plus les données d'un profil verrouillé ; quotas par profil ; liste des profils protégée (v9.65.1 : rôle administrateur fixé côté serveur) ; mots de passe triviaux refusés et coût de dérivation versionné (v9.66.0, format p2 écrit après activation en deux temps). Worker IA : jeton DÉRIVÉ de la clé de synchro (le relais ne détient plus la clé), erreurs génériques. Le site ne publie plus `docs/`, `worker/`, `tests/`, `CLAUDE.md`… (404).
Limites connues et choix assumés (question secrète conservée, clé de synchronisation commune à tous les profils d'un
foyer, etc.) : `docs/DECISIONS.md`.

## Licence

Tous droits réservés (décision du 08/12/2026, AUD-12 DEC-021) : le code est consultable mais n'est pas placé sous licence libre ; toute réutilisation exige l'accord du propriétaire. Les bibliothèques tierces de `vendor/` restent sous leurs propres licences (voir `vendor/LISEZMOI.md`). `package.json` porte `"license": "UNLICENSED"`.

## Limites connues

**Synchronisation et stockage**

- Un manuscrit, historique compris, est refusé à l'envoi au-delà de 20 Mio (le client s'arrête à 19 Mio et l'affiche) ; il
  reste enregistré sur l'appareil. Les copies automatiques sont plafonnées (2 Mo par chapitre, 8 Mo par manuscrit).
- Pas d'envoi reprenable : un envoi interrompu repart de zéro.
- Deux onglets : un manuscrit ne s'ouvre qu'une fois, mais un second onglet peut encore le renommer ou le supprimer depuis
  sa bibliothèque.
- Un appareil dont la session est restaurée sans mot de passe traite toute divergence avec prudence (conflit signalé).
- Quotas gratuits : 100 000 lignes écrites par jour dans D1, **partagées par tout le compte Cloudflare** ; base limitée à
  500 Mo. Un manuscrit à la corbeille garde sa place 30 jours. Voir `docs/EXPLOITATION.md`.
- Une suppression **définitive** efface le contenu du serveur sur tous les appareils ; seule la sauvegarde de 7 jours de la
  base (Time Travel) ou une sauvegarde manuelle permet de le retrouver. Un profil supprimé suit la même règle.
- La sauvegarde chiffrée de la base se lance hors de l'application (`scripts/sauvegarder-d1.cjs`, `docs/EXPLOITATION.md` §13).

**Sécurité et vie privée**

- « Rester connecté » garde la clé des données dans le navigateur de l'appareil (risque assumé).
- La question secrète de récupération est une porte plus faible que le mot de passe (décision documentée).
- L'IA (Google Gemini), le correcteur grammatical (LanguageTool) et la dictée envoient le texte à un tiers, avec l'accord du
  profil. L'IA : 200 appels par jour et par profil, 600 au total ; un seul fournisseur.
- Ne sont **pas chiffrés** sur le serveur : titres des manuscrits, nombres de mots et dates, prénoms des profils, question de
  sécurité.
- Aucune alerte de sécurité automatique : le registre se consulte avec `node scripts/evenements-securite.cjs`.

**Fonctions**

- Incohérences « tout le roman » : sur un roman très long, une contradiction entre deux groupes de chapitres peut échapper
  (signalé à l'écran).
- La date d'une chronologie est un texte libre : le tri suit l'ordre des chapitres.
- « Langue du passage » : gardée dans le manuscrit, la Lecture et l'EPUB, pas dans les exports DOCX, ODT et PDF ; un seul
  paragraphe à la fois.
- Roman graphique : le placement libre des blocs demande un écran de plus de 900 px ; les exports EPUB et DOCX ne sont pas
  découpés (mémoire proportionnelle au nombre de pages) ; les gros exports PDF et ZIP sortent en plusieurs fichiers.
- Imports refusés au-delà de 300 Mo (.docx, .odt) ou 900 Mo (bibliothèque JSON).

**Vérification**

- Aucun test avec un lecteur d'écran réel, ni sur iOS ou Android réels ; les parcours automatisés tournent sous Chromium et
  n'exercent pas la synchronisation (vérifiée à part, sur copie locale).
- Bibliothèques de `vendor/` : mises à jour à la main (méthode dans `vendor/LISEZMOI.md`), protégées par des empreintes.
