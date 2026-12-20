package com.kevinai.pro;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {

    private static final int AUDIO_PERMISSION_REQUEST_CODE = 1001;
    private static final int SCREEN_CAPTURE_REQUEST_CODE = 1002;
    private static final int NOTIFICATION_PERMISSION_REQUEST_CODE = 1003;
    public static final int GMAIL_AUTH_REQUEST_CODE = 1005;
    private boolean waitingForNotificationPermission;
    private KevinAgentBridge agentBridge;
    private ValueCallback<Uri[]> pendingWebFileCallback;
    private ActivityResultLauncher<Intent> webFileChooserLauncher;

    private final android.content.BroadcastReceiver screenCaptureReceiver =
            new android.content.BroadcastReceiver() {
                @Override
                public void onReceive(android.content.Context context, Intent intent) {
                    String action = intent != null ? intent.getAction() : null;
                    if (action == null) return;
                    if (ScreenCaptureService.ACTION_SCREEN_FRAME.equals(action)) {
                        String frame = intent.getStringExtra(ScreenCaptureService.EXTRA_FRAME);
                        if (frame != null) {
                            dispatchScreenFrame(frame);
                        }
                    } else if (ScreenCaptureService.ACTION_STOP.equals(action)) {
                        dispatchScreenSharingState(false);
                    } else if (KevinNotificationListenerService.ACTION_WHATSAPP_REPLIED.equals(action)) {
                        dispatchWhatsAppAutoReply(
                                intent.getStringExtra(KevinNotificationListenerService.EXTRA_SENDER),
                                intent.getStringExtra(KevinNotificationListenerService.EXTRA_INCOMING),
                                intent.getStringExtra(KevinNotificationListenerService.EXTRA_REPLY)
                        );
                    } else if (KevinWakeWordService.ACTION_WAKE_WORD_IN_APP.equals(action)) {
                        dispatchInAppWakeWord(intent.getStringExtra(KevinWakeWordService.EXTRA_WAKE_COMMAND));
                    } else if (DailyNewsManager.ACTION_NEWS_BRIEFING_DELIVERED.equals(action)) {
                        dispatchNewsBriefingDelivered(intent.getStringExtra(DailyNewsManager.EXTRA_BRIEFING_JSON));
                    } else if (ForexBackgroundManager.ACTION_FOREX_UPDATE_DELIVERED.equals(action)) {
                        dispatchForexUpdateDelivered(intent.getStringExtra(ForexBackgroundManager.EXTRA_FOREX_JSON));
                    }
                }
            };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DocumentFilePlugin.class);
        super.onCreate(savedInstanceState);

        webFileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    ValueCallback<Uri[]> callback = pendingWebFileCallback;
                    pendingWebFileCallback = null;
                    if (callback == null) return;
                    Uri[] uris = null;
                    try {
                        if (result != null && result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                            Intent data = result.getData();
                            ClipData clipData = data.getClipData();
                            if (clipData != null && clipData.getItemCount() > 0) {
                                int count = clipData.getItemCount();
                                List<Uri> list = new ArrayList<>();
                                for (int i = 0; i < count; i++) {
                                    Uri u = clipData.getItemAt(i).getUri();
                                    if (u != null) list.add(u);
                                }
                                if (!list.isEmpty()) {
                                    uris = list.toArray(new Uri[0]);
                                }
                            } else if (data.getData() != null) {
                                uris = new Uri[] { data.getData() };
                            }
                        }
                    } catch (Throwable ignored) {
                        uris = null;
                    }
                    callback.onReceiveValue(uris);
                }
        );

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                    this,
                    new String[] {
                        Manifest.permission.RECORD_AUDIO,
                        Manifest.permission.MODIFY_AUDIO_SETTINGS,
                        Manifest.permission.CAMERA
                    },
                    AUDIO_PERMISSION_REQUEST_CODE
            );
        }

        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.grant(request.getResources());
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (fileChooserParams != null && fileChooserParams.isCaptureEnabled()) {
                    return super.onShowFileChooser(webView, filePathCallback, fileChooserParams);
                }
                if (pendingWebFileCallback != null) {
                    try {
                        pendingWebFileCallback.onReceiveValue(null);
                    } catch (Throwable ignored) {}
                    pendingWebFileCallback = null;
                }
                pendingWebFileCallback = filePathCallback;

                try {
                    String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                    boolean allowMultiple = fileChooserParams != null
                            && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;

                    List<String> resolvedMimes = new ArrayList<>();
                    MimeTypeMap mtm = MimeTypeMap.getSingleton();
                    if (acceptTypes != null) {
                        for (String raw : acceptTypes) {
                            if (raw == null) continue;
                            String trimmed = raw.trim().toLowerCase();
                            if (trimmed.isEmpty()) continue;
                            if (trimmed.startsWith(".")) {
                                String ext = trimmed.substring(1);
                                if ("pdf".equals(ext)) {
                                    addUniqueMime(resolvedMimes, "application/pdf");
                                } else if ("doc".equals(ext)) {
                                    addUniqueMime(resolvedMimes, "application/msword");
                                } else if ("docx".equals(ext)) {
                                    addUniqueMime(resolvedMimes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
                                } else if ("md".equals(ext) || "txt".equals(ext) || "csv".equals(ext) || "json".equals(ext) || "js".equals(ext) || "ts".equals(ext) || "py".equals(ext) || "html".equals(ext) || "css".equals(ext)) {
                                    addUniqueMime(resolvedMimes, "text/*");
                                    addUniqueMime(resolvedMimes, "application/json");
                                } else {
                                    String mapped = mtm.getMimeTypeFromExtension(ext);
                                    if (mapped != null && !mapped.isEmpty()) {
                                        addUniqueMime(resolvedMimes, mapped);
                                    }
                                }
                            } else if (trimmed.contains("/")) {
                                addUniqueMime(resolvedMimes, trimmed);
                            }
                        }
                    }

                    Intent pickerIntent = new Intent(Intent.ACTION_GET_CONTENT);
                    pickerIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    pickerIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (allowMultiple) {
                        pickerIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }

                    if (resolvedMimes.size() == 1) {
                        pickerIntent.setType(resolvedMimes.get(0));
                    } else {
                        pickerIntent.setType("*/*");
                        if (!resolvedMimes.isEmpty()) {
                            pickerIntent.putExtra(Intent.EXTRA_MIME_TYPES, resolvedMimes.toArray(new String[0]));
                        }
                    }

                    Intent chooser = Intent.createChooser(pickerIntent, "Hitamo dosiye cyangwa ifoto");
                    webFileChooserLauncher.launch(chooser);
                    return true;
                } catch (Throwable err) {
                    if (pendingWebFileCallback != null) {
                        try {
                            pendingWebFileCallback.onReceiveValue(null);
                        } catch (Throwable ignored) {}
                        pendingWebFileCallback = null;
                    }
                    return super.onShowFileChooser(webView, filePathCallback, fileChooserParams);
                }
            }
        });
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);

        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        recreate();
                    }
                });
                return true;
            }
        });

        agentBridge = new KevinAgentBridge(this, getBridge().getWebView());
        getBridge().getWebView().addJavascriptInterface(new ScreenCaptureBridge(), "KevinScreenCapture");
        getBridge().getWebView().addJavascriptInterface(agentBridge, "KevinAgentBridge");

        IntentFilter filter = new IntentFilter();
        filter.addAction(ScreenCaptureService.ACTION_SCREEN_FRAME);
        filter.addAction(ScreenCaptureService.ACTION_STOP);
        filter.addAction(KevinNotificationListenerService.ACTION_WHATSAPP_REPLIED);
        filter.addAction(KevinWakeWordService.ACTION_WAKE_WORD_IN_APP);
        filter.addAction(DailyNewsManager.ACTION_NEWS_BRIEFING_DELIVERED);
        filter.addAction(ForexBackgroundManager.ACTION_FOREX_UPDATE_DELIVERED);
        ContextCompat.registerReceiver(
                this,
                screenCaptureReceiver,
                filter,
                4
        );

        KevinWakeWordService.syncWithPreferences(this);
        DailyNewsManager.init(this);
        ForexBackgroundManager.cancelScheduledChecks(this);
        handleNewsIntent(getIntent());
        handleLiveScoreIntent(getIntent());
        handleForexIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNewsIntent(intent);
        handleLiveScoreIntent(intent);
        handleForexIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        KevinWakeWordService.setMainVisible(true);
        KevinWakeWordService.syncWithPreferences(this);
        DailyNewsManager.checkAndDeliverNewsAsync(this);
        ForexBackgroundManager.cancelScheduledChecks(this);
        dispatchPendingNativeBriefings();
    }

    @Override
    public void onPause() {
        KevinWakeWordService.setMainVisible(false);
        super.onPause();
    }

    @Override
    public void onDestroy() {
        try {
            unregisterReceiver(screenCaptureReceiver);
        } catch (IllegalArgumentException ignored) {
            // Receiver may already be unregistered during activity recreation.
        }
        super.onDestroy();
    }

    private void requestScreenCapture() {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED) {
            waitingForNotificationPermission = true;
            ActivityCompat.requestPermissions(
                    this,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    NOTIFICATION_PERMISSION_REQUEST_CODE
            );
            return;
        }
        launchScreenCapturePermission();
    }

    private void launchScreenCapturePermission() {
        android.media.projection.MediaProjectionManager manager =
                (android.media.projection.MediaProjectionManager) getSystemService(
                        MEDIA_PROJECTION_SERVICE
                );
        startActivityForResult(manager.createScreenCaptureIntent(), SCREEN_CAPTURE_REQUEST_CODE);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == AUDIO_PERMISSION_REQUEST_CODE) {
            KevinWakeWordService.syncWithPreferences(this);
        }
        if (requestCode == KevinAgentBridge.AGENT_PERMISSIONS_REQUEST_CODE && agentBridge != null) {
            KevinWakeWordService.syncWithPreferences(this);
            agentBridge.dispatchAgentStatus();
            return;
        }
        if (requestCode != NOTIFICATION_PERMISSION_REQUEST_CODE) {
            return;
        }
        boolean shouldContinue = waitingForNotificationPermission;
        waitingForNotificationPermission = false;
        if (shouldContinue
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            launchScreenCapturePermission();
        } else if (shouldContinue) {
            dispatchScreenSharingState(false);
        }
    }

    private void stopScreenCapture() {
        Intent intent = new Intent(this, ScreenCaptureService.class)
                .setAction(ScreenCaptureService.ACTION_STOP);
        startService(intent);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == GMAIL_AUTH_REQUEST_CODE) {
            if (agentBridge != null) {
                agentBridge.dispatchGmailAuthResult(resultCode, data);
            }
            return;
        }
        if (requestCode != SCREEN_CAPTURE_REQUEST_CODE) {
            return;
        }
        if (resultCode != Activity.RESULT_OK || data == null) {
            dispatchScreenSharingState(false);
            return;
        }
        Intent serviceIntent = new Intent(this, ScreenCaptureService.class)
                .setAction(ScreenCaptureService.ACTION_START)
                .putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, resultCode)
                .putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, data);
        ContextCompat.startForegroundService(this, serviceIntent);
        dispatchScreenSharingState(true);
    }

    private void dispatchInAppWakeWord(String trailingCommand) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        KevinWakeWordService.setOverlayVisible(true);
        KevinWakeWordService.pauseListening(this);
        long wakeId = System.currentTimeMillis();
        String quotedCmd = JSONObject.quote(trailingCommand != null ? trailingCommand : "");
        String js = "try{window.__kevinPendingWakeWord={id:" + wakeId + ",command:" + quotedCmd
                + "};window.dispatchEvent(new CustomEvent('kevinWakeWordTriggered',{detail:{id:"
                + wakeId + ",command:" + quotedCmd + "}}));}catch(e){}";
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
    }

    private void dispatchWhatsAppAutoReply(String sender, String incoming, String reply) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            JSONObject payload = new JSONObject();
            payload.put("sender", sender != null ? sender : "");
            payload.put("incoming", incoming != null ? incoming : "");
            payload.put("reply", reply != null ? reply : "");
            String quoted = JSONObject.quote(payload.toString());
            getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('kevinWhatsAppAutoReplied', { detail: JSON.parse(" + quoted + ") }))",
                            null
                    )
            );
        } catch (Exception ignored) {}
    }

    private void dispatchScreenFrame(String frame) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        String safeFrame = JSONObject.quote(frame);
        getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('screenCaptured', { detail: { base64Image: '"
                                + safeFrame.substring(1, safeFrame.length() - 1)
                                + "' } }))",
                        null
                )
        );
    }

    private void dispatchScreenSharingState(boolean active) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('screenSharingState', { detail: { active: "
                                + active + " } }))",
                        null
                )
        );
    }

    private void handleNewsIntent(Intent intent) {
        if (intent == null) return;
        String briefingJson = intent.getStringExtra("from_news_briefing_json");
        if (briefingJson != null && !briefingJson.isEmpty()) {
            dispatchNewsBriefingDelivered(briefingJson);
        } else {
            String slotId = intent.getStringExtra("from_news_slot");
            if (slotId != null && !slotId.isEmpty()) {
                dispatchPendingNativeBriefings();
            }
        }
    }

    private void handleLiveScoreIntent(Intent intent) {
        if (intent == null) return;
        boolean fromLiveScore = intent.getBooleanExtra("from_live_score", false);
        String matchId = intent.getStringExtra("from_live_score_match_id");
        if (!fromLiveScore && (matchId == null || matchId.isEmpty())) return;
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            String safeMatchId = matchId != null ? matchId : "";
            String quotedMatchId = JSONObject.quote(safeMatchId);
            getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                            "try{window.__kevinPendingLiveScoreMatchId=" + quotedMatchId
                                    + ";window.dispatchEvent(new CustomEvent('kevinLiveScoreNotificationTapped',{detail:{matchId:"
                                    + quotedMatchId + "}}));}catch(e){}",
                            null
                    )
            );
        } catch (Exception ignored) {}
    }

    private void dispatchNewsBriefingDelivered(String briefingJson) {
        if (getBridge() == null || getBridge().getWebView() == null || briefingJson == null || briefingJson.isEmpty()) return;
        try {
            String quoted = JSONObject.quote(briefingJson);
            getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                            "try{var _b=JSON.parse(" + quoted + ");if(!Array.isArray(window.__kevinPendingNativeBriefings)){window.__kevinPendingNativeBriefings=[];}window.__kevinPendingNativeBriefings.push(_b);window.dispatchEvent(new CustomEvent('kevinNewsBriefingNativeReceived',{detail:_b}));}catch(e){}",
                            null
                    )
            );
        } catch (Exception ignored) {}
    }

    private void dispatchPendingNativeBriefings() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            String pending = KevinAgentPrefs.peekPendingNewsBriefingsJson(this);
            if (pending != null && !pending.isEmpty() && !pending.equals("[]")) {
                String quoted = JSONObject.quote(pending);
                getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                                "try{var _arr=JSON.parse(" + quoted + ");window.__kevinPendingNativeBriefings=Array.isArray(_arr)?_arr:[_arr];window.dispatchEvent(new CustomEvent('kevinNewsBriefingNativeReceived',{detail:_arr}));}catch(e){}",
                                null
                        )
                );
            }
        } catch (Exception ignored) {}
    }

    private void handleForexIntent(Intent intent) {
        if (intent == null) return;
        boolean fromForex = intent.getBooleanExtra("from_forex_update", false);
        String updateId = intent.getStringExtra("from_forex_update_id");
        String forexJson = intent.getStringExtra("from_forex_json");
        if (forexJson != null && !forexJson.isEmpty()) {
            dispatchForexUpdateDelivered(forexJson);
        }
        if (!fromForex && (updateId == null || updateId.isEmpty())) return;
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            String safeId = updateId != null ? updateId : "";
            String quotedId = JSONObject.quote(safeId);
            getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                            "try{window.__kevinPendingForexUpdateId=" + quotedId
                                    + ";window.dispatchEvent(new CustomEvent('kevinForexNotificationTapped',{detail:{updateId:"
                                    + quotedId + "}}));}catch(e){}",
                            null
                    )
            );
        } catch (Exception ignored) {}
    }

    private void dispatchForexUpdateDelivered(String forexJson) {
        if (getBridge() == null || getBridge().getWebView() == null || forexJson == null || forexJson.isEmpty()) return;
        try {
            String quoted = JSONObject.quote(forexJson);
            getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                            "try{var _f=JSON.parse(" + quoted + ");if(!Array.isArray(window.__kevinPendingNativeForexUpdates)){window.__kevinPendingNativeForexUpdates=[];}window.__kevinPendingNativeForexUpdates.push(_f);window.dispatchEvent(new CustomEvent('kevinForexNativeReceived',{detail:_f}));}catch(e){}",
                            null
                    )
            );
        } catch (Exception ignored) {}
    }

    private void dispatchPendingNativeForexUpdates() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            String pending = KevinAgentPrefs.peekPendingForexUpdatesJson(this);
            if (pending != null && !pending.isEmpty() && !pending.equals("[]")) {
                String quoted = JSONObject.quote(pending);
                getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                                "try{var _arr=JSON.parse(" + quoted + ");window.__kevinPendingNativeForexUpdates=Array.isArray(_arr)?_arr:[_arr];window.dispatchEvent(new CustomEvent('kevinForexNativeReceived',{detail:_arr}));}catch(e){}",
                                null
                        )
                );
            }
        } catch (Exception ignored) {}
    }

    private final class ScreenCaptureBridge {
        @JavascriptInterface
        public void start() {
            runOnUiThread(MainActivity.this::requestScreenCapture);
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(MainActivity.this::stopScreenCapture);
        }
    }

    private static void addUniqueMime(List<String> list, String mime) {
        if (list == null || mime == null) return;
        String trimmed = mime.trim();
        if (!trimmed.isEmpty() && !list.contains(trimmed)) {
            list.add(trimmed);
        }
    }
}
