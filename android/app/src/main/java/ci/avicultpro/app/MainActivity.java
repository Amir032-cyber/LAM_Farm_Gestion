package ci.avicultpro.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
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

/**
 * AvicultPro — coquille Android avec application réellement hors-ligne.
 *
 * Les pages HTML pré-générées et tous les fichiers JS/CSS/icônes sont
 * embarqués dans l'APK (assets/offline_site, voir scripts/sync-android-assets.mjs).
 * En ligne : tout vient du site (toujours à jour).
 * Hors ligne : le WebView sert les pages et assets embarqués sous la même
 * origine — la session, IndexedDB (miroir local) et la file de saisies
 * restent pleinement fonctionnels.
 */
public class MainActivity extends BridgeActivity {

    // true dès qu'une page du site a échoué à charger : on sert alors
    // la version embarquée dans l'APK, sans écran d'erreur visible.
    private boolean modeLocal = false;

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
                String url = request.getUrl().toString();
                if (
                    !"GET".equals(request.getMethod()) ||
                    !url.regionMatches(true, 0, URL_APP, 0, URL_APP.length())
                ) {
                    return super.shouldInterceptRequest(view, request);
                }
                String path = request.getUrl().getPath();
                if (path == null) path = "/";

                // 1) Assets statiques (JS/CSS/icônes/fonts) : toujours
                //    servis depuis l'APK — noms hachés, jamais obsolètes.
                if (estAssetEmbarque(path)) {
                    WebResourceResponse local = lireAsset(path);
                    if (local != null) return local;
                    return super.shouldInterceptRequest(view, request);
                }

                // 2) Pages : en ligne on laisse passer (toujours frais) ;
                //    hors ligne (ou après un échec de chargement) on sert
                //    la version embarquée dans l'APK.
                if ((horsLigne() || modeLocal) && estPage(path)) {
                    boolean rsc = estRequeteRsc(request);
                    WebResourceResponse page = lirePage(path, rsc);
                    if (page != null) return page;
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
                    if (!modeLocal) {
                        // Bascule transparente sur la version embarquée :
                        // l'utilisateur ne voit jamais d'écran d'erreur.
                        modeLocal = true;
                        view.reload();
                    } else {
                        // Même la version embarquée a échoué : dernier recours.
                        view.loadDataWithBaseURL(
                            URL_APP, PAGE_HORS_LIGNE, "text/html", "UTF-8", null
                        );
                    }
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                // Le réseau est revenu : on repasse sur la version en ligne.
                if (!horsLigne()) modeLocal = false;
            }
        });
    }

    private boolean horsLigne() {
        ConnectivityManager cm =
            (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        android.net.NetworkInfo info = cm.getActiveNetworkInfo();
        return info == null || !info.isConnectedOrConnecting();
    }

    private boolean estPage(String path) {
        // Routes de l'app + pages publiques ; /api exclus (besoin réseau).
        return !path.startsWith("/api")
            && !path.contains(".")
            || path.equals("/");
    }

    private boolean estRequeteRsc(WebResourceRequest request) {
        String rsc = request.getRequestHeaders().get("RSC");
        if (rsc != null && (rsc.equals("1") || rsc.equalsIgnoreCase("true")))
            return true;
        String q = request.getUrl().getQuery();
        return q != null && q.contains("_rsc");
    }

    /** Chemin d'une page vers son fichier embarqué (pages/<route>.html|.rsc). */
    private String cheminPage(String path, boolean rsc) {
        String p = path;
        if (p.endsWith("/")) p = p.substring(0, p.length() - 1);
        if (p.isEmpty()) p = "/index";
        else if (p.startsWith("/")) p = p.substring(1);
        String ext = rsc ? ".rsc" : ".html";
        // Routes imbriquées éventuelles : on tente le chemin direct puis la racine.
        return "pages/" + p + ext;
    }

    private WebResourceResponse lirePage(String path, boolean rsc) {
        String rel = cheminPage(path, rsc);
        WebResourceResponse r = lireFichier(rel);
        if (r != null) return r;
        // Repli : page d'accueil (le routeur prend le relais côté client)
        // puis 404 embarquée.
        r = lireFichier("pages/index" + (rsc ? ".rsc" : ".html"));
        if (r != null) return r;
        return lireFichier("pages/_not-found" + (rsc ? ".rsc" : ".html"));
    }

    private boolean estAssetEmbarque(String path) {
        return path.startsWith("/_next/")
            || path.startsWith("/icons/")
            || path.equals("/manifest.webmanifest")
            || path.equals("/sw.js")
            || path.equals("/favicon.ico")
            || path.endsWith(".svg");
    }

    private WebResourceResponse lireAsset(String path) {
        return lireFichier("offline_site" + path);
    }

    private WebResourceResponse lireFichier(String rel) {
        // rel comme "offline_site/_next/..." ou "offline_site/pages/..."
        String complet = rel.startsWith("offline_site/")
            ? rel.substring("offline_site/".length())
            : rel;
        try {
            InputStream in = getAssets().open("offline_site/" + complet);
            byte[] data = in.readAllBytes();
            in.close();
            return new WebResourceResponse(
                mimeDe(complet), "UTF-8", new ByteArrayInputStream(data)
            );
        } catch (Exception e) {
            return null;
        }
    }

    private String mimeDe(String path) {
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".rsc")) return "text/x-component";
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
