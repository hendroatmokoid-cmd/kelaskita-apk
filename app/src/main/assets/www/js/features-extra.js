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
        <th style="width:130px;">Predikat</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map((r, idx) => `
        <tr class="${idx === 0 ? "rank-1" : ""}">
          <td class="center"><b>${idx + 1}</b></td>
          <td class="center">${escHtml(r.nisn)}</td>
          <td>${escHtml(r.namaLengkap)}</td>
          <td class="center">${r.completedCount}</td>
          <td class="center"><b>${r.avgScore}</b></td>
          <td class="center">${escHtml(KelasKitaUtil.getPredikat(r.avgScore))}</td>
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
