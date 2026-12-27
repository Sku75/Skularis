/**
 * Skularis — Screenreader-Ansagen (aria-live)
 * Ersetzt gui/sprache.py: statt accessible_output2 werden
 * aria-live-Regionen im DOM befuellt.
 * NVDA/JAWS lesen diese automatisch vor.
 */

import * as einstellungen from './daten/einstellungen.js';

let _an = true;
let _gesperrt = false;
let _warteschlange = [];

// Roemische -> Arabische Ziffern (fuer TTS)
const ROEMISCH_MAP = {
  XVIII:18, XVII:17, XVI:16, XIV:14, XIII:13, XII:12, XIX:19,
  XI:11, XV:15, XX:20, VIII:8, VII:7, VI:6, IV:4, IX:9,
  III:3, II:2, X:10, V:5, I:1,
};
const ROEMISCH_RE = /(?<!\+)\b(XVIII|XVII|XVI|XIV|XIII|XII|XIX|XI|XV|XX|VIII|VII|VI|IV|IX|III|II|X|V|I)\b/g;

function romanZuArabisch(text) {
  if (!text) return text;
  return text.replace(ROEMISCH_RE, m => String(ROEMISCH_MAP[m]));
}

function sonderzeichenErsetzen(text) {
  if (!text) return text;
  text = text.replace(/\+/g, ' plus ');
  text = text.replace(/(?<![a-zA-ZäöüÄÖÜß])-|-(?![a-zA-ZäöüÄÖÜß])/g, ' minus ');
  text = text.replace(/ +/g, ' ');
  return text.trim();
}

function _aufbereiten(text) {
  text = romanZuArabisch(String(text));
  text = sonderzeichenErsetzen(text);
  return text;
}

export async function init() {
  _an = await einstellungen.get('sprache_an') !== false;
}

export function istAn() {
  return _an;
}

export function setAn(b) {
  _an = Boolean(b);
  einstellungen.setWert('sprache_an', _an);
}

/**
 * Warteschlange sperren — verhindert, dass FocusIn-Events
 * wichtige Ansagen unterbrechen (wie in Python: warteschlange_start/ende).
 */
export function warteschlangeStart() {
  _gesperrt = true;
  _warteschlange = [];
}

export function warteschlangeEnde() {
  _gesperrt = false;
  if (_warteschlange.length > 0) {
    sage(_warteschlange.join('. '));
    _warteschlange = [];
  }
}

/**
 * Zweimal denselben Text in eine aria-live-Region schreiben liest NVDA oft nicht
 * erneut vor. Ein unsichtbares, bei jedem Aufruf wechselndes Zeichen am Ende
 * erzwingt eine echte Änderung, damit jede Ansage wirklich gesprochen wird —
 * auch dieselbe Zeile ein zweites Mal (Tooltip erneut öffnen, Zeile nach einem
 * Anschlag noch einmal vorlesen). Das Zeichen (schmales Leerzeichen) ist stumm.
 */
let _wechsel = false;
let _letzterText = '';
let _letzteZeit = -100000;
const DUBLETTE_MS = 150;
const _pendingRaf = {};
// Notbremse, falls der Bildaufbau steht: requestAnimationFrame feuert NICHT,
// solange das Fenster verdeckt oder minimiert ist (Chromium drosselt dann den
// Zeichentakt). Frueher blieb die Ansage in genau dem Fall ewig haengen und
// NVDA sagte gar nichts mehr, obwohl das Programm arbeitete. Jetzt laeuft
// parallel eine Uhr; wer zuerst kommt, schreibt den Text, der andere wird
// abgeraeumt.
const NOTBREMSE_MS = 60;

