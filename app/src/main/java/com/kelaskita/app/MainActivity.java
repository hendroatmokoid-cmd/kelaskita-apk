package com.kelaskita.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

public class MainActivity extends AppCompatActivity {

    public static volatile boolean isAppInForeground = false;
    private static final int REQ_NOTIF_PERMISSION = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean pageReady = false;
    private String pendingNotifId = null;
    private String pendingNotifType = null;
    private String pendingNotifRefId = null;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Uri dataUri = result.getData().getData();
                    if (dataUri != null) {
                        uris = new Uri[]{dataUri};
                    }
                }
                filePathCallback.onReceiveValue(uris);
                filePathCallback = null;
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        NotificationService.createChannels(this);
        requestNotificationPermissionIfNeeded();
        extractNotificationIntent(getIntent());

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.addJavascriptInterface(new AndroidBridge(this), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, @NonNull WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, @NonNull WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                // Izinkan aset internal & embed video YouTube/Google Drive di dalam WebView
                if ("appassets.androidplatform.net".equals(host)
                        || host.contains("youtube.com")
                        || host.contains("youtube-nocookie.com")
                        || host.contains("youtu.be")
                        || host.contains("drive.google.com")) {
                    return false;
                }
                // Buka tautan eksternal (seperti Facebook About / link materi) di aplikasi/browser HP
                try {
                    Intent external = new Intent(Intent.ACTION_VIEW, uri);
                    startActivity(external);
                    return true;
                } catch (Exception e) {
                    return false;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageReady = true;
                dispatchPendingNotificationClick();
            }
        });

        // Ganti dialog bawaan browser ("Halaman pada https://appassets...") menjadi dialog bersih "KelasKita"
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("KelasKita")
                        .setMessage(message)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("KelasKita")
                        .setMessage(message)
                        .setPositiveButton("Ya", (d, w) -> result.confirm())
                        .setNegativeButton("Batal", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue != null ? defaultValue : "");
                int pad = (int) (18 * getResources().getDisplayMetrics().density);
                input.setPadding(pad, pad / 2, pad, pad / 2);
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("KelasKita")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("OK", (d, w) -> result.confirm(input.getText().toString()))
                        .setNegativeButton("Batal", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView vw, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                fileChooserLauncher.launch(Intent.createChooser(intent, "Pilih Gambar Materi"));
                return true;
            }
        });

        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        extractNotificationIntent(intent);
        dispatchPendingNotificationClick();
    }

    @Override
    protected void onResume() {
        super.onResume();
        isAppInForeground = true;
    }

    @Override
    protected void onPause() {
        super.onPause();
        isAppInForeground = false;
    }

    private void extractNotificationIntent(Intent intent) {
        if (intent == null) return;
        String nid = intent.getStringExtra("notif_id");
        if (nid != null && !nid.isEmpty()) {
            pendingNotifId = nid;
            pendingNotifType = intent.getStringExtra("notif_type");
            pendingNotifRefId = intent.getStringExtra("notif_ref_id");
            markDismissedLocally(nid);
            NotificationManagerCompat.from(this).cancel(NotificationService.notifIntId(nid));
            intent.removeExtra("notif_id");
        }
    }

    private void dispatchPendingNotificationClick() {
        if (!pageReady || webView == null || pendingNotifId == null) return;
        final String nid = JSONObject.quote(pendingNotifId);
        final String ntype = JSONObject.quote(pendingNotifType != null ? pendingNotifType : "");
        final String nref = JSONObject.quote(pendingNotifRefId != null ? pendingNotifRefId : "");
        pendingNotifId = null;
        pendingNotifType = null;
        pendingNotifRefId = null;

        webView.post(() -> webView.evaluateJavascript(
                "if(window.onAndroidNotificationClick){window.onAndroidNotificationClick(" + nid + "," + ntype + "," + nref + ");}",
                null
        ));
    }

    private void markDismissedLocally(String notifId) {
        if (notifId == null || notifId.isEmpty()) return;
        SharedPreferences prefs = getSharedPreferences(NotificationService.PREFS_NAME, MODE_PRIVATE);
        Set<String> dismissed = new HashSet<>(prefs.getStringSet("dismissed_notifs", new HashSet<>()));
        dismissed.add(notifId);
        prefs.edit().putStringSet("dismissed_notifs", dismissed).apply();
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("window.postMessage({type:'KELASKITA_NAV_BACK'}, '*');", null);
            if (webView.canGoBack()) {
                webView.goBack();
                return;
            }
        }
        // Pindahkan ke latar belakang alih-alih mematikan proses agar notifikasi tetap responsif
        moveTaskToBack(true);
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIF_PERMISSION
                );
            }
        }
    }

    public class AndroidBridge {
        private final Context ctx;

        AndroidBridge(Context ctx) {
            this.ctx = ctx;
        }

        @JavascriptInterface
        public void showNotification(String notifId, String title, String body, String type, String refId) {
            SharedPreferences prefs = ctx.getSharedPreferences(NotificationService.PREFS_NAME, MODE_PRIVATE);
            Set<String> dismissed = new HashSet<>(prefs.getStringSet("dismissed_notifs", new HashSet<>()));
            Set<String> notified = new HashSet<>(prefs.getStringSet("notified_notifs", new HashSet<>()));
            if (notifId != null && !notifId.isEmpty()) {
                if (dismissed.contains(notifId) || notified.contains(notifId)) {
                    return;
                }
                notified.add(notifId);
                prefs.edit().putStringSet("notified_notifs", notified).apply();
            }
            NotificationService.showSystemNotification(ctx, notifId, title, body, type, refId);
        }

        @JavascriptInterface
        public void markNotificationDismissed(String notifId) {
            if (notifId == null || notifId.isEmpty()) return;
            markDismissedLocally(notifId);
            NotificationManagerCompat.from(ctx).cancel(NotificationService.notifIntId(notifId));
        }

        @JavascriptInterface
        public void saveBackgroundSession(
                String userId,
                String role,
                String userClass,
                String idToken,
                String refreshToken,
                String apiKey,
                String projectId
        ) {
            SharedPreferences prefs = ctx.getSharedPreferences(NotificationService.PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                    .putString("userId", userId != null ? userId : "")
                    .putString("role", role != null ? role : "")
                    .putString("userClass", userClass != null ? userClass : "")
                    .putString("idToken", idToken != null ? idToken : "")
                    .putString("refreshToken", refreshToken != null ? refreshToken : "")
                    .putLong("tokenExpiryMs", System.currentTimeMillis() + 3500_000L)
                    .putString("apiKey", apiKey != null ? apiKey : "")
                    .putString("projectId", projectId != null ? projectId : "")
                    .apply();

            Intent svc = new Intent(ctx, NotificationService.class);
            ContextCompat.startForegroundService(ctx, svc);
        }

        @JavascriptInterface
        public void clearBackgroundSession() {
            SharedPreferences prefs = ctx.getSharedPreferences(NotificationService.PREFS_NAME, MODE_PRIVATE);
            prefs.edit().clear().apply();
            ctx.stopService(new Intent(ctx, NotificationService.class));
            NotificationManagerCompat.from(ctx).cancelAll();
        }

        @JavascriptInterface
        public void openExternalUrl(String urlStr) {
            if (urlStr == null || urlStr.isEmpty()) return;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(urlStr));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
            } catch (Exception ignored) {}
        }
    }
}
