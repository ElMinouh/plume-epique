'use strict';
// ═══════════════════════════════════════════════════════
// EXPORTS DU ROMAN GRAPHIQUE — PDF impression, ZIP d'images, DOCX, EPUB, ODT
// v10.1.0 (AUD-12 DEC-005) : extrait de js/graphicnovel.js, qui dépassait 140 Ko.
// Module ESM chargé à la demande (premier clic sur « Exporter », voir
// ensureGnExport dans graphicnovel.js), comme js/odf-loader.js : aucun import,
// il lit les globals de l'app (db, toast, icon, ensureLib, gnRenderCanvas…) et
// n'expose que deux points d'entrée dans window.GN_EXPORT.
// ═══════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────
// EXPORT PDF QUALITÉ IMPRESSION
// Choix validés avec l'utilisateur (AskUserQuestion) : format 20×25 cm
// (ratio 4:5, identique à l'éditeur), 300 DPI, fond perdu 3 mm.
//
// Principe : plutôt que de reconstruire le rendu en vectoriel avec jsPDF
// (police par police, forme de cadre par forme de cadre, rotation par
// rotation — bien trop de rendu spécifique à dupliquer fidèlement), on
// capture chaque page telle qu'affichée réellement dans l'éditeur
// (html2canvas), à haute résolution. gnRenderCanvas(true) produit un
// rendu "propre" (sans poignées ni grille) de la page active ; le fond
// perdu est simulé par un léger agrandissement centré de cette capture
// (tout élément touchant un bord de page se prolonge donc naturellement
// dans la marge de massicotage, sans bande blanche).
// ─────────────────────────────────────────────────────────
const GN_PDF_BLEED_MM = 3;                  // fond perdu standard imprimeur
const GN_PDF_DPI = 300;                     // qualité impression professionnelle
// Largeur CSS de référence de .gn-page-canvas (voir css/style.css,
// width:min(440px,90%)) — sert à calculer le facteur d'agrandissement
// (html2canvas scale) pour atteindre la résolution cible.
const GN_EDITOR_REF_PX = 440;

// Choix avant export (Lot 2, audit #8). Tous les formats gardent le ratio
// 4:5 de l'éditeur (aspect-ratio fixe en CSS) — changer ce ratio demanderait
// de repenser toute la mise en page de l'éditeur, hors scope ici. DPI et
// fond perdu, eux, n'ont pas cette contrainte.
const GN_PRINT_FORMATS = [
  { key: 'compact',  label: '16 '+icon('x')+' 20 cm (compact)',     w: 160, h: 200 },
  { key: 'standard', label: '20 '+icon('x')+' 25 cm (standard)',    w: 200, h: 250 },
  { key: 'grand',    label: '24 '+icon('x')+' 30 cm (grand format)', w: 240, h: 300 }
];
const GN_PRINT_DPIS = [
  { key: 150, label: '150 DPI (aperçu rapide)' },
  { key: 300, label: '300 DPI (qualité impression)' }
];
const GN_PRINT_BLEEDS = [
  { key: 0, label: 'Aucun (0 mm)' },
  { key: 3, label: 'Standard imprimeur (3 mm)' },
  { key: 5, label: 'Renforcé (5 mm)' }
];


function gnMmToPx(mm, dpi) { return Math.round(mm / 25.4 * (dpi || GN_PDF_DPI)); }

// Attend que toutes les images <img> de la page à exporter soient
// effectivement décodées avant la capture — sans ça, html2canvas peut
// photographier une image encore vide sur un premier rendu.
function gnWaitImagesReady(container) {
  const imgs = Array.from(container.querySelectorAll('img'));
  return Promise.all(imgs.map(img => {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise(res => { img.addEventListener('load', res, { once:true }); img.addEventListener('error', res, { once:true }); });
  }));
}