/**
 * HAUPTWEG: Text direkt an NVDA geben, statt ihn in die aria-live-Region zu
 * schreiben und zu hoffen, dass der Screenreader ihn bemerkt.
 *
 * Die Region ist nur eine Bitte an den Screenreader. Sie haengt an NVDAs
 * Einstellung "dynamische Inhalte melden", verwirft Text, der dem vorigen
 * gleicht, laesst bei zwei schnellen Meldungen nur die letzte durch, und
 * Chromium haelt den Barrierefreiheits-Baum nicht immer aktiv. Deshalb blieben
 * der Audio-Block (Nummernblock), die Tooltips und die Wurfergebnisse immer
 * wieder stumm — also genau das, was ohne Fokuswechsel angesagt wird.
 *
 * Der direkte Kanal geht durch main/nvda-stimme.js an die Bibliothek von NV
 * Access. Wichtig an ihm: Er fasst das DOM ueberhaupt nicht an. Er kann den
 * Fokus nicht stoeren und keine Fremdansage ausloesen — darin unterscheidet er
 * sich von allen Kniffen aus 1.56 bis 1.61, die genau daran zerbrochen sind.
 *
 * Klappt die Abgabe nicht (keine Bibliothek, NVDA laeuft nicht, anderer
 * Rechner), wird der Text wie bisher in die Region geschrieben. Zum Abschalten
 * des ganzen Weges genuegt KANAL_DIREKT = false.
 */
const KANAL_DIREKT = true;

/**
 * @returns {Promise<boolean>|null} null, wenn der Weg gar nicht zur Verfuegung
 *   steht; sonst ein Versprechen auf "konnte abgegeben werden".
 */
function direktSprechen(text) {
  if (!KANAL_DIREKT) return null;
  const ipc = (typeof window !== 'undefined' && window.skularis) ? window.skularis.ipc : null;
  if (!ipc || typeof ipc.sprich !== 'function') return null;
  try {
    return ipc.sprich(text);
  } catch {
    return null;
  }
}

function ansagen(elId, text) {
  const el = document.getElementById(elId);
  if (!el) return;
  // Dublette verschlucken: Beim Anspringen eines Elements sagen oft zwei Wege
  // denselben Text fast gleichzeitig an (Pfeil-Ansage plus Fokus-Ansage, teils
  // in verschiedenen Regionen). Innerhalb eines kurzen Fensters nur einmal
  // sprechen. Gewollte Wiederholungen kommen spaeter und bleiben erhalten.
  const jetzt = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (text === _letzterText && (jetzt - _letzteZeit) < DUBLETTE_MS) return;
  _letzterText = text;
  _letzteZeit = jetzt;
  _wechsel = !_wechsel;
  const marker = _wechsel ? ' ' : '';
  el.textContent = '';
  // Mehrere Ansagen im SELBEN Frame (Bildschirm-Titel + onShow-Ansage +
  // Aktions-Rueckmeldung nach screen.refresh) zu EINER zusammenfassen: die letzte
  // gewinnt. So liest NVDA beim Oeffnen/Auffrischen nicht Titel UND Ansage getrennt.
  const offen = _pendingRaf[elId];
  if (offen) { cancelAnimationFrame(offen.raf); clearTimeout(offen.uhr); }
  const schreibe = () => {
    const p = _pendingRaf[elId];
    if (!p) return;
    cancelAnimationFrame(p.raf);
    clearTimeout(p.uhr);
    _pendingRaf[elId] = 0;
    // Erst der direkte Weg zu NVDA. Nur wenn der nicht zur Verfuegung steht oder
    // die Abgabe fehlschlaegt, wandert der Text in die Region. So wird nie
    // doppelt gesprochen und nie gar nicht.
    const abgabe = direktSprechen(text);
    if (abgabe) {
      const inDieRegion = () => { el.textContent = text + marker; };
      abgabe.then((ok) => { if (!ok) inDieRegion(); }).catch(inDieRegion);
      return;
    }
    el.textContent = text + marker;
  };
  _pendingRaf[elId] = { raf: requestAnimationFrame(schreibe), uhr: setTimeout(schreibe, NOTBREMSE_MS) };
}

/**
 * Ansage, die AUCH bei abgeschalteter Sprachausgabe laeuft. Nur fuer die eine
 * Meldung, die sonst niemand mehr hoeren koennte: dass die Sprachausgabe gerade
 * abgeschaltet wurde und mit welcher Taste sie zurueckkommt.
 */
export function sageImmer(text) {
  if (!text) return;
  ansagen('sr-live', _aufbereiten(text));
}

/**
 * Assertive Ansage — unterbricht laufende Rede.
 * Entspricht sprache.sage() in Python.
 */
export function sage(text) {
  if (!_an || !text) return;
  text = _aufbereiten(text);
  // Wenn gesperrt: in Warteschlange einreihen statt sofort ansagen
  if (_gesperrt) { _warteschlange.push(text); return; }
  ansagen('sr-live', text);
}

