package com.abrahammohamed.samsungremote;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

/**
 * ريموت سامسونج — غلاف أندرويد حوالين واجهة الريموت.
 *
 * ملفات الواجهة مخزّنة جوه الـ APK في assets وبتتقدّم للـ WebView من أصل https
 * محلي، فالتخزين المحلي والكاش يشتغلوا عادي. الإرسال الفعلي بيعدّي على IrBridge
 * اللي بيستخدم باعث الأشعة في الموبايل.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://appassets.androidplatform.net/assets/index.html";
    private static final String ASSETS_HOST = "appassets.androidplatform.net";

    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);

        webView.addJavascriptInterface(new IrBridge(this), "AndroidIR");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) {
                    return false;
                }
                return openOutside(request.getUrl());
            }
        });

        // الشاشة تفضل مفتوحة وانت بتستخدم الريموت
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    private boolean openOutside(Uri uri) {
        if (uri == null) {
            return false;
        }
        if (ASSETS_HOST.equals(uri.getHost())) {
            return false;
        }
        String scheme = uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException ignored) {
            }
        }
        return true;
    }

    @Override
    public void onBackPressed() {
        // ناسبه للواجهة الأول: لو فيه شاشة جوّه (إعدادات/بحث) ترجع، وإلا يقفل التطبيق
        webView.evaluateJavascript(
                "(function(){try{return window.__irBack?!!window.__irBack():false}catch(e){return false}})()",
                value -> {
                    if (!"true".equals(value)) {
                        finish();
                    }
                });
    }
}
