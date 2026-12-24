/* CircuitLab — desktop shell (Electron)

   Wraps the static web app in a native window so it runs as a desktop
   program with its own icon, menu and storage (localStorage + IndexedDB
   live in the per-user Electron profile, so projects survive restarts).

   The web build in ../ (and dist/) is untouched; this file only hosts it. */
'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_ROOT = path.join(__dirname, '..');
const APP_NAME = 'CircuitLab';

app.setName(APP_NAME);

/* Optional portable profile: CIRCUITLAB_USER_DATA=<folder> keeps projects,
   settings and window state next to a portable copy of the exe. */
if (process.env.CIRCUITLAB_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.CIRCUITLAB_USER_DATA));
}

/* One window only: launching the exe again focuses the running one. */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow = null;
  let promptWindow = null;

  /* ------------------------------------------------------- window state */

  function stateFile() {
    return path.join(app.getPath('userData'), 'window-state.json');
  }

  function loadState() {
    try {
      const raw = fs.readFileSync(stateFile(), 'utf8');
      const s = JSON.parse(raw);
      if (s && Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
    } catch (e) {
      /* first run or unreadable state: fall through to defaults */
    }
    return null;
  }

  function saveState(win) {
    try {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
      const state = {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: win.isMaximized(),
      };
      fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
      fs.writeFileSync(stateFile(), JSON.stringify(state));
    } catch (e) {
      /* state is a convenience; never block closing on it */
    }
  }

  /* The saved position can point at a monitor that is no longer attached. */
  function onScreen(state) {
    if (!state || !Number.isFinite(state.x) || !Number.isFinite(state.y)) return false;
    const { screen } = require('electron');
    return screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return (
        state.x + state.width > a.x + 64 &&
        state.x < a.x + a.width - 64 &&
        state.y + state.height > a.y + 64 &&
        state.y < a.y + a.height - 64
      );
    });
  }

  /* ------------------------------------------------------- prompt dialog */

  /* Electron does not implement window.prompt(). The renderer calls
     window.circuitlabDesktop.prompt() (see preload.js) and this shows a
     small modal input window matching the app's look. */
  function showPrompt(parent, message, defaultValue) {
    return new Promise((resolve) => {
      if (promptWindow && !promptWindow.isDestroyed()) {
        resolve(null);
        return;
      }
      promptWindow = new BrowserWindow({
        parent: parent || undefined,
        modal: true,
        width: 420,
        height: 196,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        frame: false,
        show: false,
        backgroundColor: '#ffffff',
        title: message || 'CircuitLab',
        webPreferences: {
          preload: path.join(__dirname, 'prompt-preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
        },
      });
      promptWindow.setMenu(null);

      const done = (value) => {
        if (!promptWindow) return;
        const w = promptWindow;
        promptWindow = null;
        resolve(value);
        if (!w.isDestroyed()) w.destroy();
      };

      promptWindow.on('closed', () => {
        if (promptWindow) {
          promptWindow = null;
          resolve(null);
        }
      });

      promptWindow.once('ready-to-show', () => {
        if (promptWindow && !promptWindow.isDestroyed()) promptWindow.show();
      });

      /* The prompt page reports back through these two channels. */
      ipcMain.removeAllListeners('prompt:result');
      ipcMain.removeAllListeners('prompt:cancel');
      ipcMain.once('prompt:result', (event, value) => {
        if (promptWindow && event.sender === promptWindow.webContents) done(value);
      });
      ipcMain.once('prompt:cancel', () => done(null));

      const query = { message: String(message || ''), value: String(defaultValue || '') };
      promptWindow.loadFile(path.join(__dirname, 'prompt.html'), { query });
    });
  }

  ipcMain.handle('dialog:prompt', (event, opts) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const o = opts && typeof opts === 'object' ? opts : {};
    return showPrompt(parent, o.message, o.defaultValue);
  });

  ipcMain.handle('app:version', () => app.getVersion());

  /* -------------------------------------------------------- main window */

  function createWindow() {
    const state = loadState() || { width: 1440, height: 920 };
    const options = {
      width: Math.max(1024, state.width),
      height: Math.max(680, state.height),
      minWidth: 900,
      minHeight: 620,
      show: false,
      backgroundColor: '#eef1f6',
      title: 'CircuitLab — Arduino Circuit Simulator',
      icon: path.join(__dirname, 'icon.ico'),
      autoHideMenuBar: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        zoomFactor: 1,
      },
    };
    if (onScreen(state)) {
      options.x = state.x;
      options.y = state.y;
    }

    const win = new BrowserWindow(options);
    mainWindow = win;

    win.once('ready-to-show', () => {
      if (state.maximized) win.maximize();
      win.show();
    });

    /* The page is fully local. Any link that tries to leave the app opens
       in the system browser instead of replacing the circuit workspace. */
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (url.startsWith('file://')) return;
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    });

    /* Clipboard write (copy share link / copy code) and export must work
       without a permission prompt; everything else stays denied. */
    const ses = win.webContents.session;
    ses.setPermissionRequestHandler((wc, permission, callback) => {
      const allowed = ['clipboard-read', 'clipboard-sanitized-write', 'clipboard-write', 'fullscreen'];
      callback(allowed.indexOf(permission) !== -1);
    });
    ses.setPermissionCheckHandler((wc, permission) => {
      const allowed = ['clipboard-read', 'clipboard-sanitized-write', 'clipboard-write', 'fullscreen'];
      return allowed.indexOf(permission) !== -1;
    });

    win.on('close', () => saveState(win));
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
    });

    win.loadFile(path.join(APP_ROOT, 'index.html'));
  }

  /* ------------------------------------------------------------- menu */

  function buildMenu() {
    const template = [
      {
        label: '&File',
        submenu: [
          {
            label: 'Open App Data Folder',
            click: () => shell.openPath(app.getPath('userData')),
          },
          { type: 'separator' },
          { role: 'quit', label: 'E&xit' },
        ],
      },
      {
        label: '&Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: '&View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: '&Help',
        submenu: [
          {
            label: 'About CircuitLab',
            click: () => {
              dialog.showMessageBox(BrowserWindow.getFocusedWindow() || undefined, {
                type: 'info',
                title: 'About CircuitLab',
                message: 'CircuitLab ' + app.getVersion(),
                detail:
                  'Arduino circuit simulator.\n\nBuild circuits on a breadboard, wire the parts and run Arduino C++ code locally. Projects are saved on this computer.',
                buttons: ['OK'],
                icon: path.join(__dirname, 'icon.ico'),
              });
            },
          },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  /* ------------------------------------------------------------- boot */

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.circuitlab.desktop');
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