/**
 * Ansage des Audio-Blocks.
 *
 * Der Audio-Block ist die einzige Stelle in Skularis, die etwas ansagt, OHNE den
 * Fokus zu bewegen: die Tasten des Nummernblocks wirken ueberall, der Fokus
 * bleibt dabei stehen, wo der Nutzer gerade ist. Fuer diesen einen Sonderfall
 * wurde in 1.56 bis 1.61 eine eigene Mechanik gebaut (frische Knoten in der
 * Region, Regionen beim Fensterwechsel neu einhaengen, Ansage durch Ausleihen
 * des Namens am fokussierten Element mit blur/focus). Die Mechanik wurde in 1.61
 * zum Hauptweg fuer ALLE Ansagen des Programms gemacht — und genau daran ist es
 * zerbrochen: jeder dieser Griffe fasst das an, woran der Screenreader sich
 * orientiert, und erzeugte Fremdansagen ("Zum Hauptmenue", "leer").
 *
 * Seit 1.62 ist das alles wieder draussen, und seit 1.63 ist der Sonderfall
 * richtig geloest: Ansagen gehen direkt an NVDA, ohne das DOM anzufassen (siehe
 * direktSprechen weiter oben und main/nvda-stimme.js). Diese Funktion ist
 * deshalb nur noch ein Name fuer sage() und bleibt bestehen, damit
 * audio-block.js unveraendert laeuft.
 */
export function sageAmFokus(text) {
  sage(text);
}

/**
 * Polite Ansage — reiht sich ein.
 * Entspricht sprache.sage_zusatz() in Python.
 */
export function sageZusatz(text) {
  if (!_an || !text) return;
  ansagen('sr-polite', _aufbereiten(text));
}

/**
 * Status-Ansage (polite, fuer Statusleiste).
 */
export function sageStatus(text) {
  if (!_an || !text) return;
  ansagen('sr-status', _aufbereiten(text));
}

/**
 * Erzeugt einen Beschreibungstext fuer ein focussierbares Element.
 * Ersetzt sprache.beschreibe(widget) in Python.
 */
export function beschreibe(element) {
  if (!element) return '';

  const label = element.getAttribute('aria-label')
    || element.getAttribute('title')
    || element.textContent?.trim()
    || '';

  const role = element.getAttribute('role') || element.tagName.toLowerCase();

  const parts = [];

  if (element.tagName === 'BUTTON' || role === 'button') {
    parts.push('Schalter');
  }

  parts.push(label);

  if (element.tagName === 'INPUT') {
    const typ = element.type;
    if (typ === 'range') {
      parts.push(`Schieberegler, Wert ${element.value}`);
    } else if (typ === 'checkbox') {
      parts.push(element.checked ? 'aktiviert' : 'nicht aktiviert');
    } else if (typ === 'number') {
      parts.push(`Zahleneingabe, Wert ${element.value}`);
    } else {
      parts.push('Eingabefeld');
      if (element.value) parts.push(element.value);
    }
  } else if (element.tagName === 'SELECT') {
    const opt = element.options[element.selectedIndex];
    parts.push(`Auswahlliste, ${opt ? opt.textContent : ''}`);
  } else if (element.tagName === 'TEXTAREA') {
    parts.push('Mehrzeiliges Textfeld');
  } else if (role === 'tab') {
    const selected = element.getAttribute('aria-selected') === 'true';
    parts.push(selected ? 'Reiter, ausgewählt' : 'Reiter');
    const shortcut = element.getAttribute('aria-keyshortcuts');
    if (shortcut) parts.push(shortcut);
  }

  if (element.disabled) parts.push('deaktiviert');

  return parts.filter(Boolean).join(', ');
}

/**
 * Gibt den Beschreibungstext einer Zeile zurueck (wie sageZeile, aber ohne Ansage).
 */
