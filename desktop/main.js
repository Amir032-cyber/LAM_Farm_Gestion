const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const { creerServeur } = require("./server");

let serveur = null;
let port = 0;

async function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 860,
        minWidth: 900,
        minHeight: 640,
        autoHideMenuBar: true,
        backgroundColor: "#f7f3ec",
        icon: path.join(__dirname, "icon.png"),
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    // Le serveur local relaie vers le site en ligne et bascule sur les
    // fichiers embarqués (site/) quand il n'y a pas de réseau : l'app
    // fonctionne hors-ligne avec une origine stable.
    if (!serveur) {
        ({ server: serveur, port } = await creerServeur());
    }
    win.loadURL(`http://127.0.0.1:${port}/`);

    // Sécurité : si le serveur local tombe, page dédiée.
    win.webContents.on("did-fail-load", (event, errorCode, errorDesc, url, isMainFrame) => {
        if (isMainFrame && errorCode !== -3) {
            win.loadFile(path.join(__dirname, "offline.html"));
        }
    });

    // Les liens externes (Google, etc.) s'ouvrent dans le navigateur
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith("https://")) shell.openExternal(url);
        return { action: "deny" };
    });
}

app.whenReady().then(() => {
    void createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
});

app.on("window-all-closed", () => {
    if (serveur) serveur.close();
    if (process.platform !== "darwin") app.quit();
});
