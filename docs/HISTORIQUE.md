# Historique du projet (ancien README)

> Ce fichier conserve **tel quel** l'ancien README (jusqu'à la v9.1.1, 28/07/2026) : historique des versions, incidents
> et décisions d'époque. Certains passages sont **périmés** (fournisseur IA, stockage de synchronisation, état du module
> roman graphique) : l'état actuel est décrit dans le [README](../README.md), `docs/EXPLOITATION.md` et `docs/DECISIONS.md`.

---

# Plume — v9.1.1

Outil d'aide et de suivi d'écriture (roman). Application 100% cliente (aucun serveur
applicatif requis pour le cœur de l'app), stockage local chiffré (IndexedDB), déployée
sur Cloudflare Pages.

🔗 https://plume-epique.pages.dev

## Structure du projet

```
plume-epique/
├── index.html          → structure de la page
├── manifest.json        → manifeste PWA (installation en app)
├── sw.js                 → Service Worker (cache hors-ligne + notification de mise à jour)
├── _headers               → en-têtes HTTP Cloudflare Pages (CSP, nosniff, referrer-policy)
├── .github/
│   ├── workflows/
│   │   ├── deploy-workers.yml → déploie automatiquement worker.js et sync-worker.js sur
│   │   │                          Cloudflare à chaque push (voir section dédiée plus bas) —
│   │   │                          remplace le copier-coller manuel dans le dashboard
│   │   └── test.yml            → lance `npm test` à chaque push et pull request
│   └── dependabot.yml            → alerte/PR automatique si une faille est trouvée dans une
│                                     dépendance npm ou une action utilisée par les workflows
├── worker/
│   ├── worker.js          → Worker Cloudflare relais IA (Mistral) — déployé automatiquement
│   │                          par .github/workflows/deploy-workers.yml, voir wrangler-ai.toml
│   ├── wrangler-ai.toml    → configuration de déploiement du Worker IA
│   ├── sync-worker.js      → Worker Cloudflare de synchronisation multi-appareils (KV) —
│   │                          même principe, voir section dédiée plus bas
│   └── wrangler-sync.toml  → configuration de déploiement du Worker de synchro (namespace KV)
├── css/
│   └── style.css         → tous les styles
├── js/
│   ├── schema.js           → schéma de données, migrations, ID de chapitre (sans DOM,
│   │                          testable indépendamment — voir tests/test-runner.html)
│   ├── router.js            → état global, sauvegarde par profil, bootstrap de l'appli
│   ├── profiles.js           → système multi-profils (connexion, création, récupération,
│   │                            administration, migration) — voir section dédiée
│   ├── pwa.js                → installation PWA + notification de mise à jour du SW
│   ├── crypto.js              → chiffrement AES-GCM + enveloppes de clé (multi-profils)
│   ├── notifications.js       → messages toast, indicateur de sauvegarde
│   ├── editor.js               → chapitres (CRUD, suppression/réorganisation/duplication,
│   │                              statut brouillon/à revoir/final), éditeur, mode focus,
│   │                              mise en forme riche
│   ├── tabs.js                 → onglets (ouverture, réordonnancement souris + clavier)
│   ├── panels.js               → recherche globale (chapitres, personnages, lieux, quêtes),
│   │                              synonymes/antonymes
│   ├── findreplace.js           → rechercher/remplacer dans l'éditeur
│   ├── ai.js                    → appels IA (résumé, continuation, incohérences, noms)
│   ├── snapshots.js              → historique des versions par ID stable de chapitre
│   ├── diff.js                    → comparaison de versions (diff mot-à-mot par LCS)
│   ├── stats.js                    → statistiques quotidiennes + sprint d'écriture persistant
│   ├── readability.js              → analyse Flesch-Kincaid, dialogue/narration
│   ├── relations.js                → graphe relationnel (D3)
│   ├── timeline.js                 → chronologie des événements
│   ├── tts.js                       → lecture vocale + dictée
│   ├── wordcloud.js                  → nuage de mots-clés
│   ├── pluginSystem.js               → plugins (grammaire, répétitions, synopsis...)
│   ├── export-format-utils.js          → export DOCX/JSON (chiffré si projet chiffré)/EPUB,
│   │                                     sauvegarde GitHub Gist privé + historique des révisions
│   ├── database.js                    → personnages, lieux, quêtes, liens
│   └── memory.js                      → mémoire narrative (recherche + questions IA,
│                                          navigation par ID de chapitre stable)
├── tests/
│   ├── test-runner.html   → ancienne suite (héritée, gardée en secours : à ouvrir
│   │                          directement dans un navigateur, aucune installation
│   │                          requise) — remplacée comme suite de référence par
│   │                          tests/vitest/ ci-dessous (dette technique corrigée,
│   │                          voir "Tests automatisés" plus bas)
│   └── vitest/            → suite Vitest (voir `npm test`) — même couverture logique
│                              que l'ancienne suite, mais un `it()` par assertion :
│                              un échec précis et nommé, pas un compteur global à
│                              ouvrir dans un navigateur pour comprendre ce qui casse
├── package.json           → dépendances de test (`npm install` puis `npm test`)
├── vitest.config.js
└── README.md
```

## Tests automatisés

`npm install` puis `npm test` (ou `npm run test:watch` en continu). Depuis v9.1,
`.github/workflows/test.yml` relance aussi automatiquement `npm test` à chaque
push et pull request — une régression est détectée sans avoir à y penser, en
plus de l'exécution manuelle. La suite (`tests/vitest/`) charge les vrais fichiers de `js/` dans un contexte Node/jsdom
partagé (même ordre que l'ancienne `tests/test-runner.html`, voir
`tests/vitest/env.js`), et exécute le même contenu de test qu'avant
(`tests/vitest/suite.js`, porté à l'identique) — seul le harnais change : chaque
assertion devient un `it()` Vitest individuel, repéré nommément en cas d'échec,
plutôt qu'un compteur global "X/Y réussis" qu'il fallait ouvrir dans un navigateur
pour identifier lequel avait échoué. `tests/test-runner.html` reste disponible en
secours (utile sans Node/npm), mais `tests/vitest/` est désormais la suite de
référence.

`tests/vitest/sync.test.js` couvre en plus, séparément (fetch mocké, contexte
jsdom isolé), la logique de synchro réelle de `router.js` : `syncPush`,
`syncPull`, `persistData`, `loadData`, `getKnownRemoteHash` (envoi réussi, envoi
échoué, conflit détecté entre appareils).


## Intelligence artificielle

Les fonctionnalités IA (résumé, continuation, incohérences, noms, synonymes/antonymes,
synopsis, mémoire narrative) passent par un Worker Cloudflare relais
(`plume-epique-ai.air7841.workers.dev`) qui appelle l'API **Mistral AI**
(`mistral-large-latest`) avec une clé secrète côté serveur, jamais exposée au navigateur.
`ai.js` ne dépend que d'un format de réponse interne normalisé (`{content:[{type:'text',
text}]}`) — changer de fournisseur IA à l'avenir ne nécessite de modifier que
`worker/worker.js`, jamais `ai.js` ni ses appelants.

Depuis la v8.0.3, la réponse est relayée en flux (Server-Sent Events) plutôt
qu'attendue en bloc : le texte s'affiche mot par mot au fur et à mesure de sa
génération par Mistral, au lieu d'apparaître d'un coup à la fin.

## Multi-profils (v7.0.0)

L'accès à l'application passe par un écran de connexion : on choisit un profil
dans une liste déroulante, on saisit son mot de passe. Le premier profil créé
est administrateur (« Cyril » par défaut) ; l'administrateur peut ajouter,
renommer et supprimer des profils. Chaque utilisateur peut, dans « Mon profil »
(onglet Config), modifier son propre nom, son mot de passe et sa question de
sécurité.

### Profils étanches — comment ça marche

Chaque profil possède une clé de données (DEK) aléatoire qui chiffre **ses**
données, et elle seule : aucun profil ne peut lire les données d'un autre, pas
même l'administrateur. Cette clé n'est jamais stockée en clair — elle est
« enveloppée » (chiffrée) séparément par trois secrets qui ouvrent tous la même
clé : le mot de passe, la réponse à la question de sécurité, et un code de
récupération. Oublier le mot de passe ne perd donc pas les données : on ré-ouvre
la clé via la question **ou** le code, puis on redéfinit un mot de passe.

L'index des profils (noms, rôles, enveloppes de clé) est stocké en clair sous la
clé IndexedDB `profiles` ; les données de chaque profil sous `data_<id>`,
toujours chiffrées par la DEK du profil.

### Récupération

Deux mécanismes complémentaires, tous deux sans serveur :
- **Question de sécurité** : pratique, mais choisir une réponse non devinable.
- **Code de récupération** : généré à la création, affiché une seule fois, et
  téléchargeable en PDF (librairie jsPDF). Très solide, à conserver en lieu sûr.

La réinitialisation de mot de passe par l'administrateur n'existe pas
volontairement (elle casserait l'étanchéité) — la récupération se fait toujours
via la question ou le code, par l'utilisateur lui-même.

### Migration depuis l'ancien format mono-profil

Au premier lancement de la v7.0.0, si des données existaient déjà (ancien
stockage mono-profil sous la clé `main`), un écran de migration les rattache
automatiquement au profil administrateur « Cyril » : l'utilisateur saisit son
mot de passe actuel (ou en définit un si les données n'étaient pas chiffrées),
choisit une question de sécurité, et reçoit son code de récupération. Aucune
donnée n'est perdue. L'ancienne clé `main` est conservée intacte par sécurité.

## Synchronisation multi-appareils (v7.22.0)

Se connecter avec le même profil (nom + mot de passe) sur n'importe quel
appareil retrouve désormais la totalité des manuscrits, sans rien exporter/
importer à la main. Un Worker Cloudflare (`worker/sync-worker.js`, à déployer
séparément — même principe que le Worker IA) sert de second point de
stockage à côté d'IndexedDB : chaque écriture est poussée vers ce Worker en
plus du stockage local, chaque lecture essaie d'abord le Worker avant de
retomber sur la copie locale hors-ligne. Le contenu qui y transite reste
chiffré côté client exactement comme pour IndexedDB — le Worker ne stocke
que des blobs opaques, il ne voit jamais rien en clair.

Un envoi qui échoue (hors-ligne, Worker temporairement injoignable) est
mémorisé dans une file d'attente persistée (survit à une fermeture d'onglet)
et retenté automatiquement en arrière-plan, avec un délai croissant (10s,
1min, 5min) — sans attendre la prochaine écriture ou connexion sur cet
élément précis.

### Versionnage (v8.1.0)

Chaque clé porte un numéro de version croissant, attribué par le Worker et
stocké dans les métadonnées KV. Toute écriture annonce la version sur
laquelle elle se base (`X-Plume-Base-Version`) ; le Worker la refuse (409)
si elle ne correspond pas à la version stockée. Le client relit alors,
réconcilie, et repart de la bonne base. Toute lecture n'est appliquée en
local que si son numéro est **strictement** supérieur à celui de la copie
locale.

Sans ce numéro, la synchronisation ne savait comparer que « identique » ou
« différent », jamais « plus récent » — c'est la cause racine de l'incident
du 27/07/2026 (voir Historique).

### Clé de synchronisation

Le code du site étant public, un Worker sans protection serait accessible à
n'importe qui capable d'en deviner l'adresse. Une **clé de synchronisation**
protège donc l'accès : une phrase choisie une fois par l'administrateur (côté
Worker, en secret), à taper une seule fois sur chaque appareil (pas par
profil — un seul par appareil, valable pour tous les profils qui l'utilisent
ensuite). Un bouton « Vérifier » confirme immédiatement qu'une clé saisie est
correcte, avant de valider. Un appareil peut aussi choisir de s'en passer
(« Continuer sans synchronisation ») et rester 100% local, comme avant cette
version.

### Déploiement des Workers (automatisé depuis v9.0)

Les deux Workers (`worker.js` et `sync-worker.js`) se déploient désormais
automatiquement via GitHub Actions (`.github/workflows/deploy-workers.yml`,
Wrangler) à chaque push touchant `worker/**` — le copier-coller manuel dans le
dashboard Cloudflare ("Quick Edit") n'est plus utilisé et ne doit plus l'être :
le dépôt est la seule source de vérité, ce qui est écrit dans ces fichiers est
garanti être ce qui tourne réellement en ligne.

Configuration nécessaire (déjà en place, à titre de référence si un jour un
nouveau compte Cloudflare doit être relié) :
1. Secrets GitHub du dépôt (Settings → Secrets and variables → Actions) :
   `CLOUDFLARE_API_TOKEN` (jeton avec permission "Edit Cloudflare Workers") et
   `CLOUDFLARE_ACCOUNT_ID`.
2. `worker/wrangler-sync.toml` déclare le binding KV `PLUME_SYNC` (nom fixe,
   ne pas modifier — c'est celui utilisé dans le code) avec l'ID du namespace
   KV réel (non secret, visible dans le dashboard Cloudflare → Workers & Pages
   → Storage & Databases → KV).
3. Les secrets applicatifs (`SYNC_KEY`, `MISTRAL_API_KEY`) restent configurés
   côté Cloudflare (Worker → Variables and Secrets) — ils ne se déclarent
   jamais dans les fichiers du dépôt, et un déploiement Wrangler ne les touche
   pas.

## Sécurité — Content Security Policy

Depuis la v6.2.0, un fichier `_headers` à la racine (reconnu automatiquement par
Cloudflare Pages, aucune configuration dashboard requise) applique une CSP en
défense en profondeur contre le XSS : seuls les CDN réellement utilisés
(jsDelivr, unpkg, d3js.org) peuvent charger du JavaScript, et seules les
destinations réseau connues du projet (Worker IA, GitHub, LanguageTool) sont
autorisées en `connect-src`. `style-src` est strict (`'self'` uniquement,
sans `'unsafe-inline'`) : le projet n'utilise plus d'attributs `style=""` en
ligne (retirés au profit des classes utilitaires `u-*`/`gate-*`, voir
conventions du projet) — la protection contre les injections de script comme
de style est donc stricte des deux côtés. Si une future dépendance ou un futur appel réseau externe est ajouté
au projet, il faudra penser à l'ajouter à `_headers`, sans quoi le navigateur
le bloquera silencieusement (vérifier la console en cas de bouton qui ne
répond plus après une modification).

**Cas vécu (v7.13.0 → v7.16.0)** : le chargeur d'`odf-kit` avait été ajouté en
`<script type="module">` **inline** directement dans `index.html`. `script-src`
n'autorisant pas l'inline (volontairement, voir plus haut), ce script était
bloqué silencieusement depuis son introduction — l'export/import ODT ne
fonctionnait donc pas, sans qu'aucune erreur ne soit visible ailleurs que dans
la console du navigateur. Corrigé en déplaçant le script dans un fichier
externe `js/odf-loader.js` (couvert par `'self'`), sans toucher à `_headers`.
**Leçon** : tout nouveau `<script>` doit être un fichier externe, jamais du
code écrit directement dans `index.html` — même quelques lignes.

## Versioning

Le projet suit un versioning sémantique (v6.0.0, v6.0.1, v6.1.0...).
Chaque mise à jour doit :
- mettre à jour le numéro affiché en bas à droite de l'éditeur (`index.html`, `#mode-bar`) ;
- bumper le nom du cache dans `sw.js` (`const CACHE = 'plume-epique-vX.Y.Z'`).

Convention de bump (sauf demande explicite contraire) :
- **patch** (x.x.N) : ajustement ciblé (un bug, un détail visuel isolé) ;
- **minor** (x.N.0) : un écran ou un lot complet validé, ou un correctif critique ;
- **major** (N.0.0) : refonte importante.

## Historique des corrections majeures

- **Mode Focus** : ne perd plus le gras/italique/souligné.
- **Mise en forme riche** dans la barre d'outils : Gras, Italique, Souligné, Titre, Paragraphe.
- **Faille XSS corrigée** partout via DOMPurify.
- **Chiffrement renforcé** : PBKDF2 à 310 000 itérations.
- **Gist GitHub explicitement privé.**
- **IA gratuite** via Worker Cloudflare + Mistral (aucune carte bancaire requise).
- **Suppression et réorganisation des chapitres**, avec historique de versions indexé par
  ID stable de chapitre (survit aux suppressions/réorganisations).
- **Service Worker réel** avec cache hors-ligne complet (fichiers locaux + librairies CDN)
  et **notification de mise à jour** (bannière "Nouvelle version disponible", plus
  d'activation silencieuse).
- **Mémoire narrative** : la navigation vers un chapitre source utilise désormais l'ID
  stable du chapitre (et non plus sa position), donc reste fiable même après suppression
  ou réorganisation.
- **Recherche globale étendue** aux personnages, lieux et quêtes (plus seulement les
  chapitres).
- **Sprint d'écriture persistant** : survit à un rechargement de page ou une fermeture
  accidentelle de l'onglet.
- **Confirmation ajoutée** avant le bouton "Nettoyer" (suppression des surlignages).
- **Diff amélioré** : comparaison de versions par algorithme LCS (détecte les vrais
  ajouts/suppressions de mots, plus fiable que la simple différence d'ensembles).
- **Accessibilité clavier** pour le drag & drop des onglets (Alt+←/→ une fois un onglet
  sélectionné au clavier).

Les versions ci-dessous sont classées de la plus récente à la plus ancienne.

### v9.1.1 — accessibilité clavier

Test manuel de navigation 100% au clavier (menus, fenêtres, visite guidée) :
deux bugs trouvés et corrigés. Échap ne fermait que 14 fenêtres sur 20 (il
manquait "Mon profil", "Gérer les profils", le panneau Système bibliothèque,
le chat IA, les notes de chapitre, la modale de confirmation, et les menus
déroulants de la barre d'outils). Aucun piège de focus n'existait : Tab
pouvait faire sortir le focus d'une fenêtre ouverte vers la page derrière —
corrigé par un mécanisme générique basé sur `role="dialog"`, qui protège
automatiquement toute fenêtre actuelle et future sans rien à modifier ailleurs.

### v9.1.0 — bibliothèque mobile

Grille de la bibliothèque compactée sur mobile (3 colonnes au lieu d'une
seule pleine largeur ; 2 manuscrits max visibles auparavant). Bouton menu (⋮)
conservé à 44×44 de zone tactile malgré la carte étroite (padding autour d'une
icône plus petite, pas un agrandissement visuel réel).

### v9.0.0 – v9.0.2 — visites guidées (bugs Android)

- Bulles de tour à largeur fixe pouvant déborder sur téléphone étroit —
  largeur désormais plafonnée à l'écran.
- Bulle "Visite complète" : hauteur supposée fixe (160px) pour décider du
  placement au-dessus/en dessous de la cible, alors qu'elle varie avec la
  longueur du texte — débordait en bas d'écran sur les étapes au texte long.
  Hauteur réelle mesurée désormais.
- Visite bibliothèque et étape "Synonymes & antonymes" : cibles cachées
  derrière un menu replié sur mobile (⋯, ✨▾), sautées en cascade jusqu'à la
  fin faute d'être jamais visibles.
- **Bug de propagation de clic (Android uniquement)** : sur un clic tactile
  réel, "Suivant" remontait (bubbling) jusqu'à `document`, où des écouteurs
  déjà existants ("fermer tout menu au clic extérieur") refermaient aussitôt
  le menu que la visite venait d'ouvrir dans ce même clic — avant même que la
  résolution de cible ne s'exécute. Invisible sur PC (le chemin concerné n'y
  est jamais emprunté). Corrigé par `e.stopPropagation()` sur les boutons de
  navigation de la visite.
- Onglet "Config" restant ouvert à la fin de la visite complète — restaure
  désormais l'onglet actif d'avant son lancement.
- Bouton "📚 retour bibliothèque" toujours visible sur mobile, entre le titre
  du manuscrit et le bouton ☰ (jusqu'ici accessible seulement une fois le
  panneau chapitres déplié).

### v8.1.1 – v8.1.4 — Chantier Responsive Mobile

Tous les écrans passés en revue et corrigés pour mobile (audit + maquette
validée avant chaque implémentation) : panneaux "Mon profil"/"Gérer les
profils", les 5 sous-onglets d'Univers (Personnages/Lieux/Quêtes/Chronologie/
Relations — dont un bug réel : la fiche de détail pouvait être coupée sous la
liste, cadre bloqué à la hauteur de l'écran), IA & Mémoire, Analyse, Système
(dont le panneau Historique des versions, affiché en 2 colonnes fixes même
sur mobile, empilées verticalement depuis), Config/Sprint, et les visites
guidées/aide contextuelle. Cibles tactiles portées à ~44px partout.

### Infrastructure (v9.0 – v9.1)

- **Déploiement automatique des Workers** via GitHub Actions + Wrangler —
  voir section dédiée plus haut. Élimine le risque de divergence entre le
  fichier de référence du dépôt et le code réellement déployé (identifié
  comme dette technique après l'incident v8.1.0 ci-dessous).
- **Tests automatiques** à chaque push/pull request (`.github/workflows/test.yml`).
- **Dependabot** actif (dépendances npm + actions GitHub), avec une exception
  documentée : les mises à jour majeures de `jsdom` sont ignorées tant que
  jsdom 30.x embarque une version cassée d'`undici` (`TypeError:
  webidl.util.markAsUncloneable is not a function`, sans rapport avec le
  code de l'app).

### v8.1.0 — perte de profils par synchronisation (incident du 27/07/2026)

**Symptôme.** Tous les profils sauf le plus ancien ont disparu simultanément
sur tous les appareils, y compris côté serveur. Sur l'appareil observé, les
profils s'affichaient quelques secondes avant de disparaître.

**Cause racine.** La synchronisation n'avait aucune notion de « plus
récent ». Elle ne comparait que des empreintes : « identique » ou
« différent ». Face à deux versions différentes d'une même donnée, elle était
donc structurellement incapable de choisir la bonne, et retenait simplement
la dernière écrite. Deux conséquences, toutes deux constatées :

1. `syncPushEntireLibrary()` (appelée à **chaque** connexion, y compris les
   connexions automatiques via « rester connecté ») repoussait la copie
   locale de l'index des profils. Depuis un appareil resté en arrière, cette
   écriture écrasait la version à jour du serveur — donc celle de tous les
   autres appareils.
2. Cette écriture locale incrémentait `_localWriteVersion`, ce qui **annulait**
   la mise à jour entrante que `loadData()` était en train de récupérer.
   L'appareil en retard ne pouvait donc même pas apprendre qu'il l'était : il
   restait périmé indéfiniment tout en imposant sa version aux autres.

Les correctifs antérieurs (v7.27.0, v7.40.3, v7.42.2) traitaient les
symptômes de ce défaut en tentant de deviner quelle version était la bonne,
sans jamais donner au système le moyen de le savoir.

**Correctif.** Numéro de version croissant attribué par le Worker, avec refus
serveur des écritures périmées (voir « Versionnage » plus haut). S'y ajoutent
trois garde-fous indépendants :

- l'index des profils ne peut jamais rétrécir par synchronisation
  (`mergeProfilesIndex`) : une version entrante ne peut qu'ajouter ou mettre
  à jour des profils, jamais en retirer ;
- l'écran « premier administrateur » n'est plus affiché lorsqu'une clé de
  synchronisation est configurée et que le serveur n'a pas pu confirmer
  l'absence de profils — c'est cet écran qui remplaçait l'index entier
  (`profiles = [nouveau]`) et provoquait les créations de comptes en cascade ;
- `endSetupTour()` (library.js) réécrivait l'index entier hors du verrou :
  passe désormais par `mutateProfilesIndex()`.

Le rafraîchissement en arrière-plan était par ailleurs entièrement désactivé
sur les navigateurs sans IndexedDB : ces appareils ne recevaient jamais
aucune mise à jour tout en poussant la leur. Corrigé.

**Non-régression.** `tests/vitest/sync-versioning.test.js` rejoue le scénario
exact de l'incident en faisant tourner ensemble le vrai client et le vrai
Worker sur une base KV simulée. Le test échoue sur le code d'avant la v8.1.0
(le serveur y finit avec un seul profil) et passe après.

### v7.16.2

- **Troisième et dernier correctif sur l'export ODT** (après la v7.16.0 et la v7.16.1),
  cette fois dans `toXhtmlSafe()` (`export-format-utils.js`, anciennement `sync.js` —
  renommé en v7.24.0, ce fichier n'a jamais géré la synchronisation cloud, qui vit dans
  router.js), fonction partagée par l'export ODT et
  l'export EPUB. Bug reproduit et confirmé de façon isolée (avec génération réelle d'un
  fichier `.odt`, relu ensuite par `odf-kit` lui-même pour valider le contenu) : la fonction
  retirait l'enveloppe technique `<div>` ajoutée pour l'analyse via un simple remplacement de
  texte (`.replace(/^<div>|<\/div>$/g, '')`), qui suppose que la balise ouvrante sérialisée
  est exactement `<div>` sans attribut. Or `XMLSerializer` ajoute légitimement un attribut
  `xmlns="..."` sur l'élément racine d'une sérialisation isolée (comportement standard des
  navigateurs, pas un bug) : la balise ouvrante réelle devenait `<div xmlns="...">`, que le
  remplacement de texte ne reconnaissait plus. Elle restait donc dans la sortie sans être
  refermée, ce qui faisait échouer l'analyseur XML strict d'`odf-kit` dès le premier chapitre
  (message `parseXml: unclosed elements: <div>`). Corrigé en sérialisant chaque élément de
  contenu individuellement plutôt que l'enveloppe entière.

### v7.16.1

- **Second correctif sur l'export/import ODT**, révélé une fois le blocage CSP de la
  v7.16.0 levé : la version d'`odf-kit` pinée (0.9.2) n'avait pas encore le sous-chemin
  `odt-reader` (ajouté seulement en 0.9.8) — l'import échouait en réalité depuis la toute
  première mise en place de cette fonctionnalité (v7.13.0), simplement masqué jusqu'ici par
  le blocage CSP. Version bumpée vers 0.13.10 (signatures `htmlToOdt`/`odtToHtml` inchangées,
  vérifiées directement dans le paquet npm avant ce correctif).

### v7.16.0

- **Correction d'un bug de fuseau horaire** dans la statistique « Série en cours »
  (`computeWritingStreak()`) : pour tout fuseau horaire en avance sur UTC (Europe, Asie...),
  la série de jours consécutifs d'écriture pouvait être sous-comptée d'exactement un jour.
  Bug détecté par les tests automatisés ci-dessous, jamais visible en développement (fuseau
  UTC). `getWordsInLastNDays()` avait le même défaut, également corrigé.
- **Correction de l'export/import ODT** : le petit script de chargement d'`odf-kit` était
  un script inline dans `index.html`, bloqué silencieusement par la Content Security Policy
  (`script-src` n'autorise pas l'inline, volontairement). Déplacé dans un fichier externe
  `js/odf-loader.js`, chargé depuis `'self'` — aucun assouplissement de la CSP n'a été
  nécessaire.
- **Tests automatisés étendus** (`tests/test-runner.html`) : fonctions pures de `stats.js`
  (`computeWritingStreak`, `computeBestWritingHour`, `getWordsInLastNDays`), `formatRelativeDate()`
  de `library.js`, et la logique de navigation par onglets (`toggleTab`, `activateSubtab`,
  `openTabOrSubtab`, association sous-onglet → catégorie).
- **Nettoyage** du champ `db.autoGistInterval` (par manuscrit), devenu un vestige inutilisé
  depuis la v7.14.0 (remplacé par `libsettings.autoGistInterval`, par profil, qui seul est
  encore lu par l'application).

### v7.15.0

- **Réorganisation finale du panneau Système & Sauvegardes** (compte GitHub, sauvegarde
  auto de toute la bibliothèque, manuscrit sélectionné, bibliothèque entière).
- **Export PDF** du manuscrit (via jsPDF), en plus de DOCX/ODT/EPUB/JSON.
- Correction CSS : l'overlay du panneau Système avait été omis de la règle commune à tous
  les overlays modaux.

### v7.14.0

- **Vérification du token GitHub** avant toute tentative de sauvegarde (bouton "Vérifier"),
  suite à un retour utilisateur : aucun moyen auparavant de confirmer qu'un token collé
  était valide avant d'en avoir réellement besoin.

### v7.13.0 (Lot 10)

- **Panneau "Système & Sauvegardes"** généralisé à toute la bibliothèque (et non plus à un
  seul manuscrit) : sauvegarde Gist automatique programmable par profil, export/import JSON
  de toute la bibliothèque en une fois.
- **Export ODT**, et généralisation de l'import DOCX/ODT vers un nouveau manuscrit ou un
  chapitre d'un manuscrit existant.

### v7.12.0 (Lot 9)

- **Import DOCX** (via mammoth.js) vers un nouveau manuscrit ou un chapitre d'un manuscrit
  existant.
- **Sauvegarde Gist automatique programmée** (intervalle configurable).
- **Statistiques avancées** : série de jours consécutifs d'écriture, meilleur moment de la
  journée pour écrire.

### v7.11.0 (Lot 7)

- **Bibliothèque en vue Étagère** (dos de livres colorés, hauteur proportionnelle au nombre
  de mots), en alternative à la vue Grille existante.

### v7.10.0 (Lot 6)

- **Vue "Fiches"** pour les chapitres (façon tableau de liège), en alternative à la liste
  latérale classique — toujours réinitialisée sur "Liste" à l'ouverture d'un manuscrit.

### v7.9.0

- **Couverture personnalisable par manuscrit** (10 palettes dédiées + option Automatique).
- **Objectif de mots** pour le manuscrit entier, avec barre de progression sur la carte
  bibliothèque.

### v7.8.1

- Menu contextuel des chapitres (⋮) repositionné en élément unique `position:fixed`, pour
  ne plus être rogné par l'`overflow` de la sidebar.

### v7.8.0

- **Tags libres** sur les chapitres, en complément du statut fixe (Brouillon / À revoir / Final).

### v7.7.0

- **Apparence personnalisable** : palette de couleurs, thème papier, police d'écriture.

### v7.5.0

- **Aide-mémoire des raccourcis clavier** (touche `?`).
- **Confirmation avant de fermer/recharger l'onglet** s'il reste des modifications non
  encore sauvegardées.

### v7.4.0

- **Regroupement des anciens onglets en 7 catégories** (Univers, IA & Mémoire, Analyse,
  Système...), avec sous-navigation dédiée par catégorie.
- **Barre d'outils regroupée en menus déroulants** (¶ Paragraphe / 🛠️ Outils / 🔎 Rechercher).

### v7.2.0

- **Bibliothèque multi-manuscrits** : chaque profil peut désormais contenir plusieurs
  romans, avec migration automatique de l'ancien roman unique vers le premier manuscrit.

### v7.1.0

- Correction de navigation : un clic programmatique (lien personnage/lieu/quête, recherche
  globale) rouvre désormais toujours l'onglet ciblé, même s'il était déjà actif.

### v7.0.0

- **Système multi-profils** — voir section dédiée plus haut. Écran de connexion,
  profils étanches (chiffrement par profil), administration (ajout / renommage /
  suppression), gestion de son propre profil, récupération par question de
  sécurité et par code de récupération téléchargeable en PDF, et migration
  automatique des données existantes vers le profil administrateur.
- Le stockage passe d'une clé unique (`main`) à un index de profils (`profiles`)
  plus une entrée chiffrée par profil (`data_<id>`).

### v6.2.0

- **Content Security Policy** (`_headers`) — voir section dédiée plus haut.
- **Corbeille des chapitres supprimés** : la suppression d'un chapitre le déplace
  désormais vers une corbeille (purge automatique après 30 jours) au lieu de l'effacer
  immédiatement et définitivement.
- **Mode lecture linéaire** : parcourir tout le roman à la suite, en lecture seule, sans
  naviguer chapitre par chapitre.
- **Export sélectif** : les exports DOCX et EPUB permettent désormais de choisir les
  chapitres à inclure, plutôt que d'exporter tout le roman systématiquement.
- **Objectifs hebdomadaire et mensuel**, en plus de l'objectif quotidien déjà existant.
- **Mode sombre par défaut selon les préférences système** à la toute première création
  d'un projet (un choix manuel ultérieur reste toujours prioritaire).

### v6.1.0

- **Tests automatisés minimaux** (`tests/test-runner.html`) sur les fonctions les plus
  sensibles du projet : migration de schéma, chiffrement AES-GCM/PBKDF2, diff LCS.
  La logique de schéma a été extraite dans `schema.js` (sans dépendance au DOM) pour
  la rendre testable indépendamment de l'application.
- **Export JSON chiffré** si le projet est chiffré (même mot de passe) — auparavant,
  l'export contenait toujours le roman en clair, même chiffrement local activé.
- **Sauvegarde GitHub Gist chiffrée** dans les mêmes conditions (même correction que
  ci-dessus, appliquée à la sauvegarde cloud).
- **Historique des révisions du Gist** consultable et restaurable (GitHub conserve déjà
  automatiquement chaque révision d'un gist — fonctionnalité exposée dans l'app).
- **Compteur de mots par chapitre** visible directement dans la sidebar.
- **Rechercher/remplacer** dans l'éditeur.
- **Dupliquer un chapitre**.
- **Export EPUB** (en plus de DOCX/JSON).
- **Statut par chapitre** (Brouillon / À revoir / Final), visible dans la sidebar et
  modifiable depuis l'éditeur.

## Limites connues

- Cohérence différée de Cloudflare KV (jusqu'à 60s de propagation entre
  régions) : le versionnage (v8.1.0) empêche d'écraser une version connue,
  mais pas de lire une version pas encore propagée. Ne concerne que le même
  appareil/profil écrivant la même donnée à quelques dizaines de secondes
  d'écart depuis deux régions différentes — jugé négligeable pour un usage
  familial (filet de sécurité déjà en place : détection par empreinte,
  sauvegarde de secours + avertissement). Migration vers D1/Durable Objects
  envisageable si une garantie absolue devenait nécessaire un jour ;
  explicitement non recommandée pour l'usage actuel (coût d'ingénierie
  disproportionné, voir discussion du 28/07/2026).
- Les tests couvrent les fonctions les plus critiques (schéma, chiffrement, diff), pas
  l'ensemble de l'application (pas de tests d'intégration UI).
- Le rechercher/remplacer ne traite pas les occurrences qui chevauchent une limite de
  mise en forme (ex. un mot moitié en gras, moitié non) — cas rare, à corriger manuellement.
- `style-src` de la CSP est strict (`'self'` uniquement) depuis que les attributs
  `style=""` en ligne ont été retirés du projet — aucune protection réduite sur ce point.
- Section bande dessinée / ouvrages illustrés : pas commencée. Nécessitera une structure
  de données séparée (ex. `db.comicPages`) plutôt qu'une réutilisation du modèle de
  chapitres texte, et une nouvelle version de schéma (`SCHEMA_VERSION` → 7).

---

# Journal des versions (v9.41.0 à v10.6.1)

> Déplacé **tel quel** du README le 22/12/2026 (AUD-12 DEC-023). Chaque puce décrit la version citée : une version
> plus récente peut l'avoir modifiée. Pour l'état actuel, voir le [README](../README.md). Les nouvelles entrées s'ajoutent en tête.

## Fonctions et corrections

- **v10.6.1 (22/12/2026), roman graphique sur petit écran** : sous 900 px, la page était écrasée dans une bande d'environ
  50 px et « Appliquer à cette page » et « Ajouter une image » étaient hors d'atteinte ; l'écran défile désormais en
  entier. Sous 1200 px, les boutons restent en icônes et la barre d'outils passe à la ligne au lieu de couper
  « Exporter ». Appliquer un gabarit sur une page qui contient une image ou du texte demande confirmation.

- **Premiers pas** (v9.41.0) : le premier écran propose « clé de la famille » ou « écrire sur cet appareil seulement » ; la configuration de la sauvegarde GitHub est **facultative** (bulle « Plus tard », panneau Système toujours fermable, rappel discret dans la bibliothèque) ; une seule bulle d'aide à la fois ; un clic sur un type de projet le crée.
- **Types de document** (v9.85.0) : un registre (`DOC_TYPES`, `schema.js`) dit ce que sait faire chaque type (texte, roman graphique) ; Ctrl+S, Z, Y, E et F l'interrogent. Ctrl+F cherche aussi dans le texte des pages d'un roman graphique.
- **Architecture et périphérie** (v9.89.0) : les doublons de fonctions globales sont détectés par un test (`formatMo` existait en deux versions, une seule subsiste, en français : « 1,5 Mo ») ; helpers communs dans `schema.js` ; l'onglet « Plugins » devient « Outils d'analyse » ; la périphérie (nuage de mots, lisibilité, dictée, chronologie, relations, mémoire, outils d'analyse, visite) est classée et gelée dans `docs/PRODUIT.md` ; un test vérifie que chaque cible de la visite existe.
- **Mesures d'écriture fiables** (v9.90.0, AUD-10-002/003/014) : le score de lisibilité utilise la formule française de Kandel & Moles (les scores montent d'environ 20 points par rapport aux versions précédentes, qui appliquaient la formule anglaise) ; le détecteur de répétitions reconnaît les mots accentués (« visité », « éclat ») ; « Mots/min » se calcule sur le temps de saisie effectif (pauses de plus d'une minute exclues), en mémoire seulement.
- **Statistiques et objectifs qui respectent la révision** (v9.91.0, AUD-10-004/005/015/017) : la série compte les jours où vous avez saisi du texte (au moins une minute), un jour de répit est toléré (elle ne se rompt qu'après deux jours sans écriture) et la carte « Aujourd'hui » affiche le net signé avec le temps de saisie ; Config propose un objectif quotidien d'après vos 14 derniers jours (à appliquer vous-même) et affiche l'avancement de la révision (statuts) ; les messages d'objectif et de sprint disent des faits ; la date de fin est une fourchette sur 30 jours (révision non incluse) ; durée du sprint au choix (15, 25 ou 45 minutes, propre à l'appareil). Nouveau champ dérivé `activeDays`, exclu de l'arbitrage de synchro et du Gist.
- **Retours plus utiles** (v9.92.0, AUD-10-007/010/018) : l'analyse d'incohérences de l'IA se lit comme une liste de points, chacun avec « Aller au chapitre N » et « Ignorer » (un point ignoré ne revient pas, même légèrement reformulé ; « n points ignorés — afficher » les retrouve ; nouveau champ `aiIgnored`, 60 au plus, synchronisé avec le manuscrit) ; si l'IA ne respecte pas le format, sa réponse reste affichée telle quelle ; les refus de seuil (« il faut au moins 100 caractères… vous en avez 42 ») sont des informations, plus des alertes rouges ; l'écran Détail et la liste des mots faibles ont des textes de repère (aucune valeur par chapitre : la périphérie reste gelée).
- **Mode Coach du chat IA** (v9.93.0, AUD-10-006) : le chat propose « Produire » (par défaut, comme avant) ou « Coach » : l'IA signale 2 ou 3 points, nomme le principe en jeu et pose une question, sans réécrire ; les puces deviennent des questions et « Insérer » / « Remplacer » sont masqués. « Corriger ce passage » explique désormais ses corrections. Choix propre à l'appareil, aucune donnée de manuscrit en plus. Le respect de la consigne dépend du modèle d'IA (non testable hors connexion).
- **Relecture outillée** (v9.94.0, AUD-10-008/009) : en mode Lecture, « Noter la sélection » range une remarque dans le chapitre (listée dans Notes → Remarques de relecture, avec « Aller au passage », « Fait », « Supprimer ») ; le passage est retrouvé par son texte, rien n'est inséré dans le chapitre ni dans les exports. Quatre passes de relecture par chapitre (structure, continuité, style, langue), datées quand on les coche ; « Final » avec des passes non faites donne une information, jamais un blocage ; les statuts sont définis à l'écran (`docs/GLOSSAIRE.md`). Nouveaux champs de chapitre `remarks` (50 au plus) et `passes`, synchronisés avec le texte.
- **Premiers pas par la pratique et niveaux d'usage** (v9.95.0, AUD-10-011/012) : un profil neuf voit une carte « Premiers pas » de 3 missions validées par l'action (écrire une phrase, ajouter un personnage, ouvrir le mode Lecture), fermable à tout moment ; « Revoir les premiers pas » (aide) la rouvre. Trois niveaux d'usage, propres à l'appareil (Config → Réglages, ou carte des premiers pas) : **Débuter** (masque IA & Mémoire et Analyse), **Écrire** (masque seulement les sections de périphérie), **Tout voir** (défaut, comme avant) ; masquer ne supprime rien, un lien vers une section masquée l'explique, la visite complète traverse tout. « Nouveau projet » propose « Essayer avec un projet d'exemple » (3 chapitres, 2 personnages, une remarque, chargé à la demande : `js/exemple.js`), supprimable comme tout projet.
- **Repli de modèle d'IA** (AUD-12 / DEC-018, relais seul) : si le modèle principal est retiré (404) ou reste saturé (429/503), le relais essaie un second modèle ; les deux se règlent dans `worker/wrangler-ai.toml` (`AI_MODEL`, `AI_MODEL_FALLBACK`). Une panne complète du fournisseur coupe toujours l'IA.
- **Seconde relecture croisée** (v10.4.2, AUD-12 / DEC-025) : relais IA limité à 600 appels par jour tous profils confondus (en plus des 200 par profil) et demande trop grosse refusée pendant la lecture ; sans IndexedDB, les données reçues du serveur sont désormais gardées sur l'appareil.
- **Roman graphique : rechercher et remplacer** (v10.6.0, AUD-12 / DEC-020) : bouton « Remplacer » ; agit sur les blocs de texte de toutes les pages (casse et mot entier au choix, nombre annoncé avant d'agir), annulable en une fois. Le titre du livre et les textes alternatifs des images ne sont pas modifiés.
- **Roman graphique : mode Lecture** (v10.5.0, AUD-12 / DEC-020) : bouton « Lecture » ; le livre se feuillette page par page sans les outils d'édition (flèches ou boutons, Échap pour fermer), en lecture seule. **Corrigé en v10.5.1** : le texte tapé juste après l'ajout d'un bloc n'était pas enregistré (fausse alerte « texte tronqué »).
- **Deux onglets** (v10.4.0, AUD-12 / DEC-025, relecture croisée) : un manuscrit déjà ouvert dans un onglet ne s'ouvre pas dans un second (message), et se libère au retour à la bibliothèque ou à la fermeture. Les listes des profils et des manuscrits sont modifiées un onglet à la fois. Limite : depuis la bibliothèque d'un second onglet, renommer ou supprimer le manuscrit ouvert ailleurs reste possible.
- **Curseur « Tension » et barre d'outils sur écran moyen** (v10.3.0, AUD-12 / DEC-019) : le curseur fait 24 px de haut (cible tactile WCAG 2.5.8) ; volet latéral ouvert entre 769 et 1100 px, les boutons de la barre d'outils passent en icône seule et les colonnes se resserrent (la barre passait sur 4 rangées à 900 px, elle en prend 2 au plus à partir de 800 px).
- **Panneau Système et résolution des conflits chargés à la demande** (v10.2.0, AUD-12 / DEC-005) : cette interface vit dans `js/lib-systeme.js`, téléchargé au premier usage ; `library.js` passe de 124 Ko à 111 Ko. La synchronisation, elle, n'en dépend pas (les accès aux sauvegardes de conflit restent dans `library.js`). Aucun changement visible.
- **Exports du roman graphique chargés à la demande** (v10.1.0, AUD-12 / DEC-005) : le code des exports (PDF impression, ZIP, DOCX, EPUB, ODT) vit dans `js/gn-export.js`, téléchargé au premier clic sur « Exporter » ; `graphicnovel.js` passe de 141 Ko à 115 Ko (plafond de 150 Ko). Aucun changement visible pour l'utilisateur.
- **Bulle de première configuration qui ne gêne plus** (v10.0.0, AUD-12 / DEC-006) : sur ordinateur, la bulle « Sauvegarde automatique » se retire dès qu'un menu de l'en-tête (Compte, Aide) est déroulé au lieu de le recouvrir ; sur téléphone, où « Système » est rangé dans le menu ⋯, elle désigne ce menu (« ouvrez le menu ⋯, puis Système ») et se place en bas de l'écran, sans cacher « Nouveau projet ». Parcours navigateur ajoutés (ordinateur et téléphone). Passage en 10.0.0 voulu par le propriétaire (07/12/2026), sans rupture de données.
- **Le livre illustré compte comme l'écriture** (v9.101.0, AUD-11-002) : composer des planches compte comme du temps de saisie (jour d'écriture, série, vue « Sur la durée ») même sans mot ajouté ; un objectif du livre en pages (écran du livre, panneau de droite, 0 = aucun) donne une barre de progression « N / M pages · X % » sur la carte de la bibliothèque. Les pages créées comptent (pas de statut « terminée »). Pas de sprint ni de barre du jour dans l'écran du livre.
- **Progression sur la durée** (v9.100.0, AUD-11-004/016) : Statistiques → « Sur la durée » : graphique des 12 dernières semaines (avec équivalent texte), liste mois par mois sur 12 mois (jours d'écriture et mots), résumé « Depuis le <premier jour> » (total, jours d'écriture, meilleure semaine) et carte « Jours d'écriture (90 derniers) ». Tout est calculé sur l'appareil depuis l'historique existant, sans nouveau champ ni envoi.
- **Sprint avec mémoire et créneau récent** (v9.99.0, AUD-11-008/011) : sprint de 5 minutes en plus de 15/25/45 ; la fin d'un sprint se compare au précédent et au meilleur sprint de même durée (20 derniers sprints gardés sur l'appareil) ; la carte « Créneau le plus productif (3 mois) » se calcule sur 90 jours glissants (`hourlyDays`, champ dérivé exclu de la synchro), avec repli sur l'ancien cumul.
- **Série avec mémoire et objectif au choix** (v9.98.0, AUD-11-005/007) : les Statistiques montrent la meilleure série et les jours d'écriture sur les 30 derniers (calculés à la volée, rien de plus à synchroniser) ; un message neutre apparaît quand une série d'au moins 7 jours vient de se rompre ; Config → Objectif quotidien permet de mesurer l'objectif en mots (défaut), en minutes de saisie ou de ne pas en avoir (ni barre ni message ; série et statistiques restent).
- **Indicateurs du jour qui respectent la révision** (v9.97.0, AUD-11-001/015/017) : la barre d'objectif du jour est atteinte par les mots nets OU par 20 minutes de saisie effective (une journée de coupes n'affiche plus 0 %, le net signé est montré) ; le message « Objectif atteint » attend 3 s sans frappe et la sortie des modes Focus/Lecture ; case « Masquer les compteurs et la barre d'objectif » (Config, préférence d'appareil) pour un usage sans chiffres.
- **Aide à la planification** (v9.96.0, AUD-10-013) : sous le curseur de tension, des repères d'échelle (0 calme · 50 tendu · 100 paroxysme) ; sur la courbe Analyse → Structure, un modèle de plan **facultatif** (Trois actes, Arc du héros ; défaut « Aucun ») tracé en pointillés pour comparer sa courbe — un repère d'enseignement, pas une norme, choix propre à l'appareil ; dans les Notes du chapitre, une fiche de scène facultative (but, obstacle, enjeu ; `ch.scene`, 200 caractères par ligne, synchronisée avec le chapitre, jamais exportée).
- **Session et correcteur** (v9.88.0) : « Rester connecté » dit à l'écran que toute personne qui utilise le navigateur peut ouvrir vos textes sans mot de passe, et demande une confirmation à partir de 7 jours (durée par défaut inchangée : 12 h) ; la correction orthographique du navigateur est activée par défaut (un choix déjà fait est conservé ; les noms inventés s'ajoutent au dictionnaire par un clic droit).
- **Vocabulaire et messages** (v9.87.0) : « projet » est le mot générique de l'interface (« manuscrit » ne désigne plus que le texte, dans l'éditeur) ; les erreurs de lecture de fichier, d'export du roman graphique, d'enregistrement, de dictée et de correction grammaticale sont des phrases lisibles (plus de message brut du navigateur) ; le produit s'appelle « Plume ». Règles dans `docs/GLOSSAIRE.md`.
- **Roman graphique et aide** (v9.86.0) : thème et aide accessibles depuis l'écran du livre illustré ; la fenêtre « Aide et raccourcis » liste les raccourcis du type de document ouvert (flèches, Suppr, Alt+↑/↓ des pages pour le roman graphique) et masque les visites qui décrivent l'éditeur de texte. Limite connue : le placement libre des blocs est réservé aux écrans de plus de 900 px.
- **Retours et clavier** (v9.42.0) : messages temporaires de 3 à 8 s avec ✕ pour les erreurs (pause au survol) ; un échec d'enregistrement reste affiché (message fixe + « ⚠ Non enregistré depuis hh:mm » dans le pied de page) jusqu'au prochain enregistrement réussi ; Échap ferme **une seule couche** à la fois ; Tab n'est piégé que dans les vraies fenêtres modales ; les confirmations de suppression mettent le focus sur « Annuler ».
- **Lisibilité** (v9.43.0) : textes d'interface relevés (≥ 12,5 px) et réglage **Taille de l'interface** (Normale / Grande / Très grande, par appareil) dans Config ; contrastes des boutons ≥ 4,5:1 ; cibles de clic ≥ 24 px (44 px au toucher) ; plus de débordement horizontal de l'éditeur sur téléphone ; animations coupées si le système le demande.
- **Cohérence** (v9.44.0) : plus aucune boîte native du navigateur (confirmations, saisie des tags/du nom de profil et notices passent par les fenêtres de l'application) ; « Accueil » supprimé (c'était une déconnexion) : la déconnexion enregistre d'abord, sans message inexact ; vocabulaire unifié (« version », « jeton d'accès GitHub », « sauvegarde GitHub ») ; formulaires d'accueil : Entrée valide, règle du mot de passe visible, erreur liée au champ.
- **Export et sauvegardes** (v9.45.0) : « Exporter ce chapitre / le manuscrit » dans le menu Outils de l'éditeur et **Ctrl+E** ; le ⋮ d'une carte de la bibliothèque ouvre directement l'export ; le panneau **Système** a trois onglets (Fichiers · Sauvegarde GitHub · Synchronisation) et une seule liste de manuscrits ; le ⋮ des chapitres et des manuscrits est toujours visible et le clic droit ouvre le même menu.
- **Volet latéral et sprint** (v9.46.0) : les onglets (Univers, IA, Analyse, Versions, Config) s'ouvrent dans un **volet à droite du texte**, de largeur réglable (poignée ou flèches, mémorisée par appareil), fermé par ✕, Échap ou le même onglet ; sur téléphone il passe en plein écran avec « Retour au texte » ; le sprint s'affiche en pied de page (⏱ mm:ss · +mots), se lance depuis le menu Outils, et sa fin est annoncée.
- **Confort d'écriture** (v9.47.0) : barre d'outils regroupée (**Structure**, **Focus** direct, Outils, Rechercher, ✨ Mots) ; invite « Commencez à écrire ici… » et curseur dans le chapitre vide ; réglage **Largeur du texte** (Config, 72 caractères par défaut) ; filtre de chapitres (dès 8 chapitres) ; curseur « Tension du chapitre : n/100 » ; pied de page regroupé (✔ Enregistré · ☁ Synchronisé ou Local seulement) ; **❔ Aide** unique (premiers pas, visite guidée, confidentialité et IA, raccourcis) et seulement 5 icônes ⓘ.
- **Plus de faux conflit entre deux appareils** (v9.52.1) : l'historique automatique, la position du curseur et les statistiques d'écriture ne comptent plus comme « modifié ici » quand Plume arbitre une divergence de synchro (empreinte « cœur » `_cfp`, `plume_synccfp_*`). Un appareil resté ouvert qui n'a ajouté qu'un instantané reprend simplement la version de l'autre ; un vrai changement de texte des deux côtés reste un conflit.
- **Plus de perte silencieuse à l'ouverture d'un manuscrit** (v9.53.1) : quand un autre appareil a écrit entre-temps, Plume recharge la version la plus récente dans l'éditeur (message « sa version la plus récente est chargée ») au lieu de laisser l'ancien texte en mémoire — auparavant, la frappe suivante repartait avec un numéro de version à jour et le serveur effaçait la phrase de l'autre appareil sans conflit. Avec des frappes non encore enregistrées, rien n'est remplacé : c'est un conflit à arbitrer (Système). La base commune de l'arbitrage n'est plus modifiée par une simple lecture du serveur (seulement après un envoi accepté ou une adoption réelle). L'indicateur du pied de page affiche **« En attente d'envoi »** (et la bibliothèque « Envoi en attente ») tant qu'un envoi différé n'est pas parti ; « Synchronisé » ne veut plus dire que « le dernier échange a réussi ».
- **Confort de lecture** (v9.63.0, AUD-05-014/015) : dans Config, interligne (normal / confortable / large), espacement des lettres et des mots (normal / élargi), correction orthographique du navigateur (activée par défaut depuis la v9.88.0, et suivie par le roman graphique depuis la v10.4.3) et police **Atkinson Hyperlegible** (lettres conçues pour être distinguées, embarquée dans `vendor/fonts/`) ; réglages propres à l'appareil, appliqués à l'écriture, au mode Focus et au mode Lecture. Menu Structure → « Langue du passage… » entoure la sélection d'un `<span lang>` (lecteurs d'écran : bonne voix pour un dialogue en anglais ou une citation latine).
- **Graphiques lisibles sans la vue** (v9.62.0, AUD-05-008/009) : chaque graphique (session, dialogue/narration, tension, nuage de mots) a un nom qui résume ses données et un tableau « Afficher les données » (`setChartAlt`, `notifications.js`) ; le graphe des relations a une liste textuelle équivalente (une ligne par élément avec ses relations), des nœuds focalisables et nommés, et son nom s'affiche aussi au focus clavier.
- **Contours de champs et petits écrans** (v9.61.0, AUD-05-007/018) : jeton `--border-strong` (≥ 3:1 sur toute surface et sur le remplissage du champ, par thème ; écran de connexion inclus) pour les champs de saisie, vérifié par `lot38-contours-champs.test.js` ; à 320 px (zoom 400 %) la ligne titre/notes/statut du chapitre et la barre du roman graphique passent à la ligne au lieu de déborder (mesuré en navigateur : aucun défilement horizontal en bibliothèque, éditeur, volet latéral, roman graphique, fenêtres).
- **Roman graphique au clavier** (v9.60.0, AUD-05-010/011) : chaque vignette de page a un bouton de sélection nommé (« Page 3 sur 8 », page affichée signalée) ; Alt+↑ / Alt+↓ déplacent la page et le focus la suit ; les boutons monter/descendre apparaissent aussi au survol et au focus (plus seulement au tactile) ; le texte alternatif saisi pour une image est appliqué au rendu et l'EPUB décrit chaque page (alts des images + texte des bulles).
- **États, annonces et structure** (v9.59.0, AUD-05-005/012/006) : l'état choisi des sélecteurs de réglages (thème, palette, police, taille, vues) est exposé par `aria-pressed` / `aria-checked` (recopie centrale de `.active`) ; nombre de résultats de recherche et état de synchro en `role="status"` ; un titre de niveau 1 par écran (connexion, bibliothèque, éditeur, roman graphique), des titres de section dans l'éditeur et un lien « Aller au contenu » en tête de page (Tab depuis le haut).
- **Fenêtres accessibles** (v9.58.0, AUD-05-003/004/016) : un gestionnaire central (`notifications.js`) rend le focus au déclencheur à la fermeture de chaque fenêtre modale et rend le reste de la page inerte tant qu'elle est ouverte ; les 3 fenêtres sans nom (connexion, recherche, Focus) en ont un ; les messages temporaires se mettent aussi en pause au focus clavier.
- **Champs de formulaire accessibles** (v9.57.0, AUD-05-001/002) : chaque champ a un nom accessible (`label for` ou `aria-label`) sur les écrans de connexion, de création/récupération de profil et dans tous les panneaux ; `lot34-formulaires-accessibles.test.js` échoue si un champ perd son nom (placeholder et title ne comptent pas).
- **États, impression et contraste** (v9.56.0) : états vides accompagnés (icône, titre, phrase d'aide) dans Univers, chronologie, corbeilles, versions et historiques ; pastilles d'état par jetons de rôle ET par forme (chapitre : anneau / demi-disque / disque plein ; synchro : rond / losange / carré), lisibles sans la couleur ; impression propre (Ctrl+P : seul le texte du chapitre, ou tout le manuscrit en mode Lecture, noir sur blanc en Literata) ; mode contraste forcé de Windows et préférence « contraste renforcé » pris en charge ; un test interdit toute nouvelle teinte d'état en dur. Limite : rendu non vérifié sur iOS / Android réels.
- **Composition et modules** (v9.55.0) : barre d'outils, titre, notes et texte alignés sur la même colonne ; roman graphique au même langage d'état que le reste (accent unique, cibles agrandies) ; étagère aux couleurs du thème (chêne en clair et papier, bleu nuit en sombre) dont les dos s'élargissent pour afficher le titre ; rappel de sauvegarde GitHub en pastille discrète, affiché après 7 jours d'usage et masqué sur téléphone ; modes Focus et Lecture qui suivent le thème et la largeur de colonne.
- **Typographie et mouvement** (v9.54.0) : polices embarquées (Literata pour l'écriture, Inter pour l'interface, OFL, sous-ensemble latin, ~150 Ko, précachées hors-ligne) — « Literata » remplace Palatino comme police d'écriture par défaut (bascule unique, Palatino reste au choix) ; échelle de 9 tailles, 3 poids (400 / 500 / 600) et 4 interlignes, aucune valeur libre ; fenêtres modales et volet latéral à entrée animée (une courbe, trois durées) ; changement de thème sans état intermédiaire (v9.54.1 : filet de sécurité si l'onglet est en arrière-plan).
- **Faux conflits et envois fantômes corrigés** (v9.53.2) : le thème, la palette et la police sont propres à chaque appareil mais étaient réécrits dans le manuscrit à chaque ouverture ; ils comptaient comme « modifié ici » et deux appareils aux préférences différentes se déclaraient mutuellement en conflit sans que personne ait écrit. Ils sortent de l'empreinte « cœur » (comme l'historique, la position et les statistiques). Un envoi différé programmé avant l'adoption d'une version distante est annulé (il repartait avec l'ancienne copie et écrasait la version adoptée), et « En attente d'envoi » ne compte plus les clés déjà adoptées ni celles en pause de conflit. **Mettre à jour tous les appareils** : pendant la transition, un manuscrit écrit par une ancienne et une nouvelle version peut encore signaler un conflit par prudence.
- **Marque et thèmes** (v9.53.0) : palette par défaut « Marine & Or » (couleurs du logo ; l'ancienne « Rouge & Violet » reste au choix et bascule une seule fois pour les profils qui l'avaient par défaut) ; logo et nom « Plume » dans l'en-tête de l'éditeur ; thème clair ivoire chaud (plus de dégradé bleu) ; surfaces à trois niveaux (fond < cartes < menus et fenêtres) pour les trois thèmes ; couleur de thème du navigateur qui suit le thème ; code de récupération en blocs de 4 ; logo vectoriel `icons/plume.svg` (les PNG d'installation sont inchangés).
- **Icônes vectorielles, suite** (v9.52.0) : les gabarits générés en JavaScript (onglets du volet sans chevron, bibliothèque, roman graphique, connexion, assistant IA, chronologie, pastilles de couverture…) utilisent `icon('nom')` ; les messages, titres de visites guidées et noms de plugins perdent leur emoji ; chaque message temporaire porte une icône selon son type (succès / erreur / information). Un test échoue si un emoji réapparaît dans `js/*.js`.
- **Icônes vectorielles** (v9.51.0, 1re partie) : les emojis de l'interface statique (`index.html` : onglets du volet, barre d'outils, panneaux, bibliothèque, pied de page) sont remplacés par un sprite d'icônes à trait fin (`lucide-static`, licence ISC, version figée) qui suit le thème, la palette et la couleur des boutons ; helper `icon('nom')` dans `js/icons.js` ; le sprite se régénère par `node scripts/build-icons.cjs`. Suite (gabarits JS, visites guidées, messages) en v9.52.0.
- **Jetons, rôles et boutons** (v9.50.0) : échelles uniques (3 rayons + pastille, 4 niveaux d'ombre, 1 voile de modale, 3 durées) ; couleurs par rôle (`--danger-solid`, `--title`…) ; titres en or profond (clair/papier) ou or clair (sombre), l'accent de la palette ne désignant plus que l'action ; boutons à variantes `btn-secondary` / `btn-ghost` / `btn-danger` / `btn-warn` (plus aucune couleur de fond posée à la main), barre d'outils neutre, état actif en fond teinté ; anneau de focus clavier, sélection, barres de défilement et `color-scheme` aux couleurs du thème ; 14 classes utilitaires qui n'avaient jamais été définies le sont enfin.
- **Corrections graphiques** (v9.49.0) : vue Fiches (fond crème conservé, seul le liseré indique le statut) ; palettes d'accent et couvertures de manuscrit à contraste vérifié par test (≥ 4,5:1 avec le texte blanc, texte d'accent adapté au thème) ; bouton « Bibliothèque » mobile au style de l'application.
- **Apparence, bibliothèque et liens** (v9.48.0) : thème, palette et police d'écriture sont des **préférences du profil, par appareil** (appliquées dès la connexion, réglage clair/sombre du système par défaut, non synchronisées) ; en-tête de la bibliothèque réduit à Système · Compte ▾ · Aide ▾ ; roman graphique : libellés sur les icônes, un seul bouton « Exporter ▾ » ; liens entre fiches avec **relation nommée** (« frère de »), affichée dans le graphe.

## Technique, performances, sécurité

- **Budgets de performance** (v9.79.0, AUD-07-019) : `npm test` (donc la CI) échoue si le premier chargement dépasse 1 330 Ko décodés / 340 Ko Brotli, si un manuscrit de 150 000 mots avec historique dépasse 15 Mio chiffrés, si une écriture de synchronisation fait plus de 12 requêtes D1 ou dépend du volume stocké, ou si la chaîne de sauvegarde dépasse 400 ms ; le tableau des budgets et la façon de les relever sont dans `docs/DECISIONS.md`.
- **Images dans R2** (v9.78.0, AUD-07-014) : les nouvelles images chiffrées du roman graphique sont stockées dans un bucket R2 PRIVÉ (`plume-images`, liaison `IMAGES` du Worker de synchro) ; D1 ne garde que la fiche et les compteurs. Budgets : 5 Go au total (la moitié du palier gratuit de R2) et 2 Go par profil, indépendants des quotas du texte (qui restent en D1). Les images déjà en D1 y restent (lisibles, comptées comme avant) jusqu'à leur suppression. Effacer un profil efface aussi ses images dans R2. Le Worker garde le comportement d'avant (images dans D1, budget de 350 Mo) s'il n'a pas la liaison R2. Le chiffrement est inchangé : R2 ne reçoit que du contenu déjà chiffré.
- **Mémoire du roman graphique** (v9.77.0, AUD-07-013) : le cache d'images déchiffrées est borné à 80 Mo (les moins récemment utilisées sont libérées, rechargées à la demande) ; les canvas de chaque page exportée sont libérés ; un export PDF est découpé en plusieurs fichiers (`…-partie-2-sur-4.pdf`, environ 30 pages au plus par fichier en 300 dpi, davantage à résolution plus basse) et un export ZIP en archives de 40 pages au plus, chacune enregistrée dès qu'elle est prête : un album court reste un seul fichier. Le navigateur peut demander l'autorisation de télécharger plusieurs fichiers. L'export EPUB et l'export DOCX du roman graphique ne sont pas découpés (un livre = un fichier) : leur mémoire reste proportionnelle au nombre de pages.
- **Chargement et hors ligne** (v9.76.0, AUD-07-004/005/006) : d3, Chart.js, JSZip, jsPDF, html2canvas et mammoth ne sont plus chargés au démarrage (64 % des octets du premier chargement) mais à la première utilisation (`ensureLib`, table `VENDOR_LIBS` dans `schema.js`) ; ils restent précachés, donc disponibles hors ligne ; le graphique de tension apparaît quelques dizaines de millisecondes après l'ouverture d'un manuscrit, le temps de charger Chart.js. Les fichiers de `vendor/` sont servis avec `Cache-Control: immutable` et par le service worker sans revalidation (leur nom porte la version). Le précache du service worker est tolérant : un fichier en échec n'empêche plus les autres, la liste des manquants est affichée dans Système (« Hors ligne : prêt / incomplet ») et retentée au retour du réseau.
- **Coût de la frappe et de l'enregistrement** (v9.75.0, AUD-07-002/003) : le nombre de mots est mis en cache par chapitre (`chapterWordCount`, `chaptersTotalWords`, `schema.js`) : une frappe ne recompte que le chapitre modifié (0,1 ms au lieu de 7 à 18 ms pour 150 000 à 400 000 mots, mesuré dans Chrome 152) ; la conversion base64 de l'enveloppe chiffrée utilise `Uint8Array.toBase64` / `fromBase64` quand le navigateur les offre (chaîne produite identique à l'ancien chemin, qui reste en repli) : enveloppe de 150 000 mots en 10 ms au lieu de 24 ms, de 400 000 mots en 26 ms au lieu de 67 ms. Un chapitre de 50 000 mots coûte environ 1 ms par frappe : aucun correctif nécessaire.
- **Quotas du serveur et relais IA** (v9.74.0, AUD-07-007/015) : l'occupation (octets, nombre de clés par profil, images) est tenue par des compteurs mis à jour dans la transaction de chaque écriture (table `sync_totals`) au lieu d'un balayage de tous les morceaux ; un compteur ne peut jamais refuser seul (recomptage avant tout 507) ; la migration est automatique à la première requête après le déploiement. Le relais IA plafonne les appels à 200 par profil et par jour (variable `AI_DAILY_LIMIT`, compteur dans D1, ignoré s'il est indisponible), coupe un fournisseur qui ne répond pas en 25 s (504) et retente UNE fois après 2 s sur 429/503 ; un appel refusé par le fournisseur ne compte pas.
- **Écritures évitées** (v9.73.0, AUD-07-009/010) : l'index de la bibliothèque (date de modification, nombre de mots et de chapitres) n'est plus réécrit à chaque enregistrement du texte : il l'est à l'ouverture, tout de suite si le titre/l'objectif/la vignette changent, au plus toutes les 5 minutes d'écriture et à la sortie (retour à la bibliothèque, déconnexion, masquage ou fermeture de la page) ; un plantage brutal peut laisser la date ou le nombre de mots en retard jusqu'à la prochaine ouverture. La sauvegarde GitHub automatique n'envoie plus un manuscrit identique à celui de la dernière sauvegarde réussie (le bouton manuel envoie toujours) et la date de dernière sauvegarde est propre à l'appareil (plus dans l'index synchronisé).
- **Fiabilité des échanges réseau** (v9.72.0, AUD-07-011/012/020) : le rafraîchissement de fond d'un manuscrit déjà présent en local annonce la version connue et le serveur répond 304 sans corps si rien n'a changé (au lieu de renvoyer tout le manuscrit) ; le délai d'un envoi est de 30 s + 10 s par Mo (plus de 30 s fixes) ; la lecture du corps des réponses de synchro (manuscrits, images) a elle aussi un délai maximal (40 s, 120 s pour une image). Les flux de l'IA ne sont pas bornés. Pas d'envoi par morceaux reprenables : un envoi interrompu repart de zéro.
- **Poids d'un manuscrit et synchronisation** (v9.71.0, AUD-07-001) : l'historique des versions voyage dans le manuscrit ; les copies AUTOMATIQUES d'un chapitre (ou d'une page de roman graphique) sont plafonnées à 2 Mo au total, et celles de l'ENSEMBLE d'un manuscrit à 8 Mo de texte (v9.79.0 : sans ce plafond, un roman de 150 000 mots dont les 60 chapitres ont 20 copies dépassait la limite d'envoi) ; les plus anciennes tombent d'abord, la plus récente de chaque chapitre et toutes les copies manuelles sont gardées. Le serveur refuse un envoi de plus de 20 Mio : au-delà de 19 Mio le client n'envoie plus rien et affiche un message fixe « trop volumineux pour la synchronisation » (une fois par manuscrit et par session) ; le manuscrit reste enregistré sur l'appareil. Si un manuscrit s'approchait vraiment de cette limite, la sortie de l'historique du document (table locale non synchronisée) est prévue — voir `docs/DECISIONS.md`.
- **Détection** (v9.70.0) : une sonde `/health` publique, les erreurs JavaScript du navigateur signalées au serveur (synchronisation activée seulement, sans contenu), une alerte quotidienne de quota D1 (courriel GitHub à 80 %) et une sauvegarde chiffrée de la base à lancer à la main (`scripts/sauvegarder-d1.cjs`, dossier hors dépôt) : voir `docs/EXPLOITATION.md` §13. Aucune supervision externe n'est branchée tant que le propriétaire n'a pas créé le moniteur (UptimeRobot).
- **Surveillance** (v9.69.0) : le serveur de synchro tient un registre des événements de sécurité (30 jours, sans IP ni contenu) à consulter avec `node scripts/evenements-securite.cjs` ; il n'envoie **aucune alerte** automatique. Les bibliothèques de `vendor/` sont protégées par des empreintes (`vendor/SHA256SUMS`, test et CI).
- **Vie privée** (v9.68.0) : l'IA (Google Gemini), le correcteur (LanguageTool) et la dictée vocale ne partent qu'avec l'accord du profil (écran Accepter / Refuser, réglable dans Mon profil) ; une page « Politique de confidentialité » est dans l'aide. Les titres des manuscrits, leurs nombres de mots et dates, les prénoms des profils et la question de sécurité ne sont **pas chiffrés** sur le serveur (chiffrement des titres étudié puis annulé, `docs/BILAN-AUDIT-06.md`).
- **Imports** (v9.67.0) : un .docx/.odt est refusé au-delà de 300 Mo (ou 3 Go une fois décompressé), une bibliothèque JSON au-delà de 900 Mo (au-delà de ≈ 500 Mo, le navigateur peut échouer à la lire de lui-même) ; message avec la taille et un conseil.
- **Session en clair** : « Rester connecté » garde la clé de données dans le navigateur de l'appareil (risque assumé, `docs/DECISIONS.md` n°37).
- **Langue d'un passage** : l'indication `lang` est conservée dans le manuscrit, le mode Lecture et l'export EPUB, **pas** dans l'export DOCX/ODT/PDF ; elle ne s'applique qu'à l'intérieur d'un seul paragraphe.

## Lignes remplacées lors de la réécriture du README (22/12/2026), dont certaines périmées

> > décrit la **v10.6.0**. Ancien README (historique des versions jusqu'à la v9.1.1) : [`docs/HISTORIQUE.md`](docs/HISTORIQUE.md).
> | [`docs/BILAN-AUDIT-01.md`](docs/BILAN-AUDIT-01.md) | Bilan de remédiation de l'audit technique d'octobre 2026 (28 constats) |
> | [`docs/BILAN-AUDIT-02.md`](docs/BILAN-AUDIT-02.md) | Bilan de remédiation de l'audit fonctionnel d'octobre 2026 (22 constats, v9.33.0 → v9.39.0) |
> | [`docs/BILAN-AUDIT-04.md`](docs/BILAN-AUDIT-04.md) | Suivi de remédiation de l'audit graphique / direction artistique d'octobre 2026 (30 constats, en cours) |
> | [`docs/BILAN-AUDIT-07.md`](docs/BILAN-AUDIT-07.md) | Suivi de remédiation de l'audit performances / scalabilité / résilience d'octobre 2026 (22 constats, en cours) |
> | [`docs/BILAN-AUDIT-03.md`](docs/BILAN-AUDIT-03.md) | Bilan de remédiation de l'audit ergonomique (UX) d'octobre 2026 (36 constats, v9.41.0 → v9.48.0) |
> | [`docs/HISTORIQUE.md`](docs/HISTORIQUE.md) | Ancien README : historique et incidents jusqu'en juillet 2026 |
> - **Roman graphique** : pages libres (images + texte), gabarits, cadrage, calques, corbeille de pages, exports.
>   budget 350 Mo). Voir `docs/DECISIONS.md`.
> npm test            # Vitest : ~1190 tests (client, Workers sur une vraie base SQLite, intégration à deux appareils)
> npm run e2e         # 17 parcours dans un vrai Chromium (ouverture d'un manuscrit, fenêtres, téléphone 375 px, roman graphique, axe-core) ; première fois : npx playwright install chromium
> - **Accessibilité** : audit AUD-05 traité de bout en bout (voir `docs/BILAN-AUDIT-05.md`) ; aucun test avec un lecteur d'écran réel n'a été fait (NVDA, VoiceOver, TalkBack) — à réaliser par une personne qui l'utilise au quotidien.
> - Le quota d'écritures de la base D1 gratuite (100 000 lignes/jour) est **partagé par tout le compte Cloudflare** ;
>   la limite de la base est de 500 Mo (dont 350 Mo réservés aux images). Un manuscrit à la corbeille garde sa place
>   30 jours. Voir `docs/EXPLOITATION.md`.
> - Une suppression **définitive** (fin des 30 jours ou « Définitif ») est propagée à tous les appareils et efface le
>   contenu chiffré du serveur ; la seule trace récupérable est la sauvegarde de 7 jours de la base D1 (Time Travel).
> - **Un profil supprimé** disparaît de tous les appareils et ses données sont **effacées du serveur** (v9.68.0 : opération dédiée, réservée à l'administrateur, vérifiée par le Worker) ; la sauvegarde du serveur (Time Travel) les garde 7 jours puis elles disparaissent. Hors ligne, l'effacement est retenté à la connexion suivante de l'administrateur.
> - Le contrôle d'incohérences « tout le roman » compare des faits extraits chapitre par chapitre ; sur un roman très long, la
>   comparaison se fait par groupes de chapitres consécutifs et une contradiction entre deux groupes peut échapper (signalé à l'écran).
> - La date d'une chronologie est un texte libre : le tri automatique se fait selon l'ordre des chapitres, pas selon la date.
> - **Dépendances** : les bibliothèques servies par le site sont dans `vendor/` (Dependabot ne les propose plus (config du 06/10/2026 : mensuel, outils de test et actions regroupés) : les mettre à jour à la main une fois par trimestre — `npm outdated`, `npm audit`, notes de version —, méthode dans `vendor/LISEZMOI.md` . Les alertes de sécurité Dependabot sont activées sur le dépôt (depuis le 06/10/2026 ; une alerte ouverte sur `sprintf-js`, voir `vendor/LISEZMOI.md`) ; les mises à jour de sécurité automatiques restent désactivées). `docx` est en 9.8.1 depuis la v9.40.0 et **n'est chargé qu'à la première demande d'export DOCX** (1,2 Mo : il alourdissait chaque démarrage ; il reste précaché par le service worker, donc l'export marche hors ligne). `npm audit` signale 3 alertes modérées sur `mammoth` (outil en ligne de commande, absent du fichier servi) : sans effet sur le site (alerte fermée sur GitHub le 06/10/2026).
> - Un appareil **dont la session est restaurée sans mot de passe** n'a pas la clé des données : il ne peut pas comparer les empreintes, donc traite toute divergence avec prudence (conflit signalé). Ouvrir un manuscrit avant la première synchro réussie peut ainsi le marquer « modifié ici ».
> - Pas de test automatisé en navigateur réel : les parcours complets sont vérifiés à la main sur copie locale.
