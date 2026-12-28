package ci.avicultpro.app;

import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    private static final String URL_APP =
        "https://avicultpro.laminesytraore004.workers.dev";

    private static final String PAGE_HORS_LIGNE =
        "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\">"
        + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        + "<title>AvicultPro — Hors ligne</title>"
        + "<style>"
        + "body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f7f3ec;font-family:sans-serif;color:#14532d;text-align:center;padding:24px}"
        + ".logo{width:88px;height:88px;border-radius:24px;background:linear-gradient(135deg,#166534,#059669);display:flex;align-items:center;justify-content:center;font-size:46px;box-shadow:0 8px 24px rgba(22,101,52,.25);margin-bottom:20px}"
        + "h1{font-size:22px;margin:0 0 8px}"
        + "p{font-size:14px;color:#57534e;max-width:340px;line-height:1.5}"
        + "button{margin-top:24px;background:#166534;color:#fff;border:0;border-radius:14px;padding:14px 30px;font-size:15px;font-weight:700}"
        + "</style></head><body>"
        + "<div class=\"logo\">🐔</div>"
        + "<h1>Pas de connexion internet</h1>"
        + "<p>AvicultPro ne peut pas charger le site pour le moment. "
        + "Vos dernières données restent disponibles si vous avez déjà ouvert "
        + "l'application en ligne. Réessayez dans un instant.</p>"
        + "<button onclick=\"location.href='" + URL_APP + "'\">Réessayer</button>"
        + "</body></html>";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request
            ) {
                // Sert les fichiers statiques embarqués dans l'APK
                // (JS/CSS/icônes) : chargement instantané et disponible
                // même sans réseau pour les ressources de base.
                if (
                    "GET".equals(request.getMethod()) &&
                    URL_APP.regionMatches(true, 0, request.getUrl().toString(), 0, URL_APP.length())
                ) {
                    String path = request.getUrl().getPath();
                    if (path != null && estAssetEmbarque(path)) {
                        WebResourceResponse local = lireAsset(path);
                        if (local != null) return local;
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
            ) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    view.loadDataWithBaseURL(
                        URL_APP, PAGE_HORS_LIGNE, "text/html", "UTF-8", null
                    );
                }
            }
        });
    }

    private boolean estAssetEmbarque(String path) {
        return path.startsWith("/_next/")
            || path.startsWith("/icons/")
            || path.equals("/manifest.webmanifest")
            || path.equals("/favicon.ico")
            || path.endsWith(".svg");
    }

    private WebResourceResponse lireAsset(String path) {
        // Les assets Capacitor sont servis depuis "public/" ; les nôtres
        // sont dans assets/offline_site/ (copie de .open-next/assets).
        String dossier = "offline_site";
        try {
            InputStream in = getAssets().open(dossier + path);
            byte[] data = in.readAllBytes();
            in.close();
            return new WebResourceResponse(
                mimeDe(path), "UTF-8", new ByteArrayInputStream(data)
            );
        } catch (Exception e) {
            return null;
        }
    }

    private String mimeDe(String path) {
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".json") || path.endsWith("Manifest.js"))
            return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".ico")) return "image/x-icon";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }
}
