package net.uzcod.soccer;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.net.URLDecoder;

/** Hosts the Blazor build bundled in assets/www, served from a fake https origin. */
public class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        try { WebSettings.class.getMethod("setMediaPlaybackRequiresUserGesture", boolean.class).invoke(s, false); } catch (Exception ignored) { }
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (!url.startsWith(ORIGIN)) return null;
                String path = url.substring(ORIGIN.length());
                int q = path.indexOf('?'); if (q >= 0) path = path.substring(0, q);
                int h = path.indexOf('#'); if (h >= 0) path = path.substring(0, h);
                try { path = URLDecoder.decode(path, "UTF-8"); } catch (Exception ignored) { }
                if (path.isEmpty() || path.endsWith("/")) path += "index.html";
                try {
                    InputStream in = getAssets().open("www/" + path);
                    return new WebResourceResponse(mime(path), mime(path).startsWith("text/") || path.endsWith(".js") || path.endsWith(".json") ? "utf-8" : null, in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) { return !url.startsWith(ORIGIN); }
        });
        setContentView(web);
        immersive();
        web.loadUrl(ORIGIN + "index.html");
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private void immersive() {
        // LAYOUT_STABLE|LAYOUT_HIDE_NAV|LAYOUT_FULLSCREEN|HIDE_NAV|FULLSCREEN|IMMERSIVE_STICKY
        web.setSystemUiVisibility(0x100 | 0x200 | 0x400 | 0x2 | 0x4 | 0x1000);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }

    /**
     * Back never closes the app straight away: the game decides (window.uzBack). In a match it
     * pauses, then goes to the menu; on the main menu it asks, then answers 'exit'. If the page has
     * not loaded the hook yet, back closes the app as usual.
     * evaluateJavascript is API 19 and the build compiles against older stubs: call it by reflection.
     */
    @Override
    public void onBackPressed() {
        try {
            Method eval = WebView.class.getMethod("evaluateJavascript", String.class, ValueCallback.class);
            eval.invoke(web, "window.uzBack ? uzBack() : 'exit'", new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String result) {
                    if ("\"exit\"".equals(result)) finish();
                }
            });
        } catch (Exception e) {
            finish();
        }
    }
}
