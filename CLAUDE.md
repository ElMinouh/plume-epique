# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Vue d'ensemble

**Plume** (dépôt `plume-epique`) — application web d'aide à l'écriture (romans) avec un module bolt-on pour la création de **romans graphiques / bandes dessinées** (`db.docType === 'roman_graphique'`). 100% côté client, chiffrement local (AES-GCM), multi-profils, synchronisation multi-appareils optionnelle via Cloudflare Workers/KV. Déployée sur Cloudflare Pages (`plume-epique.pages.dev`).

## Commandes

```bash
npm test          # vitest run — seule commande de dev réelle
npm run test:watch
npx vitest run tests/vitest/sync.test.js   # un seul fichier
npx vitest run -t "nom du test"            # filtre par nom
npm run e2e       # parcours navigateur Playwright + axe-core (tests/e2e), aussi exécuté par la CI
```

Pas de build, pas de bundler, pas de linter, pas de dev server. L'app tourne en fichiers statiques (ouvrir `index.html` ou déployer tel quel). CI (`.github/workflows/test.yml`) lance `npm test` sur chaque push/PR.

## Architecture

App multi-écrans classique en **scope global partagé** — pas de bundler, pas d'import/export (sauf `js/odf-loader.js`, seul fichier ESM). Tous les fichiers `js/*.js` sont chargés en `<script>` classiques dans `index.html`, **dans un ordre précis** dont dépendent les globals :

```
schema.js, images.js, graphicnovel.js, pwa.js, notifications.js, crypto.js,
router.js, profiles.js, library.js, editor.js, tabs.js, panels.js,
findreplace.js, ai.js, snapshots.js, diff.js, stats.js, readability.js,
relations.js, timeline.js, fulltour.js, tts.js, wordcloud.js, pluginSystem.js,
export-format-utils.js, database.js, memory.js
```

**Tout nouveau fichier `js/*.js` doit être ajouté à cette liste dans `index.html` (bon ordre) ET à `CORE_ASSETS` dans `sw.js`**, sinon il ne fonctionnera pas hors-ligne/en prod.

### État global central (js/router.js)

