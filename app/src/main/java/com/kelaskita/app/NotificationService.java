package com.kelaskita.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Layanan latar belakang KelasKita untuk memantau notifikasi baru secara otomatis
 * bahkan ketika aplikasi ditutup/diminimalkan (100% kompatibel dengan Firebase Spark Plan).
 */
public class NotificationService extends Service {

    public static final String PREFS_NAME = "kelaskita_bg_prefs";
    public static final String CHANNEL_BG = "kelaskita_bg_service";
    public static final String CHANNEL_GENERAL = "kelaskita_general";
    public static final String CHANNEL_WARNING = "kelaskita_warning";
    private static final int FG_NOTIFICATION_ID = 9001;

    private ScheduledExecutorService scheduler;
    private int idleTickCount = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String userId = prefs.getString("userId", "");
        if (userId == null || userId.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification fgNotif = buildForegroundNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                    this,
                    FG_NOTIFICATION_ID,
                    fgNotif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            );
        } else {
            startForeground(FG_NOTIFICATION_ID, fgNotif);
        }

        if (scheduler == null || scheduler.isShutdown()) {
            scheduler = Executors.newSingleThreadScheduledExecutor();
            scheduler.scheduleWithFixedDelay(this::pollSafely, 10, 45, TimeUnit.SECONDS);
        }

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    public static void createChannels(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;

            NotificationChannel bg = new NotificationChannel(
                    CHANNEL_BG,
                    "Layanan Latar Belakang KelasKita",
                    NotificationManager.IMPORTANCE_MIN
            );
            bg.setDescription("Menjaga agar notifikasi materi dan soal baru tetap masuk otomatis.");
            bg.setShowBadge(false);
            nm.createNotificationChannel(bg);

            NotificationChannel general = new NotificationChannel(
                    CHANNEL_GENERAL,
                    "Materi & Soal Baru",
                    NotificationManager.IMPORTANCE_HIGH
            );
            general.setDescription("Notifikasi ketika guru mengirim materi pelajaran atau soal baru.");
            general.enableVibration(true);
            nm.createNotificationChannel(general);

            NotificationChannel warning = new NotificationChannel(
                    CHANNEL_WARNING,
                    "Peringatan Batas Waktu Soal",
                    NotificationManager.IMPORTANCE_HIGH
            );
            warning.setDescription("Peringatan penting saat siswa melewati batas waktu pengerjaan soal.");
            warning.enableVibration(true);
            nm.createNotificationChannel(warning);
        }
    }

    private Notification buildForegroundNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_BG)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle("KelasKita")
                .setContentText("Aktif memantau materi & soal terbaru")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setOngoing(true)
                .setSilent(true)
                .setContentIntent(pi)
                .build();
    }

    private void pollSafely() {
        try {
            // Jika aplikasi sedang terbuka di layar, WebView sudah menerima real-time onSnapshot
            if (MainActivity.isAppInForeground) {
                return;
            }

            // Saat layar HP mati, hemat baterai & kuota dengan cek tiap ~2,5 menit (3x45 detik)
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                idleTickCount++;
                if (idleTickCount % 3 != 0) return;
            } else {
                idleTickCount = 0;
            }

            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String userId = prefs.getString("userId", "");
            String role = prefs.getString("role", "");
            String userClass = prefs.getString("userClass", "");
            String apiKey = prefs.getString("apiKey", "");
            String projectId = prefs.getString("projectId", "");
            String idToken = prefs.getString("idToken", "");
            String refreshToken = prefs.getString("refreshToken", "");
            long tokenExpiryMs = prefs.getLong("tokenExpiryMs", 0L);

            if (userId.isEmpty() || projectId.isEmpty() || apiKey.isEmpty()) return;

            // Segarkan token autentikasi otomatis jika hampir kadaluarsa
            if ((idToken.isEmpty() || System.currentTimeMillis() >= tokenExpiryMs - 120_000L) && !refreshToken.isEmpty()) {
                String refreshed = refreshFirebaseIdToken(apiKey, refreshToken, prefs);
                if (refreshed != null && !refreshed.isEmpty()) {
                    idToken = refreshed;
                }
            }
            if (idToken.isEmpty()) return;

            // 1. Cek notifikasi yang ditujukan langsung ke userId ini
            checkFirestoreNotifications(projectId, idToken, "targetUserId", userId, userId, prefs);

            // 2. Jika Siswa, cek notifikasi untuk kelasnya
            if ("siswa".equals(role) && !userClass.isEmpty()) {
                checkFirestoreNotifications(projectId, idToken, "targetClass", userClass.toUpperCase(), userId, prefs);
            }
        } catch (Exception ignored) {
            // Tetap senyap bila sedang offline
        }
    }

    private String refreshFirebaseIdToken(String apiKey, String refreshToken, SharedPreferences prefs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://securetoken.googleapis.com/v1/token?key=" + apiKey);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");

            String body = "grant_type=refresh_token&refresh_token=" + Uri.encode(refreshToken);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() == 200) {
                String resp = readStream(conn.getInputStream());
                JSONObject json = new JSONObject(resp);
                String newIdToken = json.optString("id_token", "");
                String newRefresh = json.optString("refresh_token", refreshToken);
                long expiresInSec = json.optLong("expires_in", 3600L);
                if (!newIdToken.isEmpty()) {
                    prefs.edit()
                            .putString("idToken", newIdToken)
                            .putString("refreshToken", newRefresh)
                            .putLong("tokenExpiryMs", System.currentTimeMillis() + (expiresInSec * 1000L))
                            .apply();
                    return newIdToken;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private void checkFirestoreNotifications(
            String projectId,
            String idToken,
            String fieldName,
            String fieldValue,
            String currentUserId,
            SharedPreferences prefs
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents:runQuery");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

            // Query 1-field tunggal (tidak memerlukan composite index manual)
            JSONObject queryPayload = new JSONObject();
            JSONObject structured = new JSONObject();
            JSONArray fromArr = new JSONArray();
            fromArr.put(new JSONObject().put("collectionId", "notifications"));
            structured.put("from", fromArr);

            JSONObject fieldFilter = new JSONObject();
            fieldFilter.put("field", new JSONObject().put("fieldPath", fieldName));
            fieldFilter.put("op", "EQUAL");
            fieldFilter.put("value", new JSONObject().put("stringValue", fieldValue));
            structured.put("where", new JSONObject().put("fieldFilter", fieldFilter));
            queryPayload.put("structuredQuery", structured);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(queryPayload.toString().getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() != 200) return;

            String resp = readStream(conn.getInputStream());
            JSONArray results = new JSONArray(resp);

            Set<String> dismissed = new HashSet<>(prefs.getStringSet("dismissed_notifs", new HashSet<>()));
            Set<String> notified = new HashSet<>(prefs.getStringSet("notified_notifs", new HashSet<>()));
            boolean changed = false;

            for (int i = 0; i < results.length(); i++) {
                JSONObject row = results.optJSONObject(i);
                if (row == null || !row.has("document")) continue;
                JSONObject doc = row.getJSONObject("document");
                String fullName = doc.optString("name", "");
                int slash = fullName.lastIndexOf('/');
                String docId = slash >= 0 ? fullName.substring(slash + 1) : fullName;
                if (docId.isEmpty()) continue;

                JSONObject fields = doc.optJSONObject("fields");
                if (fields == null) continue;

                // Cek apakah user sudah membaca notifikasi ini di server
                if (isUserInReadBy(fields, currentUserId)) {
                    if (!dismissed.contains(docId)) {
                        dismissed.add(docId);
                        changed = true;
                    }
                    NotificationManagerCompat.from(this).cancel(notifIntId(docId));
                    continue;
                }

                // Jangan tampilkan ulang jika sudah pernah diklik/dibuka atau sudah ditampilkan
                if (dismissed.contains(docId) || notified.contains(docId)) {
                    continue;
                }

                String title = getStringField(fields, "title", "KelasKita");
                String body = getStringField(fields, "body", "");
                String type = getStringField(fields, "type", "general");
                String refId = getStringField(fields, "refId", "");

                showSystemNotification(this, docId, title, body, type, refId);
                notified.add(docId);
                changed = true;
            }

            if (changed) {
                prefs.edit()
                        .putStringSet("dismissed_notifs", dismissed)
                        .putStringSet("notified_notifs", notified)
                        .apply();
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private boolean isUserInReadBy(JSONObject fields, String userId) {
        JSONObject readByObj = fields.optJSONObject("readBy");
        if (readByObj == null) return false;
        JSONObject arrayVal = readByObj.optJSONObject("arrayValue");
        if (arrayVal == null) return false;
        JSONArray values = arrayVal.optJSONArray("values");
        if (values == null) return false;
        for (int i = 0; i < values.length(); i++) {
            JSONObject item = values.optJSONObject(i);
            if (item != null && userId.equals(item.optString("stringValue", ""))) {
                return true;
            }
        }
        return false;
    }

    private String getStringField(JSONObject fields, String key, String fallback) {
        JSONObject f = fields.optJSONObject(key);
        if (f == null) return fallback;
        return f.optString("stringValue", fallback);
    }

    private String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    public static int notifIntId(String notifId) {
        if (notifId == null || notifId.isEmpty()) {
            return (int) (System.currentTimeMillis() & 0x7fffffff);
        }
        int h = Math.abs(notifId.hashCode());
        return h == FG_NOTIFICATION_ID ? h + 1 : h;
    }

    public static void showSystemNotification(
            Context ctx,
            String notifId,
            String title,
            String body,
            String type,
            String refId
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        createChannels(ctx);
        String channelId = "warning".equals(type) ? CHANNEL_WARNING : CHANNEL_GENERAL;
        int nId = notifIntId(notifId);

        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra("notif_id", notifId != null ? notifId : "");
        intent.putExtra("notif_type", type != null ? type : "");
        intent.putExtra("notif_ref_id", refId != null ? refId : "");

        PendingIntent pi = PendingIntent.getActivity(
                ctx,
                nId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title != null && !title.isEmpty() ? title : "KelasKita")
                .setContentText(body != null ? body : "")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setSound(soundUri)
                .setVibrate(new long[]{0, 250, 150, 250})
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(pi);

        NotificationManagerCompat.from(ctx).notify(nId, builder.build());
    }
}
