/**
 * Probe: Laedt der direkte NVDA-Sprachkanal auch unter Electron (nicht nur unter
 * Node), und zwar aus dem FERTIG GEPACKTEN Programmordner?
 *
 * Start:  npx electron _test/nvda-kanal-probe.js [pfad-zum-app-ordner]
 * Ohne Pfad wird die Arbeitskopie geprueft. Es wird KEIN Fenster geoeffnet.
 * Das Ergebnis steht in _test/nvda-kanal-bericht.txt, weil Electrons Ausgabe
 * unter Windows nicht im Terminal ankommt.
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const ziel = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const bericht = path.join(__dirname, 'nvda-kanal-bericht.txt');
const zeilen = [];

app.whenReady().then(() => {
  zeilen.push('Geprueft: ' + ziel);
  zeilen.push('Electron: ' + process.versions.electron + ', Node: ' + process.versions.node);
  let fehler = 0;
  try {
    const st = require(path.join(ziel, 'main', 'nvda-stimme.js'));
    const z = st.zustand();
    zeilen.push('Bibliothek geladen: ' + z.geladen);
    zeilen.push('NVDA erreichbar:    ' + z.nvdaLaeuft);
    zeilen.push('Grund:              ' + z.grund);
    zeilen.push('Pfad:               ' + z.pfad);
    if (!z.geladen) fehler++;
    // Sprechen wird hier ABSICHTLICH nicht ausgeloest: Die Probe soll den
    // Nutzer nicht stoeren. Dass testIfRunning antwortet, beweist den Kanal.
  } catch (e) {
    zeilen.push('FEHLER beim Laden: ' + e.message);
    fehler++;
  }
  zeilen.push(fehler ? 'ERGEBNIS: FEHLER' : 'ERGEBNIS: KANAL STEHT');
  fs.writeFileSync(bericht, zeilen.join('\n') + '\n', 'utf8');
  app.exit(fehler ? 1 : 0);
});
