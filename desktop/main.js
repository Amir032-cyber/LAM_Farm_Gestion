const { app, BrowserWindow, shell } = require("electron");
const path = require("path");

const URL_APP = "https://avicultpro.laminesytraore004.workers.dev";

function createWindow() {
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

    win.loadURL(URL_APP);

    // Hors ligne / erreur réseau : page dédiée au lieu de l'écran blanc
    // « site impossible à atteindre » d'Electron.
    win.webContents.on("did-fail-load", (event, errorCode, errorDesc, url, isMainFrame) => {
        // -3 = ERR_ABORTED (navigation annulée, cas normal)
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
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
