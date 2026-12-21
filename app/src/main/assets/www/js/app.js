/**
 * KelasKita — Aplikasi Pembelajaran Guru & Siswa (APK + Emulator)
 * Penyimpanan Data: Firebase Authentication + Cloud Firestore (dengan Fallback Mode Lokal Real-Time)
 */
(function () {
  "use strict";

  const DB = window.KelasKitaDB;
  const appEl = document.getElementById("app");
  const modalOverlay = document.getElementById("modal-overlay");
  const modalSheet = document.getElementById("modal-sheet");
  const announcementOverlay = document.getElementById("announcement-overlay");
  const notifBanner = document.getElementById("android-notif-banner");
  let activePaymentPollTimer = null;
  let lastAnnouncementSig = "";

  const urlParams = new URLSearchParams(window.location.search);
  const rawAppParam = (urlParams.get("app") || urlParams.get("role") || "guru").toLowerCase();
  const APP_MODE = ["guru", "siswa", "developer"].includes(rawAppParam) ? rawAppParam : "guru";
  const DEVICE_SLOT = urlParams.get("device") || APP_MODE;
  const SESSION_KEY = "kelaskita_session_" + APP_MODE + "_" + DEVICE_SLOT;
  const PENDING_APPROVAL_KEY = "kelaskita_pending_approval_" + APP_MODE;
  let activeUnsubs = [];
  let approvalUnsub = null;
  let promoSlideTimer = null;

  // State global aplikasi
  const state = {
    user: null,
    dbMode: "local",
    // Auth UI (dikunci sesuai aplikasi: guru / siswa / developer)
    authRole: APP_MODE,
    authMode: "login", // "login" | "register"
    pendingApprovalBanner: null,
    logoTapCount: 0,
    logoTapTimer: null,
    // Data tersinkronisasi dari Firestore
    users: [],
    allowedIds: [],
    schoolHeader: null,
    appVersionConfig: null,
    githubReleaseConfig: null,
    appThemes: null,
    aiProConfig: null,
    libraryConfig: null,
    subjects: [],
    materials: [],
    quizzes: [],
    materialLogs: [],
    quizSubmissions: [],
    prestasi: [],
    announcements: [],
    notifications: [],
    payments: [],
    apiKeyPool: [],
    manualLibraryBooks: [],
    bloggerBooks: [],
    bloggerBooksLoadedUrl: "",
    bloggerLoading: false,
    bloggerError: "",
    libraryUnlocks: [],
    libFilter: "all", // "all" | "free" | "paid"
    libSearch: "",
    readingBook: null,
    readerTheme: "light", // "light" | "sepia" | "dark"
    readerFontSize: 15,
    classes: [],
    // AI Studio Guru Pro
    aiTab: "chat",
    aiChatMessages: [],
    aiBusy: false,
    aiAudioUrl: null,
    // Developer sub-tab tambahan
    devUsersSubTab: "biodata",
    devDataSubTab: "library",
    // Navigasi
    tab: "home",
    monitorSubTab: "materials",
    selectedMonitorMaterialId: null,
    selectedMonitorQuizId: null,
    selectedPrestasiClass: null,
    // Editor Materi
    materialStep: "list", // "list" | "pick_subject" | "editor"
    editingMaterial: null,
    materialWordEditor: null,
    // Editor Soal
    quizStep: "list", // "list" | "pick_subject" | "editor"
    quizInputMode: "word", // "word" (1 lembar MS Word copy-paste 10+ soal) | "items" (per butir)
    editingQuiz: null,
    quizDescEditor: null,
    quizWordSheetEditor: null,
    quizQuestionEditors: {},
    // Siswa Viewer / Game Quiz Runner & Anti-Curang
    viewingMaterialId: null,
    takingQuizId: null,
    studentQuizAnswers: {},
    examStarted: false,
    examCurrentIdx: 0,
    examQuestionsOrdered: [],
    examViolations: [],
    examIsRetry: false,
    reviewFilter: null, // null | "wrong" | "all"
    // Developer sub-tab
    devTab: "overview",
    devSearch: "",
    devRoleFilter: "all",
    whitelistFilter: "all",
    // Notifikasi
    seenNotifIds: new Set(),
    notifReady: false,
    activeBannerNotif: null,
    bannerTimer: null
  };

  // ================= UTILITAS FORMAT & HELPER =================

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.77 21.77 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.94 10.94 0 0 1 12 5c7 0 11 7 11 7a21.8 21.8 0 0 1-3.17 4.24"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

  function renderPasswordFieldHtml({ id, placeholder = "Masukkan password", value = "", required = false, minlength = null }) {
    const reqAttr = required ? " required" : "";
    const minAttr = minlength ? ` minlength="${Number(minlength)}"` : "";
    return `
      <div class="password-input-wrap">
        <input type="password" class="form-control" id="${esc(id)}" value="${esc(value)}" placeholder="${esc(placeholder)}"${minAttr}${reqAttr} />
        <button type="button" class="password-toggle-btn" data-toggle-pass="${esc(id)}" aria-label="Tampilkan password" aria-pressed="false" title="Tampilkan / sembunyikan password">
          ${EYE_OPEN_SVG}
        </button>
      </div>
    `;
  }

  document.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-toggle-pass]") : null;
    if (!btn) return;
    const targetId = btn.getAttribute("data-toggle-pass");
    const inp = targetId ? document.getElementById(targetId) : null;
    if (!inp) return;
    const reveal = inp.type === "password";
    inp.type = reveal ? "text" : "password";
    btn.classList.toggle("is-visible", reveal);
    btn.setAttribute("aria-pressed", reveal ? "true" : "false");
    btn.setAttribute("aria-label", reveal ? "Sembunyikan password" : "Tampilkan password");
    btn.innerHTML = reveal ? EYE_OFF_SVG : EYE_OPEN_SVG;
  });

  function clearActivePaymentPoll() {
    if (activePaymentPollTimer) {
      clearInterval(activePaymentPollTimer);
      activePaymentPollTimer = null;
    }
  }

  function formatDateTime(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function formatShortDate(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function formatCountdown(deadlineIso) {
    const diff = new Date(deadlineIso).getTime() - DB.nowMs();
    if (diff <= 0) return { expired: true, text: "WAKTU HABIS" };
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (days > 0) return { expired: false, text: `${days}h ${pad(hrs)}j ${pad(mins)}m ${pad(secs)}d` };
    return { expired: false, text: `${pad(hrs)}:${pad(mins)}:${pad(secs)}` };
  }

  function showToast(msg, type = "") {
    const c = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = "toast" + (type ? " toast-" + type : "");
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function playNotifSound(isWarning = false) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = isWarning ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(isWarning ? 520 : 880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(isWarning ? 320 : 1174, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.32);
    } catch (e) {}
  }

  function triggerAndroidNotification(notif) {
    if (window.AndroidBridge && typeof window.AndroidBridge.showNotification === "function") {
      try {
        window.AndroidBridge.showNotification(
          notif.id || "",
          notif.title || "KelasKita",
          notif.body || "",
          notif.type || "general",
          notif.refId || ""
        );
      } catch (e) {}
    }

    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(notif.title || "KelasKita", { body: notif.body || "" });
      } catch (e) {}
    }

    const icons = { material: "📘", quiz: "📝", warning: "⚠️", submission: "✅", pro_status: "👑", approval: "✅" };
    const tags = {
      material: "MATERI BARU",
      quiz: "SOAL & TUGAS BARU",
      warning: "PERINGATAN PENTING",
      submission: "TUGAS DIKUMPULKAN",
      pro_status: "KELASKITA PRO",
      approval: "PERSETUJUAN AKUN"
    };
    document.getElementById("anb-icon").textContent = icons[notif.type] || "🔔";
    const tagEl = document.getElementById("anb-tag");
    if (tagEl) tagEl.textContent = tags[notif.type] || "KELASKITA";
    document.getElementById("anb-title").textContent = notif.title || "Notifikasi Baru";
    document.getElementById("anb-text").textContent = notif.body || "";
    document.getElementById("anb-time").textContent = "Baru saja";

    // Reset animasi progress bar bawah notifikasi
    const progEl = document.getElementById("anb-progress");
    if (progEl) {
      progEl.style.animation = "none";
      void progEl.offsetWidth;
      progEl.style.animation = "notifShrinkBar 6.5s linear forwards";
    }

    notifBanner.className = "android-notif-banner notif-" + (notif.type || "material");
    state.activeBannerNotif = notif;
    playNotifSound(notif.type === "warning");

    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "KELASKITA_ANDROID_NOTIF",
          device: DEVICE_SLOT,
          notif
        }, "*");
      }
    } catch (e) {}

    clearTimeout(state.bannerTimer);
    state.bannerTimer = setTimeout(() => {
      notifBanner.classList.add("hidden");
    }, 6500);
  }

  notifBanner.addEventListener("click", (e) => {
    if (e.target && e.target.id === "anb-close") {
      notifBanner.classList.add("hidden");
      return;
    }
    notifBanner.classList.add("hidden");
    if (state.activeBannerNotif) {
      openNotificationTarget(state.activeBannerNotif);
    }
  });

  const APP_INFO = {
    name: APP_MODE === "guru" ? "KelasKita Guru" : (APP_MODE === "siswa" ? "KelasKita Siswa" : "KelasKita Developer"),
    version: "2.4.0",
    creator: "Hendro Atmoko",
    address: "Kemasan RT 02 RW 03",
    postalCode: "57555",
    regency: "Sukoharjo",
    facebook: "https://www.facebook.com/hendroatmoko.official"
  };

  function formatRupiah(amount) {
    const n = Number(amount) || 0;
    return "Rp " + n.toLocaleString("id-ID");
  }

  function calcProPricing(cfg) {
    const priceAi = Number(cfg && cfg.priceAi) || 100000;
    const priceNotif = Number(cfg && cfg.priceNotif) || 75000;
    const discPct = (cfg && cfg.bundleDiscountPct !== undefined) ? Number(cfg.bundleDiscountPct) : 35;
    const normalTotal = priceAi + priceNotif;
    const bundlePrice = Math.round(normalTotal * (100 - discPct) / 100);
    const savedAmount = normalTotal - bundlePrice;
    const specialAiPrice = Math.round(priceAi * (100 - discPct) / 100);
    const specialNotifPrice = Math.round(priceNotif * (100 - discPct) / 100);
    return { priceAi, priceNotif, discPct, normalTotal, bundlePrice, savedAmount, specialAiPrice, specialNotifPrice };
  }

  function hasGuruProAI(user) {
    if (!user) return false;
    if (user.proAiEnabled !== undefined) {
      if (!user.proAiEnabled) return false;
      if (user.proAiForever || Number(user.proAiDays) === 9999 || !user.proAiExpiresAt) return true;
      return DB.nowMs() < new Date(user.proAiExpiresAt).getTime();
    }
    // Fallback akun lama
    if (!user.isPro) return false;
    if (user.proExpiresAt && DB.nowMs() >= new Date(user.proExpiresAt).getTime()) return false;
    return !user.proPlan || user.proPlan === "ai" || user.proPlan === "bundle";
  }

  function hasGuruProNotif(user) {
    if (!user) return false;
    if (user.proNotifEnabled !== undefined) {
      if (!user.proNotifEnabled) return false;
      if (user.proNotifForever || Number(user.proNotifDays) === 9999 || !user.proNotifExpiresAt) return true;
      return DB.nowMs() < new Date(user.proNotifExpiresAt).getTime();
    }
    // Fallback akun lama
    if (!user.isPro) return false;
    if (user.proExpiresAt && DB.nowMs() >= new Date(user.proExpiresAt).getTime()) return false;
    return user.proPlan === "notif" || user.proPlan === "bundle";
  }

  function getGuruProFeatureInfo(user, feature) {
    if (!user) return { active: false, forever: false, days: 30, startedAt: null, expiresAt: null, label: "Tidak Aktif" };
    const isAi = feature === "ai";
    const active = isAi ? hasGuruProAI(user) : hasGuruProNotif(user);
    const hasNew = isAi ? (user.proAiEnabled !== undefined) : (user.proNotifEnabled !== undefined);
    const forever = hasNew
      ? !!(isAi ? (user.proAiForever || Number(user.proAiDays) === 9999) : (user.proNotifForever || Number(user.proNotifDays) === 9999))
      : (active && !user.proExpiresAt);
    const days = hasNew
      ? (Number(isAi ? user.proAiDays : user.proNotifDays) || 30)
      : 30;
    const startedAt = hasNew ? (isAi ? user.proAiStartedAt : user.proNotifStartedAt) : user.proStartedAt;
    const expiresAt = hasNew ? (isAi ? user.proAiExpiresAt : user.proNotifExpiresAt) : user.proExpiresAt;
    let label = "Tidak Aktif";
    let periodeText = "";
    if (active) {
      label = forever ? "♾️ Selamanya" : formatProRemaining(expiresAt);
      periodeText = forever ? "Selamanya" : `${days} hari · ${formatProRemaining(expiresAt)}`;
    } else if (expiresAt && DB.nowMs() >= new Date(expiresAt).getTime()) {
      label = "⌛ Masa Aktif Habis";
    }
    return { active, forever, days, startedAt, expiresAt, label, periodeText };
  }

  function getEffectiveGuruApiKey(user) {
    if (user && user.customApiKey && String(user.customApiKey).trim()) {
      return String(user.customApiKey).trim();
    }
    return (state.aiProConfig && state.aiProConfig.apiKey) ? String(state.aiProConfig.apiKey).trim() : "";
  }

  function renderGuruBadgesHtml(user, size = "sm") {
    if (!user || user.role !== "guru") return "";
    const hasAi = hasGuruProAI(user);
    const hasNotif = hasGuruProNotif(user);
    if (!hasAi && !hasNotif) return "";
    const sz = size === "lg" ? " lg" : "";
    const blueCheckSvg = hasNotif
      ? `<span class="wa-verified-badge${sz}" title="PRO Notifikasi Aktif"><svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="#1D9BF0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"/><path fill="#FFFFFF" d="M10.54 16.2L6.8 12.46l1.41-1.41 2.33 2.33 5.25-5.25 1.41 1.41-6.66 6.66z"/></svg></span>`
      : "";
    const proTag = hasAi
      ? `<span class="pro-premium-badge${sz}" title="PRO AI Aktif">PRO</span>`
      : "";
    return `<span class="guru-badges-group">${blueCheckSvg}${proTag}</span>`;
  }

  function renderGuruNameWithBadges(user, { size = "sm", centered = false } = {}) {
    const name = esc((user && user.namaLengkap) || "");
    const badges = renderGuruBadgesHtml(user, size);
    return `<span class="name-with-badges${centered ? " centered" : ""}"><span class="name-ellipsis">${name}</span>${badges}</span>`;
  }

  const THEME_PRESETS = [
    { name: "Biru Klasik", primary: "#1D4ED8", dark: "#1E3A8A" },
    { name: "Hijau Zamrud", primary: "#059669", dark: "#065F46" },
    { name: "Ungu Royal", primary: "#7C3AED", dark: "#4C1D95" },
    { name: "Merah Marun", primary: "#DC2626", dark: "#991B1B" },
    { name: "Tosca Modern", primary: "#0891B2", dark: "#155E75" },
    { name: "Oranye Senja", primary: "#EA580C", dark: "#9A3412" },
    { name: "Abu Gelap", primary: "#334155", dark: "#0F172A" }
  ];

  function applyAppTheme() {
    const defaults = {
      guru: { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: "KelasKita Guru", welcomeBanner: "" },
      siswa: { primary: "#059669", primaryDark: "#065F46", appTitle: "KelasKita Siswa", welcomeBanner: "" },
      developer: { primary: "#334155", primaryDark: "#0F172A", appTitle: "KelasKita Developer", welcomeBanner: "" }
    };
    const t = (state.appThemes && state.appThemes[APP_MODE]) || defaults[APP_MODE] || defaults.guru;
    const root = document.documentElement.style;
    root.setProperty("--primary", t.primary || defaults[APP_MODE].primary);
    root.setProperty("--primary-dark", t.primaryDark || defaults[APP_MODE].primaryDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", t.primary || defaults[APP_MODE].primary);
    document.title = t.appTitle || APP_INFO.name;
  }

  function renderPromoSliderHtml(sliderId, slides) {
    if (!slides || !slides.length) return "";
    return `
      <div class="promo-slider-wrap" id="${sliderId}">
        <div class="promo-track">
          ${slides.map((s, idx) => `
            <div class="promo-slide ${s.color || "ps-blue"}">
              <div>
                <div class="promo-tag">${s.tag}</div>
                <h3 class="promo-title">${s.title}</h3>
                <p class="promo-desc">${s.desc}</p>
              </div>
              ${s.ctaText ? `<button type="button" class="promo-cta" data-slide-cta="${idx}">${s.ctaText}</button>` : ""}
            </div>
          `).join("")}
        </div>
        <div class="promo-dots">
          ${slides.map((_, idx) => `<button type="button" class="promo-dot ${idx === 0 ? "active" : ""}" data-slide-dot="${idx}"></button>`).join("")}
        </div>
      </div>
    `;
  }

  function mountPromoSlider(sliderId, slides) {
    clearInterval(promoSlideTimer);
    const wrap = document.getElementById(sliderId);
    if (!wrap || !slides || !slides.length) return;
    const track = wrap.querySelector(".promo-track");
    const dots = Array.from(wrap.querySelectorAll(".promo-dot"));
    let cur = 0;

    const goTo = (idx) => {
      cur = ((idx % slides.length) + slides.length) % slides.length;
      track.scrollTo({ left: cur * track.clientWidth, behavior: "smooth" });
      dots.forEach((d, i) => d.classList.toggle("active", i === cur));
    };

    dots.forEach((d, i) => { d.onclick = () => goTo(i); });
    wrap.querySelectorAll("[data-slide-cta]").forEach((btn) => {
      const i = parseInt(btn.dataset.slideCta, 10);
      btn.onclick = () => { if (slides[i] && slides[i].onClick) slides[i].onClick(); };
    });

    track.addEventListener("scroll", () => {
      if (!track.clientWidth) return;
      const idx = Math.round(track.scrollLeft / track.clientWidth);
      if (idx !== cur && idx >= 0 && idx < slides.length) {
        cur = idx;
        dots.forEach((d, i) => d.classList.toggle("active", i === cur));
      }
    });

    promoSlideTimer = setInterval(() => {
      if (!document.body.contains(wrap)) { clearInterval(promoSlideTimer); return; }
      goTo(cur + 1);
    }, 4500);
  }

  function isGuruProActive(user) {
    return hasGuruProAI(user) || hasGuruProNotif(user);
  }

  function formatProRemaining(expiresIso) {
    if (!expiresIso) return "♾️ Selamanya";
    const diff = new Date(expiresIso).getTime() - DB.nowMs();
    if (diff <= 0) return "Sudah Berakhir";
    const days = Math.floor(diff / 86400000);
    const hrs = Math.floor((diff % 86400000) / 3600000);
    if (days > 0) return `Sisa ${days} hari ${hrs} jam`;
    const mins = Math.floor((diff % 3600000) / 60000);
    return `Sisa ${hrs} jam ${mins} menit`;
  }

  function openActivateProModal(guruUser) {
    if (!guruUser) return;
    const aiInfo = getGuruProFeatureInfo(guruUser, "ai");
    const notifInfo = getGuruProFeatureInfo(guruUser, "notif");
    const reqPlan = guruUser.proRequested ? (guruUser.proRequestedPlan || "bundle") : "";

    // Jika sedang ada pengajuan baru, otomatis centang sesuai yang diajukan guru
    const initAiChecked = aiInfo.active || reqPlan === "ai" || reqPlan === "bundle";
    const initNotifChecked = notifInfo.active || reqPlan === "notif" || reqPlan === "bundle";
    const initAiDays = guruUser.proAiDays !== undefined ? Number(guruUser.proAiDays) : 30;
    const initNotifDays = guruUser.proNotifDays !== undefined ? Number(guruUser.proNotifDays) : 30;

    openModal(`
      <div class="card-header">
        <h3 class="card-title">👑 Atur Masa Aktif PRO (AI &amp; Notif)</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ap-close">✕</button>
      </div>
      <div class="alert-box alert-info" style="font-size:12px;padding:8px 10px;">
        <div>
          <b>Guru:</b> ${esc(guruUser.namaLengkap)} (NISP ${esc(guruUser.nisp)})<br/>
          <b>✨ AI saat ini:</b> ${esc(aiInfo.label)}<br/>
          <b>🔔 Notif saat ini:</b> ${esc(notifInfo.label)}
          ${reqPlan ? `<br/><span style="color:#B45309;font-weight:700;">📩 Pengajuan guru: Paket ${reqPlan.toUpperCase()}</span>` : ""}
        </div>
      </div>
      <form id="activate-pro-form">
        <!-- PENGATURAN FITUR AI -->
        <div style="border:1.5px solid #BFDBFE;background:#EFF6FF;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
          <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:13px;color:#1E3A8A;cursor:pointer;margin-bottom:8px;">
            <input type="checkbox" id="ap-ai-en" ${initAiChecked ? "checked" : ""} /> ✨ Aktifkan Fitur PRO AI (Chat &amp; TTS)
          </label>
          <div class="form-group" style="margin-bottom:6px;">
            <label class="form-label" style="font-size:11.5px;">Masa Aktif AI (Hari — isi <b>9999</b> = Selamanya)</label>
            <input type="number" class="form-control" id="ap-ai-days" value="${initAiDays}" min="1" max="9999" required />
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px;">
              <button type="button" class="demo-chip" data-set-ai="7">7 hr</button>
              <button type="button" class="demo-chip" data-set-ai="30">30 hr</button>
              <button type="button" class="demo-chip" data-set-ai="90">90 hr</button>
              <button type="button" class="demo-chip" data-set-ai="120">120 hr</button>
              <button type="button" class="demo-chip" data-set-ai="360">360 hr</button>
              <button type="button" class="demo-chip" data-set-ai="9999" style="background:#FEF3C7;color:#92400E;font-weight:800;">♾️ 9999 (Selamanya)</button>
            </div>
            <div id="ap-ai-preview" style="font-size:11.5px;color:#1D4ED8;font-weight:700;margin-top:5px;"></div>
          </div>
        </div>

        <!-- PENGATURAN FITUR NOTIFIKASI -->
        <div style="border:1.5px solid #DDD6FE;background:#F5F3FF;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
          <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:13px;color:#5B21B6;cursor:pointer;margin-bottom:8px;">
            <input type="checkbox" id="ap-notif-en" ${initNotifChecked ? "checked" : ""} /> 🔔 Aktifkan Fitur PRO Notifikasi Siswa
          </label>
          <div class="form-group" style="margin-bottom:6px;">
            <label class="form-label" style="font-size:11.5px;">Masa Aktif Notif (Hari — isi <b>9999</b> = Selamanya)</label>
            <input type="number" class="form-control" id="ap-notif-days" value="${initNotifDays}" min="1" max="9999" required />
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px;">
              <button type="button" class="demo-chip" data-set-notif="7">7 hr</button>
              <button type="button" class="demo-chip" data-set-notif="30">30 hr</button>
              <button type="button" class="demo-chip" data-set-notif="90">90 hr</button>
              <button type="button" class="demo-chip" data-set-notif="120">120 hr</button>
              <button type="button" class="demo-chip" data-set-notif="360">360 hr</button>
              <button type="button" class="demo-chip" data-set-notif="9999" style="background:#FEF3C7;color:#92400E;font-weight:800;">♾️ 9999 (Selamanya)</button>
            </div>
            <div id="ap-notif-preview" style="font-size:11.5px;color:#6D28D9;font-weight:700;margin-top:5px;"></div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">🔑 API Key Khusus Guru Ini (Opsional — Hemat Kuota!)</label>
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-control" id="ap-custom-key" value="${esc(guruUser.customApiKey || "")}" placeholder="Kosongkan untuk pakai API Key Global" />
            ${(() => {
              const availCnt = (state.apiKeyPool || []).filter((k) => k.status === "available").length;
              return `<button type="button" class="btn btn-xs btn-primary" id="ap-claim-stock" title="Ambil 1 API Key otomatis dari Gudang Stok" ${availCnt === 0 ? "disabled" : ""}>🎲 Stok (${availCnt})</button>`;
            })()}
          </div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Isi API Key Gemini tersendiri atau klik <b>🎲 Stok</b> untuk mengambil 1 API Key cadangan secara otomatis.</div>
        </div>
        <button type="submit" class="btn btn-warning btn-block">💾 Simpan Pengaturan Masa Aktif PRO</button>
      </form>
    `);

    document.getElementById("ap-close").onclick = closeModal;

    const claimStockBtn = document.getElementById("ap-claim-stock");
    if (claimStockBtn) {
      claimStockBtn.onclick = async () => {
        claimStockBtn.disabled = true;
        claimStockBtn.textContent = "⏳";
        const claimed = await DB.claimApiKeyFromPool(guruUser.id, guruUser.namaLengkap);
        if (claimed && claimed.apiKey) {
          document.getElementById("ap-custom-key").value = claimed.apiKey;
          showToast("1 API Key berhasil diambil dari Gudang Stok! Klik Simpan untuk menerapkan.", "success");
          claimStockBtn.textContent = "✅ Diambil";
        } else {
          showToast("Stok API Key sedang kosong. Tambahkan dulu di Gudang Stok API Key.", "error");
          claimStockBtn.textContent = "🎲 Stok (0)";
        }
      };
    }

    const aiEnEl = document.getElementById("ap-ai-en");
    const aiDaysEl = document.getElementById("ap-ai-days");
    const aiPrevEl = document.getElementById("ap-ai-preview");
    const notifEnEl = document.getElementById("ap-notif-en");
    const notifDaysEl = document.getElementById("ap-notif-days");
    const notifPrevEl = document.getElementById("ap-notif-preview");

    const updatePreviews = () => {
      const aDays = parseInt(aiDaysEl.value, 10) || 0;
      if (!aiEnEl.checked) {
        aiPrevEl.textContent = "⏹️ Fitur AI akan DINONAKTIFKAN (centang tidak aktif).";
      } else if (aDays === 9999) {
        aiPrevEl.textContent = "♾️ Aktif SELAMANYA (hingga nominal diubah atau centang dimatikan).";
      } else if (aDays > 0) {
        const endD = new Date(DB.nowMs() + aDays * 86400 * 1000);
        aiPrevEl.textContent = `⏳ Aktif ${aDays} hari (berakhir ${endD.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })}).`;
      } else {
        aiPrevEl.textContent = "⚠️ Masukkan jumlah hari minimal 1 (atau 9999 untuk selamanya).";
      }

      const nDays = parseInt(notifDaysEl.value, 10) || 0;
      if (!notifEnEl.checked) {
        notifPrevEl.textContent = "⏹️ Fitur Notifikasi akan DINONAKTIFKAN (centang tidak aktif).";
      } else if (nDays === 9999) {
        notifPrevEl.textContent = "♾️ Aktif SELAMANYA (hingga nominal diubah atau centang dimatikan).";
      } else if (nDays > 0) {
        const endD = new Date(DB.nowMs() + nDays * 86400 * 1000);
        notifPrevEl.textContent = `⏳ Aktif ${nDays} hari (berakhir ${endD.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })}).`;
      } else {
        notifPrevEl.textContent = "⚠️ Masukkan jumlah hari minimal 1 (atau 9999 untuk selamanya).";
      }
    };

    aiEnEl.onchange = updatePreviews;
    aiDaysEl.oninput = updatePreviews;
    notifEnEl.onchange = updatePreviews;
    notifDaysEl.oninput = updatePreviews;

    modalSheet.querySelectorAll("[data-set-ai]").forEach((b) => {
      b.onclick = () => { aiDaysEl.value = b.dataset.setAi; aiEnEl.checked = true; updatePreviews(); };
    });
    modalSheet.querySelectorAll("[data-set-notif]").forEach((b) => {
      b.onclick = () => { notifDaysEl.value = b.dataset.setNotif; notifEnEl.checked = true; updatePreviews(); };
    });
    updatePreviews();

    document.getElementById("activate-pro-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const aiEnabled = !!aiEnEl.checked;
      const aiDays = parseInt(aiDaysEl.value, 10) || 30;
      const notifEnabled = !!notifEnEl.checked;
      const notifDays = parseInt(notifDaysEl.value, 10) || 30;
      const customApiKey = document.getElementById("ap-custom-key").value;

      await DB.saveGuruProFeatures(guruUser.id, {
        aiEnabled,
        aiDays,
        notifEnabled,
        notifDays,
        customApiKey
      });
      closeModal();
      showToast(`Masa aktif PRO untuk ${guruUser.namaLengkap} berhasil disimpan!`, "success");
    };
  }

  function openManualPaymentModal(plan) {
    const cfg = state.aiProConfig || {};
    const pr = calcProPricing(cfg);
    const planMeta = {
      bundle: { dbPlan: "bundle", name: `Paket Bundel (AI + Notif · Diskon ${pr.discPct}%)`, amount: pr.bundlePrice },
      ai: { dbPlan: "ai", name: "Paket PRO AI (Chat & TTS)", amount: pr.priceAi },
      notif: { dbPlan: "notif", name: "Paket PRO Notifikasi Siswa", amount: pr.priceNotif },
      ai_special: { dbPlan: "ai", name: `Penawaran Spesial PRO AI (Diskon ${pr.discPct}%)`, amount: pr.specialAiPrice },
      notif_special: { dbPlan: "notif", name: `Penawaran Spesial PRO Notifikasi (Diskon ${pr.discPct}%)`, amount: pr.specialNotifPrice }
    }[plan] || { dbPlan: "bundle", name: "Paket Bundel PRO", amount: pr.bundlePrice };

    const uniqueCode = Math.floor(101 + Math.random() * 388);
    const totalPay = (Number(planMeta.amount) || 0) + uniqueCode;
    let proofDataUrl = "";

    const bankName = (cfg.bankName || "").trim() || "BCA";
    const bankAccNum = (cfg.bankAccountNumber || "").trim() || "0941487423";
    const gopayNum = (cfg.gopayNumber || "").trim() || "085725157969";
    const ovoNum = (cfg.ovoNumber || "").trim() || "085725157969";
    const danaNum = (cfg.danaNumber || "").trim() || "085725157969";
    const hasBank = !!bankAccNum;
    const hasGopay = !!gopayNum;
    const hasOvo = !!ovoNum;
    const hasDana = !!danaNum;
    const hasQris = !!(cfg.qrisImageUrl && cfg.qrisImageUrl.trim());
    const holderName = (cfg.bankAccountHolder || "").trim() || "Hendro Atmoko";
    const ewHolder = (cfg.ewalletHolder || "").trim() || holderName;
    const tripayUrl = (cfg.tripayWorkerUrl || "https://pay.mediakemasan.web.id").trim().replace(/\/+$/, "");
    const canTripayPro = !!(cfg.tripayEnabled && cfg.tripayQrisForPro && tripayUrl);

    clearActivePaymentPoll();
    openModal(`
      <div class="card-header">
        <h3 class="card-title">${canTripayPro ? "💳 Pembayaran QRIS Tripay / Transfer" : "💳 Pembayaran BCA / GoPay / OVO / DANA"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="mp-close">✕</button>
      </div>

      ${canTripayPro ? `
        <div class="pay-mode-tabs">
          <button type="button" class="pay-mode-tab active" id="mp-tab-qris">⚡ QRIS Otomatis (Tripay)</button>
          <button type="button" class="pay-mode-tab" id="mp-tab-manual">🏦 Transfer Manual (0%)</button>
        </div>
        <div id="mp-panel-qris">
          <div class="qris-tripay-box">
            <div style="font-size:12px;font-weight:800;color:#1E3A8A;">${esc(planMeta.name)}</div>
            <div style="font-size:23px;font-weight:900;color:#1D4ED8;margin:4px 0;">${formatRupiah(planMeta.amount)}</div>
            <div style="font-size:11.5px;color:#475569;margin-bottom:10px;">
              Scan QRIS dari m-Banking / DANA / GoPay / OVO / ShopeePay. Status diverifikasi otomatis oleh Tripay!
            </div>
            <div id="mp-qris-stage">
              <button type="button" class="btn btn-primary btn-block" id="mp-gen-qris">⚡ Buat Kode QRIS Sekarang</button>
            </div>
          </div>
        </div>
      ` : ""}

      <div id="mp-panel-manual" class="${canTripayPro ? "hidden" : ""}">
      <div style="background:linear-gradient(135deg,#EFF6FF,#DBEAFE);border:1.5px solid #93C5FD;border-radius:13px;padding:11px 12px;margin-bottom:10px;text-align:center;">
        <div style="font-size:11.5px;color:#1E3A8A;font-weight:700;">${esc(planMeta.name)}</div>
        <div style="font-size:23px;font-weight:900;color:#1D4ED8;margin:3px 0;">${formatRupiah(totalPay)}</div>
        <div style="font-size:11px;color:#334155;">
          Harga ${formatRupiah(planMeta.amount)} + Kode Unik <b>${uniqueCode}</b> (transfer sesuai nominal ini agar cepat diverifikasi!)
        </div>
        <button type="button" class="btn btn-xs btn-primary" id="mp-copy-total" style="margin-top:6px;">📋 Salin Nominal Persis (${totalPay})</button>
      </div>

      ${hasBank ? `
        <div style="background:#EFF6FF;border:1.5px solid #BFDBFE;border-radius:11px;padding:10px 12px;margin-bottom:8px;">
          <div style="font-weight:800;font-size:12px;color:#1E3A8A;margin-bottom:3px;">🏦 Transfer Bank ${esc(bankName)}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:16px;font-weight:900;letter-spacing:0.8px;color:#0F172A;">${esc(bankAccNum)}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">a.n. <b>${esc(holderName)}</b></div>
            </div>
            <button type="button" class="btn btn-xs btn-primary" data-copy-txt="${esc(bankAccNum)}">📋 Salin</button>
          </div>
        </div>
      ` : ""}

      ${hasGopay ? `
        <div style="background:#ECFDF5;border:1.5px solid #A7F3D0;border-radius:11px;padding:10px 12px;margin-bottom:8px;">
          <div style="font-weight:800;font-size:12px;color:#065F46;margin-bottom:3px;">💚 Transfer GoPay</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:16px;font-weight:900;letter-spacing:0.8px;color:#065F46;">${esc(gopayNum)}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">a.n. <b>${esc(ewHolder)}</b></div>
            </div>
            <button type="button" class="btn btn-xs btn-success" data-copy-txt="${esc(gopayNum)}">📋 Salin</button>
          </div>
        </div>
      ` : ""}

      ${hasOvo ? `
        <div style="background:#F5F3FF;border:1.5px solid #DDD6FE;border-radius:11px;padding:10px 12px;margin-bottom:8px;">
          <div style="font-weight:800;font-size:12px;color:#5B21B6;margin-bottom:3px;">💜 Transfer OVO</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:16px;font-weight:900;letter-spacing:0.8px;color:#5B21B6;">${esc(ovoNum)}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">a.n. <b>${esc(ewHolder)}</b></div>
            </div>
            <button type="button" class="btn btn-xs btn-purple" data-copy-txt="${esc(ovoNum)}">📋 Salin</button>
          </div>
        </div>
      ` : ""}

      ${hasDana ? `
        <div style="background:#E0F2FE;border:1.5px solid #7DD3FC;border-radius:11px;padding:10px 12px;margin-bottom:8px;">
          <div style="font-weight:800;font-size:12px;color:#0369A1;margin-bottom:3px;">💙 Transfer DANA</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:16px;font-weight:900;letter-spacing:0.8px;color:#0369A1;">${esc(danaNum)}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">a.n. <b>${esc(ewHolder)}</b></div>
            </div>
            <button type="button" class="btn btn-xs btn-primary" data-copy-txt="${esc(danaNum)}">📋 Salin</button>
          </div>
        </div>
      ` : ""}

      ${hasQris ? `
        <div style="text-align:center;background:#fff;border:1.5px solid #CBD5E1;border-radius:12px;padding:10px;margin-bottom:8px;">
          <div style="font-weight:800;font-size:12px;color:#0F172A;margin-bottom:6px;">📱 Scan QRIS</div>
          <img src="${esc(cfg.qrisImageUrl)}" alt="QRIS" style="max-width:210px;width:100%;border-radius:10px;border:1px solid #E2E8F0;" />
          <div style="margin-top:6px;">
            <a href="${esc(cfg.qrisImageUrl)}" download="QRIS-KelasKita.jpg" class="btn btn-xs btn-soft" style="text-decoration:none;">⬇️ Simpan Gambar QRIS</a>
          </div>
        </div>
      ` : ""}

      <form id="mp-submit-form" style="border-top:1px dashed #CBD5E1;padding-top:10px;margin-top:6px;">
        <div class="form-group">
          <label class="form-label">Metode Pembayaran yang Anda Gunakan *</label>
          <select class="form-control" id="mp-method">
            <option value="Bank BCA">🏦 Transfer Bank BCA</option>
            <option value="GoPay">💚 GoPay</option>
            <option value="OVO">💜 OVO</option>
            <option value="DANA">💙 DANA</option>
            ${hasQris ? `<option value="QRIS">📱 QRIS</option>` : ""}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">📸 Upload Screenshot Bukti Transfer *</label>
          <input type="file" accept="image/*" class="form-control" id="mp-proof-file" required />
          <div id="mp-proof-preview" style="margin-top:8px;text-align:center;"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Nama Pengirim / Catatan (Opsional)</label>
          <input type="text" class="form-control" id="mp-note" placeholder="Contoh: Transfer dari BCA a.n. Budi" />
        </div>
        <button type="submit" class="btn btn-success btn-block" id="mp-send-btn">📤 Kirim Bukti Pembayaran</button>
        ${cfg.waNumber ? `
          <button type="button" class="btn btn-xs btn-outline btn-block" id="mp-open-wa" style="margin-top:6px;">💬 Konfirmasi Cepat via WhatsApp</button>
        ` : ""}
      </form>
      </div>
    `);

    document.getElementById("mp-close").onclick = closeModal;

    if (canTripayPro) {
      const tabQris = document.getElementById("mp-tab-qris");
      const tabManual = document.getElementById("mp-tab-manual");
      const panQris = document.getElementById("mp-panel-qris");
      const panManual = document.getElementById("mp-panel-manual");
      if (tabQris && tabManual) {
        tabQris.onclick = () => {
          tabQris.classList.add("active");
          tabManual.classList.remove("active");
          panQris.classList.remove("hidden");
          panManual.classList.add("hidden");
        };
        tabManual.onclick = () => {
          tabManual.classList.add("active");
          tabQris.classList.remove("active");
          panManual.classList.remove("hidden");
          panQris.classList.add("hidden");
        };
      }

      const genQrisBtn = document.getElementById("mp-gen-qris");
      if (genQrisBtn) {
        genQrisBtn.onclick = async () => {
          const stage = document.getElementById("mp-qris-stage");
          if (!stage) return;
          genQrisBtn.disabled = true;
          genQrisBtn.textContent = "⏳ Menghubungkan ke Tripay QRIS...";
          try {
            const res = await fetch(`${tripayUrl}/create-transaction`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                guruId: state.user.id,
                guruName: state.user.namaLengkap || "Anggota",
                guruNisp: state.user.nisp || state.user.id,
                guruHp: state.user.noHp || "085725157969",
                plan: plan,
                amountOverride: planMeta.amount,
                method: "QRIS2"
              })
            });
            const json = await res.json();
            if (!res.ok || !json.success || !json.data) {
              throw new Error(json.message || "Gagal membuat transaksi QRIS Tripay.");
            }
            const d = json.data;
            const ref = d.tripayReference || d.reference || "";
            const mRef = d.merchantRef || d.merchant_ref || "";
            const qrUrl = d.qrUrl || d.qr_url || "";
            const checkoutUrl = d.checkoutUrl || d.checkout_url || "";
            const totalAmt = Number(d.totalPay || d.amount || planMeta.amount);

            stage.innerHTML = `
              <div style="font-size:11px;color:#475569;">Ref: <b>${esc(ref || mRef)}</b> · Total: <b>${formatRupiah(totalAmt)}</b></div>
              ${qrUrl ? `<img src="${esc(qrUrl)}" alt="QRIS Tripay" class="qris-tripay-img" />` : `<div class="alert-box alert-info" style="font-size:12px;">Buka tautan pembayaran untuk melihat QRIS.</div>`}
              <div id="mp-qris-status" class="qris-status-pill waiting">⏳ Menunggu Pembayaran QRIS... (Cek otomatis)</div>
              <div class="btn-row" style="margin-top:8px;">
                <button type="button" class="btn btn-xs btn-primary" id="mp-qris-recheck">🔄 Cek Status</button>
                ${qrUrl ? `<a href="${esc(qrUrl)}" download="QRIS-Tripay.png" class="btn btn-xs btn-soft" style="text-decoration:none;">⬇️ Simpan QR</a>` : ""}
                ${checkoutUrl ? `<button type="button" class="btn btn-xs btn-outline" id="mp-qris-open">🌐 Halaman Bayar</button>` : ""}
              </div>
              <div style="font-size:11px;color:#64748B;margin-top:8px;">Berlaku s/d ${formatDateTime(d.expiredTime)}</div>
            `;

            const openCheckoutBtn = document.getElementById("mp-qris-open");
            if (openCheckoutBtn && checkoutUrl) {
              openCheckoutBtn.onclick = () => {
                if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === "function") {
                  window.AndroidBridge.openExternalUrl(checkoutUrl);
                } else {
                  window.open(checkoutUrl, "_blank");
                }
              };
            }

            const checkProStatus = async (manual = false) => {
              try {
                const stRes = await fetch(`${tripayUrl}/check-status?ref=${encodeURIComponent(ref)}&merchant_ref=${encodeURIComponent(mRef)}`);
                const stJson = await stRes.json();
                const stEl = document.getElementById("mp-qris-status");
                if (!stRes.ok || !stJson.success) {
                  if (manual) showToast(stJson.message || "Gagal cek status Tripay.", "error");
                  return;
                }
                const st = String(stJson.status || "UNPAID").toUpperCase();
                if (st === "PAID") {
                  clearActivePaymentPoll();
                  if (stEl) {
                    stEl.className = "qris-status-pill paid";
                    stEl.textContent = "✅ LUNAS! Paket PRO otomatis diaktifkan!";
                  }
                  showToast("🎉 Pembayaran QRIS Lunas! Paket PRO langsung aktif!", "success");
                  setTimeout(() => { closeModal(); render(); }, 1800);
                } else if (st === "EXPIRED" || st === "FAILED") {
                  clearActivePaymentPoll();
                  if (stEl) {
                    stEl.className = "qris-status-pill failed";
                    stEl.textContent = `✕ Transaksi ${st}. Silakan buat QRIS baru.`;
                  }
                } else if (manual) {
                  showToast("Status masih MENUNGGU pembayaran. Selesaikan scan QRIS lalu cek ulang.", "info");
                }
              } catch (e) {
                if (manual) showToast("Gagal terhubung ke server Tripay.", "error");
              }
            };

            const recheckBtn = document.getElementById("mp-qris-recheck");
            if (recheckBtn) recheckBtn.onclick = () => checkProStatus(true);
            clearActivePaymentPoll();
            activePaymentPollTimer = setInterval(() => checkProStatus(false), 5000);
          } catch (err) {
            stage.innerHTML = `
              <div class="alert-box alert-danger" style="font-size:12px;text-align:left;">⚠️ ${esc(err.message || "Gagal membuat QRIS Tripay.")}</div>
              <button type="button" class="btn btn-primary btn-block" id="mp-gen-qris-retry">🔄 Coba Lagi</button>
            `;
            const retryBtn = document.getElementById("mp-gen-qris-retry");
            if (retryBtn) retryBtn.onclick = () => openManualPaymentModal(plan);
          }
        };
      }
    }
    document.getElementById("mp-copy-total").onclick = async () => {
      try { await navigator.clipboard.writeText(String(totalPay)); } catch (e) {}
      showToast(`Nominal ${totalPay} disalin!`, "success");
    };
    modalSheet.querySelectorAll("[data-copy-txt]").forEach((btn) => {
      btn.onclick = async () => {
        try { await navigator.clipboard.writeText(btn.dataset.copyTxt || ""); } catch (e) {}
        showToast(`Nomor ${btn.dataset.copyTxt} disalin!`, "success");
      };
    });
    const waBtn = document.getElementById("mp-open-wa");
    if (waBtn && cfg.waNumber) {
      waBtn.onclick = () => {
        const cleanWa = String(cfg.waNumber).replace(/[^0-9]/g, "").replace(/^0/, "62");
        const txt = encodeURIComponent(`Halo Developer KelasKita, saya Guru ${state.user.namaLengkap} (NISP ${state.user.nisp}) telah transfer untuk ${planMeta.name} sebesar Rp ${totalPay.toLocaleString("id-ID")}. Mohon aktivasi PRO.`);
        const waUrl = `https://wa.me/${cleanWa}?text=${txt}`;
        if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === "function") {
          window.AndroidBridge.openExternalUrl(waUrl);
        } else {
          window.open(waUrl, "_blank");
        }
      };
    }

    document.getElementById("mp-proof-file").onchange = async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file || !window.KelasKitaUtil) return;
      try {
        proofDataUrl = await window.KelasKitaUtil.compressPaymentImage(file, 560, 0.76);
        document.getElementById("mp-proof-preview").innerHTML = `
          <img src="${proofDataUrl}" alt="Bukti Transfer" style="max-width:200px;max-height:220px;border-radius:10px;border:1.5px solid #10B981;" />
          <div style="font-size:11px;color:#059669;font-weight:700;margin-top:3px;">✅ Bukti transfer siap dikirim</div>
        `;
      } catch (err) {
        showToast(err.message || "Gagal memproses gambar bukti.", "error");
      }
    };

    document.getElementById("mp-submit-form").onsubmit = async (ev) => {
      ev.preventDefault();
      if (!proofDataUrl) {
        showToast("Silakan pilih foto/screenshot bukti transfer terlebih dahulu.", "error");
        return;
      }
      const btn = document.getElementById("mp-send-btn");
      btn.disabled = true;
      btn.textContent = "⏳ Mengirim bukti pembayaran...";
      try {
        await DB.submitManualPayment({
          guruUser: state.user,
          plan: planMeta.dbPlan || plan,
          itemName: planMeta.name,
          baseAmount: planMeta.amount,
          uniqueCode,
          totalPay,
          method: document.getElementById("mp-method").value,
          proofImage: proofDataUrl,
          senderNote: document.getElementById("mp-note").value,
          aiDays: Number(cfg.defaultAiDays || cfg.tripayDefaultAiDays) || 30,
          notifDays: Number(cfg.defaultNotifDays || cfg.tripayDefaultNotifDays) || 30
        });
        state.user.proRequested = true;
        state.user.proRequestedPlan = plan;
        closeModal();
        showToast("Bukti pembayaran terkirim! Anda akan menerima notif begitu PRO diaktifkan Developer.", "success");
        render();
      } catch (err) {
        showToast(err.message || "Gagal mengirim bukti pembayaran.", "error");
        btn.disabled = false;
        btn.textContent = "📤 Kirim Bukti Pembayaran";
      }
    };
  }

  function renderGuruAiProPage(container) {
    const cfg = state.aiProConfig || {};
    const pr = calcProPricing(cfg);
    const hasAI = hasGuruProAI(state.user);
    const hasNotif = hasGuruProNotif(state.user);
    const effectiveKey = getEffectiveGuruApiKey(state.user);
    const usingPersonalKey = !!(state.user && state.user.customApiKey && state.user.customApiKey.trim());

    // Jika Guru belum memiliki PRO AI -> Tampilkan halaman penawaran cerdas
    if (!hasAI) {
      const alreadyReq = !!(state.user && state.user.proRequested);
      const notifInfo = getGuruProFeatureInfo(state.user, "notif");
      const myWaitingPay = (state.payments || [])
        .filter((p) => p.guruId === state.user.id && String(p.status || "").toUpperCase() === "WAITING_CONFIRMATION")
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];

      const canQrisPro = !!(cfg.tripayEnabled && cfg.tripayQrisForPro);
      const payMethodLabel = canQrisPro ? "QRIS Tripay, BCA, GoPay, OVO, atau DANA" : "BCA, GoPay, OVO, atau DANA";
      const payBtnLabel = canQrisPro ? "⚡ Bayar QRIS / Transfer" : "💳 Bayar BCA / GoPay / OVO";

      container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">👑 Upgrade ke KelasKita Guru PRO</h3>
              <div style="font-size:12px;color:var(--text-muted);">Pilih paket lalu bayar mudah langsung via <b>${payMethodLabel}</b>.</div>
            </div>
            <button type="button" class="btn btn-xs btn-outline" id="ai-page-back">← Beranda</button>
          </div>

          ${myWaitingPay ? `
            <div class="alert-box alert-info" style="font-size:12px;">
              ⏳ <b>Bukti Pembayaran Anda Sedang Diverifikasi Developer</b><br/>
              ${esc(myWaitingPay.itemName)} · <b>${formatRupiah(myWaitingPay.totalPay || myWaitingPay.amount)}</b> (${esc(myWaitingPay.method)}). Mohon tunggu, Anda akan menerima notifikasi begitu PRO aktif!
            </div>
          ` : ""}

          ${alreadyReq && !myWaitingPay ? `
            <div class="alert-box alert-info" style="font-size:12.5px;">
              ⏳ Permintaan Upgrade PRO Anda sudah dikirim ke Developer. Mohon tunggu aktivasi!
            </div>
          ` : ""}

          ${hasNotif ? `
            <!-- PENAWARAN SPESIAL KHUSUS PEMILIK NOTIF AKTIF (BUNDEL DIHILANGKAN) -->
            <div class="pro-plan-card plan-bundle">
              <div class="plan-discount-tag">🎁 DISKON SPESIAL ${pr.discPct}%</div>
              <div style="font-weight:900;font-size:15px;color:#92400E;">🎁 Penawaran Spesial Untuk Anda: Paket PRO AI Diskon ${pr.discPct}%!</div>
              <div style="font-size:12px;color:#78350F;margin:4px 0 8px;">
                Karena <b>Fitur Notif Anda sudah aktif</b>, Anda berhak mendapatkan potongan spesial <b>${pr.discPct}%</b> untuk melengkapi akun dengan:<br/>
                • <b>AI Chat Guru MTs:</b> Buat materi, RPP &amp; 10 soal otomatis tanpa markdown!<br/>
                • <b>AI TTS Studio:</b> Ubah naskah materi menjadi audio narasi .WAV!<br/>
                • <b>Lencana PRO Emas</b> mendampingi Centang Biru di profil Anda!
              </div>
              <div style="margin-bottom:10px;">
                <span class="price-strike">${formatRupiah(pr.priceAi)}</span>
                <span class="price-main" style="color:#B45309;">${formatRupiah(pr.specialAiPrice)}</span>
                <span class="pill pill-red" style="margin-left:6px;">Hemat ${formatRupiah(pr.priceAi - pr.specialAiPrice)}</span>
              </div>
              <button type="button" class="btn btn-warning btn-block" data-manual-plan="ai_special">💳 Ambil Penawaran Spesial PRO AI (${formatRupiah(pr.specialAiPrice)})</button>
            </div>

            <!-- STATUS NOTIF SUDAH AKTIF (TANPA TOMBOL BELI & TANPA KODE 9999) -->
            <div class="pro-plan-card" style="border-color:#10B981;background:#ECFDF5;">
              <div style="font-weight:800;font-size:14.5px;color:#065F46;">🔔 Paket PRO Notifikasi Push Siswa</div>
              <div style="font-size:12.5px;color:#047857;font-weight:800;margin-top:6px;">
                ✅ Fitur Notif telah aktif (${esc(notifInfo.periodeText)})
              </div>
            </div>
          ` : `
            <!-- BELUM BELI KEDUANYA: TAMPILKAN BUNDEL + AI + NOTIF -->
            <div class="pro-plan-card plan-bundle">
              <div class="plan-discount-tag">🔥 DISKON ${pr.discPct}%</div>
              <div style="font-weight:900;font-size:15.5px;color:#92400E;">👑 PAKET BUNDEL LENGKAP (AI + Notifikasi)</div>
              <div style="font-size:12px;color:#78350F;margin:4px 0 8px;">
                • <b>AI Chat Guru MTs:</b> Buat materi, RPP &amp; 10 soal otomatis tanpa markdown!<br/>
                • <b>AI TTS Studio:</b> Ubah naskah materi menjadi audio narasi .WAV!<br/>
                • <b>Notifikasi Push &amp; Centang Biru:</b> Kirim materi &amp; soal otomatis berdering di HP siswa!
              </div>
              <div style="margin-bottom:10px;">
                <span class="price-strike">${formatRupiah(pr.normalTotal)}</span>
                <span class="price-main" style="color:#B45309;">${formatRupiah(pr.bundlePrice)}</span>
                <span class="pill pill-red" style="margin-left:6px;">Hemat ${formatRupiah(pr.savedAmount)}</span>
              </div>
              <button type="button" class="btn btn-warning btn-block" data-manual-plan="bundle">${payBtnLabel}</button>
            </div>

            <div class="pro-plan-card">
              <div style="font-weight:800;font-size:14.5px;">✨ Paket PRO AI (Chat &amp; TTS)</div>
              <div style="font-size:12px;color:var(--text-muted);margin:3px 0 8px;">Akses penuh halaman khusus AI Chat Guru MTs &amp; Studio Suara AI TTS + Badge PRO.</div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span class="price-main">${formatRupiah(pr.priceAi)}</span>
                <button type="button" class="btn btn-sm btn-primary" data-manual-plan="ai">${payBtnLabel}</button>
              </div>
            </div>

            <div class="pro-plan-card">
              <div style="font-weight:800;font-size:14.5px;">🔔 Paket PRO Notifikasi Push Siswa</div>
              <div style="font-size:12px;color:var(--text-muted);margin:3px 0 8px;">Setiap materi &amp; soal otomatis mengirim notifikasi push ke HP siswa + Ikon Centang Biru.</div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span class="price-main">${formatRupiah(pr.priceNotif)}</span>
                <button type="button" class="btn btn-sm btn-purple" data-manual-plan="notif">${payBtnLabel}</button>
              </div>
            </div>
          `}

          <div style="font-size:12px;color:#334155;background:#F8FAFC;padding:10px;border-radius:10px;margin-top:8px;">
            <b>Informasi Pembayaran &amp; Aktivasi:</b><br/>${esc(cfg.paymentInfo || "Transfer ke BCA / GoPay / OVO lalu unggah bukti bayar di atas.")}
          </div>
        </div>
      `;
      document.getElementById("ai-page-back").onclick = () => { state.tab = "home"; renderGuruShell(); };
      container.querySelectorAll("[data-manual-plan]").forEach((btn) => {
        btn.onclick = () => openManualPaymentModal(btn.dataset.manualPlan);
      });
      return;
    }

    // HALAMAN KHUSUS AI GURU PRO YANG LUAS (BUKAN POPUP!)
    const isChat = state.aiTab === "chat";
    const aiInfo = getGuruProFeatureInfo(state.user, "ai");
    const notifInfo = getGuruProFeatureInfo(state.user, "notif");
    const allMtsSubjects = (state.subjects && state.subjects.length)
      ? state.subjects
      : [
        { name: "Al-Qur'an Hadis" }, { name: "Akidah Akhlak" }, { name: "Fikih" },
        { name: "Sejarah Kebudayaan Islam (SKI)" }, { name: "Bahasa Arab" },
        { name: "Pendidikan Pancasila (PPKn)" }, { name: "Bahasa Indonesia" },
        { name: "Matematika" }, { name: "IPA (Ilmu Pengetahuan Alam)" },
        { name: "IPS (Ilmu Pengetahuan Sosial)" }, { name: "Bahasa Inggris" },
        { name: "Seni Budaya & Prakarya" }, { name: "PJOK (Penjasorkes)" },
        { name: "Informatika (TIK)" }, { name: "Bahasa Jawa / Muatan Lokal" },
        { name: "Tahfidz Al-Qur'an" }
      ];
    const selAiSubj = state.aiTplSubject || allMtsSubjects[0].name;
    const selAiGrade = state.aiTplGrade || "7";
    const selAiTopic = state.aiTplTopic || "";

    container.innerHTML = `
      <div class="ai-fullpage-wrap">
        <div class="card" style="margin-bottom:10px;">
          <div class="card-header" style="margin-bottom:8px;">
            <div>
              <h3 class="card-title">✨ Studio AI Guru PRO</h3>
              <div style="font-size:11.5px;color:var(--emerald);font-weight:700;">
                ✅ Fitur AI Pro telah aktif (${esc(aiInfo.periodeText)})
              </div>
              <div style="font-size:11px;color:${notifInfo.active ? "#047857" : "var(--text-muted)"};font-weight:${notifInfo.active ? "700" : "500"};margin-top:2px;">
                ${notifInfo.active ? `✅ Fitur Notif telah aktif (${esc(notifInfo.periodeText)})` : "🔔 Fitur Notif Siswa: Belum aktif"}
              </div>
            </div>
            <button type="button" class="btn btn-xs btn-outline" id="ai-page-back">← Beranda</button>
          </div>

          ${!notifInfo.active ? `
            <div style="background:linear-gradient(135deg,#F5F3FF,#EDE9FE);border:1.5px solid #A78BFA;border-radius:11px;padding:9px 11px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div style="flex:1;min-width:170px;">
                <div style="font-weight:900;font-size:12px;color:#5B21B6;">🎁 Penawaran Spesial Untuk Anda: Paket PRO Notif Diskon ${pr.discPct}%!</div>
                <div style="font-size:11px;color:#4C1D95;">
                  Notif push otomatis ke HP siswa + Centang Biru: <span style="text-decoration:line-through;opacity:.7;">${formatRupiah(pr.priceNotif)}</span> <b>${formatRupiah(pr.specialNotifPrice)}</b>
                </div>
              </div>
              <button type="button" class="btn btn-xs btn-purple" id="btn-special-notif-upgrade">💳 Aktifkan Notif</button>
            </div>
          ` : ""}

          <div class="subtabs" style="margin-bottom:0;">
            <button type="button" class="subtab-btn ${isChat ? "active" : ""}" id="ai-tab-chat">💬 AI Chat Guru</button>
            <button type="button" class="subtab-btn ${!isChat ? "active" : ""}" id="ai-tab-tts">🎙️ AI TTS (Narasi Suara)</button>
          </div>
        </div>

        ${!effectiveKey ? `
          <div class="alert-box alert-danger">
            ⚠️ Layanan AI sedang belum dikonfigurasi oleh Developer. Silakan hubungi Developer.
          </div>
        ` : ""}

        ${isChat ? `
          <div class="card" style="flex:1;display:flex;flex-direction:column;">
            <!-- GENERATOR TEMPLATE CEPAT SEMUA MAPEL MTS -->
            <div class="ai-tpl-box">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span style="font-size:11.5px;font-weight:800;color:#1E3A8A;">⚡ Template Cepat Semua Mapel MTs (1 Klik)</span>
                ${state.aiChatMessages.length ? `<button type="button" class="btn btn-xs btn-outline" id="btn-ai-clear" style="color:var(--danger);padding:2px 7px;font-size:10.5px;">🗑️ Bersihkan Chat</button>` : ""}
              </div>
              <div style="display:grid;grid-template-columns:1.5fr 0.7fr;gap:6px;margin-bottom:6px;">
                <select class="form-control" id="ai-tpl-subj" style="padding:6px 8px;font-size:12px;">
                  ${allMtsSubjects.map((s) => `<option value="${esc(s.name)}" ${s.name === selAiSubj ? "selected" : ""}>${esc(s.icon ? s.icon + " " : "")}${esc(s.name)}</option>`).join("")}
                </select>
                <select class="form-control" id="ai-tpl-grade" style="padding:6px 8px;font-size:12px;">
                  <option value="7" ${selAiGrade === "7" ? "selected" : ""}>Kelas 7</option>
                  <option value="8" ${selAiGrade === "8" ? "selected" : ""}>Kelas 8</option>
                  <option value="9" ${selAiGrade === "9" ? "selected" : ""}>Kelas 9</option>
                </select>
              </div>
              <input type="text" class="form-control" id="ai-tpl-topic" value="${esc(selAiTopic)}" placeholder="Topik / Bab (opsional, misal: Thaharah, Pythagoras, Teks Berita)..." style="padding:6px 8px;font-size:12px;margin-bottom:7px;" />
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button type="button" class="demo-chip" data-ai-quick="materi" style="background:#EFF6FF;border-color:#93C5FD;color:#1D4ED8;" ${state.aiBusy ? "disabled" : ""}>📘 Buat Materi Lengkap</button>
                <button type="button" class="demo-chip" data-ai-quick="soal_pg" style="background:#F5F3FF;border-color:#C4B5FD;color:#6D28D9;" ${state.aiBusy ? "disabled" : ""}>📝 Buat 10 Soal PG + Kunci</button>
                <button type="button" class="demo-chip" data-ai-quick="soal_uraian" style="background:#ECFDF5;border-color:#6EE7B7;color:#047857;" ${state.aiBusy ? "disabled" : ""}>✏️ 5 Soal Uraian + Kunci</button>
                <button type="button" class="demo-chip" data-ai-quick="rpp" style="background:#FFFBEB;border-color:#FCD34D;color:#92400E;" ${state.aiBusy ? "disabled" : ""}>📋 Modul Ajar / RPP</button>
                <button type="button" class="demo-chip" data-ai-quick="ringkasan" ${state.aiBusy ? "disabled" : ""}>🧩 Ringkasan &amp; Latihan</button>
              </div>
            </div>

            <div class="ai-chat-box-full" id="ai-chat-history">
              ${state.aiChatMessages.length === 0 && !state.aiBusy
                ? `<div style="text-align:center;color:var(--text-muted);font-size:13px;padding:34px 14px;">
                    <div style="font-size:38px;margin-bottom:8px;">🤖</div>
                    <b>Halo ${esc(state.user.namaLengkap)}!</b><br/>
                    Pilih Mata Pelajaran &amp; Kelas MTs di atas lalu klik tombol cepat, atau ketik perintah bebas di bawah.<br/>
                    <span style="font-size:11.5px;">Jawaban tampil bersih tanpa simbol markdown, siap langsung dikirim ke Materi atau 1 Lembar Soal!</span>
                  </div>`
                : state.aiChatMessages.map((m, i) => `
                  <div class="ai-msg ${m.role === "user" ? "ai-msg-user" : "ai-msg-bot"}">
                    ${esc(m.text)}
                    ${m.role === "assistant" ? `
                      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:9px;padding-top:7px;border-top:1px solid #E2E8F0;">
                        <button type="button" class="btn btn-xs btn-soft" data-ai-copy="${i}">📋 Salin</button>
                        <button type="button" class="btn btn-xs btn-primary" data-ai-tomat="${i}">📘 Ke Buat Materi</button>
                        <button type="button" class="btn btn-xs btn-purple" data-ai-toquiz="${i}">📝 Ke 1 Lembar Soal</button>
                      </div>
                    ` : ""}
                  </div>
                `).join("")}
              ${state.aiBusy ? `
                <div class="ai-thinking-card">
                  <div class="ai-think-head">
                    <div class="ai-think-orb">✨</div>
                    <div>
                      <div class="ai-think-title">
                        Asisten AI MTs sedang berpikir
                        <span class="ai-think-dots"><span></span><span></span><span></span></span>
                      </div>
                      <div style="font-size:11px;color:#4F46E5;">Menyusun materi / soal bersih siap pakai...</div>
                    </div>
                  </div>
                  <div class="ai-skel-bar" style="width:94%;"></div>
                  <div class="ai-skel-bar" style="width:78%;"></div>
                  <div class="ai-skel-bar" style="width:62%;"></div>
                </div>
              ` : ""}
            </div>

            <form id="ai-chat-form" style="display:flex;gap:8px;margin-top:auto;">
              <input type="text" class="form-control" id="ai-chat-input" placeholder="Tulis pertanyaan atau perintah untuk AI Guru..." required ${state.aiBusy ? "disabled" : ""} />
              <button type="submit" class="btn btn-primary" ${state.aiBusy ? "disabled" : ""}>Kirim</button>
            </form>
          </div>
        ` : `
          <div class="card">
            <div class="form-group">
              <label class="form-label">Naskah Materi / Narasi yang Akan Dibacakan AI *</label>
              <textarea class="form-control" id="ai-tts-text" rows="6" placeholder="Ketik atau tempel naskah penjelasan materi untuk diubah menjadi suara narasi..."></textarea>
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Karakter Suara AI</label>
                <select class="form-control" id="ai-tts-voice">
                  ${(window.KelasKitaAI ? window.KelasKitaAI.VOICES : []).map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Gaya Bicara</label>
                <select class="form-control" id="ai-tts-style">
                  <option value="ramah, jelas, dan edukatif seperti guru mengajar">Ramah &amp; Edukatif</option>
                  <option value="tegas, formal, dan berwibawa">Tegas &amp; Formal</option>
                  <option value="ceria dan penuh semangat untuk siswa">Ceria &amp; Semangat</option>
                  <option value="pelan, tenang, dan mudah dicatat siswa">Pelan &amp; Jelas</option>
                </select>
              </div>
            </div>
            <div class="btn-row" style="margin-bottom:12px;">
              <button type="button" class="btn btn-primary" id="btn-gen-tts" ${state.aiBusy ? "disabled" : ""}>
                ${state.aiBusy ? "⏳ Membuat Audio AI..." : "🎙️ Buat Audio AI (.WAV)"}
              </button>
              <button type="button" class="btn btn-outline" id="btn-offline-tts">🔊 Baca Cepat (Offline)</button>
            </div>
            ${state.aiAudioUrl ? `
              <div class="card" style="background:#F8FAFC;margin-bottom:0;">
                <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">🎧 Hasil Audio Narasi AI:</div>
                <audio controls src="${state.aiAudioUrl}" style="width:100%;margin-bottom:8px;"></audio>
                <a href="${state.aiAudioUrl}" download="KelasKita-Narasi-AI.wav" class="btn btn-success btn-sm btn-block" style="text-decoration:none;">⬇️ Unduh Audio (.WAV)</a>
              </div>
            ` : ""}
          </div>
        `}
      </div>
    `;

    document.getElementById("ai-page-back").onclick = () => { state.tab = "home"; renderGuruShell(); };
    const specNotifBtn = document.getElementById("btn-special-notif-upgrade");
    if (specNotifBtn) specNotifBtn.onclick = () => openManualPaymentModal("notif_special");
    document.getElementById("ai-tab-chat").onclick = () => { state.aiTab = "chat"; renderGuruAiProPage(container); };
    document.getElementById("ai-tab-tts").onclick = () => { state.aiTab = "tts"; renderGuruAiProPage(container); };

    if (isChat) {
      const box = document.getElementById("ai-chat-history");
      if (box) box.scrollTop = box.scrollHeight;
      const clrBtn = document.getElementById("btn-ai-clear");
      if (clrBtn) clrBtn.onclick = () => { state.aiChatMessages = []; renderGuruAiProPage(container); };

      const subjSel = document.getElementById("ai-tpl-subj");
      const gradeSel = document.getElementById("ai-tpl-grade");
      const topicInp = document.getElementById("ai-tpl-topic");
      if (subjSel) subjSel.onchange = () => { state.aiTplSubject = subjSel.value; };
      if (gradeSel) gradeSel.onchange = () => { state.aiTplGrade = gradeSel.value; };
      if (topicInp) topicInp.oninput = () => { state.aiTplTopic = topicInp.value; };

      container.querySelectorAll("[data-ai-quick]").forEach((btn) => {
        btn.onclick = () => {
          const subj = (subjSel && subjSel.value) || "Matematika";
          const grade = (gradeSel && gradeSel.value) || "7";
          const topic = (topicInp && topicInp.value.trim()) ? ` tentang "${topicInp.value.trim()}"` : " (pilih bab utama kurikulum MTs terbaru)";
          const prompts = {
            materi: `Buatkan materi pelajaran ${subj} MTs Kelas ${grade}${topic} yang lengkap, runtut, mudah dipahami siswa MTs, lengkap dengan tujuan pembelajaran, penjelasan inti, contoh dalam kehidupan sehari-hari, dan rangkuman.`,
            soal_pg: `Buatkan 10 soal pilihan ganda mata pelajaran ${subj} MTs Kelas ${grade}${topic}. Gunakan format nomor 1. sampai 10., pilihan A. B. C. D., dan baris Kunci: A pada setiap soal agar siap langsung dimasukkan ke 1 Lembar Soal.`,
            soal_uraian: `Buatkan 5 soal uraian / esai mata pelajaran ${subj} MTs Kelas ${grade}${topic} beserta kunci jawaban singkat dan pedoman penskoran.`,
            rpp: `Buatkan Modul Ajar / RPP singkat 1 pertemuan untuk mata pelajaran ${subj} MTs Kelas ${grade}${topic} lengkap dengan tujuan pembelajaran, langkah kegiatan (pendahuluan, inti, penutup), dan asesmen.`,
            ringkasan: `Buatkan ringkasan poin-poin penting, istilah kunci (glosarium), dan 5 latihan cepat untuk mata pelajaran ${subj} MTs Kelas ${grade}${topic}.`
          };
          const chatInput = document.getElementById("ai-chat-input");
          if (chatInput) {
            chatInput.value = prompts[btn.dataset.aiQuick] || prompts.materi;
            const form = document.getElementById("ai-chat-form");
            if (form && effectiveKey && !state.aiBusy) {
              form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
            } else {
              chatInput.focus();
            }
          }
        };
      });
      container.querySelectorAll("[data-ai-copy]").forEach((b) => {
        b.onclick = () => {
          const txt = state.aiChatMessages[parseInt(b.dataset.aiCopy, 10)].text;
          if (navigator.clipboard) navigator.clipboard.writeText(txt);
          showToast("Teks disalin!", "success");
        };
      });
      container.querySelectorAll("[data-ai-tomat]").forEach((b) => {
        b.onclick = () => {
          const txt = state.aiChatMessages[parseInt(b.dataset.aiTomat, 10)].text;
          const sub = state.subjects[0] || { id: "sub_mtk", name: "Matematika" };
          state.editingMaterial = {
            id: null, subjectId: sub.id, subjectName: sub.name,
            title: "Materi dari AI Pro", targetClass: state.user.waliKelas || state.classes[0] || "8A",
            contentHtml: `<p>${esc(txt).replace(/\n/g, "<br/>")}</p>`, status: "draft"
          };
          state.tab = "materials";
          state.materialStep = "editor";
          renderGuruShell();
          showToast("Hasil AI dimuat ke lembar Buat Materi!", "success");
        };
      });
      container.querySelectorAll("[data-ai-toquiz]").forEach((b) => {
        b.onclick = () => {
          const txt = state.aiChatMessages[parseInt(b.dataset.aiToquiz, 10)].text;
          const sub = state.subjects[0] || { id: "sub_mtk", name: "Matematika" };
          state.editingQuiz = {
            id: null, subjectId: sub.id, subjectName: sub.name,
            title: "Paket Soal dari AI Pro", targetClass: state.user.waliKelas || state.classes[0] || "8A",
            durationHours: 8, latePenaltyScore: 0,
            descriptionHtml: "<p>Kerjakan soal berikut dengan teliti.</p>",
            questions: [],
            wordSheetHtml: txt.split(/\r?\n/).filter((l) => l.trim()).map((l) => `<p>${esc(l)}</p>`).join(""),
            status: "draft"
          };
          state.tab = "quizzes";
          state.quizInputMode = "word";
          state.quizStep = "editor";
          renderGuruShell();
          showToast("Hasil AI dimuat ke 1 Lembar Word Soal!", "success");
        };
      });

      document.getElementById("ai-chat-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const inp = document.getElementById("ai-chat-input");
        const prompt = inp.value.trim();
        if (!prompt || state.aiBusy) return;
        state.aiChatMessages.push({ role: "user", text: prompt });
        state.aiBusy = true;
        renderGuruAiProPage(container);
        try {
          const reply = await window.KelasKitaAI.chat(effectiveKey, state.aiChatMessages.slice(0, -1), prompt);
          state.aiChatMessages.push({ role: "assistant", text: reply });
        } catch (err) {
          state.aiChatMessages.push({ role: "assistant", text: "Gagal: " + err.message });
        }
        state.aiBusy = false;
        renderGuruAiProPage(container);
      };
    } else {
      document.getElementById("btn-gen-tts").onclick = async () => {
        const text = (document.getElementById("ai-tts-text").value || "").trim();
        if (!text) { showToast("Isi naskah teks terlebih dahulu!", "error"); return; }
        const voice = document.getElementById("ai-tts-voice").value;
        const style = document.getElementById("ai-tts-style").value;
        state.aiBusy = true;
        renderGuruAiProPage(container);
        try {
          const audioUrl = await window.KelasKitaAI.tts(effectiveKey, text, voice, style);
          state.aiAudioUrl = audioUrl;
          showToast("Audio AI berhasil dibuat!", "success");
        } catch (err) {
          showToast("TTS AI gagal: " + err.message, "error");
        }
        state.aiBusy = false;
        renderGuruAiProPage(container);
      };
      document.getElementById("btn-offline-tts").onclick = () => {
        const text = (document.getElementById("ai-tts-text").value || "").trim();
        if (!text) { showToast("Isi naskah teks terlebih dahulu!", "error"); return; }
        try {
          window.KelasKitaAI.speakOffline(text, 1.0);
          showToast("Membacakan naskah dengan suara offline...", "success");
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    }
  }

  function renderAvatarHtml(photoUrl, fallbackEmoji) {
    if (photoUrl && String(photoUrl).startsWith("data:image/")) {
      return `<img class="avatar-img" src="${photoUrl}" alt="Foto Profil" />`;
    }
    return fallbackEmoji;
  }

  const GITHUB_LATEST_RELEASE_API = "https://api.github.com/repos/hendroatmokoid-cmd/kelaskita-apk/releases/latest";

  function getEffectiveVersionConfig() {
    const fsCfg = state.appVersionConfig;
    const ghCfg = state.githubReleaseConfig;
    if (!fsCfg) return ghCfg;
    if (!ghCfg) return fsCfg;
    if (window.KelasKitaUtil && window.KelasKitaUtil.isNewerVersion(ghCfg.latestVersion, fsCfg.latestVersion)) {
      return {
        ...fsCfg,
        ...ghCfg,
        downloadUrlGuru: ghCfg.downloadUrlGuru || fsCfg.downloadUrlGuru,
        downloadUrlSiswa: ghCfg.downloadUrlSiswa || fsCfg.downloadUrlSiswa,
        downloadUrlDeveloper: ghCfg.downloadUrlDeveloper || fsCfg.downloadUrlDeveloper
      };
    }
    return fsCfg;
  }

  async function checkGithubLatestRelease() {
    try {
      const res = await fetch(GITHUB_LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" }
      });
      if (!res.ok) return null;
      const data = await res.json();
      const rawTag = String(data && data.tag_name || "").trim();
      const ver = rawTag.replace(/^v/i, "");
      if (!/^\d+\.\d+\.\d+/.test(ver)) return null;

      const assets = Array.isArray(data.assets) ? data.assets : [];
      const findUrl = (name, fallback) => {
        const hit = assets.find((a) => a && a.name && a.name.toLowerCase() === name.toLowerCase());
        return (hit && hit.browser_download_url) || fallback;
      };

      const ghCfg = {
        latestVersion: ver,
        downloadUrlGuru: findUrl("KelasKita-Guru.apk", "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Guru.apk"),
        downloadUrlSiswa: findUrl("KelasKita-Siswa.apk", "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk"),
        downloadUrlDeveloper: findUrl("KelasKita-Developer.apk", "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Developer.apk"),
        releaseNotes: String(data.name || `Pembaruan otomatis tersedia (v${ver})`).trim()
      };
      state.githubReleaseConfig = ghCfg;

      // Jika Developer sedang login dan versi GitHub lebih baru dari app_config/version di Firestore,
      // sinkronkan otomatis ke Firestore agar HP Guru & Siswa versi lama (<=2.3.7) langsung menerima notif update!
      if (
        state.user &&
        state.user.role === "developer" &&
        window.KelasKitaUtil &&
        (!state.appVersionConfig || window.KelasKitaUtil.isNewerVersion(ghCfg.latestVersion, state.appVersionConfig.latestVersion || "0.0.0"))
      ) {
        try {
          const synced = await DB.saveAppVersionConfig(ghCfg);
          state.appVersionConfig = synced;
        } catch (e) {}
      }

      if (hasNewUpdate() && !isEditingActive()) {
        render();
      }
      return ghCfg;
    } catch (e) {
      return null;
    }
  }

  function hasNewUpdate() {
    const cfg = getEffectiveVersionConfig();
    if (!cfg || !cfg.latestVersion || !window.KelasKitaUtil) return false;
    return window.KelasKitaUtil.isNewerVersion(cfg.latestVersion, APP_INFO.version);
  }

  function triggerAppUpdateDownload() {
    const cfg = getEffectiveVersionConfig();
    const targetUrl = cfg && (
      APP_MODE === "guru" ? (cfg.downloadUrlGuru || cfg.downloadUrl)
      : (APP_MODE === "developer" ? (cfg.downloadUrlDeveloper || cfg.downloadUrl)
      : (cfg.downloadUrlSiswa || cfg.downloadUrl))
    );
    if (!targetUrl) {
      showToast("URL unduh pembaruan belum diatur Developer.", "error");
      return;
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.downloadAndInstallUpdate === "function") {
      window.AndroidBridge.downloadAndInstallUpdate(targetUrl, cfg.latestVersion || "baru");
    } else {
      window.open(targetUrl, "_blank", "noopener");
    }
  }

  function renderUpdateBannerHtml() {
    if (!hasNewUpdate()) return "";
    const cfg = getEffectiveVersionConfig();
    return `
      <div class="update-banner">
        <h4>🚀 Update tersedia!, silahkan perbarui aplikasi anda.</h4>
        <p>Versi baru <b>v${esc(cfg.latestVersion)}</b> tersedia (Anda menggunakan v${esc(APP_INFO.version)}).${cfg.releaseNotes ? "<br/>" + esc(cfg.releaseNotes) : ""}</p>
        <button type="button" class="btn btn-sm btn-warning btn-block" data-action-update-app="1">
          ⬇️ Unduh &amp; Perbarui ke v${esc(cfg.latestVersion)}
        </button>
      </div>
    `;
  }

  function bindUpdateButtons(rootEl = document) {
    rootEl.querySelectorAll("[data-action-update-app]").forEach((btn) => {
      btn.onclick = triggerAppUpdateDownload;
    });
  }

  function openSchoolHeaderModal() {
    const h = state.schoolHeader || {};
    openModal(`
      <div class="card-header">
        <h3 class="card-title">🏫 Pembuatan Kop Sekolah</h3>
        <button type="button" class="btn btn-xs btn-outline" id="sh-close">✕</button>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:0;">
        Kop ini otomatis muncul pada file PDF Daftar Prestasi &amp; dokumen cetak sekolah.
      </p>
      <form id="school-header-form">
        <div class="form-group">
          <label class="form-label">Nama Sekolah *</label>
          <input type="text" class="form-control" id="sh-nama" value="${esc(h.namaSekolah || "")}" placeholder="Contoh: SMP NEGERI 1 SUKOHARJO" required />
        </div>
        <div class="form-group">
          <label class="form-label">Alamat Sekolah *</label>
          <textarea class="form-control" id="sh-alamat" placeholder="Contoh: Kemasan RT 02 RW 03, Kode Pos 57555, Kab. Sukoharjo" required>${esc(h.alamatSekolah || "")}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label">Keterangan Kelas / Tahun Pelajaran</label>
          <input type="text" class="form-control" id="sh-kelas" value="${esc(h.kelasInfo || "")}" placeholder="Contoh: Kelas 7A - Tahun Pelajaran 2026/2027" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Nama Kepala Sekolah</label>
            <input type="text" class="form-control" id="sh-kepsek" value="${esc(h.kepalaSekolah || "")}" placeholder="Opsional" />
          </div>
          <div class="form-group">
            <label class="form-label">No. Telepon Sekolah</label>
            <input type="text" class="form-control" id="sh-telp" value="${esc(h.telepon || "")}" placeholder="Opsional" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">💾 Simpan Kop Sekolah</button>
      </form>
    `);
    document.getElementById("sh-close").onclick = closeModal;
    document.getElementById("school-header-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const saved = await DB.saveSchoolHeader({
        namaSekolah: document.getElementById("sh-nama").value,
        alamatSekolah: document.getElementById("sh-alamat").value,
        kelasInfo: document.getElementById("sh-kelas").value,
        kepalaSekolah: document.getElementById("sh-kepsek").value,
        telepon: document.getElementById("sh-telp").value
      });
      state.schoolHeader = saved;
      closeModal();
      showToast("Kop Sekolah berhasil disimpan!", "success");
      render();
    };
  }

  // ================= MESIN PENGAWAS ANTI-CURANG UJIAN =================
  let examProctoringActive = false;
  let lastViolationStamp = 0;

  function setExamProctoring(enabled) {
    examProctoringActive = !!enabled;
    if (window.AndroidBridge && typeof window.AndroidBridge.setExamMode === "function") {
      try { window.AndroidBridge.setExamMode(examProctoringActive); } catch (e) {}
    }
  }

  async function recordExamViolation(reason) {
    if (!examProctoringActive || !state.user || state.user.role !== "siswa" || !state.takingQuizId || !state.examStarted) return;
    // Debounce 2 detik agar onPause + visibilitychange tidak dihitung ganda
    const now = Date.now();
    if (now - lastViolationStamp < 2000) return;
    lastViolationStamp = now;

    const quiz = state.quizzes.find((q) => q.id === state.takingQuizId);
    if (!quiz) return;

    state.examViolations.push({
      time: DB.nowISO(),
      reason: reason || "Meninggalkan layar ujian / membuka aplikasi lain"
    });

    if (window.KelasKitaFX) window.KelasKitaFX.playWarning();

    // Pelanggaran ke-1: Peringatan Keras Kuning + Tercatat di Log
    if (state.examViolations.length === 1) {
      openModal(`
        <div class="card-header">
          <h3 class="card-title" style="color:var(--amber);">⚠️ PERINGATAN ANTI-CURANG (1/2)</h3>
        </div>
        <div class="alert-box alert-danger">
          <div>
            <b>Terdeteksi aktivitas keluar layar / aplikasi lain!</b><br/>
            Waktu: ${formatDateTime(DB.nowISO())}<br/>
            Kejadian ini tercatat pada log pengumpulan.<br/><br/>
            <b>Jika Anda keluar layar atau membuka aplikasi lain 1 kali lagi, Anda langsung DIDISKUALIFIKASI dengan Nilai 0!</b>
          </div>
        </div>
        <button type="button" class="btn btn-warning btn-block" id="pv-ok">Saya Mengerti, Lanjut Mengerjakan</button>
      `);
      document.getElementById("pv-ok").onclick = closeModal;
      return;
    }

    // Pelanggaran ke-2: DISKUALIFIKASI OTOMATIS -> Nilai 0 + Notif Merah!
    setExamProctoring(false);
    state.examStarted = false;
    const reasonText = `DISKUALIFIKASI: Terdeteksi ${state.examViolations.length}x meninggalkan layar soal / membuka aplikasi lain saat mengerjakan "${quiz.title}". Nilai otomatis: 0.`;
    await DB.submitQuizAnswers(quiz, state.user, state.studentQuizAnswers, {
      disqualified: true,
      disqualifyReason: reasonText,
      violationLogs: state.examViolations,
      isRetry: state.examIsRetry
    });
    if (window.KelasKitaFX) window.KelasKitaFX.playFail();
    showToast("🚨 DISKUALIFIKASI! Nilai 0 — Notifikasi merah diterbitkan.", "error");
    renderSiswaShell();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && examProctoringActive) {
      recordExamViolation("Berpindah tab / membuka aplikasi lain di latar depan");
    }
  });

  window.onAndroidExamFocusLost = function (reason) {
    if (examProctoringActive) {
      recordExamViolation(reason || "Aplikasi lain berjalan / layar ujian kehilangan fokus");
    }
  };

  function showConfirmModal(message, onConfirm, title = "Konfirmasi KelasKita") {
    openModal(`
      <div class="card-header">
        <h3 class="card-title">${esc(title)}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="cfm-close">✕</button>
      </div>
      <p style="font-size:13.5px;color:#334155;margin:6px 0 16px;line-height:1.5;">${esc(message)}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" id="cfm-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="cfm-ok">Ya, Lanjutkan</button>
      </div>
    `);
    document.getElementById("cfm-close").onclick = closeModal;
    document.getElementById("cfm-cancel").onclick = closeModal;
    document.getElementById("cfm-ok").onclick = async () => {
      closeModal();
      if (typeof onConfirm === "function") await onConfirm();
    };
  }

  function openExternalLink(url) {
    if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === "function") {
      window.AndroidBridge.openExternalUrl(url);
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  function openAboutModal() {
    openModal(`
      <div class="card-header">
        <h3 class="card-title">ℹ️ Tentang Aplikasi</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ab-close">✕</button>
      </div>
      <div class="about-hero">
        <div style="font-size:42px;line-height:1;">🎓</div>
        <h3 style="margin:6px 0 2px;">${esc(APP_INFO.name)}</h3>
        <span class="about-badge">Versi ${esc(APP_INFO.version)}</span>
      </div>
      <div class="track-row"><span class="track-sub">Nama Pembuat</span><b>${esc(APP_INFO.creator)}</b></div>
      <div class="track-row"><span class="track-sub">Versi Aplikasi</span><b>v${esc(APP_INFO.version)}</b></div>
      <div class="track-row"><span class="track-sub">Alamat</span><b style="text-align:right;">${esc(APP_INFO.address)}</b></div>
      <div class="track-row"><span class="track-sub">Kode Pos</span><b>${esc(APP_INFO.postalCode)}</b></div>
      <div class="track-row"><span class="track-sub">Kabupaten</span><b>${esc(APP_INFO.regency)}</b></div>
      <button type="button" class="about-fb-btn" id="ab-open-fb">
        📘 Kunjungi Facebook Resmi
      </button>
      <div style="text-align:center;font-size:11px;color:var(--text-muted);margin-top:8px;word-break:break-all;">
        ${esc(APP_INFO.facebook)}
      </div>
    `);
    document.getElementById("ab-close").onclick = closeModal;
    document.getElementById("ab-open-fb").onclick = () => openExternalLink(APP_INFO.facebook);
  }

  function loadPersistedSeenNotifs(userId) {
    try {
      const raw = localStorage.getItem("kelaskita_seen_notifs_" + userId);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (e) {
      return new Set();
    }
  }

  function savePersistedSeenNotifs(userId, setObj) {
    try {
      const arr = Array.from(setObj).slice(-250);
      localStorage.setItem("kelaskita_seen_notifs_" + userId, JSON.stringify(arr));
    } catch (e) {}
  }

  async function syncAndroidBackgroundSession() {
    if (!state.user || state.user.role === "developer") return;
    if (!window.AndroidBridge || typeof window.AndroidBridge.saveBackgroundSession !== "function") return;
    try {
      const creds = await DB.getBackgroundAuthCredentials();
      if (!creds || !creds.idToken) return;
      window.AndroidBridge.saveBackgroundSession(
        state.user.id || "",
        state.user.role || "",
        state.user.kelas || state.user.waliKelas || "",
        creds.idToken,
        creds.refreshToken,
        creds.apiKey,
        creds.projectId
      );
    } catch (e) {}
  }

  // Callback saat pengguna menekan notifikasi dari status bar Android
  window.onAndroidNotificationClick = function (notifId, notifType, refId) {
    if (!state.user) return;
    if (notifId) {
      state.seenNotifIds.add(notifId);
      savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
      DB.markNotificationRead(notifId, state.user.id);
    }
    const found = state.notifications.find((n) => n.id === notifId) || {
      id: notifId,
      type: notifType,
      refId: refId
    };
    openNotificationTarget(found);
  };

  function dismissRelatedNotifications(refId) {
    if (!state.user || !refId) return;
    getUserNotifications()
      .filter((n) => n.refId === refId)
      .forEach((n) => {
        state.seenNotifIds.add(n.id);
        DB.markNotificationRead(n.id, state.user.id);
        if (window.AndroidBridge && typeof window.AndroidBridge.markNotificationDismissed === "function") {
          window.AndroidBridge.markNotificationDismissed(n.id);
        }
      });
    savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
  }

  function openModal(html) {
    modalSheet.innerHTML = html;
    modalOverlay.classList.remove("hidden");
  }

  function closeModal() {
    clearActivePaymentPoll();
    modalOverlay.classList.add("hidden");
    modalSheet.innerHTML = "";
  }

  modalOverlay.addEventListener("click", (e) => {
    if (e.target === modalOverlay) closeModal();
  });

  // ================= FILTER NOTIFIKASI PER USER =================

  function getUserNotifications() {
    if (!state.user) return [];
    return state.notifications
      .filter((n) => {
        if (Array.isArray(n.hiddenBy) && n.hiddenBy.includes(state.user.id)) return false;
        if (n.targetUserId && n.targetUserId === state.user.id) return true;
        if (state.user.role === "guru" && n.targetUserId === "ROLE_GURU") return true;
        if (state.user.role === "siswa" && n.targetClass && n.targetClass.toUpperCase() === (state.user.kelas || "").toUpperCase()) {
          return true;
        }
        return false;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  function getUnreadNotifCount() {
    if (!state.user) return 0;
    return getUserNotifications().filter((n) => !(n.readBy || []).includes(state.user.id)).length;
  }

  function checkIncomingNotifications() {
    if (!state.user) return;
    const mine = getUserNotifications();
    // Hanya notifikasi yang BELUM dibaca (readBy tidak berisi user.id) dan BELUM pernah ditampilkan
    const unreadNotifs = mine.filter((n) => !(n.readBy || []).includes(state.user.id));

    if (!state.notifReady) {
      state.seenNotifIds = loadPersistedSeenNotifs(state.user.id);
      // Tandai notifikasi yang sudah dibaca sebagai seen agar tidak pernah muncul ulang
      mine.forEach((n) => {
        if ((n.readBy || []).includes(state.user.id)) {
          state.seenNotifIds.add(n.id);
          if (window.AndroidBridge && typeof window.AndroidBridge.markNotificationDismissed === "function") {
            window.AndroidBridge.markNotificationDismissed(n.id);
          }
        }
      });
      // Tampilkan notifikasi baru yang belum pernah dilihat saat aplikasi baru dibuka
      const unseenOnLaunch = unreadNotifs.filter((n) => !state.seenNotifIds.has(n.id));
      unseenOnLaunch.forEach((n) => {
        state.seenNotifIds.add(n.id);
        triggerAndroidNotification(n);
      });
      savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
      state.notifReady = true;
      return;
    }

    const fresh = unreadNotifs.filter((n) => !state.seenNotifIds.has(n.id));
    if (fresh.length) {
      fresh.forEach((n) => {
        state.seenNotifIds.add(n.id);
        triggerAndroidNotification(n);
      });
      savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
    }
  }

  function openNotificationTarget(notif) {
    if (!state.user || !notif) return;
    if (notif.id) {
      state.seenNotifIds.add(notif.id);
      savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
      // Update langsung di memori agar angka badge lonceng seketika berkurang / hilang
      const memNotif = state.notifications.find((x) => x.id === notif.id);
      if (memNotif) {
        if (!Array.isArray(memNotif.readBy)) memNotif.readBy = [];
        if (!memNotif.readBy.includes(state.user.id)) memNotif.readBy.push(state.user.id);
      }
      DB.markNotificationRead(notif.id, state.user.id);
      if (window.AndroidBridge && typeof window.AndroidBridge.markNotificationDismissed === "function") {
        window.AndroidBridge.markNotificationDismissed(notif.id);
      }
    }
    if (state.user.role === "siswa") {
      if (notif.type === "material" && notif.refId) {
        state.tab = "materials";
        openStudentMaterial(notif.refId);
        return;
      }
      if ((notif.type === "quiz" || notif.type === "warning") && notif.refId) {
        state.tab = "quizzes";
        openStudentQuiz(notif.refId);
        return;
      }
    } else if (state.user.role === "guru" && notif.type === "submission") {
      state.tab = "monitor";
      state.monitorSubTab = "quizzes";
      state.selectedMonitorQuizId = notif.refId;
    } else if (state.user.role === "developer" && notif.type === "pro_request") {
      state.devTab = "ai_theme";
    }
    render();
  }

  // ================= SHORTCUT RAHASIA DEVELOPER =================

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === "D" || e.key === "d")) {
      if (!state.user) {
        e.preventDefault();
        openSecretDeveloperModal();
      }
    }
  });

  function handleSecretLogoTap() {
    state.logoTapCount++;
    clearTimeout(state.logoTapTimer);
    if (state.logoTapCount >= 7) {
      state.logoTapCount = 0;
      openSecretDeveloperModal();
      return;
    }
    state.logoTapTimer = setTimeout(() => {
      state.logoTapCount = 0;
    }, 3500);
  }

  function openSecretDeveloperModal() {
    openModal(`
      <div class="card-header">
        <h3 class="card-title">🔐 Akses Khusus Developer</h3>
        <button type="button" class="btn btn-xs btn-outline" id="m-close">✕</button>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:0;">
        Portal tersembunyi khusus pengembang sistem KelasKita.
      </p>
      <form id="dev-login-form">
        <div class="form-group">
          <label class="form-label">Email Developer</label>
          <input type="email" class="form-control" id="dev-email" placeholder="Masukkan email developer" required />
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          ${renderPasswordFieldHtml({ id: "dev-pass", placeholder: "Masukkan password", required: true })}
        </div>
        <button type="submit" class="btn btn-primary btn-block">Masuk Dashboard Developer</button>
      </form>
    `);
    document.getElementById("m-close").onclick = closeModal;
    document.getElementById("dev-login-form").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const email = document.getElementById("dev-email").value;
        const pass = document.getElementById("dev-pass").value;
        const devUser = await DB.loginDeveloper(email, pass);
        closeModal();
        setLoggedInUser(devUser);
        showToast("Selamat datang, Developer!", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  }

  // ================= PENGUMUMAN POP-UP LAYER PALING ATAS (GURU & DEVELOPER) =================

  function sanitizeAnnouncementHtml(rawHtml) {
    const tmp = document.createElement("div");
    tmp.innerHTML = String(rawHtml || "");
    const blockedTags = ["script", "iframe", "object", "embed", "form", "meta", "link", "base"];
    blockedTags.forEach((tag) => {
      tmp.querySelectorAll(tag).forEach((el) => el.remove());
    });
    tmp.querySelectorAll("*").forEach((el) => {
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || "").trim();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if ((name === "href" || name === "src") && /^javascript:/i.test(val)) {
          el.removeAttribute(attr.name);
        }
      });
    });
    return tmp.innerHTML;
  }

  function isAnnouncementVisibleToUser(ann, user) {
    if (!ann || !ann.active || !user) return false;
    // Pengumuman TIDAK pernah memblokir aplikasi Developer
    if (user.role === "developer") return false;

    const creatorRole = String(ann.createdByRole || "").toLowerCase();
    const userCls = String(user.kelas || "").trim().toUpperCase();
    const targetIds = Array.isArray(ann.targetUserIds) ? ann.targetUserIds : [];
    const targetClasses = Array.isArray(ann.targetClasses) ? ann.targetClasses.map((c) => String(c || "").toUpperCase()) : [];

    // Jika dibuat Guru -> HANYA muncul di Siswa
    if (creatorRole === "guru") {
      if (user.role !== "siswa") return false;
      if (ann.targetAllSiswa) return true;
      if (targetIds.includes(user.id)) return true;
      if (userCls && targetClasses.includes(userCls)) return true;
      return false;
    }

    // Jika dibuat Developer -> HANYA muncul di aplikasi Guru dan Siswa
    if (creatorRole === "developer") {
      if (user.role === "guru") {
        if (ann.targetAllGuru) return true;
        if (targetIds.includes(user.id)) return true;
        return false;
      }
      if (user.role === "siswa") {
        if (ann.targetAllSiswa) return true;
        if (targetIds.includes(user.id)) return true;
        if (userCls && targetClasses.includes(userCls)) return true;
        return false;
      }
    }

    return false;
  }

  function renderAnnouncementCardHtml(ann, isPreview = false) {
    const isDevAnn = String(ann.createdByRole || "").toLowerCase() === "developer";
    const isHtml = ann.contentType === "html";
    const bodyHtml = isHtml ? sanitizeAnnouncementHtml(ann.content || "") : esc(ann.content || "");
    return `
      <div class="announcement-card ${isDevAnn ? "from-developer" : ""}">
        <div class="announcement-header">
          <div class="announcement-kicker">
            <span>${isDevAnn ? "📢 PENGUMUMAN DEVELOPER" : "📢 PENGUMUMAN GURU"}</span>
            <span>${isPreview ? "👁️ PRATINJAU" : "🔴 AKTIF"}</span>
          </div>
          <h3 class="announcement-title">${esc(ann.title || "Pengumuman Penting")}</h3>
        </div>
        <div class="announcement-body ${isHtml ? "" : "is-text"}">${bodyHtml}</div>
        <div class="announcement-footer">
          <span>✍️ ${esc(ann.createdByName || (isDevAnn ? "Developer KelasKita" : "Guru"))}</span>
          <span>🕒 ${formatDateTime(ann.updatedAt || ann.createdAt || DB.nowISO())}</span>
        </div>
        <div style="background:#FFFBEB;border-top:1px solid #FDE68A;padding:7px 14px;font-size:11px;color:#92400E;font-weight:700;text-align:center;">
          📌 Pengumuman ini tetap tampil di layer paling atas sampai dinonaktifkan atau dihapus permanen oleh ${isDevAnn ? "Developer" : "Guru"}.
        </div>
      </div>
    `;
  }

  function syncAnnouncementOverlay() {
    if (!announcementOverlay) return;
    if (!state.user || state.user.role === "developer") {
      if (!announcementOverlay.classList.contains("hidden")) {
        announcementOverlay.classList.add("hidden");
        announcementOverlay.innerHTML = "";
        lastAnnouncementSig = "";
      }
      return;
    }

    const visible = (state.announcements || [])
      .filter((a) => isAnnouncementVisibleToUser(a, state.user))
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

    if (!visible.length) {
      if (!announcementOverlay.classList.contains("hidden")) {
        announcementOverlay.classList.add("hidden");
        announcementOverlay.innerHTML = "";
        lastAnnouncementSig = "";
      }
      return;
    }

    const sig = visible
      .map((a) => `${a.id}|${a.active}|${a.updatedAt || ""}|${a.title || ""}|${a.contentType || ""}|${a.content || ""}`)
      .join("||");

    if (sig === lastAnnouncementSig && !announcementOverlay.classList.contains("hidden")) {
      return;
    }
    lastAnnouncementSig = sig;
    announcementOverlay.innerHTML = `<div class="announcement-stack">${visible.map((a) => renderAnnouncementCardHtml(a, false)).join("")}</div>`;
    announcementOverlay.classList.remove("hidden");
  }

  function describeAnnouncementTargets(ann) {
    const parts = [];
    if (ann.createdByRole === "developer") {
      if (ann.targetAllGuru) parts.push("Semua Guru");
      if (ann.targetAllSiswa) parts.push("Semua Siswa");
    } else {
      if (ann.targetAllSiswa) parts.push("Semua Siswa");
    }
    if (Array.isArray(ann.targetClasses) && ann.targetClasses.length) {
      parts.push("Kelas " + ann.targetClasses.join(", "));
    }
    const ids = Array.isArray(ann.targetUserIds) ? ann.targetUserIds : [];
    if (ids.length) {
      parts.push(`${ids.length} penerima dicentang`);
    }
    return parts.length ? parts.join(" · ") : "Belum ada penerima dipilih";
  }

  function openAnnouncementFormModal(existing = null) {
    if (!state.user || (state.user.role !== "guru" && state.user.role !== "developer")) return;
    const isDev = state.user.role === "developer";
    const isEdit = !!existing;
    // Jika Developer mengedit pengumuman milik Guru, target mengikuti role pembuat asli; jika buat baru mengikuti role saat ini
    const effectiveCreatorRole = isEdit ? String(existing.createdByRole || state.user.role) : state.user.role;
    const canPickGuru = isDev && effectiveCreatorRole === "developer";

    const allGurus = (state.users || []).filter((u) => u.role === "guru").sort((a, b) => (a.namaLengkap || "").localeCompare(b.namaLengkap || ""));
    const allSiswas = (state.users || []).filter((u) => u.role === "siswa").sort((a, b) => (a.kelas || "").localeCompare(b.kelas || "") || (a.namaLengkap || "").localeCompare(b.namaLengkap || ""));
    const studentClasses = Array.from(new Set(allSiswas.map((s) => (s.kelas || "").toUpperCase()).filter(Boolean))).sort();

    const preIds = new Set(Array.isArray(existing && existing.targetUserIds) ? existing.targetUserIds : []);
    const preAllGuru = !!(canPickGuru && existing && existing.targetAllGuru);
    const preAllSiswa = !!(existing && existing.targetAllSiswa);
    const preType = (existing && existing.contentType === "html") ? "html" : "text";
    const preActive = existing ? !!existing.active : true;

    openModal(`
      <div class="card-header">
        <h3 class="card-title">${isEdit ? "✏️ Edit Pengumuman Pop-Up" : "📢 Buat Pengumuman Pop-Up Baru"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="annf-close">✕</button>
      </div>
      <div class="alert-box alert-info" style="font-size:11.5px;padding:8px 10px;">
        📌 ${canPickGuru
          ? "Pengumuman <b>Developer</b> tampil di layer paling atas aplikasi <b>Guru &amp; Siswa</b> yang dicentang, dan tidak hilang sampai dinonaktifkan atau dihapus permanen."
          : "Pengumuman <b>Guru</b> HANYA tampil di layer paling atas aplikasi <b>Siswa</b> yang dicentang, dan tidak hilang sampai dinonaktifkan atau dihapus permanen."}
      </div>
      <form id="annf-form">
        <div class="form-group">
          <label class="form-label">Judul Pengumuman *</label>
          <input type="text" class="form-control" id="annf-title" maxlength="200" value="${esc(existing ? existing.title : "")}" placeholder="Contoh: Jadwal Ujian Tengah Semester" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Format Input Konten</label>
            <select class="form-control" id="annf-type">
              <option value="text" ${preType === "text" ? "selected" : ""}>📝 Teks Biasa</option>
              <option value="html" ${preType === "html" ? "selected" : ""}>💻 Format HTML</option>
            </select>
          </div>
          <div class="form-group" style="display:flex;align-items:flex-end;">
            <button type="button" class="btn btn-sm btn-soft btn-block" id="annf-preview-btn">👁️ Pratinjau Pop-Up</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" id="annf-content-lbl">${preType === "html" ? "Isi Pengumuman (HTML: &lt;b&gt;, &lt;h3&gt;, &lt;p&gt;, &lt;img&gt;, &lt;a&gt;, dll) *" : "Isi Pengumuman (Teks Biasa) *"}</label>
          <textarea class="form-control" id="annf-content" rows="5" required placeholder="${preType === "html" ? "<h3>Perhatian!</h3><p>Besok ujian dimulai pukul <b>07.30 WIB</b>.</p>" : "Tulis isi pengumuman di sini..."}">${esc(existing ? existing.content : "")}</textarea>
        </div>
        <div id="annf-preview-wrap" class="hidden" style="margin-bottom:12px;"></div>

        <!-- OPSI CENTANG PENERIMA (KHUSUS GURU & DEVELOPER) -->
        <div class="ann-recipient-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
            <div style="font-weight:900;font-size:12.5px;color:#0F172A;">☑️ Pilih Penerima Pengumuman</div>
            <span class="pill pill-blue" id="annf-sel-count">0 dipilih</span>
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
            ${canPickGuru ? `
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:800;color:#1E3A8A;cursor:pointer;">
                <input type="checkbox" id="annf-all-guru" ${preAllGuru ? "checked" : ""} /> 👨‍🏫 Semua Guru (${allGurus.length})
              </label>
            ` : ""}
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:800;color:#065F46;cursor:pointer;">
              <input type="checkbox" id="annf-all-siswa" ${preAllSiswa ? "checked" : ""} /> 🎒 Semua Siswa (${allSiswas.length})
            </label>
          </div>

          ${studentClasses.length ? `
            <div style="margin-bottom:8px;">
              <div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">Centang cepat per kelas siswa:</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                ${studentClasses.map((cls) => `<button type="button" class="btn btn-xs btn-outline" data-ann-cls-toggle="${esc(cls)}">☑️ Kelas ${esc(cls)}</button>`).join("")}
                <button type="button" class="btn btn-xs btn-soft" id="annf-clear-checks">Kosongkan</button>
              </div>
            </div>
          ` : ""}

          <input type="text" class="form-control" id="annf-search" placeholder="🔍 Cari nama, NISP/NISN, atau kelas untuk dicentang..." style="margin-bottom:6px;font-size:12px;" />

          <div class="ann-recipient-list" id="annf-recipient-list">
            ${canPickGuru && allGurus.length ? `
              <div style="padding:5px 10px;background:#EFF6FF;font-size:11px;font-weight:900;color:#1E3A8A;">👨‍🏫 DAFTAR GURU (${allGurus.length})</div>
              ${allGurus.map((g) => `
                <label class="ann-check-row" data-ann-row-search="${esc((g.namaLengkap + " " + (g.nisp || "") + " " + (g.waliKelas || "") + " guru").toLowerCase())}">
                  <input type="checkbox" class="ann-user-chk" data-role="guru" value="${esc(g.id)}" ${(preAllGuru || preIds.has(g.id)) ? "checked" : ""} />
                  <span><b>${esc(g.namaLengkap)}</b> <span style="color:#64748B;">· NISP ${esc(g.nisp || "-")}</span></span>
                </label>
              `).join("")}
            ` : ""}
            <div style="padding:5px 10px;background:#ECFDF5;font-size:11px;font-weight:900;color:#065F46;">🎒 DAFTAR SISWA (${allSiswas.length})</div>
            ${allSiswas.length ? allSiswas.map((s) => `
              <label class="ann-check-row" data-ann-row-search="${esc((s.namaLengkap + " " + (s.nisn || "") + " " + (s.kelas || "") + " siswa").toLowerCase())}">
                <input type="checkbox" class="ann-user-chk" data-role="siswa" data-kelas="${esc((s.kelas || "").toUpperCase())}" value="${esc(s.id)}" ${(preAllSiswa || preIds.has(s.id)) ? "checked" : ""} />
                <span><b>${esc(s.namaLengkap)}</b> <span style="color:#64748B;">· Kelas ${esc(s.kelas || "-")} · NISN ${esc(s.nisn || "-")}</span></span>
              </label>
            `).join("") : `<div style="padding:10px;font-size:12px;color:#64748B;text-align:center;">Belum ada akun siswa terdaftar.</div>`}
          </div>
        </div>

        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="annf-active" ${preActive ? "checked" : ""} /> 🟢 Aktifkan Pengumuman Sekarang (langsung muncul pop-up di penerima)
          </label>
        </div>

        <button type="submit" class="btn btn-primary btn-block">${isEdit ? "💾 Simpan Perubahan Pengumuman" : "📢 Terbitkan Pengumuman"}</button>
      </form>
    `);

    document.getElementById("annf-close").onclick = closeModal;

    const typeSel = document.getElementById("annf-type");
    const contentEl = document.getElementById("annf-content");
    const lblEl = document.getElementById("annf-content-lbl");
    const prevWrap = document.getElementById("annf-preview-wrap");
    const allGuruChk = document.getElementById("annf-all-guru");
    const allSiswaChk = document.getElementById("annf-all-siswa");
    const countBadge = document.getElementById("annf-sel-count");

    const updateSelectedCount = () => {
      const checkedGurus = modalSheet.querySelectorAll('.ann-user-chk[data-role="guru"]:checked').length;
      const checkedSiswas = modalSheet.querySelectorAll('.ann-user-chk[data-role="siswa"]:checked').length;
      const parts = [];
      if (canPickGuru) {
        if (allGuruChk && allGuruChk.checked) parts.push("Semua Guru");
        else if (checkedGurus) parts.push(`${checkedGurus} Guru`);
      }
      if (allSiswaChk && allSiswaChk.checked) parts.push("Semua Siswa");
      else if (checkedSiswas) parts.push(`${checkedSiswas} Siswa`);
      if (countBadge) countBadge.textContent = parts.length ? parts.join(" + ") : "0 dipilih";
    };

    if (allGuruChk) {
      allGuruChk.onchange = () => {
        modalSheet.querySelectorAll('.ann-user-chk[data-role="guru"]').forEach((c) => { c.checked = allGuruChk.checked; });
        updateSelectedCount();
      };
    }
    if (allSiswaChk) {
      allSiswaChk.onchange = () => {
        modalSheet.querySelectorAll('.ann-user-chk[data-role="siswa"]').forEach((c) => { c.checked = allSiswaChk.checked; });
        updateSelectedCount();
      };
    }

    modalSheet.querySelectorAll(".ann-user-chk").forEach((chk) => {
      chk.onchange = () => {
        if (chk.dataset.role === "guru" && allGuruChk && !chk.checked) allGuruChk.checked = false;
        if (chk.dataset.role === "siswa" && allSiswaChk && !chk.checked) allSiswaChk.checked = false;
        updateSelectedCount();
      };
    });

    modalSheet.querySelectorAll("[data-ann-cls-toggle]").forEach((btn) => {
      btn.onclick = () => {
        const cls = btn.dataset.annClsToggle;
        const list = Array.from(modalSheet.querySelectorAll(`.ann-user-chk[data-role="siswa"][data-kelas="${cls}"]`));
        const allChecked = list.length > 0 && list.every((c) => c.checked);
        list.forEach((c) => { c.checked = !allChecked; });
        if (allSiswaChk && allChecked) allSiswaChk.checked = false;
        updateSelectedCount();
      };
    });

    const clrBtn = document.getElementById("annf-clear-checks");
    if (clrBtn) {
      clrBtn.onclick = () => {
        if (allGuruChk) allGuruChk.checked = false;
        if (allSiswaChk) allSiswaChk.checked = false;
        modalSheet.querySelectorAll(".ann-user-chk").forEach((c) => { c.checked = false; });
        updateSelectedCount();
      };
    }

    const searchInp = document.getElementById("annf-search");
    if (searchInp) {
      searchInp.oninput = () => {
        const q = searchInp.value.trim().toLowerCase();
        modalSheet.querySelectorAll("[data-ann-row-search]").forEach((row) => {
          const hay = row.getAttribute("data-ann-row-search") || "";
          row.style.display = !q || hay.includes(q) ? "flex" : "none";
        });
      };
    }

    typeSel.onchange = () => {
      const isHtml = typeSel.value === "html";
      if (lblEl) lblEl.innerHTML = isHtml ? "Isi Pengumuman (HTML: &lt;b&gt;, &lt;h3&gt;, &lt;p&gt;, &lt;img&gt;, &lt;a&gt;, dll) *" : "Isi Pengumuman (Teks Biasa) *";
      contentEl.placeholder = isHtml ? "<h3>Perhatian!</h3><p>Besok ujian dimulai pukul <b>07.30 WIB</b>.</p>" : "Tulis isi pengumuman di sini...";
    };

    document.getElementById("annf-preview-btn").onclick = () => {
      const draft = {
        title: document.getElementById("annf-title").value.trim() || "Pratinjau Pengumuman",
        contentType: typeSel.value,
        content: contentEl.value,
        createdByRole: effectiveCreatorRole,
        createdByName: existing ? existing.createdByName : (state.user.namaLengkap || "Developer KelasKita"),
        updatedAt: DB.nowISO()
      };
      prevWrap.innerHTML = renderAnnouncementCardHtml(draft, true);
      prevWrap.classList.remove("hidden");
    };

    updateSelectedCount();

    document.getElementById("annf-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const targetAllGuru = !!(canPickGuru && allGuruChk && allGuruChk.checked);
      const targetAllSiswa = !!(allSiswaChk && allSiswaChk.checked);
      const checkedIds = Array.from(modalSheet.querySelectorAll(".ann-user-chk:checked")).map((c) => c.value);
      const targetRoles = [];
      if (canPickGuru && (targetAllGuru || modalSheet.querySelectorAll('.ann-user-chk[data-role="guru"]:checked').length > 0)) {
        targetRoles.push("guru");
      }
      if (targetAllSiswa || modalSheet.querySelectorAll('.ann-user-chk[data-role="siswa"]:checked').length > 0) {
        targetRoles.push("siswa");
      }

      if (!targetAllGuru && !targetAllSiswa && checkedIds.length === 0) {
        showToast("Centang minimal satu penerima pengumuman terlebih dahulu!", "error");
        return;
      }

      try {
        await DB.saveAnnouncement({
          id: existing ? existing.id : null,
          title: document.getElementById("annf-title").value.trim(),
          contentType: typeSel.value,
          content: contentEl.value,
          active: !!document.getElementById("annf-active").checked,
          createdByRole: effectiveCreatorRole,
          createdById: existing ? existing.createdById : state.user.id,
          createdByName: existing ? existing.createdByName : (state.user.namaLengkap || (isDev ? "Developer KelasKita" : "Guru")),
          targetRoles: effectiveCreatorRole === "guru" ? ["siswa"] : targetRoles,
          targetAllGuru: effectiveCreatorRole === "guru" ? false : targetAllGuru,
          targetAllSiswa,
          targetClasses: [],
          targetUserIds: checkedIds,
          createdAt: existing ? existing.createdAt : DB.nowISO()
        });
        closeModal();
        showToast(isEdit ? "Pengumuman berhasil diperbarui!" : "Pengumuman berhasil diterbitkan!", "success");
      } catch (err) {
        showToast(err.message || "Gagal menyimpan pengumuman.", "error");
      }
    };
  }

  function renderAnnouncementManagerView(container) {
    if (!state.user || (state.user.role !== "guru" && state.user.role !== "developer")) {
      container.innerHTML = `<div class="card empty-state">Fitur pengumuman hanya tersedia untuk Guru dan Developer.</div>`;
      return;
    }
    const isDev = state.user.role === "developer";
    const list = (state.announcements || [])
      .filter((a) => isDev || (a.createdByRole === "guru" && a.createdById === state.user.id))
      .sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
    const activeCnt = list.filter((a) => a.active).length;

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📢 Kelola Pengumuman Pop-Up</h3>
            <div style="font-size:11.5px;color:var(--text-muted);">
              ${isDev
                ? "Pengumuman Developer muncul di layer paling atas aplikasi Guru &amp; Siswa yang dicentang sampai dinonaktifkan/dihapus."
                : "Pengumuman Guru HANYA muncul di layer paling atas aplikasi Siswa yang dicentang sampai dinonaktifkan/dihapus."}
            </div>
          </div>
          ${!isDev ? `<button type="button" class="btn btn-xs btn-outline" id="ann-back-home">← Beranda</button>` : ""}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="pill pill-green">🟢 Aktif: ${activeCnt}</span>
            <span class="pill pill-gray">⚪ Nonaktif: ${list.length - activeCnt}</span>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="btn-new-ann">➕ Buat Pengumuman</button>
        </div>
      </div>

      ${list.length === 0 ? `
        <div class="card empty-state">
          <div class="es-ico">📢</div>
          <div>Belum ada pengumuman. Klik <b>➕ Buat Pengumuman</b> untuk menampilkan pop-up pengumuman (Teks / HTML) di layer paling atas.</div>
        </div>
      ` : list.map((a) => `
        <div class="card" style="${a.active ? "border:1.5px solid #F59E0B;background:#FFFDF5;" : ""}">
          <div class="item-meta">
            <span class="pill ${a.active ? "pill-green" : "pill-gray"}">${a.active ? "🟢 AKTIF (Tampil Pop-Up)" : "⚪ NONAKTIF"}</span>
            <span class="pill ${a.contentType === "html" ? "pill-purple" : "pill-blue"}">${a.contentType === "html" ? "💻 HTML" : "📝 Teks"}</span>
            ${isDev ? `<span class="pill ${a.createdByRole === "developer" ? "pill-blue" : "pill-amber"}">${a.createdByRole === "developer" ? "🛠️ Developer" : "👨‍🏫 " + esc(a.createdByName || "Guru")}</span>` : ""}
          </div>
          <div style="font-weight:900;font-size:14.5px;color:#0F172A;margin-bottom:4px;">${esc(a.title)}</div>
          <div style="font-size:11.5px;color:#475569;margin-bottom:6px;">
            🎯 <b>Penerima:</b> ${esc(describeAnnouncementTargets(a))}<br/>
            🕒 Diperbarui: ${formatDateTime(a.updatedAt || a.createdAt)}
          </div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button type="button" class="btn btn-xs ${a.active ? "btn-warning" : "btn-success"}" data-ann-toggle="${esc(a.id)}">
              ${a.active ? "⏸️ Nonaktifkan" : "▶️ Aktifkan"}
            </button>
            <button type="button" class="btn btn-xs btn-soft" data-ann-prev="${esc(a.id)}">👁️ Pratinjau</button>
            <button type="button" class="btn btn-xs btn-primary" data-ann-edit="${esc(a.id)}">✏️ Edit</button>
            <button type="button" class="btn btn-xs btn-danger" data-ann-del="${esc(a.id)}">🗑️ Hapus Permanen</button>
          </div>
        </div>
      `).join("")}
    `;

    const backHome = document.getElementById("ann-back-home");
    if (backHome) backHome.onclick = () => { state.tab = "home"; renderGuruShell(); };

    document.getElementById("btn-new-ann").onclick = () => openAnnouncementFormModal(null);

    container.querySelectorAll("[data-ann-toggle]").forEach((btn) => {
      btn.onclick = async () => {
        const ann = (state.announcements || []).find((x) => x.id === btn.dataset.annToggle);
        if (!ann) return;
        await DB.toggleAnnouncementActive(ann.id, !ann.active);
        showToast(ann.active ? "Pengumuman dinonaktifkan — pop-up langsung hilang di penerima." : "Pengumuman diaktifkan — pop-up langsung muncul di penerima!", "success");
      };
    });

    container.querySelectorAll("[data-ann-prev]").forEach((btn) => {
      btn.onclick = () => {
        const ann = (state.announcements || []).find((x) => x.id === btn.dataset.annPrev);
        if (!ann) return;
        openModal(`
          <div class="card-header">
            <h3 class="card-title">👁️ Pratinjau Tampilan Pop-Up</h3>
            <button type="button" class="btn btn-xs btn-outline" id="apv-close">✕</button>
          </div>
          ${renderAnnouncementCardHtml(ann, true)}
        `);
        document.getElementById("apv-close").onclick = closeModal;
      };
    });

    container.querySelectorAll("[data-ann-edit]").forEach((btn) => {
      btn.onclick = () => {
        const ann = (state.announcements || []).find((x) => x.id === btn.dataset.annEdit);
        if (ann) openAnnouncementFormModal(ann);
      };
    });

    container.querySelectorAll("[data-ann-del]").forEach((btn) => {
      btn.onclick = () => {
        const ann = (state.announcements || []).find((x) => x.id === btn.dataset.annDel);
        if (!ann) return;
        showConfirmModal(
          `Hapus permanen pengumuman "${ann.title}"? Pop-up akan segera hilang dari seluruh penerima dan tidak bisa dikembalikan.`,
          async () => {
            await DB.deleteAnnouncement(ann.id);
            showToast("Pengumuman berhasil dihapus permanen.", "success");
          },
          "Hapus Permanen"
        );
      };
    });
  }

  // ================= SESSION & LOGIN =================

  function stopSubscriptions() {
    activeUnsubs.forEach((fn) => { try { if (typeof fn === "function") fn(); } catch (e) {} });
    activeUnsubs = [];
  }

  function startSubscriptions() {
    stopSubscriptions();
    if (!state.user) return;
    let initialDone = false;
    let notifClassDocs = [];
    let notifUserDocs = [];

    const mergeNotifications = () => {
      const map = new Map();
      notifClassDocs.forEach((d) => map.set(d.id, d));
      notifUserDocs.forEach((d) => map.set(d.id, d));
      state.notifications = Array.from(map.values());
    };

    const syncAppConfigDocs = (docs) => {
      state.appVersionConfig = docs.find((d) => d.id === "version") || state.appVersionConfig;
      state.appThemes = docs.find((d) => d.id === "themes") || state.appThemes;
      state.aiProConfig = docs.find((d) => d.id === "ai_pro") || state.aiProConfig;
      state.libraryConfig = docs.find((d) => d.id === "library") || state.libraryConfig;
      applyAppTheme();
    };

    const onUpdate = async () => {
      state.classes = await DB.getAllClasses(state.users);
      // Cek real-time jika akun yang sedang login di-suspend atau di-upgrade Pro
      if (state.user && state.user.role !== "developer") {
        const freshSelf = state.users.find((u) => u.id === state.user.id);
        if (freshSelf) {
          if (freshSelf.suspended) {
            showToast("Akun Anda telah ditangguhkan oleh Developer.", "error");
            await logout();
            return;
          }
          state.user = { ...state.user, ...freshSelf };
        }
      }
      if (!initialDone) return;
      checkIncomingNotifications();
      if (!isEditingActive()) render();
    };

    // Mode Hemat Kuota: hanya berlangganan data yang relevan untuk role & kelas user
    if (state.user.role === "siswa") {
      const myClass = (state.user.kelas || "").toUpperCase();
      activeUnsubs = [
        DB.subscribeWhere("users", "kelas", myClass, (docs) => { state.users = docs.length ? docs : [state.user]; onUpdate(); }),
        DB.subscribeWhere("materials", "targetClass", myClass, (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribeWhere("quizzes", "targetClass", myClass, (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribeWhere("material_logs", "studentId", state.user.id, (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribeWhere("quiz_submissions", "targetClass", myClass, (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribeWhere("notifications", "targetClass", myClass, (docs) => { notifClassDocs = docs; mergeNotifications(); onUpdate(); }),
        DB.subscribeWhere("notifications", "targetUserId", state.user.id, (docs) => { notifUserDocs = docs; mergeNotifications(); onUpdate(); }),
        DB.subscribe("settings", (docs) => { state.schoolHeader = docs.find((d) => d.id === "school_header") || null; onUpdate(); }),
        DB.subscribe("app_config", (docs) => { syncAppConfigDocs(docs); onUpdate(); }),
        DB.subscribe("library_books", (docs) => { state.manualLibraryBooks = docs; onUpdate(); }),
        DB.subscribeWhere("library_unlocks", "userId", state.user.id, (docs) => { state.libraryUnlocks = docs; onUpdate(); }),
        DB.subscribeWhere("payments", "userId", state.user.id, (docs) => { state.payments = docs; onUpdate(); }),
        DB.subscribeWhere("prestasi", "kelas", myClass, (docs) => { state.prestasi = docs; onUpdate(); }),
        DB.subscribe("announcements", (docs) => { state.announcements = docs; syncAnnouncementOverlay(); onUpdate(); })
      ];
    } else if (state.user.role === "guru") {
      let guruRoleNotifs = [];
      let guruOwnNotifs = [];
      const mergeGuruNotifs = () => {
        const map = new Map();
        guruRoleNotifs.forEach((d) => map.set(d.id, d));
        guruOwnNotifs.forEach((d) => map.set(d.id, d));
        state.notifications = Array.from(map.values());
      };
      activeUnsubs = [
        DB.subscribe("users", (docs) => { state.users = docs; onUpdate(); }),
        DB.subscribe("subjects", (docs) => { state.subjects = docs; onUpdate(); }),
        DB.subscribeWhere("materials", "teacherId", state.user.id, (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribeWhere("quizzes", "teacherId", state.user.id, (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribe("material_logs", (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribe("quiz_submissions", (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribeWhere("notifications", "targetUserId", state.user.id, (docs) => { guruOwnNotifs = docs; mergeGuruNotifs(); onUpdate(); }),
        DB.subscribeWhere("notifications", "targetUserId", "ROLE_GURU", (docs) => { guruRoleNotifs = docs; mergeGuruNotifs(); onUpdate(); }),
        DB.subscribe("settings", (docs) => { state.schoolHeader = docs.find((d) => d.id === "school_header") || null; onUpdate(); }),
        DB.subscribe("app_config", (docs) => { syncAppConfigDocs(docs); onUpdate(); }),
        DB.subscribeWhere("payments", "guruId", state.user.id, (docs) => { state.payments = docs; onUpdate(); }),
        DB.subscribe("library_books", (docs) => { state.manualLibraryBooks = docs; onUpdate(); }),
        DB.subscribeWhere("library_unlocks", "userId", state.user.id, (docs) => { state.libraryUnlocks = docs; onUpdate(); }),
        DB.subscribe("prestasi", (docs) => { state.prestasi = docs; onUpdate(); }),
        DB.subscribe("announcements", (docs) => { state.announcements = docs; syncAnnouncementOverlay(); onUpdate(); })
      ];
    } else {
      // Developer: akses penuh seluruh koleksi
      activeUnsubs = [
        DB.subscribe("users", (docs) => { state.users = docs; onUpdate(); }),
        DB.subscribe("allowed_ids", (docs) => { state.allowedIds = docs; onUpdate(); }),
        DB.subscribe("settings", (docs) => { state.schoolHeader = docs.find((d) => d.id === "school_header") || null; onUpdate(); }),
        DB.subscribe("app_config", (docs) => { syncAppConfigDocs(docs); onUpdate(); }),
        DB.subscribe("subjects", (docs) => { state.subjects = docs; onUpdate(); }),
        DB.subscribe("materials", (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribe("quizzes", (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribe("material_logs", (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribe("quiz_submissions", (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribe("notifications", (docs) => { state.notifications = docs; onUpdate(); }),
        DB.subscribe("payments", (docs) => { state.payments = docs; onUpdate(); }),
        DB.subscribe("api_key_pool", (docs) => { state.apiKeyPool = docs; onUpdate(); }),
        DB.subscribe("library_books", (docs) => { state.manualLibraryBooks = docs; onUpdate(); }),
        DB.subscribe("library_unlocks", (docs) => { state.libraryUnlocks = docs; onUpdate(); }),
        DB.subscribe("prestasi", (docs) => { state.prestasi = docs; onUpdate(); }),
        DB.subscribe("announcements", (docs) => { state.announcements = docs; syncAnnouncementOverlay(); onUpdate(); })
      ];
    }
    initialDone = true;
  }

  function setLoggedInUser(user) {
    state.user = user;
    state.tab = "home";
    state.materialStep = "list";
    state.quizStep = "list";
    state.viewingMaterialId = null;
    state.takingQuizId = null;
    state.seenNotifIds = loadPersistedSeenNotifs(user.id);
    state.notifReady = false;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
    if (window.self === window.top) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    }
    startSubscriptions();
    syncAndroidBackgroundSession();
    checkIncomingNotifications();
    syncAnnouncementOverlay();
    if (user && user.role === "developer") checkGithubLatestRelease();
    DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
    render();
  }

  async function logout() {
    stopSubscriptions();
    if (window.AndroidBridge && typeof window.AndroidBridge.clearBackgroundSession === "function") {
      window.AndroidBridge.clearBackgroundSession();
    }
    await DB.signOut();
    state.user = null;
    state.announcements = [];
    state.prestasi = [];
    lastAnnouncementSig = "";
    if (announcementOverlay) {
      announcementOverlay.classList.add("hidden");
      announcementOverlay.innerHTML = "";
    }
    state.seenNotifIds = new Set();
    state.notifReady = false;
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    render();
    showToast("Anda telah keluar dari akun.");
  }

  // ================= RENDER UTAMA =================

  function render() {
    // Jangan re-render paksa saat Guru sedang mengetik di editor materi/soal
    if (!state.user) {
      renderAuthScreen();
      return;
    }
    if (state.user.role === "guru") renderGuruShell();
    else if (state.user.role === "siswa") renderSiswaShell();
    else if (state.user.role === "developer") renderDeveloperShell();
  }

  function isEditingActive() {
    if (!state.user) return false;
    if (state.user.role === "guru") {
      if (state.tab === "materials" && state.materialStep === "editor") return true;
      if (state.tab === "quizzes" && state.quizStep === "editor") return true;
    }
    if (state.user.role === "siswa" && state.tab === "quizzes" && state.takingQuizId) {
      return true;
    }
    return false;
  }

  // ================= HALAMAN LOGIN & DAFTAR (TERPISAH PER APLIKASI: GURU / SISWA / DEVELOPER) =================

  function startPendingApprovalWatcher() {
    if (approvalUnsub) { try { approvalUnsub(); } catch (e) {} approvalUnsub = null; }
    if (APP_MODE === "developer") return;
    const pendingId = localStorage.getItem(PENDING_APPROVAL_KEY);
    if (!pendingId) return;

    approvalUnsub = DB.subscribe("approval_status", (docs) => {
      const rec = docs.find((d) => d.id === pendingId);
      if (!rec) return;
      if (rec.status === "approved") {
        const msg = APP_MODE === "guru"
          ? "NISP telah disetujui. Silahkan login menggunakan NISP dan Password yang telah anda daftarkan."
          : "NISN telah disetujui. Silahkan login menggunakan NISN dan Password yang telah anda daftarkan.";
        state.pendingApprovalBanner = { type: "approved", text: msg, code: rec.code };
        localStorage.removeItem(PENDING_APPROVAL_KEY);
        if (approvalUnsub) { try { approvalUnsub(); } catch (e) {} approvalUnsub = null; }
        triggerAndroidNotification({
          id: "appr_" + pendingId,
          type: "material",
          title: APP_MODE === "guru" ? "✅ NISP Telah Disetujui!" : "✅ NISN Telah Disetujui!",
          body: msg,
          refId: pendingId
        });
        if (!state.user) renderAuthScreen();
      } else if (rec.status === "rejected") {
        state.pendingApprovalBanner = {
          type: "rejected",
          text: "Maaf, permintaan pendaftaran Anda ditolak. Silahkan hubungi Developer."
        };
        localStorage.removeItem(PENDING_APPROVAL_KEY);
        if (approvalUnsub) { try { approvalUnsub(); } catch (e) {} approvalUnsub = null; }
        if (!state.user) renderAuthScreen();
      } else {
        state.pendingApprovalBanner = {
          type: "pending",
          text: APP_MODE === "guru"
            ? `Pendaftaran NISP ${rec.code} telah dikirim ke Developer. Menunggu persetujuan...`
            : `Pendaftaran NISN ${rec.code} telah dikirim ke Developer & Guru. Menunggu persetujuan...`
        };
      }
    });
  }

  function renderAuthScreen() {
    applyAppTheme();
    const themeCfg = (state.appThemes && state.appThemes[APP_MODE]) || {};
    const appTitle = themeCfg.appTitle || APP_INFO.name;

    // 1. APLIKASI KHUSUS DEVELOPER
    if (APP_MODE === "developer") {
      appEl.innerHTML = `
        <div class="auth-screen">
          <div class="auth-header">
            <div class="auth-logo-btn" title="KelasKita Developer">🛠️</div>
            <h1>${esc(appTitle)}</h1>
            <p>Portal Kendali Penuh Pengembang Sistem</p>
          </div>
          <div class="auth-card">
            ${renderUpdateBannerHtml()}
            <h3 class="card-title" style="margin-bottom:12px;">🔐 Login Developer</h3>
            <form id="dev-direct-login-form">
              <div class="form-group">
                <label class="form-label">Email Developer</label>
                <input type="email" class="form-control" id="dev-direct-email" placeholder="hendro84.kemasan@gmail.com" required />
              </div>
              <div class="form-group">
                <label class="form-label">Password</label>
                ${renderPasswordFieldHtml({ id: "dev-direct-pass", placeholder: "Masukkan password Developer", required: true })}
              </div>
              <button type="submit" class="btn btn-primary btn-block">Masuk Aplikasi Developer</button>
            </form>
          </div>
          <button type="button" class="auth-about-link" id="auth-open-about">
            ℹ️ Tentang Aplikasi · ${esc(appTitle)} v${esc(APP_INFO.version)}
          </button>
        </div>
      `;
      document.getElementById("auth-open-about").onclick = openAboutModal;
      bindUpdateButtons(appEl);
      document.getElementById("dev-direct-login-form").onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          const email = document.getElementById("dev-direct-email").value;
          const pass = document.getElementById("dev-direct-pass").value;
          const devUser = await DB.loginDeveloper(email, pass);
          setLoggedInUser(devUser);
          showToast("Selamat datang, Developer!", "success");
        } catch (err) {
          showToast(err.message, "error");
        }
      };
      return;
    }

    // 2. APLIKASI KHUSUS GURU ATAU SISWA (TERPISAH)
    const isGuru = APP_MODE === "guru";
    const isLogin = state.authMode === "login";
    const classOptions = state.classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    const appr = state.pendingApprovalBanner;

    appEl.innerHTML = `
      <div class="auth-screen">
        <div class="auth-header">
          <div class="auth-logo-btn" title="${esc(appTitle)}">${isGuru ? "👨‍🏫" : "🎒"}</div>
          <h1>${esc(appTitle)}</h1>
          <p>${isGuru ? "Aplikasi Khusus Guru — Materi, Soal &amp; Pantau Kelas" : "Aplikasi Khusus Siswa — Belajar, Game Soal &amp; Prestasi"}</p>
        </div>

        <div class="auth-card">
          ${renderUpdateBannerHtml()}
          ${themeCfg.welcomeBanner ? `<div class="alert-box alert-info" style="font-size:12px;padding:8px 10px;">📢 ${esc(themeCfg.welcomeBanner)}</div>` : ""}

          ${appr ? `
            <div class="alert-box ${appr.type === "approved" ? "alert-success" : (appr.type === "rejected" ? "alert-danger" : "alert-info")}" style="font-size:12.5px;">
              <div><b>${appr.type === "approved" ? "✅ Disetujui!" : (appr.type === "rejected" ? "❌ Ditolak" : "⏳ Menunggu Persetujuan")}</b><br/>${esc(appr.text)}</div>
            </div>
          ` : ""}

          <div class="auth-mode-tabs">
            <button type="button" class="auth-mode-tab ${isLogin ? "active" : ""}" id="mode-login">Masuk ${isGuru ? "Guru" : "Siswa"}</button>
            <button type="button" class="auth-mode-tab ${!isLogin ? "active" : ""}" id="mode-register">Daftar Akun Baru</button>
          </div>

          ${isLogin ? `
            <form id="login-form">
              <div class="form-group">
                <label class="form-label">${isGuru ? "NISP (Nomor Induk Sekolah Pendidik)" : "NISN (Nomor Induk Siswa Nasional)"}</label>
                <input type="text" class="form-control" id="login-id" value="${esc((appr && appr.code) || "")}" placeholder="${isGuru ? "Masukkan NISP Anda" : "Masukkan NISN Anda"}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Password</label>
                ${renderPasswordFieldHtml({ id: "login-pass", placeholder: "Masukkan password Anda", required: true })}
              </div>
              <button type="submit" class="btn btn-primary btn-block">
                Masuk sebagai ${isGuru ? "Guru" : "Siswa"}
              </button>
            </form>

            ${state.dbMode === "local" ? `
            <div class="demo-helper">
              <b>Mode Uji Coba Cepat (Emulator):</b> Klik untuk isi otomatis:
              <div class="demo-chips">
                ${isGuru ? `
                  <button type="button" class="demo-chip" data-demo-id="198405122010011001" data-demo-pass="guru123">Guru Budi (Wali 8A)</button>
                  <button type="button" class="demo-chip" data-demo-id="198908212015022002" data-demo-pass="guru123">Guru Siti (Wali 8B)</button>
                ` : `
                  <button type="button" class="demo-chip" data-demo-id="0091234561" data-demo-pass="siswa123">Ahmad (8A)</button>
                  <button type="button" class="demo-chip" data-demo-id="0091234562" data-demo-pass="siswa123">Aisyah (8A)</button>
                  <button type="button" class="demo-chip" data-demo-id="0091234564" data-demo-pass="siswa123">Nabila (8B)</button>
                `}
              </div>
            </div>` : ""}
          ` : `
            <div class="alert-box alert-info" style="font-size:11.5px;padding:8px 10px;">
              ℹ️ ${isGuru
                ? "Permintaan pendaftaran akun Guru baru akan dikirim ke Developer untuk disetujui terlebih dahulu."
                : "Permintaan pendaftaran akun Siswa baru akan dikirim ke Developer & Guru (siapa yang lebih dulu menyetujui)."}
            </div>
            <form id="register-form">
              <div class="form-group">
                <label class="form-label">${isGuru ? "NISP *" : "NISN *"}</label>
                <input type="text" class="form-control" id="reg-id" placeholder="${isGuru ? "Masukkan NISP Guru" : "Masukkan NISN Siswa"}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Nama Lengkap *</label>
                <input type="text" class="form-control" id="reg-nama" placeholder="Nama lengkap" required />
              </div>
              <div class="form-group">
                <label class="form-label">TTL (Tempat, Tanggal Lahir) *</label>
                <input type="text" class="form-control" id="reg-ttl" placeholder="Contoh: Sukoharjo, 12 Mei 1988" required />
              </div>
              <div class="form-group">
                <label class="form-label">Alamat *</label>
                <textarea class="form-control" id="reg-alamat" placeholder="Alamat lengkap tempat tinggal" required></textarea>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">${isGuru ? "Wali Kelas *" : "Kelas *"}</label>
                  <input type="text" list="kelas-list" class="form-control" id="reg-kelas" placeholder="Contoh: 8A" required />
                  <datalist id="kelas-list">${classOptions}</datalist>
                </div>
                <div class="form-group">
                  <label class="form-label">No. HP *</label>
                  <input type="tel" class="form-control" id="reg-hp" placeholder="08xxxxxxxxxx" required />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Password * (Minimal 6 karakter, tanpa OTP)</label>
                ${renderPasswordFieldHtml({ id: "reg-pass", placeholder: "Buat password minimal 6 karakter", minlength: 6, required: true })}
              </div>
              <button type="submit" class="btn btn-success btn-block">
                📤 Kirim Pendaftaran ${isGuru ? "Guru" : "Siswa"}
              </button>
            </form>
          `}
        </div>
        <button type="button" class="auth-about-link" id="auth-open-about">
          ℹ️ Tentang Aplikasi · ${esc(appTitle)} v${esc(APP_INFO.version)}
        </button>
      </div>
    `;

    document.getElementById("auth-open-about").onclick = openAboutModal;
    bindUpdateButtons(appEl);
    document.getElementById("mode-login").onclick = () => { state.authMode = "login"; renderAuthScreen(); };
    document.getElementById("mode-register").onclick = () => { state.authMode = "register"; renderAuthScreen(); };

    if (isLogin) {
      document.querySelectorAll(".demo-chip").forEach((chip) => {
        chip.onclick = () => {
          document.getElementById("login-id").value = chip.dataset.demoId;
          document.getElementById("login-pass").value = chip.dataset.demoPass;
        };
      });

      document.getElementById("login-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const idVal = document.getElementById("login-id").value;
        const passVal = document.getElementById("login-pass").value;
        try {
          const user = isGuru
            ? await DB.loginGuru(idVal, passVal)
            : await DB.loginSiswa(idVal, passVal);
          state.pendingApprovalBanner = null;
          setLoggedInUser(user);
          showToast(`Selamat datang, ${user.namaLengkap}!`, "success");
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    } else {
      document.getElementById("register-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const payload = {
          namaLengkap: document.getElementById("reg-nama").value,
          ttl: document.getElementById("reg-ttl").value,
          alamat: document.getElementById("reg-alamat").value,
          noHp: document.getElementById("reg-hp").value,
          password: document.getElementById("reg-pass").value
        };
        try {
          let res;
          if (isGuru) {
            payload.nisp = document.getElementById("reg-id").value;
            payload.waliKelas = document.getElementById("reg-kelas").value;
            res = await DB.registerGuru(payload);
          } else {
            payload.nisn = document.getElementById("reg-id").value;
            payload.kelas = document.getElementById("reg-kelas").value;
            res = await DB.registerSiswa(payload);
          }
          if (res && res.pending && res.user) {
            localStorage.setItem(PENDING_APPROVAL_KEY, res.user.id);
            state.pendingApprovalBanner = {
              type: "pending",
              text: isGuru
                ? `Permintaan pendaftaran NISP ${res.user.nisp} telah dikirim ke Developer. Anda akan mendapat notifikasi begitu disetujui.`
                : `Permintaan pendaftaran NISN ${res.user.nisn} telah dikirim ke Developer & Guru. Anda akan mendapat notifikasi begitu disetujui.`
            };
            state.authMode = "login";
            startPendingApprovalWatcher();
            showToast("Pendaftaran terkirim! Menunggu persetujuan.", "success");
            renderAuthScreen();
          }
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    }
  }

  // ================= SHELL GURU =================

  function renderGuruShell() {
    applyAppTheme();
    const unread = getUnreadNotifCount();
    const aiEnabled = !!(state.aiProConfig && state.aiProConfig.enabled);
    const isPro = isGuruProActive(state.user);

    appEl.innerHTML = `
      <header class="topbar">
        <div class="topbar-left">
          <div class="topbar-avatar" style="overflow:hidden;">${renderAvatarHtml(state.user.photoUrl, "👨‍🏫")}</div>
          <div style="min-width:0;flex:1;">
            <div class="topbar-title">${renderGuruNameWithBadges(state.user, { size: "sm" })}</div>
            <div class="topbar-sub">Guru MTs · NISP ${esc(state.user.nisp)} · Wali ${esc(state.user.waliKelas || "-")}</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="icon-btn" id="btn-guru-lib" title="Perpustakaan Digital">📚</button>
          ${aiEnabled ? `
            <button type="button" class="icon-btn pro-icon-btn" id="btn-guru-ai-pro" title="${isPro ? "Buka Studio AI Pro" : "Upgrade ke Guru Pro"}">
              ${isPro ? "✨ AI" : "👑 PRO"}
            </button>
          ` : ""}
          <button type="button" class="icon-btn" id="btn-open-about" title="Tentang Aplikasi">ℹ️</button>
          <button type="button" class="icon-btn" id="btn-open-notifs" title="Notifikasi">
            🔔${unread > 0 ? `<span class="badge-dot">${unread}</span>` : ""}
          </button>
        </div>
      </header>

      <main class="main-content" id="guru-main"></main>

      <nav class="bottom-nav">
        <button type="button" class="nav-item ${state.tab === "home" ? "active" : ""}" data-tab="home">
          <span class="nav-ic">🏠</span><span>Beranda</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "materials" ? "active" : ""}" data-tab="materials">
          <span class="nav-ic">📘</span><span>Buat Materi</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "quizzes" ? "active" : ""}" data-tab="quizzes">
          <span class="nav-ic">📝</span><span>Buat Soal</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "monitor" ? "active" : ""}" data-tab="monitor">
          <span class="nav-ic">📊</span><span>Pantau</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "profile" ? "active" : ""}" data-tab="profile">
          <span class="nav-ic">👤</span><span>Profil</span>
        </button>
      </nav>
    `;

    const libBtnG = document.getElementById("btn-guru-lib");
    if (libBtnG) libBtnG.onclick = () => { state.readingBook = null; state.tab = "library"; renderGuruShell(); };
    const proBtn = document.getElementById("btn-guru-ai-pro");
    if (proBtn) proBtn.onclick = () => { state.tab = "ai_pro"; renderGuruShell(); };
    const sLibBtn = document.getElementById("btn-siswa-lib");
    if (sLibBtn) sLibBtn.onclick = () => {
      if (state.examStarted && state.takingQuizId) { showToast("Selesaikan soal dulu sebelum membuka Perpustakaan!", "error"); return; }
      state.readingBook = null;
      state.tab = "library";
      renderSiswaShell();
    };
    document.getElementById("btn-open-about").onclick = openAboutModal;
    document.getElementById("btn-open-notifs").onclick = openNotificationDrawerModal;
    document.querySelectorAll(".bottom-nav .nav-item").forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        if (state.tab === "materials" && state.materialStep === "list") state.materialStep = "list";
        if (state.tab === "quizzes" && state.quizStep === "list") state.quizStep = "list";
        renderGuruShell();
      };
    });

    const container = document.getElementById("guru-main");
    if (state.tab === "home") renderGuruHome(container);
    else if (state.tab === "ai_pro") renderGuruAiProPage(container);
    else if (state.tab === "announcements") renderAnnouncementManagerView(container);
    else if (state.tab === "library") renderLibraryView(container);
    else if (state.tab === "materials") renderGuruMaterials(container);
    else if (state.tab === "quizzes") renderGuruQuizzes(container);
    else if (state.tab === "monitor") renderGuruMonitor(container);
    else if (state.tab === "profile") renderProfileTab(container);
  }

  function renderGuruHome(container) {
    const myMats = state.materials.filter((m) => m.teacherId === state.user.id);
    const myQuizzes = state.quizzes.filter((q) => q.teacherId === state.user.id);
    const myMatIds = new Set(myMats.map((m) => m.id));
    const myQuizIds = new Set(myQuizzes.map((q) => q.id));
    const mySubs = state.quizSubmissions.filter((s) => myQuizIds.has(s.quizId));
    const submittedSubs = mySubs.filter((s) => s.status === "submitted");
    const totalWarnings = mySubs.filter((s) => s.status === "late_missed" || s.status === "disqualified").length;
    const draftMats = myMats.filter((m) => m.status !== "sent");
    const draftQuizzes = myQuizzes.filter((q) => q.status !== "sent");
    const pendingStudents = state.users.filter((u) => u.role === "siswa" && u.approvalStatus === "pending");

    // 1. Log terbaru siswa
    const latestLogs = [
      ...state.materialLogs.filter((l) => myMatIds.has(l.materialId)).map((l) => ({ t: l.openedAt, txt: `${l.studentName} (${l.studentClass}) membuka materi "${l.materialTitle}"` })),
      ...mySubs.map((s) => ({ t: s.submittedAt || s.openedAt, txt: `${s.studentName} (${s.studentClass}) — ${s.status === "submitted" ? "Selesai nilai " + s.score : s.status}` }))
    ].sort((a, b) => new Date(b.t) - new Date(a.t));
    const topLog = latestLogs[0];

    // 2. Pengumpulan tugas tercepat
    const fastestSub = [...submittedSubs].filter((s) => s.submittedAt).sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt))[0];

    // 3. Nilai terbaik siswa
    const bestSub = [...submittedSubs].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))[0];

    const guruSlides = [
      {
        color: "ps-blue",
        tag: "📡 LOG TERBARU SISWA",
        title: topLog ? "Aktivitas Belajar Terkini" : "Belum Ada Log Baru",
        desc: topLog ? `${topLog.txt} · ${formatDateTime(topLog.t)}` : "Log pembukaan materi & pengerjaan soal siswa akan tampil otomatis di sini.",
        ctaText: "Buka Pantau →",
        onClick: () => { state.tab = "monitor"; renderGuruShell(); }
      },
      {
        color: "ps-emerald",
        tag: "⚡ PENGUMPULAN TERCEPAT",
        title: fastestSub ? `${fastestSub.studentName} (${fastestSub.studentClass})` : "Menunggu Pengumpulan",
        desc: fastestSub ? `Tercepat mengumpulkan "${fastestSub.quizTitle}" pada ${formatDateTime(fastestSub.submittedAt)} (Nilai ${fastestSub.score}).` : "Belum ada siswa yang mengumpulkan tugas.",
        ctaText: "Lihat Laporan →",
        onClick: () => { state.tab = "monitor"; state.monitorSubTab = "quizzes"; renderGuruShell(); }
      },
      {
        color: "ps-purple",
        tag: "🏆 NILAI TERBAIK SISWA",
        title: bestSub ? `${bestSub.studentName} — Nilai ${bestSub.score}` : "Belum Ada Nilai",
        desc: bestSub ? `Peraih skor tertinggi pada "${bestSub.quizTitle}" (Kelas ${bestSub.studentClass}).` : "Kirim soal ke kelas untuk melihat peraih nilai terbaik.",
        ctaText: "Lihat Prestasi →",
        onClick: () => { state.tab = "monitor"; state.monitorSubTab = "prestasi"; renderGuruShell(); }
      },
      {
        color: "ps-amber",
        tag: "📝 DRAF BELUM SELESAI",
        title: `${draftMats.length} Draf Materi · ${draftQuizzes.length} Draf Soal`,
        desc: (draftMats.length + draftQuizzes.length) > 0
          ? `Segera lanjutkan dan kirim draf Anda agar siswa menerima notifikasi.`
          : "Mantap! Semua materi & soal Anda sudah terkirim ke siswa.",
        ctaText: draftQuizzes.length > 0 ? "Lanjut Buat Soal →" : "Lanjut Buat Materi →",
        onClick: () => { state.tab = draftQuizzes.length > 0 ? "quizzes" : "materials"; renderGuruShell(); }
      }
    ];

    const aiEnabled = !!(state.aiProConfig && state.aiProConfig.enabled);
    const hasAI = hasGuruProAI(state.user);
    const hasNotif = hasGuruProNotif(state.user);
    const pr = calcProPricing(state.aiProConfig || {});

    container.innerHTML = `
      ${renderUpdateBannerHtml()}
      ${renderPromoSliderHtml("guru-promo-slider", guruSlides)}

      ${aiEnabled && !(hasAI && hasNotif) ? `
        <div class="card" style="background:linear-gradient(135deg,#FFFBEB,#FEF3C7);border-color:#FCD34D;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div>
              ${(!hasAI && !hasNotif) ? `
                <div style="font-weight:900;color:#92400E;font-size:13.5px;">👑 Upgrade Guru PRO (AI + Notif · Diskon ${pr.discPct}%!)</div>
                <div style="font-size:11.5px;color:#78350F;">Bundel AI &amp; Notifikasi hanya <b>${formatRupiah(pr.bundlePrice)}</b> (Normal ${formatRupiah(pr.normalTotal)})!</div>
              ` : (hasNotif && !hasAI ? `
                <div style="font-weight:900;color:#92400E;font-size:13px;">🎁 Penawaran Spesial: Paket PRO AI Diskon ${pr.discPct}%!</div>
                <div style="font-size:11.5px;color:#78350F;">Khusus pemilik Notif aktif: hanya <b>${formatRupiah(pr.specialAiPrice)}</b> (Normal ${formatRupiah(pr.priceAi)})!</div>
              ` : `
                <div style="font-weight:900;color:#92400E;font-size:13px;">🎁 Penawaran Spesial: Paket PRO Notif Diskon ${pr.discPct}%!</div>
                <div style="font-size:11.5px;color:#78350F;">Khusus pemilik AI Pro aktif: hanya <b>${formatRupiah(pr.specialNotifPrice)}</b> (Normal ${formatRupiah(pr.priceNotif)})!</div>
              `)}
            </div>
            <button type="button" class="btn btn-xs btn-warning" id="btn-home-pro-offer">${hasAI && !hasNotif ? "Ambil Promo" : "Lihat Paket"}</button>
          </div>
        </div>
      ` : ""}

      ${pendingStudents.length ? `
        <div class="card" style="border-color:#93C5FD;background:#EFF6FF;">
          <h4 class="card-title" style="margin-bottom:6px;color:#1E3A8A;">📥 Persetujuan Siswa Baru (${pendingStudents.length})</h4>
          <div style="font-size:11.5px;color:#334155;margin-bottom:8px;">Siswa berikut mendaftar dan menunggu persetujuan Guru atau Developer:</div>
          ${pendingStudents.map((st) => `
            <div class="track-row">
              <div>
                <div class="track-name">🎒 ${esc(st.namaLengkap)} <span class="pill pill-blue">Kelas ${esc(st.kelas)}</span></div>
                <div class="track-sub">NISN: ${esc(st.nisn)} · HP: ${esc(st.noHp || "-")}</div>
              </div>
              <div style="display:flex;gap:5px;">
                <button type="button" class="btn btn-xs btn-success" data-guru-approve="${st.id}">✅ Setujui</button>
                <button type="button" class="btn btn-xs btn-danger" data-guru-reject="${st.id}">✕</button>
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--primary-soft);color:var(--primary);">📘</div>
          <div><div class="stat-val">${myMats.length}</div><div class="stat-lbl">Materi Tersimpan</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--purple-soft);color:var(--purple);">📝</div>
          <div><div class="stat-val">${myQuizzes.length}</div><div class="stat-lbl">Paket Soal</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--emerald-soft);color:var(--emerald);">✅</div>
          <div><div class="stat-val">${submittedSubs.length}</div><div class="stat-lbl">Soal Dikerjakan</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--danger-soft);color:var(--danger);">⚠️</div>
          <div><div class="stat-val">${totalWarnings}</div><div class="stat-lbl">Peringatan / Telat</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Aksi Cepat Guru</h3>
          <span class="pill pill-blue">v${esc(APP_INFO.version)}</span>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="qa-new-mat">📘 + Buat Materi</button>
          <button type="button" class="btn btn-purple" id="qa-new-quiz">📝 + Buat Soal</button>
        </div>
        <button type="button" class="btn btn-success btn-block" id="qa-my-students" style="margin-top:8px;">
          👥 Daftar Siswa &amp; Nilai Per Kelas Saya
        </button>
        <button type="button" class="btn btn-soft btn-block" id="qa-open-lib" style="margin-top:8px;">
          📚 Buka Perpustakaan Digital MTs
        </button>
        <button type="button" class="btn btn-warning btn-block" id="qa-open-ann" style="margin-top:8px;">
          📢 Kelola Pengumuman Pop-Up Siswa
        </button>
      </div>

      <div class="section-title">
        <span>Aktivitas Siswa Terbaru</span>
        <button type="button" class="btn btn-xs btn-soft" id="qa-open-monitor">Lihat Semua</button>
      </div>
      <div class="card">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px;">💡 Ketuk salah satu aktivitas untuk melihat rincian lengkapnya.</div>
        ${renderRecentTeacherActivity(myMats, myQuizzes)}
      </div>
    `;

    mountPromoSlider("guru-promo-slider", guruSlides);
    bindUpdateButtons(container);
    const homeProBtn = document.getElementById("btn-home-pro-offer");
    if (homeProBtn) {
      homeProBtn.onclick = () => {
        if (hasAI && !hasNotif) openManualPaymentModal("notif_special");
        else { state.tab = "ai_pro"; renderGuruShell(); }
      };
    }

    container.querySelectorAll("[data-guru-approve]").forEach((btn) => {
      btn.onclick = async () => {
        await DB.approveUserAccount(btn.dataset.guruApprove, state.user.namaLengkap);
        showToast("NISN siswa telah disetujui! Notifikasi otomatis terkirim ke siswa.", "success");
      };
    });
    container.querySelectorAll("[data-guru-reject]").forEach((btn) => {
      btn.onclick = () => {
        showConfirmModal("Tolak pendaftaran siswa ini?", async () => {
          await DB.rejectUserAccount(btn.dataset.guruReject, state.user.namaLengkap);
          showToast("Pendaftaran siswa ditolak.");
        }, "Tolak Pendaftaran");
      };
    });
    document.getElementById("qa-new-mat").onclick = () => {
      state.tab = "materials";
      state.materialStep = "pick_subject";
      renderGuruShell();
    };
    document.getElementById("qa-new-quiz").onclick = () => {
      state.tab = "quizzes";
      state.quizStep = "pick_subject";
      renderGuruShell();
    };
    const myStuBtn = document.getElementById("qa-my-students");
    if (myStuBtn) {
      myStuBtn.onclick = () => {
        state.tab = "monitor";
        state.monitorSubTab = "students";
        renderGuruShell();
      };
    }
    const qaLibBtn = document.getElementById("qa-open-lib");
    if (qaLibBtn) {
      qaLibBtn.onclick = () => {
        state.tab = "library";
        renderGuruShell();
      };
    }
    const qaAnnBtn = document.getElementById("qa-open-ann");
    if (qaAnnBtn) {
      qaAnnBtn.onclick = () => {
        state.tab = "announcements";
        renderGuruShell();
      };
    }
    document.getElementById("qa-open-monitor").onclick = () => {
      state.tab = "monitor";
      renderGuruShell();
    };
    container.querySelectorAll("[data-act-id]").forEach((row) => {
      row.onclick = () => {
        openActivityDetailModal(row.dataset.actKind, row.dataset.actId);
      };
    });
  }

  function isDismissedLateSubmission(sub) {
    if (!sub || sub.status !== "late_missed" || !sub.quizId || !sub.studentId) return false;
    const q = (state.quizzes || []).find((x) => x.id === sub.quizId);
    if (!q) return false;
    if (q.skipLateEnforcement) return true;
    return Array.isArray(q.dismissedLateStudentIds) && q.dismissedLateStudentIds.includes(sub.studentId);
  }

  function markQuizDismissedInMemory(quizId, studentId) {
    if (!quizId || !studentId) return;
    const q = (state.quizzes || []).find((x) => x.id === quizId);
    if (!q) return;
    const arr = Array.isArray(q.dismissedLateStudentIds) ? q.dismissedLateStudentIds : [];
    if (!arr.includes(studentId)) q.dismissedLateStudentIds = [...arr, studentId];
  }

  function buildRecentActivityEvents(matsList = null, quizzesList = null) {
    const filterMatIds = Array.isArray(matsList) ? new Set(matsList.map((m) => m.id)) : null;
    const filterQuizIds = Array.isArray(quizzesList) ? new Set(quizzesList.map((q) => q.id)) : null;

    const events = [];
    (state.materialLogs || [])
      .filter((l) => !filterMatIds || filterMatIds.has(l.materialId))
      .forEach((l) => {
        events.push({
          id: l.id,
          kind: "material_log",
          time: l.lastOpenedAt || l.openedAt,
          icon: "👁️",
          title: `${l.studentName} (${l.studentClass}) membuka materi`,
          sub: `${l.materialTitle} · ${formatDateTime(l.lastOpenedAt || l.openedAt)}`,
          badge: l.completed ? `<span class="pill pill-green">Selesai</span>` : `<span class="pill pill-blue">Dibuka</span>`
        });
      });

    (state.quizSubmissions || [])
      .filter((s) => (!filterQuizIds || filterQuizIds.has(s.quizId)) && !isDismissedLateSubmission(s))
      .forEach((s) => {
        const time = s.submittedAt || s.penalizedAt || s.openedAt;
        if (s.status === "disqualified") {
          events.push({
            id: s.id,
            kind: "quiz_submission",
            time,
            icon: "🚨",
            title: `${s.studentName} (${s.studentClass}) DISKUALIFIKASI`,
            sub: `${s.quizTitle} · ${formatDateTime(time)}`,
            badge: `<span class="pill pill-red">Nilai ${s.score !== null && s.score !== undefined ? s.score : 0}</span>`
          });
        } else if (s.status === "late_missed") {
          events.push({
            id: s.id,
            kind: "quiz_submission",
            time,
            icon: "⚠️",
            title: `${s.studentName} (${s.studentClass}) TERLAMBAT`,
            sub: `${s.quizTitle} · Nilai Buruk: ${s.score}`,
            badge: `<span class="pill pill-red">Nilai ${s.score}</span>`
          });
        } else if (s.status === "submitted") {
          events.push({
            id: s.id,
            kind: "quiz_submission",
            time,
            icon: "✅",
            title: `${s.studentName} (${s.studentClass}) selesai soal`,
            sub: `${s.quizTitle} · ${formatDateTime(s.submittedAt)}`,
            badge: `<span class="pill pill-green">Nilai ${s.score}</span>`
          });
        } else {
          events.push({
            id: s.id,
            kind: "quiz_submission",
            time,
            icon: "⏳",
            title: `${s.studentName} (${s.studentClass}) sedang mengerjakan`,
            sub: `${s.quizTitle} · Dibuka ${formatDateTime(s.openedAt)}`,
            badge: `<span class="pill pill-amber">Proses</span>`
          });
        }
      });

    events.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
    return events;
  }

  function renderRecentTeacherActivity(myMats, myQuizzes, limit = 8) {
    const events = buildRecentActivityEvents(myMats, myQuizzes);
    if (!events.length) {
      return `<div class="empty-state"><div class="es-ico">📡</div><div>Belum ada aktivitas pembukaan materi atau pengerjaan soal dari siswa.</div></div>`;
    }
    return events.slice(0, limit).map((e) => `
      <div class="track-row activity-clickable" data-act-kind="${esc(e.kind)}" data-act-id="${esc(e.id)}" title="Ketuk untuk lihat detail aktivitas">
        <div style="flex:1;min-width:0;">
          <div class="track-name">${e.icon} ${esc(e.title)}</div>
          <div class="track-sub">${esc(e.sub)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          ${e.badge}
          <span style="color:var(--primary);font-weight:900;font-size:15px;">›</span>
        </div>
      </div>
    `).join("");
  }

  function toLocalDateTimeInputValue(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openActivityDetailModal(kind, id) {
    const isDev = state.user && state.user.role === "developer";
    const isGuru = state.user && state.user.role === "guru";
    if (!isDev && !isGuru) return;

    if (kind === "material_log") {
      const log = (state.materialLogs || []).find((x) => x.id === id);
      if (!log) { showToast("Data aktivitas materi tidak ditemukan.", "error"); return; }
      const mat = (state.materials || []).find((m) => m.id === log.materialId);
      const stu = (state.users || []).find((u) => u.id === log.studentId);

      openModal(`
        <div class="card-header">
          <h3 class="card-title">👁️ Detail Aktivitas Baca Materi</h3>
          <button type="button" class="btn btn-xs btn-outline" id="act-det-close">✕</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
          <div class="mini-avatar">${renderAvatarHtml(stu && stu.photoUrl, "🎒")}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:900;font-size:14px;color:#0F172A;">${esc(log.studentName)}</div>
            <div style="font-size:11.5px;color:#334155;">NISN ${esc(log.studentNisn || (stu && stu.nisn) || "-")} · Kelas ${esc(log.studentClass || "-")}</div>
          </div>
          ${log.completed ? `<span class="pill pill-green">✓ Selesai</span>` : `<span class="pill pill-blue">👁️ Dibuka</span>`}
        </div>

        <div class="activity-detail-grid">
          <div class="activity-detail-cell" style="grid-column:1/-1;">
            <div class="adc-lbl">Judul Materi</div>
            <div class="adc-val">📘 ${esc(log.materialTitle || (mat && mat.title) || "-")}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Mata Pelajaran</div>
            <div class="adc-val">${esc(log.subjectName || (mat && mat.subjectName) || "-")}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Jumlah Dibuka</div>
            <div class="adc-val">${Number(log.openCount) || 1} kali</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Pertama Dibuka</div>
            <div class="adc-val">${formatDateTime(log.openedAt)}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Terakhir Dibuka</div>
            <div class="adc-val">${formatDateTime(log.lastOpenedAt || log.openedAt)}</div>
          </div>
          <div class="activity-detail-cell" style="grid-column:1/-1;">
            <div class="adc-lbl">Status &amp; Waktu Selesai Baca</div>
            <div class="adc-val">${log.completed ? `✅ Selesai dibaca (${formatDateTime(log.completedAt || log.lastOpenedAt)})` : "📖 Sedang dipelajari / belum klik selesai"}</div>
          </div>
        </div>

        <div class="btn-row" style="margin-top:10px;flex-wrap:wrap;">
          ${isGuru && mat ? `<button type="button" class="btn btn-sm btn-primary" id="act-go-mon-mat">📘 Pantau Materi Ini</button>` : ""}
          ${isDev ? `
            <button type="button" class="btn btn-sm btn-warning" id="act-dev-edit">✏️ Edit Aktivitas</button>
            <button type="button" class="btn btn-sm btn-danger" id="act-dev-del">🗑️ Hapus Permanen</button>
          ` : ""}
          <button type="button" class="btn btn-sm btn-outline" id="act-det-ok">Tutup</button>
        </div>
      `);

      document.getElementById("act-det-close").onclick = closeModal;
      document.getElementById("act-det-ok").onclick = closeModal;
      const goMat = document.getElementById("act-go-mon-mat");
      if (goMat && mat) {
        goMat.onclick = () => {
          closeModal();
          state.tab = "monitor";
          state.monitorSubTab = "materials";
          state.selectedMonitorMaterialId = mat.id;
          renderGuruShell();
        };
      }
      if (isDev) {
        const edBtn = document.getElementById("act-dev-edit");
        if (edBtn) edBtn.onclick = () => openDevActivityFormModal({ kind: "material_log", item: log });
        const delBtn = document.getElementById("act-dev-del");
        if (delBtn) {
          delBtn.onclick = () => {
            showConfirmModal(
              `Hapus permanen log baca materi milik "${log.studentName}" (${log.materialTitle})? Tindakan ini tidak dapat dibatalkan.`,
              async () => {
                try {
                  await DB.deleteActivityLog("material_log", log.id);
                  state.materialLogs = (state.materialLogs || []).filter((x) => x.id !== log.id);
                  render();
                  showToast("Log aktivitas materi berhasil dihapus permanen.", "success");
                } catch (err) {
                  showToast(err.message || "Gagal menghapus log aktivitas.", "error");
                }
              },
              "Hapus Permanen"
            );
          };
        }
      }
      return;
    }

    if (kind === "quiz_submission") {
      const sub = (state.quizSubmissions || []).find((x) => x.id === id);
      if (!sub) { showToast("Data aktivitas pengerjaan soal tidak ditemukan.", "error"); return; }
      const quiz = (state.quizzes || []).find((q) => q.id === sub.quizId);
      const stu = (state.users || []).find((u) => u.id === sub.studentId);
      const vLogs = Array.isArray(sub.violationLogs) ? sub.violationLogs : [];
      const statusLabelMap = {
        submitted: "✅ Selesai Mengumpulkan",
        in_progress: "⏳ Sedang Mengerjakan",
        late_missed: "⚠️ Terlambat / Tidak Mengumpulkan",
        disqualified: "🚨 Diskualifikasi (Anti-Curang)"
      };
      const scoreVal = sub.score !== null && sub.score !== undefined ? Number(sub.score) : null;
      const predikat = scoreVal !== null && window.KelasKitaUtil ? window.KelasKitaUtil.getPredikat(scoreVal) : "-";

      openModal(`
        <div class="card-header">
          <h3 class="card-title">📝 Detail Aktivitas Pengerjaan Soal</h3>
          <button type="button" class="btn btn-xs btn-outline" id="act-det-close">✕</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;background:#F5F3FF;border:1px solid #DDD6FE;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
          <div class="mini-avatar">${renderAvatarHtml(stu && stu.photoUrl, "🎒")}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:900;font-size:14px;color:#0F172A;">${esc(sub.studentName)}</div>
            <div style="font-size:11.5px;color:#334155;">NISN ${esc(sub.studentNisn || (stu && stu.nisn) || "-")} · Kelas ${esc(sub.studentClass || sub.targetClass || "-")}</div>
          </div>
          ${scoreVal !== null ? `<div class="score-badge ${scoreVal >= 75 ? "score-good" : (scoreVal >= 55 ? "score-mid" : "score-bad")}">${scoreVal}</div>` : `<span class="pill pill-amber">Proses</span>`}
        </div>

        ${sub.warningMessage ? `<div class="alert-box alert-danger" style="font-size:12px;">⚠️ ${esc(sub.warningMessage)}</div>` : ""}

        <div class="activity-detail-grid">
          <div class="activity-detail-cell" style="grid-column:1/-1;">
            <div class="adc-lbl">Paket Soal</div>
            <div class="adc-val">📝 ${esc(sub.quizTitle || (quiz && quiz.title) || "-")}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Mata Pelajaran</div>
            <div class="adc-val">${esc(sub.subjectName || (quiz && quiz.subjectName) || "-")}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Status Pengerjaan</div>
            <div class="adc-val">${esc(statusLabelMap[sub.status] || sub.status || "-")}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Nilai &amp; Predikat</div>
            <div class="adc-val">${scoreVal !== null ? `${scoreVal} (${esc(predikat)})` : "Belum dinilai"}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Pengawas Anti-Curang</div>
            <div class="adc-val">${vLogs.length ? `🚨 ${vLogs.length}x Pelanggaran` : "🛡️ Bersih (0)"}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Waktu Dibuka</div>
            <div class="adc-val">${formatDateTime(sub.openedAt)}</div>
          </div>
          <div class="activity-detail-cell">
            <div class="adc-lbl">Waktu Kumpul / Penalti</div>
            <div class="adc-val">${formatDateTime(sub.submittedAt || sub.penalizedAt)}</div>
          </div>
        </div>

        ${vLogs.length ? `
          <div class="alert-box alert-danger" style="font-size:11.5px;margin-top:8px;">
            <div>
              <b>Rincian Log Pelanggaran:</b>
              ${vLogs.slice(0, 8).map((v, i) => `<div>${i + 1}. [${formatDateTime(v.time)}] ${esc(v.reason)}</div>`).join("")}
            </div>
          </div>
        ` : ""}

        <div class="btn-row" style="margin-top:10px;flex-wrap:wrap;">
          ${quiz ? `<button type="button" class="btn btn-sm btn-primary" id="act-inspect-quiz">🔍 Periksa Jawaban &amp; Nilai</button>` : ""}
          ${isDev ? `
            <button type="button" class="btn btn-sm btn-warning" id="act-dev-edit">✏️ Edit Aktivitas</button>
            <button type="button" class="btn btn-sm btn-danger" id="act-dev-del">🗑️ Hapus Permanen</button>
          ` : ""}
          <button type="button" class="btn btn-sm btn-outline" id="act-det-ok">Tutup</button>
        </div>
      `);

      document.getElementById("act-det-close").onclick = closeModal;
      document.getElementById("act-det-ok").onclick = closeModal;
      const insBtn = document.getElementById("act-inspect-quiz");
      if (insBtn && quiz) {
        insBtn.onclick = () => openSubmissionInspectModal(quiz, sub);
      }
      if (isDev) {
        const edBtn = document.getElementById("act-dev-edit");
        if (edBtn) edBtn.onclick = () => openDevActivityFormModal({ kind: "quiz_submission", item: sub });
        const delBtn = document.getElementById("act-dev-del");
        if (delBtn) {
          delBtn.onclick = () => {
            showConfirmModal(
              `Hapus permanen data aktivitas soal milik "${sub.studentName}" (${sub.quizTitle})? Tindakan ini tidak dapat dibatalkan.`,
              async () => {
                try {
                  markQuizDismissedInMemory(sub.quizId, sub.studentId);
                  await DB.deleteActivityLog("quiz_submission", sub.id, { quizId: sub.quizId, studentId: sub.studentId });
                  state.quizSubmissions = (state.quizSubmissions || []).filter((x) => x.id !== sub.id);
                  render();
                  showToast("Data aktivitas soal berhasil dihapus permanen.", "success");
                } catch (err) {
                  showToast(err.message || "Gagal menghapus data aktivitas soal.", "error");
                }
              },
              "Hapus Permanen"
            );
          };
        }
      }
    }
  }

  function openDevActivityFormModal(existing = null) {
    if (!state.user || state.user.role !== "developer") return;
    const isEdit = !!(existing && existing.item);
    const kindInit = isEdit ? existing.kind : "material_log";
    const item = isEdit ? existing.item : null;
    const students = (state.users || []).filter((u) => u.role === "siswa");

    const renderFormBody = (kind) => {
      if (isEdit) {
        if (kind === "material_log") {
          return `
            <div class="alert-box alert-info" style="font-size:12px;">
              👁️ <b>${esc(item.studentName)}</b> (${esc(item.studentClass)}) — ${esc(item.materialTitle)}
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Jumlah Dibuka (Kali)</label>
                <input type="number" class="form-control" id="daf-open-cnt" value="${Number(item.openCount) || 1}" min="1" max="999" required />
              </div>
              <div class="form-group">
                <label class="form-label">Waktu Dibuka</label>
                <input type="datetime-local" class="form-control" id="daf-time" value="${esc(toLocalDateTimeInputValue(item.lastOpenedAt || item.openedAt))}" />
              </div>
            </div>
            <div class="form-group">
              <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" id="daf-completed" ${item.completed ? "checked" : ""} /> ✅ Tandai Selesai Membaca Materi
              </label>
            </div>
          `;
        }
        return `
          <div class="alert-box alert-info" style="font-size:12px;">
            📝 <b>${esc(item.studentName)}</b> (${esc(item.studentClass)}) — ${esc(item.quizTitle)}
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Nilai Akhir (0 - 100)</label>
              <input type="number" class="form-control" id="daf-score" value="${item.score !== null && item.score !== undefined ? item.score : 0}" min="0" max="100" />
            </div>
            <div class="form-group">
              <label class="form-label">Status Pengerjaan</label>
              <select class="form-control" id="daf-status">
                <option value="submitted" ${item.status === "submitted" ? "selected" : ""}>Selesai (submitted)</option>
                <option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>Mengerjakan (in_progress)</option>
                <option value="late_missed" ${item.status === "late_missed" ? "selected" : ""}>Terlambat (late_missed)</option>
                <option value="disqualified" ${item.status === "disqualified" ? "selected" : ""}>Diskualifikasi (disqualified)</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Waktu Aktivitas</label>
            <input type="datetime-local" class="form-control" id="daf-time" value="${esc(toLocalDateTimeInputValue(item.submittedAt || item.penalizedAt || item.openedAt))}" />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan / Peringatan (Opsional)</label>
            <input type="text" class="form-control" id="daf-warn" value="${esc(item.warningMessage || "")}" placeholder="Kosongkan jika tidak ada peringatan" />
          </div>
          <div class="form-group">
            <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:12px;cursor:pointer;">
              <input type="checkbox" id="daf-clr-vio" /> 🧹 Bersihkan seluruh log pelanggaran anti-curang
            </label>
          </div>
        `;
      }

      // Mode Tambah Baru (Developer)
      const stuOpts = students.length
        ? students.map((s) => `<option value="${esc(s.id)}">${esc(s.namaLengkap)} (Kelas ${esc(s.kelas)} · ${esc(s.nisn)})</option>`).join("")
        : `<option value="">-- Belum ada data siswa --</option>`;

      if (kind === "material_log") {
        const matOpts = (state.materials || []).map((m) => `<option value="${esc(m.id)}">[${esc(m.targetClass)}] ${esc(m.subjectName)} — ${esc(m.title)}</option>`).join("");
        return `
          <div class="form-group">
            <label class="form-label">Pilih Siswa *</label>
            <select class="form-control" id="daf-student" required>${stuOpts}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Pilih Materi *</label>
            <select class="form-control" id="daf-material">${matOpts || `<option value="">-- Ketik judul manual di bawah --</option>`}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Judul Materi (Otomatis dari pilihan di atas / ketik manual)</label>
            <input type="text" class="form-control" id="daf-custom-title" placeholder="Opsional jika memilih dari daftar materi" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Jumlah Dibuka</label>
              <input type="number" class="form-control" id="daf-open-cnt" value="1" min="1" max="999" />
            </div>
            <div class="form-group">
              <label class="form-label">Waktu Aktivitas</label>
              <input type="datetime-local" class="form-control" id="daf-time" value="${esc(toLocalDateTimeInputValue(null))}" />
            </div>
          </div>
          <div class="form-group">
            <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:12.5px;cursor:pointer;">
              <input type="checkbox" id="daf-completed" checked /> ✅ Tandai Selesai Membaca
            </label>
          </div>
        `;
      }

      const quizOpts = (state.quizzes || []).map((q) => `<option value="${esc(q.id)}">[${esc(q.targetClass)}] ${esc(q.subjectName)} — ${esc(q.title)}</option>`).join("");
      return `
        <div class="form-group">
          <label class="form-label">Pilih Siswa *</label>
          <select class="form-control" id="daf-student" required>${stuOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Pilih Paket Soal *</label>
          <select class="form-control" id="daf-quiz">${quizOpts || `<option value="">-- Ketik judul manual di bawah --</option>`}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Judul Paket Soal (Opsional / manual)</label>
          <input type="text" class="form-control" id="daf-custom-title" placeholder="Opsional jika memilih dari daftar soal" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Nilai (0 - 100)</label>
            <input type="number" class="form-control" id="daf-score" value="85" min="0" max="100" />
          </div>
          <div class="form-group">
            <label class="form-label">Status</label>
            <select class="form-control" id="daf-status">
              <option value="submitted" selected>Selesai (submitted)</option>
              <option value="in_progress">Mengerjakan (in_progress)</option>
              <option value="late_missed">Terlambat (late_missed)</option>
              <option value="disqualified">Diskualifikasi (disqualified)</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Waktu Aktivitas</label>
          <input type="datetime-local" class="form-control" id="daf-time" value="${esc(toLocalDateTimeInputValue(null))}" />
        </div>
        <div class="form-group">
          <label class="form-label">Catatan / Peringatan (Opsional)</label>
          <input type="text" class="form-control" id="daf-warn" placeholder="Opsional" />
        </div>
      `;
    };

    openModal(`
      <div class="card-header">
        <h3 class="card-title">${isEdit ? "✏️ Edit Aktivitas Siswa (Developer)" : "➕ Tambah Aktivitas Siswa (Developer)"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="daf-close">✕</button>
      </div>
      <form id="daf-form">
        ${!isEdit ? `
          <div class="form-group">
            <label class="form-label">Jenis Aktivitas *</label>
            <select class="form-control" id="daf-kind">
              <option value="material_log" ${kindInit === "material_log" ? "selected" : ""}>👁️ Log Membuka Materi</option>
              <option value="quiz_submission" ${kindInit === "quiz_submission" ? "selected" : ""}>📝 Log Pengerjaan Soal &amp; Nilai</option>
            </select>
          </div>
        ` : ""}
        <div id="daf-fields">${renderFormBody(kindInit)}</div>
        <button type="submit" class="btn btn-primary btn-block">${isEdit ? "💾 Simpan Perubahan Aktivitas" : "➕ Simpan Aktivitas Baru"}</button>
      </form>
    `);

    document.getElementById("daf-close").onclick = closeModal;
    const kindSel = document.getElementById("daf-kind");
    if (kindSel) {
      kindSel.onchange = () => {
        const box = document.getElementById("daf-fields");
        if (box) box.innerHTML = renderFormBody(kindSel.value);
      };
    }

    document.getElementById("daf-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const activeKind = isEdit ? kindInit : (kindSel ? kindSel.value : "material_log");
      const timeRaw = document.getElementById("daf-time") ? document.getElementById("daf-time").value : "";
      const isoTime = timeRaw ? new Date(timeRaw).toISOString() : DB.nowISO();

      try {
        if (isEdit) {
          if (activeKind === "material_log") {
            const done = !!document.getElementById("daf-completed").checked;
            await DB.updateActivityLog("material_log", item.id, {
              openCount: Math.max(1, parseInt(document.getElementById("daf-open-cnt").value, 10) || 1),
              completed: done,
              completedAt: done ? (item.completedAt || isoTime) : null,
              lastOpenedAt: isoTime
            });
          } else {
            const st = document.getElementById("daf-status").value;
            const sc = Math.max(0, Math.min(100, Number(document.getElementById("daf-score").value) || 0));
            const warnTxt = (document.getElementById("daf-warn").value || "").trim();
            const patch = {
              status: st,
              score: st === "in_progress" ? null : sc,
              warningMessage: warnTxt,
              warningIssued: !!warnTxt || st === "late_missed" || st === "disqualified"
            };
            if (st === "submitted") patch.submittedAt = isoTime;
            else if (st === "late_missed" || st === "disqualified") patch.penalizedAt = isoTime;
            else patch.openedAt = isoTime;

            if (document.getElementById("daf-clr-vio") && document.getElementById("daf-clr-vio").checked) {
              patch.violationLogs = [];
              patch.disqualifyCount = 0;
              if (!warnTxt && st === "submitted") patch.warningIssued = false;
            }
            await DB.updateActivityLog("quiz_submission", item.id, patch);
          }
          closeModal();
          showToast("Aktivitas siswa berhasil diperbarui!", "success");
          return;
        }

        // Mode Tambah Baru
        const stuId = document.getElementById("daf-student").value;
        const stu = students.find((u) => u.id === stuId);
        if (!stu) { showToast("Pilih siswa terlebih dahulu.", "error"); return; }

        if (activeKind === "material_log") {
          const matId = document.getElementById("daf-material") ? document.getElementById("daf-material").value : "";
          const mat = (state.materials || []).find((m) => m.id === matId);
          const customTitle = (document.getElementById("daf-custom-title").value || "").trim();
          const finalTitle = customTitle || (mat && mat.title) || "Materi Pelajaran";
          await DB.createActivityLog("material_log", {
            materialId: mat ? mat.id : "manual_mat",
            materialTitle: finalTitle,
            subjectName: (mat && mat.subjectName) || "Umum",
            targetClass: (mat && mat.targetClass) || stu.kelas || "",
            studentId: stu.id,
            studentNisn: stu.nisn || "-",
            studentName: stu.namaLengkap,
            studentClass: stu.kelas || "",
            openCount: Math.max(1, parseInt(document.getElementById("daf-open-cnt").value, 10) || 1),
            completed: !!document.getElementById("daf-completed").checked,
            openedAt: isoTime,
            lastOpenedAt: isoTime
          });
        } else {
          const quizId = document.getElementById("daf-quiz") ? document.getElementById("daf-quiz").value : "";
          const quiz = (state.quizzes || []).find((q) => q.id === quizId);
          const customTitle = (document.getElementById("daf-custom-title").value || "").trim();
          const finalTitle = customTitle || (quiz && quiz.title) || "Paket Soal";
          const st = document.getElementById("daf-status").value;
          await DB.createActivityLog("quiz_submission", {
            quizId: quiz ? quiz.id : "manual_quiz",
            quizTitle: finalTitle,
            subjectName: (quiz && quiz.subjectName) || "Umum",
            targetClass: (quiz && quiz.targetClass) || stu.kelas || "",
            studentId: stu.id,
            studentNisn: stu.nisn || "-",
            studentName: stu.namaLengkap,
            studentClass: stu.kelas || "",
            status: st,
            score: st === "in_progress" ? null : Math.max(0, Math.min(100, Number(document.getElementById("daf-score").value) || 0)),
            warningMessage: (document.getElementById("daf-warn").value || "").trim(),
            openedAt: isoTime,
            submittedAt: st === "submitted" ? isoTime : null,
            penalizedAt: (st === "late_missed" || st === "disqualified") ? isoTime : null
          });
        }
        closeModal();
        showToast("Aktivitas siswa baru berhasil ditambahkan!", "success");
      } catch (err) {
        showToast(err.message || "Gagal menyimpan aktivitas.", "error");
      }
    };
  }

  // ================= GURU: TAB BUAT MATERI (PILIH MAPEL -> EDITOR MS WORD) =================

  function renderGuruMaterials(container) {
    if (state.materialStep === "pick_subject") {
      renderSubjectPicker(container, "Buat Materi Pelajaran", (subject) => {
        state.editingMaterial = {
          id: null,
          subjectId: subject.id,
          subjectName: subject.name,
          title: "",
          targetClass: state.user.waliKelas || state.classes[0] || "8A",
          contentHtml: "",
          status: "draft"
        };
        state.materialStep = "editor";
        renderGuruShell();
      }, () => {
        state.materialStep = "list";
        renderGuruShell();
      });
      return;
    }

    if (state.materialStep === "editor" && state.editingMaterial) {
      renderMaterialWordEditorScreen(container);
      return;
    }

    // Default: Daftar Materi Guru + Tombol Mulai Buat Materi
    const myMats = state.materials
      .filter((m) => m.teacherId === state.user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📘 Pembuatan Materi Pelajaran</h3>
            <div style="font-size:12px;color:var(--text-muted);">Pilih mata pelajaran lalu tulis materi dengan editor ala Microsoft Word.</div>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="btn-start-material">
          ✨ Mulai Buat Materi Baru
        </button>
      </div>

      <div class="section-title"><span>Materi Tersimpan (${myMats.length})</span></div>
      ${myMats.length === 0 ? `
        <div class="card empty-state">
          <div class="es-ico">📄</div>
          <div>Belum ada materi tersimpan. Klik tombol di atas untuk membuat materi pertama!</div>
        </div>
      ` : myMats.map((m) => {
        const openedCount = state.materialLogs.filter((l) => l.materialId === m.id).length;
        const classStudents = state.users.filter((u) => u.role === "siswa" && (u.kelas || "").toUpperCase() === (m.targetClass || "").toUpperCase()).length;
        return `
          <div class="item-card">
            <div class="item-meta">
              <span class="pill pill-blue">${esc(m.subjectName)}</span>
              <span class="pill pill-purple">Kelas ${esc(m.targetClass)}</span>
              <span class="pill ${m.status === "sent" ? "pill-green" : "pill-amber"}">${m.status === "sent" ? "✓ Terkirim" : "Draft"}</span>
            </div>
            <h4 class="item-title">${esc(m.title)}</h4>
            <div class="item-info">
              👨‍🏫 ${esc(m.teacherName)} (Wali ${esc(m.teacherClass || "-")}) · 📅 ${formatDateTime(m.createdAt)}<br/>
              👁️ Dibuka oleh <b>${openedCount}/${classStudents}</b> siswa kelas ${esc(m.targetClass)}
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-edit-mat="${m.id}">✏️ Edit</button>
              ${m.status !== "sent" ? `<button type="button" class="btn btn-sm btn-success" data-send-mat="${m.id}">📤 Kirim</button>` : ""}
              <button type="button" class="btn btn-sm btn-soft" data-track-mat="${m.id}">📊 Pantau</button>
              <button type="button" class="btn btn-sm btn-danger" style="flex:0;" data-del-mat="${m.id}">🗑️</button>
            </div>
          </div>
        `;
      }).join("")}
    `;

    document.getElementById("btn-start-material").onclick = () => {
      state.materialStep = "pick_subject";
      renderGuruShell();
    };

    container.querySelectorAll("[data-edit-mat]").forEach((btn) => {
      btn.onclick = () => {
        const found = state.materials.find((m) => m.id === btn.dataset.editMat);
        if (!found) return;
        state.editingMaterial = { ...found };
        state.materialStep = "editor";
        renderGuruShell();
      };
    });

    container.querySelectorAll("[data-send-mat]").forEach((btn) => {
      btn.onclick = async () => {
        const found = state.materials.find((m) => m.id === btn.dataset.sendMat);
        if (!found) return;
        await publishMaterial(found);
      };
    });

    container.querySelectorAll("[data-track-mat]").forEach((btn) => {
      btn.onclick = () => {
        state.tab = "monitor";
        state.monitorSubTab = "materials";
        state.selectedMonitorMaterialId = btn.dataset.trackMat;
        renderGuruShell();
      };
    });

    container.querySelectorAll("[data-del-mat]").forEach((btn) => {
      btn.onclick = () => {
        showConfirmModal("Hapus materi ini secara permanen?", async () => {
          await DB.deleteDoc("materials", btn.dataset.delMat);
          showToast("Materi berhasil dihapus.");
        }, "Hapus Materi");
      };
    });
  }

  function openEditSubjectModal(sub, onSaved) {
    openModal(`
      <div class="card-header">
        <h3 class="card-title">✏️ Edit Mata Pelajaran</h3>
        <button type="button" class="btn btn-xs btn-outline" id="es-close">✕</button>
      </div>
      <form id="edit-subject-form">
        <div class="form-group">
          <label class="form-label">Nama Mata Pelajaran *</label>
          <input type="text" class="form-control" id="es-name" value="${esc(sub.name || "")}" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Ikon</label>
            <input type="text" class="form-control" id="es-icon" value="${esc(sub.icon || "📘")}" maxlength="4" />
          </div>
          <div class="form-group">
            <label class="form-label">Warna Kartu</label>
            <input type="color" class="form-control" id="es-color" value="${esc(sub.color || "#2563EB")}" style="height:38px;padding:3px;" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">💾 Simpan Perubahan Mapel</button>
      </form>
    `);
    document.getElementById("es-close").onclick = closeModal;
    document.getElementById("edit-subject-form").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await DB.updateSubject(sub.id, {
          name: document.getElementById("es-name").value,
          icon: document.getElementById("es-icon").value,
          color: document.getElementById("es-color").value
        });
        closeModal();
        showToast("Mata pelajaran berhasil diperbarui!", "success");
        if (typeof onSaved === "function") onSaved();
      } catch (err) {
        showToast(err.message || "Gagal mengedit mapel.", "error");
      }
    };
  }

  function renderSubjectPicker(container, headingTitle, onSelectSubject, onBack) {
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${esc(headingTitle)}</h3>
          <button type="button" class="btn btn-xs btn-outline" id="sp-back">← Kembali</button>
        </div>
        <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
          Langkah 1: Pilih mata pelajaran yang sudah ada, buat baru, atau edit/hapus mapel.
        </p>
      </div>

      <div class="subject-grid">
        ${state.subjects.map((sub) => `
          <div class="subject-tile" style="display:flex;flex-direction:column;justify-content:space-between;padding:10px;text-align:center;">
            <div data-pick-sub="${sub.id}" style="cursor:pointer;">
              <div class="subject-ico" style="background:${esc(sub.color || "#2563EB")};margin:0 auto 6px;">${esc(sub.icon || "📘")}</div>
              <div class="subject-name">${esc(sub.name)}</div>
              <div class="subject-sub">Ketuk untuk pilih</div>
            </div>
            <div class="subj-card-actions">
              <button type="button" class="btn btn-xs btn-soft" data-edit-sub="${sub.id}" title="Edit Mapel" style="padding:3px 7px;font-size:10.5px;">✏️ Edit</button>
              <button type="button" class="btn btn-xs btn-danger" data-del-sub="${sub.id}" title="Hapus Mapel" style="padding:3px 7px;font-size:10.5px;">🗑️</button>
            </div>
          </div>
        `).join("")}

        <button type="button" class="subject-tile subject-tile-add" id="btn-create-subject">
          ＋ Buat Mata Pelajaran Baru
        </button>
      </div>
    `;

    document.getElementById("sp-back").onclick = onBack;
    container.querySelectorAll("[data-pick-sub]").forEach((btn) => {
      btn.onclick = () => {
        const sub = state.subjects.find((s) => s.id === btn.dataset.pickSub);
        if (sub) onSelectSubject(sub);
      };
    });
    container.querySelectorAll("[data-edit-sub]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const sub = state.subjects.find((s) => s.id === btn.dataset.editSub);
        if (sub) openEditSubjectModal(sub, () => renderSubjectPicker(container, headingTitle, onSelectSubject, onBack));
      };
    });
    container.querySelectorAll("[data-del-sub]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const sub = state.subjects.find((s) => s.id === btn.dataset.delSub);
        if (!sub) return;
        showConfirmModal(`Hapus mata pelajaran "${sub.name}"?`, async () => {
          await DB.deleteSubject(sub.id);
          showToast(`Mapel "${sub.name}" dihapus.`);
          renderSubjectPicker(container, headingTitle, onSelectSubject, onBack);
        }, "Hapus Mata Pelajaran");
      };
    });

    document.getElementById("btn-create-subject").onclick = () => {
      openModal(`
        <div class="card-header">
          <h3 class="card-title">＋ Mata Pelajaran Baru</h3>
          <button type="button" class="btn btn-xs btn-outline" id="ns-close">✕</button>
        </div>
        <form id="new-subject-form">
          <div class="form-group">
            <label class="form-label">Nama Mata Pelajaran *</label>
            <input type="text" class="form-control" id="ns-name" placeholder="Contoh: Fisika, PJOK, Seni Budaya" required />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Ikon</label>
              <select class="form-control" id="ns-icon">
                <option value="📐">📐 Matematika</option>
                <option value="🔬">🔬 Sains / Lab</option>
                <option value="📚">📚 Bahasa / Sastra</option>
                <option value="🌍">🌍 Geografi / IPS</option>
                <option value="💻">💻 Komputer / TIK</option>
                <option value="🎨">🎨 Seni Budaya</option>
                <option value="⚽">⚽ Olahraga</option>
                <option value="🕌">🕌 Agama</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Warna Kartu</label>
              <select class="form-control" id="ns-color">
                <option value="#2563EB">Biru</option>
                <option value="#059669">Hijau</option>
                <option value="#DC2626">Merah</option>
                <option value="#7C3AED">Ungu</option>
                <option value="#D97706">Oranye</option>
                <option value="#0891B2">Tosca</option>
              </select>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Simpan &amp; Gunakan Mapel Ini</button>
        </form>
      `);
      document.getElementById("ns-close").onclick = closeModal;
      document.getElementById("new-subject-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const name = document.getElementById("ns-name").value.trim();
        if (!name) return;
        const created = await DB.addDoc("subjects", {
          name,
          icon: document.getElementById("ns-icon").value,
          color: document.getElementById("ns-color").value,
          createdBy: state.user.id
        });
        closeModal();
        showToast(`Mata pelajaran "${name}" dibuat!`, "success");
        onSelectSubject(created);
      };
    };
  }

  function renderMaterialWordEditorScreen(container) {
    const mat = state.editingMaterial;
    const classOpts = state.classes.map((c) => `<option value="${esc(c)}" ${c === mat.targetClass ? "selected" : ""}>Kelas ${esc(c)}</option>`).join("");

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="pill pill-blue">${esc(mat.subjectName)}</span>
            <h3 class="card-title" style="margin-top:4px;">Lembar Pembuatan Materi</h3>
          </div>
          <button type="button" class="btn btn-xs btn-outline" id="me-back">← Batal</button>
        </div>

        <div class="alert-box alert-info" style="padding:8px 10px;font-size:11.5px;">
          <div>
            <b>Guru:</b> ${esc(state.user.namaLengkap)} (Wali Kelas ${esc(state.user.waliKelas || "-")})<br/>
            <b>Tanggal Pembuatan:</b> ${formatDateTime(mat.createdAt || DB.nowISO())}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Judul Materi Pelajaran *</label>
          <input type="text" class="form-control" id="me-title" value="${esc(mat.title)}" placeholder="Contoh: Bab 2 - Persamaan Linear Dua Variabel" />
        </div>

        <div class="form-group">
          <label class="form-label">Kirim Khusus ke Kelas *</label>
          <select class="form-control" id="me-class">${classOpts}</select>
        </div>

        <div class="form-group">
          <label class="form-label">🎬 URL Video Pembelajaran (Opsional — YouTube / Google Drive / MP4)</label>
          <input type="url" class="form-control" id="me-video-url" value="${esc(mat.videoUrl || "")}" placeholder="Tempel link video, misal: https://youtu.be/..." />
        </div>

        <div class="form-group">
          <label class="form-label">Isi Materi (Editor Lengkap ala Microsoft Word · Tab Sisipkan → Video juga tersedia)</label>
          <div id="material-word-editor-mount"></div>
        </div>

        <div class="btn-row">
          <button type="button" class="btn btn-outline" id="me-save-draft">💾 Simpan Draft</button>
          <button type="button" class="btn btn-success" id="me-save-send">📤 Simpan &amp; Kirim ke Siswa</button>
        </div>
      </div>
    `;

    state.materialWordEditor = new window.WordEditor("#material-word-editor-mount", {
      placeholder: "Tulis materi lengkap di sini: gunakan Heading, Bold/Italic, Tabel, Gambar, Rumus Matematika, Kotak Catatan...",
      minHeight: 280,
      initialHtml: mat.contentHtml || ""
    });

    document.getElementById("me-back").onclick = () => {
      state.materialStep = "list";
      state.editingMaterial = null;
      renderGuruShell();
    };

    const collectAndSave = async (shouldSend) => {
      const title = document.getElementById("me-title").value.trim();
      const targetClass = document.getElementById("me-class").value;
      const videoUrl = (document.getElementById("me-video-url").value || "").trim();
      const contentHtml = state.materialWordEditor.getHtml();

      if (!title) {
        showToast("Judul materi wajib diisi!", "error");
        return;
      }
      if (!state.materialWordEditor.getText() && !contentHtml.includes("<img") && !contentHtml.includes("<iframe") && !contentHtml.includes("<video") && !videoUrl) {
        showToast("Isi materi atau URL video tidak boleh kosong!", "error");
        return;
      }

      const payload = {
        subjectId: mat.subjectId,
        subjectName: mat.subjectName,
        title,
        videoUrl,
        targetClass: targetClass.toUpperCase(),
        teacherId: state.user.id,
        teacherName: state.user.namaLengkap,
        teacherClass: state.user.waliKelas || "-",
        contentHtml,
        status: shouldSend ? "sent" : (mat.status || "draft"),
        createdAt: mat.createdAt || DB.nowISO(),
        updatedAt: DB.nowISO()
      };

      let saved;
      if (mat.id) {
        saved = await DB.setDoc("materials", mat.id, payload);
      } else {
        saved = await DB.addDoc("materials", payload);
      }

      if (shouldSend) {
        await publishMaterial(saved);
      } else {
        showToast("Materi berhasil disimpan sebagai Draft!", "success");
      }

      state.materialStep = "list";
      state.editingMaterial = null;
      renderGuruShell();
    };

    document.getElementById("me-save-draft").onclick = () => collectAndSave(false);
    document.getElementById("me-save-send").onclick = () => collectAndSave(true);
  }

  async function publishMaterial(material) {
    const updated = await DB.updateDoc("materials", material.id, {
      status: "sent",
      sentAt: DB.nowISO()
    });
    const proFeatureActive = !!(state.aiProConfig && state.aiProConfig.enabled);
    if (!proFeatureActive || hasGuruProNotif(state.user)) {
      await DB.sendClassNotification({
        targetClass: material.targetClass,
        type: "material",
        title: `📘 Materi Baru: ${material.subjectName}`,
        body: `${material.teacherName} mengirim materi "${material.title}" khusus kelas ${material.targetClass}.`,
        refId: material.id,
        senderName: material.teacherName
      });
      showToast(`Materi terkirim ke Kelas ${material.targetClass} (+Notifikasi Push Siswa)!`, "success");
    } else {
      showToast(`Materi terkirim ke Kelas ${material.targetClass}. Aktifkan PRO Notifikasi / Bundel 60% agar siswa menerima notifikasi push otomatis!`, "success");
    }
    return updated;
  }

  // ================= GURU: TAB BUAT SOAL (PILIH MAPEL -> EDITOR + BATAS WAKTU) =================

  function renderGuruQuizzes(container) {
    if (state.quizStep === "pick_subject") {
      renderSubjectPicker(container, "Buat Soal & Tugas Berbatas Waktu", (subject) => {
        state.editingQuiz = {
          id: null,
          subjectId: subject.id,
          subjectName: subject.name,
          title: "",
          targetClass: state.user.waliKelas || state.classes[0] || "8A",
          durationHours: 8,
          latePenaltyScore: 0,
          descriptionHtml: "<p>Kerjakan soal berikut dengan jujur sebelum batas waktu berakhir.</p>",
          questions: [],
          wordSheetHtml: "",
          status: "draft"
        };
        state.quizInputMode = "word";
        state.quizStep = "editor";
        renderGuruShell();
      }, () => {
        state.quizStep = "list";
        renderGuruShell();
      });
      return;
    }

    if (state.quizStep === "editor" && state.editingQuiz) {
      renderQuizEditorScreen(container);
      return;
    }

    const myQuizzes = state.quizzes
      .filter((q) => q.teacherId === state.user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📝 Pembuatan Soal &amp; Tugas</h3>
            <div style="font-size:12px;color:var(--text-muted);">Atur batas waktu pengerjaan (misal 8 jam / 1 hari). Siswa terlambat otomatis mendapat peringatan &amp; nilai buruk.</div>
          </div>
        </div>
        <button type="button" class="btn btn-purple btn-block" id="btn-start-quiz">
          ✨ Mulai Buat Paket Soal Baru
        </button>
      </div>

      <div class="section-title"><span>Paket Soal Tersimpan (${myQuizzes.length})</span></div>
      ${myQuizzes.length === 0 ? `
        <div class="card empty-state">
          <div class="es-ico">📝</div>
          <div>Belum ada paket soal. Buat soal pertama Anda sekarang!</div>
        </div>
      ` : myQuizzes.map((q) => {
        const subs = state.quizSubmissions.filter((s) => s.quizId === q.id);
        const doneCnt = subs.filter((s) => s.status === "submitted").length;
        const lateCnt = subs.filter((s) => s.status === "late_missed").length;
        const cd = q.deadlineAt ? formatCountdown(q.deadlineAt) : null;
        return `
          <div class="item-card">
            <div class="item-meta">
              <span class="pill pill-purple">${esc(q.subjectName)}</span>
              <span class="pill pill-blue">Kelas ${esc(q.targetClass)}</span>
              <span class="pill ${q.status === "sent" ? "pill-green" : "pill-amber"}">${q.status === "sent" ? "✓ Terkirim" : "Draft"}</span>
              <span class="pill pill-gray">⏱ ${esc(q.durationLabel || (q.durationHours + " Jam"))}</span>
            </div>
            <h4 class="item-title">${esc(q.title)}</h4>
            ${cd && q.status === "sent" ? `
              <div class="countdown-bar ${cd.expired ? "expired" : ""}" data-countdown="${esc(q.deadlineAt)}">
                ⏱ ${cd.expired ? "WAKTU HABIS" : "Sisa Waktu: " + cd.text}
              </div>` : ""}
            <div class="item-info">
              👨‍🏫 ${esc(q.teacherName)} · 📅 ${formatDateTime(q.createdAt)} · ${(q.questions || []).length} Soal<br/>
              ✅ Selesai: <b>${doneCnt}</b> · ⚠️ Terlambat/Tidak Mengerjakan: <b style="color:var(--danger);">${lateCnt}</b>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-edit-quiz="${q.id}">✏️ Edit</button>
              ${q.status !== "sent" ? `<button type="button" class="btn btn-sm btn-success" data-send-quiz="${q.id}">📤 Kirim</button>` : ""}
              <button type="button" class="btn btn-sm btn-soft" data-track-quiz="${q.id}">📊 Pantau &amp; Nilai</button>
              <button type="button" class="btn btn-sm btn-danger" style="flex:0;" data-del-quiz="${q.id}">🗑️</button>
            </div>
          </div>
        `;
      }).join("")}
    `;

    document.getElementById("btn-start-quiz").onclick = () => {
      state.quizStep = "pick_subject";
      renderGuruShell();
    };

    container.querySelectorAll("[data-edit-quiz]").forEach((btn) => {
      btn.onclick = () => {
        const found = state.quizzes.find((q) => q.id === btn.dataset.editQuiz);
        if (!found) return;
        state.editingQuiz = JSON.parse(JSON.stringify(found));
        state.quizInputMode = (found.questions && found.questions.length) ? "items" : "word";
        state.quizStep = "editor";
        renderGuruShell();
      };
    });

    container.querySelectorAll("[data-send-quiz]").forEach((btn) => {
      btn.onclick = async () => {
        const found = state.quizzes.find((q) => q.id === btn.dataset.sendQuiz);
        if (!found) return;
        await publishQuiz(found);
      };
    });

    container.querySelectorAll("[data-track-quiz]").forEach((btn) => {
      btn.onclick = () => {
        state.tab = "monitor";
        state.monitorSubTab = "quizzes";
        state.selectedMonitorQuizId = btn.dataset.trackQuiz;
        renderGuruShell();
      };
    });

    container.querySelectorAll("[data-del-quiz]").forEach((btn) => {
      btn.onclick = () => {
        showConfirmModal("Hapus paket soal ini secara permanen?", async () => {
          await DB.deleteDoc("quizzes", btn.dataset.delQuiz);
          showToast("Paket soal dihapus.");
        }, "Hapus Paket Soal");
      };
    });
  }

  function renderQuizEditorScreen(container) {
    const qz = state.editingQuiz;
    const classOpts = state.classes.map((c) => `<option value="${esc(c)}" ${c === qz.targetClass ? "selected" : ""}>Kelas ${esc(c)}</option>`).join("");

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="pill pill-purple">${esc(qz.subjectName)}</span>
            <h3 class="card-title" style="margin-top:4px;">Lembar Pembuatan Soal</h3>
          </div>
          <button type="button" class="btn btn-xs btn-outline" id="qe-back">← Batal</button>
        </div>

        <div class="alert-box alert-info" style="padding:8px 10px;font-size:11.5px;">
          <div>
            <b>Guru:</b> ${esc(state.user.namaLengkap)} (Wali ${esc(state.user.waliKelas || "-")})<br/>
            <b>Tanggal Pembuatan:</b> ${formatDateTime(qz.createdAt || DB.nowISO())}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Judul Paket Soal / Ulangan *</label>
          <input type="text" class="form-control" id="qe-title" value="${esc(qz.title)}" placeholder="Contoh: Ulangan Harian 1 - Teorema Pythagoras" />
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Kirim Khusus ke Kelas *</label>
            <select class="form-control" id="qe-class">${classOpts}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Batas Waktu Pengerjaan *</label>
            <select class="form-control" id="qe-duration">
              <option value="0.25" ${qz.durationHours == 0.25 ? "selected" : ""}>15 Menit</option>
              <option value="1" ${qz.durationHours == 1 ? "selected" : ""}>1 Jam</option>
              <option value="2" ${qz.durationHours == 2 ? "selected" : ""}>2 Jam</option>
              <option value="4" ${qz.durationHours == 4 ? "selected" : ""}>4 Jam</option>
              <option value="8" ${qz.durationHours == 8 ? "selected" : ""}>8 Jam (Rekomendasi)</option>
              <option value="24" ${qz.durationHours == 24 ? "selected" : ""}>1 Hari (24 Jam)</option>
              <option value="72" ${qz.durationHours == 72 ? "selected" : ""}>3 Hari</option>
              <option value="custom">Custom (Masukkan Jam)</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group hidden" id="qe-custom-dur-wrap">
            <label class="form-label">Durasi Custom (Jam)</label>
            <input type="number" step="0.5" min="0.1" class="form-control" id="qe-custom-hours" value="${qz.durationHours || 8}" />
          </div>
          <div class="form-group">
            <label class="form-label">Nilai Penalti Jika Terlambat</label>
            <input type="number" min="0" max="50" class="form-control" id="qe-penalty" value="${qz.latePenaltyScore !== undefined ? qz.latePenaltyScore : 0}" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">🎬 URL Video Pengantar Soal (Opsional — YouTube / Google Drive / MP4)</label>
          <input type="url" class="form-control" id="qe-video-url" value="${esc(qz.videoUrl || "")}" placeholder="Tempel link video untuk soal, misal: https://youtu.be/..." />
        </div>

        <div class="form-group">
          <label class="form-label">Petunjuk Pengerjaan (Rich Text Editor · Tombol 🎬 di tiap soal juga tersedia)</label>
          <div id="quiz-desc-editor-mount"></div>
        </div>
      </div>

      <div class="card">
        <div class="subtabs" style="margin-bottom:10px;">
          <button type="button" class="subtab-btn ${state.quizInputMode === "word" ? "active" : ""}" id="qmode-word">📄 1 Lembar Word (Copy-Paste 10+ Soal)</button>
          <button type="button" class="subtab-btn ${state.quizInputMode === "items" ? "active" : ""}" id="qmode-items">🧩 Per-Butir (${qz.questions.length} Soal)</button>
        </div>

        <div id="quiz-word-mode-panel" class="${state.quizInputMode === "word" ? "" : "hidden"}">
          <div class="alert-box alert-info" style="font-size:11.5px;padding:9px 11px;margin-bottom:10px;">
            <div>
              <b>⚡ Cara Cepat Copy-Paste 10–40 Soal Sekaligus dari Microsoft Word:</b><br/>
              Tempel langsung seluruh soal di lembar bawah dengan format nomor <code>1.</code> <code>2.</code> <code>3.</code>, pilihan <code>A.</code> <code>B.</code> <code>C.</code> <code>D.</code>, dan baris <code>Kunci: A</code> (atau beri tanda <code>*</code> di depan pilihan benar, misal <code>*A. 5 cm</code>). Soal tanpa pilihan A–D otomatis menjadi <b>Isian/Esai</b>!
            </div>
          </div>
          <div class="btn-row" style="margin-bottom:8px;">
            <button type="button" class="btn btn-xs btn-soft" id="btn-fill-word-sample">📋 Isi Contoh 5 Soal</button>
            <button type="button" class="btn btn-xs btn-primary" id="btn-parse-word-now">⚡ Konversi ke Daftar Soal</button>
          </div>
          <div id="quiz-word-sheet-mount"></div>
          <div id="quiz-word-parse-status" style="margin-top:8px;font-size:12px;font-weight:700;color:var(--emerald);"></div>
        </div>

        <div id="quiz-items-mode-panel" class="${state.quizInputMode === "items" ? "" : "hidden"}">
          <div class="section-title" style="margin-top:2px;">
            <span>Daftar Butir Soal (${qz.questions.length})</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-xs btn-primary" id="btn-add-mc">+ Pilihan Ganda</button>
              <button type="button" class="btn btn-xs btn-purple" id="btn-add-short">+ Isian/Esai</button>
            </div>
          </div>
          <div id="quiz-questions-list"></div>
        </div>
      </div>

      <div class="card">
        <div class="btn-row">
          <button type="button" class="btn btn-outline" id="qe-save-draft">💾 Simpan Draft</button>
          <button type="button" class="btn btn-success" id="qe-save-send">📤 Simpan &amp; Kirim Soal</button>
        </div>
      </div>
    `;

    state.quizDescEditor = new window.WordEditor("#quiz-desc-editor-mount", {
      placeholder: "Tulis petunjuk pengerjaan soal...",
      minHeight: 80,
      compact: true,
      initialHtml: qz.descriptionHtml || ""
    });

    state.quizWordSheetEditor = new window.WordEditor("#quiz-word-sheet-mount", {
      placeholder: "Tempel (Ctrl+V) 10 soal sekaligus dari Microsoft Word di sini...\n\n1. Pertanyaan pertama...\nA. Pilihan A\nB. Pilihan B\nC. Pilihan C\nD. Pilihan D\nKunci: A",
      minHeight: 300,
      compact: false,
      initialHtml: qz.wordSheetHtml || ""
    });

    const durSel = document.getElementById("qe-duration");
    const customWrap = document.getElementById("qe-custom-dur-wrap");
    durSel.onchange = () => {
      customWrap.classList.toggle("hidden", durSel.value !== "custom");
    };

    const parseWordSheetIntoQuiz = (showNotice = true) => {
      if (!state.quizWordSheetEditor || !window.KelasKitaUtil) return 0;
      const rawHtml = state.quizWordSheetEditor.getHtml();
      qz.wordSheetHtml = rawHtml;
      const parsed = window.KelasKitaUtil.parseWordSheetToQuestions(rawHtml);
      if (parsed.length > 0) {
        qz.questions = parsed;
        const mcCnt = parsed.filter((x) => x.type === "mc").length;
        const shCnt = parsed.length - mcCnt;
        const stEl = document.getElementById("quiz-word-parse-status");
        if (stEl) stEl.textContent = `✅ ${parsed.length} soal siap (${mcCnt} Pilihan Ganda, ${shCnt} Isian/Esai · Total bobot 100 poin).`;
        const itemsTabBtn = document.getElementById("qmode-items");
        if (itemsTabBtn) itemsTabBtn.textContent = `🧩 Per-Butir (${parsed.length} Soal)`;
        if (showNotice) showToast(`Berhasil mengonversi ${parsed.length} soal dari 1 lembar Word!`, "success");
      } else if (showNotice) {
        showToast("Belum ada soal terdeteksi. Pastikan tiap soal diawali nomor 1. 2. 3.", "error");
      }
      return parsed.length;
    };

    document.getElementById("btn-fill-word-sample").onclick = () => {
      const sampleHtml = `
        <p>1. Hasil dari <b>12 × 5</b> adalah ...</p>
        <p>A. 50</p><p>B. 60</p><p>C. 70</p><p>D. 80</p><p>Kunci: B</p>
        <p>2. Segitiga siku-siku dengan sisi <b>a = 3 cm</b> dan <b>b = 4 cm</b> memiliki sisi miring ...</p>
        <p>*A. 5 cm</p><p>B. 6 cm</p><p>C. 7 cm</p><p>D. 8 cm</p>
        <p>3. Ibu kota negara Indonesia adalah ...</p>
        <p>A. Bandung</p><p>B. Surabaya</p><p>C. Jakarta</p><p>D. Medan</p><p>Kunci: C</p>
        <p>4. Nilai dari <b>√144</b> adalah ... (Isian singkat)</p>
        <p>Kunci: 12</p>
        <p>5. Sebutkan rumus luas lingkaran beserta keterangannya!</p>
      `;
      state.quizWordSheetEditor.setHtml(sampleHtml);
      parseWordSheetIntoQuiz(true);
    };

    document.getElementById("btn-parse-word-now").onclick = () => {
      const cnt = parseWordSheetIntoQuiz(true);
      if (cnt > 0) {
        state.quizInputMode = "items";
        document.getElementById("qmode-word").classList.remove("active");
        document.getElementById("qmode-items").classList.add("active");
        document.getElementById("quiz-word-mode-panel").classList.add("hidden");
        document.getElementById("quiz-items-mode-panel").classList.remove("hidden");
        renderQuestionBuilderItems();
      }
    };

    document.getElementById("qmode-word").onclick = () => {
      if (state.quizInputMode === "items") syncQuestionsFromDOM();
      state.quizInputMode = "word";
      document.getElementById("qmode-word").classList.add("active");
      document.getElementById("qmode-items").classList.remove("active");
      document.getElementById("quiz-word-mode-panel").classList.remove("hidden");
      document.getElementById("quiz-items-mode-panel").classList.add("hidden");
    };

    document.getElementById("qmode-items").onclick = () => {
      if (state.quizInputMode === "word" && state.quizWordSheetEditor && state.quizWordSheetEditor.getText().trim()) {
        parseWordSheetIntoQuiz(false);
      }
      state.quizInputMode = "items";
      document.getElementById("qmode-word").classList.remove("active");
      document.getElementById("qmode-items").classList.add("active");
      document.getElementById("quiz-word-mode-panel").classList.add("hidden");
      document.getElementById("quiz-items-mode-panel").classList.remove("hidden");
      renderQuestionBuilderItems();
    };

    if (state.quizInputMode === "items") {
      renderQuestionBuilderItems();
    }

    document.getElementById("qe-back").onclick = () => {
      state.quizStep = "list";
      state.editingQuiz = null;
      renderGuruShell();
    };

    const syncQuestionsFromDOM = () => {
      qz.title = document.getElementById("qe-title").value;
      qz.targetClass = document.getElementById("qe-class").value;
      qz.descriptionHtml = state.quizDescEditor.getHtml();
      qz.latePenaltyScore = Number(document.getElementById("qe-penalty").value) || 0;
      qz.durationHours = durSel.value === "custom"
        ? (parseFloat(document.getElementById("qe-custom-hours").value) || 8)
        : parseFloat(durSel.value);

      if (state.quizInputMode === "word") {
        if (state.quizWordSheetEditor && state.quizWordSheetEditor.getText().trim()) {
          parseWordSheetIntoQuiz(false);
        }
        return;
      }

      qz.questions.forEach((item, idx) => {
        const ed = state.quizQuestionEditors[item.id];
        if (ed) item.promptHtml = ed.getHtml();
        const ptsEl = document.getElementById(`q-pts-${idx}`);
        if (ptsEl) item.points = Number(ptsEl.value) || 10;
        if (item.type === "mc") {
          ["A", "B", "C", "D"].forEach((opt) => {
            const optEl = document.getElementById(`q-opt-${idx}-${opt}`);
            if (optEl) item.options[opt] = optEl.value;
          });
          const keyEl = document.getElementById(`q-key-${idx}`);
          if (keyEl) item.correctAnswer = keyEl.value;
        } else {
          const keyEl = document.getElementById(`q-key-${idx}`);
          if (keyEl) item.correctAnswer = keyEl.value;
        }
      });
    };

    document.getElementById("btn-add-mc").onclick = () => {
      syncQuestionsFromDOM();
      qz.questions.push({
        id: "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
        type: "mc",
        points: 20,
        promptHtml: "",
        options: { A: "", B: "", C: "", D: "" },
        correctAnswer: "A"
      });
      renderQuestionBuilderItems();
    };

    document.getElementById("btn-add-short").onclick = () => {
      syncQuestionsFromDOM();
      qz.questions.push({
        id: "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
        type: "short",
        points: 20,
        promptHtml: "",
        correctAnswer: ""
      });
      renderQuestionBuilderItems();
    };

    const saveQuiz = async (shouldSend) => {
      syncQuestionsFromDOM();
      if (!qz.title.trim()) {
        showToast("Judul paket soal wajib diisi!", "error");
        return;
      }
      if (!qz.questions.length) {
        showToast("Minimal buat 1 butir soal!", "error");
        return;
      }

      const durH = qz.durationHours;
      const durationLabel = durH < 1 ? `${Math.round(durH * 60)} Menit` : (durH >= 24 ? `${Math.round(durH / 24)} Hari` : `${durH} Jam`);
      const deadlineAt = new Date(DB.nowMs() + durH * 3600 * 1000).toISOString();

      const payload = {
        subjectId: qz.subjectId,
        subjectName: qz.subjectName,
        title: qz.title.trim(),
        videoUrl: (document.getElementById("qe-video-url").value || "").trim(),
        descriptionHtml: qz.descriptionHtml,
        targetClass: qz.targetClass.toUpperCase(),
        teacherId: state.user.id,
        teacherName: state.user.namaLengkap,
        teacherClass: state.user.waliKelas || "-",
        durationHours: durH,
        durationLabel,
        deadlineAt,
        latePenaltyScore: qz.latePenaltyScore,
        questions: qz.questions,
        wordSheetHtml: qz.wordSheetHtml || "",
        status: shouldSend ? "sent" : (qz.status || "draft"),
        createdAt: qz.createdAt || DB.nowISO(),
        updatedAt: DB.nowISO()
      };

      let saved;
      if (qz.id) saved = await DB.setDoc("quizzes", qz.id, payload);
      else saved = await DB.addDoc("quizzes", payload);

      if (shouldSend) {
        await publishQuiz(saved);
      } else {
        showToast("Paket soal berhasil disimpan sebagai Draft!", "success");
      }

      state.quizStep = "list";
      state.editingQuiz = null;
      renderGuruShell();
    };

    document.getElementById("qe-save-draft").onclick = () => saveQuiz(false);
    document.getElementById("qe-save-send").onclick = () => saveQuiz(true);
  }

  function renderQuestionBuilderItems() {
    const listEl = document.getElementById("quiz-questions-list");
    if (!listEl || !state.editingQuiz) return;
    state.quizQuestionEditors = {};

    listEl.innerHTML = state.editingQuiz.questions.map((item, idx) => `
      <div class="question-box">
        <div class="card-header">
          <div>
            <span class="pill ${item.type === "mc" ? "pill-blue" : "pill-purple"}">Soal #${idx + 1} · ${item.type === "mc" ? "Pilihan Ganda" : "Isian / Esai"}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;font-weight:700;">Poin:
              <input type="number" id="q-pts-${idx}" value="${item.points || 20}" min="1" max="100" style="width:48px;padding:3px;border:1px solid #cbd5e1;border-radius:6px;" />
            </label>
            <button type="button" class="btn btn-xs btn-danger" data-rm-q="${idx}">✕</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Pertanyaan (Bisa format teks, rumus matematika &amp; gambar)</label>
          <div id="q-editor-mount-${idx}"></div>
        </div>

        ${item.type === "mc" ? `
          <div class="form-row">
            ${["A", "B", "C", "D"].map((opt) => `
              <div class="form-group">
                <label class="form-label">Pilihan ${opt}</label>
                <input type="text" class="form-control" id="q-opt-${idx}-${opt}" value="${esc((item.options && item.options[opt]) || "")}" placeholder="Jawaban ${opt}" />
              </div>
            `).join("")}
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Kunci Jawaban Benar</label>
            <select class="form-control" id="q-key-${idx}">
              ${["A", "B", "C", "D"].map((opt) => `<option value="${opt}" ${item.correctAnswer === opt ? "selected" : ""}>Pilihan ${opt}</option>`).join("")}
            </select>
          </div>
        ` : `
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Kunci Jawaban Singkat (Opsional — kosongkan jika dinilai manual)</label>
            <input type="text" class="form-control" id="q-key-${idx}" value="${esc(item.correctAnswer || "")}" placeholder="Contoh: 8 atau Fotosintesis" />
          </div>
        `}
      </div>
    `).join("");

    state.editingQuiz.questions.forEach((item, idx) => {
      state.quizQuestionEditors[item.id] = new window.WordEditor(`#q-editor-mount-${idx}`, {
        placeholder: `Tulis soal nomor ${idx + 1}...`,
        minHeight: 75,
        compact: true,
        initialHtml: item.promptHtml || ""
      });
    });

    listEl.querySelectorAll("[data-rm-q]").forEach((btn) => {
      btn.onclick = () => {
        const i = parseInt(btn.dataset.rmQ, 10);
        state.editingQuiz.questions.splice(i, 1);
        renderQuestionBuilderItems();
      };
    });
  }

  async function publishQuiz(quiz) {
    const deadlineAt = new Date(DB.nowMs() + (quiz.durationHours || 8) * 3600 * 1000).toISOString();
    const updated = await DB.updateDoc("quizzes", quiz.id, {
      status: "sent",
      sentAt: DB.nowISO(),
      deadlineAt
    });
    const proFeatureActive = !!(state.aiProConfig && state.aiProConfig.enabled);
    if (!proFeatureActive || hasGuruProNotif(state.user)) {
      await DB.sendClassNotification({
        targetClass: quiz.targetClass,
        type: "quiz",
        title: `📝 Soal Baru (${quiz.durationLabel || quiz.durationHours + " Jam"}): ${quiz.subjectName}`,
        body: `${quiz.teacherName} mengirim soal "${quiz.title}" untuk kelas ${quiz.targetClass}. Kerjakan sebelum batas waktu berakhir!`,
        refId: quiz.id,
        senderName: quiz.teacherName
      });
      showToast(`Soal terkirim ke Kelas ${quiz.targetClass} (+Notifikasi Push & Batas Waktu aktif)!`, "success");
    } else {
      showToast(`Soal terkirim ke Kelas ${quiz.targetClass}. Aktifkan PRO Notifikasi / Bundel 60% agar siswa menerima notifikasi push otomatis!`, "success");
    }
    return updated;
  }

  function getGuruTaughtClasses(guruUser) {
    const set = new Set();
    if (guruUser && guruUser.waliKelas && guruUser.waliKelas.trim()) {
      set.add(guruUser.waliKelas.trim().toUpperCase());
    }
    if (guruUser && Array.isArray(guruUser.teachingClasses)) {
      guruUser.teachingClasses.forEach((c) => {
        if (c && String(c).trim()) set.add(String(c).trim().toUpperCase());
      });
    }
    // Otomatis deteksi kelas yang diajar dari materi & soal yang dibuat guru ini
    state.materials.filter((m) => m.teacherId === guruUser.id && m.targetClass).forEach((m) => {
      set.add(String(m.targetClass).trim().toUpperCase());
    });
    state.quizzes.filter((q) => q.teacherId === guruUser.id && q.targetClass).forEach((q) => {
      set.add(String(q.targetClass).trim().toUpperCase());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
  }

  function openManageTeachingClassesModal() {
    const u = state.user;
    const wali = (u.waliKelas || "").trim().toUpperCase();
    const curExtra = new Set((Array.isArray(u.teachingClasses) ? u.teachingClasses : []).map((c) => String(c).trim().toUpperCase()));
    const allMtsClasses = Array.from(new Set([
      "7A", "7B", "7C", "7D", "8A", "8B", "8C", "8D", "9A", "9B", "9C", "9D",
      ...state.classes,
      ...getGuruTaughtClasses(u)
    ])).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));

    openModal(`
      <div class="card-header">
        <h3 class="card-title">🏫 Kelola Kelas yang Anda Ajar (MTs)</h3>
        <button type="button" class="btn btn-xs btn-outline" id="mtc-close">✕</button>
      </div>
      <div class="alert-box alert-info" style="font-size:12px;padding:8px 10px;">
        Wali Kelas Anda: <b>${esc(wali || "-")}</b> (otomatis selalu tampil). Centang kelas MTs lain tempat Anda mengajar agar daftar siswa &amp; nilainya tampil:
      </div>
      <form id="mtc-form">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px;">
          ${allMtsClasses.map((cls) => {
            const isWali = cls === wali;
            const checked = isWali || curExtra.has(cls);
            return `
              <label style="display:flex;align-items:center;gap:6px;padding:7px 8px;border:1px solid ${checked ? "#93C5FD" : "#E2E8F0"};background:${checked ? "#EFF6FF" : "#fff"};border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;">
                <input type="checkbox" class="mtc-chk" value="${esc(cls)}" ${checked ? "checked" : ""} ${isWali ? "disabled" : ""} />
                <span>${esc(cls)}${isWali ? " ⭐" : ""}</span>
              </label>
            `;
          }).join("")}
        </div>
        <div class="form-group">
          <label class="form-label">Tambah Kelas Custom Lainnya (pisahkan koma, opsional)</label>
          <input type="text" class="form-control" id="mtc-custom" placeholder="Contoh: 7E, 8E" />
        </div>
        <button type="submit" class="btn btn-primary btn-block">💾 Simpan Daftar Kelas Mengajar</button>
      </form>
    `);

    document.getElementById("mtc-close").onclick = closeModal;
    document.getElementById("mtc-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const picked = new Set();
      modalSheet.querySelectorAll(".mtc-chk:checked").forEach((el) => picked.add(el.value.trim().toUpperCase()));
      const customRaw = (document.getElementById("mtc-custom").value || "").split(",");
      customRaw.forEach((c) => { if (c.trim()) picked.add(c.trim().toUpperCase()); });
      const teachingClasses = Array.from(picked).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
      await DB.updateDoc("users", u.id, { teachingClasses });
      state.user = { ...state.user, teachingClasses };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
      if (window.self === window.top) localStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
      closeModal();
      showToast("Daftar kelas mengajar berhasil diperbarui!", "success");
      render();
    };
  }

  function renderGuruStudentsView(body) {
    const u = state.user;
    const waliCls = (u.waliKelas || "").trim().toUpperCase();
    const taughtClasses = getGuruTaughtClasses(u);

    if (!taughtClasses.length) {
      body.innerHTML = `
        <div class="card empty-state">
          <div class="es-ico">👥</div>
          <div style="margin-bottom:10px;">Anda belum memiliki kelas wali maupun kelas mengajar.</div>
          <button type="button" class="btn btn-sm btn-primary" id="btn-stu-manage-cls">⚙️ Pilih Kelas yang Diajar</button>
        </div>
      `;
      document.getElementById("btn-stu-manage-cls").onclick = openManageTeachingClassesModal;
      return;
    }

    if (!state.selectedStudentClassFilter || (state.selectedStudentClassFilter !== "ALL" && !taughtClasses.includes(state.selectedStudentClassFilter))) {
      state.selectedStudentClassFilter = taughtClasses.length > 1 ? "ALL" : taughtClasses[0];
    }
    const selClass = state.selectedStudentClassFilter;
    const selSubject = state.selectedStudentSubjectFilter || "ALL";
    const searchQ = (state.studentSearchQuery || "").trim().toLowerCase();

    const classesToRender = selClass === "ALL" ? taughtClasses : [selClass];

    // Kumpulkan semua mapel yang punya soal di kelas-kelas guru ini
    const relevantQuizzes = state.quizzes.filter((q) => taughtClasses.includes((q.targetClass || "").toUpperCase()));
    const availableSubjects = Array.from(new Set(relevantQuizzes.map((q) => q.subjectName).filter(Boolean))).sort();

    // Index soal berdasarkan ID untuk akses cepat mapel & judul
    const quizMap = new Map();
    state.quizzes.forEach((q) => quizMap.set(q.id, q));

    const countByClass = (cls) => state.users.filter((x) => x.role === "siswa" && (x.kelas || "").toUpperCase() === cls && x.approvalStatus !== "rejected").length;

    body.innerHTML = `
      <div class="card" style="padding:12px;">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <h4 class="card-title">👥 Daftar Siswa MTs &amp; Nilai</h4>
            <div style="font-size:11.5px;color:var(--text-muted);">
              Menampilkan kelas wali (${esc(waliCls || "-")}) &amp; kelas yang Anda ajar (${taughtClasses.length} kelas).
            </div>
          </div>
          <button type="button" class="btn btn-xs btn-soft" id="btn-stu-manage-cls">⚙️ Kelas Ajar</button>
        </div>

        <div class="student-class-tabs">
          ${taughtClasses.length > 1 ? `
            <button type="button" class="student-class-chip ${selClass === "ALL" ? "active" : ""}" data-stu-cls="ALL">
              📚 Semua (${taughtClasses.length} Kelas)
            </button>
          ` : ""}
          ${taughtClasses.map((cls) => `
            <button type="button" class="student-class-chip ${selClass === cls ? "active" : ""}" data-stu-cls="${esc(cls)}">
              ${cls === waliCls ? "⭐ " : ""}Kelas ${esc(cls)} (${countByClass(cls)})
            </button>
          `).join("")}
        </div>

        <div class="form-row" style="margin-bottom:0;">
          <div class="form-group" style="margin-bottom:0;">
            <select class="form-control" id="stu-subj-filter" style="padding:7px 9px;font-size:12px;">
              <option value="ALL" ${selSubject === "ALL" ? "selected" : ""}>📘 Semua Mata Pelajaran</option>
              ${availableSubjects.map((s) => `<option value="${esc(s)}" ${selSubject === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <input type="text" class="form-control" id="stu-search-inp" value="${esc(state.studentSearchQuery || "")}" placeholder="🔍 Cari nama / NISN..." style="padding:7px 9px;font-size:12px;" />
          </div>
        </div>
      </div>

      ${classesToRender.map((cls) => {
        const clsStudents = state.users
          .filter((s) => s.role === "siswa" && (s.kelas || "").toUpperCase() === cls && s.approvalStatus !== "rejected")
          .filter((s) => !searchQ || (s.namaLengkap || "").toLowerCase().includes(searchQ) || (s.nisn || "").toLowerCase().includes(searchQ))
          .sort((a, b) => (a.namaLengkap || "").localeCompare(b.namaLengkap || "", "id"));

        return `
          <div class="section-title" style="margin-top:10px;">
            <span>${cls === waliCls ? "⭐ " : "🏫 "}Kelas ${esc(cls)} ${cls === waliCls ? "(Wali Kelas Anda)" : "(Kelas Mengajar)"}</span>
            <span class="pill pill-blue">${clsStudents.length} Siswa</span>
          </div>
          ${clsStudents.length === 0 ? `
            <div class="card empty-state" style="padding:14px;">Belum ada siswa terdaftar di Kelas ${esc(cls)}${searchQ ? ` yang cocok dengan "${esc(searchQ)}"` : ""}.</div>
          ` : clsStudents.map((stu) => {
            // Ambil seluruh submission milik siswa ini
            let subs = state.quizSubmissions.filter((sub) => sub.studentId === stu.id && sub.score !== null && sub.score !== undefined);
            if (selSubject !== "ALL") {
              subs = subs.filter((sub) => {
                const qObj = quizMap.get(sub.quizId);
                const subj = sub.subjectName || (qObj && qObj.subjectName) || "";
                return subj === selSubject;
              });
            }

            // Kelompokkan nilai per Mata Pelajaran
            const bySubj = new Map();
            subs.forEach((sub) => {
              const qObj = quizMap.get(sub.quizId);
              const subjName = sub.subjectName || (qObj && qObj.subjectName) || "Umum";
              if (!bySubj.has(subjName)) bySubj.set(subjName, []);
              bySubj.get(subjName).push({
                title: sub.quizTitle || (qObj && qObj.title) || "Tugas",
                score: Number(sub.score) || 0,
                status: sub.status
              });
            });

            const allScores = subs.map((s) => Number(s.score) || 0);
            const avg = allScores.length ? Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length) : null;
            const avgPillCls = avg === null ? "pill-gray" : (avg >= 75 ? "pill-green" : (avg >= 55 ? "pill-amber" : "pill-red"));

            return `
              <div class="student-grade-card">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
                  <div class="topbar-avatar" style="width:38px;height:38px;overflow:hidden;background:#EFF6FF;color:#1D4ED8;">
                    ${renderAvatarHtml(stu.photoUrl, "🎒")}
                  </div>
                  <div style="flex:1;min-width:0;">
                    <div style="font-weight:800;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(stu.namaLengkap)}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);">NISN: ${esc(stu.nisn || "-")} · Kelas ${esc(stu.kelas)}</div>
                  </div>
                  <span class="pill ${avgPillCls}">${avg !== null ? `Rata-rata: ${avg}` : "Belum ada nilai"}</span>
                </div>

                ${bySubj.size === 0 ? `
                  <div style="font-size:11.5px;color:var(--text-muted);font-style:italic;">Belum ada nilai soal${selSubject !== "ALL" ? ` pada mapel ${esc(selSubject)}` : ""}.</div>
                ` : `
                  <div style="display:flex;flex-wrap:wrap;gap:6px;">
                    ${Array.from(bySubj.entries()).map(([subjName, list]) => {
                      const sAvg = Math.round(list.reduce((a, b) => a + b.score, 0) / list.length);
                      const clsTone = sAvg >= 75 ? "good" : (sAvg >= 55 ? "mid" : "low");
                      return `
                        <span class="subject-score-pill ${clsTone}" title="${esc(list.map((x) => `${x.title}: ${x.score}`).join(", "))}">
                          <span>📘 ${esc(subjName)}:</span>
                          <b>${sAvg}</b>
                          <span style="opacity:0.75;font-weight:600;">(${list.length} tugas)</span>
                        </span>
                      `;
                    }).join("")}
                  </div>
                `}
              </div>
            `;
          }).join("")}
        `;
      }).join("")}
    `;

    document.getElementById("btn-stu-manage-cls").onclick = openManageTeachingClassesModal;
    body.querySelectorAll("[data-stu-cls]").forEach((btn) => {
      btn.onclick = () => {
        state.selectedStudentClassFilter = btn.dataset.stuCls;
        renderGuruStudentsView(body);
      };
    });
    const subjSel = document.getElementById("stu-subj-filter");
    if (subjSel) {
      subjSel.onchange = () => {
        state.selectedStudentSubjectFilter = subjSel.value;
        renderGuruStudentsView(body);
      };
    }
    const searchInp = document.getElementById("stu-search-inp");
    if (searchInp) {
      searchInp.oninput = () => {
        state.studentSearchQuery = searchInp.value;
        renderGuruStudentsView(body);
        const refocus = document.getElementById("stu-search-inp");
        if (refocus) {
          refocus.focus();
          refocus.setSelectionRange(refocus.value.length, refocus.value.length);
        }
      };
    }
  }

  // ================= GURU: TAB PANTAU REAL-TIME =================

  function renderGuruMonitor(container) {
    const myMats = state.materials.filter((m) => m.teacherId === state.user.id);
    const myQuizzes = state.quizzes.filter((q) => q.teacherId === state.user.id);

    container.innerHTML = `
      <div class="subtabs">
        <button type="button" class="subtab-btn ${state.monitorSubTab === "students" ? "active" : ""}" id="mon-tab-students">👥 Siswa</button>
        <button type="button" class="subtab-btn ${state.monitorSubTab === "materials" ? "active" : ""}" id="mon-tab-mat">📘 Materi</button>
        <button type="button" class="subtab-btn ${state.monitorSubTab === "quizzes" ? "active" : ""}" id="mon-tab-quiz">📝 Soal</button>
        <button type="button" class="subtab-btn ${state.monitorSubTab === "prestasi" ? "active" : ""}" id="mon-tab-prestasi">🏆 Prestasi</button>
      </div>
      <div id="monitor-body"></div>
    `;

    document.getElementById("mon-tab-students").onclick = () => { state.monitorSubTab = "students"; renderGuruMonitor(container); };
    document.getElementById("mon-tab-mat").onclick = () => { state.monitorSubTab = "materials"; renderGuruMonitor(container); };
    document.getElementById("mon-tab-quiz").onclick = () => { state.monitorSubTab = "quizzes"; renderGuruMonitor(container); };
    document.getElementById("mon-tab-prestasi").onclick = () => { state.monitorSubTab = "prestasi"; renderGuruMonitor(container); };

    const body = document.getElementById("monitor-body");
    if (state.monitorSubTab === "students") {
      renderGuruStudentsView(body);
      return;
    }
    if (state.monitorSubTab === "prestasi") {
      const targetCls = state.selectedPrestasiClass || state.user.waliKelas || state.classes[0] || "8A";
      renderPrestasiView(body, targetCls, true);
      return;
    }
    if (state.monitorSubTab === "materials") {
      if (!myMats.length) {
        body.innerHTML = `<div class="card empty-state"><div class="es-ico">📘</div><div>Belum ada materi untuk dipantau.</div></div>`;
        return;
      }
      if (!state.selectedMonitorMaterialId || !myMats.some((m) => m.id === state.selectedMonitorMaterialId)) {
        state.selectedMonitorMaterialId = myMats[0].id;
      }
      const mat = myMats.find((m) => m.id === state.selectedMonitorMaterialId);
      const classStudents = state.users.filter((u) => u.role === "siswa" && (u.kelas || "").toUpperCase() === (mat.targetClass || "").toUpperCase());
      const logs = state.materialLogs.filter((l) => l.materialId === mat.id);

      body.innerHTML = `
        <div class="card">
          <div class="form-group" style="margin-bottom:8px;">
            <label class="form-label">Pilih Materi yang Dipantau</label>
            <select class="form-control" id="mon-mat-select">
              ${myMats.map((m) => `<option value="${m.id}" ${m.id === mat.id ? "selected" : ""}>[${esc(m.targetClass)}] ${esc(m.subjectName)} — ${esc(m.title)}</option>`).join("")}
            </select>
          </div>
          <div style="font-size:12px;color:var(--text-muted);">
            Target: <b>Kelas ${esc(mat.targetClass)}</b> (${classStudents.length} siswa) · Sudah membuka: <b>${logs.length} siswa</b>
          </div>
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Daftar Pembukaan Materi Siswa Kelas ${esc(mat.targetClass)}</h4>
          ${classStudents.length === 0 ? `<div class="empty-state">Belum ada siswa terdaftar di kelas ${esc(mat.targetClass)}.</div>` :
            classStudents.map((stu) => {
              const log = logs.find((l) => l.studentId === stu.id);
              return `
                <div class="track-row">
                  <div>
                    <div class="track-name">${esc(stu.namaLengkap)}</div>
                    <div class="track-sub">
                      NISN ${esc(stu.nisn)} ·
                      ${log ? `Dibuka: <b>${formatDateTime(log.openedAt)}</b> (${log.openCount || 1}x)` : "Belum pernah membuka materi"}
                    </div>
                  </div>
                  ${log
                    ? (log.completed ? `<span class="pill pill-green">✓ Selesai Baca</span>` : `<span class="pill pill-blue">👁️ Dibuka</span>`)
                    : `<span class="pill pill-gray">Belum Buka</span>`}
                </div>
              `;
            }).join("")}
        </div>
      `;

      document.getElementById("mon-mat-select").onchange = (ev) => {
        state.selectedMonitorMaterialId = ev.target.value;
        renderGuruMonitor(container);
      };
    } else {
      if (!myQuizzes.length) {
        body.innerHTML = `<div class="card empty-state"><div class="es-ico">📝</div><div>Belum ada soal untuk dipantau.</div></div>`;
        return;
      }
      if (!state.selectedMonitorQuizId || !myQuizzes.some((q) => q.id === state.selectedMonitorQuizId)) {
        state.selectedMonitorQuizId = myQuizzes[0].id;
      }
      const quiz = myQuizzes.find((q) => q.id === state.selectedMonitorQuizId);
      const classStudents = state.users.filter((u) => u.role === "siswa" && (u.kelas || "").toUpperCase() === (quiz.targetClass || "").toUpperCase());
      const subs = state.quizSubmissions.filter((s) => s.quizId === quiz.id);
      const cd = quiz.deadlineAt ? formatCountdown(quiz.deadlineAt) : null;

      body.innerHTML = `
        <div class="card">
          <div class="form-group" style="margin-bottom:8px;">
            <label class="form-label">Pilih Paket Soal yang Dipantau</label>
            <select class="form-control" id="mon-quiz-select">
              ${myQuizzes.map((q) => `<option value="${q.id}" ${q.id === quiz.id ? "selected" : ""}>[${esc(q.targetClass)}] ${esc(q.subjectName)} — ${esc(q.title)}</option>`).join("")}
            </select>
          </div>
          ${cd ? `<div class="countdown-bar ${cd.expired ? "expired" : ""}" data-countdown="${esc(quiz.deadlineAt)}">⏱ ${cd.expired ? "BATAS WAKTU BERAKHIR" : "Sisa Waktu: " + cd.text}</div>` : ""}
          <div style="font-size:12px;color:var(--text-muted);">
            Deadline: <b>${formatDateTime(quiz.deadlineAt)}</b> · Target: <b>Kelas ${esc(quiz.targetClass)}</b> (${classStudents.length} siswa)
          </div>
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Laporan Pengerjaan &amp; Nilai Kelas ${esc(quiz.targetClass)}</h4>
          ${classStudents.length === 0 ? `<div class="empty-state">Belum ada siswa terdaftar di kelas ${esc(quiz.targetClass)}.</div>` :
            classStudents.map((stu) => {
              const sub = subs.find((s) => s.studentId === stu.id);
              let statusHtml = `<span class="pill pill-gray">Belum Buka</span>`;
              let scoreHtml = "";
              let detailText = `NISN ${esc(stu.nisn)} · Belum membuka soal`;

              if (sub) {
                if (sub.status === "disqualified") {
                  statusHtml = `<span class="pill pill-red">🚨 DISKUALIFIKASI</span>`;
                  scoreHtml = `<div class="score-badge score-bad">0</div>`;
                  const vCnt = (sub.violationLogs || []).length;
                  detailText = `NISN ${esc(stu.nisn)} · Terdeteksi ${vCnt}x keluar aplikasi/layar ujian · Nilai: 0`;
                } else if (sub.status === "late_missed") {
                  statusHtml = `<span class="pill pill-red">⚠️ TERLAMBAT</span>`;
                  scoreHtml = `<div class="score-badge score-bad">${sub.score}</div>`;
                  detailText = `NISN ${esc(stu.nisn)} · ${sub.openedAt ? "Dibuka " + formatDateTime(sub.openedAt) + ", tidak selesai" : "Tidak mengerjakan hingga batas waktu!"}`;
                } else if (sub.status === "submitted") {
                  const vCnt = (sub.violationLogs || []).length;
                  statusHtml = `<span class="pill pill-green">✓ Selesai</span>${vCnt ? ` <span class="pill pill-amber">⚠️ ${vCnt}x Log</span>` : ""}`;
                  const scCls = sub.score >= 75 ? "score-good" : (sub.score >= 55 ? "score-mid" : "score-bad");
                  scoreHtml = `<div class="score-badge ${scCls}">${sub.score}</div>`;
                  detailText = `Dibuka: <b>${formatDateTime(sub.openedAt)}</b><br/>Selesai: <b>${formatDateTime(sub.submittedAt)}</b>${sub.retryCount ? `<br/>🔄 Ulang ke-${sub.retryCount}` : ""}`;
                } else {
                  statusHtml = `<span class="pill pill-amber">⏳ Mengerjakan</span>`;
                  detailText = `Mulai dibuka: <b>${formatDateTime(sub.openedAt)}</b>`;
                }
              }

              return `
                <div class="track-row" style="cursor:${sub ? "pointer" : "default"};" ${sub ? `data-inspect-sub="${sub.id}"` : ""}>
                  <div style="flex:1;">
                    <div class="track-name">${esc(stu.namaLengkap)} ${statusHtml}</div>
                    <div class="track-sub">${detailText}</div>
                  </div>
                  ${scoreHtml}
                </div>
              `;
            }).join("")}
        </div>
      `;

      document.getElementById("mon-quiz-select").onchange = (ev) => {
        state.selectedMonitorQuizId = ev.target.value;
        renderGuruMonitor(container);
      };

      body.querySelectorAll("[data-inspect-sub]").forEach((row) => {
        row.onclick = () => {
          const sub = state.quizSubmissions.find((s) => s.id === row.dataset.inspectSub);
          if (sub) openSubmissionInspectModal(quiz, sub);
        };
      });
    }
  }

  function openSubmissionInspectModal(quiz, sub) {
    const vLogs = Array.isArray(sub.violationLogs) ? sub.violationLogs : [];
    openModal(`
      <div class="card-header">
        <h3 class="card-title">Detail Jawaban: ${esc(sub.studentName)}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ins-close">✕</button>
      </div>
      ${sub.warningIssued ? `<div class="alert-box alert-danger">⚠️ ${esc(sub.warningMessage)}</div>` : ""}
      ${vLogs.length ? `
        <div class="alert-box alert-danger" style="font-size:12px;">
          <div>
            <b>🛡️ Log Pengawas Anti-Curang (${vLogs.length} kejadian):</b>
            ${vLogs.map((v, idx) => `<div style="margin-top:3px;">${idx + 1}. [${formatDateTime(v.time)}] ${esc(v.reason)}</div>`).join("")}
          </div>
        </div>
      ` : `<div class="alert-box alert-success" style="font-size:12px;padding:8px 10px;">🛡️ Bersih — tidak ada log keluar aplikasi selama pengerjaan.</div>`}
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
        Dibuka: <b>${formatDateTime(sub.openedAt)}</b><br/>
        Dikumpulkan: <b>${formatDateTime(sub.submittedAt)}</b><br/>
        Status: <b>${esc(sub.status)}</b>${sub.disqualifyCount ? ` · Pernah diskualifikasi: ${sub.disqualifyCount}x` : ""}
      </div>
      ${(quiz.questions || []).map((q, i) => `
        <div class="question-box" style="padding:10px;">
          <div style="font-size:12px;font-weight:700;margin-bottom:4px;">Soal #${i + 1}</div>
          <div class="doc-reader" style="font-size:13px;">${q.promptHtml || ""}</div>
          <div style="margin-top:6px;font-size:12.5px;">
            Jawaban Siswa: <b>${esc((sub.answers && sub.answers[q.id || i]) || "(Kosong)")}</b><br/>
            ${q.correctAnswer ? `Kunci: <b style="color:var(--emerald);">${esc(q.correctAnswer)}</b>` : ""}
          </div>
        </div>
      `).join("")}
      <div class="form-group">
        <label class="form-label">Ubah / Koreksi Nilai Akhir (0 - 100)</label>
        <div style="display:flex;gap:8px;">
          <input type="number" min="0" max="100" class="form-control" id="ins-score" value="${sub.score !== null ? sub.score : 0}" />
          <button type="button" class="btn btn-primary" id="ins-save-score">Simpan Nilai</button>
        </div>
      </div>
    `);
    document.getElementById("ins-close").onclick = closeModal;
    document.getElementById("ins-save-score").onclick = async () => {
      const val = Math.max(0, Math.min(100, Number(document.getElementById("ins-score").value) || 0));
      await DB.updateDoc("quiz_submissions", sub.id, { score: val });
      closeModal();
      showToast(`Nilai ${sub.studentName} diperbarui menjadi ${val}.`, "success");
    };
  }

  // ================= MENU PRESTASI KELAS + UNDUH PDF KOP SEKOLAH =================

  function computeClassLeaderboard(className) {
    const cls = (className || "").toUpperCase();
    const students = state.users.filter((u) => u.role === "siswa" && (u.kelas || "").toUpperCase() === cls);
    const subs = state.quizSubmissions.filter((s) => (s.targetClass || s.studentClass || "").toUpperCase() === cls && s.score !== null && s.score !== undefined && !isDismissedLateSubmission(s));
    const prestasiDocs = (state.prestasi || []).filter((p) => (p.kelas || "").toUpperCase() === cls);

    // Pastikan siswa yang punya submission atau catatan prestasi manual tetap masuk
    const studentMap = new Map();
    students.forEach((s) => {
      studentMap.set(s.id, {
        id: s.id,
        nisn: s.nisn || "-",
        namaLengkap: s.namaLengkap || "Siswa",
        photoUrl: s.photoUrl || "",
        kelas: cls,
        scores: [],
        prestasiDoc: null
      });
    });
    subs.forEach((sub) => {
      if (!studentMap.has(sub.studentId)) {
        studentMap.set(sub.studentId, {
          id: sub.studentId,
          nisn: sub.studentNisn || "-",
          namaLengkap: sub.studentName || "Siswa",
          photoUrl: "",
          kelas: cls,
          scores: [],
          prestasiDoc: null
        });
      }
      studentMap.get(sub.studentId).scores.push(Number(sub.score) || 0);
    });
    prestasiDocs.forEach((p) => {
      const sid = p.studentId || p.id;
      if (!studentMap.has(sid)) {
        studentMap.set(sid, {
          id: sid,
          nisn: p.studentNisn || "-",
          namaLengkap: p.studentName || "Siswa",
          photoUrl: "",
          kelas: cls,
          scores: [],
          prestasiDoc: p
        });
      } else {
        studentMap.get(sid).prestasiDoc = p;
      }
    });

    const rows = Array.from(studentMap.values()).map((st) => {
      const p = st.prestasiDoc;
      const autoCount = st.scores.length;
      const totalScore = st.scores.reduce((a, b) => a + b, 0);
      const autoAvgScore = autoCount > 0 ? Math.round(totalScore / autoCount) : 0;
      const bonusPoints = p ? (Number(p.bonusPoints) || 0) : 0;
      const hasOverride = !!(p && p.overrideScore !== null && p.overrideScore !== undefined && p.overrideScore !== "");
      const avgScore = hasOverride
        ? Math.max(0, Math.min(100, Math.round(Number(p.overrideScore) || 0)))
        : Math.max(0, Math.min(100, autoAvgScore + bonusPoints));
      const hasCountOverride = !!(p && p.completedCountOverride !== null && p.completedCountOverride !== undefined && p.completedCountOverride !== "");
      const completedCount = hasCountOverride ? Math.max(0, parseInt(p.completedCountOverride, 10) || 0) : autoCount;
      return {
        id: st.id,
        nisn: st.nisn,
        namaLengkap: st.namaLengkap,
        photoUrl: st.photoUrl || "",
        kelas: cls,
        autoCount,
        autoAvgScore,
        completedCount,
        totalScore,
        bonusPoints,
        overrideScore: hasOverride ? Number(p.overrideScore) : null,
        avgScore,
        badgeLabel: (p && p.badgeLabel) || "",
        achievementNote: (p && p.achievementNote) || "",
        prestasiDoc: p || null
      };
    });

    rows.sort((a, b) => b.avgScore - a.avgScore || b.completedCount - a.completedCount || a.namaLengkap.localeCompare(b.namaLengkap));
    return rows;
  }

  function openEditStudentPrestasiModal(row, className) {
    const isGuru = state.user && state.user.role === "guru";
    const isDev = state.user && state.user.role === "developer";
    if (!isGuru && !isDev) return;

    const p = row.prestasiDoc || {};
    const stuSubs = (state.quizSubmissions || []).filter((s) => s.studentId === row.id);

    openModal(`
      <div class="card-header">
        <h3 class="card-title">✏️ Edit Prestasi Siswa</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ep-close">✕</button>
      </div>
      <div style="display:flex;align-items:center;gap:10px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
        <div class="mini-avatar">${renderAvatarHtml(row.photoUrl, "🎒")}</div>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:900;font-size:14px;color:#0F172A;">${esc(row.namaLengkap)}</div>
          <div style="font-size:11.5px;color:#78350F;">NISN ${esc(row.nisn)} · Kelas ${esc(className)} · Rata Kuis Otomatis: <b>${row.autoAvgScore}</b> (${row.autoCount} soal)</div>
        </div>
      </div>

      <form id="ep-form">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Override Nilai Akhir (0–100, opsional)</label>
            <input type="number" class="form-control" id="ep-override" min="0" max="100" value="${row.overrideScore !== null ? row.overrideScore : ""}" placeholder="Kosong = otomatis (${row.autoAvgScore})" />
          </div>
          <div class="form-group">
            <label class="form-label">Poin Bonus / Penyesuaian</label>
            <input type="number" class="form-control" id="ep-bonus" min="-100" max="100" value="${Number(row.bonusPoints) || 0}" />
          </div>
        </div>
        ${isDev ? `
          <div class="form-group">
            <label class="form-label">Jumlah Soal Dinilai (Opsional — khusus Developer)</label>
            <input type="number" class="form-control" id="ep-count" min="0" max="999" value="${p.completedCountOverride !== null && p.completedCountOverride !== undefined ? p.completedCountOverride : ""}" placeholder="Kosong = otomatis (${row.autoCount} soal)" />
          </div>
        ` : ""}
        <div class="form-group">
          <label class="form-label">Gelar / Label Penghargaan (Opsional)</label>
          <input type="text" class="form-control" id="ep-badge" maxlength="60" value="${esc(row.badgeLabel || "")}" placeholder="Contoh: ⭐ Siswa Teladan / 🏅 Juara 1 Lomba" />
        </div>
        <div class="form-group">
          <label class="form-label">Catatan Prestasi Siswa (Opsional)</label>
          <textarea class="form-control" id="ep-note" rows="2" maxlength="240" placeholder="Contoh: Sangat aktif di kelas &amp; berprestasi di bidang tahfidz">${esc(row.achievementNote || "")}</textarea>
        </div>

        ${stuSubs.length ? `
          <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:8px 10px;margin-bottom:10px;">
            <div style="font-size:11.5px;font-weight:800;color:#334155;margin-bottom:4px;">📝 Ringkasan Nilai Kuis Siswa Ini (${stuSubs.length}):</div>
            ${stuSubs.slice(0, 6).map((s) => `
              <div style="font-size:11.5px;display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px dashed #E2E8F0;">
                <span>${esc(s.quizTitle || "Soal")}</span>
                <b>${s.score !== null && s.score !== undefined ? s.score : "-"}</b>
              </div>
            `).join("")}
          </div>
        ` : ""}

        <div class="btn-row">
          <button type="submit" class="btn btn-primary btn-block">💾 Simpan Prestasi Siswa</button>
        </div>
      </form>
      ${isDev && row.prestasiDoc ? `
        <button type="button" class="btn btn-xs btn-outline btn-block" id="ep-clear-override" style="margin-top:8px;">🧹 Hapus Penyesuaian Manual (Kembali ke Hitungan Kuis)</button>
      ` : ""}
    `);

    document.getElementById("ep-close").onclick = closeModal;
    const clrOv = document.getElementById("ep-clear-override");
    if (clrOv) {
      clrOv.onclick = async () => {
        await DB.deletePrestasiRecord(row.id);
        closeModal();
        showToast(`Penyesuaian manual prestasi ${row.namaLengkap} dihapus.`, "success");
      };
    }

    document.getElementById("ep-form").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const ovRaw = document.getElementById("ep-override").value.trim();
        const cntEl = document.getElementById("ep-count");
        const cntRaw = cntEl ? cntEl.value.trim() : (p.completedCountOverride !== null && p.completedCountOverride !== undefined ? String(p.completedCountOverride) : "");
        await DB.savePrestasiRecord({
          studentId: row.id,
          studentNisn: row.nisn,
          studentName: row.namaLengkap,
          kelas: className,
          overrideScore: ovRaw === "" ? null : Number(ovRaw),
          bonusPoints: Number(document.getElementById("ep-bonus").value) || 0,
          completedCountOverride: cntRaw === "" ? null : Number(cntRaw),
          badgeLabel: document.getElementById("ep-badge").value,
          achievementNote: document.getElementById("ep-note").value,
          isManualEntry: !!p.isManualEntry,
          updatedBy: state.user.namaLengkap || state.user.email || "Admin",
          updatedByRole: state.user.role
        });
        closeModal();
        showToast(`Prestasi siswa "${row.namaLengkap}" berhasil disimpan!`, "success");
      } catch (err) {
        showToast(err.message || "Gagal menyimpan prestasi siswa.", "error");
      }
    };
  }

  function openDevAddPrestasiModal(defaultClass) {
    if (!state.user || state.user.role !== "developer") return;
    const students = (state.users || []).filter((u) => u.role === "siswa");
    openModal(`
      <div class="card-header">
        <h3 class="card-title">➕ Tambah Data Prestasi Siswa (Developer)</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ap-close">✕</button>
      </div>
      <form id="ap-form">
        <div class="form-group">
          <label class="form-label">Pilih Siswa Terdaftar (atau pilih Input Manual)</label>
          <select class="form-control" id="ap-student-sel">
            <option value="__manual__">✍️ Input Manual Siswa Baru</option>
            ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.namaLengkap)} — Kelas ${esc(s.kelas)} (NISN ${esc(s.nisn)})</option>`).join("")}
          </select>
        </div>
        <div id="ap-manual-fields">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Nama Lengkap Siswa *</label>
              <input type="text" class="form-control" id="ap-name" placeholder="Nama siswa" required />
            </div>
            <div class="form-group">
              <label class="form-label">NISN</label>
              <input type="text" class="form-control" id="ap-nisn" placeholder="Opsional" />
            </div>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Kelas *</label>
            <input type="text" class="form-control" id="ap-kelas" value="${esc(defaultClass || "8A")}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Nilai Prestasi (0–100) *</label>
            <input type="number" class="form-control" id="ap-score" min="0" max="100" value="90" required />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Jumlah Tugas / Penilaian</label>
            <input type="number" class="form-control" id="ap-count" min="0" max="999" value="1" />
          </div>
          <div class="form-group">
            <label class="form-label">Gelar / Penghargaan</label>
            <input type="text" class="form-control" id="ap-badge" placeholder="⭐ Siswa Berprestasi" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Catatan Prestasi</label>
          <textarea class="form-control" id="ap-note" rows="2" placeholder="Keterangan prestasi siswa"></textarea>
        </div>
        <button type="submit" class="btn btn-success btn-block">➕ Simpan Data Prestasi</button>
      </form>
    `);

    document.getElementById("ap-close").onclick = closeModal;
    const stuSel = document.getElementById("ap-student-sel");
    const syncSelectedStu = () => {
      const val = stuSel.value;
      const found = students.find((s) => s.id === val);
      if (found) {
        document.getElementById("ap-name").value = found.namaLengkap || "";
        document.getElementById("ap-nisn").value = found.nisn || "";
        document.getElementById("ap-kelas").value = (found.kelas || defaultClass || "8A").toUpperCase();
      }
    };
    stuSel.onchange = syncSelectedStu;

    document.getElementById("ap-form").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const val = stuSel.value;
        const found = students.find((s) => s.id === val);
        const sid = found ? found.id : DB.generateId("prs_stu");
        await DB.savePrestasiRecord({
          studentId: sid,
          studentName: found ? found.namaLengkap : document.getElementById("ap-name").value.trim(),
          studentNisn: found ? (found.nisn || "-") : (document.getElementById("ap-nisn").value.trim() || "-"),
          kelas: document.getElementById("ap-kelas").value.trim().toUpperCase(),
          overrideScore: Number(document.getElementById("ap-score").value) || 0,
          bonusPoints: 0,
          completedCountOverride: parseInt(document.getElementById("ap-count").value, 10) || 1,
          badgeLabel: document.getElementById("ap-badge").value,
          achievementNote: document.getElementById("ap-note").value,
          isManualEntry: !found,
          updatedBy: state.user.namaLengkap || "Developer",
          updatedByRole: "developer"
        });
        closeModal();
        showToast("Data prestasi siswa berhasil ditambahkan!", "success");
      } catch (err) {
        showToast(err.message || "Gagal menambah data prestasi.", "error");
      }
    };
  }

  function openDevResetStudentPrestasiModal(row) {
    if (!state.user || state.user.role !== "developer") return;
    openModal(`
      <div class="card-header">
        <h3 class="card-title">🔄 Reset Prestasi Per Siswa (Permanen)</h3>
        <button type="button" class="btn btn-xs btn-outline" id="rps-close">✕</button>
      </div>
      <div class="alert-box alert-danger" style="font-size:12px;">
        ⚠️ Anda akan mereset secara permanen data prestasi milik <b>${esc(row.namaLengkap)}</b> (NISN ${esc(row.nisn)} · Kelas ${esc(row.kelas)}). Tindakan ini tidak dapat dibatalkan!
      </div>
      <form id="rps-form">
        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="rps-clear-manual" checked /> Hapus penyesuaian, gelar &amp; catatan prestasi manual siswa ini
          </label>
        </div>
        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="rps-clear-quiz" checked /> Hapus seluruh data nilai kuis (quiz_submissions) siswa ini agar nilai kembali 0
          </label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" id="rps-cancel">Batal</button>
          <button type="submit" class="btn btn-sm btn-danger">🗑️ Reset Permanen Siswa Ini</button>
        </div>
      </form>
    `);
    document.getElementById("rps-close").onclick = closeModal;
    document.getElementById("rps-cancel").onclick = closeModal;
    document.getElementById("rps-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const clearPrestasiDoc = document.getElementById("rps-clear-manual").checked;
      const clearQuizScores = document.getElementById("rps-clear-quiz").checked;
      if (!clearPrestasiDoc && !clearQuizScores) {
        showToast("Pilih minimal satu data yang akan direset.", "error");
        return;
      }
      const res = await DB.resetStudentPrestasi(row.id, { clearPrestasiDoc, clearQuizScores });
      closeModal();
      showToast(`Data prestasi "${row.namaLengkap}" berhasil direset permanen (${res.deletedCount} data dihapus).`, "success");
    };
  }

  function openDevResetAllPrestasiModal(currentClass) {
    if (!state.user || state.user.role !== "developer") return;
    openModal(`
      <div class="card-header">
        <h3 class="card-title">⚠️ Reset Data Prestasi Permanen</h3>
        <button type="button" class="btn btn-xs btn-outline" id="rap-close">✕</button>
      </div>
      <div class="alert-box alert-danger" style="font-size:12px;">
        🚨 <b>PERINGATAN DEVELOPER:</b> Operasi ini akan menghapus data prestasi secara <b>PERMANEN</b> dari database!
      </div>
      <form id="rap-form">
        <div class="form-group">
          <label class="form-label">Cakupan Reset *</label>
          <select class="form-control" id="rap-scope">
            <option value="all">🌐 SELURUH DATA PRESTASI (Semua Kelas)</option>
            <option value="class">🏫 Hanya Kelas ${esc(currentClass)} Saja</option>
          </select>
        </div>
        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="rap-clear-manual" checked /> Hapus seluruh data koleksi Prestasi (override, bonus, gelar, catatan)
          </label>
        </div>
        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="rap-clear-quiz" checked /> Hapus seluruh data Nilai Kuis (quiz_submissions) agar peringkat kembali 0
          </label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" id="rap-cancel">Batal</button>
          <button type="submit" class="btn btn-sm btn-danger">⚠️ Ya, Reset Permanen Sekarang</button>
        </div>
      </form>
    `);
    document.getElementById("rap-close").onclick = closeModal;
    document.getElementById("rap-cancel").onclick = closeModal;
    document.getElementById("rap-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const scope = document.getElementById("rap-scope").value;
      const clearPrestasiDocs = document.getElementById("rap-clear-manual").checked;
      const clearQuizScores = document.getElementById("rap-clear-quiz").checked;
      if (!clearPrestasiDocs && !clearQuizScores) {
        showToast("Pilih minimal satu data yang akan direset.", "error");
        return;
      }
      const res = await DB.resetAllPrestasi({
        className: scope === "class" ? currentClass : null,
        clearPrestasiDocs,
        clearQuizScores
      });
      closeModal();
      showToast(
        scope === "class"
          ? `Prestasi Kelas ${currentClass} direset permanen (${res.deletedCount} data dihapus).`
          : `SELURUH data prestasi semua kelas berhasil direset permanen (${res.deletedCount} data dihapus).`,
        "success"
      );
    };
  }

  function renderPrestasiView(container, className, allowClassSwitch = false) {
    const cls = (className || "8A").toUpperCase();
    const rows = computeClassLeaderboard(cls);
    const hdr = state.schoolHeader || {
      namaSekolah: "SEKOLAH KELASKITA",
      alamatSekolah: "Alamat belum diatur (Atur melalui menu Kop Sekolah)",
      kelasInfo: "Kelas " + cls
    };
    const isGuru = state.user && state.user.role === "guru";
    const isDev = state.user && state.user.role === "developer";
    const isGuruOrDev = isGuru || isDev;

    const top1 = rows[0];
    const top2 = rows[1];
    const top3 = rows[2];

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🏆 Prestasi Kelas ${esc(cls)}</h3>
            <div style="font-size:11.5px;color:var(--text-muted);">${esc(hdr.namaSekolah)} · ${esc(hdr.alamatSekolah)}</div>
          </div>
        </div>

        ${allowClassSwitch ? `
          <div class="form-group" style="margin-bottom:8px;">
            <label class="form-label">Pilih Kelas</label>
            <select class="form-control" id="prestasi-class-select">
              ${state.classes.map((c) => `<option value="${esc(c)}" ${c.toUpperCase() === cls ? "selected" : ""}>Kelas ${esc(c)}</option>`).join("")}
            </select>
          </div>
        ` : ""}

        <div class="btn-row" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-primary" id="btn-export-prestasi-pdf">📄 Unduh PDF (Dengan Kop)</button>
          ${isGuruOrDev ? `<button type="button" class="btn btn-sm btn-outline" id="btn-edit-kop">🏫 Atur Kop Sekolah</button>` : ""}
          ${isDev ? `<button type="button" class="btn btn-sm btn-success" id="btn-dev-add-prestasi">➕ Tambah Prestasi</button>` : ""}
          ${isDev ? `<button type="button" class="btn btn-sm btn-danger" id="btn-dev-reset-all-prestasi">⚠️ Reset Semua Permanen</button>` : ""}
        </div>
        ${isGuru ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;">💡 Guru dapat mengedit prestasi siswa <b>per siswa</b> melalui tombol <b>✏️</b> pada masing-masing baris siswa.</div>` : ""}
        ${isDev ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;">🛠️ Developer dapat menambah data prestasi, mengedit per siswa, mereset per siswa (🔄), atau mereset seluruh data prestasi secara permanen.</div>` : ""}
      </div>

      ${rows.length >= 1 ? `
        <div class="podium-wrap">
          <div class="podium-box podium-2">
            <div class="podium-medal">🥈</div>
            ${top2 ? `<div class="podium-avatar">${renderAvatarHtml(top2.photoUrl, "🎒")}</div>` : ""}
            <div class="podium-name">${top2 ? esc(top2.namaLengkap) : "-"}</div>
            <div class="podium-score">${top2 ? top2.avgScore : "-"}</div>
            <div style="font-size:10.5px;color:var(--text-muted);">Juara 2</div>
          </div>
          <div class="podium-box podium-1">
            <div class="podium-medal">🥇</div>
            ${top1 ? `<div class="podium-avatar">${renderAvatarHtml(top1.photoUrl, "🎒")}</div>` : ""}
            <div class="podium-name">${top1 ? esc(top1.namaLengkap) : "-"}</div>
            <div class="podium-score">${top1 ? top1.avgScore : "-"}</div>
            <div style="font-size:10.5px;color:#B45309;font-weight:700;">Juara 1</div>
          </div>
          <div class="podium-box podium-3">
            <div class="podium-medal">🥉</div>
            ${top3 ? `<div class="podium-avatar">${renderAvatarHtml(top3.photoUrl, "🎒")}</div>` : ""}
            <div class="podium-name">${top3 ? esc(top3.namaLengkap) : "-"}</div>
            <div class="podium-score">${top3 ? top3.avgScore : "-"}</div>
            <div style="font-size:10.5px;color:var(--text-muted);">Juara 3</div>
          </div>
        </div>
      ` : ""}

      <div class="card">
        <h4 class="card-title" style="margin-bottom:8px;">Peringkat Teman Sekelas (${rows.length} Siswa)</h4>
        ${rows.length === 0 ? `<div class="empty-state"><div class="es-ico">🏆</div><div>Belum ada data siswa atau nilai di Kelas ${esc(cls)}.</div></div>` :
          rows.map((r, idx) => {
            const isMe = state.user && state.user.id === r.id;
            const scCls = r.avgScore >= 75 ? "score-good" : (r.avgScore >= 55 ? "score-mid" : "score-bad");
            const medal = idx === 0 ? "🥇" : (idx === 1 ? "🥈" : (idx === 2 ? "🥉" : `#${idx + 1}`));
            return `
              <div class="track-row" style="${isMe ? "background:#EFF6FF;margin:0 -8px;padding:10px 8px;border-radius:10px;" : ""}">
                <div style="display:flex;align-items:center;gap:9px;flex:1;min-width:0;">
                  <div style="width:24px;text-align:center;font-weight:800;font-size:14px;flex-shrink:0;">${medal}</div>
                  <div class="mini-avatar" style="flex-shrink:0;">${renderAvatarHtml(r.photoUrl, "🎒")}</div>
                  <div style="min-width:0;">
                    <div class="track-name">
                      ${esc(r.namaLengkap)}
                      ${isMe ? `<span class="pill pill-blue">Anda</span>` : ""}
                      ${r.badgeLabel ? `<span class="prestasi-badge-pill">${esc(r.badgeLabel)}</span>` : ""}
                    </div>
                    <div class="track-sub">
                      NISN ${esc(r.nisn)} · ${r.completedCount} soal dinilai · ${esc(window.KelasKitaUtil ? window.KelasKitaUtil.getPredikat(r.avgScore) : "")}
                      ${r.bonusPoints ? ` · Bonus ${r.bonusPoints > 0 ? "+" : ""}${r.bonusPoints}` : ""}
                    </div>
                    ${r.achievementNote ? `<div class="prestasi-note-line">🏅 ${esc(r.achievementNote)}</div>` : ""}
                  </div>
                </div>
                <div class="prestasi-row-actions">
                  <div class="score-badge ${scCls}">${r.avgScore}</div>
                  ${isGuruOrDev ? `<button type="button" class="btn btn-xs btn-soft" data-edit-prestasi="${esc(r.id)}" title="Edit prestasi siswa ini">✏️</button>` : ""}
                  ${isDev ? `<button type="button" class="btn btn-xs btn-danger" data-reset-prestasi="${esc(r.id)}" title="Reset prestasi siswa ini (Permanen)">🔄</button>` : ""}
                </div>
              </div>
            `;
          }).join("")}
      </div>
    `;

    const sel = document.getElementById("prestasi-class-select");
    if (sel) {
      sel.onchange = (ev) => {
        state.selectedPrestasiClass = ev.target.value;
        renderPrestasiView(container, ev.target.value, true);
      };
    }

    const editKopBtn = document.getElementById("btn-edit-kop");
    if (editKopBtn) editKopBtn.onclick = openSchoolHeaderModal;

    const addPreBtn = document.getElementById("btn-dev-add-prestasi");
    if (addPreBtn && isDev) addPreBtn.onclick = () => openDevAddPrestasiModal(cls);

    const rstAllBtn = document.getElementById("btn-dev-reset-all-prestasi");
    if (rstAllBtn && isDev) rstAllBtn.onclick = () => openDevResetAllPrestasiModal(cls);

    if (isGuruOrDev) {
      container.querySelectorAll("[data-edit-prestasi]").forEach((btn) => {
        btn.onclick = () => {
          const row = rows.find((x) => x.id === btn.dataset.editPrestasi);
          if (row) openEditStudentPrestasiModal(row, cls);
        };
      });
    }
    if (isDev) {
      container.querySelectorAll("[data-reset-prestasi]").forEach((btn) => {
        btn.onclick = () => {
          const row = rows.find((x) => x.id === btn.dataset.resetPrestasi);
          if (row) openDevResetStudentPrestasiModal(row);
        };
      });
    }

    document.getElementById("btn-export-prestasi-pdf").onclick = () => {
      if (!window.KelasKitaPDF) return;
      const waliName = state.user && state.user.role === "guru" ? state.user.namaLengkap : "";
      const html = window.KelasKitaPDF.buildLeaderboardPdfHtml(hdr, cls, rows, waliName);
      window.KelasKitaPDF.exportPdf(html, `Prestasi_Kelas_${cls}`);
      showToast("Menyiapkan dokumen PDF Prestasi ber-Kop Sekolah...", "success");
    };
  }

  // ================= SHELL SISWA =================

  function renderSiswaShell() {
    const unread = getUnreadNotifCount();
    appEl.innerHTML = `
      <header class="topbar">
        <div class="topbar-left">
          <div class="topbar-avatar" style="overflow:hidden;">${renderAvatarHtml(state.user.photoUrl, "🎒")}</div>
          <div style="min-width:0;">
            <div class="topbar-title">${esc(state.user.namaLengkap)}</div>
            <div class="topbar-sub">Siswa Kelas ${esc(state.user.kelas)} · NISN ${esc(state.user.nisn)}</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="icon-btn" id="btn-siswa-lib" title="Perpustakaan Digital">📚</button>
          <button type="button" class="icon-btn" id="btn-open-about" title="Tentang Aplikasi">ℹ️</button>
          <button type="button" class="icon-btn" id="btn-open-notifs" title="Notifikasi">
            🔔${unread > 0 ? `<span class="badge-dot">${unread}</span>` : ""}
          </button>
        </div>
      </header>

      <main class="main-content" id="siswa-main"></main>

      <nav class="bottom-nav">
        <button type="button" class="nav-item ${state.tab === "home" ? "active" : ""}" data-tab="home">
          <span class="nav-ic">🏠</span><span>Beranda</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "materials" ? "active" : ""}" data-tab="materials">
          <span class="nav-ic">📘</span><span>Materi</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "quizzes" ? "active" : ""}" data-tab="quizzes">
          <span class="nav-ic">📝</span><span>Soal</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "prestasi" ? "active" : ""}" data-tab="prestasi">
          <span class="nav-ic">🏆</span><span>Prestasi</span>
        </button>
        <button type="button" class="nav-item ${state.tab === "profile" ? "active" : ""}" data-tab="profile">
          <span class="nav-ic">👤</span><span>Profil</span>
        </button>
      </nav>
    `;

    const sLibBtn = document.getElementById("btn-siswa-lib");
    if (sLibBtn) sLibBtn.onclick = () => {
      if (state.examStarted && state.takingQuizId) { showToast("Selesaikan soal dulu sebelum membuka Perpustakaan!", "error"); return; }
      state.readingBook = null;
      state.tab = "library";
      renderSiswaShell();
    };
    document.getElementById("btn-open-about").onclick = openAboutModal;
    document.getElementById("btn-open-notifs").onclick = openNotificationDrawerModal;
    document.querySelectorAll(".bottom-nav .nav-item").forEach((btn) => {
      btn.onclick = () => {
        if (state.examStarted && state.takingQuizId) {
          showToast("Selesaikan atau kumpulkan soal terlebih dahulu sebelum pindah menu!", "error");
          return;
        }
        state.tab = btn.dataset.tab;
        state.viewingMaterialId = null;
        state.takingQuizId = null;
        state.reviewFilter = null;
        setExamProctoring(false);
        renderSiswaShell();
      };
    });

    const container = document.getElementById("siswa-main");
    if (state.tab === "home") renderSiswaHome(container);
    else if (state.tab === "library") renderLibraryView(container);
    else if (state.tab === "materials") renderSiswaMaterials(container);
    else if (state.tab === "quizzes") renderSiswaQuizzes(container);
    else if (state.tab === "prestasi") renderPrestasiView(container, state.user.kelas, false);
    else if (state.tab === "profile") renderProfileTab(container);
  }

  function getMyClassMaterials() {
    const cls = (state.user.kelas || "").toUpperCase();
    return state.materials
      .filter((m) => m.status === "sent" && (m.targetClass || "").toUpperCase() === cls)
      .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
  }

  function getMyClassQuizzes() {
    const cls = (state.user.kelas || "").toUpperCase();
    return state.quizzes
      .filter((q) => q.status === "sent" && (q.targetClass || "").toUpperCase() === cls)
      .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
  }

  function renderSiswaHome(container) {
    applyAppTheme();
    const myMats = getMyClassMaterials();
    const myQuizzes = getMyClassQuizzes();
    const mySubs = state.quizSubmissions.filter((s) => s.studentId === state.user.id);
    const warnings = mySubs.filter((s) => s.status === "late_missed" || s.status === "disqualified" || s.warningIssued);
    const avgScore = mySubs.filter((s) => s.score !== null).length
      ? Math.round(mySubs.filter((s) => s.score !== null).reduce((acc, s) => acc + Number(s.score), 0) / mySubs.filter((s) => s.score !== null).length)
      : "-";

    const latestQuiz = myQuizzes[0];
    const latestMat = myMats[0];
    const classSubmitted = state.quizSubmissions.filter((s) => s.status === "submitted" && s.submittedAt);
    const fastestPeer = [...classSubmitted].sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt))[0];
    const leaderboard = computeClassLeaderboard(state.user.kelas);
    const topPeer = leaderboard[0];

    const siswaSlides = [
      {
        color: "ps-purple",
        tag: "📝 INFO SOAL TERBARU",
        title: latestQuiz ? latestQuiz.title : "Belum Ada Soal Baru",
        desc: latestQuiz ? `${latestQuiz.subjectName} · Oleh ${latestQuiz.teacherName} · Batas: ${formatDateTime(latestQuiz.deadlineAt)}` : "Soal baru dari guru akan langsung muncul di sini.",
        ctaText: latestQuiz ? "Kerjakan Soal →" : "Buka Menu Soal",
        onClick: () => { if (latestQuiz) openStudentQuiz(latestQuiz.id); else { state.tab = "quizzes"; renderSiswaShell(); } }
      },
      {
        color: "ps-emerald",
        tag: "⚡ PENGUMPULAN TERCEPAT",
        title: fastestPeer ? `${fastestPeer.studentName} Tercepat!` : "Jadilah yang Tercepat!",
        desc: fastestPeer ? `Menyelesaikan "${fastestPeer.quizTitle}" pada ${formatDateTime(fastestPeer.submittedAt)} (Nilai ${fastestPeer.score}).` : "Kerjakan soal lebih awal untuk masuk slide pengumpul tercepat!",
        ctaText: "Lihat Prestasi →",
        onClick: () => { state.tab = "prestasi"; renderSiswaShell(); }
      },
      {
        color: "ps-amber",
        tag: "🏆 NILAI TERBAIK KELAS " + esc(state.user.kelas),
        title: topPeer && topPeer.completedCount ? `🥇 ${topPeer.namaLengkap} (${topPeer.avgScore})` : "Perebutan Juara 1",
        desc: topPeer && topPeer.completedCount ? `Peringkat #1 Kelas ${state.user.kelas} dengan rata-rata nilai ${topPeer.avgScore}.` : "Kumpulkan tugas tepat waktu untuk meraih peringkat #1 kelas!",
        ctaText: "Buka Peringkat →",
        onClick: () => { state.tab = "prestasi"; renderSiswaShell(); }
      },
      {
        color: "ps-blue",
        tag: "📘 INFO MATERI TERBARU",
        title: latestMat ? latestMat.title : "Belum Ada Materi Baru",
        desc: latestMat ? `${latestMat.subjectName} · ${latestMat.teacherName} · ${formatShortDate(latestMat.createdAt)}` : "Materi pelajaran baru dari guru akan tampil di sini.",
        ctaText: latestMat ? "Pelajari Sekarang →" : "Buka Materi",
        onClick: () => { if (latestMat) openStudentMaterial(latestMat.id); else { state.tab = "materials"; renderSiswaShell(); } }
      }
    ];

    container.innerHTML = `
      ${renderUpdateBannerHtml()}
      ${renderPromoSliderHtml("siswa-promo-slider", siswaSlides)}
      ${warnings.length ? `
        <div class="alert-box alert-danger">
          <div style="font-size:22px;">⚠️</div>
          <div>
            <b>PERINGATAN KETERLAMBATAN (${warnings.length} Soal)!</b><br/>
            Anda melewati batas waktu / tidak mengerjakan:
            ${warnings.map((w) => `<div style="margin-top:4px;">• <b>${esc(w.quizTitle)}</b> → Nilai Buruk: <b>${w.score}</b></div>`).join("")}
          </div>
        </div>
      ` : ""}

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--primary-soft);color:var(--primary);">📘</div>
          <div><div class="stat-val">${myMats.length}</div><div class="stat-lbl">Materi Kelas ${esc(state.user.kelas)}</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--purple-soft);color:var(--purple);">📝</div>
          <div><div class="stat-val">${myQuizzes.length}</div><div class="stat-lbl">Tugas / Soal</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--emerald-soft);color:var(--emerald);">🏆</div>
          <div><div class="stat-val">${avgScore}</div><div class="stat-lbl">Rata-rata Nilai</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:${warnings.length ? "var(--danger-soft)" : "#F1F5F9"};color:${warnings.length ? "var(--danger)" : "#64748B"};">⚠️</div>
          <div><div class="stat-val">${warnings.length}</div><div class="stat-lbl">Peringatan</div></div>
        </div>
      </div>

      <div class="section-title">
        <span>Soal Aktif Kelas ${esc(state.user.kelas)}</span>
        <button type="button" class="btn btn-xs btn-soft" id="sh-all-quiz">Semua Soal</button>
      </div>
      ${myQuizzes.length === 0
        ? `<div class="card empty-state">Belum ada soal untuk Kelas ${esc(state.user.kelas)}.</div>`
        : myQuizzes.slice(0, 2).map((q) => renderStudentQuizCard(q)).join("")}

      <div class="section-title">
        <span>Materi Terbaru Kelas ${esc(state.user.kelas)}</span>
        <button type="button" class="btn btn-xs btn-soft" id="sh-all-mat">Semua Materi</button>
      </div>
      ${myMats.length === 0
        ? `<div class="card empty-state">Belum ada materi untuk Kelas ${esc(state.user.kelas)}.</div>`
        : myMats.slice(0, 2).map((m) => renderStudentMaterialCard(m)).join("")}
    `;

    mountPromoSlider("siswa-promo-slider", siswaSlides);
    bindUpdateButtons(container);
    document.getElementById("sh-all-quiz").onclick = () => { state.tab = "quizzes"; renderSiswaShell(); };
    document.getElementById("sh-all-mat").onclick = () => { state.tab = "materials"; renderSiswaShell(); };
    bindStudentCardEvents(container);
  }

  function renderStudentMaterialCard(m) {
    const log = state.materialLogs.find((l) => l.materialId === m.id && l.studentId === state.user.id);
    return `
      <div class="item-card">
        <div class="item-meta">
          <span class="pill pill-blue">${esc(m.subjectName)}</span>
          <span class="pill pill-purple">Kelas ${esc(m.targetClass)}</span>
          ${log
            ? (log.completed ? `<span class="pill pill-green">✓ Selesai Dipelajari</span>` : `<span class="pill pill-amber">Sudah Dibuka</span>`)
            : `<span class="pill pill-red">Baru · Belum Dibuka</span>`}
        </div>
        <h4 class="item-title">${esc(m.title)}</h4>
        <div class="item-info">
          👨‍🏫 ${esc(m.teacherName)} · 📅 ${formatShortDate(m.createdAt)}
          ${log ? `<br/>👁️ Anda buka pada: ${formatDateTime(log.openedAt)}` : ""}
        </div>
        <button type="button" class="btn btn-sm btn-primary btn-block" data-open-mat="${m.id}">
          📖 Buka &amp; Pelajari Materi
        </button>
      </div>
    `;
  }

  function renderStudentQuizCard(q) {
    const sub = state.quizSubmissions.find((s) => s.quizId === q.id && s.studentId === state.user.id);
    const cd = formatCountdown(q.deadlineAt);
    const isDisq = sub && sub.status === "disqualified";
    const isLate = sub && sub.status === "late_missed";
    const isDone = sub && sub.status === "submitted";

    return `
      <div class="item-card ${isLate || isDisq ? "item-warning" : ""}">
        <div class="item-meta">
          <span class="pill pill-purple">${esc(q.subjectName)}</span>
          <span class="pill pill-blue">Kelas ${esc(q.targetClass)}</span>
          ${isDone ? `<span class="pill pill-green">✓ Selesai · Nilai ${sub.score}</span>` : ""}
          ${isDisq ? `<span class="pill pill-red">🚨 DISKUALIFIKASI · Nilai 0</span>` : ""}
          ${isLate ? `<span class="pill pill-red">⚠️ TERLAMBAT · Nilai ${sub.score}</span>` : ""}
          ${!isDone && !isLate && !isDisq ? `<span class="pill pill-amber">${sub ? "Sedang Dikerjakan" : "🎮 Mode Game Siap"}</span>` : ""}
        </div>
        <h4 class="item-title">${esc(q.title)}</h4>
        <div class="countdown-bar ${isDone ? "done" : (cd.expired || isLate || isDisq ? "expired" : "")}" ${!isDone && !isLate && !isDisq ? `data-countdown="${esc(q.deadlineAt)}"` : ""}>
          ${isDone ? "✅ Sudah Dikumpulkan" : (isDisq ? "🚨 DISKUALIFIKASI — KLIK UNTUK KERJAKAN ULANG" : (cd.expired || isLate ? "⚠️ WAKTU HABIS — NILAI BURUK" : "⏱ Sisa Waktu: " + cd.text))}
        </div>
        <div class="item-info">
          👨‍🏫 ${esc(q.teacherName)} · Batas: ${formatDateTime(q.deadlineAt)} · ${(q.questions || []).length} Soal
        </div>
        ${isLate || isDisq ? `<div class="alert-box alert-danger" style="padding:8px 10px;font-size:12px;margin-bottom:8px;">⚠️ ${esc(sub.warningMessage)}</div>` : ""}
        <button type="button" class="btn btn-sm ${isDone ? "btn-outline" : (isDisq ? "btn-danger" : (isLate ? "btn-outline" : "btn-purple"))} btn-block" data-open-quiz="${q.id}">
          ${isDone ? "🔍 Lihat Nilai & Cek Jawaban Salah" : (isDisq ? "🔄 Lihat Peringatan / Kerjakan Ulang" : (isLate ? "⚠️ Lihat Peringatan" : "🎮 Main & Kerjakan Soal"))}
        </button>
      </div>
    `;
  }

  function bindStudentCardEvents(container) {
    container.querySelectorAll("[data-open-mat]").forEach((btn) => {
      btn.onclick = () => openStudentMaterial(btn.dataset.openMat);
    });
    container.querySelectorAll("[data-open-quiz]").forEach((btn) => {
      btn.onclick = () => openStudentQuiz(btn.dataset.openQuiz);
    });
  }

  async function openStudentMaterial(materialId) {
    const mat = state.materials.find((m) => m.id === materialId);
    if (!mat) return;
    state.tab = "materials";
    state.viewingMaterialId = materialId;
    dismissRelatedNotifications(materialId);
    await DB.recordMaterialOpened(mat, state.user);
    renderSiswaShell();
  }

  function renderSiswaMaterials(container) {
    if (state.viewingMaterialId) {
      const mat = state.materials.find((m) => m.id === state.viewingMaterialId);
      if (!mat) { state.viewingMaterialId = null; renderSiswaMaterials(container); return; }
      const log = state.materialLogs.find((l) => l.materialId === mat.id && l.studentId === state.user.id);

      container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <button type="button" class="btn btn-xs btn-outline" id="sm-back">← Daftar Materi</button>
            <span class="pill pill-blue">${esc(mat.subjectName)}</span>
          </div>
          <h2 style="margin:6px 0 4px;font-size:18px;">${esc(mat.title)}</h2>
          <div style="font-size:12px;color:var(--text-muted);padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:12px;">
            👨‍🏫 Guru: <b>${esc(mat.teacherName)}</b> (Wali ${esc(mat.teacherClass || "-")})<br/>
            📅 Dibuat: ${formatDateTime(mat.createdAt)} · Kelas ${esc(mat.targetClass)}<br/>
            ✅ Tercatat dibuka oleh Anda pada: <b>${formatDateTime(log && log.openedAt)}</b>
          </div>

          ${mat.videoUrl && window.KelasKitaBuildVideoHtml ? window.KelasKitaBuildVideoHtml(mat.videoUrl, "Video Materi: " + mat.title) : ""}
          <div class="doc-reader">${mat.contentHtml || ""}</div>

          <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
            ${log && log.completed
              ? `<div class="alert-box alert-success" style="margin-bottom:0;">✓ Anda telah menandai materi ini selesai dipelajari. Guru dapat melihat laporan Anda.</div>`
              : `<button type="button" class="btn btn-success btn-block" id="sm-mark-done">✓ Tandai Selesai Dipelajari</button>`}
          </div>
        </div>
      `;

      document.getElementById("sm-back").onclick = () => {
        state.viewingMaterialId = null;
        renderSiswaShell();
      };
      const doneBtn = document.getElementById("sm-mark-done");
      if (doneBtn) {
        doneBtn.onclick = async () => {
          await DB.markMaterialCompleted(mat.id, state.user.id);
          showToast("Status selesai belajar dikirim ke Guru!", "success");
        };
      }
      return;
    }

    const myMats = getMyClassMaterials();
    container.innerHTML = `
      <div class="section-title"><span>Materi Pelajaran Kelas ${esc(state.user.kelas)} (${myMats.length})</span></div>
      ${myMats.length === 0
        ? `<div class="card empty-state"><div class="es-ico">📘</div><div>Belum ada materi yang dikirim untuk Kelas ${esc(state.user.kelas)}.</div></div>`
        : myMats.map((m) => renderStudentMaterialCard(m)).join("")}
    `;
    bindStudentCardEvents(container);
  }

  async function openStudentQuiz(quizId) {
    const quiz = state.quizzes.find((q) => q.id === quizId);
    if (!quiz) return;
    state.tab = "quizzes";
    state.takingQuizId = quizId;
    state.studentQuizAnswers = {};
    state.examStarted = false;
    state.examCurrentIdx = 0;
    state.examViolations = [];
    state.examIsRetry = false;
    state.reviewFilter = null;
    setExamProctoring(false);
    dismissRelatedNotifications(quizId);

    await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
    const existing = state.quizSubmissions.find((s) => s.quizId === quizId && s.studentId === state.user.id);
    if (existing && existing.answers) {
      state.studentQuizAnswers = { ...existing.answers };
    }
    renderSiswaShell();
  }

  function evaluateQuestionCorrect(q, userAns) {
    const ans = (userAns || "").toString().trim();
    if (q.type === "mc") {
      return ans.toUpperCase() === (q.correctAnswer || "").toString().trim().toUpperCase();
    }
    if (q.correctAnswer && q.correctAnswer.trim()) {
      return ans.toLowerCase() === q.correctAnswer.trim().toLowerCase();
    }
    return null; // Esai tanpa kunci (dinilai manual)
  }

  function renderSiswaQuizzes(container) {
    if (state.takingQuizId) {
      const quiz = state.quizzes.find((q) => q.id === state.takingQuizId);
      if (!quiz) { state.takingQuizId = null; setExamProctoring(false); renderSiswaQuizzes(container); return; }
      const sub = state.quizSubmissions.find((s) => s.quizId === quiz.id && s.studentId === state.user.id);
      const cd = formatCountdown(quiz.deadlineAt);
      const isDone = sub && sub.status === "submitted";
      const isDisq = sub && sub.status === "disqualified";
      const isLate = (sub && sub.status === "late_missed") || (!isDone && !isDisq && cd.expired);

      // 1. LAYAR HASIL SELESAI + CEK JAWABAN SALAH
      if (isDone) {
        setExamProctoring(false);
        const questions = quiz.questions || [];
        const evaluated = questions.map((q, idx) => {
          const qKey = q.id || idx;
          const ans = (sub.answers && sub.answers[qKey]) || "";
          return { q, idx, ans, isCorrect: evaluateQuestionCorrect(q, ans) };
        });
        const wrongItems = evaluated.filter((e) => e.isCorrect === false);
        const stars = sub.score >= 90 ? "⭐⭐⭐" : (sub.score >= 75 ? "⭐⭐" : (sub.score >= 55 ? "⭐" : "💪"));
        const praise = sub.score >= 90 ? "Luar Biasa!" : (sub.score >= 75 ? "Kerja Hebat!" : (sub.score >= 55 ? "Cukup Baik!" : "Ayo Pelajari Lagi!"));

        const listToShow = state.reviewFilter === "wrong" ? wrongItems : evaluated;

        container.innerHTML = `
          <div class="card">
            <div class="card-header">
              <button type="button" class="btn btn-xs btn-outline" id="sq-back">← Daftar Soal</button>
              <span class="pill pill-purple">${esc(quiz.subjectName)}</span>
            </div>
            <div style="text-align:center;padding:8px 0;">
              <div class="stars-burst">${stars}</div>
              <h2 style="margin:2px 0;">${praise}</h2>
              <div style="font-size:34px;font-weight:900;color:var(--primary);">${sub.score} <span style="font-size:15px;color:var(--text-muted);">/ 100</span></div>
              <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
                Dibuka: ${formatDateTime(sub.openedAt)} · Selesai: ${formatDateTime(sub.submittedAt)}
              </div>
            </div>
            <div class="btn-row" style="margin-top:10px;">
              <button type="button" class="btn btn-sm ${state.reviewFilter === "wrong" ? "btn-danger" : "btn-outline"}" id="btn-rev-wrong">
                ❌ Cek Jawaban Salah (${wrongItems.length})
              </button>
              <button type="button" class="btn btn-sm ${state.reviewFilter === "all" ? "btn-primary" : "btn-outline"}" id="btn-rev-all">
                📋 Semua Pembahasan (${evaluated.length})
              </button>
            </div>
          </div>

          ${state.reviewFilter ? `
            <div class="section-title">
              <span>${state.reviewFilter === "wrong" ? "Daftar Jawaban Salah Anda" : "Pembahasan Seluruh Soal"}</span>
            </div>
            ${listToShow.length === 0 ? `
              <div class="card alert-box alert-success" style="margin-bottom:10px;">
                🎉 Selamat! Tidak ada jawaban yang salah — semua soal dijawab benar!
              </div>
            ` : listToShow.map((e) => {
              const cls = e.isCorrect === true ? "rev-correct" : (e.isCorrect === false ? "rev-wrong" : "");
              const badge = e.isCorrect === true
                ? `<span class="pill pill-green">✅ Benar</span>`
                : (e.isCorrect === false ? `<span class="pill pill-red">❌ Salah</span>` : `<span class="pill pill-amber">⏳ Esai</span>`);
              const userLabel = e.q.type === "mc" && e.ans && e.q.options && e.q.options[e.ans]
                ? `${e.ans}. ${e.q.options[e.ans]}` : (e.ans || "(Tidak dijawab)");
              const keyLabel = e.q.type === "mc" && e.q.correctAnswer && e.q.options && e.q.options[e.q.correctAnswer]
                ? `${e.q.correctAnswer}. ${e.q.options[e.q.correctAnswer]}` : (e.q.correctAnswer || "Dinilai oleh Guru");

              return `
                <div class="review-item ${cls}">
                  <div class="item-meta">
                    <span class="pill pill-blue">Soal #${e.idx + 1}</span>
                    ${badge}
                  </div>
                  <div class="doc-reader" style="font-size:13.5px;margin-bottom:8px;">${e.q.promptHtml || ""}</div>
                  <div style="font-size:12.5px;">
                    <div>Jawaban Anda: <b style="color:${e.isCorrect === false ? "var(--danger)" : "var(--text)"};">${esc(userLabel)}</b></div>
                    <div style="margin-top:3px;">Kunci Jawaban Benar: <b style="color:var(--emerald);">${esc(keyLabel)}</b></div>
                  </div>
                </div>
              `;
            }).join("")}
          ` : ""}
        `;

        document.getElementById("sq-back").onclick = () => { state.takingQuizId = null; state.reviewFilter = null; renderSiswaShell(); };
        document.getElementById("btn-rev-wrong").onclick = () => { state.reviewFilter = "wrong"; renderSiswaQuizzes(container); };
        document.getElementById("btn-rev-all").onclick = () => { state.reviewFilter = "all"; renderSiswaQuizzes(container); };
        return;
      }

      // 2. LAYAR DISKUALIFIKASI (NILAI 0 + NOTIF MERAH + OPSI KERJAKAN ULANG ACAK)
      if (isDisq) {
        setExamProctoring(false);
        const vLogs = Array.isArray(sub.violationLogs) ? sub.violationLogs : [];
        container.innerHTML = `
          <div class="card shake-anim">
            <div class="card-header">
              <button type="button" class="btn btn-xs btn-outline" id="sq-back">← Daftar Soal</button>
              <span class="pill pill-red">🚨 DISKUALIFIKASI</span>
            </div>
            <div class="alert-box alert-danger" style="margin-top:8px;">
              <div style="font-size:28px;">🚨</div>
              <div>
                <b>ANDA DIDISKUALIFIKASI!</b><br/>
                ${esc(sub.warningMessage || "Terdeteksi membuka aplikasi lain / keluar layar saat mengerjakan soal.")}<br/>
                <div style="margin-top:8px;font-size:18px;font-weight:900;">Nilai: 0 / 100</div>
              </div>
            </div>
            ${vLogs.length ? `
              <div style="font-size:12px;color:#7F1D1D;background:#FFF5F5;padding:10px;border-radius:10px;margin-bottom:12px;">
                <b>Log Pengawas yang Dikirim ke Guru:</b>
                ${vLogs.map((v, i) => `<div>${i + 1}. [${formatDateTime(v.time)}] ${esc(v.reason)}</div>`).join("")}
              </div>
            ` : ""}
            ${!cd.expired ? `
              <button type="button" class="btn btn-warning btn-block" id="btn-retry-quiz">
                🔄 Kerjakan Ulang Soal (Urutan Soal Diacak)
              </button>
            ` : `<div style="font-size:12px;color:var(--danger);text-align:center;font-weight:700;">Batas waktu telah habis — tidak dapat mengerjakan ulang.</div>`}
          </div>
        `;
        document.getElementById("sq-back").onclick = () => { state.takingQuizId = null; renderSiswaShell(); };
        const retryBtn = document.getElementById("btn-retry-quiz");
        if (retryBtn) {
          retryBtn.onclick = () => {
            showConfirmModal(
              "Kerjakan ulang soal dari awal? Urutan soal akan diacak dan pengawasan anti-curang kembali aktif.",
              async () => {
                await DB.resetSubmissionForRetry(quiz, state.user);
                state.studentQuizAnswers = {};
                state.examViolations = [];
                state.examIsRetry = true;
                state.examStarted = false;
                state.examCurrentIdx = 0;
                renderSiswaShell();
              },
              "Kerjakan Ulang Soal"
            );
          };
        }
        return;
      }

      // 3. LAYAR TERLAMBAT / WAKTU HABIS
      if (isLate) {
        setExamProctoring(false);
        container.innerHTML = `
          <div class="card">
            <div class="card-header">
              <button type="button" class="btn btn-xs btn-outline" id="sq-back">← Daftar Soal</button>
              <span class="pill pill-red">WAKTU HABIS</span>
            </div>
            <h2 style="margin:6px 0;">${esc(quiz.title)}</h2>
            <div class="alert-box alert-danger">
              <div style="font-size:24px;">🚨</div>
              <div>
                <b>PERINGATAN KERAS: BATAS WAKTU TERLEWATI!</b><br/>
                ${esc((sub && sub.warningMessage) || "Anda tidak menyelesaikan soal tepat waktu sehingga mendapat nilai buruk (0).")}<br/>
                <div style="margin-top:6px;font-size:16px;font-weight:800;">Nilai Otomatis: ${(sub && sub.score !== null) ? sub.score : (quiz.latePenaltyScore || 0)} / 100 (BURUK)</div>
              </div>
            </div>
          </div>
        `;
        document.getElementById("sq-back").onclick = () => { state.takingQuizId = null; renderSiswaShell(); };
        return;
      }

      // 4. LAYAR BRIEFING PERINGATAN ANTI-CURANG SEBELUM MULAI
      if (!state.examStarted) {
        setExamProctoring(false);
        container.innerHTML = `
          <div class="card game-card-stage">
            <div class="card-header">
              <button type="button" class="btn btn-xs btn-outline" id="sq-back">← Daftar Soal</button>
              <span class="pill pill-purple">${esc(quiz.subjectName)}</span>
            </div>
            <h2 style="margin:6px 0 4px;font-size:18px;">🎮 ${esc(quiz.title)}</h2>
            <div class="countdown-bar" data-countdown="${esc(quiz.deadlineAt)}">⏱ Sisa Waktu: ${cd.text}</div>
            ${quiz.videoUrl && window.KelasKitaBuildVideoHtml ? window.KelasKitaBuildVideoHtml(quiz.videoUrl, "Video Pengantar Soal: " + quiz.title) : ""}
            <div class="doc-reader" style="font-size:13px;color:#334155;margin-bottom:10px;">${quiz.descriptionHtml || ""}</div>

            <div class="alert-box alert-danger" style="font-size:12.5px;">
              <div style="font-size:22px;">🛡️</div>
              <div>
                <b>PERINGATAN PENGAWAS ANTI-MENCONTEK!</b><br/>
                • Dilarang membuka browser/aplikasi lain, split-screen, atau mengambil screenshot selama mengerjakan.<br/>
                • Aktivitas keluar layar otomatis tercatat di <b>Log Pengumpulan</b> yang dikirim ke Guru.<br/>
                • Pelanggaran 1x = <b>Peringatan Kuning</b>. Pelanggaran ke-2 = <b>DISKUALIFIKASI otomatis (Nilai 0 + Notifikasi Merah)</b>.
              </div>
            </div>

            <button type="button" class="btn btn-purple btn-block" id="btn-start-game-quiz" style="padding:13px;font-size:15px;">
              🚀 Saya Mengerti &amp; Mulai Tantangan (${(quiz.questions || []).length} Soal)
            </button>
          </div>
        `;
        document.getElementById("sq-back").onclick = () => { state.takingQuizId = null; renderSiswaShell(); };
        document.getElementById("btn-start-game-quiz").onclick = async () => {
          const origQs = (quiz.questions || []).map((q, idx) => ({ ...q, _origKey: q.id || idx }));
          state.examQuestionsOrdered = state.examIsRetry && window.KelasKitaUtil
            ? window.KelasKitaUtil.shuffleArray(origQs)
            : origQs;
          state.examCurrentIdx = 0;
          state.examStarted = true;
          setExamProctoring(true);
          if (window.KelasKitaFX) window.KelasKitaFX.playStart();
          await DB.recordQuizOpened(quiz, state.user);
          renderSiswaQuizzes(container);
        };
        return;
      }

      // 5. MODE GAME INTERAKTIF PER SOAL (ANIMASI + EFEK SUARA + ANTI-COPY)
      const qList = state.examQuestionsOrdered.length ? state.examQuestionsOrdered : (quiz.questions || []).map((q, idx) => ({ ...q, _origKey: q.id || idx }));
      const curIdx = Math.max(0, Math.min(qList.length - 1, state.examCurrentIdx));
      const curQ = qList[curIdx];
      const qKey = curQ._origKey;
      const curAns = state.studentQuizAnswers[qKey] || "";
      const answeredCount = qList.filter((item) => {
        const v = state.studentQuizAnswers[item._origKey];
        return v !== undefined && String(v).trim() !== "";
      }).length;
      const pct = qList.length ? Math.round((answeredCount / qList.length) * 100) : 0;
      const isMuted = window.KelasKitaFX && window.KelasKitaFX.isMuted();

      container.innerHTML = `
        <div class="exam-locked" id="exam-lock-zone">
          <div class="game-hud">
            <div class="game-hud-top">
              <div>
                <div style="font-size:11px;opacity:0.85;">🛡️ Pengawas Aktif · Soal ${curIdx + 1} dari ${qList.length}</div>
                <div style="font-weight:800;font-size:13.5px;" data-countdown="${esc(quiz.deadlineAt)}">⏱ Sisa Waktu: ${cd.text}</div>
              </div>
              <div style="display:flex;gap:6px;align-items:center;">
                ${state.examViolations.length ? `<span class="pill pill-red">⚠️ ${state.examViolations.length}/2</span>` : `<span class="pill pill-green">🛡️ Aman</span>`}
                <button type="button" class="icon-btn" id="btn-toggle-sfx" style="width:32px;height:32px;font-size:15px;" title="Suara Game">
                  ${isMuted ? "🔇" : "🔊"}
                </button>
              </div>
            </div>
            <div class="game-progress-track">
              <div class="game-progress-fill" style="width:${pct}%;"></div>
            </div>
            <div class="game-dots">
              ${qList.map((item, i) => {
                const isAns = String(state.studentQuizAnswers[item._origKey] || "").trim() !== "";
                return `<button type="button" class="game-dot ${i === curIdx ? "current" : (isAns ? "answered" : "")}" data-jump-q="${i}">${i + 1}</button>`;
              }).join("")}
            </div>
          </div>

          <div class="card game-card-stage">
            <div class="item-meta">
              <span class="pill pill-purple">Pertanyaan #${curIdx + 1}</span>
              <span class="pill pill-blue">Bobot ${curQ.points || 20} Poin</span>
            </div>
            <div class="doc-reader" style="margin-bottom:14px;font-size:15px;">${curQ.promptHtml || ""}</div>

            ${curQ.type === "mc" ? `
              <div>
                ${["A", "B", "C", "D"].map((opt) => `
                  <div class="game-opt ${curAns === opt ? "selected" : ""}" data-gopt="${opt}">
                    <span class="option-letter">${opt}</span>
                    <span style="flex:1;font-weight:600;">${esc((curQ.options && curQ.options[opt]) || "")}</span>
                    ${curAns === opt ? `<span style="font-size:16px;">✅</span>` : ""}
                  </div>
                `).join("")}
              </div>
            ` : `
              <textarea class="form-control" id="game-short-input" rows="4" placeholder="Ketik jawaban singkat / esai Anda di sini...">${esc(curAns)}</textarea>
            `}
          </div>

          <div class="btn-row" style="margin-top:10px;">
            ${curIdx > 0 ? `<button type="button" class="btn btn-outline" id="btn-prev-q">← Sebelumnya</button>` : ""}
            ${curIdx < qList.length - 1
              ? `<button type="button" class="btn btn-primary" id="btn-next-q">Soal Berikutnya →</button>`
              : `<button type="button" class="btn btn-success" id="btn-finish-game-quiz">🏁 Kumpulkan Jawaban (${answeredCount}/${qList.length})</button>`}
          </div>
        </div>
      `;

      // Blokir copy & klik kanan pada teks soal
      const lockZone = document.getElementById("exam-lock-zone");
      if (lockZone) {
        lockZone.oncopy = (e) => { e.preventDefault(); showToast("Menyalin teks soal dinonaktifkan saat ujian!", "error"); };
        lockZone.oncontextmenu = (e) => e.preventDefault();
      }

      document.getElementById("btn-toggle-sfx").onclick = () => {
        if (window.KelasKitaFX) window.KelasKitaFX.setMuted(!window.KelasKitaFX.isMuted());
        renderSiswaQuizzes(container);
      };

      container.querySelectorAll("[data-jump-q]").forEach((dot) => {
        dot.onclick = () => {
          if (window.KelasKitaFX) window.KelasKitaFX.playStep();
          state.examCurrentIdx = parseInt(dot.dataset.jumpQ, 10);
          renderSiswaQuizzes(container);
        };
      });

      container.querySelectorAll("[data-gopt]").forEach((optEl) => {
        optEl.onclick = () => {
          state.studentQuizAnswers[qKey] = optEl.dataset.gopt;
          if (window.KelasKitaFX) window.KelasKitaFX.playSelect();
          renderSiswaQuizzes(container);
        };
      });

      const shortInp = document.getElementById("game-short-input");
      if (shortInp) {
        shortInp.oninput = () => { state.studentQuizAnswers[qKey] = shortInp.value; };
      }

      const prevBtn = document.getElementById("btn-prev-q");
      if (prevBtn) prevBtn.onclick = () => { if (window.KelasKitaFX) window.KelasKitaFX.playStep(); state.examCurrentIdx--; renderSiswaQuizzes(container); };

      const nextBtn = document.getElementById("btn-next-q");
      if (nextBtn) nextBtn.onclick = () => { if (window.KelasKitaFX) window.KelasKitaFX.playStep(); state.examCurrentIdx++; renderSiswaQuizzes(container); };

      const finBtn = document.getElementById("btn-finish-game-quiz");
      if (finBtn) {
        finBtn.onclick = () => {
          showConfirmModal(
            `Anda telah menjawab ${answeredCount} dari ${qList.length} soal. Kumpulkan jawaban Anda sekarang?`,
            async () => {
              setExamProctoring(false);
              state.examStarted = false;
              const result = await DB.submitQuizAnswers(quiz, state.user, state.studentQuizAnswers, {
                violationLogs: state.examViolations,
                isRetry: state.examIsRetry
              });
              if (result.score >= 75 && window.KelasKitaFX) {
                window.KelasKitaFX.playVictory();
                window.KelasKitaFX.launchConfetti();
              } else if (window.KelasKitaFX) {
                window.KelasKitaFX.playFail();
              }
              showToast(`Jawaban dikumpulkan! Nilai Anda: ${result.score}`, result.warningIssued ? "error" : "success");
              renderSiswaShell();
            },
            "Kumpulkan Jawaban"
          );
        };
      }
      return;
    }

    setExamProctoring(false);
    const myQuizzes = getMyClassQuizzes();
    container.innerHTML = `
      <div class="section-title"><span>Soal &amp; Tugas Kelas ${esc(state.user.kelas)} (${myQuizzes.length})</span></div>
      ${myQuizzes.length === 0
        ? `<div class="card empty-state"><div class="es-ico">📝</div><div>Belum ada soal yang dikirim untuk Kelas ${esc(state.user.kelas)}.</div></div>`
        : myQuizzes.map((q) => renderStudentQuizCard(q)).join("")}
    `;
    bindStudentCardEvents(container);
  }

  // ================= NOTIFICATION DRAWER & PROFILE =================

  function openNotificationDrawerModal() {
    const list = getUserNotifications();
    const unreadList = list.filter((n) => !(n.readBy || []).includes(state.user.id));
    const readList = list.filter((n) => (n.readBy || []).includes(state.user.id));

    openModal(`
      <div class="card-header" style="margin-bottom:8px;">
        <h3 class="card-title">🔔 Pusat Notifikasi (${unreadList.length} baru)</h3>
        <button type="button" class="btn btn-xs btn-outline" id="nd-close">✕</button>
      </div>
      ${list.length > 0 ? `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" class="btn btn-xs btn-primary" id="nd-mark-all" ${unreadList.length === 0 ? "disabled" : ""}>
            ✓ Tandai Semua Dibaca${unreadList.length ? ` (${unreadList.length})` : ""}
          </button>
          <button type="button" class="btn btn-xs btn-outline" id="nd-clear-read" style="color:var(--danger);border-color:#FCA5A5;" ${readList.length === 0 ? "disabled" : ""}>
            🧹 Bersihkan Dibaca (${readList.length})
          </button>
        </div>
      ` : ""}
      ${list.length === 0
        ? `<div class="empty-state"><div class="es-ico">🔕</div><div>Belum ada notifikasi.</div></div>`
        : list.map((n) => {
          const isRead = (n.readBy || []).includes(state.user.id);
          return `
            <div class="item-card ${n.type === "warning" ? "item-warning" : ""}" style="cursor:pointer;${!isRead ? "border-left:4px solid var(--primary);" : "opacity:0.86;"}" data-click-notif="${n.id}">
              <div class="item-meta">
                <span class="pill ${n.type === "warning" ? "pill-red" : (n.type === "quiz" ? "pill-purple" : "pill-blue")}">${esc(n.type.toUpperCase())}</span>
                <span style="font-size:11px;color:var(--text-muted);">${formatDateTime(n.createdAt)}</span>
                ${!isRead ? `<span class="pill pill-red">Baru</span>` : `<span class="pill pill-gray">Dibaca</span>`}
              </div>
              <div style="font-weight:800;font-size:13.5px;">${esc(n.title)}</div>
              <div style="font-size:12.5px;color:#334155;margin-top:2px;">${esc(n.body)}</div>
            </div>
          `;
        }).join("")}
    `);

    document.getElementById("nd-close").onclick = closeModal;

    const markAllBtn = document.getElementById("nd-mark-all");
    if (markAllBtn) {
      markAllBtn.onclick = async () => {
        markAllBtn.disabled = true;
        markAllBtn.textContent = "⏳ Memproses...";
        unreadList.forEach((n) => {
          if (!Array.isArray(n.readBy)) n.readBy = [];
          if (!n.readBy.includes(state.user.id)) n.readBy.push(state.user.id);
          state.seenNotifIds.add(n.id);
        });
        savePersistedSeenNotifs(state.user.id, state.seenNotifIds);
        await DB.markAllNotificationsRead(unreadList, state.user.id);
        showToast("Semua notifikasi ditandai sudah dibaca!", "success");
        render();
        openNotificationDrawerModal();
      };
    }

    const clearReadBtn = document.getElementById("nd-clear-read");
    if (clearReadBtn) {
      clearReadBtn.onclick = async () => {
        clearReadBtn.disabled = true;
        clearReadBtn.textContent = "⏳ Membersihkan...";
        const count = await DB.clearReadNotifications(readList, state.user.id);
        // Update langsung di memori
        const clearedIds = new Set(readList.map((x) => x.id));
        state.notifications = state.notifications.map((n) => {
          if (!clearedIds.has(n.id)) return n;
          if (n.targetUserId === state.user.id) return null;
          const hb = Array.isArray(n.hiddenBy) ? [...n.hiddenBy] : [];
          if (!hb.includes(state.user.id)) hb.push(state.user.id);
          return { ...n, hiddenBy: hb };
        }).filter(Boolean);
        showToast(`${count} notifikasi yang sudah dibaca dibersihkan! (Notif baru tetap aman)`, "success");
        render();
        openNotificationDrawerModal();
      };
    }

    modalSheet.querySelectorAll("[data-click-notif]").forEach((card) => {
      card.onclick = () => {
        const found = list.find((x) => x.id === card.dataset.clickNotif);
        closeModal();
        if (found) openNotificationTarget(found);
      };
    });
  }

  function renderProfileTab(container) {
    const u = state.user;
    const isGuru = u.role === "guru";
    container.innerHTML = `
      <div class="card">
        <div style="text-align:center;margin-bottom:14px;">
          <div class="profile-avatar-wrap">
            <div class="profile-avatar-circle">
              ${renderAvatarHtml(u.photoUrl, isGuru ? "👨‍🏫" : "🎒")}
            </div>
            <button type="button" class="profile-cam-btn" id="btn-pick-photo" title="Ganti Foto Profil">📷</button>
          </div>
          <input type="file" accept="image/*" id="profile-photo-input" class="hidden" />
          <h3 style="margin:0;max-width:100%;">${isGuru ? renderGuruNameWithBadges(u, { size: "lg", centered: true }) : esc(u.namaLengkap)}</h3>
          <div style="display:flex;justify-content:center;gap:6px;margin-top:6px;flex-wrap:wrap;">
            <span class="pill pill-blue">${isGuru ? "Akun Guru" : "Akun Siswa"}</span>
            <button type="button" class="btn btn-xs btn-soft" id="btn-change-photo-txt">📷 ${u.photoUrl ? "Ganti Foto" : "Pasang Foto Profil"}</button>
            ${u.photoUrl ? `<button type="button" class="btn btn-xs btn-outline" id="btn-remove-photo">🗑️ Hapus Foto</button>` : ""}
          </div>
        </div>

        <div class="track-row"><span class="track-sub">${isGuru ? "NISP" : "NISN"}</span><b>${esc(isGuru ? u.nisp : u.nisn)}</b></div>
        <div class="track-row"><span class="track-sub">Nama Lengkap</span><b>${esc(u.namaLengkap)}</b></div>
        <div class="track-row"><span class="track-sub">TTL</span><b>${esc(u.ttl || "-")}</b></div>
        <div class="track-row"><span class="track-sub">Alamat</span><b style="text-align:right;max-width:60%;">${esc(u.alamat || "-")}</b></div>
        <div class="track-row"><span class="track-sub">${isGuru ? "Wali Kelas" : "Kelas"}</span><b>${esc(isGuru ? u.waliKelas : u.kelas)}</b></div>
        <div class="track-row"><span class="track-sub">No. HP</span><b>${esc(u.noHp || "-")}</b></div>
        ${isGuru && isGuruProActive(u) ? (() => {
          const aiF = getGuruProFeatureInfo(u, "ai");
          const nfF = getGuruProFeatureInfo(u, "notif");
          return `
            <div class="track-row"><span class="track-sub">✨ PRO AI</span><span class="pill ${aiF.active ? "pill-green" : "pill-gray"}">${aiF.active ? `Aktif (${esc(aiF.periodeText)})` : "Nonaktif"}</span></div>
            <div class="track-row"><span class="track-sub">🔔 PRO Notif</span><span class="pill ${nfF.active ? "pill-purple" : "pill-gray"}">${nfF.active ? `Aktif (${esc(nfF.periodeText)})` : "Nonaktif"}</span></div>
          `;
        })() : ""}
        <div class="track-row"><span class="track-sub">Versi Aplikasi</span><b>v${esc(APP_INFO.version)}</b></div>
      </div>

      ${isGuru ? `
        <button type="button" class="btn btn-success btn-block" id="btn-profile-edit-own" style="margin-bottom:10px;">
          ✏️ Edit Biodata &amp; Password Guru
        </button>
        <button type="button" class="btn btn-primary btn-block" id="btn-profile-kop" style="margin-bottom:10px;">
          🏫 Atur Kop Sekolah (Nama, Alamat &amp; Kelas)
        </button>
      ` : ""}

      <button type="button" class="btn btn-soft btn-block" id="btn-profile-lib" style="margin-bottom:10px;">
        📚 Buka Perpustakaan Digital MTs
      </button>

      <button type="button" class="btn btn-soft btn-block" id="btn-profile-about" style="margin-bottom:10px;">
        ℹ️ Tentang Aplikasi (About)
      </button>

      <button type="button" class="btn btn-danger btn-block" id="btn-logout">🚪 Keluar dari Aplikasi</button>
    `;
    const photoInput = document.getElementById("profile-photo-input");
    const triggerPhotoPick = () => { if (photoInput) photoInput.click(); };
    document.getElementById("btn-pick-photo").onclick = triggerPhotoPick;
    document.getElementById("btn-change-photo-txt").onclick = triggerPhotoPick;
    if (photoInput) {
      photoInput.onchange = async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file || !window.KelasKitaUtil) return;
        try {
          const dataUrl = await window.KelasKitaUtil.compressProfilePhoto(file);
          await DB.updateDoc("users", u.id, { photoUrl: dataUrl });
          state.user = { ...state.user, photoUrl: dataUrl };
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
          if (window.self === window.top) localStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
          showToast("Foto profil berhasil diperbarui!", "success");
          render();
        } catch (err) {
          showToast(err.message || "Gagal memproses foto.", "error");
        }
        photoInput.value = "";
      };
    }
    const rmPhotoBtn = document.getElementById("btn-remove-photo");
    if (rmPhotoBtn) {
      rmPhotoBtn.onclick = async () => {
        await DB.updateDoc("users", u.id, { photoUrl: "" });
        state.user = { ...state.user, photoUrl: "" };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        if (window.self === window.top) localStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        showToast("Foto profil dihapus.");
        render();
      };
    }
    const editOwnBtn = document.getElementById("btn-profile-edit-own");
    if (editOwnBtn) editOwnBtn.onclick = openEditOwnProfileModal;
    const kopBtn = document.getElementById("btn-profile-kop");
    if (kopBtn) kopBtn.onclick = openSchoolHeaderModal;
    const profLibBtn = document.getElementById("btn-profile-lib");
    if (profLibBtn) profLibBtn.onclick = () => { state.tab = "library"; render(); };
    document.getElementById("btn-profile-about").onclick = openAboutModal;
    document.getElementById("btn-logout").onclick = () => {
      showConfirmModal("Apakah Anda yakin ingin keluar dari akun?", logout, "Keluar Aplikasi");
    };
  }

  // ================= EDIT BIODATA & PASSWORD GURU =================

  function openEditOwnProfileModal() {
    const u = state.user;
    if (!u || u.role !== "guru") return;
    openModal(`
      <div class="card-header">
        <h3 class="card-title">✏️ Edit Biodata &amp; Password Guru</h3>
        <button type="button" class="btn btn-xs btn-outline" id="eop-close">✕</button>
      </div>
      <form id="edit-own-profile-form">
        <div class="form-group">
          <label class="form-label">NISP (Tidak dapat diubah)</label>
          <input type="text" class="form-control" value="${esc(u.nisp || "")}" disabled />
        </div>
        <div class="form-group">
          <label class="form-label">Nama Lengkap *</label>
          <input type="text" class="form-control" id="eop-nama" value="${esc(u.namaLengkap || "")}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Tempat, Tanggal Lahir (TTL)</label>
          <input type="text" class="form-control" id="eop-ttl" value="${esc(u.ttl || "")}" placeholder="Contoh: Sukoharjo, 12 Mei 1988" />
        </div>
        <div class="form-group">
          <label class="form-label">Alamat</label>
          <textarea class="form-control" id="eop-alamat" rows="2">${esc(u.alamat || "")}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Wali Kelas</label>
            <input type="text" class="form-control" id="eop-wali" value="${esc(u.waliKelas || "")}" placeholder="Contoh: 7A" />
          </div>
          <div class="form-group">
            <label class="form-label">Nomor HP</label>
            <input type="tel" class="form-control" id="eop-hp" value="${esc(u.noHp || "")}" placeholder="08xxxxxxxxxx" />
          </div>
        </div>
        <div class="form-group" style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;padding:9px 10px;">
          <label class="form-label" style="color:#92400E;">🔐 Ganti Password Baru (Opsional — min. 6 karakter)</label>
          ${renderPasswordFieldHtml({ id: "eop-pass", placeholder: "Kosongkan jika tidak ingin mengganti password", minlength: 6 })}
        </div>
        <button type="submit" class="btn btn-success btn-block" id="eop-save-btn">💾 Simpan Perubahan Profil</button>
      </form>
    `);
    document.getElementById("eop-close").onclick = closeModal;
    document.getElementById("edit-own-profile-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = document.getElementById("eop-save-btn");
      btn.disabled = true;
      btn.textContent = "⏳ Menyimpan...";
      try {
        const updated = await DB.updateOwnProfile(u.id, {
          namaLengkap: document.getElementById("eop-nama").value,
          ttl: document.getElementById("eop-ttl").value,
          alamat: document.getElementById("eop-alamat").value,
          waliKelas: document.getElementById("eop-wali").value,
          noHp: document.getElementById("eop-hp").value,
          newPassword: document.getElementById("eop-pass").value
        }, u.password || "");
        state.user = { ...state.user, ...updated };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        if (window.self === window.top) localStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        closeModal();
        showToast("Biodata & profil Anda berhasil diperbarui!", "success");
        render();
      } catch (err) {
        showToast(err.message || "Gagal menyimpan profil.", "error");
        btn.disabled = false;
        btn.textContent = "💾 Simpan Perubahan Profil";
      }
    };
  }

  // ================= PERPUSTAKAAN DIGITAL (BLOGGER FEED + BUKU MANUAL + GRATIS/BERBAYAR) =================

  function getMergedLibraryBooks() {
    const cfg = state.libraryConfig || {};
    const overrides = cfg.paidOverrides || {};
    const combined = [...(state.manualLibraryBooks || []), ...(state.bloggerBooks || [])];
    return combined.map((b) => {
      const ov = overrides[b.id];
      const isPaid = ov && ov.isPaid !== undefined ? !!ov.isPaid : !!b.isPaid;
      const price = isPaid ? (ov && ov.price !== undefined ? Number(ov.price) : (Number(b.price) || 15000)) : 0;
      const rawRent = ov && ov.rentDays !== undefined ? Number(ov.rentDays) : (Number(b.rentDays) || 0);
      const rentDays = isPaid && rawRent > 0 && rawRent !== 9999 ? rawRent : 0;
      return { ...b, isPaid, price, rentDays };
    }).sort((a, b) => new Date(b.publishedAt || b.updatedAt || 0) - new Date(a.publishedAt || a.updatedAt || 0));
  }

  function getBookUnlockRecord(book) {
    if (!book || !state.user) return null;
    const expectedDocId = `${state.user.id}__${book.id}`;
    return (state.libraryUnlocks || []).find((u) => {
      if (!u) return false;
      if (u.id === expectedDocId) return true;
      if (u.userId !== state.user.id) return false;
      if (u.bookId === book.id) return true;
      if (u.postId && (`blog_${u.postId}` === book.id || u.postId === book.id)) return true;
      return false;
    }) || null;
  }

  function isBookUnlockedForCurrentUser(book) {
    if (!book || !book.isPaid) return true;
    if (state.user && state.user.role === "developer") return true;
    const rec = getBookUnlockRecord(book);
    if (!rec) return false;
    if (!rec.expiresAt) return true;
    return DB.nowMs() < new Date(rec.expiresAt).getTime();
  }

  async function loadBloggerLibraryFeed(force = false, onDone = null) {
    const cfg = state.libraryConfig || {};
    const url = (cfg.bloggerUrl || "").trim();
    if (!url) {
      state.bloggerBooks = [];
      state.bloggerBooksLoadedUrl = "";
      state.bloggerError = "";
      if (typeof onDone === "function") onDone();
      return;
    }
    if (!force && state.bloggerBooksLoadedUrl === url && state.bloggerBooks.length > 0) {
      if (typeof onDone === "function") onDone();
      return;
    }
    state.bloggerLoading = true;
    state.bloggerError = "";
    try {
      const books = await DB.fetchBloggerBooks(url, 60);
      state.bloggerBooks = books;
      state.bloggerBooksLoadedUrl = url;
    } catch (err) {
      state.bloggerError = err.message || "Gagal memuat buku dari Blogger.";
    }
    state.bloggerLoading = false;
    if (typeof onDone === "function") onDone();
  }

  function openBookPurchaseModal(book) {
    const cfg = state.aiProConfig || {};
    const uniqueCode = Math.floor(101 + Math.random() * 388);
    const totalPay = (Number(book.price) || 15000) + uniqueCode;
    let proofDataUrl = "";
    const bankName = (cfg.bankName || "").trim() || "BCA";
    const bankAccNum = (cfg.bankAccountNumber || "").trim() || "0941487423";
    const gopayNum = (cfg.gopayNumber || "").trim() || "085725157969";
    const ovoNum = (cfg.ovoNumber || "").trim() || "085725157969";
    const danaNum = (cfg.danaNumber || "").trim() || "085725157969";
    const hasQris = !!(cfg.qrisImageUrl && cfg.qrisImageUrl.trim());
    const holderName = (cfg.bankAccountHolder || "").trim() || "Hendro Atmoko";
    const tripayUrl = (cfg.tripayWorkerUrl || "https://pay.mediakemasan.web.id").trim().replace(/\/+$/, "");
    const bookPostId = String(book.id || "").replace(/^blog_/, "");
    const canTripayBook = !!(cfg.tripayEnabled && cfg.tripayQrisForBooks !== false && tripayUrl && bookPostId);

    clearActivePaymentPoll();
    openModal(`
      <div class="card-header">
        <h3 class="card-title">${book.rentDays > 0 ? `💎 Sewa Buku (${book.rentDays} Hari)` : "💎 Beli Akses Buku Perpustakaan"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="bp-close">✕</button>
      </div>
      ${canTripayBook ? `
        <div class="pay-mode-tabs">
          <button type="button" class="pay-mode-tab active" id="bp-tab-qris">⚡ QRIS Otomatis (Tripay)</button>
          <button type="button" class="pay-mode-tab" id="bp-tab-manual">🏦 Transfer Manual (0%)</button>
        </div>
        <div id="bp-panel-qris">
          <div class="qris-tripay-box">
            <div style="font-weight:800;font-size:13px;color:#1E3A8A;">📚 ${esc(book.title)}</div>
            <div style="font-size:22px;font-weight:900;color:#B45309;margin:4px 0;">${formatRupiah(Number(book.price) || 5000)}</div>
            <div style="font-size:11.5px;color:#475569;margin-bottom:10px;">
              ${book.rentDays > 0 ? `Masa sewa aktif otomatis ${book.rentDays} hari begitu QRIS dibayar.` : "Akses baca langsung terbuka otomatis setelah scan QRIS lunas."}
            </div>
            <div id="bp-qris-stage">
              <button type="button" class="btn btn-primary btn-block" id="bp-gen-qris">⚡ Buat QRIS Tripay Sekarang</button>
            </div>
          </div>
        </div>
      ` : ""}
      <div id="bp-panel-manual" class="${canTripayBook ? "hidden" : ""}">
      <div style="background:linear-gradient(135deg,#FFFBEB,#FEF3C7);border:1.5px solid #F59E0B;border-radius:12px;padding:10px 12px;margin-bottom:10px;text-align:center;">
        <div style="font-weight:800;font-size:13px;color:#92400E;">📚 ${esc(book.title)}</div>
        <div style="font-size:22px;font-weight:900;color:#B45309;margin:3px 0;">${formatRupiah(totalPay)}</div>
        <div style="font-size:11px;color:#78350F;">
          ${book.rentDays > 0 ? `Sewa ${book.rentDays} Hari: ${formatRupiah(book.price)}` : `Harga: ${formatRupiah(book.price)} (selamanya)`} + Kode Unik <b>${uniqueCode}</b>
        </div>
        <button type="button" class="btn btn-xs btn-warning" id="bp-copy-tot" style="margin-top:6px;">📋 Salin Nominal (${totalPay})</button>
      </div>
      <div style="background:#EFF6FF;padding:8px 10px;border-radius:9px;margin-bottom:6px;font-size:12px;display:flex;justify-content:space-between;align-items:center;"><div>🏦 <b>${esc(bankName)}:</b> ${esc(bankAccNum)} (${esc(holderName)})</div><button type="button" class="btn btn-xs btn-primary" data-bp-cp="${esc(bankAccNum)}">Salin</button></div>
      <div style="background:#ECFDF5;padding:8px 10px;border-radius:9px;margin-bottom:6px;font-size:12px;display:flex;justify-content:space-between;align-items:center;"><div>💚 <b>GoPay:</b> ${esc(gopayNum)} (${esc(holderName)})</div><button type="button" class="btn btn-xs btn-success" data-bp-cp="${esc(gopayNum)}">Salin</button></div>
      <div style="background:#F5F3FF;padding:8px 10px;border-radius:9px;margin-bottom:6px;font-size:12px;display:flex;justify-content:space-between;align-items:center;"><div>💜 <b>OVO:</b> ${esc(ovoNum)} (${esc(holderName)})</div><button type="button" class="btn btn-xs btn-purple" data-bp-cp="${esc(ovoNum)}">Salin</button></div>
      <div style="background:#E0F2FE;padding:8px 10px;border-radius:9px;margin-bottom:6px;font-size:12px;display:flex;justify-content:space-between;align-items:center;"><div>💙 <b>DANA:</b> ${esc(danaNum)} (${esc(holderName)})</div><button type="button" class="btn btn-xs btn-primary" data-bp-cp="${esc(danaNum)}">Salin</button></div>
      ${hasQris ? `<div style="text-align:center;margin:8px 0;"><img src="${esc(cfg.qrisImageUrl)}" style="max-width:190px;border-radius:10px;border:1px solid #CBD5E1;" /></div>` : ""}
      <form id="bp-form" style="margin-top:8px;">
        <div class="form-group">
          <label class="form-label">Metode Pembayaran *</label>
          <select class="form-control" id="bp-method">
            <option value="Bank BCA">🏦 Bank BCA</option>
            <option value="GoPay">💚 GoPay</option>
            <option value="OVO">💜 OVO</option>
            <option value="DANA">💙 DANA</option>
            ${hasQris ? `<option value="QRIS">📱 QRIS</option>` : ""}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">📸 Upload Bukti Transfer *</label>
          <input type="file" accept="image/*" class="form-control" id="bp-proof" required />
          <div id="bp-prev" style="text-align:center;margin-top:6px;"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Catatan Pengirim (Opsional)</label>
          <input type="text" class="form-control" id="bp-note" placeholder="Nama pengirim / bank asal" />
        </div>
        <button type="submit" class="btn btn-success btn-block" id="bp-send">📤 Kirim Bukti Pembelian Buku</button>
      </form>
      </div>
    `);

    document.getElementById("bp-close").onclick = closeModal;

    if (canTripayBook) {
      const bTabQ = document.getElementById("bp-tab-qris");
      const bTabM = document.getElementById("bp-tab-manual");
      const bPanQ = document.getElementById("bp-panel-qris");
      const bPanM = document.getElementById("bp-panel-manual");
      if (bTabQ && bTabM) {
        bTabQ.onclick = () => {
          bTabQ.classList.add("active");
          bTabM.classList.remove("active");
          bPanQ.classList.remove("hidden");
          bPanM.classList.add("hidden");
        };
        bTabM.onclick = () => {
          bTabM.classList.add("active");
          bTabQ.classList.remove("active");
          bPanM.classList.remove("hidden");
          bPanQ.classList.add("hidden");
        };
      }
      const genBookQris = document.getElementById("bp-gen-qris");
      if (genBookQris) {
        genBookQris.onclick = async () => {
          const stage = document.getElementById("bp-qris-stage");
          if (!stage) return;
          genBookQris.disabled = true;
          genBookQris.textContent = "⏳ Membuat QRIS Tripay...";
          try {
            const cleanSlug = String(state.user.noHp || state.user.id || "pembaca").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
            const res = await fetch(`${tripayUrl}/book-create`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                postId: bookPostId,
                userId: state.user.id,
                bookTitle: book.title || "Buku Digital Media Kemasan",
                amount: Math.max(1000, Number(book.price) || 5000),
                rentalDays: book.rentDays > 0 ? book.rentDays : 365,
                method: "QRIS2",
                customerName: state.user.namaLengkap || "Pembaca Media Kemasan",
                customerEmail: `pembaca.${cleanSlug}@mediakemasan.web.id`,
                customerPhone: String(state.user.noHp || "085725157969").replace(/[^0-9]/g, "") || "085725157969",
                returnUrl: "https://www.mediakemasan.web.id/"
              })
            });
            const json = await res.json();
            if (!res.ok || !json.success || !json.data) {
              throw new Error(json.message || "Gagal membuat transaksi QRIS buku.");
            }
            const d = json.data;
            const ref = d.reference || "";
            const mRef = d.merchant_ref || "";
            const qrUrl = d.qr_url || "";
            const checkoutUrl = d.checkout_url || "";

            stage.innerHTML = `
              <div style="font-size:11px;color:#475569;">Ref: <b>${esc(ref || mRef)}</b> · Nominal: <b>${formatRupiah(d.amount || book.price)}</b></div>
              ${qrUrl ? `<img src="${esc(qrUrl)}" alt="QRIS Buku" class="qris-tripay-img" />` : `<div class="alert-box alert-info" style="font-size:12px;">Buka halaman bayar untuk scan QRIS.</div>`}
              <div id="bp-qris-status" class="qris-status-pill waiting">⏳ Menunggu Pembayaran QRIS... (Otomatis cek tiap 5 dtk)</div>
              <div class="btn-row" style="margin-top:8px;">
                <button type="button" class="btn btn-xs btn-primary" id="bp-qris-recheck">🔄 Cek Status</button>
                ${qrUrl ? `<a href="${esc(qrUrl)}" download="QRIS-Buku.png" class="btn btn-xs btn-soft" style="text-decoration:none;">⬇️ Simpan QR</a>` : ""}
                ${checkoutUrl ? `<button type="button" class="btn btn-xs btn-outline" id="bp-qris-open">🌐 Halaman Bayar</button>` : ""}
              </div>
            `;

            const openCo = document.getElementById("bp-qris-open");
            if (openCo && checkoutUrl) {
              openCo.onclick = () => {
                if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === "function") {
                  window.AndroidBridge.openExternalUrl(checkoutUrl);
                } else {
                  window.open(checkoutUrl, "_blank");
                }
              };
            }

            const checkBookStatus = async (manual = false) => {
              try {
                const stRes = await fetch(`${tripayUrl}/book-status?ref=${encodeURIComponent(ref)}&merchant_ref=${encodeURIComponent(mRef)}`);
                const stJson = await stRes.json();
                const stEl = document.getElementById("bp-qris-status");
                if (!stRes.ok || !stJson.success) {
                  if (manual) showToast(stJson.message || "Gagal memeriksa status pembayaran.", "error");
                  return;
                }
                if (stJson.paid || String(stJson.status || "").toUpperCase() === "PAID") {
                  clearActivePaymentPoll();
                  if (stEl) {
                    stEl.className = "qris-status-pill paid";
                    stEl.textContent = "✅ LUNAS! Buku terbuka otomatis!";
                  }
                  // Pastikan di mode lokal / cache juga langsung terbuka
                  if (state.dbMode === "local") {
                    await DB.unlockBookForUser(state.user.id, book.id, book.title, book.rentDays || 0);
                  }
                  showToast(`🎉 Pembayaran Lunas! Buku "${book.title}" langsung terbuka!`, "success");
                  setTimeout(() => { closeModal(); render(); }, 1500);
                } else if (["EXPIRED", "FAILED"].includes(String(stJson.status || "").toUpperCase())) {
                  clearActivePaymentPoll();
                  if (stEl) {
                    stEl.className = "qris-status-pill failed";
                    stEl.textContent = `✕ Transaksi ${stJson.status}. Silakan buat ulang QRIS.`;
                  }
                } else if (manual) {
                  showToast("Status masih menunggu pembayaran QRIS.", "info");
                }
              } catch (e) {
                if (manual) showToast("Tidak dapat menghubungi server Tripay.", "error");
              }
            };

            const reBtn = document.getElementById("bp-qris-recheck");
            if (reBtn) reBtn.onclick = () => checkBookStatus(true);
            clearActivePaymentPoll();
            activePaymentPollTimer = setInterval(() => checkBookStatus(false), 5000);
          } catch (err) {
            stage.innerHTML = `
              <div class="alert-box alert-danger" style="font-size:12px;text-align:left;">⚠️ ${esc(err.message || "Gagal membuat QRIS Tripay.")}</div>
              <button type="button" class="btn btn-primary btn-block" id="bp-qris-retry">🔄 Coba Lagi</button>
            `;
            const rt = document.getElementById("bp-qris-retry");
            if (rt) rt.onclick = () => openBookPurchaseModal(book);
          }
        };
      }
    }
    document.getElementById("bp-copy-tot").onclick = async () => {
      try { await navigator.clipboard.writeText(String(totalPay)); } catch (e) {}
      showToast(`Nominal ${totalPay} disalin!`, "success");
    };
    modalSheet.querySelectorAll("[data-bp-cp]").forEach((b) => {
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(b.dataset.bpCp || ""); } catch (e) {}
        showToast("Nomor disalin!", "success");
      };
    });
    document.getElementById("bp-proof").onchange = async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f || !window.KelasKitaUtil) return;
      proofDataUrl = await window.KelasKitaUtil.compressPaymentImage(f, 560, 0.76);
      document.getElementById("bp-prev").innerHTML = `<img src="${proofDataUrl}" style="max-width:170px;border-radius:8px;border:1.5px solid #10B981;" />`;
    };
    document.getElementById("bp-form").onsubmit = async (ev) => {
      ev.preventDefault();
      if (!proofDataUrl) { showToast("Pilih foto bukti transfer dulu!", "error"); return; }
      const btn = document.getElementById("bp-send");
      btn.disabled = true;
      btn.textContent = "⏳ Mengirim...";
      await DB.submitBookPurchasePayment({
        user: state.user,
        book,
        uniqueCode,
        totalPay,
        method: document.getElementById("bp-method").value,
        proofImage: proofDataUrl,
        senderNote: document.getElementById("bp-note").value
      });
      closeModal();
      showToast("Bukti pembelian buku terkirim! Buku akan terbuka otomatis setelah diverifikasi Developer.", "success");
    };
  }

  function paginateBookHtmlForApk(rawHtml) {
    const temp = document.createElement("div");
    temp.innerHTML = rawHtml || "";
    for (let k = 0; k < Math.min(temp.children.length, 4); k++) {
      const c0 = temp.children[k];
      const t0 = (c0.textContent || "").trim();
      if (c0.tagName === "IMG" || (!!c0.querySelector("img") && t0.length === 0)) {
        c0.remove();
        break;
      }
      if (t0.length > 25) break;
    }
    let root = temp;
    for (let depth = 0; depth < 3; depth++) {
      const meaningful = Array.from(root.children).filter((n) => {
        if (n.style && n.style.display === "none") return false;
        return (n.textContent || "").trim().length > 0 || !!n.querySelector("img, table, figure, hr");
      });
      if (meaningful.length === 1 && meaningful[0].tagName === "DIV" && meaningful[0].children.length >= 2) root = meaningful[0];
      else break;
    }
    const kids = Array.from(root.children).filter((n) => {
      if (n.style && n.style.display === "none") return false;
      return (n.textContent || "").trim().length > 0 || !!n.querySelector("img, table, figure");
    });
    if (kids.length < 3) return [{ title: "Halaman 1", html: root.innerHTML }];

    const pages = [];
    let cur = [];
    let chars = 0;
    let label = "Pembuka";
    kids.forEach((node) => {
      const tag = (node.tagName || "").toUpperCase();
      const txt = (node.textContent || "").trim();
      const isChap = tag === "H2" || (node.className && String(node.className).includes("book-bab")) || /^bab\s+\d+/i.test(txt);
      if ((isChap && cur.length > 0 && chars > 180) || (!isChap && chars >= 2400 && cur.length >= 2)) {
        pages.push({ title: label, html: cur.join("\n") });
        cur = [];
        chars = 0;
        label = isChap ? txt.slice(0, 42) : "Lanjutan";
      } else if (isChap && cur.length === 0) {
        label = txt.slice(0, 42);
      }
      cur.push(node.outerHTML);
      chars += txt.length;
    });
    if (cur.length) pages.push({ title: label, html: cur.join("\n") });
    return pages;
  }

  function renderBookReaderPage(container, book, onBack) {
    if (!book) return;
    if (!state.readerViewStyle) state.readerViewStyle = "paged";
    if (!state.readerPageMap) state.readerPageMap = {};
    const pages = paginateBookHtmlForApk(book.contentHtml || `<p>${esc(book.synopsis || "Silakan buka tautan PDF di atas untuk membaca buku ini.")}</p>`);
    const totalPages = pages.length;
    let curPage = Math.max(0, Math.min(totalPages - 1, state.readerPageMap[book.id] || 0));
    state.readerPageMap[book.id] = curPage;
    const pct = Math.round(((curPage + 1) / totalPages) * 100);

    const bodyInnerHtml = (state.readerViewStyle === "scroll" || totalPages === 1)
      ? pages.map((pg, i) => `
          <div class="apk-book-sheet">
            <div class="apk-page-head"><span>📖 ${esc(pg.title)}</span><span>Hal ${i + 1} / ${totalPages}</span></div>
            <div>${pg.html}</div>
            <div class="apk-page-foot">— Halaman ${i + 1} —</div>
          </div>
        `).join("")
      : `
          <div style="width:100%;height:4px;background:#CBD5E1;border-radius:99px;overflow:hidden;margin-bottom:10px;">
            <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#1D4ED8,#10B981);"></div>
          </div>
          <div class="apk-book-sheet">
            <div class="apk-page-head"><span>📖 ${esc(pages[curPage].title)}</span><span>Halaman ${curPage + 1} / ${totalPages} (${pct}%)</span></div>
            <div>${pages[curPage].html}</div>
            <div class="apk-page-foot">— ${curPage + 1} —</div>
          </div>
          <div class="apk-pager-bar">
            <button type="button" class="btn btn-xs btn-primary" id="br-prev-pg" ${curPage === 0 ? "disabled" : ""}>← Hal ${curPage}</button>
            <select id="br-jump-pg" style="padding:5px 8px;border-radius:8px;border:1px solid #CBD5E1;font-size:11.5px;font-weight:700;max-width:160px;">
              ${pages.map((p, i) => `<option value="${i}" ${i === curPage ? "selected" : ""}>Hal ${i + 1} · ${esc(p.title.slice(0, 20))}</option>`).join("")}
            </select>
            <button type="button" class="btn btn-xs btn-primary" id="br-next-pg" ${curPage >= totalPages - 1 ? "disabled" : ""}>Hal ${curPage + 2} →</button>
          </div>
        `;

    container.innerHTML = `
      <div class="book-reader-full">
        <div class="book-reader-topbar">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <button type="button" class="btn btn-xs btn-outline" id="br-back">← Rak Buku</button>
            <div style="flex:1;min-width:0;text-align:center;">
              <div style="font-weight:900;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#0F172A;">${esc(book.title)}</div>
              <div style="font-size:10.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(book.author)} · ${esc(book.category)}</div>
            </div>
            <div style="display:flex;gap:3px;align-items:center;flex-shrink:0;">
              <button type="button" class="btn btn-xs btn-soft" id="br-font-dn" style="padding:4px 7px;">A-</button>
              <span style="font-size:10.5px;font-weight:800;min-width:26px;text-align:center;">${state.readerFontSize}</span>
              <button type="button" class="btn btn-xs btn-soft" id="br-font-up" style="padding:4px 7px;">A+</button>
            </div>
          </div>
          <div style="display:flex;gap:5px;align-items:center;justify-content:space-between;flex-wrap:wrap;">
            <div style="display:flex;gap:4px;">
              <button type="button" class="btn btn-xs ${state.readerTheme === "light" ? "btn-primary" : "btn-outline"}" data-rt="light">☀️ Terang</button>
              <button type="button" class="btn btn-xs ${state.readerTheme === "sepia" ? "btn-warning" : "btn-outline"}" data-rt="sepia">📜 Sepia</button>
              <button type="button" class="btn btn-xs ${state.readerTheme === "dark" ? "btn-primary" : "btn-outline"}" data-rt="dark">🌙 Gelap</button>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <button type="button" class="btn btn-xs ${state.readerViewStyle === "paged" ? "btn-primary" : "btn-outline"}" id="br-toggle-mode">${state.readerViewStyle === "paged" ? "📖 Per Halaman" : "📜 Gulir Penuh"}</button>
              <button type="button" class="btn btn-xs btn-danger" id="br-dl-pdf">📄 PDF</button>
              <button type="button" class="btn btn-xs btn-success" id="br-dl-ebook">📥 E-Book</button>
              ${book.pdfUrl ? `<button type="button" class="btn btn-xs btn-outline" id="br-open-pdf">↗ PDF Asli</button>` : ""}
            </div>
          </div>
        </div>

        <div class="book-reader-page theme-${state.readerTheme}" style="--reader-fs:${state.readerFontSize}px;font-size:${state.readerFontSize}px;">
          ${bodyInnerHtml}
        </div>
      </div>
    `;

    // Deteksi luminance otomatis untuk Mode Gelap agar tidak ada kotak putih / teks gelap tak terbaca
    const readerPageEl = container.querySelector(".book-reader-page");
    if (readerPageEl && state.readerTheme === "dark") {
      const parseRgb = (s) => {
        const m = String(s || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 } : null;
      };
      const nodes = readerPageEl.querySelectorAll("div, section, figure, blockquote, table, tr, td, th, p, li, ol, ul, span, a, b, strong, em, i, h1, h2, h3, h4, figcaption, small");
      nodes.forEach((el) => {
        if (el.classList.contains("apk-book-sheet") || el.classList.contains("apk-pager-bar")) return;
        const cs = window.getComputedStyle(el);
        const bg = parseRgb(cs.backgroundColor);
        if (bg && bg.a > 0.25 && (0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b) > 145) {
          el.classList.add("kk-dark-card");
        }
      });
      nodes.forEach((el) => {
        const cs2 = window.getComputedStyle(el);
        const fg = parseRgb(cs2.color);
        if (fg && fg.a > 0.2 && (0.299 * fg.r + 0.587 * fg.g + 0.114 * fg.b) < 145) {
          const t = (el.tagName || "").toUpperCase();
          const fw = parseInt(cs2.fontWeight, 10) || 400;
          el.classList.add((t === "H1" || t === "H2" || t === "H3" || t === "H4" || fw >= 800) ? "kk-dark-head" : "kk-dark-text");
        }
      });
    }

    // Scroll ke paling atas saat membuka buku atau pindah halaman
    const mainWrap = container.closest(".main-content") || container;
    if (mainWrap) mainWrap.scrollTop = 0;

    document.getElementById("br-back").onclick = () => {
      state.readingBook = null;
      if (typeof onBack === "function") onBack();
      else render();
    };
    container.querySelectorAll("[data-rt]").forEach((b) => {
      b.onclick = () => { state.readerTheme = b.dataset.rt; renderBookReaderPage(container, book, onBack); };
    });
    document.getElementById("br-font-dn").onclick = () => {
      state.readerFontSize = Math.max(12, state.readerFontSize - 2);
      renderBookReaderPage(container, book, onBack);
    };
    document.getElementById("br-font-up").onclick = () => {
      state.readerFontSize = Math.min(26, state.readerFontSize + 2);
      renderBookReaderPage(container, book, onBack);
    };
    document.getElementById("br-toggle-mode").onclick = () => {
      state.readerViewStyle = state.readerViewStyle === "paged" ? "scroll" : "paged";
      renderBookReaderPage(container, book, onBack);
    };
    const prevBtn = document.getElementById("br-prev-pg");
    if (prevBtn) prevBtn.onclick = () => { state.readerPageMap[book.id] = Math.max(0, curPage - 1); renderBookReaderPage(container, book, onBack); };
    const nextBtn = document.getElementById("br-next-pg");
    if (nextBtn) nextBtn.onclick = () => { state.readerPageMap[book.id] = Math.min(totalPages - 1, curPage + 1); renderBookReaderPage(container, book, onBack); };
    const jumpSel = document.getElementById("br-jump-pg");
    if (jumpSel) jumpSel.onchange = () => { state.readerPageMap[book.id] = parseInt(jumpSel.value, 10) || 0; renderBookReaderPage(container, book, onBack); };

    const dlPdfBtn = document.getElementById("br-dl-pdf");
    if (dlPdfBtn) {
      dlPdfBtn.onclick = () => {
        const printable = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"/><title>${esc(book.title)}</title><style>@page{size:A4;margin:16mm;}body{font-family:Georgia,serif;color:#1e293b;line-height:1.72;font-size:11.5pt;}h1,h2{page-break-after:avoid;color:#0f172a;}img{max-width:100%;max-height:110mm;display:block;margin:8px auto;}table,div[style*='border-radius']{page-break-inside:avoid;}</style></head><body><h1>${esc(book.title)}</h1><p><i>${esc(book.author)} · Perpustakaan Digital KelasKita</i></p><hr/>${pages.map((p, i) => `<div><small>Halaman ${i + 1}</small>${p.html}</div>`).join("<hr/>")}</body></html>`;
        if (typeof window.print === "function") {
          const w = window.open("", "_blank");
          if (w) { w.document.write(printable); w.document.close(); setTimeout(() => { try { w.print(); } catch (e) {} }, 500); return; }
        }
        const blob = new Blob([printable], { type: "text/html;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(book.title || "buku").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-cetak-pdf.html`;
        a.click();
        showToast("File siap cetak PDF diunduh.", "success");
      };
    }
    const dlEbookBtn = document.getElementById("br-dl-ebook");
    if (dlEbookBtn) {
      dlEbookBtn.onclick = () => {
        const pJson = JSON.stringify(pages).replace(/<\/script>/gi, "<\\/script>");
        const offline = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(book.title)} — E-Book</title><style>body{margin:0;font-family:Georgia,serif;background:#f8fafc;color:#0f172a;padding:16px;line-height:1.8;}img{max-width:100%;height:auto;border-radius:10px;display:block;margin:10px auto;}.card{max-width:780px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:20px;}.nav{display:flex;justify-content:space-between;margin-top:16px;font-family:sans-serif;}button{padding:8px 12px;border-radius:8px;border:none;background:#1d4ed8;color:#fff;font-weight:700;}</style></head><body><div class="card" id="eb"></div><script>var P=${pJson},I=0;function g(n){if(n<0||n>=P.length)return;I=n;document.getElementById('eb').innerHTML='<small>Halaman '+(I+1)+' / '+P.length+'</small>'+P[I].html+'<div class="nav"><button onclick="g('+(I-1)+')">← Sebelumnya</button><b>— '+(I+1)+' —</b><button onclick="g('+(I+1)+')">Berikutnya →</button></div>';window.scrollTo(0,0);}g(0);<\/script></body></html>`;
        const blob = new Blob([offline], { type: "text/html;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(book.title || "buku").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-ebook.html`;
        a.click();
        showToast("E-Book Offline berhasil diunduh!", "success");
      };
    }
    const pdfBtn = document.getElementById("br-open-pdf");
    if (pdfBtn && book.pdfUrl) {
      pdfBtn.onclick = () => {
        if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === "function") {
          window.AndroidBridge.openExternalUrl(book.pdfUrl);
        } else {
          window.open(book.pdfUrl, "_blank");
        }
      };
    }
  }

  function openBookDetailOrReaderModal(book, containerForFullPage = null, onBackFromReader = null) {
    const unlocked = isBookUnlockedForCurrentUser(book);
    if (!unlocked) {
      openModal(`
        <div class="card-header">
          <h3 class="card-title">🔒 Buku Premium</h3>
          <button type="button" class="btn btn-xs btn-outline" id="bk-close">✕</button>
        </div>
        <div style="text-align:center;margin-bottom:10px;">
          ${book.coverUrl
            ? `<img src="${esc(book.coverUrl)}" alt="Sampul" style="max-width:170px;border-radius:12px;box-shadow:0 6px 16px rgba(15,23,42,.18);" />`
            : `<div style="width:140px;height:185px;margin:0 auto;border-radius:12px;background:linear-gradient(135deg,#1E3A8A,#2563EB);color:#fff;display:flex;align-items:center;justify-content:center;padding:10px;font-weight:800;">📚 ${esc(book.title)}</div>`}
          <h3 style="margin:10px 0 4px;font-size:16px;">${esc(book.title)}</h3>
          <div style="font-size:12px;color:var(--text-muted);">${esc(book.author)} · ${esc(book.category)}</div>
          <div style="font-size:20px;font-weight:900;color:#B45309;margin:8px 0;">
            ${formatRupiah(book.price)}${book.rentDays > 0 ? ` <span style="font-size:12px;color:#78350F;">/ Sewa ${book.rentDays} Hari</span>` : ""}
          </div>
        </div>
        ${book.synopsis ? `<div style="font-size:12.5px;color:#334155;background:#F8FAFC;padding:10px;border-radius:10px;margin-bottom:12px;">${esc(book.synopsis)}</div>` : ""}
        <button type="button" class="btn btn-warning btn-block" id="bk-buy-btn">
          ${book.rentDays > 0 ? `💳 Sewa Buku Ini (${formatRupiah(book.price)} · ${book.rentDays} Hari)` : `💳 Beli & Buka Buku Ini (${formatRupiah(book.price)})`}
        </button>
      `);
      document.getElementById("bk-close").onclick = closeModal;
      document.getElementById("bk-buy-btn").onclick = () => openBookPurchaseModal(book);
      return;
    }

    // ARAHKAN KE HALAMAN KHUSUS PENUH UNTUK MEMBACA BUKU (PAS LAYAR HP, BUKAN POP-UP!)
    state.readingBook = book;
    if (containerForFullPage) {
      renderBookReaderPage(containerForFullPage, book, onBackFromReader);
    } else {
      render();
    }
  }

  function renderLibraryView(container) {
    if (state.readingBook) {
      renderBookReaderPage(container, state.readingBook, () => renderLibraryView(container));
      return;
    }
    const cfg = state.libraryConfig || { enabled: true, title: "Perpustakaan Digital MTs Kemasan", bloggerUrl: "https://perpusmtskemasan.blogspot.com" };

    // Tarik otomatis dari Blogger Feed jika URL terpasang dan belum dimuat
    if (cfg.bloggerUrl && state.bloggerBooksLoadedUrl !== cfg.bloggerUrl && !state.bloggerLoading) {
      loadBloggerLibraryFeed(false, () => {
        if (state.tab === "library") renderLibraryView(container);
      });
    }

    const allBooks = getMergedLibraryBooks();
    const q = (state.libSearch || "").trim().toLowerCase();
    const filtered = allBooks.filter((b) => {
      if (state.libFilter === "free" && b.isPaid) return false;
      if (state.libFilter === "paid" && !b.isPaid) return false;
      if (!q) return true;
      return (b.title || "").toLowerCase().includes(q) || (b.category || "").toLowerCase().includes(q) || (b.author || "").toLowerCase().includes(q);
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <h3 class="card-title">📚 ${esc(cfg.title || "Perpustakaan Digital MTs")}</h3>
            <div style="font-size:11.5px;color:var(--text-muted);">${allBooks.length} koleksi buku bacaan &amp; pelajaran tersedia</div>
          </div>
          <div style="display:flex;gap:5px;">
            ${cfg.bloggerUrl ? `<button type="button" class="btn btn-xs btn-soft" id="lib-refresh" title="Muat ulang buku terbaru">🔄</button>` : ""}
            <button type="button" class="btn btn-xs btn-outline" id="lib-back">← Beranda</button>
          </div>
        </div>

        <input type="text" class="form-control" id="lib-search-inp" value="${esc(state.libSearch || "")}" placeholder="🔍 Cari judul buku, penulis, atau mapel..." style="margin-bottom:8px;" />

        <div class="subtabs" style="margin-bottom:0;">
          <button type="button" class="subtab-btn ${state.libFilter === "all" ? "active" : ""}" data-lf="all">Semua (${allBooks.length})</button>
          <button type="button" class="subtab-btn ${state.libFilter === "free" ? "active" : ""}" data-lf="free">🆓 Gratis (${allBooks.filter((b) => !b.isPaid).length})</button>
          <button type="button" class="subtab-btn ${state.libFilter === "paid" ? "active" : ""}" data-lf="paid">💎 Berbayar (${allBooks.filter((b) => b.isPaid).length})</button>
        </div>
      </div>

      ${state.bloggerLoading ? `
        <div class="card empty-state" style="padding:24px;">
          <div class="es-ico">📚</div>
          <div>Memuat koleksi buku terbaru dari Perpustakaan...</div>
        </div>
      ` : ""}

      ${state.bloggerError ? `
        <div class="alert-box alert-danger" style="font-size:12px;">⚠️ ${esc(state.bloggerError)}</div>
      ` : ""}

      ${!state.bloggerLoading && filtered.length === 0 ? `
        <div class="card empty-state">
          <div class="es-ico">📖</div>
          <div>${allBooks.length === 0 ? "Koleksi buku perpustakaan belum ditambahkan oleh Developer." : "Tidak ada buku yang cocok dengan pencarian Anda."}</div>
        </div>
      ` : `
        <div class="lib-grid">
          ${filtered.map((b) => {
            const unlocked = isBookUnlockedForCurrentUser(b);
            const rec = getBookUnlockRecord(b);
            const badgeHtml = !b.isPaid
              ? `<span class="book-price-badge free">GRATIS</span>`
              : (unlocked
                ? `<span class="book-price-badge owned">${rec && rec.expiresAt ? "✓ " + esc(formatProRemaining(rec.expiresAt)) : "✓ TERBUKA"}</span>`
                : `<span class="book-price-badge paid">🔒 ${formatRupiah(b.price)}${b.rentDays > 0 ? `/${b.rentDays}hr` : ""}</span>`);
            return `
              <div class="book-card" data-open-book="${esc(b.id)}">
                <div class="book-cover-wrap">
                  ${b.coverUrl
                    ? `<img src="${esc(b.coverUrl)}" alt="${esc(b.title)}" loading="lazy" />`
                    : `<div class="book-cover-placeholder">📚<br/>${esc(b.title)}</div>`}
                  ${badgeHtml}
                </div>
                <div class="book-info">
                  <div class="book-title">${esc(b.title)}</div>
                  <div class="book-meta">${esc(b.category)}</div>
                  <div class="book-meta">✍️ ${esc(b.author)}</div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `}
    `;

    document.getElementById("lib-back").onclick = () => { state.tab = "home"; render(); };
    const refBtn = document.getElementById("lib-refresh");
    if (refBtn) {
      refBtn.onclick = () => {
        showToast("Memuat ulang koleksi buku terbaru...", "info");
        loadBloggerLibraryFeed(true, () => renderLibraryView(container));
      };
    }
    container.querySelectorAll("[data-lf]").forEach((b) => {
      b.onclick = () => { state.libFilter = b.dataset.lf; renderLibraryView(container); };
    });
    const searchInp = document.getElementById("lib-search-inp");
    if (searchInp) {
      searchInp.oninput = () => {
        state.libSearch = searchInp.value;
        renderLibraryView(container);
        const rf = document.getElementById("lib-search-inp");
        if (rf) { rf.focus(); rf.setSelectionRange(rf.value.length, rf.value.length); }
      };
    }
    container.querySelectorAll("[data-open-book]").forEach((card) => {
      card.onclick = () => {
        const book = allBooks.find((x) => x.id === card.dataset.openBook);
        if (book) openBookDetailOrReaderModal(book, container, () => renderLibraryView(container));
      };
    });
  }

  // ================= SHELL DEVELOPER (KHUSUS HENDRO) =================

  function openDevUserDetailModal(user) {
    const isGuru = user.role === "guru";
    openModal(`
      <div class="card-header">
        <h3 class="card-title">${isGuru ? "👨‍🏫 Detail Biodata Guru" : "🎒 Detail Biodata Siswa"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="dud-close">✕</button>
      </div>
      <div style="text-align:center;margin-bottom:10px;">
        <div class="profile-avatar-circle" style="width:68px;height:68px;margin:0 auto;font-size:30px;">
          ${renderAvatarHtml(user.photoUrl, isGuru ? "👨‍🏫" : "🎒")}
        </div>
      </div>
      <form id="dev-edit-user-form">
        <div class="form-group">
          <label class="form-label">${isGuru ? "NISP" : "NISN"}</label>
          <input type="text" class="form-control" value="${esc(isGuru ? user.nisp : user.nisn)}" disabled />
        </div>
        <div class="form-group">
          <label class="form-label">Nama Lengkap</label>
          <input type="text" class="form-control" id="dud-nama" value="${esc(user.namaLengkap || "")}" required />
        </div>
        <div class="form-group">
          <label class="form-label">TTL (Tempat, Tanggal Lahir)</label>
          <input type="text" class="form-control" id="dud-ttl" value="${esc(user.ttl || "")}" />
        </div>
        <div class="form-group">
          <label class="form-label">Alamat</label>
          <textarea class="form-control" id="dud-alamat">${esc(user.alamat || "")}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">${isGuru ? "Wali Kelas" : "Kelas"}</label>
            <input type="text" class="form-control" id="dud-kelas" value="${esc(isGuru ? (user.waliKelas || "") : (user.kelas || ""))}" />
          </div>
          <div class="form-group">
            <label class="form-label">No. HP</label>
            <input type="text" class="form-control" id="dud-hp" value="${esc(user.noHp || "")}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Password Tersimpan (Edit / Reset)</label>
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-control" id="dud-pass" value="${esc(user.password || "(Terdaftar sebelum v1.2)")}" minlength="6" />
            <button type="button" class="btn btn-xs btn-warning" id="dud-reset-pass" title="Reset ke default">Reset</button>
          </div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
            Terdaftar pada: ${formatDateTime(user.createdAt)}${user.authEmail ? `<br/>Email Auth: <code>${esc(user.authEmail)}</code>` : ""}
          </div>
        </div>
        ${isGuru ? `
          <div class="form-group">
            <label class="form-label">🔑 API Key Gemini Khusus Guru Ini (Opsional)</label>
            <input type="text" class="form-control" id="dud-apikey" value="${esc(user.customApiKey || "")}" placeholder="Kosongkan untuk pakai API Key Global" />
          </div>
        ` : ""}
        <div class="form-group">
          <label class="form-label">Status Akun &amp; Hak Akses</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;background:#FEF2F2;padding:7px 10px;border-radius:8px;cursor:pointer;">
              <input type="checkbox" id="dud-suspended" ${user.suspended ? "checked" : ""} /> 🚫 Suspend Akun Ini
            </label>
          </div>
          ${isGuru ? (() => {
            const aiF = getGuruProFeatureInfo(user, "ai");
            const nfF = getGuruProFeatureInfo(user, "notif");
            return `
              <div style="border:1px solid #BFDBFE;background:#EFF6FF;border-radius:10px;padding:8px 10px;margin-bottom:8px;">
                <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:#1E3A8A;cursor:pointer;margin-bottom:6px;">
                  <input type="checkbox" id="dud-ai-en" ${aiF.active ? "checked" : ""} /> ✨ Aktifkan PRO AI (Chat &amp; TTS)
                </label>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:11.5px;font-weight:700;color:#334155;">Masa Aktif (Hari):</span>
                  <input type="number" class="form-control" id="dud-ai-days" value="${aiF.days}" min="1" max="9999" style="max-width:110px;padding:5px 8px;font-size:12.5px;" />
                  <span style="font-size:11px;color:var(--text-muted);">9999 = Selamanya</span>
                </div>
              </div>
              <div style="border:1px solid #DDD6FE;background:#F5F3FF;border-radius:10px;padding:8px 10px;">
                <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:#5B21B6;cursor:pointer;margin-bottom:6px;">
                  <input type="checkbox" id="dud-notif-en" ${nfF.active ? "checked" : ""} /> 🔔 Aktifkan PRO Notifikasi Siswa
                </label>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:11.5px;font-weight:700;color:#334155;">Masa Aktif (Hari):</span>
                  <input type="number" class="form-control" id="dud-notif-days" value="${nfF.days}" min="1" max="9999" style="max-width:110px;padding:5px 8px;font-size:12.5px;" />
                  <span style="font-size:11px;color:var(--text-muted);">9999 = Selamanya</span>
                </div>
              </div>
            `;
          })() : ""}
        </div>
        <div class="btn-row">
          <button type="submit" class="btn btn-primary">💾 Simpan Perubahan</button>
          <button type="button" class="btn btn-danger" id="dud-delete">🗑️ Hapus Akun</button>
        </div>
      </form>
    `);

    document.getElementById("dud-close").onclick = closeModal;
    document.getElementById("dud-reset-pass").onclick = () => {
      const defPass = isGuru ? "guru1234" : "siswa1234";
      document.getElementById("dud-pass").value = defPass;
      showToast(`Password diisi reset default (${defPass}). Klik Simpan Perubahan.`, "success");
    };
    document.getElementById("dev-edit-user-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const patch = {
        namaLengkap: document.getElementById("dud-nama").value.trim(),
        ttl: document.getElementById("dud-ttl").value.trim(),
        alamat: document.getElementById("dud-alamat").value.trim(),
        noHp: document.getElementById("dud-hp").value.trim(),
        password: document.getElementById("dud-pass").value.trim(),
        suspended: !!document.getElementById("dud-suspended").checked
      };
      if (isGuru) {
        patch.waliKelas = document.getElementById("dud-kelas").value.trim().toUpperCase();
        const keyEl = document.getElementById("dud-apikey");
        if (keyEl) patch.customApiKey = keyEl.value.trim();
        await DB.updateDoc("users", user.id, patch);
        const aiEnEl = document.getElementById("dud-ai-en");
        const notifEnEl = document.getElementById("dud-notif-en");
        if (aiEnEl && notifEnEl) {
          const aiDays = parseInt(document.getElementById("dud-ai-days").value, 10) || 30;
          const notifDays = parseInt(document.getElementById("dud-notif-days").value, 10) || 30;
          const prevAi = getGuruProFeatureInfo(user, "ai");
          const prevNf = getGuruProFeatureInfo(user, "notif");
          const changedPro =
            (!!aiEnEl.checked !== prevAi.active) ||
            (aiDays !== prevAi.days) ||
            (!!notifEnEl.checked !== prevNf.active) ||
            (notifDays !== prevNf.days);
          if (changedPro) {
            await DB.saveGuruProFeatures(user.id, {
              aiEnabled: !!aiEnEl.checked,
              aiDays,
              notifEnabled: !!notifEnEl.checked,
              notifDays,
              customApiKey: keyEl ? keyEl.value.trim() : null
            });
          }
        }
      } else {
        patch.kelas = document.getElementById("dud-kelas").value.trim().toUpperCase();
        await DB.updateDoc("users", user.id, patch);
      }

      closeModal();
      showToast("Biodata, status & masa aktif PRO berhasil diperbarui!", "success");
    };
    document.getElementById("dud-delete").onclick = () => {
      showConfirmModal(`Hapus akun "${user.namaLengkap}" secara permanen?`, async () => {
        await DB.deleteDoc("users", user.id);
        showToast("Akun berhasil dihapus.");
      }, "Hapus Akun");
    };
  }

  function openAllowedIdModal(existing = null) {
    openModal(`
      <div class="card-header">
        <h3 class="card-title">${existing ? "✏️ Edit NISP / NISN" : "➕ Tambah NISP / NISN Resmi"}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="aid-close">✕</button>
      </div>
      <form id="aid-form">
        <div class="form-group">
          <label class="form-label">Jenis Pengguna *</label>
          <select class="form-control" id="aid-role" ${existing ? "disabled" : ""}>
            <option value="guru" ${existing && existing.role === "guru" ? "selected" : ""}>👨‍🏫 Guru (NISP)</option>
            <option value="siswa" ${existing && existing.role === "siswa" ? "selected" : ""}>🎒 Siswa (NISN)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Nomor NISP / NISN *</label>
          <input type="text" class="form-control" id="aid-code" value="${esc(existing ? existing.code : "")}" placeholder="Masukkan nomor NISP atau NISN" required />
        </div>
        <div class="form-group">
          <label class="form-label">Nama / Catatan (Opsional)</label>
          <input type="text" class="form-control" id="aid-note" value="${esc(existing ? existing.note : "")}" placeholder="Contoh: Ibu Ani - Guru Matematika / Ahmad 7A" />
        </div>
        <button type="submit" class="btn btn-primary btn-block">💾 Simpan ke Daftar Resmi</button>
      </form>
    `);
    document.getElementById("aid-close").onclick = closeModal;
    document.getElementById("aid-form").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await DB.saveAllowedId({
          role: existing ? existing.role : document.getElementById("aid-role").value,
          code: document.getElementById("aid-code").value,
          note: document.getElementById("aid-note").value,
          oldId: existing ? existing.id : null
        });
        closeModal();
        showToast("Daftar NISP/NISN berhasil disimpan!", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  }

  function renderDeveloperShell() {
    applyAppTheme();
    const pendingAll = state.users.filter((u) => u.approvalStatus === "pending");
    const proReqGurus = state.users.filter((u) => u.role === "guru" && u.proRequested && !u.isPro);
    const suspendedUsers = state.users.filter((u) => u.suspended);

    appEl.innerHTML = `
      <header class="topbar topbar-dev">
        <div class="topbar-left">
          <div class="topbar-avatar">🛠️</div>
          <div>
            <div class="topbar-title">KelasKita Developer</div>
            <div class="topbar-sub">${esc(state.user.email)} · v${esc(APP_INFO.version)}</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn btn-xs btn-danger" id="dev-logout">Keluar</button>
        </div>
      </header>

      <main class="main-content" id="dev-main"></main>

      <nav class="bottom-nav">
        <button type="button" class="nav-item ${state.devTab === "overview" ? "active" : ""}" data-dtab="overview">
          <span class="nav-ic">📊</span><span>Beranda</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "users" ? "active" : ""}" data-dtab="users">
          <span class="nav-ic">👥</span><span>Pengguna</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "data" ? "active" : ""}" data-dtab="data">
          <span class="nav-ic">📚</span><span>Data</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "ai_theme" ? "active" : ""}" data-dtab="ai_theme">
          <span class="nav-ic">✨</span><span>AI &amp; Tema</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "system" ? "active" : ""}" data-dtab="system">
          <span class="nav-ic">🚀</span><span>Sistem</span>
        </button>
      </nav>
    `;

    document.getElementById("dev-logout").onclick = logout;
    document.querySelectorAll("[data-dtab]").forEach((btn) => {
      btn.onclick = () => {
        state.devTab = btn.dataset.dtab;
        renderDeveloperShell();
      };
    });

    const container = document.getElementById("dev-main");
    const gurus = state.users.filter((u) => u.role === "guru");
    const siswas = state.users.filter((u) => u.role === "siswa");
    const proGurus = gurus.filter((g) => g.isPro);

    if (state.devTab === "overview") {
      const devSlides = [
        {
          color: "ps-rose",
          tag: "📥 PERSETUJUAN AKUN BARU",
          title: `${pendingAll.length} Pendaftaran Menunggu`,
          desc: pendingAll.length
            ? `${pendingAll.filter((x) => x.role === "guru").length} Guru & ${pendingAll.filter((x) => x.role === "siswa").length} Siswa menunggu persetujuan Anda.`
            : "Semua pendaftaran akun baru sudah diproses.",
          ctaText: "Kelola Pengguna →",
          onClick: () => { state.devTab = "users"; renderDeveloperShell(); }
        },
        {
          color: "ps-blue",
          tag: "👥 RINGKASAN PENGGUNA",
          title: `${gurus.length} Guru · ${siswas.length} Siswa`,
          desc: `Guru PRO aktif: ${proGurus.length} · Akun ditangguhkan (Suspended): ${suspendedUsers.length}.`,
          ctaText: "Lihat Biodata →",
          onClick: () => { state.devTab = "users"; renderDeveloperShell(); }
        },
        {
          color: "ps-amber",
          tag: "✨ STATUS FITUR AI PRO GURU",
          title: (state.aiProConfig && state.aiProConfig.enabled) ? "AI Pro Aktif (" + esc(state.aiProConfig.price || "") + ")" : "AI Pro Nonaktif",
          desc: `${proReqGurus.length} permintaan upgrade Pro menunggu aktivasi · API Key: ${(state.aiProConfig && state.aiProConfig.apiKey) ? "Terpasang ✅" : "Belum diisi"}.`,
          ctaText: "Atur AI & Tema →",
          onClick: () => { state.devTab = "ai_theme"; renderDeveloperShell(); }
        },
        {
          color: "ps-slate",
          tag: "📚 DATA & VERSI SUITE",
          title: `${state.materials.length} Materi · ${state.quizzes.length} Soal`,
          desc: `Versi rilis aktif: v${esc((state.appVersionConfig && state.appVersionConfig.latestVersion) || APP_INFO.version)} · Total pengumpulan: ${state.quizSubmissions.length}.`,
          ctaText: "Kelola Sistem →",
          onClick: () => { state.devTab = "system"; renderDeveloperShell(); }
        }
      ];

      container.innerHTML = `
        ${renderUpdateBannerHtml()}
        ${renderPromoSliderHtml("dev-promo-slider", devSlides)}

        ${pendingAll.length ? `
          <div class="card" style="border-color:#F59E0B;background:#FFFBEB;">
            <h4 class="card-title" style="margin-bottom:8px;color:#92400E;">📥 Antrean Persetujuan Akun Baru (${pendingAll.length})</h4>
            ${pendingAll.map((u) => `
              <div class="track-row">
                <div>
                  <div class="track-name">${u.role === "guru" ? "👨‍🏫" : "🎒"} ${esc(u.namaLengkap)} <span class="pill ${u.role === "guru" ? "pill-blue" : "pill-green"}">${u.role === "guru" ? "Guru · NISP " + esc(u.nisp) : "Siswa · NISN " + esc(u.nisn)}</span></div>
                  <div class="track-sub">${u.role === "guru" ? "Wali " + esc(u.waliKelas || "-") : "Kelas " + esc(u.kelas || "-")} · HP: ${esc(u.noHp || "-")}</div>
                </div>
                <div style="display:flex;gap:5px;">
                  <button type="button" class="btn btn-xs btn-success" data-dev-approve="${u.id}">✅ Setujui</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-reject="${u.id}">✕</button>
                </div>
              </div>
            `).join("")}
          </div>
        ` : ""}

        ${proReqGurus.length ? `
          <div class="card" style="border-color:#8B5CF6;background:#F5F3FF;">
            <h4 class="card-title" style="margin-bottom:8px;color:#5B21B6;">👑 Permintaan Upgrade Guru PRO (${proReqGurus.length})</h4>
            ${proReqGurus.map((g) => `
              <div class="track-row">
                <div>
                  <div class="track-name">👨‍🏫 ${esc(g.namaLengkap)}</div>
                  <div class="track-sub">NISP: ${esc(g.nisp)} · HP: ${esc(g.noHp || "-")}</div>
                </div>
                <button type="button" class="btn btn-xs btn-warning" data-dev-activate-pro="${g.id}">👑 Aktifkan Pro</button>
              </div>
            `).join("")}
          </div>
        ` : ""}

        <div class="stats-grid">
          <div class="stat-card"><div class="stat-icon" style="background:var(--primary-soft);">👨‍🏫</div><div><div class="stat-val">${gurus.length}</div><div class="stat-lbl">Total Guru</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--emerald-soft);">🎒</div><div><div class="stat-val">${siswas.length}</div><div class="stat-lbl">Total Siswa</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--amber-soft);">👑</div><div><div class="stat-val">${proGurus.length}</div><div class="stat-lbl">Guru PRO</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--danger-soft);">🚫</div><div><div class="stat-val">${suspendedUsers.length}</div><div class="stat-lbl">Suspended</div></div></div>
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Kontrol Cepat Developer</h4>
          <div class="btn-row" style="margin-bottom:8px;">
            <button type="button" class="btn btn-sm btn-primary" id="dev-kop">🏫 Kop Sekolah</button>
            <button type="button" class="btn btn-sm btn-warning" id="dev-enforce">⏱ Cek Deadline</button>
          </div>
          <div class="btn-row" style="margin-bottom:8px;">
            <button type="button" class="btn btn-sm btn-purple" id="dev-open-ann">📢 Kelola Pengumuman</button>
            <button type="button" class="btn btn-sm btn-success" id="dev-open-prestasi">🏆 Kelola Prestasi</button>
          </div>
          ${state.dbMode === "local" ? `<button type="button" class="btn btn-sm btn-danger btn-block" id="dev-reset">🔄 Reset Data Demo Lokal</button>` : ""}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h4 class="card-title">📡 Aktivitas Siswa Terbaru</h4>
              <div style="font-size:11px;color:var(--text-muted);">Ketuk aktivitas untuk detail, edit, atau hapus permanen.</div>
            </div>
            <button type="button" class="btn btn-xs btn-success" id="dev-add-act-home">➕ Tambah</button>
          </div>
          ${renderRecentTeacherActivity(null, null, 8)}
        </div>
      `;

      mountPromoSlider("dev-promo-slider", devSlides);
      bindUpdateButtons(container);
      container.querySelectorAll("[data-dev-approve]").forEach((b) => {
        b.onclick = async () => {
          await DB.approveUserAccount(b.dataset.devApprove, "Developer");
          showToast("Akun disetujui! Notifikasi persetujuan terkirim.", "success");
        };
      });
      container.querySelectorAll("[data-dev-reject]").forEach((b) => {
        b.onclick = () => {
          showConfirmModal("Tolak pendaftaran akun ini?", async () => {
            await DB.rejectUserAccount(b.dataset.devReject, "Developer");
            showToast("Pendaftaran ditolak.");
          }, "Tolak Pendaftaran");
        };
      });
      container.querySelectorAll("[data-dev-activate-pro]").forEach((b) => {
        b.onclick = () => {
          const g = state.users.find((u) => u.id === b.dataset.devActivatePro);
          if (g) openActivateProModal(g);
        };
      });
      document.getElementById("dev-kop").onclick = openSchoolHeaderModal;
      document.getElementById("dev-enforce").onclick = async () => {
        const cnt = await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
        showToast(`Pengecekan selesai. ${cnt} peringatan diterbitkan.`, "success");
      };
      const devOpenAnn = document.getElementById("dev-open-ann");
      if (devOpenAnn) devOpenAnn.onclick = () => { state.devTab = "data"; state.devDataSubTab = "announcements"; renderDeveloperShell(); };
      const devOpenPre = document.getElementById("dev-open-prestasi");
      if (devOpenPre) devOpenPre.onclick = () => { state.devTab = "data"; state.devDataSubTab = "prestasi"; renderDeveloperShell(); };
      const devAddActHome = document.getElementById("dev-add-act-home");
      if (devAddActHome) devAddActHome.onclick = () => openDevActivityFormModal(null);
      container.querySelectorAll("[data-act-id]").forEach((row) => {
        row.onclick = () => openActivityDetailModal(row.dataset.actKind, row.dataset.actId);
      });
      const rstBtn = document.getElementById("dev-reset");
      if (rstBtn) {
        rstBtn.onclick = () => {
          showConfirmModal("Reset seluruh database lokal ke data demo awal?", () => {
            DB.resetDemoData();
            showToast("Database demo berhasil direset!", "success");
          }, "Reset Data Demo");
        };
      }
    } else if (state.devTab === "users") {
      container.innerHTML = `
        <div class="subtabs">
          <button type="button" class="subtab-btn ${state.devUsersSubTab === "biodata" ? "active" : ""}" id="du-sub-bio">👥 Semua Biodata (${state.users.length})</button>
          <button type="button" class="subtab-btn ${state.devUsersSubTab === "whitelist" ? "active" : ""}" id="du-sub-wl">🔑 Whitelist (${state.allowedIds.length})</button>
        </div>
        <div id="dev-users-body"></div>
      `;
      document.getElementById("du-sub-bio").onclick = () => { state.devUsersSubTab = "biodata"; renderDeveloperShell(); };
      document.getElementById("du-sub-wl").onclick = () => { state.devUsersSubTab = "whitelist"; renderDeveloperShell(); };
      const body = document.getElementById("dev-users-body");

      if (state.devUsersSubTab === "whitelist") {
        const filteredAllowed = state.allowedIds
          .filter((a) => state.whitelistFilter === "all" || a.role === state.whitelistFilter)
          .sort((a, b) => (a.role + a.code).localeCompare(b.role + b.code));
        body.innerHTML = `
          <div class="card">
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-primary" id="btn-add-allowed">➕ Tambah NISP / NISN</button>
              <button type="button" class="btn btn-sm btn-soft" id="btn-import-existing">📥 Impor Akun Ada</button>
            </div>
          </div>
          <div class="card">
            ${filteredAllowed.length === 0 ? `<div class="empty-state">Belum ada data whitelist.</div>` :
              filteredAllowed.map((a) => `
                <div class="track-row">
                  <div>
                    <div class="track-name">${a.role === "guru" ? "👨‍🏫 NISP:" : "🎒 NISN:"} <b>${esc(a.code)}</b></div>
                    <div class="track-sub">${esc(a.note || "-")}</div>
                  </div>
                  <div style="display:flex;gap:5px;">
                    <button type="button" class="btn btn-xs btn-outline" data-edit-aid="${a.id}">✏️</button>
                    <button type="button" class="btn btn-xs btn-danger" data-del-aid="${a.id}">🗑️</button>
                  </div>
                </div>
              `).join("")}
          </div>
        `;
        document.getElementById("btn-add-allowed").onclick = () => openAllowedIdModal(null);
        document.getElementById("btn-import-existing").onclick = async () => {
          let added = 0;
          for (const u of state.users) {
            const code = u.role === "guru" ? u.nisp : u.nisn;
            if (!code) continue;
            if (!state.allowedIds.some((a) => a.id === `${u.role}_${code}`)) {
              await DB.saveAllowedId({ role: u.role, code, note: u.namaLengkap || "" });
              added++;
            }
          }
          showToast(added ? `${added} NISP/NISN diimpor!` : "Semua akun sudah ada.", "success");
        };
        body.querySelectorAll("[data-edit-aid]").forEach((b) => {
          b.onclick = () => { const f = state.allowedIds.find((x) => x.id === b.dataset.editAid); if (f) openAllowedIdModal(f); };
        });
        body.querySelectorAll("[data-del-aid]").forEach((b) => {
          b.onclick = () => {
            showConfirmModal("Hapus nomor ini dari daftar?", async () => {
              await DB.deleteDoc("allowed_ids", b.dataset.delAid);
              showToast("Dihapus.");
            }, "Hapus Whitelist");
          };
        });
      } else {
        body.innerHTML = `
          <div class="card">
            <input type="text" class="form-control" id="dev-search-user" value="${esc(state.devSearch)}" placeholder="Cari nama, NISP, NISN, atau kelas..." />
            <div class="subtabs" style="margin-top:8px;margin-bottom:0;">
              <button type="button" class="subtab-btn ${state.devRoleFilter === "all" ? "active" : ""}" data-drf="all">Semua (${state.users.length})</button>
              <button type="button" class="subtab-btn ${state.devRoleFilter === "guru" ? "active" : ""}" data-drf="guru">Guru (${gurus.length})</button>
              <button type="button" class="subtab-btn ${state.devRoleFilter === "siswa" ? "active" : ""}" data-drf="siswa">Siswa (${siswas.length})</button>
            </div>
          </div>
          <div class="card" id="dev-users-list-card"></div>
        `;
        const renderDevUsersList = () => {
          const listCard = document.getElementById("dev-users-list-card");
          if (!listCard) return;
          const filtered = state.users.filter((u) => {
            if (state.devRoleFilter !== "all" && u.role !== state.devRoleFilter) return false;
            if (!state.devSearch) return true;
            const q = state.devSearch.toLowerCase();
            return (u.namaLengkap || "").toLowerCase().includes(q)
              || (u.nisp || "").includes(q)
              || (u.nisn || "").includes(q)
              || (u.kelas || u.waliKelas || "").toLowerCase().includes(q);
          });
          listCard.innerHTML = `
            <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:8px;">Klik pengguna untuk edit biodata, reset password, suspend, atau aktifkan Guru PRO.</div>
            ${filtered.map((u) => `
              <div class="track-row" style="cursor:pointer;" data-open-user="${u.id}">
                <div style="display:flex;align-items:center;gap:9px;flex:1;">
                  <div class="mini-avatar">${renderAvatarHtml(u.photoUrl, u.role === "guru" ? "👨‍🏫" : "🎒")}</div>
                  <div>
                    <div class="track-name">
                      ${esc(u.namaLengkap)}
                      ${u.isPro ? `<span class="pill pill-amber">👑 PRO</span>` : ""}
                      ${u.suspended ? `<span class="pill pill-red">🚫 Suspended</span>` : ""}
                      ${u.approvalStatus === "pending" ? `<span class="pill pill-amber">⏳ Pending</span>` : ""}
                    </div>
                    <div class="track-sub">${u.role === "guru" ? "NISP " + esc(u.nisp) + " · Wali " + esc(u.waliKelas || "-") : "NISN " + esc(u.nisn) + " · Kelas " + esc(u.kelas || "-")}</div>
                  </div>
                </div>
                <span style="font-size:12px;color:var(--primary);font-weight:700;">Detail ›</span>
              </div>
            `).join("") || `<div class="empty-state">Tidak ada akun yang cocok.</div>`}
          `;
          listCard.querySelectorAll("[data-open-user]").forEach((row) => {
            row.onclick = () => {
              const found = state.users.find((x) => x.id === row.dataset.openUser);
              if (found) openDevUserDetailModal(found);
            };
          });
        };
        renderDevUsersList();
        body.querySelectorAll("[data-drf]").forEach((b) => {
          b.onclick = () => { state.devRoleFilter = b.dataset.drf; renderDeveloperShell(); };
        });
        document.getElementById("dev-search-user").oninput = (ev) => {
          state.devSearch = ev.target.value;
          renderDevUsersList();
        };
      }
    } else if (state.devTab === "data") {
      const dSub = state.devDataSubTab || "library";
      container.innerHTML = `
        <div class="student-class-tabs" style="margin-bottom:8px;">
          <button type="button" class="student-class-chip ${dSub === "library" ? "active" : ""}" data-dsub="library">📚 Perpus</button>
          <button type="button" class="student-class-chip ${dSub === "announcements" ? "active" : ""}" data-dsub="announcements">📢 Pengumuman (${(state.announcements || []).length})</button>
          <button type="button" class="student-class-chip ${dSub === "prestasi" ? "active" : ""}" data-dsub="prestasi">🏆 Prestasi</button>
          <button type="button" class="student-class-chip ${dSub === "subjects" ? "active" : ""}" data-dsub="subjects">📘 Mapel (${state.subjects.length})</button>
          <button type="button" class="student-class-chip ${dSub === "content" ? "active" : ""}" data-dsub="content">📖 Materi &amp; Soal</button>
          <button type="button" class="student-class-chip ${dSub === "violations" ? "active" : ""}" data-dsub="violations">🚨 Nilai &amp; Pelanggaran</button>
          <button type="button" class="student-class-chip ${dSub === "notifs" ? "active" : ""}" data-dsub="notifs">🔔 Notifikasi (${state.notifications.length})</button>
          <button type="button" class="student-class-chip ${dSub === "logs" ? "active" : ""}" data-dsub="logs">📡 Aktivitas &amp; Bayar</button>
        </div>
        <div id="dev-data-body"></div>
      `;
      container.querySelectorAll("[data-dsub]").forEach((b) => {
        b.onclick = () => { state.devDataSubTab = b.dataset.dsub; renderDeveloperShell(); };
      });
      const dBody = document.getElementById("dev-data-body");

      // ===== SUB-TAB 0A: PENGUMUMAN POP-UP LAYER PALING ATAS =====
      if (dSub === "announcements") {
        renderAnnouncementManagerView(dBody);
      // ===== SUB-TAB 0B: KELOLA PRESTASI SISWA (TAMBAH, EDIT, RESET PERMANEN) =====
      } else if (dSub === "prestasi") {
        const targetCls = state.selectedPrestasiClass || state.classes[0] || "8A";
        renderPrestasiView(dBody, targetCls, true);
      // ===== SUB-TAB 1: KELOLA PERPUSTAKAAN (BLOGGER FEED + BUKU MANUAL + GRATIS/BERBAYAR) =====
      } else if (dSub === "library") {
        const lCfg = state.libraryConfig || { enabled: true, title: "Perpustakaan Digital MTs Kemasan", bloggerUrl: "https://perpusmtskemasan.blogspot.com", paidOverrides: {} };
        if (lCfg.bloggerUrl && state.bloggerBooksLoadedUrl !== lCfg.bloggerUrl && !state.bloggerLoading) {
          loadBloggerLibraryFeed(false, () => { if (state.devTab === "data" && state.devDataSubTab === "library") renderDeveloperShell(); });
        }
        const allBooks = getMergedLibraryBooks();
        dBody.innerHTML = `
          <div class="card">
            <h4 class="card-title" style="margin-bottom:6px;">📚 Pengaturan Perpustakaan Digital (Blogger Feed · Hemat Spark)</h4>
            <p style="font-size:11.5px;color:var(--text-muted);margin-top:0;">
              Tempel URL Blogspot Anda di bawah. Setiap postingan buku baru di Blogger (beserta sampul &amp; gambarnya) otomatis tampil di aplikasi Guru &amp; Siswa dengan <b>0 byte kuota Firestore</b>!
              Untuk menandai berbayar dari Blogger, beri label <code>Berbayar</code> dan <code>Rp15000</code>, atau atur langsung di daftar buku di bawah.
            </p>
            <form id="dev-lib-cfg-form">
              <div class="form-group">
                <label class="form-label">Judul Perpustakaan</label>
                <input type="text" class="form-control" id="dlc-title" value="${esc(lCfg.title || "Perpustakaan Digital KelasKita MTs")}" required />
              </div>
              <div class="form-group">
                <label class="form-label">URL Blogger Feed (contoh: https://perpuskelaskita.blogspot.com)</label>
                <div style="display:flex;gap:6px;">
                  <input type="url" class="form-control" id="dlc-url" value="${esc(lCfg.bloggerUrl || "")}" placeholder="https://namablog.blogspot.com" />
                  <button type="button" class="btn btn-xs btn-soft" id="dlc-sync-btn">🔄 Tarik</button>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-block">💾 Simpan Pengaturan Perpustakaan</button>
            </form>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h4 class="card-title">📖 Semua Buku Perpustakaan (${allBooks.length})</h4>
                <div style="font-size:11px;color:var(--text-muted);">Atur Gratis / Berbayar, harga, atau buka akses manual untuk pengguna.</div>
              </div>
              <button type="button" class="btn btn-xs btn-success" id="btn-dev-add-book">+ Buku Manual / PDF</button>
            </div>
            ${state.bloggerLoading ? `<div class="empty-state" style="padding:12px;">⏳ Memuat buku dari Blogger...</div>` : ""}
            ${state.bloggerError ? `<div class="alert-box alert-danger" style="font-size:11.5px;">⚠️ ${esc(state.bloggerError)}</div>` : ""}
            ${allBooks.length === 0 ? `<div class="empty-state" style="padding:14px;">Belum ada buku. Tempel URL Blogger di atas atau klik <b>+ Buku Manual / PDF</b>.</div>` :
              allBooks.map((b) => `
                <div class="item-card" style="padding:10px;margin-bottom:8px;">
                  <div style="display:flex;gap:10px;align-items:flex-start;">
                    <div style="width:48px;height:64px;border-radius:8px;overflow:hidden;background:#1E3A8A;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:18px;">
                      ${b.coverUrl ? `<img src="${esc(b.coverUrl)}" style="width:100%;height:100%;object-fit:cover;" />` : "📚"}
                    </div>
                    <div style="flex:1;min-width:0;">
                      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:3px;">
                        <span class="pill ${b.isPaid ? "pill-amber" : "pill-green"}">${b.isPaid ? `💎 ${formatRupiah(b.price)}${b.rentDays > 0 ? ` / Sewa ${b.rentDays} Hr` : " (Selamanya)"}` : "🆓 Gratis"}</span>
                        <span class="pill pill-blue">${b.source === "blogger" ? "Blogger" : "Manual"}</span>
                      </div>
                      <div style="font-weight:800;font-size:13px;">${esc(b.title)}</div>
                      <div style="font-size:11px;color:var(--text-muted);">${esc(b.category)} · ✍️ ${esc(b.author)}</div>
                    </div>
                  </div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">
                    <button type="button" class="btn btn-xs btn-warning" data-lib-price="${esc(b.id)}">💰 Gratis / Harga</button>
                    <button type="button" class="btn btn-xs btn-soft" data-lib-read="${esc(b.id)}">📖 Baca</button>
                    ${b.isPaid ? `<button type="button" class="btn btn-xs btn-primary" data-lib-unlock="${esc(b.id)}">🔓 Buka ke User</button>` : ""}
                    ${b.source === "manual" ? `<button type="button" class="btn btn-xs btn-soft" data-lib-edit="${esc(b.id)}">✏️</button><button type="button" class="btn btn-xs btn-danger" data-lib-del="${esc(b.id)}">🗑️</button>` : ""}
                  </div>
                </div>
              `).join("")}
          </div>
        `;

        document.getElementById("dev-lib-cfg-form").onsubmit = async (ev) => {
          ev.preventDefault();
          const saved = await DB.saveLibraryConfig({
            title: document.getElementById("dlc-title").value,
            bloggerUrl: document.getElementById("dlc-url").value
          });
          state.libraryConfig = saved;
          showToast("Pengaturan Perpustakaan disimpan! Memuat feed Blogger...", "success");
          await loadBloggerLibraryFeed(true);
          renderDeveloperShell();
        };
        document.getElementById("dlc-sync-btn").onclick = async () => {
          const uVal = document.getElementById("dlc-url").value.trim();
          state.libraryConfig = { ...(state.libraryConfig || {}), bloggerUrl: uVal };
          showToast("Menarik buku dari Blogger...", "info");
          await loadBloggerLibraryFeed(true);
          renderDeveloperShell();
        };

        const openManualBookModal = (existing = null) => {
          let draftCover = existing ? (existing.coverUrl || "") : "";
          openModal(`
            <div class="card-header">
              <h3 class="card-title">${existing ? "✏️ Edit Buku Manual" : "➕ Tambah Buku Manual / PDF"}</h3>
              <button type="button" class="btn btn-xs btn-outline" id="mb-close">✕</button>
            </div>
            <form id="mb-form">
              <div class="form-group"><label class="form-label">Judul Buku *</label><input type="text" class="form-control" id="mb-title" value="${esc(existing ? existing.title : "")}" required /></div>
              <div class="form-row">
                <div class="form-group"><label class="form-label">Penulis / Penerbit</label><input type="text" class="form-control" id="mb-author" value="${esc(existing ? existing.author : "Kemenag RI / MTs")}" /></div>
                <div class="form-group"><label class="form-label">Kategori / Mapel</label><input type="text" class="form-control" id="mb-cat" value="${esc(existing ? existing.category : "Pelajaran MTs")}" /></div>
              </div>
              <div class="form-group">
                <label class="form-label">URL Sampul Buku (atau Upload Gambar Sampul)</label>
                <input type="text" class="form-control" id="mb-cover-url" value="${esc(draftCover)}" placeholder="https://... (opsional)" style="margin-bottom:5px;" />
                <input type="file" accept="image/*" class="form-control" id="mb-cover-file" style="font-size:11.5px;" />
              </div>
              <div class="form-group"><label class="form-label">Link PDF / Google Drive (Opsional)</label><input type="url" class="form-control" id="mb-pdf" value="${esc(existing ? (existing.pdfUrl || "") : "")}" placeholder="https://drive.google.com/..." /></div>
              <div class="form-group"><label class="form-label">Sinopsis Singkat</label><textarea class="form-control" id="mb-syn" rows="2">${esc(existing ? (existing.synopsis || "") : "")}</textarea></div>
              <div class="form-group"><label class="form-label">Isi Bacaan (Teks / HTML, opsional jika sudah ada PDF)</label><textarea class="form-control" id="mb-content" rows="4">${esc(existing ? (existing.contentHtml || "") : "")}</textarea></div>
              <div class="form-row">
                <div class="form-group">
                  <label style="display:flex;align-items:center;gap:6px;font-weight:800;font-size:12.5px;margin-top:18px;cursor:pointer;">
                    <input type="checkbox" id="mb-paid" ${existing && existing.isPaid ? "checked" : ""} /> 💎 Buku Berbayar
                  </label>
                </div>
                <div class="form-group"><label class="form-label">Harga (Rp)</label><input type="number" class="form-control" id="mb-price" value="${existing && existing.price ? existing.price : 15000}" min="0" step="1000" /></div>
              </div>
              <button type="submit" class="btn btn-success btn-block">💾 Simpan Buku</button>
            </form>
          `);
          document.getElementById("mb-close").onclick = closeModal;
          document.getElementById("mb-cover-file").onchange = async (ev) => {
            const f = ev.target.files && ev.target.files[0];
            if (!f || !window.KelasKitaUtil) return;
            draftCover = await window.KelasKitaUtil.compressPaymentImage(f, 420, 0.75);
            document.getElementById("mb-cover-url").value = draftCover;
            showToast("Sampul buku dikompres & siap disimpan!", "success");
          };
          document.getElementById("mb-form").onsubmit = async (ev) => {
            ev.preventDefault();
            await DB.saveManualLibraryBook({
              id: existing ? existing.id : null,
              title: document.getElementById("mb-title").value,
              author: document.getElementById("mb-author").value,
              category: document.getElementById("mb-cat").value,
              coverUrl: document.getElementById("mb-cover-url").value,
              pdfUrl: document.getElementById("mb-pdf").value,
              synopsis: document.getElementById("mb-syn").value,
              contentHtml: document.getElementById("mb-content").value,
              isPaid: document.getElementById("mb-paid").checked,
              price: document.getElementById("mb-price").value
            });
            closeModal();
            showToast("Buku perpustakaan berhasil disimpan!", "success");
          };
        };

        document.getElementById("btn-dev-add-book").onclick = () => openManualBookModal(null);
        dBody.querySelectorAll("[data-lib-read]").forEach((b) => {
          b.onclick = () => {
            const bk = allBooks.find((x) => x.id === b.dataset.libRead);
            if (bk) openBookDetailOrReaderModal(bk, container, () => renderDeveloperShell());
          };
        });
        dBody.querySelectorAll("[data-lib-edit]").forEach((b) => {
          b.onclick = () => { const bk = state.manualLibraryBooks.find((x) => x.id === b.dataset.libEdit); if (bk) openManualBookModal(bk); };
        });
        dBody.querySelectorAll("[data-lib-del]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus buku manual ini?", async () => { await DB.deleteManualLibraryBook(b.dataset.libDel); showToast("Buku dihapus."); }, "Hapus Buku");
        });
        dBody.querySelectorAll("[data-lib-price]").forEach((b) => {
          b.onclick = () => {
            const bk = allBooks.find((x) => x.id === b.dataset.libPrice);
            if (!bk) return;
            openModal(`
              <div class="card-header">
                <h3 class="card-title">💰 Status Gratis / Berbayar Buku</h3>
                <button type="button" class="btn btn-xs btn-outline" id="lp-close">✕</button>
              </div>
              <div style="font-weight:800;font-size:13px;margin-bottom:10px;">📚 ${esc(bk.title)}</div>
              <form id="lp-form">
                <div class="form-group">
                  <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:13px;cursor:pointer;">
                    <input type="checkbox" id="lp-paid" ${bk.isPaid ? "checked" : ""} /> 💎 Jadikan Buku Berbayar (Hilangkan centang = GRATIS)
                  </label>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label">Harga Buku / Sewa (Rp)</label>
                    <input type="number" class="form-control" id="lp-price" value="${bk.price || 5000}" min="0" step="1000" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Masa Sewa (Hari · 0 = Selamanya)</label>
                    <input type="number" class="form-control" id="lp-rent" value="${bk.rentDays || 0}" min="0" max="9999" />
                  </div>
                </div>
                <div style="font-size:11px;color:var(--text-muted);margin:-4px 0 10px;">Contoh: isi Harga <b>5000</b> &amp; Masa Sewa <b>2</b> untuk sewa Rp 5.000 / 2 Hari. Isi 0 jika sekali beli selamanya.</div>
                <button type="submit" class="btn btn-warning btn-block">💾 Terapkan Status Buku</button>
              </form>
            `);
            document.getElementById("lp-close").onclick = closeModal;
            document.getElementById("lp-form").onsubmit = async (ev) => {
              ev.preventDefault();
              const isPaid = document.getElementById("lp-paid").checked;
              const price = isPaid ? Math.max(1000, Number(document.getElementById("lp-price").value) || 5000) : 0;
              const rentDays = isPaid ? (parseInt(document.getElementById("lp-rent").value, 10) || 0) : 0;
              const curOv = { ...(lCfg.paidOverrides || {}) };
              curOv[bk.id] = { isPaid, price, rentDays };
              const saved = await DB.saveLibraryConfig({ paidOverrides: curOv });
              state.libraryConfig = saved;
              if (bk.source === "manual") {
                await DB.updateDoc("library_books", bk.id, { isPaid, price, rentDays });
              }
              closeModal();
              showToast(`Buku "${bk.title}" diatur menjadi ${isPaid ? (rentDays > 0 ? `Sewa ${formatRupiah(price)} / ${rentDays} Hari` : `Berbayar ${formatRupiah(price)}`) : "GRATIS"}!`, "success");
              renderDeveloperShell();
            };
          };
        });
        dBody.querySelectorAll("[data-lib-unlock]").forEach((b) => {
          b.onclick = () => {
            const bk = allBooks.find((x) => x.id === b.dataset.libUnlock);
            if (!bk) return;
            openModal(`
              <div class="card-header">
                <h3 class="card-title">🔓 Buka Akses Buku untuk Pengguna</h3>
                <button type="button" class="btn btn-xs btn-outline" id="lu-close">✕</button>
              </div>
              <div style="font-size:12px;margin-bottom:8px;">Pilih Guru/Siswa untuk membuka akses buku <b>${esc(bk.title)}</b>:</div>
              ${state.users.map((u) => {
                const already = (state.libraryUnlocks || []).some((x) => x.userId === u.id && x.bookId === bk.id);
                return `
                  <div class="track-row">
                    <div>
                      <div class="track-name">${u.role === "guru" ? "👨‍🏫" : "🎒"} ${esc(u.namaLengkap)} ${already ? `<span class="pill pill-green">✓ Terbuka</span>` : ""}</div>
                      <div class="track-sub">${u.role === "guru" ? "NISP " + esc(u.nisp) : "NISN " + esc(u.nisn) + " · " + esc(u.kelas)}</div>
                    </div>
                    ${already
                      ? `<button type="button" class="btn btn-xs btn-danger" data-lu-rev="${esc(u.id + "__" + bk.id)}">Kunci</button>`
                      : `<button type="button" class="btn btn-xs btn-success" data-lu-add="${esc(u.id)}">🔓 Buka</button>`}
                  </div>
                `;
              }).join("")}
            `);
            document.getElementById("lu-close").onclick = closeModal;
            modalSheet.querySelectorAll("[data-lu-add]").forEach((btn) => {
              btn.onclick = async () => {
                await DB.unlockBookForUser(btn.dataset.luAdd, bk.id, bk.title, bk.rentDays || 0);
                showToast(`Akses buku dibuka${bk.rentDays > 0 ? ` (${bk.rentDays} hari)` : ""}!`, "success");
                closeModal();
              };
            });
            modalSheet.querySelectorAll("[data-lu-rev]").forEach((btn) => {
              btn.onclick = async () => {
                await DB.deleteDoc("library_unlocks", btn.dataset.luRev);
                showToast("Akses buku dikunci kembali.");
                closeModal();
              };
            });
          };
        });

      // ===== SUB-TAB 2: SUPER ADMIN MAPEL (TAMBAH, EDIT, HAPUS) =====
      } else if (dSub === "subjects") {
        dBody.innerHTML = `
          <div class="card">
            <div class="card-header">
              <h4 class="card-title">📘 Semua Mata Pelajaran (${state.subjects.length})</h4>
              <button type="button" class="btn btn-xs btn-success" id="dev-add-subj">+ Tambah Mapel</button>
            </div>
            ${state.subjects.map((s) => `
              <div class="track-row">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="width:28px;height:28px;border-radius:8px;background:${esc(s.color || "#2563EB")};color:#fff;display:inline-flex;align-items:center;justify-content:center;">${esc(s.icon || "📘")}</span>
                  <div><div class="track-name">${esc(s.name)}</div><div class="track-sub">ID: ${esc(s.id)}</div></div>
                </div>
                <div style="display:flex;gap:5px;">
                  <button type="button" class="btn btn-xs btn-soft" data-dev-ed-sub="${s.id}">✏️</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-del-sub="${s.id}">🗑️</button>
                </div>
              </div>
            `).join("") || `<div class="empty-state">Belum ada mata pelajaran.</div>`}
          </div>
        `;
        document.getElementById("dev-add-subj").onclick = () => {
          openModal(`
            <div class="card-header"><h3 class="card-title">➕ Tambah Mata Pelajaran</h3><button type="button" class="btn btn-xs btn-outline" id="das-close">✕</button></div>
            <form id="das-form">
              <div class="form-group"><label class="form-label">Nama Mapel *</label><input type="text" class="form-control" id="das-name" required /></div>
              <div class="form-row">
                <div class="form-group"><label class="form-label">Ikon</label><input type="text" class="form-control" id="das-icon" value="📘" maxlength="4" /></div>
                <div class="form-group"><label class="form-label">Warna</label><input type="color" class="form-control" id="das-color" value="#2563EB" style="height:38px;padding:3px;" /></div>
              </div>
              <button type="submit" class="btn btn-primary btn-block">💾 Tambah Mapel</button>
            </form>
          `);
          document.getElementById("das-close").onclick = closeModal;
          document.getElementById("das-form").onsubmit = async (ev) => {
            ev.preventDefault();
            await DB.addDoc("subjects", {
              name: document.getElementById("das-name").value.trim(),
              icon: document.getElementById("das-icon").value.trim() || "📘",
              color: document.getElementById("das-color").value,
              createdBy: "developer"
            });
            closeModal();
            showToast("Mapel baru ditambahkan!", "success");
          };
        };
        dBody.querySelectorAll("[data-dev-ed-sub]").forEach((b) => {
          b.onclick = () => { const s = state.subjects.find((x) => x.id === b.dataset.devEdSub); if (s) openEditSubjectModal(s); };
        });
        dBody.querySelectorAll("[data-dev-del-sub]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus mata pelajaran ini?", async () => { await DB.deleteSubject(b.dataset.devDelSub); showToast("Mapel dihapus."); }, "Hapus Mapel");
        });

      // ===== SUB-TAB 3: SUPER ADMIN MATERI & SOAL (EDIT & HAPUS SEMUA) =====
      } else if (dSub === "content") {
        dBody.innerHTML = `
          <div class="card">
            <div class="card-header">
              <h4 class="card-title">📖 Semua Materi (${state.materials.length})</h4>
              <button type="button" class="btn btn-xs btn-primary" id="dev-data-kop">🏫 Kop Sekolah</button>
            </div>
            ${state.materials.map((m) => `
              <div class="track-row">
                <div style="flex:1;min-width:0;">
                  <div class="track-name">${esc(m.title)}</div>
                  <div class="track-sub">${esc(m.subjectName)} · Kelas ${esc(m.targetClass)} · ${esc(m.teacherName)} · ${m.status === "sent" ? "Terkirim" : "Draft"}</div>
                </div>
                <div style="display:flex;gap:5px;">
                  <button type="button" class="btn btn-xs btn-soft" data-dev-ed-mat="${m.id}">✏️</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-del-mat="${m.id}">🗑️</button>
                </div>
              </div>
            `).join("") || `<div class="empty-state">Belum ada materi.</div>`}
          </div>
          <div class="card">
            <h4 class="card-title" style="margin-bottom:8px;">📝 Semua Paket Soal (${state.quizzes.length})</h4>
            ${state.quizzes.map((q) => `
              <div class="track-row">
                <div style="flex:1;min-width:0;">
                  <div class="track-name">${esc(q.title)}</div>
                  <div class="track-sub">${esc(q.subjectName)} · Kelas ${esc(q.targetClass)} · ${(q.questions || []).length} soal · ${q.status === "sent" ? "Terkirim" : "Draft"}</div>
                </div>
                <div style="display:flex;gap:5px;">
                  <button type="button" class="btn btn-xs btn-soft" data-dev-ed-quiz="${q.id}">✏️</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-del-quiz="${q.id}">🗑️</button>
                </div>
              </div>
            `).join("") || `<div class="empty-state">Belum ada soal.</div>`}
          </div>
        `;
        document.getElementById("dev-data-kop").onclick = openSchoolHeaderModal;
        dBody.querySelectorAll("[data-dev-ed-mat]").forEach((b) => {
          b.onclick = () => {
            const m = state.materials.find((x) => x.id === b.dataset.devEdMat);
            if (!m) return;
            openModal(`
              <div class="card-header"><h3 class="card-title">✏️ Edit Materi (Super Admin)</h3><button type="button" class="btn btn-xs btn-outline" id="dem-close">✕</button></div>
              <form id="dem-form">
                <div class="form-group"><label class="form-label">Judul Materi</label><input type="text" class="form-control" id="dem-title" value="${esc(m.title)}" required /></div>
                <div class="form-row">
                  <div class="form-group"><label class="form-label">Mapel</label><input type="text" class="form-control" id="dem-subj" value="${esc(m.subjectName)}" /></div>
                  <div class="form-group"><label class="form-label">Kelas Tujuan</label><input type="text" class="form-control" id="dem-cls" value="${esc(m.targetClass)}" /></div>
                </div>
                <div class="form-group"><label class="form-label">Status</label><select class="form-control" id="dem-st"><option value="sent" ${m.status === "sent" ? "selected" : ""}>Terkirim</option><option value="draft" ${m.status !== "sent" ? "selected" : ""}>Draft</option></select></div>
                <button type="submit" class="btn btn-primary btn-block">💾 Simpan Perubahan</button>
              </form>
            `);
            document.getElementById("dem-close").onclick = closeModal;
            document.getElementById("dem-form").onsubmit = async (ev) => {
              ev.preventDefault();
              await DB.updateDoc("materials", m.id, {
                title: document.getElementById("dem-title").value.trim(),
                subjectName: document.getElementById("dem-subj").value.trim(),
                targetClass: document.getElementById("dem-cls").value.trim().toUpperCase(),
                status: document.getElementById("dem-st").value
              });
              closeModal();
              showToast("Materi diperbarui!", "success");
            };
          };
        });
        dBody.querySelectorAll("[data-dev-ed-quiz]").forEach((b) => {
          b.onclick = () => {
            const q = state.quizzes.find((x) => x.id === b.dataset.devEdQuiz);
            if (!q) return;
            openModal(`
              <div class="card-header"><h3 class="card-title">✏️ Edit Paket Soal (Super Admin)</h3><button type="button" class="btn btn-xs btn-outline" id="deq-close">✕</button></div>
              <form id="deq-form">
                <div class="form-group"><label class="form-label">Judul Soal</label><input type="text" class="form-control" id="deq-title" value="${esc(q.title)}" required /></div>
                <div class="form-row">
                  <div class="form-group"><label class="form-label">Mapel</label><input type="text" class="form-control" id="deq-subj" value="${esc(q.subjectName)}" /></div>
                  <div class="form-group"><label class="form-label">Kelas Tujuan</label><input type="text" class="form-control" id="deq-cls" value="${esc(q.targetClass)}" /></div>
                </div>
                <div class="form-group"><label class="form-label">Status</label><select class="form-control" id="deq-st"><option value="sent" ${q.status === "sent" ? "selected" : ""}>Terkirim</option><option value="draft" ${q.status !== "sent" ? "selected" : ""}>Draft</option></select></div>
                <button type="submit" class="btn btn-primary btn-block">💾 Simpan Perubahan</button>
              </form>
            `);
            document.getElementById("deq-close").onclick = closeModal;
            document.getElementById("deq-form").onsubmit = async (ev) => {
              ev.preventDefault();
              await DB.updateDoc("quizzes", q.id, {
                title: document.getElementById("deq-title").value.trim(),
                subjectName: document.getElementById("deq-subj").value.trim(),
                targetClass: document.getElementById("deq-cls").value.trim().toUpperCase(),
                status: document.getElementById("deq-st").value
              });
              closeModal();
              showToast("Paket soal diperbarui!", "success");
            };
          };
        });
        dBody.querySelectorAll("[data-dev-del-mat]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus materi ini?", async () => { await DB.deleteDoc("materials", b.dataset.devDelMat); showToast("Materi dihapus."); }, "Hapus Materi");
        });
        dBody.querySelectorAll("[data-dev-del-quiz]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus paket soal ini?", async () => { await DB.deleteDoc("quizzes", b.dataset.devDelQuiz); showToast("Soal dihapus."); }, "Hapus Soal");
        });

      // ===== SUB-TAB 4: SUPER ADMIN DATA PELANGGARAN & NILAI SISWA =====
      } else if (dSub === "violations") {
        const allSubs = [...state.quizSubmissions].sort((a, b) => {
          const av = (a.status === "disqualified" || a.status === "late_missed" || (a.violationLogs && a.violationLogs.length)) ? 1 : 0;
          const bv = (b.status === "disqualified" || b.status === "late_missed" || (b.violationLogs && b.violationLogs.length)) ? 1 : 0;
          return (bv - av) || (new Date(b.submittedAt || b.openedAt || 0) - new Date(a.submittedAt || a.openedAt || 0));
        });
        dBody.innerHTML = `
          <div class="card">
            <h4 class="card-title" style="margin-bottom:6px;">🚨 Semua Data Nilai &amp; Pelanggaran Siswa (${allSubs.length})</h4>
            <p style="font-size:11.5px;color:var(--text-muted);margin-top:0;">Edit nilai, ubah status diskualifikasi/telat, bersihkan log pelanggaran anti-curang, atau hapus data pengumpulan.</p>
            ${allSubs.map((s) => {
              const vCnt = Array.isArray(s.violationLogs) ? s.violationLogs.length : 0;
              return `
                <div class="item-card" style="padding:10px;margin-bottom:8px;${vCnt || s.status === "disqualified" || s.status === "late_missed" ? "border-left:4px solid #EF4444;" : ""}">
                  <div class="item-meta">
                    <span class="pill ${s.status === "submitted" ? "pill-green" : "pill-red"}">${esc(s.status)}</span>
                    <span class="pill pill-blue">Nilai: ${s.score !== null && s.score !== undefined ? s.score : "-"}</span>
                    ${vCnt ? `<span class="pill pill-red">🚨 ${vCnt} Pelanggaran</span>` : ""}
                  </div>
                  <div style="font-weight:800;font-size:13px;">🎒 ${esc(s.studentName)} (${esc(s.studentClass)})</div>
                  <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:6px;">${esc(s.quizTitle || s.quizId)} · ${formatDateTime(s.submittedAt || s.openedAt)}</div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-xs btn-primary" data-dev-ed-subm="${s.id}">✏️ Edit Nilai / Status</button>
                    ${vCnt ? `<button type="button" class="btn btn-xs btn-warning" data-dev-clr-vio="${s.id}">🧹 Hapus Pelanggaran</button>` : ""}
                    <button type="button" class="btn btn-xs btn-danger" data-dev-del-subm="${s.id}">🗑️ Hapus</button>
                  </div>
                </div>
              `;
            }).join("") || `<div class="empty-state">Belum ada data nilai / pelanggaran siswa.</div>`}
          </div>
        `;
        dBody.querySelectorAll("[data-dev-ed-subm]").forEach((b) => {
          b.onclick = () => {
            const s = state.quizSubmissions.find((x) => x.id === b.dataset.devEdSubm);
            if (!s) return;
            openModal(`
              <div class="card-header"><h3 class="card-title">✏️ Edit Nilai &amp; Status Pengumpulan</h3><button type="button" class="btn btn-xs btn-outline" id="desm-close">✕</button></div>
              <div style="font-size:12px;margin-bottom:8px;"><b>${esc(s.studentName)}</b> (${esc(s.studentClass)}) — ${esc(s.quizTitle)}</div>
              <form id="desm-form">
                <div class="form-row">
                  <div class="form-group"><label class="form-label">Nilai (0 - 100)</label><input type="number" class="form-control" id="desm-score" value="${s.score !== null && s.score !== undefined ? s.score : 0}" min="0" max="100" /></div>
                  <div class="form-group"><label class="form-label">Status</label>
                    <select class="form-control" id="desm-status">
                      <option value="submitted" ${s.status === "submitted" ? "selected" : ""}>submitted (Selesai)</option>
                      <option value="in_progress" ${s.status === "in_progress" ? "selected" : ""}>in_progress (Mengerjakan)</option>
                      <option value="late_missed" ${s.status === "late_missed" ? "selected" : ""}>late_missed (Terlambat)</option>
                      <option value="disqualified" ${s.status === "disqualified" ? "selected" : ""}>disqualified (Diskualifikasi)</option>
                    </select>
                  </div>
                </div>
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;margin-bottom:10px;cursor:pointer;">
                  <input type="checkbox" id="desm-clear-vio" /> 🧹 Sekaligus bersihkan log pelanggaran &amp; peringatan merah
                </label>
                <button type="submit" class="btn btn-primary btn-block">💾 Simpan Perubahan</button>
              </form>
            `);
            document.getElementById("desm-close").onclick = closeModal;
            document.getElementById("desm-form").onsubmit = async (ev) => {
              ev.preventDefault();
              const patch = {
                score: Math.max(0, Math.min(100, Number(document.getElementById("desm-score").value) || 0)),
                status: document.getElementById("desm-status").value
              };
              if (document.getElementById("desm-clear-vio").checked) {
                patch.violationLogs = [];
                patch.warningIssued = false;
                patch.warningMessage = "";
                patch.disqualifyCount = 0;
              }
              await DB.updateDoc("quiz_submissions", s.id, patch);
              closeModal();
              showToast("Data nilai & pelanggaran diperbarui!", "success");
            };
          };
        });
        dBody.querySelectorAll("[data-dev-clr-vio]").forEach((b) => {
          b.onclick = async () => {
            await DB.updateDoc("quiz_submissions", b.dataset.devClrVio, { violationLogs: [], warningIssued: false, warningMessage: "", disqualifyCount: 0 });
            showToast("Log pelanggaran siswa dibersihkan!", "success");
          };
        });
        dBody.querySelectorAll("[data-dev-del-subm]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus permanen data pengumpulan & nilai ini?", async () => {
            try {
              const sid = b.dataset.devDelSubm;
              const subObj = (state.quizSubmissions || []).find((x) => x.id === sid);
              if (subObj) markQuizDismissedInMemory(subObj.quizId, subObj.studentId);
              await DB.deleteActivityLog("quiz_submission", sid, subObj || null);
              state.quizSubmissions = (state.quizSubmissions || []).filter((x) => x.id !== sid);
              render();
              showToast("Data pengumpulan & nilai dihapus permanen.", "success");
            } catch (err) {
              showToast(err.message || "Gagal menghapus data nilai.", "error");
            }
          }, "Hapus Nilai");
        });

      // ===== SUB-TAB 5: SUPER ADMIN NOTIFIKASI (TAMBAH BROADCAST, EDIT, HAPUS) =====
      } else if (dSub === "notifs") {
        const allNotifs = [...state.notifications].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        dBody.innerHTML = `
          <div class="card">
            <div class="card-header">
              <h4 class="card-title">🔔 Semua Notifikasi (${allNotifs.length})</h4>
              <button type="button" class="btn btn-xs btn-success" id="dev-add-notif">+ Kirim Notif</button>
            </div>
            ${allNotifs.slice(0, 40).map((n) => `
              <div class="item-card" style="padding:9px;margin-bottom:7px;">
                <div class="item-meta">
                  <span class="pill pill-blue">${esc(n.type || "info")}</span>
                  <span style="font-size:10.5px;color:var(--text-muted);">Target: ${esc(n.targetClass || n.targetUserId || "Semua")} · ${formatDateTime(n.createdAt)}</span>
                </div>
                <div style="font-weight:800;font-size:12.5px;">${esc(n.title)}</div>
                <div style="font-size:11.5px;color:#334155;margin-bottom:6px;">${esc(n.body)}</div>
                <div style="display:flex;gap:5px;">
                  <button type="button" class="btn btn-xs btn-soft" data-dev-ed-nt="${n.id}">✏️ Edit</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-del-nt="${n.id}">🗑️ Hapus</button>
                </div>
              </div>
            `).join("") || `<div class="empty-state">Belum ada notifikasi.</div>`}
          </div>
        `;
        const openNotifFormModal = (existing = null) => {
          openModal(`
            <div class="card-header"><h3 class="card-title">${existing ? "✏️ Edit Notifikasi" : "📢 Kirim Notifikasi Baru"}</h3><button type="button" class="btn btn-xs btn-outline" id="dn-close">✕</button></div>
            <form id="dn-form">
              <div class="form-group"><label class="form-label">Judul Notifikasi *</label><input type="text" class="form-control" id="dn-title" value="${esc(existing ? existing.title : "")}" required /></div>
              <div class="form-group"><label class="form-label">Isi Pesan *</label><textarea class="form-control" id="dn-body" rows="3" required>${esc(existing ? existing.body : "")}</textarea></div>
              ${!existing ? `
                <div class="form-row">
                  <div class="form-group"><label class="form-label">Target Kelas (misal 7A, kosongkan jika ke user)</label><input type="text" class="form-control" id="dn-cls" placeholder="Contoh: 7A" /></div>
                  <div class="form-group"><label class="form-label">Atau Target User / ROLE_GURU</label>
                    <select class="form-control" id="dn-uid">
                      <option value="ROLE_GURU">👨‍🏫 Semua Guru (ROLE_GURU)</option>
                      ${state.users.map((u) => `<option value="${esc(u.id)}">${u.role === "guru" ? "👨‍🏫" : "🎒"} ${esc(u.namaLengkap)}</option>`).join("")}
                    </select>
                  </div>
                </div>
              ` : ""}
              <button type="submit" class="btn btn-primary btn-block">${existing ? "💾 Simpan Perubahan" : "📤 Kirim Notifikasi"}</button>
            </form>
          `);
          document.getElementById("dn-close").onclick = closeModal;
          document.getElementById("dn-form").onsubmit = async (ev) => {
            ev.preventDefault();
            if (existing) {
              await DB.updateDoc("notifications", existing.id, {
                title: document.getElementById("dn-title").value.trim(),
                body: document.getElementById("dn-body").value.trim()
              });
              showToast("Notifikasi diperbarui!", "success");
            } else {
              const cls = document.getElementById("dn-cls").value.trim().toUpperCase();
              const uid = document.getElementById("dn-uid").value;
              await DB.sendClassNotification({
                targetClass: cls || null,
                targetUserId: cls ? null : uid,
                type: "pro_status",
                title: document.getElementById("dn-title").value.trim(),
                body: document.getElementById("dn-body").value.trim(),
                refId: "",
                senderName: "Developer KelasKita"
              });
              showToast("Notifikasi berhasil dikirim!", "success");
            }
            closeModal();
          };
        };
        document.getElementById("dev-add-notif").onclick = () => openNotifFormModal(null);
        dBody.querySelectorAll("[data-dev-ed-nt]").forEach((b) => {
          b.onclick = () => { const n = state.notifications.find((x) => x.id === b.dataset.devEdNt); if (n) openNotifFormModal(n); };
        });
        dBody.querySelectorAll("[data-dev-del-nt]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus notifikasi ini?", async () => { await DB.deleteDoc("notifications", b.dataset.devDelNt); showToast("Notifikasi dihapus."); }, "Hapus Notifikasi");
        });

      // ===== SUB-TAB 6: SUPER ADMIN AKTIVITAS TERBARU, LOG BACA & RIWAYAT BAYAR =====
      } else {
        const allActivities = buildRecentActivityEvents(null, null);
        dBody.innerHTML = `
          <div class="card">
            <div class="card-header">
              <div>
                <h4 class="card-title">📡 Semua Aktivitas Siswa Terbaru (${allActivities.length})</h4>
                <div style="font-size:11px;color:var(--text-muted);">Tambah, klik untuk detail/edit, atau hapus permanen log baca materi &amp; pengerjaan soal.</div>
              </div>
              <button type="button" class="btn btn-xs btn-success" id="dev-add-act-btn">➕ Tambah</button>
            </div>
            ${allActivities.slice(0, 40).map((e) => `
              <div class="track-row activity-clickable" data-dev-act-kind="${esc(e.kind)}" data-dev-act-id="${esc(e.id)}">
                <div style="flex:1;min-width:0;">
                  <div class="track-name">${e.icon} ${esc(e.title)}</div>
                  <div class="track-sub">${esc(e.sub)}</div>
                </div>
                <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
                  ${e.badge}
                  <button type="button" class="btn btn-xs btn-soft" data-dev-ed-act-kind="${esc(e.kind)}" data-dev-ed-act-id="${esc(e.id)}" title="Edit Aktivitas">✏️</button>
                  <button type="button" class="btn btn-xs btn-danger" data-dev-del-act-kind="${esc(e.kind)}" data-dev-del-act-id="${esc(e.id)}" title="Hapus Permanen">🗑️</button>
                </div>
              </div>
            `).join("") || `<div class="empty-state">Belum ada aktivitas siswa.</div>`}
          </div>
          <div class="card">
            <h4 class="card-title" style="margin-bottom:8px;">💰 Semua Data Pembayaran (${state.payments.length})</h4>
            ${state.payments.slice(0, 30).map((p) => `
              <div class="track-row">
                <div style="flex:1;min-width:0;">
                  <div class="track-name">${esc(p.guruName || p.userId)} · <b>${formatRupiah(p.totalPay || p.amount)}</b></div>
                  <div class="track-sub">${esc(p.itemName)} · Status: <b>${esc(p.status)}</b></div>
                </div>
                <button type="button" class="btn btn-xs btn-danger" data-dev-del-pay="${p.id}">🗑️</button>
              </div>
            `).join("") || `<div class="empty-state">Belum ada data pembayaran.</div>`}
          </div>
        `;
        const addActBtn = document.getElementById("dev-add-act-btn");
        if (addActBtn) addActBtn.onclick = () => openDevActivityFormModal(null);
        dBody.querySelectorAll("[data-dev-act-id]").forEach((row) => {
          row.onclick = (ev) => {
            if (ev.target && ev.target.closest && ev.target.closest("button")) return;
            openActivityDetailModal(row.dataset.devActKind, row.dataset.devActId);
          };
        });
        dBody.querySelectorAll("[data-dev-ed-act-id]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            const k = b.dataset.devEdActKind;
            const id = b.dataset.devEdActId;
            const item = k === "material_log"
              ? (state.materialLogs || []).find((x) => x.id === id)
              : (state.quizSubmissions || []).find((x) => x.id === id);
            if (item) openDevActivityFormModal({ kind: k, item });
          };
        });
        dBody.querySelectorAll("[data-dev-del-act-id]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            const k = b.dataset.devDelActKind;
            const id = b.dataset.devDelActId;
            showConfirmModal("Hapus permanen data aktivitas ini?", async () => {
              try {
                const subObj = k === "quiz_submission" ? (state.quizSubmissions || []).find((x) => x.id === id) : null;
                if (subObj) markQuizDismissedInMemory(subObj.quizId, subObj.studentId);
                await DB.deleteActivityLog(k, id, subObj || null);
                if (k === "material_log") state.materialLogs = (state.materialLogs || []).filter((x) => x.id !== id);
                else state.quizSubmissions = (state.quizSubmissions || []).filter((x) => x.id !== id);
                render();
                showToast("Aktivitas dihapus permanen.", "success");
              } catch (err) {
                showToast(err.message || "Gagal menghapus aktivitas.", "error");
              }
            }, "Hapus Permanen");
          };
        });
        dBody.querySelectorAll("[data-dev-del-pay]").forEach((b) => {
          b.onclick = () => showConfirmModal("Hapus catatan pembayaran ini?", async () => { await DB.deleteDoc("payments", b.dataset.devDelPay); showToast("Catatan pembayaran dihapus."); }, "Hapus Pembayaran");
        });
      }
    } else if (state.devTab === "ai_theme") {
      const aiCfg = state.aiProConfig || { enabled: false, apiKey: "", priceAi: 100000, priceNotif: 75000, bundleDiscountPct: 60, paymentInfo: "" };
      const pr = calcProPricing(aiCfg);
      const th = state.appThemes || {
        guru: { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: "KelasKita Guru", welcomeBanner: "" },
        siswa: { primary: "#059669", primaryDark: "#065F46", appTitle: "KelasKita Siswa", welcomeBanner: "" },
        developer: { primary: "#334155", primaryDark: "#0F172A", appTitle: "KelasKita Developer", welcomeBanner: "" }
      };

      const renderThemeEditor = (roleKey, label) => {
        const cur = th[roleKey] || { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: label, welcomeBanner: "" };
        return `
          <div class="question-box" style="margin-bottom:10px;">
            <div style="font-weight:800;font-size:13px;margin-bottom:6px;">🎨 ${label}</div>
            <div class="theme-swatch-row">
              ${THEME_PRESETS.map((p) => `
                <button type="button" class="theme-swatch ${cur.primary === p.primary ? "active" : ""}"
                  style="background:${p.primary};" title="${p.name}"
                  data-pick-theme="${roleKey}" data-p="${p.primary}" data-d="${p.dark}"></button>
              `).join("")}
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Warna Utama</label>
                <input type="color" class="form-control" id="th-${roleKey}-p" value="${esc(cur.primary)}" style="height:38px;padding:3px;" />
              </div>
              <div class="form-group">
                <label class="form-label">Warna Gelap Header</label>
                <input type="color" class="form-control" id="th-${roleKey}-d" value="${esc(cur.primaryDark)}" style="height:38px;padding:3px;" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Judul Tampilan Aplikasi</label>
              <input type="text" class="form-control" id="th-${roleKey}-title" value="${esc(cur.appTitle || label)}" />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">Teks Pengumuman di Layar Login (Opsional)</label>
              <input type="text" class="form-control" id="th-${roleKey}-banner" value="${esc(cur.welcomeBanner || "")}" placeholder="Contoh: Selamat datang di Semester Genap!" />
            </div>
          </div>
        `;
      };

      const allGurusProView = state.users
        .filter((u) => u.role === "guru" && (u.isPro || u.proRequested || u.proStartedAt || u.proStatus))
        .sort((a, b) => (isGuruProActive(b) ? 1 : 0) - (isGuruProActive(a) ? 1 : 0) || new Date(b.proStartedAt || b.proRequestedAt || 0) - new Date(a.proStartedAt || a.proRequestedAt || 0));

      container.innerHTML = `
        <div class="card">
          <h4 class="card-title" style="margin-bottom:6px;">✨ Pengaturan PRO Guru (AI Chat/TTS, Notif &amp; Bundel Diskon 35%)</h4>
          <p style="font-size:12px;color:var(--text-muted);margin-top:0;">
            API Key Global tetap tersedia sebagai cadangan utama. Tiap guru juga bisa diberi <b>API Key sendiri</b> di kartu pelanggan PRO di bawah agar kuota gratis tidak cepat habis.
          </p>
          <form id="dev-ai-form">
            <div class="form-group">
              <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="dai-enabled" ${aiCfg.enabled ? "checked" : ""} /> Aktifkan Fitur PRO (AI &amp; Notifikasi Siswa) di Aplikasi Guru
              </label>
            </div>
            <div class="form-group">
              <label class="form-label">🌐 Gemini API Key Global (Cadangan Semua Guru)</label>
              ${renderPasswordFieldHtml({ id: "dai-key", value: aiCfg.apiKey || "", placeholder: "Tempel Gemini API Key Global (AIza...)" })}
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">Harga Paket PRO AI (Rp)</label>
                <input type="number" class="form-control" id="dai-price-ai" value="${pr.priceAi}" min="0" step="1000" />
              </div>
              <div class="form-group">
                <label class="form-label">Harga PRO Notifikasi (Rp)</label>
                <input type="number" class="form-control" id="dai-price-notif" value="${pr.priceNotif}" min="0" step="1000" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Diskon Paket Bundel (AI + Notif) dalam %</label>
              <input type="number" class="form-control" id="dai-disc" value="${pr.discPct}" min="0" max="95" />
              <div style="font-size:11.5px;color:var(--emerald);font-weight:700;margin-top:4px;">
                💡 Simulasi Harga Bundel: (${formatRupiah(pr.priceAi)} + ${formatRupiah(pr.priceNotif)}) − Diskon ${pr.discPct}% = <b>${formatRupiah(pr.bundlePrice)}</b> (Hemat ${formatRupiah(pr.savedAmount)})
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Info Pembayaran / Catatan Tambahan</label>
              <textarea class="form-control" id="dai-pay" placeholder="Catatan tambahan untuk guru">${esc(aiCfg.paymentInfo || "")}</textarea>
            </div>

            <!-- PEMBAYARAN LANGSUNG: BCA + GOPAY + OVO + DANA (+ QRIS OPSIONAL, 0% ADMIN) -->
            <div style="border:1.5px solid #10B981;background:#ECFDF5;border-radius:12px;padding:10px 12px;margin-bottom:12px;">
              <div style="font-weight:900;font-size:13px;color:#065F46;margin-bottom:6px;">🏦 Rekening Pembayaran Developer (BCA, GoPay, OVO, DANA · 0% Admin)</div>

              <div class="form-row">
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">🏦 Nama Bank</label>
                  <input type="text" class="form-control" id="dai-bank-name" value="${esc(aiCfg.bankName || "BCA")}" placeholder="BCA" />
                </div>
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">Nomor Rekening BCA</label>
                  <input type="text" class="form-control" id="dai-bank-num" value="${esc(aiCfg.bankAccountNumber || "0941487423")}" placeholder="0941487423" />
                </div>
              </div>
              <div class="form-row">
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">Atas Nama Rekening / E-Wallet</label>
                  <input type="text" class="form-control" id="dai-bank-holder" value="${esc(aiCfg.bankAccountHolder || "Hendro Atmoko")}" placeholder="Hendro Atmoko" />
                </div>
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">💬 No. WhatsApp Konfirmasi</label>
                  <input type="text" class="form-control" id="dai-wa-num" value="${esc(aiCfg.waNumber || "085725157969")}" placeholder="085725157969" />
                </div>
              </div>
              <div class="form-row">
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">💚 Nomor HP GoPay</label>
                  <input type="text" class="form-control" id="dai-gopay-num" value="${esc(aiCfg.gopayNumber || "085725157969")}" placeholder="085725157969" />
                </div>
                <div class="form-group" style="margin-bottom:8px;">
                  <label class="form-label" style="font-size:11.5px;">💜 Nomor HP OVO</label>
                  <input type="text" class="form-control" id="dai-ovo-num" value="${esc(aiCfg.ovoNumber || "085725157969")}" placeholder="085725157969" />
                </div>
              </div>
              <div class="form-group" style="margin-bottom:8px;">
                <label class="form-label" style="font-size:11.5px;">💙 Nomor HP DANA</label>
                <input type="text" class="form-control" id="dai-dana-num" value="${esc(aiCfg.danaNumber || "085725157969")}" placeholder="085725157969" />
              </div>

              <div class="form-group" style="margin-bottom:8px;">
                <label class="form-label" style="font-size:11.5px;">📱 Gambar QRIS (Opsional — jika nanti punya QRIS GoPay Merchant)</label>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  <input type="file" accept="image/*" class="form-control" id="dai-qris-file" style="flex:1;font-size:11.5px;" />
                  ${aiCfg.qrisImageUrl ? `<button type="button" class="btn btn-xs btn-danger" id="btn-clear-qris">🗑️ Hapus</button>` : ""}
                </div>
                <div id="dai-qris-preview" style="margin-top:6px;text-align:center;">
                  ${aiCfg.qrisImageUrl ? `<img src="${esc(aiCfg.qrisImageUrl)}" alt="QRIS" style="max-width:160px;border-radius:10px;border:1.5px solid #10B981;" />` : ""}
                </div>
              </div>

              <div class="form-row">
                <div class="form-group" style="margin-bottom:4px;">
                  <label class="form-label" style="font-size:11.5px;">Masa Aktif Default PRO AI (Hari)</label>
                  <input type="number" class="form-control" id="dai-def-ai-days" value="${Number(aiCfg.defaultAiDays || aiCfg.tripayDefaultAiDays) || 30}" min="1" max="9999" />
                </div>
                <div class="form-group" style="margin-bottom:4px;">
                  <label class="form-label" style="font-size:11.5px;">Masa Aktif Default PRO Notif (Hari)</label>
                  <input type="number" class="form-control" id="dai-def-notif-days" value="${Number(aiCfg.defaultNotifDays || aiCfg.tripayDefaultNotifDays) || 30}" min="1" max="9999" />
                </div>
              </div>
              <div style="font-size:11px;color:#047857;">💡 Isi <b>9999</b> jika ingin aktif <b>Selamanya</b> saat Anda klik "✅ Terima &amp; Aktifkan".</div>
            </div>

            <!-- PEMBAYARAN OTOMATIS QRIS TRIPAY (MEDIA KEMASAN CLOUDFLARE WORKER) -->
            <div style="border:1.5px solid #2563EB;background:#EFF6FF;border-radius:12px;padding:10px 12px;margin-bottom:12px;">
              <div style="font-weight:900;font-size:13px;color:#1E3A8A;margin-bottom:6px;">⚡ Pembayaran QRIS Otomatis Tripay (Media Kemasan)</div>
              <div class="form-group" style="margin-bottom:8px;">
                <label style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:12.5px;cursor:pointer;">
                  <input type="checkbox" id="dai-tripay-enabled" ${aiCfg.tripayEnabled ? "checked" : ""} /> Aktifkan Pembayaran QRIS Otomatis via Tripay
                </label>
              </div>
              <div class="form-group" style="margin-bottom:8px;">
                <label class="form-label" style="font-size:11.5px;">🌐 URL Cloudflare Worker Tripay</label>
                <div style="display:flex;gap:6px;">
                  <input type="url" class="form-control" id="dai-tripay-url" value="${esc(aiCfg.tripayWorkerUrl || "https://pay.mediakemasan.web.id")}" placeholder="https://pay.mediakemasan.web.id" />
                  <button type="button" class="btn btn-xs btn-primary" id="btn-test-tripay">🔌 Tes</button>
                </div>
                <div id="dai-tripay-test-res" style="font-size:11px;margin-top:4px;"></div>
              </div>
              <div class="form-group" style="margin-bottom:6px;">
                <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;cursor:pointer;">
                  <input type="checkbox" id="dai-tripay-books" ${aiCfg.tripayQrisForBooks !== false ? "checked" : ""} /> 📚 Aktifkan QRIS Tripay untuk Buku Perpustakaan (Selaras Merchant Media Kemasan)
                </label>
              </div>
              <div class="form-group" style="margin-bottom:6px;">
                <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;cursor:pointer;">
                  <input type="checkbox" id="dai-tripay-pro" ${aiCfg.tripayQrisForPro ? "checked" : ""} /> 👑 Aktifkan QRIS Tripay untuk Paket Layanan PRO
                </label>
              </div>
              <div style="font-size:11px;color:#1E40AF;background:#DBEAFE;padding:7px 9px;border-radius:8px;line-height:1.45;">
                🛡️ <b>Catatan Kebijakan Tripay:</b> Merchant Tripay Anda disetujui untuk situs <b>Media Kemasan</b>. Penggunaan QRIS untuk <b>Sewa/Beli Buku</b> 100% selaras katalog web. Jika mengaktifkan untuk Paket PRO, pastikan deskripsi paket digital tersebut juga tercantum wajar di website Media Kemasan agar aman dari audit merchant.
              </div>
            </div>

            <button type="submit" class="btn btn-warning btn-block">💾 Simpan Pengaturan PRO, Rekening &amp; Tripay</button>
          </form>
        </div>

        ${(() => {
          const pool = [...(state.apiKeyPool || [])].sort((a, b) => (a.status === "available" ? -1 : 1) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
          const availList = pool.filter((k) => k.status === "available");
          const usedList = pool.filter((k) => k.status !== "available");
          const maskKey = (k) => {
            const s = String(k || "");
            if (s.length <= 12) return s;
            return s.slice(0, 8) + "••••••••" + s.slice(-4);
          };
          return `
            <div class="card">
              <div class="card-header">
                <div>
                  <h4 class="card-title">🔑 Gudang Stok API Key Gemini AI</h4>
                  <div style="font-size:11.5px;color:var(--text-muted);">
                    Otomatis dibagikan 1 per 1 ke setiap guru yang membeli PRO AI via Tripay agar kuota gratis tidak saling berebut!
                  </div>
                </div>
                <span class="pill ${availList.length > 0 ? "pill-green" : "pill-red"}">Tersedia: ${availList.length} / ${pool.length}</span>
              </div>

              <form id="dev-add-keystock-form" style="margin-bottom:10px;">
                <div class="form-group" style="margin-bottom:6px;">
                  <label class="form-label" style="font-size:12px;">Tambah Stok API Key (Bisa banyak sekaligus — 1 baris = 1 API Key)</label>
                  <textarea class="form-control" id="dks-keys" rows="3" placeholder="AIzaSy... (Baris 1)&#10;AIzaSy... (Baris 2)&#10;AIzaSy... (Baris 3)"></textarea>
                </div>
                <div style="display:flex;gap:6px;">
                  <input type="text" class="form-control" id="dks-label" placeholder="Catatan batch (opsional, misal: Akun Gmail 1-5)" style="flex:1;font-size:12px;" />
                  <button type="submit" class="btn btn-sm btn-primary">+ Simpan Stok</button>
                </div>
              </form>

              <div style="font-size:11.5px;color:#334155;margin-bottom:8px;display:flex;gap:8px;flex-wrap:wrap;">
                <span class="pill pill-green">✅ Tersedia: ${availList.length}</span>
                <span class="pill pill-blue">👨‍🏫 Terpakai: ${usedList.length}</span>
              </div>

              ${pool.length === 0 ? `<div class="empty-state" style="padding:12px;">Belum ada stok API Key. Tempel daftar API Key Gemini di atas untuk mengisi gudang stok.</div>` :
                pool.slice(0, 30).map((k) => {
                  const isAvail = k.status === "available";
                  return `
                    <div class="track-row" style="align-items:center;">
                      <div style="flex:1;min-width:0;">
                        <div class="track-name" style="font-family:monospace;font-size:12px;">
                          ${esc(maskKey(k.apiKey))}
                          <span class="pill ${isAvail ? "pill-green" : "pill-blue"}" style="font-family:inherit;">${isAvail ? "Tersedia" : "Terpakai"}</span>
                        </div>
                        <div class="track-sub">
                          ${isAvail
                            ? `${k.label ? esc(k.label) + " · " : ""}Siap dibagikan otomatis`
                            : `Dipakai oleh: <b>${esc(k.assignedToGuruName || k.assignedToGuruId)}</b> (${formatShortDate(k.assignedAt)})`}
                        </div>
                      </div>
                      <div style="display:flex;gap:4px;flex-shrink:0;">
                        ${!isAvail ? `<button type="button" class="btn btn-xs btn-soft" data-release-key="${k.id}" title="Kembalikan ke stok tersedia">↩️</button>` : ""}
                        <button type="button" class="btn btn-xs btn-danger" data-del-key="${k.id}" title="Hapus API Key">🗑️</button>
                      </div>
                    </div>
                  `;
                }).join("")}
            </div>
          `;
        })()}

        ${(() => {
          const allPays = [...(state.payments || [])].sort((a, b) => {
            const aWait = String(a.status || "").toUpperCase() === "WAITING_CONFIRMATION" ? 1 : 0;
            const bWait = String(b.status || "").toUpperCase() === "WAITING_CONFIRMATION" ? 1 : 0;
            return (bWait - aWait) || (new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
          });
          const waitingPays = allPays.filter((p) => String(p.status || "").toUpperCase() === "WAITING_CONFIRMATION");
          const paidPays = allPays.filter((p) => String(p.status || "").toUpperCase() === "PAID");
          const totalIncome = paidPays.reduce((sum, p) => sum + (Number(p.paidAmount || p.totalPay || p.amount) || 0), 0);
          return `
            <div class="card">
              <div class="card-header">
                <div>
                  <h4 class="card-title">💰 Verifikasi &amp; Riwayat Pembayaran (${allPays.length})</h4>
                  <div style="font-size:11.5px;color:var(--emerald);font-weight:800;">
                    Total Masuk Lunas: ${formatRupiah(totalIncome)} (${paidPays.length} transaksi)
                    ${waitingPays.length ? ` · <span style="color:#D97706;">${waitingPays.length} Menunggu Verifikasi</span>` : ""}
                  </div>
                </div>
              </div>
              ${allPays.length === 0 ? `<div class="empty-state" style="padding:14px;">Belum ada transaksi pembayaran masuk.</div>` :
                allPays.slice(0, 25).map((p) => {
                  const st = String(p.status || "UNPAID").toUpperCase();
                  const isWait = st === "WAITING_CONFIRMATION";
                  const stBadge = st === "PAID"
                    ? `<span class="pill pill-green">✅ LUNAS</span>`
                    : (isWait
                      ? `<span class="pill pill-amber">🟡 MENUNGGU VERIFIKASI</span>`
                      : (st === "UNPAID" ? `<span class="pill pill-amber">⏳ BELUM BAYAR</span>` : `<span class="pill pill-red">✕ ${esc(st)}</span>`));
                  return `
                    <div class="item-card" style="padding:10px;margin-bottom:8px;${isWait ? "border:1.5px solid #F59E0B;background:#FFFBEB;" : ""}">
                      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                        <div style="flex:1;min-width:0;">
                          <div style="font-weight:800;font-size:13px;">${esc(p.guruName || p.guruId)} ${stBadge}</div>
                          <div style="font-size:11.5px;color:#334155;margin-top:2px;">
                            ${esc(p.itemName || p.plan)} · <b>${esc(p.paymentName || p.method)}</b><br/>
                            ${p.senderNote ? `Catatan: <i>${esc(p.senderNote)}</i><br/>` : ""}
                            Ref: ${esc(p.tripayReference || p.merchantRef || p.id)} · ${formatDateTime(p.paidAt || p.createdAt)}
                          </div>
                        </div>
                        <div style="font-weight:900;font-size:14px;color:${st === "PAID" ? "#059669" : "#1D4ED8"};flex-shrink:0;">
                          ${formatRupiah(p.paidAmount || p.totalPay || p.amount)}
                        </div>
                      </div>
                      ${p.proofImage ? `
                        <div style="margin-top:8px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                          <img src="${esc(p.proofImage)}" alt="Bukti Bayar" data-zoom-proof="${esc(p.id)}" style="width:68px;height:68px;object-fit:cover;border-radius:8px;border:1.5px solid #CBD5E1;cursor:pointer;" />
                          <button type="button" class="btn btn-xs btn-soft" data-zoom-proof="${esc(p.id)}">🔍 Lihat Bukti Penuh</button>
                        </div>
                      ` : ""}
                      ${isWait ? `
                        <div class="btn-row" style="margin-top:8px;">
                          <button type="button" class="btn btn-xs btn-success" data-approve-pay="${esc(p.id)}">✅ Terima &amp; Aktifkan PRO</button>
                          <button type="button" class="btn btn-xs btn-danger" data-reject-pay="${esc(p.id)}">✕ Tolak</button>
                        </div>
                      ` : ""}
                    </div>
                  `;
                }).join("")}
            </div>
          `;
        })()}

        <div class="card">
          <div class="card-header">
            <div>
              <h4 class="card-title">👑 Monitoring Pelanggan Guru PRO (${allGurusProView.length})</h4>
              <div style="font-size:11.5px;color:var(--text-muted);">Pantau tanggal mulai, tanggal berakhir, perpanjang, atau hentikan manual kapan saja.</div>
            </div>
            <button type="button" class="btn btn-xs btn-primary" id="btn-pick-guru-pro">+ Aktifkan Guru</button>
          </div>
          ${allGurusProView.length === 0 ? `<div class="empty-state" style="padding:16px;">Belum ada guru yang berlangganan atau mengajukan PRO.</div>` :
            allGurusProView.map((g) => {
              const active = isGuruProActive(g);
              const aiF = getGuruProFeatureInfo(g, "ai");
              const nfF = getGuruProFeatureInfo(g, "notif");
              const badge = active
                ? `<span class="pill pill-green">👑 AKTIF</span>`
                : (g.proRequested
                  ? `<span class="pill pill-amber">📩 Mengajukan ${esc((g.proRequestedPlan || "PRO").toUpperCase())}</span>`
                  : (g.proStatus === "stopped_manual"
                    ? `<span class="pill pill-red">⏹️ Dinonaktifkan</span>`
                    : `<span class="pill pill-gray">⌛ Masa Aktif Habis</span>`));
              return `
                <div class="item-card" style="padding:11px;margin-bottom:8px;">
                  <div class="item-meta">
                    ${badge}
                    <span class="pill ${g.customApiKey ? "pill-green" : "pill-gray"}">${g.customApiKey ? "🔑 API Key Khusus" : "🌐 API Key Global"}</span>
                  </div>
                  <div style="font-weight:800;font-size:13.5px;display:flex;align-items:center;gap:4px;min-width:0;">
                    <span style="flex-shrink:0;">👨‍🏫</span>
                    ${renderGuruNameWithBadges(g, { size: "sm" })}
                    <span style="font-weight:500;color:var(--text-muted);flex-shrink:0;font-size:11.5px;">(${esc(g.nisp)})</span>
                  </div>
                  <div style="font-size:11.5px;color:#334155;margin:6px 0 8px;display:flex;flex-direction:column;gap:4px;">
                    <div style="background:#EFF6FF;padding:5px 8px;border-radius:8px;">
                      ✨ <b>PRO AI:</b> ${aiF.active ? `<span style="color:#059669;font-weight:800;">AKTIF</span> (${esc(aiF.label)}${!aiF.forever && aiF.expiresAt ? ` · s/d ${formatShortDate(aiF.expiresAt)}` : ""})` : `<span style="color:#64748B;">Tidak Aktif</span>`}
                    </div>
                    <div style="background:#F5F3FF;padding:5px 8px;border-radius:8px;">
                      🔔 <b>PRO Notif:</b> ${nfF.active ? `<span style="color:#6D28D9;font-weight:800;">AKTIF</span> (${esc(nfF.label)}${!nfF.forever && nfF.expiresAt ? ` · s/d ${formatShortDate(nfF.expiresAt)}` : ""})` : `<span style="color:#64748B;">Tidak Aktif</span>`}
                    </div>
                  </div>
                  <div class="btn-row">
                    <button type="button" class="btn btn-xs btn-warning" data-manage-pro-act="${g.id}">
                      ⚙️ Atur Masa Aktif (AI &amp; Notif)
                    </button>
                    ${active ? `<button type="button" class="btn btn-xs btn-danger" data-manage-pro-stop="${g.id}">⏹️ Stop Semua</button>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">🎨 Ubah Tampilan &amp; Tema Warna Tiap Aplikasi</h4>
          <form id="dev-themes-form">
            ${renderThemeEditor("guru", "Aplikasi Guru")}
            ${renderThemeEditor("siswa", "Aplikasi Siswa")}
            ${renderThemeEditor("developer", "Aplikasi Developer")}
            <button type="submit" class="btn btn-primary btn-block">🎨 Terapkan Tema ke Semua Aplikasi</button>
          </form>
        </div>
      `;

      const pickGuruBtn = document.getElementById("btn-pick-guru-pro");
      if (pickGuruBtn) {
        pickGuruBtn.onclick = () => {
          const allGurusList = state.users.filter((u) => u.role === "guru");
          if (!allGurusList.length) { showToast("Belum ada akun Guru terdaftar.", "error"); return; }
          openModal(`
            <div class="card-header">
              <h3 class="card-title">Pilih Guru untuk Diaktifkan PRO</h3>
              <button type="button" class="btn btn-xs btn-outline" id="pg-close">✕</button>
            </div>
            ${allGurusList.map((g) => `
              <div class="track-row" style="cursor:pointer;" data-pick-gpro="${g.id}">
                <div>
                  <div class="track-name">👨‍🏫 ${esc(g.namaLengkap)} ${isGuruProActive(g) ? `<span class="pill pill-green">PRO</span>` : ""}</div>
                  <div class="track-sub">NISP ${esc(g.nisp)} · Wali ${esc(g.waliKelas || "-")}</div>
                </div>
                <span style="color:var(--primary);font-weight:700;font-size:12px;">Pilih ›</span>
              </div>
            `).join("")}
          `);
          document.getElementById("pg-close").onclick = closeModal;
          modalSheet.querySelectorAll("[data-pick-gpro]").forEach((row) => {
            row.onclick = () => {
              const g = state.users.find((x) => x.id === row.dataset.pickGpro);
              closeModal();
              if (g) openActivateProModal(g);
            };
          });
        };
      }

      container.querySelectorAll("[data-manage-pro-act]").forEach((b) => {
        b.onclick = () => {
          const g = state.users.find((x) => x.id === b.dataset.manageProAct);
          if (g) openActivateProModal(g);
        };
      });

      container.querySelectorAll("[data-manage-pro-stop]").forEach((b) => {
        b.onclick = () => {
          const g = state.users.find((x) => x.id === b.dataset.manageProStop);
          if (!g) return;
          showConfirmModal(
            `Hentikan langganan Guru PRO untuk "${g.namaLengkap}" sekarang juga tanpa menunggu masa aktif habis?`,
            async () => {
              await DB.stopGuruPro(g.id, "Dihentikan manual oleh Developer", false);
              showToast(`Langganan PRO ${g.namaLengkap} telah dihentikan.`, "success");
            },
            "Stop Guru PRO Manual"
          );
        };
      });

      container.querySelectorAll("[data-pick-theme]").forEach((sw) => {
        sw.onclick = () => {
          const rk = sw.dataset.pickTheme;
          document.getElementById(`th-${rk}-p`).value = sw.dataset.p;
          document.getElementById(`th-${rk}-d`).value = sw.dataset.d;
          container.querySelectorAll(`[data-pick-theme="${rk}"]`).forEach((b) => b.classList.toggle("active", b === sw));
        };
      });

      const addStockForm = document.getElementById("dev-add-keystock-form");
      if (addStockForm) {
        addStockForm.onsubmit = async (ev) => {
          ev.preventDefault();
          const raw = document.getElementById("dks-keys").value;
          const lbl = document.getElementById("dks-label").value;
          try {
            const res = await DB.addApiKeyStockBulk(raw, lbl);
            document.getElementById("dks-keys").value = "";
            document.getElementById("dks-label").value = "";
            showToast(`Berhasil menambah ${res.added} stok API Key!${res.skipped ? ` (${res.skipped} duplikat dilewati)` : ""}`, "success");
          } catch (err) {
            showToast(err.message || "Gagal menambah stok API Key.", "error");
          }
        };
      }
      container.querySelectorAll("[data-release-key]").forEach((b) => {
        b.onclick = async () => {
          await DB.releaseApiKeyToPool(b.dataset.releaseKey);
          showToast("API Key dikembalikan ke stok tersedia.", "success");
        };
      });
      container.querySelectorAll("[data-del-key]").forEach((b) => {
        b.onclick = () => {
          showConfirmModal("Hapus API Key ini dari Gudang Stok?", async () => {
            await DB.deleteApiKeyFromPool(b.dataset.delKey);
            showToast("API Key dihapus dari stok.");
          }, "Hapus Stok API Key");
        };
      });

      let draftQrisUrl = aiCfg.qrisImageUrl || "";
      const qrisFileInp = document.getElementById("dai-qris-file");
      if (qrisFileInp) {
        qrisFileInp.onchange = async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file || !window.KelasKitaUtil) return;
          try {
            draftQrisUrl = await window.KelasKitaUtil.compressPaymentImage(file, 560, 0.8);
            const prev = document.getElementById("dai-qris-preview");
            if (prev) prev.innerHTML = `<img src="${draftQrisUrl}" alt="QRIS" style="max-width:160px;border-radius:10px;border:1.5px solid #10B981;" /><div style="font-size:11px;color:#059669;font-weight:700;">✅ QRIS siap disimpan</div>`;
          } catch (err) {
            showToast(err.message || "Gagal memproses gambar QRIS.", "error");
          }
        };
      }
      const clrQrisBtn = document.getElementById("btn-clear-qris");
      if (clrQrisBtn) {
        clrQrisBtn.onclick = () => {
          draftQrisUrl = "";
          const prev = document.getElementById("dai-qris-preview");
          if (prev) prev.innerHTML = `<div style="font-size:11px;color:#DC2626;">QRIS dihapus (klik Simpan untuk menerapkan).</div>`;
        };
      }

      container.querySelectorAll("[data-zoom-proof]").forEach((el) => {
        el.onclick = () => {
          const p = (state.payments || []).find((x) => x.id === el.dataset.zoomProof);
          if (!p || !p.proofImage) return;
          openModal(`
            <div class="card-header">
              <h3 class="card-title">🧾 Bukti Bayar: ${esc(p.guruName || p.guruId)}</h3>
              <button type="button" class="btn btn-xs btn-outline" id="zp-close">✕</button>
            </div>
            <div style="text-align:center;">
              <div style="font-weight:900;font-size:16px;color:#1D4ED8;margin-bottom:6px;">${formatRupiah(p.totalPay || p.amount)} (${esc(p.method)})</div>
              <img src="${esc(p.proofImage)}" alt="Bukti Transfer" style="max-width:100%;border-radius:12px;border:1px solid #CBD5E1;" />
            </div>
          `);
          document.getElementById("zp-close").onclick = closeModal;
        };
      });

      container.querySelectorAll("[data-approve-pay]").forEach((btn) => {
        btn.onclick = () => {
          const p = (state.payments || []).find((x) => x.id === btn.dataset.approvePay);
          if (!p) return;
          showConfirmModal(
            `Konfirmasi dana Rp ${(p.totalPay || p.amount || 0).toLocaleString("id-ID")} dari "${p.guruName}" sudah masuk? Fitur ${p.itemName} akan langsung diaktifkan (dan otomatis ambil 1 API Key dari stok jika tersedia).`,
            async () => {
              const res = await DB.approveManualPayment(p.id, {
                aiDays: Number(aiCfg.defaultAiDays || aiCfg.tripayDefaultAiDays) || p.aiDays || 30,
                notifDays: Number(aiCfg.defaultNotifDays || aiCfg.tripayDefaultNotifDays) || p.notifDays || 30,
                autoClaimApiKey: true
              });
              showToast(`✅ Pembayaran diterima! PRO untuk ${p.guruName} aktif${res.claimedFromStock ? " + 1 API Key otomatis diambil dari stok!" : "!"}`, "success");
            },
            "Terima & Aktifkan PRO"
          );
        };
      });

      container.querySelectorAll("[data-reject-pay]").forEach((btn) => {
        btn.onclick = () => {
          const p = (state.payments || []).find((x) => x.id === btn.dataset.rejectPay);
          if (!p) return;
          showConfirmModal(
            `Tolak bukti pembayaran dari "${p.guruName}" (${formatRupiah(p.totalPay || p.amount)})?`,
            async () => {
              await DB.rejectManualPayment(p.id, "Mutasi dana belum ditemukan / bukti tidak valid");
              showToast("Bukti pembayaran ditolak & guru telah diberi notifikasi.");
            },
            "Tolak Pembayaran"
          );
        };
      });

      const testTripayBtn = document.getElementById("btn-test-tripay");
      if (testTripayBtn) {
        testTripayBtn.onclick = async () => {
          const urlVal = (document.getElementById("dai-tripay-url").value || "").trim().replace(/\/+$/, "");
          const resEl = document.getElementById("dai-tripay-test-res");
          if (!urlVal) { showToast("Isi URL Worker Tripay dulu.", "error"); return; }
          testTripayBtn.disabled = true;
          if (resEl) resEl.innerHTML = `<span style="color:#475569;">⏳ Menguji koneksi ke ${esc(urlVal)}...</span>`;
          try {
            const r = await fetch(`${urlVal}/health`);
            const j = await r.json();
            if (r.ok && (j.ok || j.success)) {
              if (resEl) resEl.innerHTML = `<span style="color:#059669;font-weight:700;">✅ Terhubung! Mode: <b>${esc(j.mode || "aktif")}</b> · Tripay Key: ${j.hasTripayKey ? "OK" : "Cek Secret"} · Firebase: ${j.hasFirebaseCreds ? "OK" : "Cek Secret"}</span>`;
            } else {
              throw new Error(j.message || "Respon tidak valid");
            }
          } catch (err) {
            if (resEl) resEl.innerHTML = `<span style="color:#DC2626;font-weight:700;">❌ Gagal terhubung: ${esc(err.message || "Periksa URL Worker")}</span>`;
          }
          testTripayBtn.disabled = false;
        };
      }

      document.getElementById("dev-ai-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const saved = await DB.saveAiProConfig({
          enabled: document.getElementById("dai-enabled").checked,
          apiKey: document.getElementById("dai-key").value,
          priceAi: document.getElementById("dai-price-ai").value,
          priceNotif: document.getElementById("dai-price-notif").value,
          bundleDiscountPct: document.getElementById("dai-disc").value,
          paymentInfo: document.getElementById("dai-pay").value,
          manualPayEnabled: true,
          qrisImageUrl: draftQrisUrl,
          bankName: document.getElementById("dai-bank-name").value,
          bankAccountNumber: document.getElementById("dai-bank-num").value,
          bankAccountHolder: document.getElementById("dai-bank-holder").value,
          gopayNumber: document.getElementById("dai-gopay-num").value,
          ovoNumber: document.getElementById("dai-ovo-num").value,
          danaNumber: document.getElementById("dai-dana-num").value,
          ewalletHolder: document.getElementById("dai-bank-holder").value,
          waNumber: document.getElementById("dai-wa-num").value,
          defaultAiDays: document.getElementById("dai-def-ai-days").value,
          defaultNotifDays: document.getElementById("dai-def-notif-days").value,
          tripayEnabled: document.getElementById("dai-tripay-enabled").checked,
          tripayWorkerUrl: document.getElementById("dai-tripay-url").value,
          tripayQrisForBooks: document.getElementById("dai-tripay-books").checked,
          tripayQrisForPro: document.getElementById("dai-tripay-pro").checked
        });
        state.aiProConfig = saved;
        showToast("Pengaturan PRO, Rekening & Tripay QRIS berhasil disimpan!", "success");
        renderDeveloperShell();
      };

      document.getElementById("dev-themes-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const readRole = (rk) => ({
          primary: document.getElementById(`th-${rk}-p`).value,
          primaryDark: document.getElementById(`th-${rk}-d`).value,
          appTitle: document.getElementById(`th-${rk}-title`).value.trim(),
          welcomeBanner: document.getElementById(`th-${rk}-banner`).value.trim()
        });
        const saved = await DB.saveAppThemes({
          guru: readRole("guru"),
          siswa: readRole("siswa"),
          developer: readRole("developer")
        });
        state.appThemes = saved;
        applyAppTheme();
        showToast("Tema warna semua aplikasi berhasil diperbarui real-time!", "success");
      };
    } else if (state.devTab === "system") {
      const cfg = state.appVersionConfig || {
        latestVersion: APP_INFO.version,
        downloadUrlGuru: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Guru.apk",
        downloadUrlSiswa: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk",
        downloadUrlDeveloper: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Developer.apk",
        releaseNotes: ""
      };
      const currentFbCfg = window.getKelasKitaFirebaseConfig ? window.getKelasKitaFirebaseConfig() : null;

      container.innerHTML = `
        <div class="card">
          <h4 class="card-title" style="margin-bottom:6px;">🚀 Versi &amp; Update 3 Aplikasi (Guru, Siswa, Developer)</h4>
          <p style="font-size:12px;color:var(--text-muted);margin-top:0;">
            Versi terpasang saat ini: <b>v${esc(APP_INFO.version)}</b>. Ubah nomor versi di bawah untuk memicu notifikasi update otomatis ke semua HP pengguna.
          </p>
          <form id="dev-version-form">
            <div class="form-group">
              <label class="form-label">Versi Aplikasi Terbaru *</label>
              <input type="text" class="form-control" id="dv-ver" value="${esc(cfg.latestVersion || APP_INFO.version)}" required />
            </div>
            <div class="form-group">
              <label class="form-label">URL Unduh APK Guru</label>
              <input type="url" class="form-control" id="dv-url-guru" value="${esc(cfg.downloadUrlGuru || "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Guru.apk")}" required />
            </div>
            <div class="form-group">
              <label class="form-label">URL Unduh APK Siswa</label>
              <input type="url" class="form-control" id="dv-url-siswa" value="${esc(cfg.downloadUrlSiswa || "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk")}" required />
            </div>
            <div class="form-group">
              <label class="form-label">URL Unduh APK Developer</label>
              <input type="url" class="form-control" id="dv-url-dev" value="${esc(cfg.downloadUrlDeveloper || "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Developer.apk")}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Catatan Pembaruan</label>
              <textarea class="form-control" id="dv-notes">${esc(cfg.releaseNotes || "")}</textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-block">💾 Publikasikan Versi Baru</button>
          </form>
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:6px;">🔥 Konfigurasi Firebase (Auth + Cloud Firestore)</h4>
          <p style="font-size:11.5px;color:var(--text-muted);margin-top:0;">
            Catatan: Pengaturan ini hanya berlaku di perangkat ini. Untuk memindahkan seluruh HP Guru &amp; Siswa ke proyek Firebase baru, ubah 6 nilai <code>firebaseConfig</code> di file <code>firebase-config.js</code> lalu build ulang APK.
          </p>
          <div class="form-group">
            <textarea class="form-control" id="dev-fb-json" style="font-family:Consolas,monospace;font-size:11px;min-height:115px;">${currentFbCfg ? JSON.stringify(currentFbCfg, null, 2) : ""}</textarea>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-primary" id="dev-save-fb">💾 Simpan Cloud</button>
            <button type="button" class="btn btn-sm btn-outline" id="dev-clear-fb">Mode Lokal</button>
          </div>
        </div>

        <div class="card" style="border:2px solid #F59E0B;background:#FFFBEB;">
          <h4 class="card-title" style="color:#92400E;margin-bottom:6px;">🧹 Bersihkan Data Pembelajaran (Akun Guru &amp; Siswa AMAN)</h4>
          <p style="font-size:12px;color:#78350F;margin-top:0;">
            Hanya menghapus seluruh <b>Materi, Soal, Penilaian, Data Pelanggaran, Log Baca, &amp; Notifikasi</b>.<br/>
            ✅ <b>TIDAK MENGHAPUS</b> akun Guru &amp; Siswa, status PRO, Stok API Key, Mapel, Kop Sekolah, maupun Perpustakaan!
          </p>
          <button type="button" class="btn btn-warning btn-block" id="btn-dev-clear-learning">🧹 Bersihkan Materi, Soal, Nilai &amp; Notif</button>
        </div>

        <div class="card" style="border:2px solid #EF4444;background:#FEF2F2;">
          <h4 class="card-title" style="color:#991B1B;margin-bottom:6px;">⚠️ Zona Bahaya: Reset Pabrik Total (Hapus Termasuk Akun)</h4>
          <p style="font-size:12px;color:#7F1D1D;margin-top:0;">
            Menghapus <b>SEMUA data termasuk seluruh akun Guru &amp; Siswa</b>, daftar NISP/NISN, materi, soal, nilai, notifikasi, pembayaran, &amp; stok API Key. Jangan dipakai jika akun Guru &amp; Siswa sudah resmi digunakan!
          </p>
          <button type="button" class="btn btn-danger btn-block" id="btn-dev-factory-reset">🧨 Reset Pabrik Total</button>
        </div>
      `;

      document.getElementById("dev-version-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const saved = await DB.saveAppVersionConfig({
          latestVersion: document.getElementById("dv-ver").value,
          downloadUrlGuru: document.getElementById("dv-url-guru").value,
          downloadUrlSiswa: document.getElementById("dv-url-siswa").value,
          downloadUrlDeveloper: document.getElementById("dv-url-dev").value,
          releaseNotes: document.getElementById("dv-notes").value
        });
        state.appVersionConfig = saved;
        showToast(`Versi terbaru diset ke v${saved.latestVersion}!`, "success");
      };

      document.getElementById("dev-save-fb").onclick = () => {
        try {
          let raw = document.getElementById("dev-fb-json").value.trim();
          const match = raw.match(/\{[\s\S]*\}/);
          if (!match) throw new Error("Objek { ... } firebaseConfig tidak ditemukan.");
          const jsonReady = match[0]
            .replace(/,\s*}/g, "}")
            .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
            .replace(/'/g, '"');
          const parsed = JSON.parse(jsonReady);
          if (!parsed.apiKey || !parsed.projectId) throw new Error("Config harus memuat apiKey dan projectId.");
          window.saveKelasKitaFirebaseConfig(parsed);
          showToast("Konfigurasi Firebase disimpan! Memuat ulang...", "success");
          setTimeout(() => window.location.reload(), 800);
        } catch (err) {
          showToast("Format config tidak valid: " + err.message, "error");
        }
      };

      document.getElementById("dev-clear-fb").onclick = () => {
        window.saveKelasKitaFirebaseConfig(null);
        showToast("Beralih ke Mode Lokal...", "success");
        setTimeout(() => window.location.reload(), 600);
      };

      const clBtn = document.getElementById("btn-dev-clear-learning");
      if (clBtn) {
        clBtn.onclick = () => {
          openModal(`
            <div class="card-header">
              <h3 class="card-title" style="color:#B45309;">🧹 Bersihkan Data Pembelajaran</h3>
              <button type="button" class="btn btn-xs btn-outline" id="cl-close">✕</button>
            </div>
            <div class="alert-box alert-warning" style="font-size:12.5px;">
              Tindakan ini akan menghapus seluruh <b>Materi, Soal, Penilaian, Pelanggaran Anti-Curang, Log Baca, &amp; Notifikasi</b>.<br/><br/>
              ✅ <b>Semua akun Guru, Siswa, status PRO, Stok API Key, Mapel &amp; Perpustakaan TETAP AMAN!</b>
            </div>
            <form id="cl-confirm-form">
              <div class="form-group">
                <label class="form-label">Ketik kata <b>BERSIHKAN</b> (huruf besar semua) untuk melanjutkan:</label>
                <input type="text" class="form-control" id="cl-code-inp" placeholder="Ketik BERSIHKAN" autocomplete="off" required />
              </div>
              <button type="submit" class="btn btn-warning btn-block" id="cl-exec-btn">🧹 Ya, Bersihkan Data Pembelajaran</button>
            </form>
          `);
          document.getElementById("cl-close").onclick = closeModal;
          document.getElementById("cl-confirm-form").onsubmit = async (ev) => {
            ev.preventDefault();
            if ((document.getElementById("cl-code-inp").value || "").trim() !== "BERSIHKAN") {
              showToast("Ketik persis kata BERSIHKAN (huruf besar) untuk konfirmasi!", "error");
              return;
            }
            const btn = document.getElementById("cl-exec-btn");
            btn.disabled = true;
            btn.textContent = "⏳ Membersihkan data pembelajaran...";
            try {
              const res = await DB.clearLearningDataOnly();
              closeModal();
              showToast(`Selesai! ${res.deletedTotal} data materi/soal/nilai/notif dibersihkan. Akun Guru & Siswa tetap aman!`, "success");
              renderDeveloperShell();
            } catch (err) {
              showToast("Gagal membersihkan data: " + (err.message || err), "error");
              btn.disabled = false;
              btn.textContent = "🧹 Ya, Bersihkan Data Pembelajaran";
            }
          };
        };
      }

      const frBtn = document.getElementById("btn-dev-factory-reset");
      if (frBtn) {
        frBtn.onclick = () => {
          openModal(`
            <div class="card-header">
              <h3 class="card-title" style="color:#DC2626;">⚠️ Konfirmasi Reset Pabrik</h3>
              <button type="button" class="btn btn-xs btn-outline" id="fr-close">✕</button>
            </div>
            <div class="alert-box alert-danger" style="font-size:12.5px;">
              <b>PERINGATAN KERAS!</b> Tindakan ini akan menghapus <b>SEMUA</b> data Guru, Siswa, Materi, Soal, Nilai, Notifikasi, Pembayaran, dan Stok API Key secara permanen dan tidak bisa dibatalkan!
            </div>
            <div style="font-size:11.5px;color:#475569;margin-bottom:10px;">
              Catatan: Jika Anda ingin NISP/NISN yang lama bisa mendaftar ulang dengan nomor yang sama persis, hapus juga daftar email lama di <b>Firebase Console → Authentication → Users</b>.
            </div>
            <form id="fr-confirm-form">
              <div class="form-group">
                <label class="form-label">Ketik kata <b>RESET</b> (huruf besar semua) untuk melanjutkan:</label>
                <input type="text" class="form-control" id="fr-code-inp" placeholder="Ketik RESET" autocomplete="off" required />
              </div>
              <button type="submit" class="btn btn-danger btn-block" id="fr-exec-btn">🧨 Ya, Hapus Semua Data (Reset Pabrik)</button>
            </form>
          `);
          document.getElementById("fr-close").onclick = closeModal;
          document.getElementById("fr-confirm-form").onsubmit = async (ev) => {
            ev.preventDefault();
            if ((document.getElementById("fr-code-inp").value || "").trim() !== "RESET") {
              showToast("Ketik persis kata RESET (huruf besar) untuk konfirmasi!", "error");
              return;
            }
            const btn = document.getElementById("fr-exec-btn");
            btn.disabled = true;
            btn.textContent = "⏳ Menghapus semua data...";
            try {
              const res = await DB.factoryResetDatabase();
              closeModal();
              showToast(`Reset Pabrik selesai! (${res.deletedTotal} data dihapus & 16 mapel MTs dipulihkan).`, "success");
              renderDeveloperShell();
            } catch (err) {
              showToast("Gagal reset pabrik: " + (err.message || err), "error");
              btn.disabled = false;
              btn.textContent = "🧨 Ya, Hapus Semua Data (Reset Pabrik)";
            }
          };
        };
      }
    }
  }

  // ================= LIVE COUNTDOWN & DEADLINE TICKER =================

  function startRealtimeTicker() {
    let lastEnforceAt = 0;
    setInterval(async () => {
      // Update elemen countdown tanpa me-render ulang seluruh halaman
      document.querySelectorAll("[data-countdown]").forEach((el) => {
        const iso = el.dataset.countdown;
        if (!iso) return;
        const cd = formatCountdown(iso);
        if (cd.expired) {
          el.classList.add("expired");
          el.textContent = "⚠️ WAKTU HABIS";
        } else {
          el.textContent = "⏱ Sisa Waktu: " + cd.text;
        }
      });

      // Jalankan pengecek deadline & masa aktif Guru PRO cukup tiap 30 detik sekali (anti-spam & hemat Spark!)
      const now = Date.now();
      if (now - lastEnforceAt < 30000) return;
      lastEnforceAt = now;

      if (state.user && state.quizzes.length) {
        await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
      }
      if (state.user && state.users.length) {
        await DB.enforceExpiredProSubscriptions(state.users);
      }
    }, 1500);
  }

  // ================= BOOTSTRAP APLIKASI =================

  async function bootstrap() {
    state.dbMode = await DB.init(DEVICE_SLOT);
    state.classes = await DB.getAllClasses();
    // Cek konfigurasi versi, tema warna & AI Pro sejak aplikasi dibuka
    try {
      const [verCfg, themeCfg, aiCfg, libCfg] = await Promise.all([
        DB.getAppVersionConfig(),
        DB.getAppThemes(),
        DB.getAiProConfig(),
        DB.getLibraryConfig()
      ]);
      state.appVersionConfig = verCfg;
      state.appThemes = themeCfg;
      state.aiProConfig = aiCfg;
      state.libraryConfig = libCfg;
      applyAppTheme();
    } catch (e) {}

    // Cek rilis terbaru GitHub secara otomatis (agar Guru, Siswa & Developer langsung dapat notif update tanpa input manual!)
    checkGithubLatestRelease();

    startPendingApprovalWatcher();

    const isEmbedded = window.self !== window.top;
    if (state.dbMode === "cloud") {
      // Pada Cloud mode, pastikan sesi Firebase Auth benar-benar aktif sebelum memulihkan profil
      const authUser = await DB.waitForAuthUser();
      if (authUser && !isEmbedded) {
        const savedSession = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
        if (savedSession) {
          try { state.user = JSON.parse(savedSession); } catch (e) {}
        }
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } else {
      const savedSession = sessionStorage.getItem(SESSION_KEY);
      if (savedSession) {
        try {
          state.user = JSON.parse(savedSession);
        } catch (e) {}
      } else if (urlParams.get("autologin") === "guru") {
        try {
          state.user = await DB.loginGuru("198405122010011001", "guru123");
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        } catch (e) {}
      } else if (urlParams.get("autologin") === "siswa") {
        try {
          state.user = await DB.loginSiswa("0091234561", "siswa123");
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        } catch (e) {}
      }
    }

    if (state.user) {
      startSubscriptions();
      syncAndroidBackgroundSession();
      checkIncomingNotifications();
      await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
    }

    startRealtimeTicker();
    render();
  }

  window.addEventListener("message", async (ev) => {
    if (!ev.data) return;
    if (ev.data.type === "KELASKITA_TIME_SHIFT") {
      if (state.user) await DB.enforceQuizDeadlines();
      render();
    } else if (ev.data.type === "KELASKITA_OPEN_NOTIFS") {
      if (state.user) openNotificationDrawerModal();
    } else if (ev.data.type === "KELASKITA_NAV_BACK") {
      if (state.viewingMaterialId) { state.viewingMaterialId = null; render(); }
      else if (state.takingQuizId) { state.takingQuizId = null; render(); }
      else if (state.materialStep !== "list") { state.materialStep = "list"; render(); }
      else if (state.quizStep !== "list") { state.quizStep = "list"; render(); }
    }
  });

  bootstrap();
})();
