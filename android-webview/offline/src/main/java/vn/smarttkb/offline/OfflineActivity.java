package vn.smarttkb.offline;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.webkit.WebViewAssetLoader;
import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class OfflineActivity extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/assets/offline/index.html";
    private static final int OPEN_FILE = 71, SAVE_FILE = 72;
    private final ExecutorService workers = Executors.newFixedThreadPool(3);
    private WebView webView;
    private PyObject runtime;
    private String pendingFileId;
    private byte[] pendingFileBytes;
    private static final Set<String> ENDPOINTS = new HashSet<>(Arrays.asList("challenge", "verify", "projects", "download", "upload", "backups"));

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TextView loading = new TextView(this);
        loading.setText(R.string.loading_local_data);
        loading.setPadding(32, 72, 32, 32);
        setContentView(loading);
        workers.execute(() -> {
            try {
                synchronized (Python.class) {
                    if (!Python.isStarted()) Python.start(new AndroidPlatform(getApplicationContext()));
                }
                runtime = Python.getInstance().getModule("app.offline.runtime");
                runtime.callAttr("initialize", new java.io.File(getFilesDir(), "offline").getAbsolutePath());
                runOnUiThread(this::showApp);
            } catch (Exception error) {
                runOnUiThread(() -> loading.setText(getString(R.string.load_failed, error.getMessage())));
            }
        });
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void showApp() {
        if (isFinishing() || isDestroyed()) return;
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse response = loader.shouldInterceptRequest(request.getUrl());
                if (response != null) return response;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(),
                        new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.getUrl().toString().equals(HOME);
            }
        });
        webView.setWebChromeClient(new WebChromeClient());
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(0xFF14533F);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        content.requestApplyInsets();
        webView.loadUrl(HOME);
    }

    private void reply(String id, JSONObject value) {
        runOnUiThread(() -> {
            if (webView != null && !isDestroyed())
                webView.evaluateJavascript("window.nativeReply(" + JSONObject.quote(id) + "," + value + ")", null);
        });
    }
    private JSONObject success(Object data) throws Exception {
        return new JSONObject().put("ok", true).put("data", data);
    }
    private void failure(String id, String message) {
        try { reply(id, new JSONObject().put("ok", false).put("message", message)); }
        catch (Exception ignored) { }
    }

    private byte[] readBounded(InputStream stream, int max) throws Exception {
        if (stream == null) throw new Exception("Không nhận được dữ liệu. Hãy thử lại.");
        try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > max) throw new Exception("Tệp hoặc phản hồi vượt giới hạn dung lượng.");
                output.write(buffer, 0, count);
            }
            return output.toByteArray();
        }
    }

    private JSONObject remote(JSONObject request) throws Exception {
        String endpoint = request.getString("endpoint");
        if (!ENDPOINTS.contains(endpoint)) throw new Exception("Thao tác chuyển dữ liệu không hợp lệ.");
        String base = BuildConfig.TRANSFER_BASE_URL;
        if (base.isEmpty()) throw new Exception("Bản cài đặt chưa được cấu hình máy chủ chuyển dữ liệu.");
        URI uri = new URI(base);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null) throw new Exception("Địa chỉ máy chủ không hợp lệ.");
        byte[] body = request.getJSONObject("body").toString().getBytes(StandardCharsets.UTF_8);
        if (body.length > 9 * 1024 * 1024) throw new Exception("Bộ dữ liệu vượt giới hạn tải lên.");
        HttpURLConnection connection = (HttpURLConnection) new URL(base + "/api/offline-transfer/" + endpoint).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(90000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("X-SmartTKB-Transfer", "1");
            connection.setRequestProperty("Cache-Control", "no-store");
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(body); }
            int status = connection.getResponseCode();
            byte[] response = readBounded(status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream(), 25 * 1024 * 1024);
            JSONObject result;
            try { result = new JSONObject(new String(response, StandardCharsets.UTF_8)); }
            catch (org.json.JSONException invalidResponse) {
                result = new JSONObject().put("detail", "Máy chủ chưa trả về dữ liệu hợp lệ. Vui lòng thử lại sau.");
                if (status >= 200 && status < 300) status = 502;
            }
            return new JSONObject().put("status", status).put("body", result);
        } finally { connection.disconnect(); }
    }

    public class Bridge {
        @JavascriptInterface public void request(String id, String operation, String payload) {
            if (id == null || id.length() > 80 || payload == null || payload.length() > 36 * 1024 * 1024) return;
            workers.execute(() -> {
                try {
                    JSONObject data = new JSONObject(payload);
                    switch (operation) {
                        case "info": reply(id, success(new JSONObject().put("transferConfigured", !BuildConfig.TRANSFER_BASE_URL.isEmpty()))); return;
                        case "new_secret":
                            byte[] bytes = new byte[32]; new SecureRandom().nextBytes(bytes);
                            reply(id, success(Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING))); return;
                        case "remote": reply(id, success(remote(data))); return;
                        case "screen_awake":
                            runOnUiThread(() -> {
                                if (data.optBoolean("enabled")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                            });
                            reply(id, success(true)); return;
                        case "open_file": runOnUiThread(() -> chooseFile(id, data, false)); return;
                        case "save_file": runOnUiThread(() -> chooseFile(id, data, true)); return;
                        default:
                            JSONObject response = new JSONObject(runtime.callAttr("request", operation, payload).toString());
                            if (operation.equals("start_solver") && response.optBoolean("ok")) {
                                String job = response.getJSONObject("data").getString("job_id");
                                Intent service = new Intent(OfflineActivity.this, SolverService.class).putExtra("job", job);
                                try {
                                    if (Build.VERSION.SDK_INT >= 26) startForegroundService(service);
                                    else startService(service);
                                } catch (RuntimeException error) {
                                    runtime.callAttr("request", "cancel_solver", new JSONObject().put("job_id", job).toString());
                                    throw error;
                                }
                            }
                            reply(id, response);
                    }
                } catch (Exception error) { failure(id, error.getMessage() == null ? "Không thực hiện được thao tác. Hãy thử lại." : error.getMessage()); }
            });
        }
    }

    private void chooseFile(String id, JSONObject data, boolean save) {
        try {
            if (pendingFileId != null) throw new Exception("Hãy hoàn tất chọn tệp trước đó.");
            Intent intent = new Intent(save ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(save ? data.getString("mime") : "*/*");
            if (save) {
                pendingFileBytes = Base64.decode(data.getString("base64"), Base64.DEFAULT);
                if (pendingFileBytes.length > 24 * 1024 * 1024) throw new Exception("Tệp xuất quá lớn.");
                intent.putExtra(Intent.EXTRA_TITLE, data.getString("filename").replaceAll("[\\\\/:*?\"<>|]", "_"));
            }
            pendingFileId = id;
            startActivityForResult(intent, save ? SAVE_FILE : OPEN_FILE);
        } catch (Exception error) { pendingFileId = null; pendingFileBytes = null; failure(id, error.getMessage()); }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != OPEN_FILE && requestCode != SAVE_FILE) return;
        String id = pendingFileId;
        byte[] output = pendingFileBytes;
        pendingFileId = null; pendingFileBytes = null;
        if (id == null) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) { failure(id, "Đã hủy chọn tệp."); return; }
        Uri uri = data.getData();
        workers.execute(() -> {
            try {
                if (requestCode == SAVE_FILE) {
                    try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                        if (stream == null) throw new Exception("Không mở được vị trí lưu tệp.");
                        stream.write(output);
                    }
                    reply(id, success(true));
                } else {
                    byte[] bytes = readBounded(getContentResolver().openInputStream(uri), 8 * 1024 * 1024);
                    String filename = "du-lieu.smarttkb";
                    try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                        if (cursor != null && cursor.moveToFirst()) filename = cursor.getString(0);
                    }
                    reply(id, success(new JSONObject().put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP)).put("filename", filename)));
                }
            } catch (Exception error) { failure(id, error.getMessage()); }
        });
    }

    @Override public void onBackPressed() {
        if (webView != null) webView.evaluateJavascript("window.appBack && window.appBack()", null);
        else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (webView != null) { webView.removeJavascriptInterface("AndroidBridge"); webView.destroy(); webView = null; }
        workers.shutdown();
        super.onDestroy();
    }
}