`router.js` (~130 Ko) est le cœur de l'app :
- `let db = DEFAULT_DB(), cur = 0, _cloudToken, _dataKey, _currentDocumentId, _currentProfileId` — état mutable partagé, lu/modifié directement par tous les autres modules (pas de bus d'événements, pas de store).
- `db` = données complètes du manuscrit courant (chapitres, personnages...). `cur` = index du chapitre courant.
- IndexedDB (ouverture/migration `plume_v55` → `plume_epique`), persistance chiffrée (`persistData`/`loadData`), moteur de sync (`syncPush`/`syncPull`, gestion de conflits versionnés), `APP_VERSION`, `initApp()` (bootstrap).

### Modules principaux (js/)

- `profiles.js` — login/création/récupération multi-profils, DEK enveloppée (mot de passe / question secrète / code PDF)
- `library.js` (~124 Ko) — bibliothèque multi-manuscrits par profil (`doclist_<profileId>`), grille/étagère, statut de sync
- `schema.js` porte aussi le **registre des types de document** (`DOC_TYPES`, `docTypeOf()`, `isGraphicDoc()`, v9.85.0) : tout comportement qui dépend du type (enregistrer, annuler, exporter, ouvrir, rechercher) y est déclaré ; ne jamais comparer `docType` à `'roman_graphique'` ailleurs (un test l'interdit). Un nouveau type = une entrée du registre.
- `graphicnovel.js` (~139 Ko, plus gros fichier) — module roman graphique, **explicitement isolé** ("entirely isolated from the rest of the app" dans son en-tête), écran/save path propres (`#graphicnovel-screen`, `saveGraphicNovel`), undo stack propre, mais **réutilise les globals/utilitaires de router.js/library.js** (`db`, `cur`, `persistData`, `docDataKey`, `mutateDocList`, `toast`, `showLibraryScreen`...). **Patron à suivre pour toute nouvelle feature majeure** : isoler écran/état, mais brancher sur les mêmes primitives globales de persistance/crypto/profil.
- `editor.js` — CRUD chapitres, statuts brouillon/relecture/final, focus mode
- `images.js` — assets images du roman graphique (poids, dédup, quota)
- `ai.js` — appels IA (résumé, suite, incohérences...) via le Worker relais ; ne dépend que d'une forme de réponse normalisée `{content:[{type:'text', text}]}` — changer de fournisseur IA se fait uniquement dans `worker/worker.js`
- `crypto.js` — AES-GCM, enveloppes de clés multi-profils ; **chiffrer avec la clé de données = `Crypto.encryptData`** (jamais `Crypto.encrypt` direct : réservé aux enveloppes protégées par mot de passe) ; format texte v2 (`v2:`) lu ET écrit (`Crypto.writeV2 = true` depuis la v9.32.0 ; retour arrière : `false`, voir `docs/EXPLOITATION.md` §11)
- `export-format-utils.js` — export DOCX/JSON chiffré/EPUB/ODT/PDF, backup GitHub Gist
- `odf-loader.js` — seul module ESM, chargement dynamique d'odf-kit (déplacé hors du HTML à cause de la CSP, cf. ci-dessous)

Écrans basculés via classes CSS sur `<body>` (ex: `graphicnovel-mode`), pas de routing URL — `router.js` gère le routage de données, pas d'URL.

### vendor/ (librairies tierces)

Toutes les librairies (DOMPurify, Chart.js, jsPDF, docx, mammoth, odf-kit…) sont **servies localement** depuis `vendor/` (versions exactes, voir `vendor/LISEZMOI.md`) : aucun CDN, CSP `script-src 'self'`. Ajouter/mettre à jour une librairie = fichier dans `vendor/` + `index.html` (**sauf d3, Chart.js, JSZip, jsPDF, html2canvas, mammoth : chargées à la demande, table `VENDOR_LIBS` dans `schema.js` + `await ensureLib('id')` au point d'usage, depuis la v9.76.0**) + `CORE_ASSETS` (`sw.js`) + `package.json` (dependencies) + **`node scripts/vendor-empreintes.cjs --ecrire`** (régénère `vendor/SHA256SUMS`, sinon test et CI échouent) ; un test vérifie la cohérence.

### worker/ (Cloudflare Workers)

Deux workers indépendants. Deux voies de déploiement coexistent :
- **Automatique** : `.github/workflows/deploy-workers.yml` (Wrangler) sur push dans `worker/**`.
- **Direct, avec accord explicite de l'utilisateur à chaque fois** : `wrangler` est installé et authentifié dans cet environnement, ce qui permet de déployer via `npx wrangler deploy -c worker/wrangler-ai.toml` ou `-c worker/wrangler-sync.toml`. Claude doit toujours demander confirmation à l'utilisateur avant chaque déploiement direct — jamais de déploiement sans validation explicite, quelle que soit la session.
  Après un déploiement direct validé, committer quand même les changements de `worker/*.js` dans le repo (référence pour la CI et pour la relecture).

**L'édition manuelle via le dashboard Cloudflare (humain cliquant dans l'interface web) reste dépréciée.**

- `worker.js` + `wrangler-ai.toml` — relais IA. **Utilise actuellement Google Gemini** (`gemini-3.6-flash`, repli `gemini-3.5-flash-lite`, réglés dans `wrangler-ai.toml`), migré de Mistral le 2026-09-11 (rate limits du free tier). Secret `MISTRAL_API_KEY`/clé Gemini uniquement dans le dashboard Cloudflare.
- `sync-worker.js` + `wrangler-sync.toml` — sync multi-appareils. **Stockage Cloudflare D1** (base `plume-sync`, binding `DB`, schéma `worker/sync-schema.sql`) depuis la v9.23.0 ; l'ancien KV (`PLUME_SYNC`) est supprimé (repli retiré en v9.63.3). Écritures versionnées et conditionnelles (409 si base périmée), valeurs découpées en morceaux (limite D1 de 2 Mo), clés autorisées en liste blanche (`profiles`, `doclist_*`, `doc_*`, `libsettings_*`, `aichat_*`, `data_*`, `img_*`), DELETE permis pour `img_*` et, **seulement si l'index du profil porte la pierre tombale**, pour `doc_*`/`aichat_*` (jamais profils/index/réglages), images chiffrées dans un bucket R2 privé via le Worker depuis la v9.78.0 (voir `docs/DECISIONS.md`, section « Images dans R2 »), `__ping__`/`__usage__`, journaux JSON sans contenu. Gated par secret `SYNC_KEY` (le Worker IA, lui, n'a plus que le jeton dérivé `AI_TOKEN` depuis le 12/10/2026).

### PWA (sw.js)

`CACHE = 'plume-epique-vX.Y.Z'` — doit être identique à `APP_VERSION` (router.js) à chaque release. Pas de `skipWaiting()` automatique (bannière de mise à jour via `pwa.js`). Le fetch handler **n'intercepte jamais** les appels API (sync Worker, IA Worker, GitHub, LanguageTool) — un bug passé (v7.22.4) avait servi des données API périmées quand ce filtre manquait.

## Règle d'architecture (v9.89.0, AUD-09-011)

Les fichiers `js/*.js` partagent UNE portée globale : un doublon de fonction passe les tests et le dernier fichier chargé écrase l'autre en silence. Règles : (1) tout nouveau module est un fichier ESM chargé à la demande (comme `js/odf-loader.js`), jamais un script classique de plus ; (2) les helpers communs vivent dans `js/schema.js` (`escapeHtml`, `escapeRegExp`, `formatMo`, `plur`…), jamais recopiés ; (3) aucun fichier JS au-delà de 150 Ko (`graphicnovel.js`, `router.js`, `library.js` sont les plus gros : à découper avant d'ajouter du code) ; (4) la périphérie (voir `docs/PRODUIT.md`) est gelée. Un test (`lot-aud09-7`) vérifie les points 2 et 3.

## Conventions

- Fichiers `js/` : tout minuscule, pas de séparateur (`findreplace.js`) ; `pluginSystem.js` et `export-format-utils.js` sont des exceptions
- Fonctions/variables : camelCase. Convention "privé" par préfixe underscore (`_currentDocumentId`, `_dataKey`) — pas de vraie privacité JS (peu de classes ES)
- Constantes : SCREAMING_SNAKE_CASE (`APP_VERSION`, `IDB_NAME`, `SCHEMA_VERSION`)
- CSS : classes utilitaires `u-*` (`u-d-flex`, `u-gap-8px`) et `gate-*` — **aucun style inline** (imposé par la CSP, voir plus bas)
- **États, impression, contraste (v9.56.0, AUD-04-024/025/027/028)** : tout état vide passe par `emptyState(icône, titre, aide)` (icons.js) ; une pastille d'état se définit par un jeton de rôle (`--success-solid`, `--warn-solid`, `--danger-solid` ; texte : `--*-text`) ET une forme, jamais une teinte hexadécimale (`lot33-etats-impression-reference.test.js` l'interdit hors liste blanche : graphes, surlignage, couvertures) ; bloc `@media print` (texte seul, Lecture = manuscrit entier), `forced-colors` et `prefers-contrast` en fin de `style.css`.
- **Modules et modes immersifs (v9.55.0, AUD-04-011/019/026)** : étagère en `--shelf-bg` / `--shelf-plank` / `--shelf-ink`, Focus et Lecture en `--imm-bg` / `--imm-text` (jamais de couleur figée) ; dans le roman graphique, `--accent2` ne sert qu'à distinguer image / texte (vignettes) et à la bannière d'aperçu — les états actifs utilisent `--accent` et `--accent-text`. `lot32-composition-modules.test.js` le vérifie.
- **Typographie et mouvement (v9.54.0, AUD-04-016/015)** : polices `--font-ui` (Inter) et `--font-read` (Literata, repli Palatino/Georgia) embarquées dans `vendor/fonts/` ; 9 tailles `--fs-2xs…3xl`, poids 400/500/600 uniquement, interlignes `--lh-*` ; courbe `--ease`, animations `fadeIn` / `enter` / `panelIn` ; tout changement de classe de thème passe par `runThemeSwitch()` (notifications.js). `lot31-typographie-mouvement.test.js` interdit toute `font-size`, tout poids et toute interligne hors échelle.
- **Marque et surfaces (v9.53.0, AUD-04-001/018)** : palette par défaut `marine-or` (`ACCENT_PALETTES`, `ad` = fond de bouton en thème sombre, posé dans `--accent-dark`) ; trois niveaux de surface par thème : fond de page `--grad` < cartes et panneaux fixes `--glass` < menus, fenêtres et bulles `--surface-2` ; `lot30-marque-themes.test.js` vérifie les contrastes sur chaque niveau. Logo écran : `icons/plume.svg` ; icônes d'installation : PNG.
- **Icônes (v9.51.0, AUD-04-002)** : plus d'emoji dans l'interface ; sprite `<symbol id="i-nom">` dans `index.html` (généré par `node scripts/build-icons.cjs` depuis `lucide-static`, liste `ICONS` du script), helper `icon('nom')` de `js/icons.js` pour les gabarits JS (jamais dans `DOMPurify.sanitize`, qui retire `<use>`). Ajouter une icône = l'ajouter à `ICONS`, relancer le script, committer. Les emojis restent réservés au contenu choisi par l'auteur.
- **Échelles CSS (v9.50.0, AUD-04-012)** : rayons `--r-1/2/3` + `--radius-pill`, ombres `--elev-1..4`, voile `--scrim`, durées `--t-fast/base/slow` ; couleurs par rôle (`--danger-solid`, `--success-solid`, `--warn-solid`, `--title`, `--accent-text`). Boutons : `.action-btn` = primaire, variantes `btn-secondary` / `btn-ghost` / `btn-danger` / `btn-warn` — jamais de classe `u-bg-*` sur un bouton. Le test `lot28-jetons-boutons.test.js` échoue si une valeur sort de l'échelle ou si une classe `u-*` utilisée n'est pas définie.
- Module roman graphique : préfixe `_gn` pour tout global de module (`_gnActivePage`, `_gnUndoStack`, `_gnDrag`) — à réutiliser pour toute nouvelle feature isolée
- Commentaires abondants en français, documentant le *pourquoi* (historique de bugs, post-mortems) — convention forte à préserver

### CSP — règle stricte

`_headers` impose une CSP stricte : `style-src 'self'` uniquement (pas de `style=""` inline), scripts uniquement en fichiers externes (pas de `<script>` inline, même petit). **Incident réel documenté** (v7.13→v7.16) : un `<script type="module">` inline a été silencieusement bloqué pendant 3 versions avant d'être détecté → déplacé vers `js/odf-loader.js`. Toute nouvelle balise `<script>`/`style=""` dans `index.html` doit être un fichier externe.

## Versioning

La version réelle de l'app vit dans **deux endroits synchronisés**, jamais dans `package.json` (`"version": "1.0.0"` est un artefact du package de tests, non utilisé) :
- `js/router.js` → `const APP_VERSION`
- `sw.js` → `const CACHE = 'plume-epique-vX.Y.Z'`

Les deux doivent être bumpés ensemble à chaque release (contextes différents : page vs Service Worker, pas de variable partageable). Semver : patch = fix isolé, minor = écran/feature validé ou fix critique, major = refonte majeure. Commits en français, style `feat:`/`fix:`/`Lot N vX.Y.Z : ...`, référencent souvent des PR/issues GitHub.

## Notes pour Claude

- **Règle n°1 du projet, sans exception** : avant tout changement de code, présenter
  problème / pourquoi c'est un problème / solution proposée / difficulté, et attendre
  une validation explicite avant de coder.
  **Protocole par lot (impératif, rappelé le 2026-10-03)** — à chaque lot :
  1. AVANT de coder : expliquer les problèmes détectés, pourquoi ce sont des problèmes,
     les solutions proposées et leur degré de difficulté ; attendre la validation (ou le
     refus) de l'utilisateur lot par lot.
  2. APRÈS codage et livraison : donner le **numéro de version attendue** (APP_VERSION +
     CACHE de sw.js, bumpés ensemble) et la **méthode pour vérifier le résultat**
     (tests à lancer, parcours manuel, console/réseau à contrôler).
  3. APRÈS chaque push (demandé le 2026-10-03) : Claude vérifie lui-même le site en ligne
     (navigateur intégré, sans se connecter) : version publiée (APP_VERSION/sw.js/titre),
     versions des libs, erreurs console, réponses des Workers (curl : 401/403 attendus),
     puis donne à l'utilisateur uniquement la liste des tests qui exigent une session
     connectée (saisie, synchro, IA, exports) — Claude ne saisit jamais de mot de passe
     ni ne crée de profil sur le site réel.
  4. APRÈS chaque push (demandé le 2026-10-04) : Claude fait aussi, SYSTÉMATIQUEMENT, un test en
     réel sur une COPIE LOCALE (jamais sur le site réel) : serveur de synchro local (`wrangler dev`
     --local avec D1 jetable dans `.wrangler-test`, clé de test), deux « appareils » = deux ports
     localhost servis par un petit serveur statique qui redirige `SYNC_WORKER_URL` vers le local,
     piloté par le navigateur intégré avec un profil de TEST. Il couvre les parcours du lot
     (création, saisie, synchro, suppression, etc.), puis arrête les processus et signale à
     l'utilisateur ce que ce test ne peut pas couvrir (données et mot de passe réels).
  Lots regroupés de façon cohérente techniquement et économes en tokens (plan issu de
  l'audit AUD-01, fichiers dans `Claude outputs/Audit-01/`).
- **Les conversations se font UNIQUEMENT en français** dans ce projet, quelle que soit la session.
- **Documentation** : `README.md` est tenu à jour à chaque lot (il indique sa version en tête) ; l'ancien README est archivé dans `docs/HISTORIQUE.md` (périmé sur l'IA, le stockage et le roman graphique). Exploitation, décisions d'architecture et bilans d'audit : `docs/EXPLOITATION.md`, `docs/DECISIONS.md`, `docs/BILAN-AUDIT-01.md`, `docs/BILAN-AUDIT-02.md`. Vérifier malgré tout les faits sensibles au temps dans le code (`APP_VERSION`, `git log`).
- **Règle permanente (demandée le 2026-10-05) : tenir le `README.md` à jour à chaque fois que le besoin s'en fait sentir** — nouvelle fonctionnalité, comportement modifié, limite connue ajoutée ou levée, procédure de test ou de déploiement qui change, nombre de tests, numéro de version cité dans le README. À chaque lot, relire la liste « Fonctionnalités », « Fonctionnement en bref » et « Limites connues » ; mettre aussi à jour `docs/DECISIONS.md` si une décision d'architecture change, et le bilan d'audit concerné. Le dire dans le compte rendu de livraison.
- **README court (22/12/2026, AUD-12 DEC-023)** : `README.md` décrit l'état ACTUEL, sans puces datées ; ce qui change d'une version à l'autre s'écrit dans `docs/HISTORIQUE.md`, section « Journal des versions » (en tête).
- **Ordre de chargement des scripts = dépendance critique** : ajouter un fichier `js/*.js` sans respecter l'ordre dans `index.html` (et sans l'ajouter à `CORE_ASSETS` dans `sw.js`) casse l'app silencieusement.
- **Incident de perte de données** (v8.1.0, 2026-07-27) : la sync ne comparait que "hash identique vs différent", jamais "plus récent" → toutes les profils sauf le plus ancien ont disparu sur plusieurs appareils. Corrigé avec des numéros de version + sécurités `mergeProfilesIndex` + test de non-régression `tests/vitest/sync-versioning.test.js`. À lire avant de toucher `syncPush`/`syncPull`/fusion d'index de profils.
- Pas d'outil de lint/format configuré — ne pas inventer de commande lint.
- **Tests (22/12/2026, AUD-12 DEC-012)** : un nouveau test vérifie un **comportement** (on exécute le code et on regarde le résultat). Lire le texte du code source reste réservé aux garde-fous : sécurité (CSP, secrets, empreintes), cohérence (versions, listes de fichiers, documentation), interdits de style. Les anciens tests ne sont pas réécrits ; quand on touche au code qu'ils visent et qu'ils cassent sans défaut réel, on les remplace par un test de comportement. Mesure : `node scripts/mesure-tests-source.cjs`.
- `vitest.config.js` : `fileParallelism: false` — les tests partagent un contexte d'app global (comme l'app réelle avec `db`/`cur`), s'exécutent dans l'ordre, ne pas les paralléliser mentalement.
- Clé de sync locale et sauvegardes du stockage : **hors du dépôt et hors OneDrive**, dans `C:\Secrets\Plume\` (`CLE-DE-SYNCHRONISATION-NE-PAS-PARTAGER.txt`, `backups-kv/`) depuis le 2026-10-11 (AUD-06-012). Ne jamais les remettre dans un dossier synchronisé, ne jamais committer.
- **Audits AUD-02 à AUD-09** : le protocole par lot ci-dessus (points 1 à 4) s'applique à CHAQUE lot de CHAQUE audit, sans exception (rappelé à chaque audit, dernière fois le 2026-10-18). Les rapports sont dans `Claude outputs/Audit-0N/` (`.docx` + `.csv`, hors dépôt) ; les bilans de remédiation dans `docs/BILAN-AUDIT-0N.md`. Lors de chaque push, noter dans le compte rendu la vérification en ligne ET le test réel sur copie locale (ports 18xxx, profil de TEST), avec ce qu'ils ne couvrent pas. Les déploiements directs de Workers restent soumis à accord explicite à chaque fois.
  - AUD-02 fonctionnel (2026-10-05) : 22 constats, 7 lots, bilan `docs/BILAN-AUDIT-02.md`.
  - AUD-03 UX (2026-10-09) : 36 constats, 8 lots A→H, **terminé en v9.48.0**. Autorisation permanente (2026-10-09) : lot validé ET `npm test` vert ⇒ commit et push directs, puis vérification en ligne et test réel.
  - AUD-04 graphique / DA (2026-10-09) : 30 constats, 7 lots, terminé en v9.56.0.
  - AUD-05 accessibilité WCAG 2.2 (2026-10-10) : 18 constats, 7 lots, terminé en v9.63.0.
  - AUD-06 sécurité avancée (2026-10-11) : 23 constats, 7 lots, terminé en v9.69.0. Clé de synchro : rotation refusée par le propriétaire le 2026-10-12, risque accepté (décision en vigueur).
  - AUD-07 performances, scalabilité, résilience (2026-10-12) : 22 constats, 9 lots, terminé en v9.79.0.
  - AUD-08 qualité perçue (2026-10-16) : 24 constats + 1 observation, 5 lots, terminé en v9.84.1 (AUD-08-001 annulé le 2026-10-16).
  - AUD-09 cohérence globale (2026-10-17) : 16 constats réels + 1 observation (1 élevée, 11 moyennes, 4 faibles), note 71/100, niveau 4 Production. **TERMINÉ le 2026-10-18 en v9.89.0 (bilan : `docs/BILAN-AUDIT-09.md` ; AUD-09-013 retiré, erreur de l'audit)**. Tous traités (décision du 2026-10-18), 7 lots : 1 = 006, 007, 016, 017 (documentation, sans code applicatif) ; 2 = 001 (parcours navigateur en CI) ; 3 = 002, 003 (registre `DOC_TYPES`, gardes de raccourcis) ; 4 = 004, 015 (socle commun du roman graphique) ; 5 = 005, 012, 013, 014 (vocabulaire, erreurs, icônes, nom) ; 6 = 008, 009 (« Rester connecté », correcteur) ; 7 = 010, 011 (périphérie, architecture). Produit et risques : `docs/PRODUIT.md`, `docs/RISQUES.md`.
  - AUD-10 pédagogique / sciences cognitives (2026-10-18) : 20 constats (12 moyens, 7 faibles, 1 observation), note 55/100, niveau 3 ; rapport `Claude outputs/Audit-10/`. **Rappel impératif de l'utilisateur (2026-10-18), valable pour CHAQUE lot et CHAQUE push** : (1) AVANT de coder, expliquer les problèmes détectés, pourquoi ce sont des problèmes, les solutions proposées et leur difficulté, et attendre la validation ; (2) APRÈS livraison, donner le numéro de version attendu et la méthode de vérification ; (3) APRÈS chaque push, faire SYSTÉMATIQUEMENT le test réel sur copie locale (en plus de la vérification du site en ligne) et le noter dans le compte rendu avec ce qu'il ne couvre pas. Plan en 7 lots : 1 = 002, 003, 014 (mesures fausses) ; 2 = 004, 005, 015, 017 (statistiques et objectifs) ; 3 = 018, 010, 007 (messages, repères, retours IA) ; 4 = 006 (IA coach ; 019 refusé le 13/11/2026) ; 5 = 008, 009 (relecture annotée, passes ; objectif hebdomadaire de passes refusé) ; 6 = 011, 012 (accueil par missions, niveaux d'usage, projet d'exemple accepté) ; 7 = 013 seul (modèles de plan, repères de tension, fiche de scène ; 001, 016, 020 refusés le 19/11/2026). **TERMINÉ le 19/11/2026 en v9.96.0 : 16 constats traités, 4 refusés (019, 001, 016, 020) ; bilan `docs/BILAN-AUDIT-10.md`, risques refusés dans `docs/RISQUES.md`.**
  - AUD-11 engagement / motivation / gamification / fidélisation (2026-11-19) : 17 constats (7 moyens, 7 faibles, 3 observations), note 65/100, niveau 3 ; rapport `Claude outputs/Audit-11/`. **Décision du 2026-11-19 : tous les constats sont traités**, en 8 lots (voir `projet-audit-11` en mémoire). Le protocole par lot (points 1 à 4 ci-dessus) s'applique à CHAQUE lot et CHAQUE push (rappelé le 2026-11-19) : explication et validation AVANT de coder, version attendue et méthode de vérification APRÈS livraison, test réel sur copie locale APRÈS chaque push, **noté dans le compte rendu de chaque push** avec ce qu'il ne couvre pas. **TERMINÉ le 07/12/2026 en v9.101.0** : lots 3, 6 et 8 annulés par le propriétaire (consignés dans `docs/RISQUES.md`), bilan `docs/BILAN-AUDIT-11.md`.
  - AUD-12 méta-audit stratégique (2026-12-07) : 32 décisions DEC-001 à 032, score 60/100 aux notes d'audit (≈ 74 estimé), verdict « possible sous conditions », aucune P0 ; rapport `Claude outputs/Audit-12/`. Protocole par lot inchangé. Lot DEC-006 (bulle de configuration) livré en **v10.0.0** ; DEC-002 refusé le 07/12/2026 (voir `docs/RISQUES.md`) ; DEC-003 (sauvegarde D1 refaite, actions du propriétaire ouvertes) et DEC-004 (section « Cap » de `docs/PRODUIT.md`, option A) livrés en documentation ; DEC-007 et DEC-017 refusés le 08/12/2026 (voir `docs/RISQUES.md`) ; DEC-001, 008, 009, 010, 011, 014, 016 et 026 refusés le 08/12/2026 ; DEC-018 livré (repli de modèle dans le relais IA, variables `AI_MODEL` / `AI_MODEL_FALLBACK`) ; DEC-025 accepté le 22/12/2026 (option B : plus d'audit interne complet sans déclencheur ; résultats de la relecture par une autre IA attendus) ; DEC-019 livré en v10.3.0 (curseur Tension 24 px, barre d'outils volet ouvert) ; DEC-021 clos le 08/12/2026 (licence « tous droits réservés », `node_modules/` ignoré) ; DEC-005 (découpage des gros fichiers) clos le 08/12/2026 : lots 1 et 2 livrés en v10.1.0 et v10.2.0 (`js/gn-export.js`, exports du roman graphique ; `js/lib-systeme.js`, panneau Système de la bibliothèque, tous deux chargés à la demande) ; DEC-025 : relecture croisée par Gemini faite le 22/12/2026, deux correctifs livrés en v10.4.0 (un manuscrit = un onglet, ordre d'écriture de la migration) ; **AUD-12 CLOS le 22/12/2026 (v10.6.0)** : toutes les décisions ont reçu une réponse (bilan `docs/BILAN-AUDIT-12.md`) ; DEC-027 (passkey) refusé pour le moment mais à reconsidérer (18/01/2027).
