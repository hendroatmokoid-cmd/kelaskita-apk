/**
 * KelasKita Extra Modules:
 * 1. Efek Suara & Confetti Interaktif (Game Quiz)
 * 2. Generator Laporan Prestasi PDF berkepala Kop Sekolah
 * 3. Utilitas Perbandingan Versi & Pengacak Soal
 */
(function (global) {
  "use strict";

  // ================= 1. GAME SOUND & CONFETTI =================
  let soundMuted = false;

  function playTone(freq, duration, type = "sine", vol = 0.09, delay = 0) {
    if (soundMuted) return;
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const startAt = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(vol, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + duration + 0.02);
    } catch (e) {}
  }

  const KelasKitaFX = {
    setMuted(m) { soundMuted = !!m; },
    isMuted() { return soundMuted; },
    playSelect() {
      playTone(620, 0.09, "triangle", 0.08, 0);
      playTone(880, 0.11, "sine", 0.07, 0.06);
    },
    playStep() {
      playTone(520, 0.07, "sine", 0.06, 0);
    },
    playStart() {
      playTone(523, 0.1, "triangle", 0.08, 0);
      playTone(659, 0.1, "triangle", 0.08, 0.09);
      playTone(784, 0.16, "triangle", 0.09, 0.18);
    },
    playWarning() {
      playTone(340, 0.18, "sawtooth", 0.11, 0);
      playTone(260, 0.25, "sawtooth", 0.11, 0.19);
    },
    playVictory() {
      const notes = [523, 659, 784, 1046];
      notes.forEach((f, i) => playTone(f, 0.18, "triangle", 0.1, i * 0.11));
    },
    playFail() {
      playTone(392, 0.18, "sine", 0.08, 0);
      playTone(349, 0.18, "sine", 0.08, 0.17);
      playTone(293, 0.3, "sine", 0.08, 0.34);
    },
    launchConfetti() {
      const colors = ["#2563EB", "#10B981", "#F59E0B", "#EC4899", "#8B5CF6", "#06B6D4"];
      for (let i = 0; i < 42; i++) {
        const el = document.createElement("div");
        el.className = "confetti-piece";
        el.style.left = Math.random() * 100 + "vw";
        el.style.background = colors[i % colors.length];
        el.style.animationDelay = (Math.random() * 0.6) + "s";
        el.style.animationDuration = (1.8 + Math.random() * 1.2) + "s";
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 3400);
      }
    }
  };

  // ================= 2. UTILITAS VERSI & ACAK SOAL =================
  function parseSemver(v) {
    return String(v || "0.0.0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  }

  const KelasKitaUtil = {
    isNewerVersion(remoteVer, localVer) {
      const r = parseSemver(remoteVer);
      const l = parseSemver(localVer);
      for (let i = 0; i < 3; i++) {
        if ((r[i] || 0) > (l[i] || 0)) return true;
        if ((r[i] || 0) < (l[i] || 0)) return false;
      }
      return false;
    },
    shuffleArray(arr) {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
    getPredikat(avg) {
      if (avg >= 90) return "A (Sangat Baik)";
      if (avg >= 78) return "B (Baik)";
      if (avg >= 65) return "C (Cukup)";
      return "D (Perlu Bimbingan)";
    },

    /**
     * Kompres foto profil menjadi persegi 144x144 JPEG (~4-7 KB saja!)
     * Super hemat kuota Firestore Spark (500 user hanya ~3 MB dari batas 1.024 MB).
     */
    compressProfilePhoto(file) {
      return new Promise((resolve, reject) => {
        if (!file) return reject(new Error("File foto tidak dipilih."));
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Gagal membaca file foto."));
        reader.onload = (e) => {
          const img = new Image();
          img.onerror = () => reject(new Error("Format gambar tidak didukung."));
          img.onload = () => {
            const size = 144;
            const canvas = document.createElement("canvas");
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext("2d");

            // Center square crop agar wajah tidak gepeng
            const minSide = Math.min(img.width, img.height);
            const sx = Math.floor((img.width - minSide) / 2);
            const sy = Math.floor((img.height - minSide) / 2);
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, size, size);
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

            const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
            resolve(dataUrl);
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      });
    },

    /**
     * Kompres gambar QRIS / Bukti Transfer (menjaga rasio asli, maks 560px, ~35-70 KB)
     * Tetap tajam untuk di-scan QRIS & dibaca mutasi, tapi tetap hemat Firestore Spark!
     */
    compressPaymentImage(file, maxSide = 560, quality = 0.78) {
      return new Promise((resolve, reject) => {
        if (!file) return reject(new Error("File gambar tidak dipilih."));
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
        reader.onload = (e) => {
          const img = new Image();
          img.onerror = () => reject(new Error("Format gambar tidak didukung."));
          img.onload = () => {
            let w = img.width;
            let h = img.height;
            if (w > maxSide || h > maxSide) {
              if (w >= h) {
                h = Math.round((h * maxSide) / w);
                w = maxSide;
              } else {
                w = Math.round((w * maxSide) / h);
                h = maxSide;
              }
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", quality));
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      });
    },

    /**
     * Parser cerdas 1-Lembar Microsoft Word -> Array Butir Soal Otomatis!
     * Mendukung copy-paste langsung dari MS Word / Google Docs / WhatsApp:
     *   1. Pertanyaan... (mendukung bold, rumus, gambar, tabel)
     *   A. Pilihan A
     *   B. Pilihan B
     *   C. Pilihan C
     *   D. Pilihan D
     *   Kunci: A  (atau tanda * di depan pilihan benar, misal *A. Pilihan A)
     * Jika tidak ada pilihan A-D -> otomatis dibuat sebagai Soal Isian/Esai!
     */
    parseWordSheetToQuestions(htmlContent) {
      const container = document.createElement("div");
      container.innerHTML = htmlContent || "";

      // Pecah blok HTML (p, div, li, tr, figure, table, br) menjadi daftar baris ber-HTML
      const rawBlocks = [];
      const extractBlocks = (node) => {
        if (!node) return;
        if (node.nodeType === 3) {
          const txt = node.textContent || "";
          txt.split(/\r?\n/).forEach((line) => {
            if (line.trim()) rawBlocks.push({ text: line.trim(), html: escHtml(line.trim()) });
          });
          return;
        }
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toUpperCase();
        if (tag === "BR") return;
        if (tag === "TABLE" || tag === "FIGURE" || node.classList.contains("doc-video-wrap") || node.classList.contains("doc-callout")) {
          rawBlocks.push({ text: (node.innerText || "").trim(), html: node.outerHTML, isMedia: true });
          return;
        }
        if (tag === "OL" || tag === "UL") {
          const isOrdered = tag === "OL";
          let idx = 1;
          Array.from(node.children).forEach((li) => {
            const innerTxt = (li.innerText || "").trim();
            const innerHtml = (li.innerHTML || "").trim();
            if (innerTxt || innerHtml.includes("<img")) {
              const prefix = isOrdered && !/^\d+[\.\)]\s/.test(innerTxt) ? `${idx}. ` : "";
              rawBlocks.push({ text: prefix + innerTxt, html: prefix + innerHtml });
              idx++;
            }
          });
          return;
        }
        if (["P", "DIV", "H1", "H2", "H3", "H4", "BLOCKQUOTE"].includes(tag)) {
          // Jika berisi <br> di dalam 1 <p>/<div>, pecah per baris
          const hasBlockChild = Array.from(node.children).some((ch) =>
            ["P", "DIV", "OL", "UL", "TABLE", "FIGURE"].includes(ch.tagName.toUpperCase())
          );
          if (hasBlockChild) {
            Array.from(node.childNodes).forEach(extractBlocks);
            return;
          }
          const parts = node.innerHTML.split(/<br\s*\/?>/i);
          parts.forEach((pHtml) => {
            const tmp = document.createElement("div");
            tmp.innerHTML = pHtml;
            const txt = (tmp.innerText || tmp.textContent || "").trim();
            if (txt || pHtml.includes("<img") || pHtml.includes("<iframe")) {
              rawBlocks.push({ text: txt, html: pHtml.trim() });
            }
          });
          return;
        }
        Array.from(node.childNodes).forEach(extractBlocks);
      };

      Array.from(container.childNodes).forEach(extractBlocks);

      const questions = [];
      let current = null;

      const pushCurrent = () => {
        if (!current) return;
        const hasOpts = Object.values(current.options).some((v) => v && v.trim() !== "");
        if (hasOpts) {
          current.type = "mc";
          if (!["A", "B", "C", "D"].includes(current.correctAnswer)) {
            current.correctAnswer = "A";
          }
        } else {
          current.type = "short";
          delete current.options;
        }
        current.promptHtml = current.promptParts.join("");
        delete current.promptParts;
        if (current.promptHtml.trim()) {
          questions.push(current);
        }
        current = null;
      };

      const startNewQuestion = (cleanHtml) => {
        pushCurrent();
        current = {
          id: "q_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
          type: "mc",
          points: 10,
          promptParts: [cleanHtml ? `<p>${cleanHtml}</p>` : ""],
          options: { A: "", B: "", C: "", D: "" },
          correctAnswer: ""
        };
      };

      rawBlocks.forEach((blk) => {
        const text = blk.text || "";
        const html = blk.html || "";

        // 1. Cek baris Kunci Jawaban: "Kunci: A" / "Jawaban: B" / "Jawab: 12"
        const keyMatch = text.match(/^(?:kunci(?:\s+jawaban)?|jawaban|jawab|answer)\s*[:=\-]\s*(.+)$/i);
        if (keyMatch && current) {
          const val = keyMatch[1].trim();
          const letterOnly = val.match(/^([A-Da-d])(?:[\.\)\s]|$)/);
          const hasOptsSoFar = Object.values(current.options).some((v) => v);
          current.correctAnswer = (hasOptsSoFar && letterOnly) ? letterOnly[1].toUpperCase() : val;
          return;
        }

        // 2. Cek baris Pilihan Ganda: "A. teks", "*A. teks", "a) teks", "(B) teks"
        const optMatch = text.match(/^(\*?)\s*\(?([A-Da-d])[\.\)]\s+(.+)$/);
        if (optMatch && current) {
          const isStarred = optMatch[1] === "*";
          const letter = optMatch[2].toUpperCase();
          let valText = optMatch[3].trim();
          // Dukung tanda bintang di akhir juga: "5 cm *" atau "(Benar)"
          const endStar = /\s*(\*|\(benar\))$/i.test(valText);
          if (endStar) valText = valText.replace(/\s*(\*|\(benar\))$/i, "").trim();
          current.options[letter] = valText;
          if (isStarred || endStar) current.correctAnswer = letter;
          return;
        }

        // 3. Cek baris Nomor Soal Baru: "1. ...", "2) ...", "Soal 3: ..."
        const qMatch = text.match(/^(?:soal\s*)?(\d+)\s*[\.\)\:]\s*(.*)$/i);
        if (qMatch && !blk.isMedia) {
          // Bersihkan prefix nomor dari HTML sambil menjaga formatting (bold, italic, rumus)
          const strippedHtml = html.replace(/^\s*(?:<[^>]+>)*\s*(?:soal\s*)?\d+\s*[\.\)\:]\s*/i, "");
          startNewQuestion(strippedHtml || escHtml(qMatch[2] || ""));
          return;
        }

        // 4. Lanjutan paragraf / gambar / tabel / video untuk soal aktif
        if (!current) {
          startNewQuestion(blk.isMedia ? "" : html);
          if (blk.isMedia) current.promptParts.push(html);
        } else {
          current.promptParts.push(blk.isMedia ? html : `<p>${html}</p>`);
        }
      });

      pushCurrent();

      // Bagi rata bobot poin agar total pas 100
      if (questions.length > 0) {
        const basePts = Math.floor(100 / questions.length);
        let remainder = 100 - basePts * questions.length;
        questions.forEach((q) => {
          q.points = basePts + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder--;
        });
      }

      return questions;
    }
  };

  // ================= 3. GENERATOR PDF PRESTASI BER-KOP SEKOLAH =================
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  const KelasKitaPDF = {
    buildLeaderboardPdfHtml(header, className, rows, waliKelasName) {
      const namaSekolah = (header && header.namaSekolah) || "SEKOLAH KELASKITA";
      const alamatSekolah = (header && header.alamatSekolah) || "Alamat sekolah belum diatur";
      const kelasInfo = (header && header.kelasInfo) || "";
      const telepon = (header && header.telepon) ? ` · Telp: ${header.telepon}` : "";
      const kepala = (header && header.kepalaSekolah) || "";
      const tanggal = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });

      return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<title>Daftar Prestasi Kelas ${escHtml(className)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: 'Times New Roman', Georgia, serif; color: #111827; margin: 0; padding: 14px; font-size: 13px; }
  .kop { text-align: center; border-bottom: 3.5px double #0F172A; padding-bottom: 10px; margin-bottom: 16px; }
  .kop h1 { margin: 0; font-size: 20px; text-transform: uppercase; letter-spacing: 0.6px; }
  .kop p { margin: 3px 0 0; font-size: 12.5px; color: #334155; }
  .doc-title { text-align: center; margin: 14px 0 12px; }
  .doc-title h2 { margin: 0; font-size: 15.5px; text-transform: uppercase; text-decoration: underline; }
  .doc-title div { font-size: 12.5px; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-family: Arial, sans-serif; font-size: 12px; }
  th, td { border: 1px solid #334155; padding: 7px 8px; }
  th { background: #1E3A8A; color: #fff; text-align: center; }
  td.center { text-align: center; }
  tr:nth-child(even) td { background: #F8FAFC; }
  .rank-1 { background: #FEF9C3 !important; font-weight: bold; }
  .footer-sign { margin-top: 28px; display: flex; justify-content: space-between; font-size: 12.5px; }
  .sign-box { width: 42%; text-align: center; }
  .sign-space { height: 56px; }
</style>
</head>
<body>
  <div class="kop">
    <h1>${escHtml(namaSekolah)}</h1>
    <p>${escHtml(alamatSekolah)}${escHtml(telepon)}</p>
    ${kelasInfo ? `<p><b>${escHtml(kelasInfo)}</b></p>` : ""}
  </div>

  <div class="doc-title">
    <h2>DAFTAR PRESTASI &amp; PERINGKAT BELAJAR SISWA</h2>
    <div>Kelas: <b>${escHtml(className)}</b> &nbsp;|&nbsp; Dicetak tanggal: ${escHtml(tanggal)}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:48px;">Rank</th>
        <th style="width:110px;">NISN</th>
        <th>Nama Lengkap Siswa</th>
        <th style="width:80px;">Soal Selesai</th>
        <th style="width:85px;">Rata-Rata</th>
        <th style="width:130px;">Predikat &amp; Catatan</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map((r, idx) => `
        <tr class="${idx === 0 ? "rank-1" : ""}">
          <td class="center"><b>${idx + 1}</b></td>
          <td class="center">${escHtml(r.nisn)}</td>
          <td>${escHtml(r.namaLengkap)}${r.badgeLabel ? `<br/><small style="color:#92400E;font-weight:bold;">${escHtml(r.badgeLabel)}</small>` : ""}</td>
          <td class="center">${r.completedCount}</td>
          <td class="center"><b>${r.avgScore}</b></td>
          <td class="center">${escHtml(KelasKitaUtil.getPredikat(r.avgScore))}${r.achievementNote ? `<br/><small style="color:#334155;">${escHtml(r.achievementNote)}</small>` : ""}</td>
        </tr>
      `).join("")}
    </tbody>
  </table>

  <div class="footer-sign">
    <div class="sign-box">
      ${kepala ? `Mengetahui,<br/>Kepala Sekolah<div class="sign-space"></div><b>${escHtml(kepala)}</b>` : ""}
    </div>
    <div class="sign-box">
      ${escHtml(tanggal)}<br/>Wali Kelas ${escHtml(className)}
      <div class="sign-space"></div>
      <b>${escHtml(waliKelasName || "( ............................. )")}</b>
    </div>
  </div>
</body>
</html>`;
    },

    exportPdf(htmlContent, jobName = "Prestasi_KelasKita") {
      // Di APK Android -> gunakan Native Android PrintManager (Save as PDF)
      if (global.AndroidBridge && typeof global.AndroidBridge.printHtmlToPdf === "function") {
        global.AndroidBridge.printHtmlToPdf(htmlContent, jobName);
        return;
      }
      // Di Browser / Emulator -> buka jendela cetak PDF
      const w = global.open("", "_blank");
      if (w) {
        w.document.open();
        w.document.write(htmlContent);
        w.document.close();
        setTimeout(() => { try { w.print(); } catch (e) {} }, 300);
      }
    }
  };

  global.KelasKitaFX = KelasKitaFX;
  global.KelasKitaUtil = KelasKitaUtil;
  global.KelasKitaPDF = KelasKitaPDF;
})(window);