export function getZeilenText(element) {
  if (!element) return '';
  // Buttons: immer eigenstaendig beschreiben, nie als Teil der Zeile
  if (element.tagName === 'BUTTON' || element.getAttribute('role') === 'button') {
    return beschreibe(element);
  }
  const row = element.closest('.db-row');
  if (!row) return beschreibe(element);
  // Trägt die Zeile selbst einen sauberen Vorlese-Text (data-sr-label), diesen
  // nehmen — er ist frei von rein optischer Deko wie den Plus/Minus-Knöpfen, die
  // im rohen textContent stünden.
  const eigen = row.getAttribute('data-sr-label') || row.getAttribute('data-sr-value');
  if (eigen && eigen.trim()) return eigen.trim();
  const parts = [];
  row.querySelectorAll('[data-sr-label], [data-sr-value]').forEach(el => {
    // Buttons ueberspringen — werden eigenstaendig angesagt
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') return;
    const text = el.getAttribute('data-sr-label')
      || el.getAttribute('data-sr-value')
      || el.textContent?.trim();
    if (text) parts.push(text);
  });
  return parts.length ? parts.join(', ') : beschreibe(element);
}

/**
 * Liest eine komplette Zeile (.db-row) vor.
 */
export function sageZeile(element) {
  const text = getZeilenText(element);
  if (text) sage(text);
}

/**
 * NVDA liest ein fokussiertes Element selbst vor. Fokussierbare Text- und
 * Wertzeilen (div) bekommen dabei bewusst KEINEN eigenen Objektnamen per
 * aria-label: ein gesetzter Name macht die Zeile fuer NVDA zu einem benannten
 * "Abschnitt" und wird ZUSAETZLICH zum sichtbaren Zeileninhalt vorgelesen — man
 * hoert den Text also doppelt ("Inhalt" und "Inhalt, Abschnitt"). Ohne aria-label
 * liest NVDA nur den sichtbaren Inhalt der Zeile, also genau einmal. Rein optische
 * Teile (Plus/Minus-Knoepfe) sind per aria-hidden ohnehin aus dem Namen genommen.
 * Schalter, Eingabefelder und Auswahllisten tragen ihren Namen selbst und bleiben
 * unangetastet.
 */
export function benenneFuerFokus(element) {
  if (!element) return;
  const tag = element.tagName;
  // Echte Widgets tragen ihren Namen selbst und werden nie doppelt gelesen.
  if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  // Im Textbetrachter (Lesemodus) bleiben die Zeilen normaler Text.
  if (element.closest && element.closest('[data-lesemodus="1"]')) return;
  // Die fokussierbare Zeile wie einen Menuepunkt aufbauen: EXPLIZITER Name plus
  // Schalter-Rolle. Nur mit aria-label liest NVDA den Namen genau EINMAL und steigt
  // nicht zusaetzlich in den Text-Inhalt ab.
  //
  // WICHTIG: den Namen aus dem SAUBEREN Text bestimmen (data-sr-label, sonst ein
  // bewusst gesetzter aria-label, sonst der sichtbare Textinhalt) — NIEMALS ueber
  // getZeilenText/beschreibe, denn sobald die Zeile role="button" hat, stellt
  // beschreibe das Wort "Schalter" voran; das wuerde sich bei jedem erneuten Fokus
  // erneut davorhaengen ("Schalter, Schalter, ... Inhalt").
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const row = (element.closest && element.closest('.db-row')) || element;
  let text = norm(row.getAttribute('data-sr-label')) || norm(row.getAttribute('data-sr-value'));
  if (!text) {
    // Zusammengesetzte Zeile: eigene data-sr-Zellen aneinanderhaengen (ohne Schalter).
    const parts = [];
    row.querySelectorAll('[data-sr-label], [data-sr-value]').forEach(el => {
      if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') return;
      const t = norm(el.getAttribute('data-sr-label') || el.getAttribute('data-sr-value'));
      if (t) parts.push(t);
    });
    text = parts.length ? parts.join(', ') : (norm(element.getAttribute('aria-label')) || norm(row.textContent));
  }
  if (text) element.setAttribute('aria-label', text);
  element.setAttribute('role', 'button');
  // Reine Anzeige-Zeilen (data-nur-lesen, z. B. infoZeile): die Widget-Rolle
  // bleibt (sonst sagt NVDA "Absatz"/"Abschnitt"), aber das Rollenwort
  // "Schalter" wird per leerer Rollenbeschreibung unterdrückt — man kann dort
  // ja nichts auslösen. Gleiches Muster wie im Meistertexte-Leser (NVDA+JAWS).
  if ((element.dataset && element.dataset.nurLesen)
    || (element.closest && element.closest('[data-nur-lesen="1"]'))) {
    element.setAttribute('aria-roledescription', ' ');
  } else {
    element.removeAttribute('aria-roledescription');
  }
}
