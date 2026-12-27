/**
 * Skularis 0.1 — Electron Main Process
 */
const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const VERSION = 'Skularis 1.65';
let mainWindow = null;

// Single Instance Lock
// Der Fokus-Pruefstand laeuft bewusst NEBEN einer offenen Skularis-Sitzung: Sonst
// wuerde er sich selbst beenden und dabei das laufende Fenster des Nutzers nach
// vorn holen. Nur mit dem Pruefstand-Schalter wird die Sperre uebergangen.
const gotLock = process.argv.includes('--fokus-pruefstand') ? true : app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }
else {
  app.on('second-instance', (_event, argv) => {
    const xmlFile = argv.find(a => a.endsWith('.xml'));
    if (mainWindow) {
      if (xmlFile) mainWindow.webContents.send('skularis:datei-von-cli', { pfad: xmlFile });
      holeNachVorne();
    }
  });
}

let _basisCache = null;

function istBeschreibbar(dir) {
  try {
    const probe = path.join(dir, '.skularis-schreibtest');
    fs.writeFileSync(probe, 'x');
    fs.unlinkSync(probe);
    return true;
  } catch { return false; }
}

/**
 * Ort der Nutzerdaten (Charaktere, Abenteuer, Einstellungen).
 * Portabel-Struktur: die Exe liegt im Programmordner "Skularis x.xx", die
 * Nutzerdaten liegen EINE Ebene höher im übergeordneten Portable-Ordner —
 * daneben, nicht darin. So kann ein Update den Programmordner austauschen, ohne
 * die Daten zu berühren. Ist der übergeordnete Ordner nicht beschreibbar
 * (z. B. unter Programme), bleibt es beim Programmordner.
 */
function getBasisPfad() {
  if (!app.isPackaged) return path.resolve(__dirname, '..');
  if (_basisCache) return _basisCache;
  // macOS: die .app im Programme-Ordner ist schreibgeschützt und darf keine
  // Nutzerdaten enthalten. Die Daten gehören an den Standard-Ort für App-Daten:
  // ~/Library/Application Support/Skularis (app.getPath('userData')). Die
  // Portable-Logik "Daten neben der Exe" gilt nur unter Windows.
  if (process.platform === 'darwin') {
    _basisCache = app.getPath('userData');
    try { fs.mkdirSync(_basisCache, { recursive: true }); } catch { /* egal */ }
    return _basisCache;
  }
  const programm = path.dirname(process.execPath);
  const portable = path.dirname(programm);
  _basisCache = istBeschreibbar(portable) ? portable : programm;
  return _basisCache;
}

/**
 * Einmalige Übernahme: frühere Versionen (0.08/0.09) legten die Daten IM
 * Programmordner ab. Liegen sie dort und noch nicht am neuen Ort, werden sie
 * einmalig übernommen, damit nichts verloren geht.
 */
function migriereNutzerdaten() {
  if (!app.isPackaged) return;
  const alt = path.dirname(process.execPath);
  const neu = getBasisPfad();
  if (path.resolve(alt) === path.resolve(neu)) return;
  try {
    for (const name of ['Charakter-Dateien', 'Abenteuer-Daten', 'Meisterabenteuer', 'Meister Daten']) {
      const q = path.join(alt, name), z = path.join(neu, name);
      if (fs.existsSync(q) && !fs.existsSync(z)) fs.cpSync(q, z, { recursive: true });
    }
    const cfgA = path.join(alt, 'skularistool_config.json');
    const cfgN = path.join(neu, 'skularistool_config.json');
    if (fs.existsSync(cfgA) && !fs.existsSync(cfgN)) fs.copyFileSync(cfgA, cfgN);
  } catch (e) { console.error('Nutzerdaten-Migration:', e); }
}

function getAppPfad() {
  if (app.isPackaged) {
    return app.getAppPath(); // → resources/app/
  }
  return path.resolve(__dirname, '..');
}

/**
 * Die Patchnotes an der Portable-Wurzel aktuell halten. Der Updater tauscht nur
 * den Programmordner; die Patchnotes.txt daneben (die man direkt oeffnet) bliebe
 * sonst alt. Beim Start kopieren wir die mitgelieferte, immer zur Version
 * passende Patchnotes aus dem Programmordner an die Wurzel, wenn sie fehlt oder
 * sich unterscheidet. So wachsen die Patchnotes bei jedem Update mit.
 */
function aktualisierePatchnotesWurzel() {
  if (!app.isPackaged) return;
  try {
    const quelle = path.join(getAppPfad(), 'Patchnotes.txt');
    const ziel = path.join(getBasisPfad(), 'Patchnotes.txt');
    if (path.resolve(quelle) === path.resolve(ziel)) return;
    if (!fs.existsSync(quelle)) return;
    const neu = fs.readFileSync(quelle, 'utf-8');
    let alt = null;
    try { alt = fs.readFileSync(ziel, 'utf-8'); } catch { alt = null; }
    if (alt !== neu) fs.writeFileSync(ziel, neu);
  } catch (e) { console.error('Patchnotes-Wurzel:', e); }
}