// Petite fenêtre de progression pendant l'export (peut prendre plusieurs
// secondes par page en haute résolution) — réutilise le style des modales
// existantes (.gn-modal-overlay/.gn-modal) et de l'indicateur "IA en train
// d'écrire" (.ai-loader/.ai-dot) pour rester cohérent visuellement.
function gnExportProgress(show, label, onCancel) {
  let el = document.getElementById('gn-export-modal');
  if (!show) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'gn-export-modal';
    el.className = 'gn-modal-overlay';
    // "text-align:center" en classe CSS (.gn-modal-center), jamais en
    // style="" — bug CSP découvert et corrigé au passage (Lot 2), même
    // règle style-src que le reste du module (voir v9.10.1).
    el.innerHTML = `<div class="gn-modal gn-modal-center">
      <h3>Génération du PDF</h3>
      <div class="ai-loader"><span class="ai-dot"></span><span class="ai-dot"></span><span class="ai-dot"></span></div>
      <p class="gn-modal-sub" id="gn-export-label"></p>
      <button class="action-btn btn-secondary" id="gn-export-cancel-btn" type="button" title="Interrompt l'export en cours, aucun fichier ne sera généré">Annuler</button>
    </div>`;
    document.body.appendChild(el);
  }
  document.getElementById('gn-export-label').textContent = label || '';
  const cancelBtn = document.getElementById('gn-export-cancel-btn');
  if (cancelBtn) cancelBtn.onclick = onCancel || null; // onclick plutôt qu'addEventListener : évite d'empiler un écouteur par page pendant l'export.
}

let _gnExportCancelled = false;

