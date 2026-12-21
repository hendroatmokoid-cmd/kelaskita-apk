/**
 * KelasKita Firebase Service (Dual-Mode: Firebase Auth + Cloud Firestore, & Local Realtime Engine)
 *
 * Mekanisme Firebase Authentication (Tanpa OTP):
 * - Guru (NISP)  -> otomatis dipetakan ke email internal: guru.<nisp>@kelaskita.app
 * - Siswa (NISN) -> otomatis dipetakan ke email internal: siswa.<nisn>@kelaskita.app
 * - Developer    -> email asli hendro84.kemasan@gmail.com
 *
 * Struktur Koleksi Firestore:
 * - users             : Biodata Guru (guru_<nisp>) & Siswa (siswa_<nisn>)
 * - subjects          : Daftar Mata Pelajaran
 * - materials         : Materi Pelajaran (Rich Text HTML ala MS Word)
 * - quizzes           : Paket Soal + Batas Waktu + Kunci Jawaban
 * - material_logs     : Pelacakan kapan siswa membuka materi
 * - quiz_submissions  : Pelacakan kapan siswa membuka, mengerjakan, mengumpulkan, atau terlambat
 * - notifications     : Notifikasi Android real-time ke kelas tujuan / siswa
 */
(function (global) {
  "use strict";

  const STORAGE_PREFIX = "kelaskita_fs_v1_";
  const COLLECTIONS = [
    "users",
    "approval_status",
    "allowed_ids",
    "app_config",
    "settings",
    "subjects",
    "materials",
    "quizzes",
    "material_logs",
    "quiz_submissions",
    "notifications",
    "payments",
    "api_key_pool",
    "library_books",
    "library_unlocks",
    "prestasi",
    "announcements"
  ];

  // Akun khusus developer (TIDAK ditampilkan di halaman login aplikasi)
  const DEVELOPER_ACCOUNT = {
    id: "dev_hendro84",
    role: "developer",
    email: "hendro84.kemasan@gmail.com",
    passwordHash: "kemasan84",
    namaLengkap: "Hendro Atmoko (Developer)",
    createdAt: "2026-01-01T00:00:00.000Z"
  };

  // Daftar kelas khusus jenjang MTs (Madrasah Tsanawiyah: Kelas 7, 8, 9)
  const DEFAULT_CLASSES = [
    "7A", "7B", "7C", "7D",
    "8A", "8B", "8C", "8D",
    "9A", "9B", "9C", "9D"
  ];

  // Daftar Mata Pelajaran lengkap Kurikulum MTs (Kemenag RI: Rumpun PAI, Bahasa Arab & Umum)
  const DEFAULT_SUBJECTS = [
    { id: "sub_qh", name: "Al-Qur'an Hadis", color: "#059669", icon: "📖" },
    { id: "sub_aa", name: "Akidah Akhlak", color: "#10B981", icon: "🕌" },
    { id: "sub_fikih", name: "Fikih", color: "#0D9488", icon: "⚖️" },
    { id: "sub_ski", name: "Sejarah Kebudayaan Islam (SKI)", color: "#B45309", icon: "🏛️" },
    { id: "sub_barab", name: "Bahasa Arab", color: "#047857", icon: "🌙" },
    { id: "sub_ppkn", name: "Pendidikan Pancasila (PPKn)", color: "#DC2626", icon: "🇮🇩" },
    { id: "sub_bind", name: "Bahasa Indonesia", color: "#E11D48", icon: "📚" },
    { id: "sub_mtk", name: "Matematika", color: "#2563EB", icon: "📐" },
    { id: "sub_ipa", name: "IPA (Ilmu Pengetahuan Alam)", color: "#16A34A", icon: "🔬" },
    { id: "sub_ips", name: "IPS (Ilmu Pengetahuan Sosial)", color: "#D97706", icon: "🌍" },
    { id: "sub_bing", name: "Bahasa Inggris", color: "#7C3AED", icon: "🌐" },
    { id: "sub_sbk", name: "Seni Budaya & Prakarya", color: "#DB2777", icon: "🎨" },
    { id: "sub_pjok", name: "PJOK (Penjasorkes)", color: "#EA580C", icon: "⚽" },
    { id: "sub_inf", name: "Informatika (TIK)", color: "#0891B2", icon: "💻" },
    { id: "sub_bjawa", name: "Bahasa Jawa / Muatan Lokal", color: "#6D28D9", icon: "🎭" },
    { id: "sub_tahfidz", name: "Tahfidz Al-Qur'an", color: "#15803D", icon: "✨" }
  ];

  function sanitizeId(raw) {
    return String(raw || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
  }

  function mapFirebaseAuthError(err) {
    const code = (err && err.code) || "";
    if (code === "auth/email-already-in-use") return "NISP/NISN ini sudah terdaftar. Silakan langsung Masuk Akun.";
    if (code === "auth/weak-password") return "Password terlalu pendek. Minimal 6 karakter.";
    if (code === "auth/user-not-found" || code === "auth/invalid-credential" || code === "auth/wrong-password") {
      return "NISP/NISN atau Password tidak cocok. Pastikan sudah mendaftar terlebih dahulu.";
    }
    if (code === "auth/operation-not-allowed") {
      return "Layanan pendaftaran akun belum diaktifkan oleh pengelola aplikasi.";
    }
    if (code === "auth/operation-not-supported-in-this-environment") {
      return "Buka Emulator menggunakan BUKA_EMULATOR.bat agar layanan login berjalan penuh.";
    }
    if (code === "auth/network-request-failed") {
      return "Tidak ada koneksi internet. Periksa jaringan Anda lalu coba lagi.";
    }
    return "Gagal memproses autentikasi. Silakan coba beberapa saat lagi.";
  }

  class KelasKitaService {
    constructor() {
      this.mode = "local"; // "cloud" | "local"
      this.db = null;
      this.auth = null;
      this.projectId = null;
      this.listeners = new Map();
      this.lastVersion = "";
      this.channel = null;
      this.initialized = false;
      this._enforcingDeadlines = false;
      this._enforcingPro = false;
      this._enforcedSubIds = new Set();
    }

    nowMs() {
      const offset = parseInt(localStorage.getItem(STORAGE_PREFIX + "time_offset_ms") || "0", 10);
      return Date.now() + (isNaN(offset) ? 0 : offset);
    }

    nowISO() {
      return new Date(this.nowMs()).toISOString();
    }

    getTimeOffsetMs() {
      const offset = parseInt(localStorage.getItem(STORAGE_PREFIX + "time_offset_ms") || "0", 10);
      return isNaN(offset) ? 0 : offset;
    }

    async init(deviceSlot = "main") {
      if (this.initialized) return this.mode;

      const cfg = global.getKelasKitaFirebaseConfig ? global.getKelasKitaFirebaseConfig() : null;
      const isEmbeddedEmulator = global.self !== global.top;
      const isFileProto = global.location && global.location.protocol === "file:";

      if (cfg && typeof global.firebase !== "undefined" && global.firebase.firestore && global.firebase.auth) {
        try {
          const appName = "kelaskita_" + deviceSlot;
          let fbApp = (global.firebase.apps || []).find((a) => a.name === appName);
          if (!fbApp) {
            fbApp = global.firebase.initializeApp(cfg, appName);
          }
          this.db = fbApp.firestore();
          this.auth = fbApp.auth();
          this.projectId = cfg.projectId;

          // Di dalam Dual-Phone Emulator (iframe) atau file://, gunakan Persistence.NONE
          // agar HP Guru & HP Siswa masing-masing punya sesi independen!
          if (isEmbeddedEmulator || isFileProto) {
            await this.auth.setPersistence(global.firebase.auth.Auth.Persistence.NONE);
          } else {
            await this.auth.setPersistence(global.firebase.auth.Auth.Persistence.LOCAL);
            // Aktifkan Cache Offline agar hemat kuota baca di paket Spark
            try {
              this.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
            } catch (pe) {}
          }

          this.mode = "cloud";
          this.apiKey = cfg.apiKey;
        } catch (err) {
          this.mode = "local";
        }
      } else {
        this.mode = "local";
      }

      if (this.mode === "local") {
        this._ensureSeedData();
        this._setupLocalRealtimeSync();
      }

      this.initialized = true;
      return this.mode;
    }

    async waitForAuthUser() {
      if (this.mode !== "cloud" || !this.auth) return null;
      return new Promise((resolve) => {
        const unsub = this.auth.onAuthStateChanged((u) => {
          unsub();
          resolve(u || null);
        });
      });
    }

    async ensureCloudDefaults() {
      if (this.mode !== "cloud" || !this.db) return;
      try {
        // Cek 1 dokumen mapel khas MTs (hemat Spark: hanya 1 read)
        const fikihDoc = await this.db.collection("subjects").doc("sub_fikih").get();
        if (!fikihDoc.exists) {
          const batch = this.db.batch();
          DEFAULT_SUBJECTS.forEach((s) => {
            batch.set(this.db.collection("subjects").doc(s.id), { ...s, createdBy: "system" }, { merge: true });
          });
          await batch.commit();
        }
      } catch (e) {
        console.warn("[KelasKita] Gagal seed mata pelajaran MTs default ke Cloud:", e);
      }
    }

    _setupLocalRealtimeSync() {
      try {
        if (typeof BroadcastChannel !== "undefined") {
          this.channel = new BroadcastChannel("kelaskita_firestore_sync");
          this.channel.onmessage = (ev) => {
            const col = ev.data && ev.data.collection;
            this._notifyLocalListeners(col);
          };
        }
      } catch (e) {}

      global.addEventListener("storage", (ev) => {
        if (ev.key && ev.key.startsWith(STORAGE_PREFIX)) {
          const col = ev.key.replace(STORAGE_PREFIX, "");
          this._notifyLocalListeners(col);
        }
      });

      global.addEventListener("message", (ev) => {
        if (ev.data && ev.data.type === "KELASKITA_DB_SYNC") {
          if (ev.data.snapshot) {
            Object.keys(ev.data.snapshot).forEach((k) => {
              localStorage.setItem(k, ev.data.snapshot[k]);
            });
          }
          this._notifyLocalListeners(ev.data.collection || "ALL");
        }
      });

      this.lastVersion = localStorage.getItem(STORAGE_PREFIX + "_version") || "";
      setInterval(() => {
        const cur = localStorage.getItem(STORAGE_PREFIX + "_version") || "";
        if (cur !== this.lastVersion) {
          this.lastVersion = cur;
          this._notifyLocalListeners("ALL");
        }
      }, 1000);
    }

    _broadcastChange(collectionName) {
      const ver = String(Date.now()) + "_" + Math.random().toString(36).slice(2, 6);
      localStorage.setItem(STORAGE_PREFIX + "_version", ver);
      this.lastVersion = ver;

      if (this.channel) {
        try {
          this.channel.postMessage({ collection: collectionName, version: ver });
        } catch (e) {}
      }

      try {
        if (global.parent && global.parent !== global) {
          const snapshot = {};
          if (collectionName && collectionName !== "ALL" && collectionName !== "__time__") {
            const k = STORAGE_PREFIX + collectionName;
            const val = localStorage.getItem(k);
            if (val !== null) snapshot[k] = val;
          } else {
            COLLECTIONS.forEach((c) => {
              const k = STORAGE_PREFIX + c;
              const val = localStorage.getItem(k);
              if (val !== null) snapshot[k] = val;
            });
            const offKey = STORAGE_PREFIX + "time_offset_ms";
            const offVal = localStorage.getItem(offKey);
            if (offVal !== null) snapshot[offKey] = offVal;
          }
          global.parent.postMessage({
            type: "KELASKITA_DB_SYNC",
            collection: collectionName,
            version: ver,
            snapshot
          }, "*");
        }
      } catch (e) {}

      this._notifyLocalListeners(collectionName);
    }

    _notifyLocalListeners(collectionName) {
      if (!collectionName || collectionName === "ALL" || collectionName === "_version" || collectionName === "__time__") {
        this.listeners.forEach((callbacks, col) => {
          const docs = this._readLocalCollection(col);
          callbacks.forEach((cb) => {
            try { cb(docs); } catch (e) { console.error(e); }
          });
        });
      } else if (this.listeners.has(collectionName)) {
        const docs = this._readLocalCollection(collectionName);
        this.listeners.get(collectionName).forEach((cb) => {
          try { cb(docs); } catch (e) { console.error(e); }
        });
      }
    }

    _readLocalCollection(name) {
      try {
        const raw = localStorage.getItem(STORAGE_PREFIX + name);
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    }

    _writeLocalCollection(name, items) {
      localStorage.setItem(STORAGE_PREFIX + name, JSON.stringify(items));
      this._broadcastChange(name);
    }

    generateId(prefix = "doc") {
      return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }

    // ================= CRUD FIRESTORE GENERIK =================

    async getAll(collectionName) {
      if (this.mode === "cloud" && this.db) {
        const snap = await this.db.collection(collectionName).get();
        return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      }
      return this._readLocalCollection(collectionName);
    }

    async getById(collectionName, id) {
      if (this.mode === "cloud" && this.db) {
        const doc = await this.db.collection(collectionName).doc(id).get();
        return doc.exists ? { ...doc.data(), id: doc.id } : null;
      }
      const items = this._readLocalCollection(collectionName);
      return items.find((item) => item.id === id) || null;
    }

    async setDoc(collectionName, id, data) {
      const payload = { ...data, id };
      if (this.mode === "cloud" && this.db) {
        await this.db.collection(collectionName).doc(id).set(payload, { merge: true });
        return payload;
      }
      const items = this._readLocalCollection(collectionName);
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) items[idx] = { ...items[idx], ...payload };
      else items.push(payload);
      this._writeLocalCollection(collectionName, items);
      return payload;
    }

    async addDoc(collectionName, data) {
      const id = data.id || this.generateId(collectionName.slice(0, 3));
      const payload = { ...data, id, createdAt: data.createdAt || this.nowISO() };
      return this.setDoc(collectionName, id, payload);
    }

    async updateDoc(collectionName, id, patch) {
      if (this.mode === "cloud" && this.db) {
        await this.db.collection(collectionName).doc(id).set(patch, { merge: true });
        return this.getById(collectionName, id);
      }
      const items = this._readLocalCollection(collectionName);
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) {
        items[idx] = { ...items[idx], ...patch };
        this._writeLocalCollection(collectionName, items);
        return items[idx];
      }
      return null;
    }

    async deleteDoc(collectionName, id) {
      if (this.mode === "cloud" && this.db) {
        await this.db.collection(collectionName).doc(id).delete();
        return true;
      }
      const items = this._readLocalCollection(collectionName).filter((i) => i.id !== id);
      this._writeLocalCollection(collectionName, items);
      return true;
    }

    async getBackgroundAuthCredentials() {
      if (this.mode !== "cloud" || !this.auth || !this.auth.currentUser) return null;
      try {
        const u = this.auth.currentUser;
        const idToken = await u.getIdToken(false);
        return {
          idToken: idToken || "",
          refreshToken: u.refreshToken || "",
          apiKey: this.apiKey || "",
          projectId: this.projectId || ""
        };
      } catch (e) {
        return null;
      }
    }

    subscribe(collectionName, callback) {
      if (this.mode === "cloud" && this.db) {
        const unsub = this.db.collection(collectionName).onSnapshot(
          (snap) => {
            const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            callback(docs);
          },
          () => {}
        );
        return unsub;
      }

      if (!this.listeners.has(collectionName)) {
        this.listeners.set(collectionName, new Set());
      }
      this.listeners.get(collectionName).add(callback);
      callback(this._readLocalCollection(collectionName));

      return () => {
        const set = this.listeners.get(collectionName);
        if (set) set.delete(callback);
      };
    }

    subscribeWhere(collectionName, field, value, callback) {
      if (this.mode === "cloud" && this.db) {
        const unsub = this.db.collection(collectionName).where(field, "==", value).onSnapshot(
          (snap) => {
            const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            callback(docs);
          },
          () => {}
        );
        return unsub;
      }
      return this.subscribe(collectionName, (docs) => {
        callback(docs.filter((d) => d[field] === value));
      });
    }

    // ================= VALIDASI WHITELIST NISP & NISN =================

    async verifyAllowedId(role, code) {
      const clean = sanitizeId(code);
      if (!clean) {
        throw new Error(role === "guru"
          ? "NISP tidak terdaftar, silahkan hubungi developer."
          : "NISN tidak terdaftar, silahkan hubungi developer.");
      }
      const docId = `${role}_${clean}`;
      const entry = await this.getById("allowed_ids", docId);
      if (!entry || entry.active === false) {
        throw new Error(role === "guru"
          ? "NISP tidak terdaftar, silahkan hubungi developer."
          : "NISN tidak terdaftar, silahkan hubungi developer.");
      }
      return entry;
    }

    async saveAllowedId({ role, code, note = "", oldId = null }) {
      const clean = sanitizeId(code);
      if (!clean) throw new Error("Nomor NISP/NISN tidak boleh kosong.");
      const newId = `${role}_${clean}`;
      if (oldId && oldId !== newId) {
        await this.deleteDoc("allowed_ids", oldId);
      }
      return this.setDoc("allowed_ids", newId, {
        role,
        code: clean,
        note: (note || "").trim(),
        active: true,
        updatedAt: this.nowISO(),
        createdAt: this.nowISO()
      });
    }

    async getSchoolHeader() {
      const doc = await this.getById("settings", "school_header");
      return doc || {
        id: "school_header",
        namaSekolah: "SMP NEGERI 1 CONTOH",
        alamatSekolah: "Jl. Pendidikan No. 1, Sukoharjo",
        kelasInfo: "Tahun Pelajaran 2026/2027",
        kepalaSekolah: "",
        telepon: ""
      };
    }

    async saveSchoolHeader(data) {
      return this.setDoc("settings", "school_header", {
        namaSekolah: (data.namaSekolah || "").trim(),
        alamatSekolah: (data.alamatSekolah || "").trim(),
        kelasInfo: (data.kelasInfo || "").trim(),
        kepalaSekolah: (data.kepalaSekolah || "").trim(),
        telepon: (data.telepon || "").trim(),
        updatedAt: this.nowISO()
      });
    }

    async getAppVersionConfig() {
      const doc = await this.getById("app_config", "version");
      return doc || {
        id: "version",
        latestVersion: "2.0.0",
        downloadUrl: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk",
        downloadUrlGuru: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Guru.apk",
        downloadUrlSiswa: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk",
        downloadUrlDeveloper: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Developer.apk",
        releaseNotes: "Pembaruan KelasKita Suite (3 Aplikasi Terpisah: Guru, Siswa, Developer).",
        forceUpdate: false
      };
    }

    async saveAppVersionConfig(data) {
      return this.setDoc("app_config", "version", {
        latestVersion: (data.latestVersion || "2.0.0").trim(),
        downloadUrl: (data.downloadUrl || data.downloadUrlSiswa || "").trim(),
        downloadUrlGuru: (data.downloadUrlGuru || "").trim(),
        downloadUrlSiswa: (data.downloadUrlSiswa || "").trim(),
        downloadUrlDeveloper: (data.downloadUrlDeveloper || "").trim(),
        releaseNotes: (data.releaseNotes || "").trim(),
        forceUpdate: !!data.forceUpdate,
        updatedAt: this.nowISO()
      });
    }

    async getAppThemes() {
      const doc = await this.getById("app_config", "themes");
      return doc || {
        id: "themes",
        guru: { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: "KelasKita Guru", welcomeBanner: "" },
        siswa: { primary: "#059669", primaryDark: "#065F46", appTitle: "KelasKita Siswa", welcomeBanner: "" },
        developer: { primary: "#334155", primaryDark: "#0F172A", appTitle: "KelasKita Developer", welcomeBanner: "" }
      };
    }

    async saveAppThemes(themes) {
      return this.setDoc("app_config", "themes", {
        guru: themes.guru || { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: "KelasKita Guru", welcomeBanner: "" },
        siswa: themes.siswa || { primary: "#059669", primaryDark: "#065F46", appTitle: "KelasKita Siswa", welcomeBanner: "" },
        developer: themes.developer || { primary: "#334155", primaryDark: "#0F172A", appTitle: "KelasKita Developer", welcomeBanner: "" },
        updatedAt: this.nowISO()
      });
    }

    async getAiProConfig() {
      const doc = await this.getById("app_config", "ai_pro");
      const defaults = {
        id: "ai_pro",
        enabled: false,
        apiKey: "",
        priceAi: 100000,
        priceNotif: 75000,
        bundleDiscountPct: 35,
        paymentInfo: "Transfer ke Rekening BCA (0941487423) atau GoPay / OVO / DANA (085725157969) a.n. Hendro Atmoko lalu unggah bukti transfer di aplikasi.",
        manualPayEnabled: true,
        qrisImageUrl: "",
        bankName: "BCA",
        bankAccountNumber: "0941487423",
        bankAccountHolder: "Hendro Atmoko",
        gopayNumber: "085725157969",
        ovoNumber: "085725157969",
        danaNumber: "085725157969",
        ewalletHolder: "Hendro Atmoko",
        waNumber: "085725157969",
        defaultAiDays: 30,
        defaultNotifDays: 30,
        tripayEnabled: false,
        tripayWorkerUrl: "https://pay.mediakemasan.web.id",
        tripayQrisForBooks: true,
        tripayQrisForPro: false
      };
      if (!doc) return defaults;
      return {
        ...defaults,
        ...doc,
        bankName: (doc.bankName || "").trim() || defaults.bankName,
        bankAccountNumber: (doc.bankAccountNumber || "").trim() || defaults.bankAccountNumber,
        bankAccountHolder: (doc.bankAccountHolder || "").trim() || defaults.bankAccountHolder,
        gopayNumber: (doc.gopayNumber || "").trim() || defaults.gopayNumber,
        ovoNumber: (doc.ovoNumber || "").trim() || defaults.ovoNumber,
        danaNumber: (doc.danaNumber || "").trim() || defaults.danaNumber,
        ewalletHolder: (doc.ewalletHolder || "").trim() || defaults.ewalletHolder,
        tripayWorkerUrl: (doc.tripayWorkerUrl || "").trim() || defaults.tripayWorkerUrl
      };
    }

    async saveAiProConfig(data) {
      return this.setDoc("app_config", "ai_pro", {
        enabled: !!data.enabled,
        apiKey: (data.apiKey || "").trim(),
        priceAi: Math.max(0, Number(data.priceAi) || 100000),
        priceNotif: Math.max(0, Number(data.priceNotif) || 75000),
        bundleDiscountPct: Math.max(0, Math.min(95, Number(data.bundleDiscountPct) || 35)),
        paymentInfo: (data.paymentInfo || "").trim(),
        manualPayEnabled: data.manualPayEnabled !== undefined ? !!data.manualPayEnabled : true,
        qrisImageUrl: data.qrisImageUrl !== undefined ? String(data.qrisImageUrl) : "",
        bankName: (data.bankName || "BCA").trim(),
        bankAccountNumber: (data.bankAccountNumber || "0941487423").trim(),
        bankAccountHolder: (data.bankAccountHolder || "Hendro Atmoko").trim(),
        gopayNumber: (data.gopayNumber || "085725157969").trim(),
        ovoNumber: (data.ovoNumber || "085725157969").trim(),
        danaNumber: (data.danaNumber || "085725157969").trim(),
        ewalletHolder: (data.ewalletHolder || data.bankAccountHolder || "Hendro Atmoko").trim(),
        waNumber: (data.waNumber || "").trim(),
        defaultAiDays: Math.max(1, parseInt(data.defaultAiDays, 10) || 30),
        defaultNotifDays: Math.max(1, parseInt(data.defaultNotifDays, 10) || 30),
        tripayEnabled: !!data.tripayEnabled,
        tripayWorkerUrl: (data.tripayWorkerUrl || "https://pay.mediakemasan.web.id").trim().replace(/\/+$/, ""),
        tripayQrisForBooks: data.tripayQrisForBooks !== undefined ? !!data.tripayQrisForBooks : true,
        tripayQrisForPro: !!data.tripayQrisForPro,
        updatedAt: this.nowISO()
      });
    }

    // ================= PERPUSTAKAAN DIGITAL (BLOGGER FEED + BUKU MANUAL + GRATIS/BERBAYAR) =================

    async getLibraryConfig() {
      const doc = await this.getById("app_config", "library");
      return doc || {
        id: "library",
        enabled: true,
        title: "Perpustakaan Digital MTs Kemasan",
        bloggerUrl: "https://perpusmtskemasan.blogspot.com",
        paidOverrides: {} // { [bookId]: { isPaid: true/false, price: 15000 } }
      };
    }

    async saveLibraryConfig(data) {
      const existing = await this.getLibraryConfig();
      return this.setDoc("app_config", "library", {
        enabled: data.enabled !== undefined ? !!data.enabled : existing.enabled,
        title: (data.title !== undefined ? data.title : existing.title || "Perpustakaan Digital KelasKita MTs").trim(),
        bloggerUrl: (data.bloggerUrl !== undefined ? data.bloggerUrl : existing.bloggerUrl || "").trim().replace(/\/+$/, ""),
        paidOverrides: data.paidOverrides !== undefined ? data.paidOverrides : (existing.paidOverrides || {}),
        updatedAt: this.nowISO()
      });
    }

    /**
     * Ambil daftar buku otomatis dari Feed JSONP Blogger (100% bebas CORS & 0 kuota Firestore Spark!)
     */
    fetchBloggerBooks(bloggerUrl, maxResults = 60) {
      return new Promise((resolve, reject) => {
        const cleanUrl = String(bloggerUrl || "").trim().replace(/\/+$/, "");
        if (!cleanUrl) return resolve([]);

        const cbName = "__kkBloggerCb_" + Date.now() + "_" + Math.floor(Math.random() * 9999);
        const script = document.createElement("script");
        let done = false;

        const cleanup = () => {
          done = true;
          try { delete global[cbName]; } catch (e) { global[cbName] = undefined; }
          if (script.parentNode) script.parentNode.removeChild(script);
        };

        const timer = setTimeout(() => {
          if (!done) {
            cleanup();
            reject(new Error("Waktu koneksi ke Blogger habis. Pastikan URL blog benar & bersifat publik."));
          }
        }, 12000);

        global[cbName] = (feedJson) => {
          clearTimeout(timer);
          cleanup();
          try {
            const entries = (feedJson && feedJson.feed && feedJson.feed.entry) || [];
            const books = entries.map((entry, idx) => {
              const rawId = (entry.id && entry.id.$t) || ("blog_" + idx);
              const postIdMatch = rawId.match(/post-(\d+)/);
              const id = "blog_" + (postIdMatch ? postIdMatch[1] : idx);
              const title = (entry.title && entry.title.$t) || "Buku Tanpa Judul";
              const contentHtml = (entry.content && entry.content.$t) || (entry.summary && entry.summary.$t) || "";
              const publishedAt = (entry.published && entry.published.$t) || "";
              const author = (entry.author && entry.author[0] && entry.author[0].name && entry.author[0].name.$t) || "Perpustakaan MTs";
              const categories = (entry.category || []).map((c) => c.term).filter(Boolean);

              // Deteksi sampul buku HD dari media$thumbnail atau <img> pertama di artikel
              let coverUrl = (entry.media$thumbnail && entry.media$thumbnail.url) || "";
              if (coverUrl) {
                coverUrl = coverUrl.replace(/\/s\d+(-c)?\//, "/s720/").replace(/=s\d+(-c)?/, "=s720");
              } else {
                const imgMatch = contentHtml.match(/<img[^>]+src=["']([^"']+)["']/i);
                if (imgMatch) coverUrl = imgMatch[1];
              }

              // Deteksi otomatis label Blogger: "Berbayar" / "Premium", "Rp5000", & masa sewa "Sewa2Hari" / "2Hari"
              let isPaid = categories.some((t) => /^(berbayar|premium|paid|pro|sewa)$/i.test(t.trim()));
              let price = isPaid ? 15000 : 0;
              let rentDays = 0; // 0 = selamanya, >0 = masa sewa harian (misal 2 hari)
              categories.forEach((t) => {
                const cleanT = t.trim();
                const m = cleanT.match(/^(?:rp|harga[:\s]?)\s*(\d[\d.]*)$/i);
                if (m) {
                  price = parseInt(m[1].replace(/\./g, ""), 10) || 15000;
                  isPaid = price > 0;
                }
                const r = cleanT.match(/^(?:sewa[:\s]?)?(\d+)\s*hari$/i);
                if (r) {
                  rentDays = parseInt(r[1], 10) || 0;
                }
              });

              const plainText = contentHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
              const synopsis = plainText.slice(0, 150) + (plainText.length > 150 ? "..." : "");
              const displayCats = categories.filter((t) => !/^(gratis|free|berbayar|premium|paid|pro|sewa|rp\d.*|harga[:\s]?\d.*|(?:sewa[:\s]?)?\d+\s*hari)$/i.test(t.trim()));

              return {
                id,
                source: "blogger",
                title,
                author,
                category: displayCats[0] || "Umum MTs",
                categories: displayCats,
                coverUrl,
                synopsis,
                contentHtml,
                pdfUrl: "",
                isPaid,
                price,
                rentDays,
                publishedAt
              };
            });
            resolve(books);
          } catch (err) {
            reject(err);
          }
        };

        script.onerror = () => {
          clearTimeout(timer);
          cleanup();
          reject(new Error("Gagal memuat feed Blogger. Periksa URL blog Anda (contoh: https://namablog.blogspot.com)."));
        };

        script.src = `${cleanUrl}/feeds/posts/default?alt=json-in-script&max-results=${maxResults}&callback=${cbName}`;
        document.head.appendChild(script);
      });
    }

    async saveManualLibraryBook(bookData) {
      const id = bookData.id || this.generateId("book");
      return this.setDoc("library_books", id, {
        source: "manual",
        title: (bookData.title || "").trim(),
        author: (bookData.author || "Perpustakaan KelasKita MTs").trim(),
        category: (bookData.category || "Pelajaran MTs").trim(),
        coverUrl: (bookData.coverUrl || "").trim(),
        synopsis: (bookData.synopsis || "").trim(),
        contentHtml: bookData.contentHtml || "",
        pdfUrl: (bookData.pdfUrl || "").trim(),
        isPaid: !!bookData.isPaid,
        price: bookData.isPaid ? Math.max(1000, Number(bookData.price) || 15000) : 0,
        rentDays: bookData.isPaid ? (parseInt(bookData.rentDays, 10) || 0) : 0,
        publishedAt: bookData.publishedAt || this.nowISO(),
        updatedAt: this.nowISO()
      });
    }

    async deleteManualLibraryBook(bookId) {
      return this.deleteDoc("library_books", bookId);
    }

    async submitBookPurchasePayment({ user, book, uniqueCode, totalPay, method, proofImage, senderNote }) {
      const nowIso = this.nowISO();
      const payId = `BOOK_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const doc = {
        id: payId,
        merchantRef: payId,
        type: "book_purchase",
        bookId: book.id,
        bookTitle: book.title,
        rentDays: parseInt(book.rentDays, 10) || 0,
        guruId: user.id, // field user pembayar (bisa guru atau siswa)
        userId: user.id,
        userRole: user.role,
        guruName: user.namaLengkap || "",
        guruNisp: user.role === "guru" ? (user.nisp || "") : (user.nisn || ""),
        plan: "book",
        itemName: `📚 Buku: ${book.title}`,
        method,
        paymentName: method,
        amount: Number(book.price) || 0,
        uniqueCode: Number(uniqueCode) || 0,
        totalPay: Number(totalPay) || Number(book.price) || 0,
        proofImage: proofImage || "",
        senderNote: (senderNote || "").trim(),
        status: "WAITING_CONFIRMATION",
        activated: false,
        createdAt: nowIso
      };
      await this.setDoc("payments", payId, doc);
      await this.sendClassNotification({
        targetClass: null,
        targetUserId: DEVELOPER_ACCOUNT.id,
        type: "pro_request",
        title: `📚 Pembelian Buku Rp ${doc.totalPay.toLocaleString("id-ID")}`,
        body: `${user.namaLengkap} (${user.role}) mengirim bukti bayar untuk buku "${book.title}" via ${method}.`,
        refId: payId,
        senderName: user.namaLengkap
      });
      return doc;
    }

    async unlockBookForUser(userId, bookId, bookTitle = "", rentDays = 0) {
      const uid = `${userId}__${bookId}`;
      const nowMs = this.nowMs();
      const days = parseInt(rentDays, 10) || 0;
      const isRental = days > 0 && days !== 9999;
      const expiresAt = isRental ? new Date(nowMs + days * 86400 * 1000).toISOString() : null;
      await this.setDoc("library_unlocks", uid, {
        userId,
        bookId,
        bookTitle,
        rentDays: isRental ? days : 0,
        unlockedAt: new Date(nowMs).toISOString(),
        expiresAt
      });
      await this.sendClassNotification({
        targetClass: null,
        targetUserId: userId,
        type: "pro_status",
        title: `📚 Buku "${bookTitle || "Perpustakaan"}" Sudah Terbuka!`,
        body: isRental
          ? `Selamat! Sewa buku "${bookTitle}" aktif selama ${days} hari (berlaku s/d ${new Date(expiresAt).toLocaleDateString("id-ID")}). Selamat membaca!`
          : `Selamat! Akses penuh buku "${bookTitle}" di Perpustakaan KelasKita telah diaktifkan. Selamat membaca!`,
        refId: bookId,
        senderName: "Perpustakaan KelasKita"
      });
      return true;
    }

    // ================= UPDATE PROFIL & PASSWORD GURU =================

    async updateOwnProfile(userId, form, currentPassword = "") {
      const existing = await this.getById("users", userId);
      if (!existing) throw new Error("Data profil tidak ditemukan.");
      const newPass = (form.newPassword || "").trim();
      if (newPass && newPass.length < 6) {
        throw new Error("Password baru minimal 6 karakter.");
      }

      // Jika di Cloud mode dan Guru mengganti password, sinkronkan juga ke Firebase Authentication
      if (newPass && this.mode === "cloud" && this.auth && this.auth.currentUser) {
        try {
          await this.auth.currentUser.updatePassword(newPass);
        } catch (err) {
          if (err && err.code === "auth/requires-recent-login" && global.firebase && global.firebase.auth) {
            const oldPwd = currentPassword || existing.password || "";
            if (!oldPwd) throw new Error("Sesi login sudah lama. Silakan logout lalu login ulang sebelum mengganti password.");
            const cred = global.firebase.auth.EmailAuthProvider.credential(this.auth.currentUser.email, oldPwd);
            await this.auth.currentUser.reauthenticateWithCredential(cred);
            await this.auth.currentUser.updatePassword(newPass);
          } else {
            throw new Error("Gagal mengubah password login: " + (err.message || err));
          }
        }
      }

      const patch = {
        namaLengkap: (form.namaLengkap || existing.namaLengkap).trim(),
        ttl: (form.ttl || "").trim(),
        alamat: (form.alamat || "").trim(),
        noHp: (form.noHp || "").trim(),
        updatedAt: this.nowISO()
      };
      if (existing.role === "guru") {
        patch.waliKelas = (form.waliKelas || "").trim().toUpperCase();
      } else {
        patch.kelas = (form.kelas || "").trim().toUpperCase();
      }
      if (newPass) {
        patch.password = newPass;
      }

      return this.updateDoc("users", userId, patch);
    }

    // ================= CRUD MAPEL (GURU & DEVELOPER) =================

    async updateSubject(subjectId, { name, icon, color }) {
      const cleanName = (name || "").trim();
      if (!cleanName) throw new Error("Nama mata pelajaran wajib diisi.");
      return this.updateDoc("subjects", subjectId, {
        name: cleanName,
        icon: (icon || "📘").trim(),
        color: (color || "#2563EB").trim(),
        updatedAt: this.nowISO()
      });
    }

    async deleteSubject(subjectId) {
      return this.deleteDoc("subjects", subjectId);
    }

    // ================= PEMBAYARAN LANGSUNG (QRIS PRIBADI + E-WALLET + REK BANK, 0% ADMIN) =================

    async submitManualPayment({
      guruUser,
      plan = "bundle",
      itemName = "Paket Bundel PRO",
      baseAmount = 0,
      uniqueCode = 0,
      totalPay = 0,
      method = "QRIS / Transfer Bank",
      proofImage = "",
      senderNote = "",
      aiDays = 30,
      notifDays = 30
    }) {
      const nowIso = this.nowISO();
      const payId = `PAY_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const doc = {
        id: payId,
        merchantRef: payId,
        type: "manual",
        guruId: guruUser.id,
        guruName: guruUser.namaLengkap || "",
        guruNisp: guruUser.nisp || "",
        guruHp: guruUser.noHp || "",
        plan,
        itemName,
        method,
        paymentName: method,
        amount: Number(baseAmount) || 0,
        uniqueCode: Number(uniqueCode) || 0,
        totalPay: Number(totalPay) || Number(baseAmount) || 0,
        proofImage: proofImage || "",
        senderNote: (senderNote || "").trim(),
        aiDays: Math.max(1, parseInt(aiDays, 10) || 30),
        notifDays: Math.max(1, parseInt(notifDays, 10) || 30),
        status: "WAITING_CONFIRMATION",
        activated: false,
        createdAt: nowIso
      };
      await this.setDoc("payments", payId, doc);

      await this.updateDoc("users", guruUser.id, {
        proRequested: true,
        proRequestedPlan: plan,
        proRequestedAt: nowIso
      });

      await this.sendClassNotification({
        targetClass: null,
        targetUserId: DEVELOPER_ACCOUNT.id,
        type: "pro_request",
        title: `🧾 Bukti Bayar Masuk Rp ${doc.totalPay.toLocaleString("id-ID")}`,
        body: `Guru ${guruUser.namaLengkap} mengirim bukti pembayaran ${itemName} via ${method}. Cek mutasi & klik 1 tombol untuk mengaktifkan PRO!`,
        refId: payId,
        senderName: guruUser.namaLengkap
      });
      return doc;
    }

    async approveManualPayment(paymentId, { aiDays = null, notifDays = null, autoClaimApiKey = true } = {}) {
      const pay = await this.getById("payments", paymentId);
      if (!pay) throw new Error("Data pembayaran tidak ditemukan.");

      // Jika transaksi pembelian / sewa Buku Perpustakaan Berbayar -> langsung buka akses buku!
      if (pay.type === "book_purchase" && pay.bookId) {
        const targetUid = pay.userId || pay.guruId;
        await this.unlockBookForUser(targetUid, pay.bookId, pay.bookTitle || pay.itemName || "", pay.rentDays || 0);
        await this.updateDoc("payments", paymentId, {
          status: "PAID",
          activated: true,
          paidAt: this.nowISO(),
          paidAmount: Number(pay.totalPay || pay.amount) || 0
        });
        return { claimedFromStock: false, bookUnlocked: true };
      }

      const guru = await this.getById("users", pay.guruId);
      if (!guru) throw new Error("Akun guru tidak ditemukan.");

      const nowMs = this.nowMs();
      const nowIso = new Date(nowMs).toISOString();
      const buyAi = pay.plan === "ai" || pay.plan === "bundle";
      const buyNotif = pay.plan === "notif" || pay.plan === "bundle";

      const useAiDays = Math.max(1, parseInt(aiDays !== null ? aiDays : pay.aiDays, 10) || 30);
      const useNotifDays = Math.max(1, parseInt(notifDays !== null ? notifDays : pay.notifDays, 10) || 30);

      // Pertahankan fitur lain jika guru sudah punya masa aktif yang berjalan
      const prevAiActive = !!guru.proAiEnabled && (
        guru.proAiForever || Number(guru.proAiDays) === 9999 ||
        (guru.proAiExpiresAt && nowMs < new Date(guru.proAiExpiresAt).getTime())
      );
      const prevNotifActive = !!guru.proNotifEnabled && (
        guru.proNotifForever || Number(guru.proNotifDays) === 9999 ||
        (guru.proNotifExpiresAt && nowMs < new Date(guru.proNotifExpiresAt).getTime())
      );

      let customApiKey = null;
      let claimedFromStock = false;
      if (buyAi && autoClaimApiKey && !(guru.customApiKey && String(guru.customApiKey).trim())) {
        const claimed = await this.claimApiKeyFromPool(guru.id, guru.namaLengkap);
        if (claimed && claimed.apiKey) {
          customApiKey = claimed.apiKey;
          claimedFromStock = true;
        }
      }

      await this.saveGuruProFeatures(guru.id, {
        aiEnabled: buyAi ? true : prevAiActive,
        aiDays: buyAi ? useAiDays : (Number(guru.proAiDays) || 30),
        notifEnabled: buyNotif ? true : prevNotifActive,
        notifDays: buyNotif ? useNotifDays : (Number(guru.proNotifDays) || 30),
        customApiKey
      });

      await this.updateDoc("payments", paymentId, {
        status: "PAID",
        activated: true,
        paidAt: nowIso,
        paidAmount: Number(pay.totalPay || pay.amount) || 0,
        claimedFromStock
      });

      return { claimedFromStock };
    }

    async rejectManualPayment(paymentId, reason = "Bukti transfer tidak cocok / mutasi belum masuk") {
      const pay = await this.getById("payments", paymentId);
      if (!pay) return false;
      await this.updateDoc("payments", paymentId, {
        status: "REJECTED",
        rejectReason: reason,
        rejectedAt: this.nowISO()
      });
      await this.sendClassNotification({
        targetClass: null,
        targetUserId: pay.guruId,
        type: "warning",
        title: "⚠️ Bukti Pembayaran Ditolak",
        body: `Pembayaran ${pay.itemName} (Rp ${(pay.totalPay || pay.amount || 0).toLocaleString("id-ID")}) belum dapat diverifikasi: ${reason}. Silakan hubungi Developer.`,
        refId: paymentId,
        senderName: "Developer KelasKita"
      });
      return true;
    }

    // ================= GUDANG / STOK API KEY GEMINI (AUTO-ASSIGN PER GURU) =================

    async addApiKeyStockBulk(rawText, labelPrefix = "") {
      const lines = String(rawText || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length >= 10);
      if (!lines.length) throw new Error("Masukkan minimal 1 API Key yang valid (1 baris = 1 API Key).");

      const existing = await this.getAll("api_key_pool");
      const existingSet = new Set(existing.map((x) => String(x.apiKey || "").trim()));
      let added = 0;
      let skipped = 0;
      const now = this.nowISO();

      for (const key of lines) {
        if (existingSet.has(key)) {
          skipped++;
          continue;
        }
        existingSet.add(key);
        const docId = this.generateId("akey");
        await this.setDoc("api_key_pool", docId, {
          apiKey: key,
          label: (labelPrefix || "").trim(),
          status: "available", // "available" | "assigned"
          assignedToGuruId: "",
          assignedToGuruName: "",
          assignedAt: null,
          createdAt: now
        });
        added++;
      }
      return { added, skipped };
    }

    async claimApiKeyFromPool(guruId, guruName) {
      const all = await this.getAll("api_key_pool");
      const avail = all
        .filter((k) => k.status === "available" && k.apiKey)
        .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))[0];
      if (!avail) return null;

      await this.updateDoc("api_key_pool", avail.id, {
        status: "assigned",
        assignedToGuruId: guruId || "",
        assignedToGuruName: guruName || "",
        assignedAt: this.nowISO()
      });
      return avail;
    }

    async releaseApiKeyToPool(poolDocId) {
      return this.updateDoc("api_key_pool", poolDocId, {
        status: "available",
        assignedToGuruId: "",
        assignedToGuruName: "",
        assignedAt: null
      });
    }

    async deleteApiKeyFromPool(poolDocId) {
      return this.deleteDoc("api_key_pool", poolDocId);
    }

    async approveUserAccount(userId, approverName) {
      const user = await this.getById("users", userId);
      if (!user) throw new Error("Data pengguna tidak ditemukan.");
      const isGuru = user.role === "guru";
      const code = isGuru ? user.nisp : user.nisn;
      const now = this.nowISO();

      await this.updateDoc("users", userId, {
        approvalStatus: "approved",
        approvedBy: approverName || "Developer",
        approvedAt: now
      });
      await this.setDoc("approval_status", userId, {
        role: user.role,
        code,
        namaLengkap: user.namaLengkap,
        status: "approved",
        approvedBy: approverName || "Developer",
        updatedAt: now
      });
      await this.saveAllowedId({ role: user.role, code, note: user.namaLengkap });

      const msg = isGuru
        ? "NISP telah disetujui. Silahkan login menggunakan NISP dan Password yang telah anda daftarkan."
        : "NISN telah disetujui. Silahkan login menggunakan NISN dan Password yang telah anda daftarkan.";

      await this.sendClassNotification({
        targetClass: null,
        targetUserId: userId,
        type: "approval",
        title: isGuru ? "✅ NISP Anda Telah Disetujui!" : "✅ NISN Anda Telah Disetujui!",
        body: msg,
        refId: userId,
        senderName: approverName || "Developer KelasKita"
      });
      return true;
    }

    async rejectUserAccount(userId, approverName) {
      const user = await this.getById("users", userId);
      if (!user) return false;
      const now = this.nowISO();
      await this.updateDoc("users", userId, {
        approvalStatus: "rejected",
        rejectedBy: approverName || "Developer",
        rejectedAt: now
      });
      await this.setDoc("approval_status", userId, {
        role: user.role,
        code: user.role === "guru" ? user.nisp : user.nisn,
        namaLengkap: user.namaLengkap,
        status: "rejected",
        updatedAt: now
      });
      return true;
    }

    async requestGuruProUpgrade(guruUser, selectedPlan = "bundle") {
      const now = this.nowISO();
      const planLabels = { ai: "PRO AI (Chat & TTS)", notif: "PRO Notifikasi Siswa", bundle: "PAKET BUNDEL (AI + Notif · Diskon 35%)" };
      const label = planLabels[selectedPlan] || planLabels.bundle;
      await this.updateDoc("users", guruUser.id, {
        proRequested: true,
        proRequestedPlan: selectedPlan,
        proRequestedAt: now
      });
      await this.sendClassNotification({
        targetClass: null,
        targetUserId: DEVELOPER_ACCOUNT.id,
        type: "pro_request",
        title: `👑 Permintaan ${label}`,
        body: `Guru ${guruUser.namaLengkap} (NISP ${guruUser.nisp}, HP ${guruUser.noHp || "-"}) mengajukan paket ${label}.`,
        refId: guruUser.id,
        senderName: guruUser.namaLengkap
      });
      return true;
    }

    async saveGuruProFeatures(guruId, {
      aiEnabled = false,
      aiDays = 30,
      notifEnabled = false,
      notifDays = 30,
      customApiKey = null
    } = {}) {
      const existing = await this.getById("users", guruId) || {};
      const nowMs = this.nowMs();
      const nowIso = new Date(nowMs).toISOString();

      const parsedAiDays = Math.max(1, parseInt(aiDays, 10) || 30);
      const parsedNotifDays = Math.max(1, parseInt(notifDays, 10) || 30);
      const aiForever = parsedAiDays === 9999;
      const notifForever = parsedNotifDays === 9999;

      const aiStartIso = aiEnabled ? nowIso : (existing.proAiStartedAt || null);
      const aiEndIso = aiEnabled
        ? (aiForever ? null : new Date(nowMs + parsedAiDays * 86400 * 1000).toISOString())
        : null;

      const notifStartIso = notifEnabled ? nowIso : (existing.proNotifStartedAt || null);
      const notifEndIso = notifEnabled
        ? (notifForever ? null : new Date(nowMs + parsedNotifDays * 86400 * 1000).toISOString())
        : null;

      const anyActive = !!(aiEnabled || notifEnabled);
      const proPlan = (aiEnabled && notifEnabled) ? "bundle" : (aiEnabled ? "ai" : (notifEnabled ? "notif" : ""));

      // Legacy fallback expiresAt (ambil tanggal terjauh jika ada yang berbatas waktu, atau null jika ada yang selamanya)
      let legacyEndIso = null;
      if (anyActive && !((aiEnabled && aiForever) || (notifEnabled && notifForever))) {
        const candidates = [aiEndIso, notifEndIso].filter(Boolean).map((d) => new Date(d).getTime());
        if (candidates.length) legacyEndIso = new Date(Math.max(...candidates)).toISOString();
      }

      const patch = {
        proAiEnabled: !!aiEnabled,
        proAiDays: parsedAiDays,
        proAiForever: !!aiEnabled && aiForever,
        proAiStartedAt: aiStartIso,
        proAiExpiresAt: aiEndIso,
        proAiStatus: aiEnabled ? "active" : (existing.proAiEnabled ? "stopped_manual" : (existing.proAiStatus || "inactive")),

        proNotifEnabled: !!notifEnabled,
        proNotifDays: parsedNotifDays,
        proNotifForever: !!notifEnabled && notifForever,
        proNotifStartedAt: notifStartIso,
        proNotifExpiresAt: notifEndIso,
        proNotifStatus: notifEnabled ? "active" : (existing.proNotifEnabled ? "stopped_manual" : (existing.proNotifStatus || "inactive")),

        // Sinkronisasi field ringkasan untuk kompatibilitas
        isPro: anyActive,
        proPlan,
        proRequested: false,
        proStatus: anyActive ? "active" : "stopped_manual",
        proStartedAt: anyActive ? (existing.proStartedAt || nowIso) : (existing.proStartedAt || null),
        proExpiresAt: legacyEndIso,
        proStoppedAt: anyActive ? null : nowIso,
        proStopReason: anyActive ? "" : "Dinonaktifkan manual oleh Developer"
      };

      if (customApiKey !== null) {
        patch.customApiKey = String(customApiKey).trim();
      }

      await this.updateDoc("users", guruId, patch);

      const parts = [];
      if (aiEnabled) {
        parts.push(`AI Chat & TTS: ${aiForever ? "Selamanya" : `${parsedAiDays} hari (s/d ${new Date(aiEndIso).toLocaleDateString("id-ID")})`}`);
      }
      if (notifEnabled) {
        parts.push(`Notifikasi Siswa: ${notifForever ? "Selamanya" : `${parsedNotifDays} hari (s/d ${new Date(notifEndIso).toLocaleDateString("id-ID")})`}`);
      }

      await this.sendClassNotification({
        targetClass: null,
        targetUserId: guruId,
        type: anyActive ? "pro_status" : "warning",
        title: anyActive ? "👑 Pengaturan Fitur Guru PRO Diperbarui!" : "⏹️ Fitur Guru PRO Dinonaktifkan",
        body: anyActive
          ? `Fitur aktif Anda saat ini: ${parts.join(" | ")}.`
          : "Akses fitur PRO (AI & Notifikasi) Anda saat ini dinonaktifkan oleh Developer.",
        refId: guruId,
        senderName: "Developer KelasKita"
      });

      return patch;
    }

    async activateGuruPro(guruId, opts = {}) {
      const plan = opts.proPlan || "bundle";
      const days = opts.durationDays || 30;
      return this.saveGuruProFeatures(guruId, {
        aiEnabled: plan === "ai" || plan === "bundle",
        aiDays: days,
        notifEnabled: plan === "notif" || plan === "bundle",
        notifDays: days,
        customApiKey: opts.customApiKey !== undefined ? opts.customApiKey : null
      });
    }

    async stopGuruPro(guruId, reason = "Dihentikan manual oleh Developer", isAutoExpired = false) {
      const nowIso = this.nowISO();
      const st = isAutoExpired ? "expired" : "stopped_manual";
      await this.updateDoc("users", guruId, {
        proAiEnabled: false,
        proAiStatus: st,
        proNotifEnabled: false,
        proNotifStatus: st,
        isPro: false,
        proRequested: false,
        proStatus: st,
        proStoppedAt: nowIso,
        proStopReason: reason
      });

      await this.sendClassNotification({
        targetClass: null,
        targetUserId: guruId,
        type: "warning",
        title: isAutoExpired ? "⌛ Masa Aktif Guru PRO Berakhir" : "⏹️ Langganan Guru PRO Dihentikan",
        body: isAutoExpired
          ? "Masa aktif Guru PRO Anda telah berakhir otomatis. Silakan ajukan perpanjangan kembali."
          : `Akses Guru PRO Anda telah dihentikan oleh Developer (${reason}).`,
        refId: guruId,
        senderName: "Developer KelasKita"
      });
      return true;
    }

    async enforceExpiredProSubscriptions(cachedUsers = null) {
      if (this._enforcingPro) return 0;
      this._enforcingPro = true;
      try {
        const nowMs = this.nowMs();
        const users = cachedUsers || await this.getAll("users");
        let stoppedCount = 0;

        for (const u of users) {
          if (u.role !== "guru") continue;

          // Skema baru: cek masa aktif AI dan Notif secara terpisah
          if (u.proAiEnabled !== undefined || u.proNotifEnabled !== undefined) {
            let changed = false;
            const patch = {};
            const expiredNames = [];

            if (u.proAiEnabled && !u.proAiForever && Number(u.proAiDays) !== 9999 && u.proAiExpiresAt) {
              const expMs = new Date(u.proAiExpiresAt).getTime();
              if (!isNaN(expMs) && nowMs >= expMs) {
                patch.proAiEnabled = false;
                patch.proAiStatus = "expired";
                changed = true;
                expiredNames.push("PRO AI (Chat & TTS)");
              }
            }

            if (u.proNotifEnabled && !u.proNotifForever && Number(u.proNotifDays) !== 9999 && u.proNotifExpiresAt) {
              const expMs = new Date(u.proNotifExpiresAt).getTime();
              if (!isNaN(expMs) && nowMs >= expMs) {
                patch.proNotifEnabled = false;
                patch.proNotifStatus = "expired";
                changed = true;
                expiredNames.push("PRO Notifikasi Siswa");
              }
            }

            if (changed) {
              const nextAi = patch.proAiEnabled !== undefined ? patch.proAiEnabled : !!u.proAiEnabled;
              const nextNotif = patch.proNotifEnabled !== undefined ? patch.proNotifEnabled : !!u.proNotifEnabled;
              patch.isPro = nextAi || nextNotif;
              patch.proPlan = (nextAi && nextNotif) ? "bundle" : (nextAi ? "ai" : (nextNotif ? "notif" : ""));
              if (!patch.isPro) {
                patch.proStatus = "expired";
                patch.proStoppedAt = new Date(nowMs).toISOString();
                patch.proStopReason = "Masa aktif Pro berakhir otomatis";
              }
              await this.updateDoc("users", u.id, patch);
              const expNotifId = `proexp_${u.id}_${new Date(nowMs).toISOString().slice(0, 10)}`;
              await this.setDoc("notifications", expNotifId, {
                targetClass: null,
                targetUserId: u.id,
                type: "warning",
                title: `⌛ Masa Aktif ${expiredNames.join(" & ")} Berakhir`,
                body: `Masa aktif fitur ${expiredNames.join(" dan ")} Anda telah berakhir otomatis. Silakan hubungi Developer untuk perpanjangan.`,
                refId: u.id,
                senderName: "Developer KelasKita",
                createdAt: new Date(nowMs).toISOString(),
                readBy: []
              });
              stoppedCount++;
            }
            continue;
          }

          // Fallback akun lama (sebelum pemisahan masa aktif)
          if (u.isPro && u.proExpiresAt) {
            const expMs = new Date(u.proExpiresAt).getTime();
            if (!isNaN(expMs) && nowMs >= expMs) {
              await this.stopGuruPro(u.id, "Masa aktif Pro berakhir otomatis", true);
              stoppedCount++;
            }
          }
        }
        return stoppedCount;
      } finally {
        this._enforcingPro = false;
      }
    }

    // ================= AUTENTIKASI (PERSETUJUAN DEVELOPER / GURU, TANPA OTP) =================

    async registerGuru(form) {
      const nisp = sanitizeId(form.nisp);
      if (!nisp || !form.namaLengkap || !form.password) {
        throw new Error("NISP, Nama Lengkap, dan Password wajib diisi.");
      }
      if (form.password.length < 6) {
        throw new Error("Password minimal 6 karakter.");
      }

      const docId = "guru_" + nisp;
      const authEmail = `guru.${nisp.toLowerCase()}@kelaskita.app`;
      const now = this.nowISO();

      const buildProfile = (authUid = "") => ({
        id: docId,
        authUid,
        authEmail,
        role: "guru",
        nisp,
        namaLengkap: form.namaLengkap.trim(),
        ttl: (form.ttl || "").trim(),
        alamat: (form.alamat || "").trim(),
        waliKelas: (form.waliKelas || "").trim().toUpperCase(),
        noHp: (form.noHp || "").trim(),
        password: form.password,
        approvalStatus: "pending",
        suspended: false,
        isPro: false,
        proRequested: false,
        createdAt: now
      });

      let user;
      if (this.mode === "cloud" && this.auth) {
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(authEmail, form.password);
          user = buildProfile(cred.user.uid);
          await this.setDoc("users", docId, user);
          await this.setDoc("approval_status", docId, {
            role: "guru", code: nisp, namaLengkap: user.namaLengkap, status: "pending", updatedAt: now
          });
          await this.sendClassNotification({
            targetClass: null,
            targetUserId: DEVELOPER_ACCOUNT.id,
            type: "approval_request",
            title: `📥 Persetujuan Guru Baru: ${user.namaLengkap}`,
            body: `NISP ${nisp} (Wali ${user.waliKelas || "-"}) mendaftar dan menunggu persetujuan Developer.`,
            refId: docId,
            senderName: user.namaLengkap
          });
          await this.auth.signOut();
          return { pending: true, user };
        } catch (err) {
          throw new Error(mapFirebaseAuthError(err));
        }
      }

      const existing = await this.getById("users", docId);
      if (existing) throw new Error("NISP tersebut sudah terdaftar. Silakan login.");
      user = buildProfile("");
      await this.setDoc("users", docId, user);
      await this.setDoc("approval_status", docId, {
        role: "guru", code: nisp, namaLengkap: user.namaLengkap, status: "pending", updatedAt: now
      });
      await this.sendClassNotification({
        targetClass: null,
        targetUserId: DEVELOPER_ACCOUNT.id,
        type: "approval_request",
        title: `📥 Persetujuan Guru Baru: ${user.namaLengkap}`,
        body: `NISP ${nisp} (Wali ${user.waliKelas || "-"}) mendaftar dan menunggu persetujuan Developer.`,
        refId: docId,
        senderName: user.namaLengkap
      });
      return { pending: true, user };
    }

    async registerSiswa(form) {
      const nisn = sanitizeId(form.nisn);
      if (!nisn || !form.namaLengkap || !form.kelas || !form.password) {
        throw new Error("NISN, Nama Lengkap, Kelas, dan Password wajib diisi.");
      }
      if (form.password.length < 6) {
        throw new Error("Password minimal 6 karakter.");
      }

      const docId = "siswa_" + nisn;
      const authEmail = `siswa.${nisn.toLowerCase()}@kelaskita.app`;
      const now = this.nowISO();

      const buildProfile = (authUid = "") => ({
        id: docId,
        authUid,
        authEmail,
        role: "siswa",
        nisn,
        namaLengkap: form.namaLengkap.trim(),
        ttl: (form.ttl || "").trim(),
        alamat: (form.alamat || "").trim(),
        kelas: form.kelas.trim().toUpperCase(),
        noHp: (form.noHp || "").trim(),
        password: form.password,
        approvalStatus: "pending",
        suspended: false,
        createdAt: now
      });

      const notifyApprovers = async (user) => {
        await this.setDoc("approval_status", docId, {
          role: "siswa", code: nisn, namaLengkap: user.namaLengkap, kelas: user.kelas, status: "pending", updatedAt: now
        });
        await this.sendClassNotification({
          targetClass: null,
          targetUserId: DEVELOPER_ACCOUNT.id,
          type: "approval_request",
          title: `📥 Persetujuan Siswa Baru: ${user.namaLengkap}`,
          body: `NISN ${nisn} (Kelas ${user.kelas}) mendaftar dan menunggu persetujuan Developer atau Guru.`,
          refId: docId,
          senderName: user.namaLengkap
        });
        // Kirim juga ke seluruh Guru agar siapa yang lebih dulu menyetujui bisa langsung memproses
        await this.addDoc("notifications", {
          targetClass: null,
          targetUserId: "ROLE_GURU",
          type: "approval_request",
          title: `📥 Persetujuan Siswa Baru (${user.kelas}): ${user.namaLengkap}`,
          body: `NISN ${nisn} mendaftar di Kelas ${user.kelas}. Ketuk untuk menyetujui pendaftaran.`,
          refId: docId,
          senderName: user.namaLengkap,
          createdAt: now,
          readBy: []
        });
      };

      let user;
      if (this.mode === "cloud" && this.auth) {
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(authEmail, form.password);
          user = buildProfile(cred.user.uid);
          await this.setDoc("users", docId, user);
          await notifyApprovers(user);
          await this.auth.signOut();
          return { pending: true, user };
        } catch (err) {
          throw new Error(mapFirebaseAuthError(err));
        }
      }

      const existing = await this.getById("users", docId);
      if (existing) throw new Error("NISN tersebut sudah terdaftar. Silakan login.");
      user = buildProfile("");
      await this.setDoc("users", docId, user);
      await notifyApprovers(user);
      return { pending: true, user };
    }

    async loginGuru(nisp, password) {
      const cleanNisp = sanitizeId(nisp);
      const docId = "guru_" + cleanNisp;

      const checkAccountState = async (profile) => {
        if (!profile) throw new Error("Data profil Guru tidak ditemukan.");
        if (profile.suspended) {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Akun Anda sedang ditangguhkan (Suspended) oleh Developer. Silahkan hubungi Developer.");
        }
        if (profile.approvalStatus === "pending") {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Pendaftaran NISP Anda masih menunggu persetujuan Developer.");
        }
        if (profile.approvalStatus === "rejected") {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Maaf, pendaftaran NISP Anda ditolak oleh Developer.");
        }
        return profile;
      };

      if (this.mode === "cloud" && this.auth) {
        const authEmail = `guru.${cleanNisp.toLowerCase()}@kelaskita.app`;
        try {
          await this.auth.signInWithEmailAndPassword(authEmail, password);
          const profile = await this.getById("users", docId);
          await checkAccountState(profile);
          await this.ensureCloudDefaults();
          return profile;
        } catch (err) {
          if (err && err.message && (err.message.includes("persetujuan") || err.message.includes("ditangguhkan") || err.message.includes("ditolak"))) {
            throw err;
          }
          throw new Error(mapFirebaseAuthError(err));
        }
      }

      const users = await this.getAll("users");
      const found = users.find((u) => u.role === "guru" && u.nisp === cleanNisp);
      if (!found) throw new Error("NISP tidak terdaftar. Silahkan daftar terlebih dahulu.");
      if (found.password !== password) throw new Error("Password yang Anda masukkan salah.");
      return checkAccountState(found);
    }

    async loginSiswa(nisn, password) {
      const cleanNisn = sanitizeId(nisn);
      const docId = "siswa_" + cleanNisn;

      const checkAccountState = async (profile) => {
        if (!profile) throw new Error("Data profil Siswa tidak ditemukan.");
        if (profile.suspended) {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Akun Anda sedang ditangguhkan (Suspended) oleh Developer. Silahkan hubungi Developer.");
        }
        if (profile.approvalStatus === "pending") {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Pendaftaran NISN Anda masih menunggu persetujuan Guru atau Developer.");
        }
        if (profile.approvalStatus === "rejected") {
          if (this.mode === "cloud" && this.auth) await this.auth.signOut();
          throw new Error("Maaf, pendaftaran NISN Anda ditolak.");
        }
        return profile;
      };

      if (this.mode === "cloud" && this.auth) {
        const authEmail = `siswa.${cleanNisn.toLowerCase()}@kelaskita.app`;
        try {
          await this.auth.signInWithEmailAndPassword(authEmail, password);
          const profile = await this.getById("users", docId);
          await checkAccountState(profile);
          await this.ensureCloudDefaults();
          return profile;
        } catch (err) {
          if (err && err.message && (err.message.includes("persetujuan") || err.message.includes("ditangguhkan") || err.message.includes("ditolak"))) {
            throw err;
          }
          throw new Error(mapFirebaseAuthError(err));
        }
      }

      const users = await this.getAll("users");
      const found = users.find((u) => u.role === "siswa" && u.nisn === cleanNisn);
      if (!found) throw new Error("NISN tidak terdaftar. Silahkan daftar terlebih dahulu.");
      if (found.password !== password) throw new Error("Password yang Anda masukkan salah.");
      return checkAccountState(found);
    }

    async loginDeveloper(email, password) {
      const cleanEmail = (email || "").trim().toLowerCase();
      if (cleanEmail !== DEVELOPER_ACCOUNT.email || password !== DEVELOPER_ACCOUNT.passwordHash) {
        throw new Error("Kredensial Developer tidak valid.");
      }

      if (this.mode === "cloud" && this.auth) {
        try {
          await this.auth.signInWithEmailAndPassword(cleanEmail, password);
        } catch (err) {
          // Jika akun developer belum pernah dibuat di Firebase Auth, otomatis daftarkan sekali
          if (err.code === "auth/user-not-found" || err.code === "auth/invalid-credential") {
            try {
              await this.auth.createUserWithEmailAndPassword(cleanEmail, password);
            } catch (createErr) {
              console.warn("Firebase Auth developer setup note:", createErr.message);
            }
          }
        }
        await this.ensureCloudDefaults();
      }

      return { ...DEVELOPER_ACCOUNT };
    }

    async signOut() {
      if (this.mode === "cloud" && this.auth) {
        try {
          await this.auth.signOut();
        } catch (e) {}
      }
    }

    // ================= HELPER DOMAIN SEKOLAH =================

    async getAllClasses(cachedUsers = null) {
      const set = new Set(DEFAULT_CLASSES);
      const users = cachedUsers || (this.mode === "local" ? this._readLocalCollection("users") : []);
      users.forEach((u) => {
        if (u.kelas) set.add(u.kelas.toUpperCase());
        if (u.waliKelas) set.add(u.waliKelas.toUpperCase());
      });
      return Array.from(set).sort();
    }

    async sendClassNotification({ targetClass, targetUserId = null, type, title, body, refId, senderName }) {
      return this.addDoc("notifications", {
        targetClass: targetClass ? targetClass.toUpperCase() : null,
        targetUserId: targetUserId || null,
        type,
        title,
        body,
        refId,
        senderName: senderName || "Sistem KelasKita",
        createdAt: this.nowISO(),
        readBy: []
      });
    }

    async markNotificationRead(notifId, userId) {
      const notif = await this.getById("notifications", notifId);
      if (!notif) return;
      const readBy = Array.isArray(notif.readBy) ? [...notif.readBy] : [];
      if (!readBy.includes(userId)) {
        readBy.push(userId);
        await this.updateDoc("notifications", notifId, { readBy });
      }
    }

    async markAllNotificationsRead(notifs, userId) {
      if (!userId || !Array.isArray(notifs)) return 0;
      let count = 0;
      for (const n of notifs) {
        const readBy = Array.isArray(n.readBy) ? [...n.readBy] : [];
        if (!readBy.includes(userId)) {
          readBy.push(userId);
          await this.updateDoc("notifications", n.id, { readBy });
          count++;
        }
      }
      return count;
    }

    async clearReadNotifications(notifs, userId) {
      if (!userId || !Array.isArray(notifs)) return 0;
      let cleared = 0;
      for (const n of notifs) {
        const isRead = Array.isArray(n.readBy) && n.readBy.includes(userId);
        if (!isRead) continue; // HANYA bersihkan notifikasi yang SUDAH dibaca!
        if (n.targetUserId && n.targetUserId === userId) {
          // Notifikasi privat milik user ini -> hapus permanen agar hemat Spark
          await this.deleteDoc("notifications", n.id);
        } else {
          // Notifikasi kelas / broadcast -> sembunyikan hanya untuk user ini
          const hiddenBy = Array.isArray(n.hiddenBy) ? [...n.hiddenBy] : [];
          if (!hiddenBy.includes(userId)) {
            hiddenBy.push(userId);
            await this.updateDoc("notifications", n.id, { hiddenBy });
          }
        }
        cleared++;
      }
      return cleared;
    }

    async clearLearningDataOnly() {
      const colsToClear = [
        "materials",
        "quizzes",
        "material_logs",
        "quiz_submissions",
        "notifications",
        "prestasi"
      ];
      this._enforcedSubIds.clear();

      if (this.mode === "cloud" && this.db) {
        let deletedTotal = 0;
        for (const col of colsToClear) {
          const snap = await this.db.collection(col).get();
          const docs = snap.docs || [];
          for (let i = 0; i < docs.length; i += 400) {
            const batch = this.db.batch();
            docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
            await batch.commit();
            deletedTotal += Math.min(400, docs.length - i);
          }
        }
        return { mode: "cloud", deletedTotal };
      }

      colsToClear.forEach((c) => this._writeLocalCollection(c, []));
      this._broadcastChange("ALL");
      return { mode: "local", deletedTotal: colsToClear.length };
    }

    async factoryResetDatabase() {
      const colsToWipe = [
        "users",
        "approval_status",
        "allowed_ids",
        "materials",
        "quizzes",
        "material_logs",
        "quiz_submissions",
        "notifications",
        "payments",
        "api_key_pool",
        "prestasi",
        "announcements"
      ];

      if (this.mode === "cloud" && this.db) {
        let deletedTotal = 0;
        for (const col of colsToWipe) {
          const snap = await this.db.collection(col).get();
          const docs = snap.docs || [];
          // Hapus dalam batch (maks 400 per batch sesuai batas Firestore)
          for (let i = 0; i < docs.length; i += 400) {
            const batch = this.db.batch();
            docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
            await batch.commit();
            deletedTotal += Math.min(400, docs.length - i);
          }
        }
        // Reset mata pelajaran ke 16 mapel MTs standar
        const subSnap = await this.db.collection("subjects").get();
        const subBatch = this.db.batch();
        (subSnap.docs || []).forEach((d) => subBatch.delete(d.ref));
        DEFAULT_SUBJECTS.forEach((s) => {
          subBatch.set(this.db.collection("subjects").doc(s.id), { ...s, createdBy: "system" });
        });
        await subBatch.commit();
        return { mode: "cloud", deletedTotal };
      }

      // Mode lokal emulator
      colsToWipe.forEach((c) => this._writeLocalCollection(c, []));
      this._writeLocalCollection("subjects", DEFAULT_SUBJECTS.map((s) => ({ ...s, createdBy: "system" })));
      this._broadcastChange("ALL");
      return { mode: "local", deletedTotal: colsToWipe.length };
    }

    async recordMaterialOpened(material, student) {
      const logId = `mlog_${material.id}_${student.id}`;
      const existing = await this.getById("material_logs", logId);
      const now = this.nowISO();
      if (existing) {
        return this.updateDoc("material_logs", logId, {
          lastOpenedAt: now,
          openCount: (existing.openCount || 1) + 1
        });
      }
      return this.setDoc("material_logs", logId, {
        materialId: material.id,
        materialTitle: material.title,
        subjectName: material.subjectName,
        targetClass: material.targetClass,
        studentId: student.id,
        studentNisn: student.nisn,
        studentName: student.namaLengkap,
        studentClass: student.kelas,
        openedAt: now,
        lastOpenedAt: now,
        openCount: 1,
        completed: false
      });
    }

    async markMaterialCompleted(materialId, studentId) {
      const logId = `mlog_${materialId}_${studentId}`;
      return this.updateDoc("material_logs", logId, {
        completed: true,
        completedAt: this.nowISO()
      });
    }

    async recordQuizOpened(quiz, student) {
      const subId = `qsub_${quiz.id}_${student.id}`;
      const existing = await this.getById("quiz_submissions", subId);
      const now = this.nowISO();
      if (existing) return existing;

      return this.setDoc("quiz_submissions", subId, {
        quizId: quiz.id,
        quizTitle: quiz.title,
        subjectName: quiz.subjectName,
        targetClass: quiz.targetClass,
        studentId: student.id,
        studentNisn: student.nisn,
        studentName: student.namaLengkap,
        studentClass: student.kelas,
        openedAt: now,
        submittedAt: null,
        answers: {},
        score: null,
        maxScore: 100,
        status: "in_progress",
        warningIssued: false,
        warningMessage: ""
      });
    }

    async submitQuizAnswers(quiz, student, answers, extraMeta = {}) {
      const subId = `qsub_${quiz.id}_${student.id}`;
      const existing = await this.getById("quiz_submissions", subId);
      const nowMs = this.nowMs();
      const nowIso = new Date(nowMs).toISOString();
      const deadlineMs = new Date(quiz.deadlineAt).getTime();
      const isLate = nowMs > deadlineMs;
      const disqualified = !!extraMeta.disqualified;
      const violationLogs = Array.isArray(extraMeta.violationLogs) ? extraMeta.violationLogs : [];
      const prevDisqCount = (existing && existing.disqualifyCount) || 0;
      const retryCount = (existing && existing.retryCount) || 0;

      const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
      let totalPoints = 0;
      let earnedPoints = 0;
      let hasEssayPending = false;

      questions.forEach((q, idx) => {
        const pts = Number(q.points) || 10;
        totalPoints += pts;
        const ans = (answers[q.id || idx] || "").toString().trim();
        if (q.type === "mc") {
          if (ans.toUpperCase() === (q.correctAnswer || "").toString().trim().toUpperCase()) {
            earnedPoints += pts;
          }
        } else if (q.type === "short") {
          if (q.correctAnswer && q.correctAnswer.trim()) {
            if (ans.toLowerCase() === q.correctAnswer.trim().toLowerCase()) {
              earnedPoints += pts;
            }
          } else {
            if (ans.length >= 3) earnedPoints += Math.round(pts * 0.8);
            hasEssayPending = true;
          }
        }
      });

      let score = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
      let status = "submitted";
      let warningIssued = false;
      let warningMessage = "";

      if (disqualified) {
        score = 0;
        status = "disqualified";
        warningIssued = true;
        warningMessage = extraMeta.disqualifyReason || "DISKUALIFIKASI: Terdeteksi meninggalkan aplikasi/membuka aplikasi lain saat mengerjakan soal. Nilai otomatis: 0.";
      } else if (isLate) {
        score = Math.min(score, quiz.latePenaltyScore !== undefined ? Number(quiz.latePenaltyScore) : 0);
        status = "late_missed";
        warningIssued = true;
        warningMessage = "PERINGATAN: Anda melewati batas waktu pengerjaan! Nilai penalti diterapkan.";
      }

      const payload = {
        quizId: quiz.id,
        quizTitle: quiz.title,
        subjectName: quiz.subjectName,
        targetClass: quiz.targetClass,
        studentId: student.id,
        studentNisn: student.nisn,
        studentName: student.namaLengkap,
        studentClass: student.kelas,
        openedAt: (existing && existing.openedAt) || nowIso,
        submittedAt: nowIso,
        answers,
        score,
        maxScore: 100,
        hasEssayPending,
        status,
        warningIssued,
        warningMessage,
        violationLogs,
        disqualifyCount: disqualified ? prevDisqCount + 1 : prevDisqCount,
        retryCount: extraMeta.isRetry ? retryCount + 1 : retryCount
      };

      await this.setDoc("quiz_submissions", subId, payload);

      if (disqualified) {
        await this.sendClassNotification({
          targetClass: null,
          targetUserId: student.id,
          type: "warning",
          title: `🚨 DISKUALIFIKASI: ${quiz.title}`,
          body: warningMessage,
          refId: quiz.id,
          senderName: "Sistem Pengawas KelasKita"
        });
        await this.sendClassNotification({
          targetClass: null,
          targetUserId: quiz.teacherId,
          type: "warning",
          title: `🚨 Pelanggaran Ujian: ${student.namaLengkap}`,
          body: `${student.namaLengkap} (${student.kelas}) didiskualifikasi pada "${quiz.title}" (${violationLogs.length}x keluar aplikasi). Nilai: 0.`,
          refId: quiz.id,
          senderName: "Sistem Pengawas KelasKita"
        });
      } else {
        await this.sendClassNotification({
          targetClass: null,
          targetUserId: quiz.teacherId,
          type: "submission",
          title: `Soal Dikerjakan: ${student.namaLengkap}`,
          body: `${student.namaLengkap} (${student.kelas}) menyelesaikan "${quiz.title}" dengan nilai ${score}.${violationLogs.length ? " (Log keluar layar: " + violationLogs.length + "x)" : ""}`,
          refId: quiz.id,
          senderName: student.namaLengkap
        });
      }

      return payload;
    }

    async resetSubmissionForRetry(quiz, student) {
      const subId = `qsub_${quiz.id}_${student.id}`;
      const existing = await this.getById("quiz_submissions", subId);
      return this.setDoc("quiz_submissions", subId, {
        quizId: quiz.id,
        quizTitle: quiz.title,
        subjectName: quiz.subjectName,
        targetClass: quiz.targetClass,
        studentId: student.id,
        studentNisn: student.nisn,
        studentName: student.namaLengkap,
        studentClass: student.kelas,
        openedAt: this.nowISO(),
        submittedAt: null,
        answers: {},
        score: null,
        status: "in_progress",
        warningIssued: false,
        warningMessage: "",
        disqualifyCount: (existing && existing.disqualifyCount) || 1,
        retryCount: ((existing && existing.retryCount) || 0) + 1,
        previousViolationLogs: (existing && existing.violationLogs) || []
      });
    }

    async enforceQuizDeadlines(cachedQuizzes = null, cachedUsers = null, cachedSubmissions = null) {
      if (this._enforcingDeadlines) return 0;
      this._enforcingDeadlines = true;
      try {
        const nowMs = this.nowMs();
        const quizzes = cachedQuizzes || await this.getAll("quizzes");
        const users = cachedUsers || await this.getAll("users");
        const submissions = cachedSubmissions || await this.getAll("quiz_submissions");

        const sentQuizzes = quizzes.filter((q) => q.status === "sent" && q.deadlineAt);
        const students = users.filter((u) => u.role === "siswa");
        let createdWarnings = 0;

        for (const quiz of sentQuizzes) {
          if (quiz.skipLateEnforcement) continue;
          const deadlineMs = new Date(quiz.deadlineAt).getTime();
          if (nowMs <= deadlineMs) continue;

          const dismissedIds = new Set(
            Array.isArray(quiz.dismissedLateStudentIds) ? quiz.dismissedLateStudentIds : []
          );
          const classStudents = students.filter(
            (s) => (s.kelas || "").toUpperCase() === (quiz.targetClass || "").toUpperCase()
          );

          for (const student of classStudents) {
            const subId = `qsub_${quiz.id}_${student.id}`;
            const existing = submissions.find((sub) => sub.id === subId);
            if (dismissedIds.has(student.id)) {
              // Jika perangkat versi lama (<=2.3.7) sempat membuat ulang late_missed untuk siswa yang sudah dihapus Developer, bersihkan otomatis!
              if (existing && existing.status === "late_missed") {
                try { await this.deleteDoc("quiz_submissions", subId); } catch (e) {}
              }
              continue;
            }
            if (this._enforcedSubIds.has(subId)) continue;

            if (!existing || existing.status === "in_progress") {
              this._enforcedSubIds.add(subId);
              const penaltyScore = quiz.latePenaltyScore !== undefined ? Number(quiz.latePenaltyScore) : 0;
              const warningMsg = existing
                ? `PERINGATAN: Anda membuka soal "${quiz.title}" tetapi melewati batas waktu tanpa mengumpulkan! Nilai otomatis: ${penaltyScore} (Buruk).`
                : `PERINGATAN: Anda TIDAK MENGERJAKAN soal "${quiz.title}" hingga batas waktu berakhir! Nilai otomatis: ${penaltyScore} (Buruk).`;

              await this.setDoc("quiz_submissions", subId, {
                quizId: quiz.id,
                quizTitle: quiz.title,
                subjectName: quiz.subjectName,
                targetClass: quiz.targetClass,
                studentId: student.id,
                studentNisn: student.nisn,
                studentName: student.namaLengkap,
                studentClass: student.kelas,
                openedAt: existing ? existing.openedAt : null,
                submittedAt: null,
                answers: existing ? existing.answers : {},
                score: penaltyScore,
                maxScore: 100,
                status: "late_missed",
                warningIssued: true,
                warningMessage: warningMsg,
                penalizedAt: new Date(nowMs).toISOString()
              });

              // Gunakan ID notifikasi deterministik agar MUSTAHIL terjadi spam/duplikat notif!
              const warnNotifId = `warn_${quiz.id}_${student.id}`;
              await this.setDoc("notifications", warnNotifId, {
                targetClass: null,
                targetUserId: student.id,
                type: "warning",
                title: `⚠️ PERINGATAN: Waktu Habis (${quiz.subjectName})`,
                body: warningMsg,
                refId: quiz.id,
                senderName: "Sistem Penilaian KelasKita",
                createdAt: new Date(nowMs).toISOString(),
                readBy: []
              });

              createdWarnings++;
            }
          }
        }

        return createdWarnings;
      } finally {
        this._enforcingDeadlines = false;
      }
    }

    // ================= PRESTASI SISWA (EDIT PER SISWA, TAMBAH & RESET PERMANEN) =================

    async savePrestasiRecord(data) {
      const studentId = sanitizeId(data.studentId || data.id || this.generateId("prs"));
      if (!studentId) throw new Error("ID siswa untuk prestasi wajib diisi.");
      const kelas = String(data.kelas || "").trim().toUpperCase();
      if (!kelas) throw new Error("Kelas siswa wajib diisi.");

      const rawOverride = data.overrideScore;
      const hasOverride = rawOverride !== "" && rawOverride !== null && rawOverride !== undefined && !isNaN(Number(rawOverride));
      const overrideScore = hasOverride ? Math.max(0, Math.min(100, Math.round(Number(rawOverride)))) : null;

      const rawCount = data.completedCountOverride;
      const hasCount = rawCount !== "" && rawCount !== null && rawCount !== undefined && !isNaN(Number(rawCount));
      const completedCountOverride = hasCount ? Math.min(10000, Math.max(0, parseInt(rawCount, 10) || 0)) : null;

      const bonusPoints = Math.max(-100, Math.min(100, Math.round(Number(data.bonusPoints) || 0)));

      return this.setDoc("prestasi", studentId, {
        studentId,
        studentNisn: String(data.studentNisn || "-").trim().slice(0, 64),
        studentName: (String(data.studentName || "").trim() || "Siswa").slice(0, 120),
        kelas: kelas.slice(0, 32),
        overrideScore,
        bonusPoints,
        completedCountOverride,
        badgeLabel: String(data.badgeLabel || "").trim().slice(0, 60),
        achievementNote: String(data.achievementNote || "").trim().slice(0, 240),
        isManualEntry: !!data.isManualEntry,
        updatedBy: String(data.updatedBy || "").trim(),
        updatedByRole: String(data.updatedByRole || "").trim(),
        updatedAt: this.nowISO()
      });
    }

    async deletePrestasiRecord(docId) {
      if (!docId) return false;
      return this.deleteDoc("prestasi", docId);
    }

    async resetStudentPrestasi(studentId, { clearQuizScores = true, clearPrestasiDoc = true } = {}) {
      if (!studentId) throw new Error("ID siswa tidak valid.");
      let deletedCount = 0;

      if (clearPrestasiDoc) {
        try {
          await this.deleteDoc("prestasi", studentId);
          deletedCount++;
        } catch (e) {}
      }

      if (clearQuizScores) {
        const allSubs = await this.getAll("quiz_submissions");
        const mine = allSubs.filter((s) => s.studentId === studentId);
        const affectedQuizIds = Array.from(new Set(mine.map((s) => s.quizId).filter(Boolean)));
        if (this.mode === "cloud" && this.db) {
          for (let i = 0; i < mine.length; i += 400) {
            const batch = this.db.batch();
            mine.slice(i, i + 400).forEach((s) => batch.delete(this.db.collection("quiz_submissions").doc(s.id)));
            await batch.commit();
          }
          deletedCount += mine.length;
        } else {
          const remaining = allSubs.filter((s) => s.studentId !== studentId);
          this._writeLocalCollection("quiz_submissions", remaining);
          deletedCount += mine.length;
          this._broadcastChange("quiz_submissions");
        }
        mine.forEach((s) => this._enforcedSubIds.add(s.id));
        for (const qid of affectedQuizIds) {
          await this._markLateEnforcementDismissed(qid, [studentId]);
        }
      }

      return { deletedCount };
    }

    async resetAllPrestasi({ className = null, clearQuizScores = true, clearPrestasiDocs = true } = {}) {
      const targetCls = className ? String(className).trim().toUpperCase() : null;
      let deletedCount = 0;

      const wipeCollection = async (colName, matchFn) => {
        const docs = await this.getAll(colName);
        const toDelete = targetCls ? docs.filter(matchFn) : docs;
        if (!toDelete.length) return 0;

        if (this.mode === "cloud" && this.db) {
          for (let i = 0; i < toDelete.length; i += 400) {
            const batch = this.db.batch();
            toDelete.slice(i, i + 400).forEach((d) => batch.delete(this.db.collection(colName).doc(d.id)));
            await batch.commit();
          }
        } else {
          const delIds = new Set(toDelete.map((d) => d.id));
          const remaining = docs.filter((d) => !delIds.has(d.id));
          this._writeLocalCollection(colName, remaining);
          this._broadcastChange(colName);
        }
        return toDelete.length;
      };

      if (clearPrestasiDocs) {
        deletedCount += await wipeCollection("prestasi", (d) => (d.kelas || "").toUpperCase() === targetCls);
      }
      if (clearQuizScores) {
        const allSubs = await this.getAll("quiz_submissions");
        const toDelSubs = targetCls
          ? allSubs.filter((s) => ((s.targetClass || s.studentClass || "").toUpperCase() === targetCls))
          : allSubs;
        const quizMap = new Map();
        toDelSubs.forEach((s) => {
          this._enforcedSubIds.add(s.id);
          if (s.quizId && s.studentId) {
            if (!quizMap.has(s.quizId)) quizMap.set(s.quizId, []);
            quizMap.get(s.quizId).push(s.studentId);
          }
        });
        deletedCount += await wipeCollection("quiz_submissions", (s) => ((s.targetClass || s.studentClass || "").toUpperCase() === targetCls));
        for (const [qid, sids] of quizMap.entries()) {
          await this._markLateEnforcementDismissed(qid, sids);
        }
      }
      return { deletedCount };
    }

    // ================= PENGUMUMAN POP-UP LAYER PALING ATAS (GURU & DEVELOPER) =================

    async saveAnnouncement(data) {
      const role = String(data.createdByRole || "").toLowerCase();
      if (role !== "guru" && role !== "developer") {
        throw new Error("Hanya Guru dan Developer yang berhak membuat atau mengubah pengumuman.");
      }

      const id = data.id || this.generateId("ann");
      const isGuru = role === "guru";
      const targetUserIds = Array.isArray(data.targetUserIds)
        ? Array.from(new Set(data.targetUserIds.map((x) => String(x || "").trim()).filter(Boolean)))
        : [];
      const targetClasses = Array.isArray(data.targetClasses)
        ? Array.from(new Set(data.targetClasses.map((x) => String(x || "").trim().toUpperCase()).filter(Boolean)))
        : [];

      const targetAllGuru = isGuru ? false : !!data.targetAllGuru;
      const targetAllSiswa = !!data.targetAllSiswa;

      const targetRoles = isGuru
        ? ["siswa"]
        : Array.from(new Set([
            ...(targetAllGuru ? ["guru"] : []),
            ...(targetAllSiswa ? ["siswa"] : []),
            ...(Array.isArray(data.targetRoles) ? data.targetRoles.filter((r) => r === "guru" || r === "siswa") : [])
          ]));

      const nowIso = this.nowISO();
      const payload = {
        title: (String(data.title || "").trim() || "Pengumuman Penting").slice(0, 200),
        contentType: data.contentType === "html" ? "html" : "text",
        content: String(data.content || "").slice(0, 50000),
        active: data.active !== undefined ? !!data.active : true,
        createdByRole: role,
        createdById: String(data.createdById || "").trim(),
        createdByName: String(data.createdByName || (isGuru ? "Guru" : "Developer KelasKita")).trim(),
        targetRoles,
        targetAllGuru,
        targetAllSiswa,
        targetClasses,
        targetUserIds,
        createdAt: data.createdAt || nowIso,
        updatedAt: nowIso
      };

      return this.setDoc("announcements", id, payload);
    }

    async toggleAnnouncementActive(id, active) {
      if (!id) throw new Error("ID pengumuman tidak valid.");
      return this.updateDoc("announcements", id, {
        active: !!active,
        updatedAt: this.nowISO()
      });
    }

    async deleteAnnouncement(id) {
      if (!id) throw new Error("ID pengumuman tidak valid.");
      return this.deleteDoc("announcements", id);
    }

    // ================= AKTIVITAS TERBARU CRUD (KHUSUS DEVELOPER) =================

    async createActivityLog(kind, payload) {
      const nowIso = this.nowISO();
      if (kind === "material_log") {
        const id = payload.id || `mlog_${sanitizeId(payload.materialId || "mat")}_${sanitizeId(payload.studentId || "stu")}_${Date.now().toString(36)}`;
        return this.setDoc("material_logs", id, {
          materialId: String(payload.materialId || ""),
          materialTitle: String(payload.materialTitle || "Materi Pelajaran"),
          subjectName: String(payload.subjectName || "Umum"),
          targetClass: String(payload.targetClass || payload.studentClass || "").toUpperCase(),
          studentId: String(payload.studentId || ""),
          studentNisn: String(payload.studentNisn || "-"),
          studentName: String(payload.studentName || "Siswa"),
          studentClass: String(payload.studentClass || "").toUpperCase(),
          openedAt: payload.openedAt || nowIso,
          lastOpenedAt: payload.lastOpenedAt || payload.openedAt || nowIso,
          openCount: Math.max(1, parseInt(payload.openCount, 10) || 1),
          completed: !!payload.completed,
          completedAt: payload.completed ? (payload.completedAt || nowIso) : null
        });
      }
      if (kind === "quiz_submission") {
        const id = payload.id || `qsub_${sanitizeId(payload.quizId || "quiz")}_${sanitizeId(payload.studentId || "stu")}_${Date.now().toString(36)}`;
        const st = payload.status || "submitted";
        const scVal = payload.score !== "" && payload.score !== null && payload.score !== undefined
          ? Math.max(0, Math.min(100, Math.round(Number(payload.score) || 0)))
          : (st === "in_progress" ? null : 0);
        return this.setDoc("quiz_submissions", id, {
          quizId: String(payload.quizId || ""),
          quizTitle: String(payload.quizTitle || "Paket Soal"),
          subjectName: String(payload.subjectName || "Umum"),
          targetClass: String(payload.targetClass || payload.studentClass || "").toUpperCase(),
          studentId: String(payload.studentId || ""),
          studentNisn: String(payload.studentNisn || "-"),
          studentName: String(payload.studentName || "Siswa"),
          studentClass: String(payload.studentClass || "").toUpperCase(),
          openedAt: payload.openedAt || nowIso,
          submittedAt: st === "submitted" ? (payload.submittedAt || nowIso) : null,
          penalizedAt: (st === "late_missed" || st === "disqualified") ? (payload.penalizedAt || nowIso) : null,
          answers: payload.answers || {},
          score: scVal,
          maxScore: 100,
          status: st,
          warningIssued: !!payload.warningIssued || st === "late_missed" || st === "disqualified",
          warningMessage: String(payload.warningMessage || "").trim(),
          violationLogs: Array.isArray(payload.violationLogs) ? payload.violationLogs : [],
          disqualifyCount: parseInt(payload.disqualifyCount, 10) || 0,
          retryCount: parseInt(payload.retryCount, 10) || 0
        });
      }
      throw new Error("Jenis aktivitas tidak dikenal.");
    }

    async updateActivityLog(kind, id, patch) {
      const col = kind === "material_log" ? "material_logs" : "quiz_submissions";
      return this.updateDoc(col, id, patch);
    }

    async _markLateEnforcementDismissed(quizId, studentIds = []) {
      if (!quizId || !Array.isArray(studentIds) || !studentIds.length) return;
      const cleanIds = Array.from(new Set(studentIds.filter(Boolean)));
      cleanIds.forEach((sid) => this._enforcedSubIds.add(`qsub_${quizId}_${sid}`));
      try {
        const quiz = await this.getById("quizzes", quizId);
        if (!quiz) return;
        const merged = Array.from(new Set([
          ...(Array.isArray(quiz.dismissedLateStudentIds) ? quiz.dismissedLateStudentIds : []),
          ...cleanIds
        ]));
        await this.updateDoc("quizzes", quizId, { dismissedLateStudentIds: merged });
      } catch (e) {}
    }

    async deleteActivityLog(kind, id, fallbackMeta = null) {
      const col = kind === "material_log" ? "material_logs" : "quiz_submissions";
      if (col === "quiz_submissions") {
        let existing = null;
        try { existing = await this.getById("quiz_submissions", id); } catch (e) {}
        const qid = (existing && existing.quizId) || (fallbackMeta && fallbackMeta.quizId) || "";
        const sid = (existing && existing.studentId) || (fallbackMeta && fallbackMeta.studentId) || "";
        this._enforcedSubIds.add(id);
        // 1. Catat pengecualian di quizzes/{quizId} TERLEBIH DAHULU sebelum menghapus agar bebas race-condition!
        if (qid && sid) {
          await this._markLateEnforcementDismissed(qid, [sid]);
        }
        // 2. Hapus permanen dokumen quiz_submissions/{id}
        await this.deleteDoc("quiz_submissions", id);
        // 3. Bersihkan notifikasi peringatan terlambat terkait jika ada
        if (qid && sid) {
          try {
            await this.deleteDoc("notifications", `warn_${qid}_${sid}`);
          } catch (e) {}
        }
        return { deleted: true, quizId: qid, studentId: sid };
      }
      await this.deleteDoc(col, id);
      return { deleted: true };
    }

    // ================= SEED DATA DEMO (MODE LOKAL) =================

    resetDemoData() {
      COLLECTIONS.forEach((col) => localStorage.removeItem(STORAGE_PREFIX + col));
      localStorage.removeItem(STORAGE_PREFIX + "time_offset_ms");
      this._ensureSeedData(true);
      this._broadcastChange("ALL");
    }

    _ensureSeedData(force = false) {
      if (!force && localStorage.getItem(STORAGE_PREFIX + "users")) return;

      const now = Date.now();
      const twoHoursAgo = new Date(now - 2 * 3600 * 1000).toISOString();
      const oneHourAgo = new Date(now - 1 * 3600 * 1000).toISOString();
      const inEightHours = new Date(now + 8 * 3600 * 1000).toISOString();

      const seedUsers = [
        {
          id: "guru_198405122010011001",
          role: "guru",
          nisp: "198405122010011001",
          namaLengkap: "Budi Santoso, S.Pd.",
          ttl: "Surabaya, 12 Mei 1984",
          alamat: "Jl. Merdeka No. 14, Surabaya",
          waliKelas: "8A",
          noHp: "081234567890",
          password: "guru123",
          createdAt: twoHoursAgo
        },
        {
          id: "guru_198908212015022002",
          role: "guru",
          nisp: "198908212015022002",
          namaLengkap: "Siti Rahmawati, M.Pd.",
          ttl: "Malang, 21 Agustus 1989",
          alamat: "Jl. Pahlawan No. 7, Malang",
          waliKelas: "8B",
          noHp: "081298765432",
          password: "guru123",
          createdAt: twoHoursAgo
        },
        {
          id: "siswa_0091234561",
          role: "siswa",
          nisn: "0091234561",
          namaLengkap: "Ahmad Fauzan",
          ttl: "Surabaya, 10 Maret 2012",
          alamat: "Jl. Melati No. 5, Surabaya",
          kelas: "8A",
          noHp: "085611112221",
          password: "siswa123",
          createdAt: twoHoursAgo
        },
        {
          id: "siswa_0091234562",
          role: "siswa",
          nisn: "0091234562",
          namaLengkap: "Aisyah Putri Lestari",
          ttl: "Sidoarjo, 24 Juli 2012",
          alamat: "Jl. Anggrek No. 12, Sidoarjo",
          kelas: "8A",
          noHp: "085611112222",
          password: "siswa123",
          createdAt: twoHoursAgo
        },
        {
          id: "siswa_0091234563",
          role: "siswa",
          nisn: "0091234563",
          namaLengkap: "Dimas Pratama",
          ttl: "Surabaya, 02 November 2012",
          alamat: "Jl. Kenanga No. 9, Surabaya",
          kelas: "8A",
          noHp: "085611112223",
          password: "siswa123",
          createdAt: twoHoursAgo
        },
        {
          id: "siswa_0091234564",
          role: "siswa",
          nisn: "0091234564",
          namaLengkap: "Nabila Zahra",
          ttl: "Gresik, 15 Januari 2012",
          alamat: "Jl. Mawar No. 3, Gresik",
          kelas: "8B",
          noHp: "085611112224",
          password: "siswa123",
          createdAt: twoHoursAgo
        }
      ];

      const seedMaterials = [
        {
          id: "mat_demo_pythagoras",
          subjectId: "sub_mtk",
          subjectName: "Matematika",
          title: "Teorema Pythagoras dan Penerapannya",
          targetClass: "8A",
          teacherId: "guru_198405122010011001",
          teacherName: "Budi Santoso, S.Pd.",
          teacherClass: "8A",
          status: "sent",
          createdAt: twoHoursAgo,
          sentAt: twoHoursAgo,
          contentHtml: `
            <h2 style="color:#1E3A8A;">Bab 1: Teorema Pythagoras</h2>
            <p>Pada setiap <b>segitiga siku-siku</b>, kuadrat panjang sisi miring (<i>hipotenusa</i>) sama dengan jumlah kuadrat panjang kedua sisi penyikunya.</p>
            <div class="doc-callout callout-formula">
              <strong>📌 Rumus Utama Pythagoras:</strong><br/>
              <span style="font-size:18px; font-weight:bold; color:#1D4ED8;">c² = a² + b²</span> &nbsp;atau&nbsp; <span style="font-size:18px; font-weight:bold; color:#1D4ED8;">c = √(a² + b²)</span>
            </div>
            <h3>Tabel Tripel Pythagoras Populer</h3>
            <table class="doc-table">
              <thead>
                <tr><th>Sisi a</th><th>Sisi b</th><th>Sisi Miring (c)</th></tr>
              </thead>
              <tbody>
                <tr><td>3 cm</td><td>4 cm</td><td><b>5 cm</b></td></tr>
                <tr><td>5 cm</td><td>12 cm</td><td><b>13 cm</b></td></tr>
                <tr><td>6 cm</td><td>8 cm</td><td><b>10 cm</b></td></tr>
              </tbody>
            </table>
            <p><b>Contoh Soal:</b> Sebuah segitiga siku-siku memiliki alas 6 cm dan tinggi 8 cm. Berapa panjang sisi miringnya?</p>
            <p><i>Penyelesaian:</i> c = √(6² + 8²) = √(36 + 64) = √100 = <b>10 cm</b>.</p>
          `
        }
      ];

      const seedQuizzes = [
        {
          id: "quiz_demo_pythagoras",
          subjectId: "sub_mtk",
          subjectName: "Matematika",
          title: "Latihan Harian: Teorema Pythagoras",
          descriptionHtml: "<p>Kerjakan seluruh soal dengan teliti sebelum <b>batas waktu 8 jam</b> berakhir. Siswa yang melewati batas waktu akan mendapatkan <b>peringatan dan nilai 0</b>.</p>",
          targetClass: "8A",
          teacherId: "guru_198405122010011001",
          teacherName: "Budi Santoso, S.Pd.",
          teacherClass: "8A",
          durationHours: 8,
          durationLabel: "8 Jam",
          deadlineAt: inEightHours,
          latePenaltyScore: 0,
          status: "sent",
          createdAt: oneHourAgo,
          sentAt: oneHourAgo,
          questions: [
            {
              id: "q1",
              type: "mc",
              points: 35,
              promptHtml: "<p>Sebuah segitiga siku-siku memiliki panjang sisi penyiku <b>a = 3 cm</b> dan <b>b = 4 cm</b>. Panjang sisi miring (c) adalah ...</p>",
              options: { A: "5 cm", B: "6 cm", C: "7 cm", D: "12 cm" },
              correctAnswer: "A"
            },
            {
              id: "q2",
              type: "mc",
              points: 35,
              promptHtml: "<p>Manakah di antara kelompok bilangan berikut yang merupakan <b>Tripel Pythagoras</b>?</p>",
              options: { A: "4, 5, 6", B: "5, 12, 13", C: "6, 7, 9", D: "2, 3, 4" },
              correctAnswer: "B"
            },
            {
              id: "q3",
              type: "short",
              points: 30,
              promptHtml: "<p>Jika panjang sisi miring segitiga siku-siku adalah <b>10 cm</b> dan alasnya <b>6 cm</b>, berapakah tingginya? (Tulis angkanya saja)</p>",
              correctAnswer: "8"
            }
          ]
        }
      ];

      const seedMaterialLogs = [
        {
          id: "mlog_mat_demo_pythagoras_siswa_0091234562",
          materialId: "mat_demo_pythagoras",
          materialTitle: "Teorema Pythagoras dan Penerapannya",
          subjectName: "Matematika",
          targetClass: "8A",
          studentId: "siswa_0091234562",
          studentNisn: "0091234562",
          studentName: "Aisyah Putri Lestari",
          studentClass: "8A",
          openedAt: oneHourAgo,
          lastOpenedAt: oneHourAgo,
          openCount: 1,
          completed: true,
          completedAt: oneHourAgo
        }
      ];

      const seedNotifications = [
        {
          id: "notif_demo_1",
          targetClass: "8A",
          targetUserId: null,
          type: "material",
          title: "📘 Materi Baru: Matematika",
          body: "Budi Santoso, S.Pd. mengirim materi \"Teorema Pythagoras dan Penerapannya\" untuk kelas 8A.",
          refId: "mat_demo_pythagoras",
          senderName: "Budi Santoso, S.Pd.",
          createdAt: twoHoursAgo,
          readBy: ["siswa_0091234562"]
        },
        {
          id: "notif_demo_2",
          targetClass: "8A",
          targetUserId: null,
          type: "quiz",
          title: "📝 Soal Baru (Batas 8 Jam): Matematika",
          body: "Budi Santoso, S.Pd. mengirim soal \"Latihan Harian: Teorema Pythagoras\" untuk kelas 8A. Kerjakan sebelum waktu habis!",
          refId: "quiz_demo_pythagoras",
          senderName: "Budi Santoso, S.Pd.",
          createdAt: oneHourAgo,
          readBy: []
        }
      ];

      const seedAllowed = seedUsers.map((u) => ({
        id: u.id,
        role: u.role,
        code: u.role === "guru" ? u.nisp : u.nisn,
        note: u.namaLengkap,
        active: true,
        createdAt: twoHoursAgo
      }));

      const seedSettings = [
        {
          id: "school_header",
          namaSekolah: "MTs NEGERI 1 SUKOHARJO",
          alamatSekolah: "Kemasan RT 02 RW 03, Kode Pos 57555, Kab. Sukoharjo",
          kelasInfo: "Tahun Pelajaran 2026/2027",
          kepalaSekolah: "Budi Santoso, S.Pd.",
          telepon: "081234567890"
        }
      ];

      const seedAppConfig = [
        {
          id: "version",
          latestVersion: "2.0.0",
          downloadUrl: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk",
          downloadUrlGuru: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Guru.apk",
          downloadUrlSiswa: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Siswa.apk",
          downloadUrlDeveloper: "https://github.com/hendroatmokoid-cmd/kelaskita-apk/releases/latest/download/KelasKita-Developer.apk",
          releaseNotes: "KelasKita Suite v2.0.0 — 3 Aplikasi Terpisah (Guru, Siswa, Developer).",
          forceUpdate: false
        },
        {
          id: "themes",
          guru: { primary: "#1D4ED8", primaryDark: "#1E3A8A", appTitle: "KelasKita Guru", welcomeBanner: "" },
          siswa: { primary: "#059669", primaryDark: "#065F46", appTitle: "KelasKita Siswa", welcomeBanner: "" },
          developer: { primary: "#334155", primaryDark: "#0F172A", appTitle: "KelasKita Developer", welcomeBanner: "" }
        },
        {
          id: "ai_pro",
          enabled: true,
          apiKey: "",
          priceAi: 100000,
          priceNotif: 75000,
          bundleDiscountPct: 60,
          paymentInfo: "Hubungi Developer (Hendro Atmoko) untuk aktivasi akun Guru Pro."
        }
      ];

      localStorage.setItem(STORAGE_PREFIX + "users", JSON.stringify(seedUsers));
      localStorage.setItem(STORAGE_PREFIX + "allowed_ids", JSON.stringify(seedAllowed));
      localStorage.setItem(STORAGE_PREFIX + "settings", JSON.stringify(seedSettings));
      localStorage.setItem(STORAGE_PREFIX + "app_config", JSON.stringify(seedAppConfig));
      localStorage.setItem(STORAGE_PREFIX + "subjects", JSON.stringify(DEFAULT_SUBJECTS));
      localStorage.setItem(STORAGE_PREFIX + "materials", JSON.stringify(seedMaterials));
      localStorage.setItem(STORAGE_PREFIX + "quizzes", JSON.stringify(seedQuizzes));
      localStorage.setItem(STORAGE_PREFIX + "material_logs", JSON.stringify(seedMaterialLogs));
      localStorage.setItem(STORAGE_PREFIX + "quiz_submissions", JSON.stringify([]));
      localStorage.setItem(STORAGE_PREFIX + "notifications", JSON.stringify(seedNotifications));
    }
  }

  global.KelasKitaDB = new KelasKitaService();
})(window);
