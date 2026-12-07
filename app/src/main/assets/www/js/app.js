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
  const notifBanner = document.getElementById("android-notif-banner");

  const urlParams = new URLSearchParams(window.location.search);
  const DEVICE_SLOT = urlParams.get("device") || "main";
  const SESSION_KEY = "kelaskita_session_" + DEVICE_SLOT;
  let activeUnsubs = [];

  // State global aplikasi
  const state = {
    user: null,
    dbMode: "local",
    // Auth UI
    authRole: urlParams.get("role") === "siswa" ? "siswa" : "guru", // "guru" | "siswa" (Developer TIDAK ditampilkan di halaman login!)
    authMode: "login", // "login" | "register"
    logoTapCount: 0,
    logoTapTimer: null,
    // Data tersinkronisasi dari Firestore
    users: [],
    subjects: [],
    materials: [],
    quizzes: [],
    materialLogs: [],
    quizSubmissions: [],
    notifications: [],
    classes: [],
    // Navigasi
    tab: "home",
    monitorSubTab: "materials",
    selectedMonitorMaterialId: null,
    selectedMonitorQuizId: null,
    // Editor Materi
    materialStep: "list", // "list" | "pick_subject" | "editor"
    editingMaterial: null,
    materialWordEditor: null,
    // Editor Soal
    quizStep: "list", // "list" | "pick_subject" | "editor"
    editingQuiz: null,
    quizDescEditor: null,
    quizQuestionEditors: {},
    // Siswa Viewer / Runner
    viewingMaterialId: null,
    takingQuizId: null,
    studentQuizAnswers: {},
    // Developer sub-tab
    devTab: "overview",
    devSearch: "",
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

    const icons = { material: "📘", quiz: "📝", warning: "⚠️", submission: "✅" };
    document.getElementById("anb-icon").textContent = icons[notif.type] || "🔔";
    document.getElementById("anb-title").textContent = notif.title || "Notifikasi Baru";
    document.getElementById("anb-text").textContent = notif.body || "";
    document.getElementById("anb-time").textContent = "Baru saja";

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
    name: "KelasKita",
    version: "1.1.0",
    creator: "Hendro Atmoko",
    address: "Kemasan RT 02 RW 03",
    postalCode: "57555",
    regency: "Sukoharjo",
    facebook: "https://www.facebook.com/hendroatmoko.official"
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
        if (n.targetUserId && n.targetUserId === state.user.id) return true;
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
      render();
    }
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
          <input type="password" class="form-control" id="dev-pass" placeholder="Masukkan password" required />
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

    const onUpdate = async () => {
      state.classes = await DB.getAllClasses(state.users);
      if (!initialDone) return;
      checkIncomingNotifications();
      if (!isEditingActive()) render();
    };

    // Mode Hemat Kuota: hanya berlangganan data yang relevan untuk role & kelas user
    if (state.user.role === "siswa") {
      const myClass = (state.user.kelas || "").toUpperCase();
      state.users = [state.user];
      activeUnsubs = [
        DB.subscribeWhere("materials", "targetClass", myClass, (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribeWhere("quizzes", "targetClass", myClass, (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribeWhere("material_logs", "studentId", state.user.id, (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribeWhere("quiz_submissions", "studentId", state.user.id, (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribeWhere("notifications", "targetClass", myClass, (docs) => { notifClassDocs = docs; mergeNotifications(); onUpdate(); }),
        DB.subscribeWhere("notifications", "targetUserId", state.user.id, (docs) => { notifUserDocs = docs; mergeNotifications(); onUpdate(); })
      ];
    } else if (state.user.role === "guru") {
      activeUnsubs = [
        DB.subscribeWhere("users", "role", "siswa", (docs) => { state.users = docs; onUpdate(); }),
        DB.subscribe("subjects", (docs) => { state.subjects = docs; onUpdate(); }),
        DB.subscribeWhere("materials", "teacherId", state.user.id, (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribeWhere("quizzes", "teacherId", state.user.id, (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribe("material_logs", (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribe("quiz_submissions", (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribeWhere("notifications", "targetUserId", state.user.id, (docs) => { state.notifications = docs; onUpdate(); })
      ];
    } else {
      // Developer: akses penuh seluruh koleksi
      activeUnsubs = [
        DB.subscribe("users", (docs) => { state.users = docs; onUpdate(); }),
        DB.subscribe("subjects", (docs) => { state.subjects = docs; onUpdate(); }),
        DB.subscribe("materials", (docs) => { state.materials = docs; onUpdate(); }),
        DB.subscribe("quizzes", (docs) => { state.quizzes = docs; onUpdate(); }),
        DB.subscribe("material_logs", (docs) => { state.materialLogs = docs; onUpdate(); }),
        DB.subscribe("quiz_submissions", (docs) => { state.quizSubmissions = docs; onUpdate(); }),
        DB.subscribe("notifications", (docs) => { state.notifications = docs; onUpdate(); })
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

  // ================= HALAMAN LOGIN & DAFTAR (TANPA OTP, TANPA TOMBOL DEVELOPER) =================

  function renderAuthScreen() {
    const isGuru = state.authRole === "guru";
    const isLogin = state.authMode === "login";
    const classOptions = state.classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");

    appEl.innerHTML = `
      <div class="auth-screen">
        <div class="auth-header">
          <div class="auth-logo-btn" id="secret-logo-trigger" title="KelasKita">🎓</div>
          <h1>KelasKita</h1>
          <p>Aplikasi Materi, Soal &amp; Pemantauan Belajar Sekolah</p>
        </div>

        <div class="auth-card">
          <div class="role-switcher">
            <button type="button" class="role-btn ${isGuru ? "active" : ""}" id="switch-guru">👨‍🏫 Guru</button>
            <button type="button" class="role-btn ${!isGuru ? "active" : ""}" id="switch-siswa">🎒 Siswa</button>
          </div>

          <div class="auth-mode-tabs">
            <button type="button" class="auth-mode-tab ${isLogin ? "active" : ""}" id="mode-login">Masuk Akun</button>
            <button type="button" class="auth-mode-tab ${!isLogin ? "active" : ""}" id="mode-register">Daftar Akun Baru</button>
          </div>

          ${isLogin ? `
            <form id="login-form">
              <div class="form-group">
                <label class="form-label">${isGuru ? "NISP (Nomor Induk Sekolah Pendidik)" : "NISN (Nomor Induk Siswa Nasional)"}</label>
                <input type="text" class="form-control" id="login-id" placeholder="${isGuru ? "Contoh: 198405122010011001" : "Contoh: 0091234561"}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Password</label>
                <input type="password" class="form-control" id="login-pass" placeholder="Masukkan password Anda" required />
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
            <form id="register-form">
              <div class="form-group">
                <label class="form-label">${isGuru ? "NISP *" : "NISN *"}</label>
                <input type="text" class="form-control" id="reg-id" placeholder="${isGuru ? "Masukkan NISP Guru" : "Masukkan NISN Siswa"}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Nama Lengkap *</label>
                <input type="text" class="form-control" id="reg-nama" placeholder="Nama lengkap beserta gelar / nama siswa" required />
              </div>
              <div class="form-group">
                <label class="form-label">TTL (Tempat, Tanggal Lahir) *</label>
                <input type="text" class="form-control" id="reg-ttl" placeholder="Contoh: Surabaya, 12 Mei 1988" required />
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
                <input type="password" class="form-control" id="reg-pass" placeholder="Buat password minimal 6 karakter" minlength="6" required />
              </div>
              <button type="submit" class="btn btn-success btn-block">
                Daftar &amp; Simpan Biodata ${isGuru ? "Guru" : "Siswa"}
              </button>
            </form>
          `}
        </div>
        <button type="button" class="auth-about-link" id="auth-open-about">
          ℹ️ Tentang Aplikasi · KelasKita v${esc(APP_INFO.version)}
        </button>
      </div>
    `;

    document.getElementById("secret-logo-trigger").onclick = handleSecretLogoTap;
    document.getElementById("auth-open-about").onclick = openAboutModal;
    document.getElementById("switch-guru").onclick = () => { state.authRole = "guru"; renderAuthScreen(); };
    document.getElementById("switch-siswa").onclick = () => { state.authRole = "siswa"; renderAuthScreen(); };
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
          let user;
          if (isGuru) {
            payload.nisp = document.getElementById("reg-id").value;
            payload.waliKelas = document.getElementById("reg-kelas").value;
            user = await DB.registerGuru(payload);
          } else {
            payload.nisn = document.getElementById("reg-id").value;
            payload.kelas = document.getElementById("reg-kelas").value;
            user = await DB.registerSiswa(payload);
          }
          showToast("Pendaftaran berhasil! Anda langsung masuk.", "success");
          setLoggedInUser(user);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    }
  }

  // ================= SHELL GURU =================

  function renderGuruShell() {
    const unread = getUnreadNotifCount();
    appEl.innerHTML = `
      <header class="topbar">
        <div class="topbar-left">
          <div class="topbar-avatar">👨‍🏫</div>
          <div style="min-width:0;">
            <div class="topbar-title">${esc(state.user.namaLengkap)}</div>
            <div class="topbar-sub">Guru · NISP ${esc(state.user.nisp)} · Wali Kelas ${esc(state.user.waliKelas || "-")}</div>
          </div>
        </div>
        <div class="topbar-actions">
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
    else if (state.tab === "materials") renderGuruMaterials(container);
    else if (state.tab === "quizzes") renderGuruQuizzes(container);
    else if (state.tab === "monitor") renderGuruMonitor(container);
    else if (state.tab === "profile") renderProfileTab(container);
  }

  function renderGuruHome(container) {
    const myMats = state.materials.filter((m) => m.teacherId === state.user.id);
    const myQuizzes = state.quizzes.filter((q) => q.teacherId === state.user.id);
    const myQuizIds = new Set(myQuizzes.map((q) => q.id));
    const totalSubs = state.quizSubmissions.filter((s) => myQuizIds.has(s.quizId) && s.status === "submitted").length;
    const totalWarnings = state.quizSubmissions.filter((s) => myQuizIds.has(s.quizId) && s.status === "late_missed").length;

    container.innerHTML = `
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
          <div><div class="stat-val">${totalSubs}</div><div class="stat-lbl">Soal Dikerjakan</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--danger-soft);color:var(--danger);">⚠️</div>
          <div><div class="stat-val">${totalWarnings}</div><div class="stat-lbl">Siswa Terlambat</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Aksi Cepat Guru</h3>
          <span class="pill pill-blue">KelasKita v${esc(APP_INFO.version)}</span>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="qa-new-mat">📘 + Buat Materi Baru</button>
          <button type="button" class="btn btn-purple" id="qa-new-quiz">📝 + Buat Soal Baru</button>
        </div>
      </div>

      <div class="section-title">
        <span>Aktivitas Siswa Terbaru</span>
        <button type="button" class="btn btn-xs btn-soft" id="qa-open-monitor">Lihat Semua</button>
      </div>
      <div class="card">
        ${renderRecentTeacherActivity(myMats, myQuizzes)}
      </div>
    `;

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
    document.getElementById("qa-open-monitor").onclick = () => {
      state.tab = "monitor";
      renderGuruShell();
    };
  }

  function renderRecentTeacherActivity(myMats, myQuizzes) {
    const myMatIds = new Set(myMats.map((m) => m.id));
    const myQuizIds = new Set(myQuizzes.map((q) => q.id));

    const events = [];
    state.materialLogs
      .filter((l) => myMatIds.has(l.materialId))
      .forEach((l) => {
        events.push({
          time: l.openedAt,
          icon: "👁️",
          title: `${l.studentName} (${l.studentClass}) membuka materi`,
          sub: `${l.materialTitle} · ${formatDateTime(l.openedAt)}`,
          badge: l.completed ? `<span class="pill pill-green">Selesai</span>` : `<span class="pill pill-blue">Dibuka</span>`
        });
      });

    state.quizSubmissions
      .filter((s) => myQuizIds.has(s.quizId))
      .forEach((s) => {
        const time = s.submittedAt || s.penalizedAt || s.openedAt;
        if (s.status === "late_missed") {
          events.push({
            time,
            icon: "⚠️",
            title: `${s.studentName} (${s.studentClass}) TERLAMBAT`,
            sub: `${s.quizTitle} · Nilai Buruk: ${s.score}`,
            badge: `<span class="pill pill-red">Nilai ${s.score}</span>`
          });
        } else if (s.status === "submitted") {
          events.push({
            time,
            icon: "✅",
            title: `${s.studentName} (${s.studentClass}) selesai soal`,
            sub: `${s.quizTitle} · ${formatDateTime(s.submittedAt)}`,
            badge: `<span class="pill pill-green">Nilai ${s.score}</span>`
          });
        } else {
          events.push({
            time,
            icon: "⏳",
            title: `${s.studentName} (${s.studentClass}) sedang mengerjakan`,
            sub: `${s.quizTitle} · Dibuka ${formatDateTime(s.openedAt)}`,
            badge: `<span class="pill pill-amber">Proses</span>`
          });
        }
      });

    events.sort((a, b) => new Date(b.time) - new Date(a.time));
    if (!events.length) {
      return `<div class="empty-state"><div class="es-ico">📡</div><div>Belum ada aktivitas pembukaan materi atau pengerjaan soal dari siswa.</div></div>`;
    }
    return events.slice(0, 6).map((e) => `
      <div class="track-row">
        <div>
          <div class="track-name">${e.icon} ${esc(e.title)}</div>
          <div class="track-sub">${esc(e.sub)}</div>
        </div>
        ${e.badge}
      </div>
    `).join("");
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

  function renderSubjectPicker(container, headingTitle, onSelectSubject, onBack) {
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${esc(headingTitle)}</h3>
          <button type="button" class="btn btn-xs btn-outline" id="sp-back">← Kembali</button>
        </div>
        <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
          Langkah 1: Pilih mata pelajaran yang sudah ada atau buat mata pelajaran baru.
        </p>
      </div>

      <div class="subject-grid">
        ${state.subjects.map((sub) => `
          <button type="button" class="subject-tile" data-pick-sub="${sub.id}">
            <div class="subject-ico" style="background:${esc(sub.color || "#2563EB")};">${esc(sub.icon || "📘")}</div>
            <div>
              <div class="subject-name">${esc(sub.name)}</div>
              <div class="subject-sub">Pilih mapel</div>
            </div>
          </button>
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
    await DB.sendClassNotification({
      targetClass: material.targetClass,
      type: "material",
      title: `📘 Materi Baru: ${material.subjectName}`,
      body: `${material.teacherName} mengirim materi "${material.title}" khusus kelas ${material.targetClass}.`,
      refId: material.id,
      senderName: material.teacherName
    });
    showToast(`Materi terkirim ke seluruh siswa Kelas ${material.targetClass} (+Notifikasi)!`, "success");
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
          questions: [
            {
              id: "q_" + Date.now(),
              type: "mc",
              points: 50,
              promptHtml: "<p>Tulis pertanyaan soal nomor 1 di sini...</p>",
              options: { A: "Pilihan A", B: "Pilihan B", C: "Pilihan C", D: "Pilihan D" },
              correctAnswer: "A"
            }
          ],
          status: "draft"
        };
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

      <div class="section-title">
        <span>Daftar Butir Soal (${qz.questions.length})</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-xs btn-primary" id="btn-add-mc">+ Pilihan Ganda</button>
          <button type="button" class="btn btn-xs btn-purple" id="btn-add-short">+ Isian/Esai</button>
        </div>
      </div>

      <div id="quiz-questions-list"></div>

      <div class="card">
        <div class="btn-row">
          <button type="button" class="btn btn-outline" id="qe-save-draft">💾 Simpan Draft</button>
          <button type="button" class="btn btn-success" id="qe-save-send">📤 Simpan &amp; Kirim Soal</button>
        </div>
      </div>
    `;

    state.quizDescEditor = new window.WordEditor("#quiz-desc-editor-mount", {
      placeholder: "Tulis petunjuk pengerjaan soal...",
      minHeight: 90,
      compact: true,
      initialHtml: qz.descriptionHtml || ""
    });

    const durSel = document.getElementById("qe-duration");
    const customWrap = document.getElementById("qe-custom-dur-wrap");
    durSel.onchange = () => {
      customWrap.classList.toggle("hidden", durSel.value !== "custom");
    };

    renderQuestionBuilderItems();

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
    await DB.sendClassNotification({
      targetClass: quiz.targetClass,
      type: "quiz",
      title: `📝 Soal Baru (${quiz.durationLabel || quiz.durationHours + " Jam"}): ${quiz.subjectName}`,
      body: `${quiz.teacherName} mengirim soal "${quiz.title}" untuk kelas ${quiz.targetClass}. Kerjakan sebelum batas waktu berakhir!`,
      refId: quiz.id,
      senderName: quiz.teacherName
    });
    showToast(`Soal terkirim ke Kelas ${quiz.targetClass} (+Notifikasi & Batas Waktu aktif)!`, "success");
    return updated;
  }

  // ================= GURU: TAB PANTAU REAL-TIME =================

  function renderGuruMonitor(container) {
    const myMats = state.materials.filter((m) => m.teacherId === state.user.id);
    const myQuizzes = state.quizzes.filter((q) => q.teacherId === state.user.id);

    container.innerHTML = `
      <div class="subtabs">
        <button type="button" class="subtab-btn ${state.monitorSubTab === "materials" ? "active" : ""}" id="mon-tab-mat">📘 Pantau Materi</button>
        <button type="button" class="subtab-btn ${state.monitorSubTab === "quizzes" ? "active" : ""}" id="mon-tab-quiz">📝 Pantau Soal &amp; Nilai</button>
      </div>
      <div id="monitor-body"></div>
    `;

    document.getElementById("mon-tab-mat").onclick = () => { state.monitorSubTab = "materials"; renderGuruMonitor(container); };
    document.getElementById("mon-tab-quiz").onclick = () => { state.monitorSubTab = "quizzes"; renderGuruMonitor(container); };

    const body = document.getElementById("monitor-body");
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
                if (sub.status === "late_missed") {
                  statusHtml = `<span class="pill pill-red">⚠️ TERLAMBAT</span>`;
                  scoreHtml = `<div class="score-badge score-bad">${sub.score}</div>`;
                  detailText = `NISN ${esc(stu.nisn)} · ${sub.openedAt ? "Dibuka " + formatDateTime(sub.openedAt) + ", tidak selesai" : "Tidak mengerjakan hingga batas waktu!"}`;
                } else if (sub.status === "submitted") {
                  statusHtml = `<span class="pill pill-green">✓ Selesai</span>`;
                  const scCls = sub.score >= 75 ? "score-good" : (sub.score >= 55 ? "score-mid" : "score-bad");
                  scoreHtml = `<div class="score-badge ${scCls}">${sub.score}</div>`;
                  detailText = `Dibuka: <b>${formatDateTime(sub.openedAt)}</b><br/>Selesai: <b>${formatDateTime(sub.submittedAt)}</b>`;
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
    openModal(`
      <div class="card-header">
        <h3 class="card-title">Detail Jawaban: ${esc(sub.studentName)}</h3>
        <button type="button" class="btn btn-xs btn-outline" id="ins-close">✕</button>
      </div>
      ${sub.warningIssued ? `<div class="alert-box alert-danger">⚠️ ${esc(sub.warningMessage)}</div>` : ""}
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
        Dibuka: <b>${formatDateTime(sub.openedAt)}</b><br/>
        Dikumpulkan: <b>${formatDateTime(sub.submittedAt)}</b><br/>
        Status: <b>${esc(sub.status)}</b>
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

  // ================= SHELL SISWA =================

  function renderSiswaShell() {
    const unread = getUnreadNotifCount();
    appEl.innerHTML = `
      <header class="topbar">
        <div class="topbar-left">
          <div class="topbar-avatar">🎒</div>
          <div style="min-width:0;">
            <div class="topbar-title">${esc(state.user.namaLengkap)}</div>
            <div class="topbar-sub">Siswa Kelas ${esc(state.user.kelas)} · NISN ${esc(state.user.nisn)}</div>
          </div>
        </div>
        <div class="topbar-actions">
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
        <button type="button" class="nav-item ${state.tab === "profile" ? "active" : ""}" data-tab="profile">
          <span class="nav-ic">👤</span><span>Profil</span>
        </button>
      </nav>
    `;

    document.getElementById("btn-open-about").onclick = openAboutModal;
    document.getElementById("btn-open-notifs").onclick = openNotificationDrawerModal;
    document.querySelectorAll(".bottom-nav .nav-item").forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        state.viewingMaterialId = null;
        state.takingQuizId = null;
        renderSiswaShell();
      };
    });

    const container = document.getElementById("siswa-main");
    if (state.tab === "home") renderSiswaHome(container);
    else if (state.tab === "materials") renderSiswaMaterials(container);
    else if (state.tab === "quizzes") renderSiswaQuizzes(container);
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
    const myMats = getMyClassMaterials();
    const myQuizzes = getMyClassQuizzes();
    const mySubs = state.quizSubmissions.filter((s) => s.studentId === state.user.id);
    const warnings = mySubs.filter((s) => s.status === "late_missed" || s.warningIssued);
    const completedSubs = mySubs.filter((s) => s.status === "submitted");
    const avgScore = mySubs.filter((s) => s.score !== null).length
      ? Math.round(mySubs.filter((s) => s.score !== null).reduce((acc, s) => acc + Number(s.score), 0) / mySubs.filter((s) => s.score !== null).length)
      : "-";

    container.innerHTML = `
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
    const isLate = sub && sub.status === "late_missed";
    const isDone = sub && sub.status === "submitted";

    return `
      <div class="item-card ${isLate ? "item-warning" : ""}">
        <div class="item-meta">
          <span class="pill pill-purple">${esc(q.subjectName)}</span>
          <span class="pill pill-blue">Kelas ${esc(q.targetClass)}</span>
          ${isDone ? `<span class="pill pill-green">✓ Selesai · Nilai ${sub.score}</span>` : ""}
          ${isLate ? `<span class="pill pill-red">⚠️ TERLAMBAT · Nilai ${sub.score}</span>` : ""}
          ${!isDone && !isLate ? `<span class="pill pill-amber">${sub ? "Sedang Dikerjakan" : "Belum Dikerjakan"}</span>` : ""}
        </div>
        <h4 class="item-title">${esc(q.title)}</h4>
        <div class="countdown-bar ${isDone ? "done" : (cd.expired || isLate ? "expired" : "")}" ${!isDone && !isLate ? `data-countdown="${esc(q.deadlineAt)}"` : ""}>
          ${isDone ? "✅ Sudah Dikumpulkan" : (cd.expired || isLate ? "⚠️ WAKTU HABIS — NILAI BURUK" : "⏱ Sisa Waktu: " + cd.text)}
        </div>
        <div class="item-info">
          👨‍🏫 ${esc(q.teacherName)} · Batas: ${formatDateTime(q.deadlineAt)} · ${(q.questions || []).length} Soal
        </div>
        ${isLate ? `<div class="alert-box alert-danger" style="padding:8px 10px;font-size:12px;margin-bottom:8px;">⚠️ ${esc(sub.warningMessage)}</div>` : ""}
        <button type="button" class="btn btn-sm ${isDone || isLate ? "btn-outline" : "btn-purple"} btn-block" data-open-quiz="${q.id}">
          ${isDone ? "📄 Lihat Hasil & Nilai" : (isLate ? "⚠️ Lihat Peringatan" : "✍️ Kerjakan Soal Sekarang")}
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
    dismissRelatedNotifications(quizId);

    await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
    const existing = state.quizSubmissions.find((s) => s.quizId === quizId && s.studentId === state.user.id);
    if (!existing && DB.nowMs() <= new Date(quiz.deadlineAt).getTime()) {
      await DB.recordQuizOpened(quiz, state.user);
    } else if (existing && existing.answers) {
      state.studentQuizAnswers = { ...existing.answers };
    }
    renderSiswaShell();
  }

  function renderSiswaQuizzes(container) {
    if (state.takingQuizId) {
      const quiz = state.quizzes.find((q) => q.id === state.takingQuizId);
      if (!quiz) { state.takingQuizId = null; renderSiswaQuizzes(container); return; }
      const sub = state.quizSubmissions.find((s) => s.quizId === quiz.id && s.studentId === state.user.id);
      const cd = formatCountdown(quiz.deadlineAt);
      const isDone = sub && sub.status === "submitted";
      const isLate = (sub && sub.status === "late_missed") || (!isDone && cd.expired);

      container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <button type="button" class="btn btn-xs btn-outline" id="sq-back">← Daftar Soal</button>
            <span class="pill pill-purple">${esc(quiz.subjectName)}</span>
          </div>
          <h2 style="margin:6px 0 4px;font-size:17px;">${esc(quiz.title)}</h2>
          <div class="countdown-bar ${isDone ? "done" : (isLate ? "expired" : "")}" ${!isDone && !isLate ? `data-countdown="${esc(quiz.deadlineAt)}"` : ""}>
            ${isDone ? `✅ Selesai · Nilai Anda: ${sub.score}` : (isLate ? "⚠️ WAKTU HABIS — TERLAMBAT!" : "⏱ Sisa Waktu: " + cd.text)}
          </div>
          ${quiz.videoUrl && window.KelasKitaBuildVideoHtml ? window.KelasKitaBuildVideoHtml(quiz.videoUrl, "Video Soal: " + quiz.title) : ""}
          <div class="doc-reader" style="font-size:13px;color:#334155;">${quiz.descriptionHtml || ""}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">
            👨‍🏫 ${esc(quiz.teacherName)} · Batas: ${formatDateTime(quiz.deadlineAt)}
          </div>
        </div>

        ${isLate ? `
          <div class="alert-box alert-danger">
            <div style="font-size:24px;">🚨</div>
            <div>
              <b>PERINGATAN KERAS: BATAS WAKTU TERLEWATI!</b><br/>
              ${esc((sub && sub.warningMessage) || "Anda tidak menyelesaikan soal tepat waktu sehingga mendapat nilai buruk (0).")}<br/>
              <div style="margin-top:6px;font-size:16px;font-weight:800;">Nilai Otomatis: ${(sub && sub.score !== null) ? sub.score : (quiz.latePenaltyScore || 0)} / 100 (BURUK)</div>
            </div>
          </div>
        ` : ""}

        ${isDone ? `
          <div class="alert-box alert-success">
            <div style="font-size:24px;">🏆</div>
            <div>
              <b>Jawaban Berhasil Dikumpulkan!</b><br/>
              Dibuka: ${formatDateTime(sub.openedAt)}<br/>
              Dikumpulkan: ${formatDateTime(sub.submittedAt)}<br/>
              <div style="margin-top:6px;font-size:17px;font-weight:800;">Nilai Anda: ${sub.score} / 100</div>
            </div>
          </div>
        ` : ""}

        ${!isLate && !isDone ? `
          <form id="student-quiz-form">
            ${(quiz.questions || []).map((q, idx) => {
              const qKey = q.id || idx;
              const currentAns = state.studentQuizAnswers[qKey] || "";
              return `
                <div class="card">
                  <div class="item-meta">
                    <span class="pill pill-blue">Soal #${idx + 1}</span>
                    <span class="pill pill-gray">Bobot ${q.points || 20} poin</span>
                  </div>
                  <div class="doc-reader" style="margin-bottom:10px;">${q.promptHtml || ""}</div>

                  ${q.type === "mc" ? `
                    <div>
                      ${["A", "B", "C", "D"].map((opt) => `
                        <label class="option-choice ${currentAns === opt ? "selected" : ""}" data-qopt="${esc(qKey)}" data-val="${opt}">
                          <input type="radio" name="ans_${esc(qKey)}" value="${opt}" ${currentAns === opt ? "checked" : ""} class="hidden" />
                          <span class="option-letter">${opt}</span>
                          <span>${esc((q.options && q.options[opt]) || "")}</span>
                        </label>
                      `).join("")}
                    </div>
                  ` : `
                    <textarea class="form-control" data-qtext="${esc(qKey)}" placeholder="Ketik jawaban Anda di sini...">${esc(currentAns)}</textarea>
                  `}
                </div>
              `;
            }).join("")}

            <button type="submit" class="btn btn-success btn-block" style="padding:13px;">
              ✅ Kumpulkan Jawaban Sekarang
            </button>
          </form>
        ` : ""}
      `;

      document.getElementById("sq-back").onclick = () => {
        state.takingQuizId = null;
        renderSiswaShell();
      };

      const form = document.getElementById("student-quiz-form");
      if (form) {
        form.querySelectorAll("[data-qopt]").forEach((lbl) => {
          lbl.onclick = () => {
            const qk = lbl.dataset.qopt;
            const val = lbl.dataset.val;
            state.studentQuizAnswers[qk] = val;
            form.querySelectorAll(`[data-qopt="${qk}"]`).forEach((o) => {
              o.classList.toggle("selected", o.dataset.val === val);
            });
          };
        });
        form.querySelectorAll("[data-qtext]").forEach((ta) => {
          ta.oninput = () => {
            state.studentQuizAnswers[ta.dataset.qtext] = ta.value;
          };
        });
        form.onsubmit = (ev) => {
          ev.preventDefault();
          showConfirmModal("Kumpulkan jawaban Anda sekarang?", async () => {
            const result = await DB.submitQuizAnswers(quiz, state.user, state.studentQuizAnswers);
            showToast(`Jawaban dikumpulkan! Nilai Anda: ${result.score}`, result.warningIssued ? "error" : "success");
            renderSiswaShell();
          }, "Kumpulkan Jawaban");
        };
      }
      return;
    }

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
    openModal(`
      <div class="card-header">
        <h3 class="card-title">🔔 Pusat Notifikasi Android</h3>
        <button type="button" class="btn btn-xs btn-outline" id="nd-close">✕</button>
      </div>
      ${list.length === 0
        ? `<div class="empty-state"><div class="es-ico">🔕</div><div>Belum ada notifikasi.</div></div>`
        : list.map((n) => {
          const isRead = (n.readBy || []).includes(state.user.id);
          return `
            <div class="item-card ${n.type === "warning" ? "item-warning" : ""}" style="cursor:pointer;${!isRead ? "border-left:4px solid var(--primary);" : ""}" data-click-notif="${n.id}">
              <div class="item-meta">
                <span class="pill ${n.type === "warning" ? "pill-red" : (n.type === "quiz" ? "pill-purple" : "pill-blue")}">${esc(n.type.toUpperCase())}</span>
                <span style="font-size:11px;color:var(--text-muted);">${formatDateTime(n.createdAt)}</span>
                ${!isRead ? `<span class="pill pill-red">Baru</span>` : ""}
              </div>
              <div style="font-weight:800;font-size:13.5px;">${esc(n.title)}</div>
              <div style="font-size:12.5px;color:#334155;margin-top:2px;">${esc(n.body)}</div>
            </div>
          `;
        }).join("")}
    `);

    document.getElementById("nd-close").onclick = closeModal;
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
          <div style="width:68px;height:68px;margin:0 auto 8px;border-radius:20px;background:var(--primary-soft);display:flex;align-items:center;justify-content:center;font-size:34px;">
            ${isGuru ? "👨‍🏫" : "🎒"}
          </div>
          <h3 style="margin:0;">${esc(u.namaLengkap)}</h3>
          <span class="pill pill-blue" style="margin-top:4px;">${isGuru ? "Akun Guru" : "Akun Siswa"}</span>
        </div>

        <div class="track-row"><span class="track-sub">${isGuru ? "NISP" : "NISN"}</span><b>${esc(isGuru ? u.nisp : u.nisn)}</b></div>
        <div class="track-row"><span class="track-sub">Nama Lengkap</span><b>${esc(u.namaLengkap)}</b></div>
        <div class="track-row"><span class="track-sub">TTL</span><b>${esc(u.ttl || "-")}</b></div>
        <div class="track-row"><span class="track-sub">Alamat</span><b style="text-align:right;max-width:60%;">${esc(u.alamat || "-")}</b></div>
        <div class="track-row"><span class="track-sub">${isGuru ? "Wali Kelas" : "Kelas"}</span><b>${esc(isGuru ? u.waliKelas : u.kelas)}</b></div>
        <div class="track-row"><span class="track-sub">No. HP</span><b>${esc(u.noHp || "-")}</b></div>
        <div class="track-row"><span class="track-sub">Versi Aplikasi</span><b>v${esc(APP_INFO.version)}</b></div>
      </div>

      <button type="button" class="btn btn-soft btn-block" id="btn-profile-about" style="margin-bottom:10px;">
        ℹ️ Tentang Aplikasi (About)
      </button>

      <button type="button" class="btn btn-danger btn-block" id="btn-logout">🚪 Keluar dari Aplikasi</button>
    `;
    document.getElementById("btn-profile-about").onclick = openAboutModal;
    document.getElementById("btn-logout").onclick = () => {
      showConfirmModal("Apakah Anda yakin ingin keluar dari akun?", logout, "Keluar Aplikasi");
    };
  }

  // ================= SHELL DEVELOPER (KHUSUS HENDRO) =================

  function renderDeveloperShell() {
    appEl.innerHTML = `
      <header class="topbar topbar-dev">
        <div class="topbar-left">
          <div class="topbar-avatar">🛠️</div>
          <div>
            <div class="topbar-title">Developer Console — KelasKita</div>
            <div class="topbar-sub">${esc(state.user.email)}</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn btn-xs btn-danger" id="dev-logout">Keluar</button>
        </div>
      </header>

      <main class="main-content" id="dev-main"></main>

      <nav class="bottom-nav">
        <button type="button" class="nav-item ${state.devTab === "overview" ? "active" : ""}" data-dtab="overview">
          <span class="nav-ic">📊</span><span>Ringkasan</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "users" ? "active" : ""}" data-dtab="users">
          <span class="nav-ic">👥</span><span>Akun</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "content" ? "active" : ""}" data-dtab="content">
          <span class="nav-ic">📚</span><span>Konten</span>
        </button>
        <button type="button" class="nav-item ${state.devTab === "firestore" ? "active" : ""}" data-dtab="firestore">
          <span class="nav-ic">🔥</span><span>Firestore</span>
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

    if (state.devTab === "overview") {
      container.innerHTML = `
        <div class="alert-box alert-info">
          <div>
            <b>Status Koneksi Firestore:</b> ${state.dbMode === "cloud" ? "☁️ Terhubung Firebase Cloud Firestore" : "⚡ Mode Firestore Lokal (Emulator Sandbox)"}<br/>
            <span style="font-size:11.5px;">Akses halaman ini tersembunyi (7x ketuk logo di halaman login / Ctrl+Shift+D).</span>
          </div>
        </div>
        <div class="stats-grid">
          <div class="stat-card"><div class="stat-icon" style="background:var(--primary-soft);">👨‍🏫</div><div><div class="stat-val">${gurus.length}</div><div class="stat-lbl">Total Guru</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--emerald-soft);">🎒</div><div><div class="stat-val">${siswas.length}</div><div class="stat-lbl">Total Siswa</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--purple-soft);">📘</div><div><div class="stat-val">${state.materials.length}</div><div class="stat-lbl">Total Materi</div></div></div>
          <div class="stat-card"><div class="stat-icon" style="background:var(--amber-soft);">📝</div><div><div class="stat-val">${state.quizzes.length}</div><div class="stat-lbl">Total Soal</div></div></div>
        </div>
        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Kontrol Cepat Developer</h4>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-warning" id="dev-enforce">⏱ Jalankan Cek Deadline</button>
            <button type="button" class="btn btn-sm btn-danger" id="dev-reset">🔄 Reset Data Demo</button>
          </div>
        </div>
      `;
      document.getElementById("dev-enforce").onclick = async () => {
        const cnt = await DB.enforceQuizDeadlines();
        showToast(`Pengecekan selesai. ${cnt} peringatan keterlambatan diterbitkan.`, "success");
      };
      document.getElementById("dev-reset").onclick = () => {
        showConfirmModal("Reset seluruh database lokal ke data demo awal?", () => {
          DB.resetDemoData();
          showToast("Database demo berhasil direset!", "success");
        }, "Reset Data Demo");
      };
    } else if (state.devTab === "users") {
      container.innerHTML = `
        <div class="card">
          <input type="text" class="form-control" id="dev-search-user" value="${esc(state.devSearch)}" placeholder="Cari nama, NISP, NISN, atau kelas..." />
        </div>
        <div class="card" id="dev-users-list-card"></div>
      `;
      const renderDevUsersList = () => {
        const listCard = document.getElementById("dev-users-list-card");
        if (!listCard) return;
        const filtered = state.users.filter((u) => {
          if (!state.devSearch) return true;
          const q = state.devSearch.toLowerCase();
          return (u.namaLengkap || "").toLowerCase().includes(q)
            || (u.nisp || "").includes(q)
            || (u.nisn || "").includes(q)
            || (u.kelas || u.waliKelas || "").toLowerCase().includes(q);
        });
        listCard.innerHTML = `
          <h4 class="card-title" style="margin-bottom:8px;">Semua Akun Terdaftar (${filtered.length})</h4>
          ${filtered.map((u) => `
            <div class="track-row">
              <div>
                <div class="track-name">
                  ${u.role === "guru" ? "👨‍🏫" : "🎒"} ${esc(u.namaLengkap)}
                  <span class="pill ${u.role === "guru" ? "pill-blue" : "pill-green"}">${u.role === "guru" ? "Wali " + esc(u.waliKelas) : "Kelas " + esc(u.kelas)}</span>
                </div>
                <div class="track-sub">${u.role === "guru" ? "NISP: " + esc(u.nisp) : "NISN: " + esc(u.nisn)} · HP: ${esc(u.noHp)} · Pass: <code>${esc(u.password)}</code></div>
              </div>
              <button type="button" class="btn btn-xs btn-danger" data-del-user="${u.id}">Hapus</button>
            </div>
          `).join("") || `<div class="empty-state">Tidak ada akun yang cocok.</div>`}
        `;
        listCard.querySelectorAll("[data-del-user]").forEach((btn) => {
          btn.onclick = () => {
            showConfirmModal("Hapus akun ini secara permanen?", async () => {
              await DB.deleteDoc("users", btn.dataset.delUser);
              showToast("Akun dihapus.");
            }, "Hapus Akun");
          };
        });
      };
      renderDevUsersList();
      document.getElementById("dev-search-user").oninput = (ev) => {
        state.devSearch = ev.target.value;
        renderDevUsersList();
      };
    } else if (state.devTab === "content") {
      container.innerHTML = `
        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Seluruh Materi (${state.materials.length})</h4>
          ${state.materials.map((m) => `
            <div class="track-row">
              <div>
                <div class="track-name">${esc(m.title)}</div>
                <div class="track-sub">${esc(m.subjectName)} · Kelas ${esc(m.targetClass)} · ${esc(m.teacherName)}</div>
              </div>
              <span class="pill ${m.status === "sent" ? "pill-green" : "pill-amber"}">${esc(m.status)}</span>
            </div>
          `).join("") || "<div class='empty-state'>Kosong</div>"}
        </div>
        <div class="card">
          <h4 class="card-title" style="margin-bottom:8px;">Seluruh Paket Soal (${state.quizzes.length})</h4>
          ${state.quizzes.map((q) => `
            <div class="track-row">
              <div>
                <div class="track-name">${esc(q.title)}</div>
                <div class="track-sub">${esc(q.subjectName)} · Kelas ${esc(q.targetClass)} · Deadline: ${formatDateTime(q.deadlineAt)}</div>
              </div>
              <span class="pill pill-purple">${(q.questions || []).length} soal</span>
            </div>
          `).join("") || "<div class='empty-state'>Kosong</div>"}
        </div>
      `;
    } else if (state.devTab === "firestore") {
      const currentCfg = window.getKelasKitaFirebaseConfig ? window.getKelasKitaFirebaseConfig() : null;
      container.innerHTML = `
        <div class="card">
          <h4 class="card-title" style="margin-bottom:6px;">🔥 Konfigurasi Firebase (Auth + Cloud Firestore)</h4>
          <p style="font-size:12px;color:var(--text-muted);margin-top:0;">
            Tempel <b>firebaseConfig</b> dari Firebase Console Anda (format JSON maupun kode JS <code>const firebaseConfig = {...};</code> keduanya didukung otomatis!).
          </p>
          <div class="form-group">
            <label class="form-label">firebaseConfig</label>
            <textarea class="form-control" id="dev-fb-json" style="font-family:Consolas,monospace;font-size:11.5px;min-height:135px;" placeholder='{\n  "apiKey": "AIza...",\n  "authDomain": "kelaskita.firebaseapp.com",\n  "projectId": "kelaskita",\n  "storageBucket": "kelaskita.appspot.com",\n  "messagingSenderId": "123456",\n  "appId": "1:123456:web:abc"\n}'>${currentCfg ? JSON.stringify(currentCfg, null, 2) : ""}</textarea>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="dev-save-fb">💾 Simpan &amp; Hubungkan Cloud</button>
            <button type="button" class="btn btn-outline" id="dev-clear-fb">Gunakan Mode Lokal</button>
          </div>
        </div>

        <div class="card">
          <h4 class="card-title" style="margin-bottom:6px;">Struktur Firebase Auth &amp; Firestore</h4>
          <div class="code-box">Firebase Auth (Email/Password tanpa OTP):
 ├── Guru NISP  -> guru.&lt;nisp&gt;@kelaskita.app
 ├── Siswa NISN -> siswa.&lt;nisn&gt;@kelaskita.app
 └── Developer  -> hendro84.kemasan@gmail.com

Firestore Collections:
 ├── users             (guru_&lt;nisp&gt;, siswa_&lt;nisn&gt;)
 ├── subjects          (mata pelajaran)
 ├── materials         (materi HTML ala MS Word + kelas)
 ├── quizzes           (soal + durasi + deadlineAt + penalti)
 ├── material_logs     (waktu siswa membuka materi)
 ├── quiz_submissions  (waktu buka, selesai, nilai, peringatan)
 └── notifications     (notifikasi real-time per kelas)</div>
        </div>
      `;

      document.getElementById("dev-save-fb").onclick = () => {
        try {
          let raw = document.getElementById("dev-fb-json").value.trim();
          const match = raw.match(/\{[\s\S]*\}/);
          if (!match) throw new Error("Objek { ... } firebaseConfig tidak ditemukan.");
          // Dukung baik JSON standar maupun salinan JS object dari Firebase Console
          const jsonReady = match[0]
            .replace(/,\s*}/g, "}")
            .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
            .replace(/'/g, '"');
          const parsed = JSON.parse(jsonReady);
          if (!parsed.apiKey || !parsed.projectId) {
            throw new Error("Config harus memuat apiKey dan projectId.");
          }
          window.saveKelasKitaFirebaseConfig(parsed);
          showToast("Konfigurasi Firebase disimpan! Menghubungkan ke Cloud...", "success");
          setTimeout(() => window.location.reload(), 800);
        } catch (err) {
          showToast("Format config tidak valid: " + err.message, "error");
        }
      };

      document.getElementById("dev-clear-fb").onclick = () => {
        window.saveKelasKitaFirebaseConfig(null);
        showToast("Beralih ke Mode Firestore Lokal...", "success");
        setTimeout(() => window.location.reload(), 600);
      };
    }
  }

  // ================= LIVE COUNTDOWN & DEADLINE TICKER =================

  function startRealtimeTicker() {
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

      // Jalankan pengecek deadline memakai data real-time di memori (0 extra Firestore read!)
      if (state.user && state.quizzes.length) {
        await DB.enforceQuizDeadlines(state.quizzes, state.users, state.quizSubmissions);
      }
    }, 1500);
  }

  // ================= BOOTSTRAP APLIKASI =================

  async function bootstrap() {
    state.dbMode = await DB.init(DEVICE_SLOT);
    state.classes = await DB.getAllClasses();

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