// opts (Lot 2, audit #8) : { trimW, trimH, dpi, bleedMm } — voir
// gnOpenExportOptionsModal(). Retombe sur les constantes par défaut
// (format standard 20×25cm/300 DPI/3mm) si appelée sans argument.
async function gnExportGraphicNovelPDF(opts) {
  const [h2cOk, pdfOk] = await Promise.all([ensureLib('html2canvas'), ensureLib('jspdf')]); // v9.76.0 : chargées à la demande
  if (!h2cOk || !pdfOk) {
    toast('Les librairies d\'export PDF n\'ont pas pu se charger (connexion hors-ligne ?).', 'error');
    return;
  }
  const pages = db.pages || [];
  if (!pages.length) { toast('Aucune page à exporter.', 'error'); return; }
  const trimMmW = (opts && opts.trimW) || GN_PDF_TRIM_MM.w;
  const trimMmH = (opts && opts.trimH) || GN_PDF_TRIM_MM.h;
  const dpi = (opts && opts.dpi) || GN_PDF_DPI;
  const bleedMm = (opts && opts.bleedMm != null) ? opts.bleedMm : GN_PDF_BLEED_MM;
  const btn = document.getElementById('gn-export-btn');
  if (btn) btn.disabled = true;
  const savedPage = _gnActivePage, savedSel = _gnSelectedElId, savedPan = _gnPanMode;
  _gnSelectedElId = null; _gnPanMode = false;
  const pageEl = document.getElementById('gn-canvas');
  pageEl.classList.add('gn-export-mode');
  pageEl.style.width = GN_EDITOR_REF_PX + 'px';
  _gnExportCancelled = false;
  const cancelHandler = () => { _gnExportCancelled = true; gnExportProgress(true, 'Annulation…'); };
  gnExportProgress(true, 'Préparation…', cancelHandler);
  try {
    const trimWpx = gnMmToPx(trimMmW, dpi), trimHpx = gnMmToPx(trimMmH, dpi);
    const bleedPx = gnMmToPx(bleedMm, dpi);
    const fullWpx = trimWpx + bleedPx * 2, fullHpx = trimHpx + bleedPx * 2;
    const fullWmm = trimMmW + bleedMm * 2, fullHmm = trimMmH + bleedMm * 2;
    const scale = trimWpx / GN_EDITOR_REF_PX;
    const { jsPDF } = window.jspdf;
    const newPdf = () => new jsPDF({ unit:'mm', format:[fullWmm, fullHmm], orientation:'portrait', compress:true });
    const perPart = gnPdfPagesPerPart(fullWpx, fullHpx);
    const parts = Math.ceil(pages.length / perPart);
    const baseName = (db.title || 'roman-graphique').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'roman-graphique';
    let pdf = newPdf(), inPart = 0, part = 1, savedParts = 0;
    const savePart = () => { pdf.save(baseName + gnPartSuffix(part, parts) + '.pdf'); savedParts++; };
    let cancelled = false;
    for (let i = 0; i < pages.length; i++) {
      if (_gnExportCancelled) { cancelled = true; break; }
      if (inPart === perPart) { savePart(); part++; pdf = newPdf(); inPart = 0; } // partie pleine : enregistrée puis libérée
      gnExportProgress(true, `Page ${i + 1} / ${pages.length}…`, cancelHandler);
      _gnActivePage = i;
      await gnRenderCanvas(true);
      await gnWaitImagesReady(pageEl);
      // Laisse le navigateur peindre le rendu avant de le capturer.
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (_gnExportCancelled) { cancelled = true; break; }
      const trimCanvas = await html2canvas(pageEl, {
        scale, backgroundColor: getComputedStyle(pageEl).backgroundColor || '#f4ecd8', useCORS:true, logging:false
      });
      // Fond perdu : léger agrandissement centré de la page capturée — tout
      // élément touchant un bord se prolonge donc dans la marge de
      // massicotage au lieu de laisser une bande blanche.
      const bleedCanvas = document.createElement('canvas');
      bleedCanvas.width = fullWpx; bleedCanvas.height = fullHpx;
      const ctx = bleedCanvas.getContext('2d');
      const bScale = fullWpx / trimCanvas.width;
      const dw = trimCanvas.width * bScale, dh = trimCanvas.height * bScale;
      ctx.drawImage(trimCanvas, (fullWpx - dw) / 2, (fullHpx - dh) / 2, dw, dh);
      const jpeg = bleedCanvas.toDataURL('image/jpeg', 0.92);
      gnFreeCanvas(trimCanvas); gnFreeCanvas(bleedCanvas); // v9.77.0 : plus aucun canvas de page gardé en mémoire
      if (inPart > 0) pdf.addPage([fullWmm, fullHmm], 'portrait');
      pdf.addImage(jpeg, 'JPEG', 0, 0, fullWmm, fullHmm, undefined, 'FAST');
      inPart++;
    }
    if (cancelled) {
      toast(savedParts ? 'Export annulé : ' + savedParts + ' fichier' + (savedParts > 1 ? 's' : '') + ' déjà enregistré' + (savedParts > 1 ? 's' : '') + '.' : 'Export annulé.');
    } else {
      if (inPart > 0) savePart();
      toast('PDF qualité impression généré (' + pages.length + ' page' + (pages.length > 1 ? 's' : '') + (parts > 1 ? ', en ' + parts + ' fichiers : ' + perPart + ' pages au plus par fichier pour ménager la mémoire de l\'appareil' : '') + ').', 'success');
    }
  } catch (e) {
    console.error('Échec export PDF (roman graphique) :', e);
    toastError("L'export PDF", e);
  } finally {
    pageEl.classList.remove('gn-export-mode');
    pageEl.style.width = '';
    _gnActivePage = savedPage; _gnSelectedElId = savedSel; _gnPanMode = savedPan;
    await gnRenderCanvas();
    gnRenderPagesSidebar();
    gnExportProgress(false);
    if (btn) btn.disabled = false;
  }
}

