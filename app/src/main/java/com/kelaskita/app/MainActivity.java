package com.kelaskita.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.WindowManager;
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
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;
import java.util.HashSet;
import java.util.Set;

public class MainActivity extends AppCompatActivity {

    public static volatile boolean isAppInForeground = false;
    private static final int REQ_NOTIF_PERMISSION = 1001;

    private WebView webView;
    private WebView printWebView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean pageReady = false;
    private volatile boolean examModeActive = false;
    private String pendingNotifId = null;
    private String pendingNotifType = null;
    private String pendingNotifRefId = null;
    private long activeUpdateDownloadId = -1L;
    private File activeUpdateApkFile = null;

    private final BroadcastReceiver updateDownloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (id != -1L && id == activeUpdateDownloadId && activeUpdateApkFile != null && activeUpdateApkFile.exists()) {
                activeUpdateDownloadId = -1L;
                installDownloadedApk(activeUpdateApkFile);
            }
        }
    };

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

        IntentFilter dlFilter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(updateDownloadReceiver, dlFilter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(updateDownloadReceiver, dlFilter);
        }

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
                if ("appassets.androidplatform.net".equals(host)
                        || host.contains("youtube.com")
                        || host.contains("youtube-nocookie.com")
                        || host.contains("youtu.be")
                        || host.contains("drive.google.com")
                        || host.contains("generativelanguage.googleapis.com")) {
                    return false;
                }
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

        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html?app=" + BuildConfig.APP_ROLE);
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(updateDownloadReceiver);
        } catch (Exception ignored) {}
        super.onDestroy();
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
        if (examModeActive && webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "if(window.onAndroidExamFocusLost){window.onAndroidExamFocusLost('Meninggalkan layar aplikasi / membuka aplikasi lain');}",
                    null
            ));
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus && examModeActive && webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "if(window.onAndroidExamFocusLost){window.onAndroidExamFocusLost('Fokus layar ujian berpindah / split-screen / pop-up aplikasi lain');}",
                    null
            ));
        }
    }

    private void installDownloadedApk(File apkFile) {
        try {
            Uri contentUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(installIntent);
        } catch (Exception e) {
            Toast.makeText(this, "Unduhan selesai. Silakan buka file APK di folder Download.", Toast.LENGTH_LONG).show();
        }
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
        public void setExamMode(final boolean enabled) {
            examModeActive = enabled;
            runOnUiThread(() -> {
                if (enabled) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            });
        }

        @JavascriptInterface
        public void printHtmlToPdf(final String htmlContent, final String jobName) {
            runOnUiThread(() -> {
                try {
                    printWebView = new WebView(MainActivity.this);
                    printWebView.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                            if (pm != null) {
                                String safeName = (jobName != null && !jobName.isEmpty()) ? jobName : "KelasKita_Prestasi";
                                PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeName);
                                pm.print(safeName, adapter, new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .build());
                            }
                        }
                    });
                    printWebView.loadDataWithBaseURL(null, htmlContent, "text/html", "UTF-8", null);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Gagal menyiapkan PDF: " + e.getMessage(), Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void downloadAndInstallUpdate(final String apkUrl, final String versionName) {
            if (apkUrl == null || apkUrl.isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    String fileName = "KelasKita-v" + (versionName != null ? versionName : "update") + ".apk";
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir != null) {
                        File target = new File(dir, fileName);
                        if (target.exists()) target.delete();
                        activeUpdateApkFile = target;

                        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(apkUrl));
                            req.setTitle("Memperbarui KelasKita v" + versionName);
                            req.setDescription("Mengunduh pembaruan aplikasi...");
                            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                            req.setDestinationUri(Uri.fromFile(target));
                            activeUpdateDownloadId = dm.enqueue(req);
                            Toast.makeText(MainActivity.this, "Mengunduh KelasKita v" + versionName + "... Pemasangan akan muncul otomatis.", Toast.LENGTH_LONG).show();
                            return;
                        }
                    }
                    openExternalUrl(apkUrl);
                } catch (Exception e) {
                    openExternalUrl(apkUrl);
                }
            });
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