/**
 * Den Updater an der Portable-Wurzel aktuell halten. Der eigenstaendige Updater
 * kann sich (ab einer bestimmten Version) selbst erneuern — aeltere Updater aber
 * nicht. Deshalb legt Skularis selbst beim Start die mitgelieferte, immer zur
 * Version passende "Skularis Updaten.exe" aus dem Programmordner an die Wurzel,
 * wenn sie dort fehlt oder sich (nach Groesse) unterscheidet. So bekommt jeder
 * Nutzer den neuesten Updater allein durchs Aktualisieren und Starten — ohne die
 * ZIP von Hand laden zu muessen. Skularis laeuft bei jedem Start und wird selbst
 * vom aeltesten Updater zuverlaessig ausgetauscht, daher ist das der sichere Ort.
 */
function aktualisiereUpdaterWurzel() {
  if (!app.isPackaged) return;
  if (process.platform === 'darwin') return; // Windows-Updater gibt es auf dem Mac nicht
  try {
    const quelle = path.join(getAppPfad(), 'updater', 'Skularis Updaten.exe');
    const ziel = path.join(getBasisPfad(), 'Skularis Updaten.exe');
    if (path.resolve(quelle) === path.resolve(ziel)) return;
    if (!fs.existsSync(quelle)) return;
    let gleich = false;
    try { gleich = fs.existsSync(ziel) && fs.statSync(ziel).size === fs.statSync(quelle).size; } catch { gleich = false; }
    if (!gleich) fs.copyFileSync(quelle, ziel);
  } catch (e) { console.error('Updater-Wurzel:', e); }
}

// Bibliothek für gespeicherte Charaktere (Sephrasto-.xml)
function getCharOrdner() {
  return path.join(getBasisPfad(), 'Charakter-Dateien');
}

// Ordner für Abenteuer-Spielstände (Skularis-eigenes JSON-Format)
function getAbenteuerOrdner() {
  return path.join(getBasisPfad(), 'Abenteuer-Daten');
}

// Alles vom Meister liegt in EINEM Ordner "Meister" mit drei Unterordnern:
// Abenteuer (Meisterabenteuer), Daten-sets (Szenenpacks u. a.) und Audio-Dateien.
// So gibt es nicht mehr mehrere lose Meister-Ordner nebeneinander.
function getMeisterWurzel() {
  return path.join(getBasisPfad(), 'Meister');
}

// Ordner für Meisterabenteuer.
function getMeisterOrdner() {
  return path.join(getMeisterWurzel(), 'Abenteuer');
}

// Ordner für Meister-Daten-Sets (Szenenpacks u. a.).
function getMeisterDatenOrdner() {
  return path.join(getMeisterWurzel(), 'Daten-sets');
}

// Ordner für die Audio-Dateien des Meisters (Musik, Hintergrundstimmung,
// Spontansounds).
function getAudioOrdner() {
  return path.join(getMeisterWurzel(), 'Audio-Dateien');
}

// Die festen Unterordner anlegen, falls sie fehlen — dann ist die Meister-Ablage
// sofort vollstaendig und der Meister weiss, wohin mit seinen Dateien.
function ensureMeisterOrdner() {
  try {
    fs.mkdirSync(getMeisterOrdner(), { recursive: true });
    fs.mkdirSync(getMeisterDatenOrdner(), { recursive: true });
    for (const name of ['Musik', 'Hintergrundstimmung', 'Spontansounds']) {
      fs.mkdirSync(path.join(getAudioOrdner(), name), { recursive: true });
    }
  } catch (e) { console.error('Meister-Ordner anlegen:', e); }
}

// Einmalige Zusammenfuehrung: fruehere Versionen legten die Meister-Ordner lose
// nebeneinander ab (Meisterabenteuer, Meister Daten, Audio-Daten). Diese werden
// einmalig in den gemeinsamen Ordner "Meister" verschoben, ohne Datenverlust.
function migriereMeisterStruktur() {
  const base = getBasisPfad();
  const umzug = [
    [path.join(base, 'Meisterabenteuer'), getMeisterOrdner()],
    [path.join(base, 'Meister Daten'), getMeisterDatenOrdner()],
    [path.join(base, 'Audio-Daten'), getAudioOrdner()],
  ];
  try { fs.mkdirSync(getMeisterWurzel(), { recursive: true }); } catch { /* egal */ }
  for (const [alt, neu] of umzug) {
    try {
      if (!fs.existsSync(alt) || fs.existsSync(neu)) continue; // nichts zu tun / Ziel existiert schon
      fs.mkdirSync(path.dirname(neu), { recursive: true });
      try { fs.renameSync(alt, neu); }
      catch { fs.cpSync(alt, neu, { recursive: true }); fs.rmSync(alt, { recursive: true, force: true }); }
    } catch (e) { console.error('Meister-Struktur-Migration:', e); }
  }
}