// Boîte de dialogue avant export (Lot 2, audit #8) : format/DPI/fond perdu
// choisis ici plutôt que figés en constantes. Valeurs par défaut = anciennes
// constantes, donc "Générer" sans rien changer reproduit exactement le
// comportement d'avant.
function gnOpenExportOptionsModalImpl() {
  gnCloseExportOptionsModal();
  const overlay = document.createElement('div');
  overlay.id = 'gn-export-opts-overlay';
  overlay.className = 'gn-modal-overlay';
  overlay.innerHTML = `
    <div class="gn-modal" role="dialog" aria-modal="true" aria-label="Options d'export PDF">
      <h3>Export PDF qualité impression</h3>
      <p class="gn-modal-sub">Choisis le format et la qualité avant de générer le fichier.</p>
      <div class="gn-export-opts">
        <label class="gn-side-label" for="gn-export-format">Format</label>
        <select id="gn-export-format" title="Le ratio 4:5 de l'éditeur est conservé pour tous les formats — seule la taille change">
          ${GN_PRINT_FORMATS.map(f => `<option value="${f.key}"${f.key==='standard'?' selected':''}>${f.label}</option>`).join('')}
        </select>
        <label class="gn-side-label" for="gn-export-dpi">Résolution</label>
        <select id="gn-export-dpi" title="300 DPI recommandé pour l'impression, 150 DPI pour un aperçu rapide">
          ${GN_PRINT_DPIS.map(d => `<option value="${d.key}"${d.key===300?' selected':''}>${d.label}</option>`).join('')}
        </select>
        <label class="gn-side-label" for="gn-export-bleed">Fond perdu</label>
        <select id="gn-export-bleed" title="Marge supplémentaire massicotée par l'imprimeur — 3 mm est le standard, à confirmer avec votre imprimeur">
          ${GN_PRINT_BLEEDS.map(b => `<option value="${b.key}"${b.key===3?' selected':''}>${b.label}</option>`).join('')}
        </select>
      </div>
      <div class="gn-modal-actions">
        <button class="action-btn btn-secondary" id="gn-export-opts-cancel" type="button">Annuler</button>
        <button class="action-btn" id="gn-export-opts-go" type="button">Générer le PDF</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.getElementById('gn-export-opts-cancel').addEventListener('click', gnCloseExportOptionsModal);
  overlay.addEventListener('click', e => { if (e.target === overlay) gnCloseExportOptionsModal(); });
  document.getElementById('gn-export-opts-go').addEventListener('click', () => {
    const formatKey = document.getElementById('gn-export-format').value;
    const format = GN_PRINT_FORMATS.find(f => f.key === formatKey) || GN_PRINT_FORMATS[1];
    const dpi = Number(document.getElementById('gn-export-dpi').value) || GN_PDF_DPI;
    const bleedMm = Number(document.getElementById('gn-export-bleed').value);
    gnCloseExportOptionsModal();
    gnExportGraphicNovelPDF({ trimW: format.w, trimH: format.h, dpi, bleedMm });
  });
  gnWireModalA11y(overlay, gnCloseExportOptionsModal);
}
function gnCloseExportOptionsModal() {
  const el = document.getElementById('gn-export-opts-overlay');
  if (el) { gnCleanupModalA11y(el); el.remove(); }
}

// ─────────────────────────────────────────────────────────
// EXPORT "LIVRE" — ZIP / DOCX / EPUB / ODT (Lot 7, audit #24)
// Différent du PDF ci-dessus : pas de fond perdu ni de DPI impression, juste
// une capture propre de chaque page à une résolution raisonnable pour un
// usage écran/partage. gnExportPagesToCanvases() factorise la seule partie
// commune aux 4 formats (parcours des pages, capture html2canvas, état de
// progression/annulation) — le PDF, déjà testé et livré, n'est pas touché.
// ─────────────────────────────────────────────────────────
const GN_BOOK_EXPORT_WIDTH_PX = 1800;
// v9.77.0 (audit AUD-07-013) — EXPORTS EN PARTIES. Le PDF accumulait TOUTES les pages (JPEG en base64 dans jsPDF) et le ZIP
// tous les fichiers avant d'écrire quoi que ce soit : un album de 100 pages en 300 dpi demandait plusieurs centaines de Mo
// au pic, ce qu'un téléphone ou une tablette ne tolère pas (onglet rechargé en pleine génération, sans message). Au-delà
// d'un budget de mémoire, l'export est découpé en plusieurs fichiers (« …-partie-2-sur-4.pdf »), chacun enregistré dès
// qu'il est prêt puis libéré. Un album court reste un seul fichier, comme avant. Les canvas de chaque page sont aussi
// libérés (taille ramenée à zéro) dès qu'ils ont servi.
const GN_PDF_PART_BUDGET_BYTES = 120 * 1000 * 1000; // mémoire visée par fichier PDF
const GN_PDF_BYTES_PER_PX = 0.5;                    // estimation prudente d'un JPEG qualité 0,92 d'une page illustrée
const GN_ZIP_PAGES_PER_PART = 40;                   // pages JPEG (1 800 px, qualité 0,9 : ≈ 1 Mo chacune) par archive
function gnPdfPagesPerPart(fullWpx, fullHpx) {
  const par = Math.floor(GN_PDF_PART_BUDGET_BYTES / Math.max(1, fullWpx * fullHpx * GN_PDF_BYTES_PER_PX));
  return Math.max(5, Math.min(200, par));
}
function gnPartSuffix(part, parts) { return parts > 1 ? '-partie-' + part + '-sur-' + parts : ''; }
function gnFreeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }

function gnExportFilename() {
  return (db.title || 'roman-graphique').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'roman-graphique';
}

// onPage(canvas, index, total) appelé pour chaque page dans l'ordre.
// Renvoie false (et laisse le fichier non généré par l'appelant) si l'export
// a été annulé ou si les pages/librairies nécessaires manquent.
async function gnExportPagesToCanvases(onPage) {
  if (!(await ensureLib('html2canvas'))) { toast('La bibliothèque de capture n\'a pas pu se charger (connexion hors-ligne ?).', 'error'); return false; }
  const pages = db.pages || [];
  if (!pages.length) { toast('Aucune page à exporter.', 'error'); return false; }
  const pageEl = document.getElementById('gn-canvas');
  const savedPage = _gnActivePage, savedSel = _gnSelectedElId, savedPan = _gnPanMode;
  _gnSelectedElId = null; _gnPanMode = false;
  pageEl.classList.add('gn-export-mode');
  pageEl.style.width = GN_EDITOR_REF_PX + 'px';
  _gnExportCancelled = false;
  const cancelHandler = () => { _gnExportCancelled = true; gnExportProgress(true, 'Annulation…'); };
  gnExportProgress(true, 'Préparation…', cancelHandler);
  let ok = true;
  try {
    for (let i = 0; i < pages.length; i++) {
      if (_gnExportCancelled) { ok = false; break; }
      gnExportProgress(true, `Page ${i + 1} / ${pages.length}…`, cancelHandler);
      _gnActivePage = i;
      await gnRenderCanvas(true);
      await gnWaitImagesReady(pageEl);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (_gnExportCancelled) { ok = false; break; }
      const scale = GN_BOOK_EXPORT_WIDTH_PX / GN_EDITOR_REF_PX;
      const canvas = await html2canvas(pageEl, { scale, backgroundColor: getComputedStyle(pageEl).backgroundColor || '#f4ecd8', useCORS:true, logging:false });
      const cont = await onPage(canvas, i, pages.length);
      gnFreeCanvas(canvas); // v9.77.0 : la page a servi, on rend sa mémoire
      if (cont === false) { ok = false; break; }
    }
  } finally {
    pageEl.classList.remove('gn-export-mode');
    pageEl.style.width = '';
    _gnActivePage = savedPage; _gnSelectedElId = savedSel; _gnPanMode = savedPan;
    await gnRenderCanvas();
    gnRenderPagesSidebar();
    gnExportProgress(false);
  }
  return ok;
}

async function gnExportZip() {
  if (!(await ensureLib('jszip'))) { toast(EXPORT_LIB_MISSING, 'error'); return; }
  // v9.77.0 (AUD-07-013) : archives de GN_ZIP_PAGES_PER_PART pages au plus, chacune enregistrée dès qu'elle est prête.
  const total = (db.pages || []).length;
  const parts = Math.max(1, Math.ceil(total / GN_ZIP_PAGES_PER_PART));
  let zip = new JSZip(), inPart = 0, part = 1, savedParts = 0;
  const savePart = async () => {
    const zipBlob = await zip.generateAsync({ type:'blob' });
    saveAs(zipBlob, gnExportFilename() + '-images' + gnPartSuffix(part, parts) + '.zip');
    savedParts++;
  };
  try {
    const ok = await gnExportPagesToCanvases(async (canvas, i) => {
      if (inPart === GN_ZIP_PAGES_PER_PART) { await savePart(); part++; zip = new JSZip(); inPart = 0; }
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
      zip.file(`page-${String(i + 1).padStart(2, '0')}.jpg`, blob);
      inPart++;
    });
    if (!ok) { toast(savedParts ? 'Export annulé : ' + savedParts + ' archive' + (savedParts > 1 ? 's' : '') + ' déjà enregistrée' + (savedParts > 1 ? 's' : '') + '.' : 'Export annulé.'); return; }
    if (inPart > 0) await savePart();
    toast('Export ZIP généré' + (parts > 1 ? ' (' + parts + ' archives de ' + GN_ZIP_PAGES_PER_PART + ' pages au plus)' : '') + '.', 'success');
  } catch(e) {
    toastError("L'export ZIP", e);
  }
}

async function gnExportBookDocx() {
  // v9.40.0 : docx n'est plus chargé au démarrage mais à la demande (voir ensureDocx, export-format-utils.js).
  if (!(await ensureDocx())) { toast(EXPORT_LIB_MISSING, 'error'); return; }
  const { Document, Packer, Paragraph, ImageRun, PageBreak } = docx;
  const children = [];
  const ok = await gnExportPagesToCanvases(async (canvas, i, total) => {
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
    const buf = await blob.arrayBuffer();
    const w = 500, h = Math.round(w * canvas.height / canvas.width);
    children.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width: w, height: h } })] }));
    if (i < total - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
  });
  if (!ok) { toast('Export annulé.'); return; }
  try {
    const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
    saveAs(blob, gnExportFilename() + '.docx');
    toast('Export DOCX généré.', 'success');
  } catch(e) {
    toastError("L'export DOCX", e);
  }
}

// v9.60.0 (AUD-05-011) : description d'une page exportée en image (EPUB) — « Page N » + textes alternatifs des images
// et texte des bulles, dans l'ordre des éléments ; sans quoi la page est muette pour un lecteur d'écran.
function gnPageAltText(page, num) {
  const parts = (page && page.elements || []).map(el => el.type === 'image' ? (el.alt || '') : (el.content || '')).map(s => s.trim()).filter(Boolean);
  return ('Page ' + num + (parts.length ? ' : ' + parts.join(' — ') : '')).slice(0, 1000);
}
async function gnExportBookEpub() {
  if (!(await ensureLib('jszip'))) { toast(EXPORT_LIB_MISSING, 'error'); return; }
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression:'STORE' });
  zip.folder('META-INF').file('container.xml',
`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
  const oebps = zip.folder('OEBPS');
  const imagesFolder = oebps.folder('images');
  const uid = 'urn:uuid:' + genChapterId();
  const bookTitle = escapeXml(db.title || 'Mon Roman graphique — Plume');
  const manifestItems = [], spineItems = [], navPoints = [];

  const ok = await gnExportPagesToCanvases(async (canvas, i) => {
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
    const num = i + 1;
    const imgName = `page${num}.jpg`;
    imagesFolder.file(imgName, blob);
    const xfname = `page${num}.xhtml`;
    oebps.file(xfname,
`<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Page ${num}</title><style>body{margin:0;padding:0;}img{width:100%;height:auto;display:block;}</style></head>
<body><img src="images/${imgName}" alt="${escapeXml(gnPageAltText(db.pages[i], num))}"/></body>
</html>`);
    manifestItems.push(`<item id="page${num}" href="${xfname}" media-type="application/xhtml+xml"/>`);
    manifestItems.push(`<item id="img${num}" href="images/${imgName}" media-type="image/jpeg"/>`);
    spineItems.push(`<itemref idref="page${num}"/>`);
    navPoints.push(`<navPoint id="navPoint-${num}" playOrder="${num}"><navLabel><text>Page ${num}</text></navLabel><content src="${xfname}"/></navPoint>`);
  });
  if (!ok) { toast('Export annulé.'); return; }
  try {
    oebps.file('content.opf',
`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="BookId">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${bookTitle}</dc:title>
    <dc:language>fr</dc:language>
    <dc:identifier id="BookId">${uid}</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>`);
    oebps.file('toc.ncx',
`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${uid}"/></head>
  <docTitle><text>${bookTitle}</text></docTitle>
  <navMap>
    ${navPoints.join('\n    ')}
  </navMap>
</ncx>`);
    const blob = await zip.generateAsync({ type:'blob', mimeType:'application/epub+zip' });
    saveAs(blob, gnExportFilename() + '.epub');
    toast('Export EPUB généré.', 'success');
  } catch(e) {
    toastError("L'export EPUB", e);
  }
}

