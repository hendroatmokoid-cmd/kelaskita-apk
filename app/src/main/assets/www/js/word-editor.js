/**
 * KelasKita WordEditor — Rich Text Editor Lengkap bergaya Microsoft Word
 * Mendukung Ribbon Beranda / Sisipkan / Tata Letak, Font, Ukuran, Warna, Stabilo,
 * Tabel, Gambar (Kompresi otomatis untuk Firestore), Simbol & Rumus Matematika,
 * Kotak Callout (Rumus/Penting/Contoh), Daftar, Perataan, Spasi Baris, Undo/Redo, Word Count.
 */
(function (global) {
  "use strict";

  const MATH_SYMBOLS = [
    "±", "×", "÷", "≠", "≈", "≤", "≥", "√", "∛", "∑", "∏", "∫",
    "π", "θ", "α", "β", "γ", "Δ", "∞", "°", "²", "³", "½", "¼",
    "¾", "→", "⇒", "⇔", "∈", "∉", "∪", "∩", "∠", "⊥", "∥", "∴"
  ];

  const TEXT_COLORS = ["#111827", "#DC2626", "#2563EB", "#059669", "#D97706", "#7C3AED", "#DB2777", "#475569"];
  const HIGHLIGHT_COLORS = ["transparent", "#FEF08A", "#BBF7D0", "#BFDBFE", "#FBCFE8", "#FED7AA", "#E9D5FF"];

  function buildVideoEmbedHtml(rawUrl, caption) {
    const url = (rawUrl || "").trim();
    if (!url) return "";
    const safeCap = (caption || "Video Pembelajaran")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const safeUrl = url.replace(/"/g, "&quot;");

    // 1. YouTube (watch?v=, youtu.be/, shorts/, embed/)
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch) {
      const vid = ytMatch[1];
      return `
        <div class="doc-video-wrap" contenteditable="false">
          <div class="doc-video-ratio">
            <iframe src="https://www.youtube.com/embed/${vid}?rel=0" title="${safeCap}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>
          </div>
          <div class="doc-video-bar">
            <span>🎬 <b>${safeCap}</b></span>
            <a href="${safeUrl}" target="_blank" rel="noopener">Buka Video ↗</a>
          </div>
        </div><p><br></p>`;
    }

    // 2. Google Drive Video
    const gdMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (gdMatch) {
      const fid = gdMatch[1];
      return `
        <div class="doc-video-wrap" contenteditable="false">
          <div class="doc-video-ratio">
            <iframe src="https://drive.google.com/file/d/${fid}/preview" title="${safeCap}" allow="autoplay; fullscreen" allowfullscreen></iframe>
          </div>
          <div class="doc-video-bar">
            <span>🎬 <b>${safeCap}</b></span>
            <a href="${safeUrl}" target="_blank" rel="noopener">Buka Video ↗</a>
          </div>
        </div><p><br></p>`;
    }

    // 3. Direct MP4 / WebM / OGG Video
    if (/\.(mp4|webm|ogg|m4v)(\?.*)?$/i.test(url)) {
      return `
        <div class="doc-video-wrap" contenteditable="false">
          <div class="doc-video-ratio">
            <video controls playsinline preload="metadata" src="${safeUrl}"></video>
          </div>
          <div class="doc-video-bar">
            <span>🎬 <b>${safeCap}</b></span>
            <a href="${safeUrl}" target="_blank" rel="noopener">Tautan ↗</a>
          </div>
        </div><p><br></p>`;
    }

    // 4. URL video umum lainnya -> tampilkan kartu pemutar & tautan langsung
    return `
      <div class="doc-video-wrap" contenteditable="false">
        <div class="doc-video-bar" style="padding:12px;">
          <span>🎬 <b>${safeCap}</b></span>
          <a href="${safeUrl}" target="_blank" rel="noopener">▶ Putar Video ↗</a>
        </div>
      </div><p><br></p>`;
  }

  global.KelasKitaBuildVideoHtml = buildVideoEmbedHtml;

  // ================= AUTO-FIT KONTEN & TABEL PAS LAYAR HP (TANPA GESER KIRI-KANAN) =================
  function getTableColCount(tbl) {
    let maxCols = 0;
    const rows = tbl.querySelectorAll("tr");
    rows.forEach((tr) => {
      let c = 0;
      Array.from(tr.children).forEach((cell) => {
        if (cell.tagName === "TD" || cell.tagName === "TH") {
          c += Math.max(1, parseInt(cell.getAttribute("colspan"), 10) || 1);
        }
      });
      if (c > maxCols) maxCols = c;
    });
    return maxCols;
  }

  function normalizeElementForMobile(rootEl) {
    if (!rootEl) return;
    // Bersihkan inline width/min-width/nowrap yang bikin teks/tabel meluber keluar layar HP
    rootEl.querySelectorAll("*").forEach((el) => {
      if (!el || !el.style) return;
      if (el.classList.contains("kk-autofit-scale-wrap") || el.classList.contains("kk-autofit-scale-inner")) return;
      const tag = el.tagName;
      if (tag === "TABLE" || tag === "TD" || tag === "TH" || tag === "DIV" || tag === "P" || tag === "SPAN" || tag === "PRE" || tag === "CODE" || tag === "IMG") {
        if (el.style.minWidth) el.style.minWidth = "";
        if (el.style.whiteSpace && el.style.whiteSpace.toLowerCase().includes("nowrap")) {
          el.style.whiteSpace = "normal";
        }
        const w = (el.style.width || "").trim();
        if (w && /px$/i.test(w)) {
          const px = parseFloat(w);
          if (!isNaN(px) && px > 280) el.style.width = "100%";
        }
        if (el.hasAttribute("width")) {
          const attrW = parseFloat(el.getAttribute("width"));
          if (!isNaN(attrW) && attrW > 280) el.removeAttribute("width");
        }
      }
      if (tag === "COL" || tag === "COLGROUP") {
        el.removeAttribute("width");
        if (el.style.width) el.style.width = "";
      }
    });

    // Atur kelas kepadatan tabel berdasarkan jumlah kolom
    rootEl.querySelectorAll("table").forEach((tbl) => {
      const cols = getTableColCount(tbl);
      tbl.classList.remove("kk-table-compact", "kk-table-dense");
      tbl.style.width = "100%";
      tbl.style.maxWidth = "100%";
      tbl.style.tableLayout = "fixed";
      if (cols >= 9) {
        tbl.classList.add("kk-table-dense");
      } else if (cols >= 6) {
        tbl.classList.add("kk-table-compact");
      }
    });
  }

  function fitRichContentToMobile(scopeEl) {
    const scope = scopeEl || document;
    const containers = [];
    if (scope.matches && scope.matches(".doc-reader, .book-reader-page, .announcement-body")) {
      containers.push(scope);
    }
    if (scope.querySelectorAll) {
      scope.querySelectorAll(".doc-reader, .book-reader-page, .announcement-body").forEach((el) => containers.push(el));
    }

    containers.forEach((box) => {
      normalizeElementForMobile(box);
      const availW = box.clientWidth;
      if (!availW || availW < 120) return;

      // Jika masih ada tabel sangat ekstrem (misal 15+ kolom) yang scrollWidth > availW, scale proporsional pas layar HP!
      box.querySelectorAll("table").forEach((tbl) => {
        // Lepas scale lama dulu untuk ukur ulang akurat
        const parentInner = tbl.parentElement && tbl.parentElement.classList.contains("kk-autofit-scale-inner") ? tbl.parentElement : null;
        if (parentInner) {
          parentInner.style.transform = "";
          parentInner.style.width = "";
          if (parentInner.parentElement && parentInner.parentElement.classList.contains("kk-autofit-scale-wrap")) {
            parentInner.parentElement.style.height = "";
          }
        }
        const tblW = tbl.scrollWidth;
        if (tblW > availW + 2) {
          let wrap, inner;
          if (parentInner && parentInner.parentElement && parentInner.parentElement.classList.contains("kk-autofit-scale-wrap")) {
            inner = parentInner;
            wrap = parentInner.parentElement;
          } else {
            wrap = document.createElement("div");
            wrap.className = "kk-autofit-scale-wrap";
            inner = document.createElement("div");
            inner.className = "kk-autofit-scale-inner";
            tbl.parentNode.insertBefore(wrap, tbl);
            inner.appendChild(tbl);
            wrap.appendChild(inner);
          }
          const ratio = Math.max(0.45, Math.min(1, (availW - 2) / tblW));
          inner.style.width = `${tblW}px`;
          inner.style.transform = `scale(${ratio})`;
          const rawH = inner.offsetHeight || tbl.offsetHeight || 0;
          if (rawH > 0) wrap.style.height = `${Math.ceil(rawH * ratio) + 2}px`;
        }
      });
    });
  }

  global.KelasKitaFitMobile = fitRichContentToMobile;

  // Otomatis jalankan fitRichContentToMobile setiap kali konten dokumen baru dirender atau layar di-resize
  let fitRaf = null;
  let isFittingMobile = false;
  function scheduleGlobalMobileFit() {
    if (fitRaf) cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => {
      fitRaf = null;
      isFittingMobile = true;
      try {
        fitRichContentToMobile(document);
      } finally {
        setTimeout(() => { isFittingMobile = false; }, 0);
      }
    });
  }
  if (typeof window !== "undefined") {
    window.addEventListener("resize", scheduleGlobalMobileFit);
    document.addEventListener("DOMContentLoaded", () => {
      scheduleGlobalMobileFit();
      if (typeof MutationObserver !== "undefined") {
        const obs = new MutationObserver((mutations) => {
          if (isFittingMobile) return;
          for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length) {
              scheduleGlobalMobileFit();
              break;
            }
          }
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }
    });
  }

  class WordEditor {
    constructor(containerEl, options = {}) {
      this.container = typeof containerEl === "string" ? document.querySelector(containerEl) : containerEl;
      this.options = {
        placeholder: options.placeholder || "Mulai menulis materi pelajaran di sini layaknya Microsoft Word...",
        minHeight: options.minHeight || 280,
        compact: !!options.compact,
        initialHtml: options.initialHtml || "",
        onChange: options.onChange || null
      };
      this.savedRange = null;
      this.activeTab = "home";
      this.pageTheme = "white";
      this.isFullscreen = false;
      this.uid = "we_" + Math.random().toString(36).slice(2, 8);
      this.render();
    }

    render() {
      const compactClass = this.options.compact ? "word-editor--compact" : "";
      this.container.innerHTML = `
        <div class="word-editor ${compactClass}" id="${this.uid}">
          ${!this.options.compact ? `
          <div class="we-ribbon-tabs">
            <button type="button" class="we-tab active" data-tab="home">Beranda</button>
            <button type="button" class="we-tab" data-tab="insert">Sisipkan</button>
            <button type="button" class="we-tab" data-tab="layout">Halaman</button>
            <div class="we-tab-spacer"></div>
            <button type="button" class="we-mini-btn" data-action="undo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="we-mini-btn" data-action="redo" title="Redo (Ctrl+Y)">↷</button>
            <button type="button" class="we-mini-btn" data-action="fit-mobile" title="Sesuaikan Pas Layar HP">📱</button>
            <button type="button" class="we-mini-btn" data-action="fullscreen" title="Layar Penuh">⛶</button>
          </div>` : ""}

          <!-- RIBBON: BERANDA (HOME) -->
          <div class="we-toolbar" data-panel="home">
            <div class="we-group">
              <select class="we-select" data-cmd="fontName" title="Jenis Huruf">
                <option value="Calibri, sans-serif">Calibri</option>
                <option value="Arial, sans-serif">Arial</option>
                <option value="'Times New Roman', serif">Times New Roman</option>
                <option value="Georgia, serif">Georgia</option>
                <option value="Verdana, sans-serif">Verdana</option>
                <option value="'Courier New', monospace">Courier New</option>
                <option value="'Comic Sans MS', cursive">Comic Sans</option>
              </select>
              <select class="we-select we-select-sm" data-cmd="fontSize" title="Ukuran Huruf">
                <option value="2">10pt</option>
                <option value="3" selected>12pt</option>
                <option value="4">14pt</option>
                <option value="5">18pt</option>
                <option value="6">24pt</option>
                <option value="7">32pt</option>
              </select>
              ${!this.options.compact ? `
              <select class="we-select" data-cmd="formatBlock" title="Gaya Paragraf">
                <option value="P">Paragraf</option>
                <option value="H1">Judul 1</option>
                <option value="H2">Judul 2</option>
                <option value="H3">Subjudul 3</option>
                <option value="BLOCKQUOTE">Kutipan</option>
              </select>` : ""}
            </div>

            <div class="we-group">
              <button type="button" class="we-btn" data-cmd="bold" title="Tebal (Ctrl+B)"><b>B</b></button>
              <button type="button" class="we-btn" data-cmd="italic" title="Miring (Ctrl+I)"><i>I</i></button>
              <button type="button" class="we-btn" data-cmd="underline" title="Garis Bawah (Ctrl+U)"><u>U</u></button>
              <button type="button" class="we-btn" data-cmd="strikeThrough" title="Coret"><s>S</s></button>
              <button type="button" class="we-btn" data-cmd="subscript" title="Subscript">x<sub>2</sub></button>
              <button type="button" class="we-btn" data-cmd="superscript" title="Superscript">x<sup>2</sup></button>
              <button type="button" class="we-btn" data-action="toggle-color" title="Warna Teks">A<span class="we-color-bar" style="background:#DC2626"></span></button>
              <button type="button" class="we-btn" data-action="toggle-highlight" title="Stabilo / Sorot">🖍</button>
              <button type="button" class="we-btn" data-cmd="removeFormat" title="Hapus Format">⌫</button>
            </div>

            <div class="we-group">
              <button type="button" class="we-btn" data-cmd="justifyLeft" title="Rata Kiri">⫷</button>
              <button type="button" class="we-btn" data-cmd="justifyCenter" title="Rata Tengah">☰</button>
              <button type="button" class="we-btn" data-cmd="justifyRight" title="Rata Kanan">⫸</button>
              <button type="button" class="we-btn" data-cmd="justifyFull" title="Rata Kanan-Kiri">▤</button>
              <button type="button" class="we-btn" data-cmd="insertUnorderedList" title="Daftar Poin">•≡</button>
              <button type="button" class="we-btn" data-cmd="insertOrderedList" title="Daftar Angka">1≡</button>
              <button type="button" class="we-btn" data-cmd="outdent" title="Kurangi Indent">⇤</button>
              <button type="button" class="we-btn" data-cmd="indent" title="Tambah Indent">⇥</button>
            </div>

            ${this.options.compact ? `
            <div class="we-group">
              <button type="button" class="we-btn" data-action="toggle-math" title="Simbol Matematika">∑π</button>
              <button type="button" class="we-btn" data-action="pick-image" title="Sisipkan Gambar">🖼️</button>
              <button type="button" class="we-btn" data-action="toggle-video" title="Sisipkan Video (URL)">🎬</button>
              <button type="button" class="we-btn" data-action="toggle-table" title="Sisipkan Tabel">⊞</button>
              <button type="button" class="we-btn" data-action="fit-mobile" title="Sesuaikan Pas Layar HP">📱</button>
            </div>` : ""}
          </div>

          <!-- RIBBON: SISIPKAN (INSERT) -->
          ${!this.options.compact ? `
          <div class="we-toolbar hidden" data-panel="insert">
            <div class="we-group">
              <button type="button" class="we-btn we-btn-label" data-action="toggle-table">⊞ Tabel</button>
              <button type="button" class="we-btn we-btn-label" data-action="pick-image">🖼️ Gambar</button>
              <button type="button" class="we-btn we-btn-label" data-action="toggle-video">🎬 Video (URL)</button>
              <button type="button" class="we-btn we-btn-label" data-action="toggle-math">∑ Rumus &amp; Simbol</button>
              <button type="button" class="we-btn we-btn-label" data-action="toggle-fraction">a/b Pecahan</button>
            </div>
            <div class="we-group">
              <button type="button" class="we-btn we-btn-label" data-action="callout-formula">📌 Kotak Rumus</button>
              <button type="button" class="we-btn we-btn-label" data-action="callout-note">💡 Penting</button>
              <button type="button" class="we-btn we-btn-label" data-action="callout-example">✏️ Contoh</button>
              <button type="button" class="we-btn we-btn-label" data-action="insert-hr">― Garis</button>
              <button type="button" class="we-btn we-btn-label" data-action="toggle-link">🔗 Tautan</button>
            </div>
          </div>

          <!-- RIBBON: HALAMAN (LAYOUT) -->
          <div class="we-toolbar hidden" data-panel="layout">
            <div class="we-group">
              <span class="we-label">Spasi:</span>
              <button type="button" class="we-btn we-btn-label" data-action="spacing-1.2">1.15</button>
              <button type="button" class="we-btn we-btn-label" data-action="spacing-1.6">1.5</button>
              <button type="button" class="we-btn we-btn-label" data-action="spacing-2.0">2.0</button>
            </div>
            <div class="we-group">
              <span class="we-label">Kertas:</span>
              <button type="button" class="we-btn we-btn-label" data-action="paper-white">Putih</button>
              <button type="button" class="we-btn we-btn-label" data-action="paper-cream">Krem</button>
              <button type="button" class="we-btn we-btn-label" data-action="paper-grid">Kotak Math</button>
            </div>
            <div class="we-group">
              <button type="button" class="we-btn we-btn-label" data-action="fit-mobile">📱 Pas Layar HP</button>
              <button type="button" class="we-btn we-btn-label" data-action="print-doc">🖨️ Cetak / PDF</button>
            </div>
          </div>` : ""}

          <!-- POPOVER PANELS -->
          <div class="we-popover hidden" data-pop="color">
            <div class="we-pop-title">Warna Teks</div>
            <div class="we-swatches">
              ${TEXT_COLORS.map((c) => `<button type="button" class="we-swatch" data-color="${c}" style="background:${c}"></button>`).join("")}
            </div>
          </div>

          <div class="we-popover hidden" data-pop="highlight">
            <div class="we-pop-title">Warna Stabilo</div>
            <div class="we-swatches">
              ${HIGHLIGHT_COLORS.map((c) => `<button type="button" class="we-swatch" data-hl="${c}" style="background:${c === "transparent" ? "#fff" : c}">${c === "transparent" ? "✕" : ""}</button>`).join("")}
            </div>
          </div>

          <div class="we-popover hidden" data-pop="math">
            <div class="we-pop-title">Simbol & Rumus Matematika (Klik untuk sisipkan)</div>
            <div class="we-math-grid">
              ${MATH_SYMBOLS.map((s) => `<button type="button" class="we-math-btn" data-sym="${s}">${s}</button>`).join("")}
            </div>
            <div class="we-math-templates">
              <button type="button" class="we-tpl-btn" data-tpl="c² = a² + b²">Pythagoras</button>
              <button type="button" class="we-tpl-btn" data-tpl="x = (-b ± √(b² - 4ac)) / 2a">Rumus ABC</button>
              <button type="button" class="we-tpl-btn" data-tpl="L = π × r²">Luas Lingkaran</button>
              <button type="button" class="we-tpl-btn" data-tpl="F = m × a">Hukum Newton</button>
            </div>
          </div>

          <div class="we-popover hidden" data-pop="table">
            <div class="we-pop-title">Sisipkan Tabel</div>
            <div class="we-table-form">
              <label>Baris <input type="number" class="we-tbl-rows" value="3" min="1" max="15"></label>
              <label>Kolom <input type="number" class="we-tbl-cols" value="3" min="1" max="8"></label>
              <button type="button" class="btn btn-primary btn-xs" data-action="confirm-table">Sisipkan</button>
            </div>
          </div>

          <div class="we-popover hidden" data-pop="video">
            <div class="we-pop-title">🎬 Sisipkan Video Pembelajaran (Tempel URL YouTube / Google Drive / MP4)</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              <input type="url" class="form-control we-video-url" placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..." style="padding:7px 9px;font-size:12px;" />
              <div style="display:flex;gap:6px;">
                <input type="text" class="form-control we-video-title" placeholder="Judul / keterangan video (opsional)" style="padding:7px 9px;font-size:12px;flex:1;" />
                <button type="button" class="btn btn-primary btn-xs" data-action="confirm-video">Sisipkan Video</button>
              </div>
            </div>
          </div>

          <div class="we-popover hidden" data-pop="fraction">
            <div class="we-pop-title">Sisipkan Pecahan (a / b)</div>
            <div class="we-table-form">
              <label>Pembilang <input type="text" class="we-frac-num" value="a" style="width:62px;"></label>
              <label>Penyebut <input type="text" class="we-frac-den" value="b" style="width:62px;"></label>
              <button type="button" class="btn btn-primary btn-xs" data-action="confirm-fraction">Sisipkan</button>
            </div>
          </div>

          <div class="we-popover hidden" data-pop="link">
            <div class="we-pop-title">Sisipkan Tautan (URL)</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              <input type="url" class="form-control we-link-url" placeholder="https://..." style="padding:7px 9px;font-size:12px;" />
              <div style="display:flex;gap:6px;">
                <input type="text" class="form-control we-link-text" placeholder="Teks tautan (opsional)" style="padding:7px 9px;font-size:12px;flex:1;" />
                <button type="button" class="btn btn-primary btn-xs" data-action="confirm-link">Sisipkan</button>
              </div>
            </div>
          </div>

          <input type="file" accept="image/*" class="we-file-input hidden" />

          <!-- NOTICE PERINGATAN LEBAR LAYAR HP -->
          <div class="we-overflow-notice hidden" role="status">
            <div class="we-ov-msg">⚠️ Konten atau tabel terdeteksi melebihi lebar layar HP.</div>
            <button type="button" class="btn btn-xs btn-warning" data-action="fit-mobile">✨ Sesuaikan Otomatis Pas Layar HP</button>
          </div>

          <!-- LEMBAR DOKUMEN -->
          <div class="we-canvas-wrap">
            <div class="we-page paper-white" contenteditable="true"
              data-placeholder="${this.options.placeholder}"
              style="min-height:${this.options.minHeight}px"></div>
          </div>

          ${!this.options.compact ? `
          <div class="we-statusbar">
            <span class="we-wordcount">0 kata · 0 karakter</span>
            <span>Lembar Dokumen KelasKita</span>
          </div>` : ""}
        </div>
      `;

      this.root = this.container.querySelector(`#${this.uid}`);
      this.pageEl = this.root.querySelector(".we-page");
      this.fileInput = this.root.querySelector(".we-file-input");
      this.wordCountEl = this.root.querySelector(".we-wordcount");
      this.overflowNoticeEl = this.root.querySelector(".we-overflow-notice");
      this._overflowTimer = null;

      if (this.options.initialHtml) {
        this.pageEl.innerHTML = this.options.initialHtml;
      }

      this._bindEvents();
      this._updateStats();
      this._scheduleOverflowCheck();
    }

    _saveSelection() {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (this.pageEl.contains(range.commonAncestorContainer)) {
          this.savedRange = range.cloneRange();
        }
      }
    }

    _restoreSelection() {
      this.pageEl.focus();
      if (this.savedRange) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(this.savedRange);
      }
    }

    _hidePopovers() {
      this.root.querySelectorAll(".we-popover").forEach((p) => p.classList.add("hidden"));
    }

    _togglePopover(name) {
      const pop = this.root.querySelector(`.we-popover[data-pop="${name}"]`);
      if (!pop) return;
      const wasHidden = pop.classList.contains("hidden");
      this._hidePopovers();
      if (wasHidden) pop.classList.remove("hidden");
    }

    _exec(cmd, val = null) {
      this._restoreSelection();
      document.execCommand(cmd, false, val);
      this._saveSelection();
      this._triggerChange();
    }

    _insertHtml(html) {
      this._restoreSelection();
      document.execCommand("insertHTML", false, html);
      this._saveSelection();
      this._triggerChange();
    }

    _bindEvents() {
      this.pageEl.addEventListener("keyup", () => { this._saveSelection(); this._triggerChange(); });
      this.pageEl.addEventListener("mouseup", () => this._saveSelection());
      this.pageEl.addEventListener("input", () => this._triggerChange());
      this.pageEl.addEventListener("paste", () => {
        setTimeout(() => {
          this._checkMobileOverflow(true);
          this._triggerChange();
        }, 60);
      });

      // Ribbon Tabs
      this.root.querySelectorAll(".we-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const target = tab.dataset.tab;
          this.root.querySelectorAll(".we-tab").forEach((t) => t.classList.toggle("active", t === tab));
          this.root.querySelectorAll(".we-toolbar").forEach((bar) => {
            bar.classList.toggle("hidden", bar.dataset.panel !== target);
          });
          this._hidePopovers();
        });
      });

      // Standard execCommand buttons
      this.root.querySelectorAll("[data-cmd]").forEach((el) => {
        if (el.tagName === "SELECT") {
          el.addEventListener("change", () => {
            this._exec(el.dataset.cmd, el.value);
          });
        } else {
          el.addEventListener("mousedown", (e) => e.preventDefault());
          el.addEventListener("click", () => this._exec(el.dataset.cmd));
        }
      });

      // Custom actions
      this.root.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => {
          const skipPrevent = ["confirm-table", "confirm-video", "confirm-fraction", "confirm-link"];
          if (!skipPrevent.includes(btn.dataset.action)) e.preventDefault();
        });
        btn.addEventListener("click", () => {
          const act = btn.dataset.action;
          if (act === "undo") this._exec("undo");
          else if (act === "redo") this._exec("redo");
          else if (act === "fit-mobile") {
            this.fitToMobileWidth();
          } else if (act === "fullscreen") {
            this.isFullscreen = !this.isFullscreen;
            this.root.classList.toggle("we-fullscreen", this.isFullscreen);
          } else if (act === "toggle-color") this._togglePopover("color");
          else if (act === "toggle-highlight") this._togglePopover("highlight");
          else if (act === "toggle-math") this._togglePopover("math");
          else if (act === "toggle-table") this._togglePopover("table");
          else if (act === "toggle-video") { this._saveSelection(); this._togglePopover("video"); }
          else if (act === "toggle-fraction") { this._saveSelection(); this._togglePopover("fraction"); }
          else if (act === "toggle-link") { this._saveSelection(); this._togglePopover("link"); }
          else if (act === "pick-image") {
            this._saveSelection();
            this.fileInput.click();
          } else if (act === "confirm-table") {
            const rows = Math.max(1, Math.min(15, parseInt(this.root.querySelector(".we-tbl-rows").value, 10) || 3));
            const cols = Math.max(1, Math.min(8, parseInt(this.root.querySelector(".we-tbl-cols").value, 10) || 3));
            let html = `<table class="doc-table"><thead><tr>`;
            for (let c = 0; c < cols; c++) html += `<th>Kolom ${c + 1}</th>`;
            html += `</tr></thead><tbody>`;
            for (let r = 1; r < rows; r++) {
              html += `<tr>`;
              for (let c = 0; c < cols; c++) html += `<td>Isi data</td>`;
              html += `</tr>`;
            }
            html += `</tbody></table><p><br></p>`;
            this._insertHtml(html);
            this._hidePopovers();
          } else if (act === "confirm-video") {
            const urlInp = this.root.querySelector(".we-video-url");
            const titleInp = this.root.querySelector(".we-video-title");
            const url = (urlInp && urlInp.value || "").trim();
            if (!url) return;
            const title = (titleInp && titleInp.value || "").trim() || "Video Pembelajaran";
            this._insertHtml(buildVideoEmbedHtml(url, title));
            if (urlInp) urlInp.value = "";
            if (titleInp) titleInp.value = "";
            this._hidePopovers();
          } else if (act === "confirm-fraction") {
            const num = (this.root.querySelector(".we-frac-num").value || "a").trim();
            const den = (this.root.querySelector(".we-frac-den").value || "b").trim();
            this._insertHtml(`<span class="math-frac"><span class="mf-top">${num}</span><span class="mf-bot">${den}</span></span>&nbsp;`);
            this._hidePopovers();
          } else if (act === "confirm-link") {
            const urlInp = this.root.querySelector(".we-link-url");
            const txtInp = this.root.querySelector(".we-link-text");
            const url = (urlInp && urlInp.value || "").trim();
            if (!url) return;
            const label = (txtInp && txtInp.value || "").trim() || url;
            this._insertHtml(`<a href="${url}" target="_blank" rel="noopener">${label}</a> `);
            if (urlInp) urlInp.value = "";
            if (txtInp) txtInp.value = "";
            this._hidePopovers();
          } else if (act === "callout-formula") {
            this._insertHtml(`<div class="doc-callout callout-formula"><strong>📌 Rumus Penting:</strong><br/>Tulis rumus di sini...</div><p><br></p>`);
          } else if (act === "callout-note") {
            this._insertHtml(`<div class="doc-callout callout-note"><strong>💡 Catatan Penting:</strong><br/>Tulis poin penting yang wajib dipahami siswa...</div><p><br></p>`);
          } else if (act === "callout-example") {
            this._insertHtml(`<div class="doc-callout callout-example"><strong>✏️ Contoh Soal & Pembahasan:</strong><br/>Soal: ...<br/>Jawaban: ...</div><p><br></p>`);
          } else if (act === "insert-hr") {
            this._insertHtml(`<hr class="doc-hr"/><p><br></p>`);
          } else if (act.startsWith("spacing-")) {
            this.pageEl.style.lineHeight = act.replace("spacing-", "");
          } else if (act.startsWith("paper-")) {
            this.pageEl.classList.remove("paper-white", "paper-cream", "paper-grid");
            this.pageEl.classList.add(act);
          } else if (act === "print-doc") {
            const w = window.open("", "_blank");
            if (w) {
              w.document.write(`<!DOCTYPE html><html><head><title>Cetak Dokumen KelasKita</title><style>body{font-family:Calibri,Arial,sans-serif;padding:24px;line-height:1.6}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #cbd5e1;padding:8px}th{background:#f1f5f9}.doc-callout{padding:12px;border-left:4px solid #2563eb;background:#eff6ff;margin:12px 0;border-radius:6px}</style></head><body>${this.getHtml()}</body></html>`);
              w.document.close();
              w.print();
            }
          }
        });
      });

      // Swatches
      this.root.querySelectorAll("[data-color]").forEach((sw) => {
        sw.addEventListener("mousedown", (e) => e.preventDefault());
        sw.addEventListener("click", () => {
          this._exec("foreColor", sw.dataset.color);
          this._hidePopovers();
        });
      });

      this.root.querySelectorAll("[data-hl]").forEach((sw) => {
        sw.addEventListener("mousedown", (e) => e.preventDefault());
        sw.addEventListener("click", () => {
          this._exec("hiliteColor", sw.dataset.hl);
          this._hidePopovers();
        });
      });

      // Math symbols & templates
      this.root.querySelectorAll("[data-sym]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => this._insertHtml(btn.dataset.sym));
      });

      this.root.querySelectorAll("[data-tpl]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => {
          this._insertHtml(`<span class="math-chip">${btn.dataset.tpl}</span>&nbsp;`);
          this._hidePopovers();
        });
      });

      // Image upload with automatic resize/compression so it fits Firestore 1MB doc limit
      this.fileInput.addEventListener("change", (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            const maxW = 720;
            const scale = img.width > maxW ? maxW / img.width : 1;
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
            this._insertHtml(`<figure class="doc-figure"><img src="${dataUrl}" alt="Gambar Materi"/><figcaption>Keterangan gambar</figcaption></figure><p><br></p>`);
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
        this.fileInput.value = "";
      });
    }

    _scheduleOverflowCheck() {
      if (this._overflowTimer) clearTimeout(this._overflowTimer);
      this._overflowTimer = setTimeout(() => this._checkMobileOverflow(false), 140);
    }

    _checkMobileOverflow(afterPaste = false) {
      if (!this.pageEl || !this.overflowNoticeEl) return false;
      const pageW = this.pageEl.clientWidth || 320;
      const scrollW = this.pageEl.scrollWidth || 0;
      let reasons = [];

      if (scrollW > pageW + 3) {
        reasons.push(`Konten melebar (${scrollW}px > batas layar ${pageW}px)`);
      }

      // Cek tabel yang punya banyak kolom (>=6) tanpa kelas responsif atau meluber
      const tables = this.pageEl.querySelectorAll("table");
      tables.forEach((tbl) => {
        const cols = getTableColCount(tbl);
        const needDense = cols >= 9 && !tbl.classList.contains("kk-table-dense");
        const needCompact = cols >= 6 && cols < 9 && !tbl.classList.contains("kk-table-compact");
        if (tbl.scrollWidth > pageW + 2 || needDense || needCompact) {
          reasons.push(`Tabel ${cols} kolom perlu dipadatkan agar pas layar HP`);
        }
      });

      // Cek elemen hasil copy-paste dengan lebar fixed / nowrap
      let hasWideInline = false;
      this.pageEl.querySelectorAll("[style]").forEach((el) => {
        const w = (el.style.width || "").trim();
        const mw = (el.style.minWidth || "").trim();
        const ws = (el.style.whiteSpace || "").toLowerCase();
        if ((w && /px$/i.test(w) && parseFloat(w) > pageW) || (mw && parseFloat(mw) > pageW) || ws.includes("nowrap")) {
          hasWideInline = true;
        }
      });
      if (hasWideInline) reasons.push("Ada teks/kotak dengan lebar tetap dari hasil tempel");

      const uniqueReasons = Array.from(new Set(reasons));
      if (uniqueReasons.length > 0) {
        const msgEl = this.overflowNoticeEl.querySelector(".we-ov-msg");
        const btnEl = this.overflowNoticeEl.querySelector('[data-action="fit-mobile"]');
        if (msgEl) {
          msgEl.innerHTML = `<b>⚠️ Peringatan Margin Layar HP:</b> ${uniqueReasons[0]}. Klik tombol di samping agar otomatis pas layar HP tanpa geser kiri-kanan!`;
        }
        if (btnEl) btnEl.classList.remove("hidden");
        this.overflowNoticeEl.classList.remove("hidden", "is-ok");
        return true;
      }

      if (!afterPaste && !this.overflowNoticeEl.classList.contains("is-ok")) {
        this.overflowNoticeEl.classList.add("hidden");
      }
      return false;
    }

    fitToMobileWidth() {
      if (!this.pageEl) return;
      normalizeElementForMobile(this.pageEl);
      this._triggerChange();

      if (this.overflowNoticeEl) {
        const stillOverflow = this.pageEl.scrollWidth > (this.pageEl.clientWidth || 320) + 3;
        const msgEl = this.overflowNoticeEl.querySelector(".we-ov-msg");
        const btnEl = this.overflowNoticeEl.querySelector('[data-action="fit-mobile"]');
        if (stillOverflow) {
          if (msgEl) {
            msgEl.innerHTML = `<b>ℹ️ Tabel/Teks Sangat Lebar:</b> Sudah dipadatkan maksimal &amp; akan otomatis diperkecil proporsional saat dibuka di layar HP siswa.`;
          }
          if (btnEl) btnEl.classList.add("hidden");
          this.overflowNoticeEl.classList.remove("hidden");
          this.overflowNoticeEl.classList.add("is-ok");
        } else {
          if (msgEl) {
            msgEl.innerHTML = `<b>✅ Pas Layar HP!</b> Teks dan tabel sudah disesuaikan otomatis agar nyaman dibaca tanpa geser kanan-kiri.`;
          }
          if (btnEl) btnEl.classList.add("hidden");
          this.overflowNoticeEl.classList.remove("hidden");
          this.overflowNoticeEl.classList.add("is-ok");
        }
        setTimeout(() => {
          if (this.overflowNoticeEl && this.overflowNoticeEl.classList.contains("is-ok")) {
            this.overflowNoticeEl.classList.add("hidden");
            this.overflowNoticeEl.classList.remove("is-ok");
          }
        }, 3800);
      }
    }

    _updateStats() {
      if (!this.wordCountEl) return;
      const text = (this.pageEl.innerText || "").trim();
      const words = text ? text.split(/\s+/).length : 0;
      const chars = text.length;
      this.wordCountEl.textContent = `${words} kata · ${chars} karakter`;
    }

    _triggerChange() {
      this._updateStats();
      this._scheduleOverflowCheck();
      if (this.options.onChange) this.options.onChange(this.getHtml());
    }

    getHtml() {
      return this.pageEl.innerHTML;
    }

    setHtml(html) {
      this.pageEl.innerHTML = html || "";
      this._updateStats();
      this._scheduleOverflowCheck();
    }

    getText() {
      return (this.pageEl.innerText || "").trim();
    }
  }

  global.WordEditor = WordEditor;
})(window);
