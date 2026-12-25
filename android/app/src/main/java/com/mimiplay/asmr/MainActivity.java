package com.mimiplay.asmr;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.HashMap;
import java.util.Map;

/**
 * MimiPlay — a completely local WebView shell for the ASMR player.
 * All content is served from APK assets through an intercepted HTTPS origin,
 * which keeps IndexedDB, Web Audio and Media Session features working offline.
 */
public class MainActivity extends Activity {
    // Use the same reserved-looking HTTPS origin as AndroidX WebViewAssetLoader. A ".local"
    // hostname can be blocked by newer Android local-network policies before interception.
    private static final String HOST = "appassets.androidplatform.net";
    static final String ASSET_PREFIX = "/assets/www/";
    private static final String START_URL = "https://" + HOST + ASSET_PREFIX + "index.html";
    private static final int ASSET_SERVER_PORT = 47821;
    private static final int FILE_CHOOSER_REQUEST = 4107;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4108;
    private static final int BACKGROUND = Color.parseColor("#0A0614");

    private static WeakReference<MainActivity> INSTANCE;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private AssetServer assetServer;
    private boolean fallbackStarted;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        INSTANCE = new WeakReference<>(this);
        getWindow().setStatusBarColor(BACKGROUND);
        getWindow().setNavigationBarColor(BACKGROUND);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        webView = new WebView(this);
        webView.setBackgroundColor(BACKGROUND);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new LocalContentClient());
        webView.setWebChromeClient(new FilePickerClient());
        webView.addJavascriptInterface(new NativeBridge(), "VoiceShelfAndroid");
        webView.loadUrl(START_URL);
    }

    private class LocalContentClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if ("https".equals(scheme) && HOST.equals(host)) {
                return serveAsset(uri.getPath());
            }
            // Loopback fallback (AssetServer) requests must reach the local HTTP server.
            if ("http".equals(scheme) && "127.0.0.1".equals(host)) {
                return super.shouldInterceptRequest(view, request);
            }
            if ("http".equals(scheme) || "https".equals(scheme)) {
                // The app makes no network requests; block any external resource too.
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                        new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            return !(HOST.equals(host) || "127.0.0.1".equals(host));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                handleMainFrameFailure(view, request.getUrl(),
                        "net error " + error.getErrorCode() + ": " + error.getDescription());
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                        WebResourceResponse errorResponse) {
            if (request != null && request.isForMainFrame()) {
                handleMainFrameFailure(view, request.getUrl(),
                        "HTTP " + errorResponse.getStatusCode() + " " + errorResponse.getReasonPhrase());
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (url == null || fallbackStarted) return;
            if (!url.startsWith("https://" + HOST + ASSET_PREFIX)) return;
            // Extra safety net for WebViews that do not call the error callbacks for a
            // failed intercepted navigation: verify the app script really booted.
            view.evaluateJavascript("typeof window.VoiceShelfPause === 'function'", value -> {
                if (!"true".equals(value)) {
                    handleMainFrameFailure(view, Uri.parse(url), "page script did not boot");
                }
            });
        }

        private WebResourceResponse serveAsset(String uriPath) {
            if (uriPath == null || !uriPath.startsWith(ASSET_PREFIX)) {
                Log.w("MimiPlay", "Unexpected local asset path: " + uriPath);
                return notFound();
            }
            String path = uriPath.substring(ASSET_PREFIX.length());
            if (path.isEmpty() || path.endsWith("/")) path += "index.html";
            if (path.contains("..")) return notFound();
            try {
                InputStream stream = getAssets().open("www/" + path);
                String mime = mimeOf(path);
                // Simple 3-argument response is the same form WebViewAssetLoader uses and is
                // accepted by every WebView implementation.
                return new WebResourceResponse(mime, isTextualMime(mime) ? "utf-8" : null, stream);
            } catch (IOException e) {
                Log.e("MimiPlay", "Missing asset: www/" + path, e);
                return notFound();
            }
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void handleMainFrameFailure(WebView view, Uri failedUrl, String reason) {
        String host = failedUrl == null ? "" : failedUrl.getHost();
        Log.e("MimiPlay", "Main frame failed (" + host + "): " + reason);
        if ("127.0.0.1".equals(host)) {
            // The loopback fallback also failed: show an actionable local error page.
            showLoadFailure(view, reason);
            return;
        }
        if (fallbackStarted) return;
        fallbackStarted = true;
        // Let WebView finish dispatching the failed primary navigation before replacing it.
        view.post(() -> {
            try {
                if (assetServer == null) assetServer = new AssetServer(getAssets());
                int port = assetServer.start(ASSET_SERVER_PORT);
                String fallbackUrl = "http://127.0.0.1:" + port + ASSET_PREFIX + "index.html";
                Log.i("MimiPlay", "Falling back to loopback asset server: " + fallbackUrl);
                view.loadUrl(fallbackUrl);
            } catch (Exception e) {
                Log.e("MimiPlay", "Loopback fallback failed to start", e);
                showLoadFailure(view, reason + "; loopback server: " + e.getMessage());
            }
        });
    }

    private void showLoadFailure(WebView view, String reason) {
        String safe = reason == null ? "" : reason.replace("&", "&amp;").replace("<", "&lt;");
        String html = "<!doctype html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>html,body{background:#0a0614;color:#f1eaff;font-family:sans-serif;margin:0;padding:32px;line-height:1.65}"
                + "h1{font-size:22px;color:#d0bcff} code{display:block;white-space:pre-wrap;background:#171026;"
                + "border:1px solid #3b2b63;border-radius:12px;padding:14px;color:#b8abc9;font-size:12px;margin-top:18px}</style>"
                + "</head><body><h1>MimiPlay 无法加载页面</h1>"
                + "<p>请先在应用商店更新 <b>Android System WebView</b>，再重新打开 MimiPlay。"
                + "如果仍然失败，请把下面这行信息发给开发者。</p>"
                + "<code>" + safe + "</code></body></html>";
        view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    static String mimeOf(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "text/javascript";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    static boolean isTextualMime(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript")
                || mime.contains("json") || mime.contains("manifest") || mime.contains("svg");
    }

    private class FilePickerClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(intent, "选择音频或字幕"), FILE_CHOOSER_REQUEST);
                return true;
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (fileCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) results[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(results);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private class NativeBridge {
        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public void setPlaying(final boolean playing, final String title) {
            runOnUiThread(() -> {
                if (playing) startPlayback(title);
                else stopPlayback();
            });
        }
    }

    private void startPlayback(String title) {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
        }
        Intent intent = new Intent(this, PlaybackService.class)
                .setAction(PlaybackService.ACTION_START)
                .putExtra(PlaybackService.EXTRA_TITLE, title == null ? "ASMR 音频" : title);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent);
        else startService(intent);
    }

    private void stopPlayback() {
        stopService(new Intent(this, PlaybackService.class));
    }

    static void pauseFromNotification() {
        final MainActivity activity = INSTANCE == null ? null : INSTANCE.get();
        if (activity == null || activity.webView == null) return;
        activity.runOnUiThread(() -> {
            if (activity.webView != null) {
                activity.webView.evaluateJavascript("window.VoiceShelfPause && window.VoiceShelfPause()", null);
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript("!!(window.VoiceShelfHandleBack && window.VoiceShelfHandleBack())", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        stopService(new Intent(this, PlaybackService.class));
        if (assetServer != null) {
            assetServer.stop();
            assetServer = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("VoiceShelfAndroid");
            webView.destroy();
            webView = null;
        }
        if (INSTANCE != null && INSTANCE.get() == this) INSTANCE = null;
        super.onDestroy();
    }
}
