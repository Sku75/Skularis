/**
 * Skularis — direkter Sprachkanal zu NVDA.
 *
 * WARUM ES DIESE DATEI GIBT
 *
 * Skularis sagte seine Meldungen bisher ausschliesslich ueber aria-live-Regionen
 * an: Das Programm schreibt einen Text in ein unsichtbares Feld der Seite und
 * hofft, dass der Screenreader ihn bemerkt. Fuer alles, was den Fokus bewegt,
 * braucht es das gar nicht — dort liest NVDA die angesprungene Zeile selbst, und
 * dieser Weg lief ueber fuenfzig Versionen lang ohne einen Aussetzer.
 *
 * Verlass ist auf die Region aber nicht. Sie haengt an NVDAs Einstellung
 * "dynamische Inhalte melden", sie verwirft Text, der dem vorigen gleicht, bei
 * zwei schnell aufeinanderfolgenden Meldungen gewinnt nur die letzte, und
 * Chromium haelt den Barrierefreiheits-Baum nicht immer aktiv. Aufgefallen ist
 * das am Audio-Block (Nummernblock), weil das die einzige Stelle im Programm ist,
 * die ansagt, OHNE den Fokus zu bewegen — und ebenso an den Tooltips und den
 * Wurfergebnissen. Der Mitschnitt vom 27.12.2026 hat bewiesen: Der Text steht
 * nachweislich in der Region, das Fenster ist im Vordergrund, und NVDA schweigt.
 *
 * In 1.56 bis 1.61 wurde versucht, das mit Griffen am DOM zu erzwingen: frische
 * Knoten in die Region haengen, die Regionen beim Fensterwechsel austauschen, den
 * Namen des fokussierten Elements als Ansage ausleihen und es mit blur/focus neu
 * anspringen, ein leeres Parkfeld fuer den Fokus. Jeder dieser Griffe fasst genau
 * das an, woran sich der Screenreader orientiert, und jeder erzeugte eine neue
 * Fremdansage ("Zum Hauptmenue", "leer"). In 1.62 ist das alles zurueckgebaut.
 *
 * Der richtige Weg ist, NVDA nicht zu bitten, sondern ihm den Text zu geben.
 * NV Access liefert dafuer den NVDA Controller Client, eine kleine Windows-
 * Bibliothek, die mit der eigenen Anwendung weitergegeben werden darf (LGPL 2.1,
 * siehe vendor/nvda/HERKUNFT.txt). So arbeiten auch OSARA fuer Reaper und die
 * barrierefreie Fassung von Mixxx. Der Text geht damit am Browser, am
 * Barrierefreiheits-Baum und an jeder Einstellung fuer dynamische Inhalte vorbei.
 * Vor allem: Dieser Weg fasst das DOM ueberhaupt nicht an. Er kann den Fokus
 * nicht stoeren, keine Namen verbiegen und keine Fremdansage ausloesen. Genau
 * darin unterscheidet er sich von allem, was vorher versucht wurde.
 *
 * SICHERHEITSNETZ: Faellt irgendetwas davon aus — Bibliothek fehlt, koffi laedt
 * nicht, NVDA laeuft nicht —, meldet diese Datei schlicht "nicht verfuegbar", und
 * der Renderer sagt wie zuvor ueber die aria-live-Region an. Es kann also nichts
 * schlechter werden als ohne diese Datei.
 */

const path = require('path');
const fs = require('fs');

/** Geladene Funktionen der Bibliothek, oder null solange/falls es nicht klappt. */
let _speakText = null;
let _brailleMessage = null;
let _cancelSpeech = null;
let _testIfRunning = null;

/** Warum der Kanal (noch) nicht steht — fuer die Diagnoseseite in den Optionen. */
let _grund = 'noch nicht geladen';
let _versucht = false;

/** Pfad zur Bibliothek, im Programmordner neben dem Quelltext. */
function dllPfad() {
  return path.join(__dirname, '..', 'vendor', 'nvda', 'nvdaControllerClient.dll');
}

/**
 * Einmalig laden. Jeder Fehler wird geschluckt und als Grund gemerkt; der
 * Aufrufer sieht nur, dass der Kanal nicht steht.
 */
function laden() {
  if (_versucht) return;
  _versucht = true;

  if (process.platform !== 'win32') { _grund = 'nur unter Windows verfuegbar'; return; }

  const pfad = dllPfad();
  if (!fs.existsSync(pfad)) { _grund = 'Bibliothek nicht gefunden: ' + pfad; return; }

  let koffi;
  try {
    koffi = require('koffi');
  } catch (e) {
    _grund = 'koffi nicht ladbar: ' + e.message;
    return;
  }

  try {
    const lib = koffi.load(pfad);
    // error_status_t ist ein 32-Bit-Wert, 0 heisst Erfolg. Die Texte sind
    // wchar_t*, in koffi also str16.
    _testIfRunning  = lib.func('uint32 __stdcall nvdaController_testIfRunning()');
    _speakText      = lib.func('uint32 __stdcall nvdaController_speakText(str16 text)');
    _cancelSpeech   = lib.func('uint32 __stdcall nvdaController_cancelSpeech()');
    _brailleMessage = lib.func('uint32 __stdcall nvdaController_brailleMessage(str16 text)');
    _grund = 'bereit';
  } catch (e) {
    _speakText = _brailleMessage = _cancelSpeech = _testIfRunning = null;
    _grund = 'Bibliothek nicht benutzbar: ' + e.message;
  }
}

/** Laeuft NVDA gerade und nimmt Text an? */
function erreichbar() {
  laden();
  if (!_testIfRunning) return false;
  try {
    return _testIfRunning() === 0;
  } catch {
    return false;
  }
}

/**
 * Text direkt an NVDA geben.
 *
 * Es wird NICHT abgebrochen, was NVDA gerade spricht. Abbrechen wuerde die
 * Ansage der angesprungenen Zeile mitten im Wort abschneiden — lieber reiht sich
 * die Meldung ein, dann geht nie etwas verloren.
 *
 * Die Braillezeile bekommt den Text ebenfalls, damit sich am gewohnten Verhalten
 * nichts aendert: Eine Aenderung in einer aria-live-Region zeigt NVDA dort bisher
 * als kurze Meldung an, und das soll so bleiben.
 *
 * @param {string} text
 * @returns {boolean} ob der Text abgegeben werden konnte
 */
function sprich(text) {
  if (!text) return false;
  if (!erreichbar()) return false;
  try {
    if (_speakText(String(text)) !== 0) return false;
    try { _brailleMessage(String(text)); } catch { /* Braille ist Zugabe */ }
    return true;
  } catch {
    return false;
  }
}

/** Laufende Rede abbrechen. Wird derzeit nicht benutzt, siehe sprich(). */
function abbrechen() {
  if (!erreichbar()) return false;
  try { return _cancelSpeech() === 0; } catch { return false; }
}

/** Zustand fuer die Diagnoseseite. */
function zustand() {
  laden();
  return {
    geladen: !!_speakText,
    nvdaLaeuft: erreichbar(),
    grund: _grund,
    pfad: dllPfad(),
  };
}

module.exports = { sprich, abbrechen, erreichbar, zustand };