async function gnExportBookOdt() {
  if (!window.odfKit || !window.odfKit.htmlToOdt) { toast(EXPORT_LIB_MISSING, 'error'); return; }
  let html = `<h1>${escapeXml(db.title || 'Mon Roman graphique — Plume')}</h1>`;
  const ok = await gnExportPagesToCanvases(async canvas => {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    html += `<p><img src="${dataUrl}" style="width:100%;"/></p>`;
  });
  if (!ok) { toast('Export annulé.'); return; }
  try {
    const bytes = await window.odfKit.htmlToOdt(html, { pageFormat:'A4' });
    const blob = new Blob([bytes], { type:'application/vnd.oasis.opendocument.text' });
    saveAs(blob, gnExportFilename() + '.odt');
    toast('Export ODT généré.', 'success');
  } catch(e) {
    toastError("L'export ODT", e);
  }
}

function gnOpenBookExportModalImpl() {
  gnCloseBookExportModal();
  const overlay = document.createElement('div');
  overlay.id = 'gn-export-book-overlay';
  overlay.className = 'gn-modal-overlay';
  overlay.innerHTML = `
    <div class="gn-modal" role="dialog" aria-modal="true" aria-label="Export du livre">
      <h3>Exporter le livre</h3>
      <p class="gn-modal-sub">Une image par page — pour partager ou lire hors de l'application (pas pour l'impression professionnelle, voir « Exporter le PDF »).</p>
      <div class="gn-export-opts">
        <label class="gn-side-label" for="gn-export-book-format">Format</label>
        <select id="gn-export-book-format" title="ZIP : une image par page. DOCX/ODT : document avec une page illustrée par page. EPUB : livre numérique pour liseuse.">
          <option value="zip">ZIP (une image par page)</option>
          <option value="docx">DOCX (Word)</option>
          <option value="epub">EPUB (liseuse)</option>
          <option value="odt">ODT (OpenDocument)</option>
        </select>
      </div>
      <div class="gn-modal-actions">
        <button class="action-btn btn-secondary" id="gn-export-book-cancel" type="button">Annuler</button>
        <button class="action-btn" id="gn-export-book-go" type="button">Générer</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.getElementById('gn-export-book-cancel').addEventListener('click', gnCloseBookExportModal);
  overlay.addEventListener('click', e => { if (e.target === overlay) gnCloseBookExportModal(); });
  document.getElementById('gn-export-book-go').addEventListener('click', async () => {
    const format = document.getElementById('gn-export-book-format').value;
    gnCloseBookExportModal();
    const btn = document.getElementById('gn-export-book-btn');
    if (btn) btn.disabled = true;
    try {
      if (format === 'zip') await gnExportZip();
      else if (format === 'docx') await gnExportBookDocx();
      else if (format === 'epub') await gnExportBookEpub();
      else if (format === 'odt') await gnExportBookOdt();
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  gnWireModalA11y(overlay, gnCloseBookExportModal);
}
function gnCloseBookExportModal() {
  const el = document.getElementById('gn-export-book-overlay');
  if (el) { gnCleanupModalA11y(el); el.remove(); }
}

window.GN_EXPORT = { openOptions: gnOpenExportOptionsModalImpl, openBook: gnOpenBookExportModalImpl };
