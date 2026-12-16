package com.kevinai.pro;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ForexBackgroundManager {

    private static final String TAG = "ForexBackgroundManager";

    public static final String ACTION_CHECK_FOREX_UPDATES =
            "com.kevinai.pro.action.CHECK_FOREX_UPDATES";
    public static final String ACTION_FOREX_UPDATE_DELIVERED =
            "com.kevinai.pro.action.FOREX_UPDATE_DELIVERED";
    public static final String EXTRA_FOREX_JSON = "forex_json";
    public static final String EXTRA_FOREX_UPDATE_ID = "forex_update_id";

    public static final String FOREX_CHANNEL_ID = "kevin_forex_alerts_v1";
    private static final String FOREX_SHADE_CHANNEL_ID = "kevin_forex_shade_v1";
    private static final long HEADS_UP_DURATION_MS = 3200L;
    private static final int ALARM_REQUEST_CODE = 9015;

    private static final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean isNetworkCallbackRegistered = new AtomicBoolean(false);
    private static final AtomicBoolean isChecking = new AtomicBoolean(false);

    private ForexBackgroundManager() {}

    public static void init(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        scheduleNextCheck(appCtx);
        registerNetworkCallback(appCtx);
    }

    public static void scheduleNextCheck(Context context) {
        if (context == null) return;
        try {
            if (!KevinAgentPrefs.isForexMonitorEnabled(context)) {
                return;
            }
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;

            int intervalMinutes = KevinAgentPrefs.getForexIntervalMinutes(context);
            long intervalMs = Math.max(5, intervalMinutes) * 60_000L;
            long triggerAtMs = System.currentTimeMillis() + intervalMs;

            Intent alarmIntent = new Intent(context, DailyNewsAlarmReceiver.class);
            alarmIntent.setAction(ACTION_CHECK_FOREX_UPDATES);

            PendingIntent pi = PendingIntent.getBroadcast(
                    context,
                    ALARM_REQUEST_CODE,
                    alarmIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (Throwable t) {
            Log.w(TAG, "scheduleNextCheck failed: " + t.getMessage());
        }
    }

    private static void registerNetworkCallback(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        if (isNetworkCallbackRegistered.getAndSet(true)) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            NetworkRequest request = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            cm.registerNetworkCallback(request, new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    checkAndDeliverForexAsync(context);
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "registerNetworkCallback failed: " + t.getMessage());
        }
    }

    public static void checkAndDeliverForexAsync(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        executor.execute(() -> {
            try {
                checkAndDeliverForexSync(appCtx);
            } catch (Throwable t) {
                Log.w(TAG, "checkAndDeliverForexSync error: " + t.getMessage());
            }
        });
    }

    public static synchronized void checkAndDeliverForexSync(Context context) {
        if (context == null) return;
        if (!KevinAgentPrefs.isForexMonitorEnabled(context)) return;

        long now = System.currentTimeMillis();
        long intervalMs = Math.max(5, KevinAgentPrefs.getForexIntervalMinutes(context)) * 60_000L;
        long lastCheckMs = KevinAgentPrefs.getForexLastCheckMs(context);
        if (lastCheckMs > 0L && (now - lastCheckMs) < Math.max(120_000L, intervalMs - 30_000L)) {
            scheduleNextCheck(context);
            return;
        }

        if (isChecking.getAndSet(true)) return;

        try {
            if (!DailyNewsManager.isNetworkConnected(context)) {
                scheduleNextCheck(context);
                return;
            }

            KevinAgentPrefs.setForexLastCheckMs(context, now);

            String baseUrl = KevinAgentPrefs.getEffectiveBackendBaseUrl(context);
            String pollUrl = baseUrl + "/api/forex-updates/poll";

            JSONObject payload = new JSONObject();
            payload.put("seenHashes", new JSONArray(KevinAgentPrefs.getForexSeenHashesJson(context)));
            payload.put("watchedPairs", new JSONArray(KevinAgentPrefs.getForexWatchedPairsJson(context)));
            payload.put("language", KevinAgentPrefs.getForexLanguage(context));
            payload.put("force", false);

            List<String> apiKeys = KevinAgentPrefs.getApiKeysList(context);
            if (!apiKeys.isEmpty()) {
                JSONArray keysArr = new JSONArray();
                for (String k : apiKeys) keysArr.put(k);
                payload.put("customApiKeys", keysArr);
            }

            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(pollUrl).openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(25_000);
                conn.setDoInput(true);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("User-Agent", "KevinAI-Android-Forex/1.0");

                byte[] postBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(postBytes.length);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(postBytes);
                    os.flush();
                }

                if (conn.getResponseCode() == HttpURLConnection.HTTP_OK) {
                    BufferedReader reader = new BufferedReader(
                            new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    );
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = reader.readLine()) != null) sb.append(line);
                    reader.close();

                    JSONObject resObj = new JSONObject(sb.toString());
                    JSONArray seenAdded = resObj.optJSONArray("seenHashesAdded");
                    if (seenAdded != null && seenAdded.length() > 0) {
                        KevinAgentPrefs.appendForexSeenHashesJson(context, seenAdded.toString());
                    }

                    JSONArray updates = resObj.optJSONArray("updates");
                    if (updates != null && updates.length() > 0) {
                        for (int i = 0; i < updates.length(); i++) {
                            JSONObject upd = updates.optJSONObject(i);
                            if (upd == null) continue;
                            String updateId = upd.optString("updateId", "");
                            String body = upd.optString("body", "");
                            if (TextUtils.isEmpty(updateId) || TextUtils.isEmpty(body)) continue;

                            JSONArray artHashes = upd.optJSONArray("articleHashes");
                            String artHashesJson = artHashes != null ? artHashes.toString() : "[]";
                            if (KevinAgentPrefs.isForexUpdateNotified(context, updateId, artHashesJson)) {
                                continue;
                            }

                            KevinAgentPrefs.markForexUpdateNotified(context, updateId, artHashesJson);
                            KevinAgentPrefs.addPendingForexUpdate(context, upd);

                            String cleanSummary = buildConciseForexPreview(upd);
                            showHeadsUpForexNotification(
                                    context,
                                    "Izi AI: Forex Update 🚨",
                                    cleanSummary,
                                    updateId,
                                    upd.toString()
                            );

                            Intent deliveredIntent = new Intent(ACTION_FOREX_UPDATE_DELIVERED);
                            deliveredIntent.putExtra(EXTRA_FOREX_UPDATE_ID, updateId);
                            deliveredIntent.putExtra(EXTRA_FOREX_JSON, upd.toString());
                            context.sendBroadcast(deliveredIntent);
                        }
                    }
                }
            } catch (Throwable netErr) {
                Log.w(TAG, "Forex poll error: " + netErr.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }

            scheduleNextCheck(context);
        } catch (Throwable t) {
            Log.e(TAG, "checkAndDeliverForexSync failed: " + t.getMessage());
        } finally {
            isChecking.set(false);
        }
    }

    private static String buildConciseForexPreview(JSONObject upd) {
        String raw = upd.optString("preview", "");
        if (TextUtils.isEmpty(raw)) {
            raw = upd.optString("body", "");
        }
        String clean = raw
                .replaceAll("\\[src:\\s*[\\d,\\s]+\\]", "")
                .replaceAll("[#*>_`📌💡]", " ")
                .replace("---", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (TextUtils.isEmpty(clean)) {
            clean = upd.optString("title", "Amakuru mashya y'isoko rya Forex arahari.");
        }
        return clean.length() > 160 ? clean.substring(0, 157) + "..." : clean;
    }

    public static boolean showHeadsUpForexNotification(
            Context context,
            String title,
            String preview,
            String updateId,
            String updateJson
    ) {
        if (context == null) return false;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;

            boolean notificationsEnabled = Build.VERSION.SDK_INT < Build.VERSION_CODES.N || nm.areNotificationsEnabled();

            int whistleResId = context.getResources().getIdentifier(
                    "kevin_news_whistle",
                    "raw",
                    context.getPackageName()
            );
            Uri customSoundUri = whistleResId != 0
                    ? Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + whistleResId)
                    : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        FOREX_CHANNEL_ID,
                        "Izi AI Forex Alerts",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Amakuru mashya ya Forex n'isoko ry'ivunjisha");
                channel.enableVibration(true);
                channel.setVibrationPattern(new long[]{0, 260, 120, 260});
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#10b981"));
                channel.setShowBadge(true);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);

                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .build();
                channel.setSound(customSoundUri, audioAttributes);
                nm.createNotificationChannel(channel);

                NotificationChannel shadeChannel = new NotificationChannel(
                        FOREX_SHADE_CHANNEL_ID,
                        "Izi AI Forex Notification Panel",
                        NotificationManager.IMPORTANCE_DEFAULT
                );
                shadeChannel.setDescription("Amakuru ya Forex abikwa muri notification panel");
                shadeChannel.enableVibration(false);
                shadeChannel.setSound(null, null);
                shadeChannel.setShowBadge(true);
                shadeChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(shadeChannel);
            }

            String safeTitle = !TextUtils.isEmpty(title) ? title : "Izi AI: Forex Update 🚨";
            String safePreview = !TextUtils.isEmpty(preview) ? preview : "Amakuru mashya y'isoko rya Forex arahari.";
            long postedAtMs = System.currentTimeMillis();

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            openIntent.putExtra("from_forex_update", true);
            openIntent.putExtra("from_forex_update_id", updateId != null ? updateId : "");
            if (!TextUtils.isEmpty(updateJson)) {
                openIntent.putExtra("from_forex_json", updateJson);
            }

            String seed = !TextUtils.isEmpty(updateId) ? ("forex_" + updateId) : ("forex_" + safePreview);
            final int reqCode = 60000 + (Math.abs(seed.hashCode()) % 100000);

            PendingIntent pendingIntent = PendingIntent.getActivity(
                    context,
                    reqCode,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.BigTextStyle bigStyle = new NotificationCompat.BigTextStyle()
                    .setBigContentTitle(safeTitle)
                    .bigText(safePreview);

            NotificationCompat.Builder headsUpBuilder = new NotificationCompat.Builder(context, FOREX_CHANNEL_ID)
                    .setSmallIcon(com.kevinai.pro.R.mipmap.ic_launcher)
                    .setContentTitle(safeTitle)
                    .setContentText(safePreview)
                    .setStyle(bigStyle)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setWhen(postedAtMs)
                    .setShowWhen(true)
                    .setAutoCancel(true)
                    .setOngoing(false)
                    .setNumber(1)
                    .setContentIntent(pendingIntent)
                    .setVibrate(new long[]{0, 260, 120, 260})
                    .setSound(customSoundUri)
                    .setDefaults(Notification.DEFAULT_LIGHTS | Notification.DEFAULT_VIBRATE)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            nm.notify(reqCode, headsUpBuilder.build());

            final Context appCtx = context.getApplicationContext();
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    NotificationManager delayedNm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (delayedNm == null) return;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        boolean stillActive = false;
                        for (StatusBarNotification sbn : delayedNm.getActiveNotifications()) {
                            if (sbn.getId() == reqCode) {
                                stillActive = true;
                                break;
                            }
                        }
                        if (!stillActive) return;
                    }
                    NotificationCompat.Builder shadeBuilder = new NotificationCompat.Builder(appCtx, FOREX_SHADE_CHANNEL_ID)
                            .setSmallIcon(com.kevinai.pro.R.mipmap.ic_launcher)
                            .setContentTitle(safeTitle)
                            .setContentText(safePreview)
                            .setStyle(new NotificationCompat.BigTextStyle().setBigContentTitle(safeTitle).bigText(safePreview))
                            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                            .setWhen(postedAtMs)
                            .setShowWhen(true)
                            .setAutoCancel(true)
                            .setOngoing(false)
                            .setSilent(true)
                            .setOnlyAlertOnce(true)
                            .setDefaults(0)
                            .setNumber(1)
                            .setContentIntent(pendingIntent)
                            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

                    delayedNm.notify(reqCode, shadeBuilder.build());
                } catch (Throwable ignored) {}
            }, HEADS_UP_DURATION_MS);

            return notificationsEnabled;
        } catch (Throwable t) {
            Log.w(TAG, "showHeadsUpForexNotification failed: " + t.getMessage());
            return false;
        }
    }
}
