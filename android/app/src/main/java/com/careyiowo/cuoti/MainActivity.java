package com.careyiowo.cuoti;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.TypedValue;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 错题本的安卓外壳。
 *
 * 网页产物全部打进 APK 的 assets 里，用 https://appassets.androidplatform.net/
 * 这个虚拟域名提供服务。这样页面处在安全上下文（https）中，IndexedDB 和
 * 本地存储都能正常用，断网也能打开。
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    /** 注意必须是根路径：前端用 BrowserRouter，路径带 index.html 会落到 404 页。 */
    private static final String START_URL = "https://" + HOST + "/";
    private static final int REQ_FILE = 1001;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraOutput;

    private ScrollView diagBox;
    private TextView diagText;
    private final StringBuilder diagBuf = new StringBuilder();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#1F5C4D"));
        getWindow().setNavigationBarColor(Color.parseColor("#F4F4EE"));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F4F4EE"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#F4F4EE"));
        root.addView(
                web,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));

        final ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgress(0);
        FrameLayout.LayoutParams barParams =
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 6);
        root.addView(bar, barParams);

        // 出问题时把原因直接显示在屏幕上，省得白屏还猜不到哪儿错了
        diagText = new TextView(this);
        diagText.setTextColor(Color.WHITE);
        diagText.setBackgroundColor(Color.parseColor("#AE3E2D"));
        diagText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        diagText.setPadding(24, 24, 24, 24);
        diagText.setTextIsSelectable(true);
        diagBox = new ScrollView(this);
        diagBox.addView(diagText);
        diagBox.setVisibility(View.GONE);
        FrameLayout.LayoutParams diagParams =
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 420);
        diagParams.topMargin = 6;
        root.addView(diagBox, diagParams);

        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equals(uri.getHost())) {
                    return null;
                }
                String path = uri.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) {
                    path = "/index.html";
                }
                if (path.startsWith("/")) {
                    path = path.substring(1);
                }
                try {
                    InputStream stream = getAssets().open(path);
                    return new WebResourceResponse(mimeOf(path), charsetOf(path), stream);
                } catch (IOException missing) {
                    // 带扩展名的请求找不到就是真的缺资源，别偷偷回退成 html，
                    // 否则浏览器会拿一段 html 当脚本用，报错极其难查。
                    int slash = path.lastIndexOf('/');
                    String name = slash >= 0 ? path.substring(slash + 1) : path;
                    if (name.contains(".")) {
                        return notFound();
                    }
                    // 前端是单页应用，刷新 /practice 这类深链接时回退到 index.html
                    try {
                        return new WebResourceResponse(
                                "text/html", "utf-8", getAssets().open("index.html"));
                    } catch (IOException fatal) {
                        return notFound();
                    }
                }
            }

            @Override
            public void onReceivedError(
                    WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showDiag("主页面加载失败：" + error.getDescription()
                            + "\n地址：" + request.getUrl());
                }
            }

            @Override
            public void onReceivedHttpError(
                    WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) {
                    showDiag("主页面返回 " + response.getStatusCode()
                            + "\n地址：" + request.getUrl());
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                diagBuf.setLength(0);
                diagBox.setVisibility(View.GONE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                // 页面“加载完成”但 React 没挂上去时，白屏是看不出来的，这里兜一下
                view.postDelayed(MainActivity.this::checkRendered, 1500);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost())) {
                    return false;
                }
                // 外链交给系统浏览器，别把用户困在壳里
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int progress) {
                bar.setProgress(progress);
                bar.setVisibility(progress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage msg) {
                if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    showDiag("[JS] " + msg.message()
                            + "\n" + msg.sourceId() + ":" + msg.lineNumber());
                }
                return true;
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;

                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("image/*");

                Intent chooser = Intent.createChooser(pick, "选择题目照片");

                // 网页里的 <input capture> 在壳里要真的能调起相机，
                // 否则手机上只能从相册选，拍题这一步就断了。
                Intent capture = buildCaptureIntent();
                if (capture != null) {
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] {capture});
                }
                try {
                    startActivityForResult(chooser, REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.loadUrl(START_URL);
    }

    /** React 挂载后 #root 里一定有内容，长时间为空说明渲染失败了。 */
    private void checkRendered() {
        if (isFinishing() || web == null) {
            return;
        }
        web.evaluateJavascript(
                "(function(){var r=document.getElementById('root');"
                        + "return r?r.childElementCount:-1;})()",
                value -> {
                    String v = value == null ? "" : value.replace("\"", "").trim();
                    if ("0".equals(v) || "-1".equals(v)) {
                        showDiag("页面没有渲染出任何内容（root 为空）\n地址：" + web.getUrl()
                                + (diagBuf.length() > 0 ? "" : "\n没有捕获到脚本错误"));
                    }
                });
    }

    private void showDiag(String message) {
        runOnUiThread(() -> {
            if (diagBuf.length() > 2000) {
                diagBuf.setLength(0);
            }
            diagBuf.append("\n").append(message);
            diagText.setText(diagBuf.toString().trim());
            diagBox.setVisibility(View.VISIBLE);
            diagBox.fullScroll(View.FOCUS_DOWN);
        });
    }

    private static WebResourceResponse notFound() {
        byte[] body = "404".getBytes();
        return new WebResourceResponse(
                "text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(body));
    }

    private Intent buildCaptureIntent() {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "cuoti_" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            cameraOutput = getContentResolver()
                    .insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (cameraOutput == null) {
                return null;
            }
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraOutput);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            return intent;
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_FILE) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (fileCallback == null) {
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK) {
            Uri picked = (data != null) ? data.getData() : null;
            if (picked != null) {
                result = new Uri[] {picked};
            } else if (cameraOutput != null) {
                result = new Uri[] {cameraOutput};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
        cameraOutput = null;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private static String mimeOf(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest") || lower.endsWith(".map")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    private static String charsetOf(String path) {
        String mime = mimeOf(path);
        return (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json"))
                ? "utf-8"
                : null;
    }
}