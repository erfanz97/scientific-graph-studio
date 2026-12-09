import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, Menu, session, shell } from 'electron';
import { registerHandlers } from './ipc/handlers';
import { createLogger } from './logging';
import { ProjectStore } from './project/store';
import { RService } from './r-service/pool';
import { setupLibrary, supportedR } from './r-service/setup';
import { Settings } from './settings';

const rendererFile = join(__dirname, '../renderer/index.html');
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const rendererUrl = devUrl ?? pathToFileURL(rendererFile).href;
const trusted = (url: string) => {
  try {
    const origin = new URL(rendererUrl);
    const destination = new URL(url);
    return destination.protocol === origin.protocol && destination.host === origin.host && destination.pathname === origin.pathname;
  } catch {
    return false;
  }
};

let window: BrowserWindow | null = null;
let ready = false;
const openPending: string[] = [];
let dispatchOpen = () => {};

function enqueueProject(argv: string[]) {
  const path = argv.find((value) => isAbsolute(value) && /\.sgsproj$/i.test(value));
  if (path) {
    openPending.push(path);
    dispatchOpen();
  }
}

async function start() {
  const userData = app.getPath('userData');
  const log = await createLogger(userData);
  const settings = new Settings(userData);
  await settings.load().catch((error) => log('Could not read settings: ' + String(error)));
  const projects = new ProjectStore(userData, settings, log);
  await projects.start();
  const engineDir = app.isPackaged ? join(process.resourcesPath, 'r-engine') : resolve(__dirname, '../../../../r-engine');
  const bundledR = app.isPackaged ? join(process.resourcesPath, 'R') : resolve(engineDir, '../resources/R');
  let generation = 0;
  let service: Promise<RService> | undefined;
  const stopR = () => {
    generation++;
    const stopped = service;
    service = undefined;
    void stopped?.then((worker) => worker.close(), () => {});
  };
  const getR = () => {
    if (service) return service;
    const current = generation;
    service = (async () => {
      const install = await supportedR(bundledR, settings.value.rscript);
      const library = setupLibrary(userData, install.version!);
      await mkdir(library, { recursive: true });
      if (generation !== current) throw new Error('R environment changed. Retry the request.');
      return new RService({
        rscript: install.rscript, engineDir, library, ggfigs: settings.value.ggfigs, font: 'Times New Roman', log,
        status: (state) => window?.webContents.send('sgs:r-status', state),
      }, (progress) => window?.webContents.send('sgs:r-progress', progress));
    })().catch((error) => {
      if (generation === current) service = undefined;
      throw error;
    });
    return service;
  };
  const handlers = registerHandlers({ window: () => window, trusted, onReady: () => { ready = true; dispatchOpen(); },
    service: getR, stopR, settings, projects, log, engineDir, userData, bundledR });
  dispatchOpen = () => {
    if (!ready || !window) return;
    for (const path of openPending.splice(0)) {
      void handlers.openAssociated(path).then((opened) => window?.webContents.send('sgs:associated-project', opened), (error) => {
        dialog.showErrorBox('Unable to open project', String(error));
      });
    }
  };

  const defaultSession = session.defaultSession;
  defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  defaultSession.setPermissionCheckHandler(() => false);
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame' || !trusted(details.url)) return callback({ responseHeaders: details.responseHeaders });
    const devConnect = devUrl ? new URL(devUrl).origin.replace(/^http/, 'ws') : '';
    const csp = [
      "default-src 'none'", "script-src 'self'" + (devUrl ? " 'unsafe-inline'" : ''),
      "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'",
      "connect-src 'self' " + devConnect, "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
    ].join('; ');
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });

  const showWindow = () => {
    if (window) return;
    ready = false;
    window = new BrowserWindow({
      width: 1440, height: 960, minWidth: 850, minHeight: 620,
      title: 'Scientific Graph Studio', backgroundColor: '#f5f6f7', show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      },
    });
    Menu.setApplicationMenu(null);
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.on('will-attach-webview', (event) => event.preventDefault());
    window.webContents.on('will-prevent-unload', (event) => {
      if (!window) return;
      const choice = dialog.showMessageBoxSync(window, {
        type: 'warning', title: 'Unsaved changes', message: 'Close this project and discard unsaved changes?',
        buttons: ['Keep editing', 'Discard changes'], defaultId: 0, cancelId: 0, noLink: true,
      });
      if (choice === 1) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const link = new URL(url);
        if (link.protocol === 'https:' && !link.username && !link.password) void shell.openExternal(link.href);
      } catch {
        // Invalid URL.
      }
      return { action: 'deny' };
    });
    window.once('ready-to-show', () => window?.show());
    window.on('closed', () => { ready = false; window = null; });
    if (!devUrl && !existsSync(rendererFile)) throw new Error('The renderer entry point has not been built.');
    void (devUrl ? window.loadURL(devUrl) : window.loadFile(rendererFile)).catch((error) => dialog.showErrorBox('Unable to start Scientific Graph Studio', String(error)));
  };
  app.on('activate', showWindow);
  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    stopR();
    void projects.stop().catch((error) => log('Could not close recovery session: ' + String(error))).finally(() => {
      quitting = true;
      app.quit();
    });
  });
  showWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  enqueueProject(process.argv);
  app.on('second-instance', (_event, argv) => {
    enqueueProject(argv);
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  void app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox('Unable to start Scientific Graph Studio', String(error));
    app.quit();
  });
}