// Verzeichnis mit Regeldaten (datenbank.xml + CharakterAssistent)
function getDatenPfad() {
  return path.join(getAppPfad(), 'daten');
}

/**
 * Bringt das Fenster zuverlässig in den Vordergrund und gibt ihm den Tastatur-
 * Fokus. Unter Windows landet ein frisch gestartetes Fenster (besonders wenn es
 * aus dem Updater/aus einer .bat heraus startet) sonst gern im Hintergrund —
 * dann sieht der Screenreader-Nutzer Skularis nicht und NVDA spricht nicht.
 * Der kurze AlwaysOnTop-Puls hebt das Fenster über alle anderen, danach wird er
 * wieder gelöst, damit sich normale Fenster später wieder davorlegen können.
 */
function holeNachVorne() {
  if (!mainWindow) return;
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.setAlwaysOnTop(true);
    mainWindow.show();          // hebt und aktiviert das Fenster
    mainWindow.moveTop();
    mainWindow.focus();
    if (app.focus) app.focus({ steal: true });
    // AlwaysOnTop nur kurz halten, dann lösen.
    setTimeout(() => { try { if (mainWindow) mainWindow.setAlwaysOnTop(false); } catch { /* egal */ } }, 400);
    // Zweiter Anlauf, falls das System den ersten Fokuswechsel verschluckt hat.
    setTimeout(() => { try { if (mainWindow) mainWindow.focus(); } catch { /* egal */ } }, 250);
  } catch { /* egal */ }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#000000',
    title: VERSION,
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'renderer', 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      // Nicht drosseln, wenn das Fenster verdeckt oder minimiert ist. Electron
      // haelt sonst Zeichentakt und Zeitgeber an — bei einem blinden Nutzer, der
      // das Fenster gar nicht sehen muss und etwa Discord davor liegen hat,
      // waeren damit Ansagen und Toene stehengeblieben.
      backgroundThrottling: false,
    },
    show: false,
  });

  // Kein natives Menü — die Bedienung läuft komplett über barrierefreie
  // Bildschirm-Menüs (Pfeiltasten + Eingabetaste + Escape).
  Menu.setApplicationMenu(null);

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.webContents.on('console-message', (_e, level, msg, line, source) => {
    if (level >= 2) console.error(`[Renderer] ${source}:${line} — ${msg}`);
  });

  mainWindow.once('ready-to-show', () => {
    // Fokus-Pruefstand (_test/fokus-pruefstand.js): Das Fenster bleibt UNSICHTBAR
    // und kommt nicht nach vorn, damit die Pruefung niemanden stoert.
    if (process.argv.includes('--fokus-pruefstand')) {
      try { require('../_test/fokus-pruefstand.js').starte(mainWindow, app); }
      catch (e) { console.error('Pruefstand fehlt:', e.message); app.exit(2); }
      return;
    }
    holeNachVorne();
  });

  mainWindow.on('close', (e) => {
    e.preventDefault();
    mainWindow.webContents.send('skularis:vor-schliessen');
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// IPC Handlers
require('./ipc-handlers');

app.whenReady().then(() => {
  // Barrierefreiheits-Baum DAUERHAFT an. Chromium schaltet ihn sonst nach
  // eigenem Ermessen zu und ab (je nachdem, ob ein Screenreader erkannt wird und
  // ob das Fenster vorn ist). Genau das passt zum beobachteten Bild: Ansagen
  // ohne Fokuswechsel verstummen, nachdem andere Programme benutzt wurden,
  // waehrend angesprungene Elemente weiter gelesen werden.
  try { app.setAccessibilitySupportEnabled(true); } catch { /* nicht auf jeder Plattform */ }

  migriereNutzerdaten();
  migriereMeisterStruktur();
  ensureMeisterOrdner();
  aktualisierePatchnotesWurzel();
  aktualisiereUpdaterWurzel();
  createWindow();
  const xmlFile = process.argv.find(a => a.endsWith('.xml'));
  if (xmlFile) {
    mainWindow.webContents.on('did-finish-load', () => {
      mainWindow.webContents.send('skularis:datei-von-cli', { pfad: xmlFile });
    });
  }
});

// Nach jedem Zurueckholen des Fensters erneut sicherstellen, dass der
// Barrierefreiheits-Baum an ist.
app.on('browser-window-focus', () => {
  try { app.setAccessibilitySupportEnabled(true); } catch { /* egal */ }
});

app.on('window-all-closed', () => { app.quit(); });

// Expose for ipc-handlers
module.exports = {
  getMainWindow: () => mainWindow,
  getBasisPfad, getAppPfad, getCharOrdner, getAbenteuerOrdner, getMeisterOrdner, getMeisterDatenOrdner, getAudioOrdner, getDatenPfad, VERSION,
};
