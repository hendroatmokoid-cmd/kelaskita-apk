/**
 * Konfigurasi Firebase (Authentication + Cloud Firestore) untuk KelasKita
 * Project Firebase: aplikasi-guru-siswa
 */
window.KELASKITA_FIREBASE_DEFAULT_CONFIG = {
  apiKey: "AIzaSyBiqvGTmQnqFR6M2L3S50TOkZ4H1PzQzsQ",
  authDomain: "aplikasi-guru-siswa.firebaseapp.com",
  projectId: "aplikasi-guru-siswa",
  storageBucket: "aplikasi-guru-siswa.firebasestorage.app",
  messagingSenderId: "45954373568",
  appId: "1:45954373568:web:413e5d738c8efb4dac1a25"
};

window.getKelasKitaFirebaseConfig = function () {
  try {
    const saved = localStorage.getItem("kelaskita_firebase_config");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.apiKey && parsed.projectId) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn("Gagal membaca konfigurasi Firebase tersimpan:", e);
  }
  const def = window.KELASKITA_FIREBASE_DEFAULT_CONFIG;
  if (def && def.apiKey && def.apiKey !== "YOUR_API_KEY" && def.projectId) {
    return def;
  }
  return null;
};

window.saveKelasKitaFirebaseConfig = function (configObj) {
  if (!configObj || !configObj.apiKey || !configObj.projectId) {
    localStorage.removeItem("kelaskita_firebase_config");
    return false;
  }
  localStorage.setItem("kelaskita_firebase_config", JSON.stringify(configObj));
  return true;
};
