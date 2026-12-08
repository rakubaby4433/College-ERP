// Electron shell: starts the Express backend inside the app (loopback only) and opens a window on it.
// The renderer has no Node access and never talks to MySQL - only to the REST API.
const { app, BrowserWindow, dialog, shell } = require('electron');

let server;

async function createWindow() {
  const { start } = require('../server');
  try {
    server = await start(0); // port 0 = any free port
  } catch (err) {
    dialog.showErrorBox('College ERP could not start', `${err.message}\n\nCheck .env and that MySQL is running.`);
    return app.quit();
  }
  const win = new BrowserWindow({
    width: 1280, height: 800, title: 'College ERP',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL(`http://127.0.0.1:${server.address().port}/`);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (server) server.close(); app.quit(); });
