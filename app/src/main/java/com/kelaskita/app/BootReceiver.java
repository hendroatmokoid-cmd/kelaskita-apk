package com.kelaskita.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import androidx.core.content.ContextCompat;

/**
 * Mengaktifkan kembali layanan notifikasi KelasKita secara otomatis setelah HP di-restart.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            SharedPreferences prefs = context.getSharedPreferences(NotificationService.PREFS_NAME, Context.MODE_PRIVATE);
            String userId = prefs.getString("userId", "");
            if (userId != null && !userId.isEmpty()) {
                Intent svc = new Intent(context, NotificationService.class);
                ContextCompat.startForegroundService(context, svc);
            }
        }
    }
}
