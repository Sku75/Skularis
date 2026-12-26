/**
 * Skularis — Screenreader-Ansagen (aria-live)
 * Ersetzt gui/sprache.py: statt accessible_output2 werden
 * aria-live-Regionen im DOM befuellt.
 * NVDA/JAWS lesen diese automatisch vor.
 */

import * as einstellungen from './daten/einstellungen.js';
import { diag } from './core/diag.js';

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
const _pending = {};
const REGIONEN = ['sr-live', 'sr-polite', 'sr-status'];
// Die Ansage wird NICHT mehr ueber requestAnimationFrame geschrieben. Der
// Zeichentakt steht, solange das Fenster verdeckt oder minimiert ist, und eine
// spaeter nachgeholte Bildfolge konnte die Ansage des naechsten Tastendrucks
// wieder abraeumen. Jetzt schreibt allein eine kurze Uhr; mehrere Ansagen im
// selben Augenblick fasst sie weiterhin zu einer zusammen, die letzte gewinnt.
const NOTBREMSE_MS = 60;
// Mitschnitt der Ansagen in skularis-diagnose.log. Steht hier EIN Schalter,
// damit er nach geklaertem Fehler mit einer Zeile wieder verschwindet.
const DIAG_AN = true;

/**
 * Den Text als FRISCHEN Knoten in die Region haengen, statt nur ihren Text zu
 * tauschen. Grund: Nach einem Wechsel in den Hintergrund und zurueck hat NVDA
 * eine unveraenderte Region teilweise nicht mehr beachtet — dann kam gar keine
 * Ansage mehr, obwohl das Programm arbeitete (aufgefallen am 26.12.2026 beim
 * Audio-Block, der als Einziger ohne Fokuswechsel ansagt; im Menue liest NVDA
 * das fokussierte Element selbst und es fiel deshalb nicht auf). Ein neu
 * eingefuegter Knoten ist fuer aria-live eine Ergaenzung und wird gelesen.
 */
function schreibeInRegion(elId, text) {
  const el = document.getElementById(elId);
  if (!el) { diag(`Ansage ${elId} FEHLT im Dokument: "${text}"`); return; }
  while (el.firstChild) el.removeChild(el.firstChild);
  const zeile = document.createElement('div');
  zeile.textContent = text;
  el.appendChild(zeile);
  // Mitschnitt, bis der Hänger der Ansagen geklaert ist (26.12.2026): Wir sehen
  // damit, ob der Text wirklich in die Region geschrieben wurde und wie der
  // Fokus stand, als der Screenreader geschwiegen hat.
  if (DIAG_AN) {
    const a = document.activeElement;
    const wer = a ? (a.tagName + (a.id ? '#' + a.id : '') + (a.className ? '.' + String(a.className).split(' ')[0] : '')) : 'nichts';
    diag(`Ansage ${elId} "${text.trim()}" | Dokument hat Fokus: ${document.hasFocus()} | sichtbar: ${!document.hidden} | Fokus auf: ${wer} | in der Region: ${el.textContent.trim().length > 0}`);
  }
}

/**
 * Die drei Regionen gegen frische, leere Kopien tauschen. Nach einem Wechsel in
 * den Hintergrund meldet Chromium die alten Knoten dem Screenreader mitunter
 * nicht mehr; ein neu eingehaengtes Element wird wieder sauber beachtet. Wird
 * beim Zurueckholen des Fensters gerufen (app.js).
 */
export function regionenErneuern() {
  if (DIAG_AN) diag('Ansage-Regionen frisch eingehaengt (Fenster zurueck).');
  for (const id of REGIONEN) {
    const alt = document.getElementById(id);
    if (!alt || !alt.parentNode) continue;
    const frisch = alt.cloneNode(false);
    alt.parentNode.replaceChild(frisch, alt);
    if (_pending[id]) { clearTimeout(_pending[id]); _pending[id] = 0; }
  }
  _letzterText = '';
  _letzteZeit = -100000;
}

function ansagen(elId, text) {
  if (!document.getElementById(elId)) return;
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
  // Mehrere Ansagen im SELBEN Augenblick (Bildschirm-Titel + onShow-Ansage +
  // Aktions-Rueckmeldung nach screen.refresh) zu EINER zusammenfassen: die letzte
  // gewinnt. So liest NVDA beim Oeffnen/Auffrischen nicht Titel UND Ansage getrennt.
  if (_pending[elId]) clearTimeout(_pending[elId]);
  _pending[elId] = setTimeout(() => {
    _pending[elId] = 0;
    schreibeInRegion(elId, text + marker);
  }, NOTBREMSE_MS);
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

// Fuer die Fokus-Ansage gemerkte echte Namen, damit sie sicher zurueckkommen.
let _fokusTimer = null;
let _fokusZurueck = null;
const FOKUS_ZURUECK_MS = 2500;

function echteNamenZurueck() {
  const z = _fokusZurueck;
  _fokusZurueck = null;
  if (!z) return;
  try {
    if (z.label === null) z.el.removeAttribute('aria-label'); else z.el.setAttribute('aria-label', z.label);
    if (z.rolle === null) z.el.removeAttribute('aria-roledescription'); else z.el.setAttribute('aria-roledescription', z.rolle);
  } catch { /* Element kann inzwischen weg sein */ }
}

/**
 * Ansage ueber den FOKUS statt ueber die aria-live-Region.
 *
 * Warum: Die Live-Region ist in dieser Umgebung nicht verlaesslich. Am
 * 26. und 27.12.2026 hat der Mitschnitt gezeigt, dass Skularis den Text
 * nachweislich in die Region schreibt (Fenster im Vordergrund, Dokument mit
 * Fokus, Text in der Region) und der Screenreader trotzdem schweigt, sobald
 * zwischendurch andere Programme benutzt wurden. Was dagegen den ganzen Abend
 * ohne Aussetzer lief: Jedes angesprungene Element wird vorgelesen.
 *
 * Deshalb bekommt das gerade fokussierte Element den Ansagetext kurz als Namen
 * und wird neu angesprungen. Der Fokus bleibt also, wo er ist — Eingabetaste,
 * Pfeile und Escape wirken unveraendert weiter —, nur der Name ist fuer einen
 * Moment die Ansage. Danach steht der echte Name wieder da. Das Rollenwort
 * ("Schalter") wird in dieser Zeit unterdrueckt, damit die Ansage sauber bleibt.
 *
 * Ohne brauchbares Element (Textfeld, offener Dialog, Fokus auf dem Dokument)
 * geht die Ansage den gewohnten Weg ueber die Region.
 *
 * @returns {boolean} true, wenn ueber den Fokus angesagt wurde
 */
export function sageAmFokus(text) {
  if (!_an || !text) return false;
  const el = document.activeElement;
  const tag = el && el.tagName;
  const unbrauchbar = !el || el === document.body || el === document.documentElement
    || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || (el.isContentEditable === true) || document.querySelector('dialog[open]');
  if (unbrauchbar) { sage(text); return false; }
  const fertig = _aufbereiten(text);
  const jetzt = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (fertig === _letzterText && (jetzt - _letzteZeit) < DUBLETTE_MS) return true;
  _letzterText = fertig;
  _letzteZeit = jetzt;
  // Steht noch ein alter Name zum Zuruecksetzen an, erst den erledigen.
  if (_fokusZurueck && _fokusZurueck.el !== el) { clearTimeout(_fokusTimer); echteNamenZurueck(); }
  if (!_fokusZurueck) {
    _fokusZurueck = {
      el,
      label: el.getAttribute('aria-label'),
      rolle: el.getAttribute('aria-roledescription'),
    };
  }
  el.setAttribute('aria-label', fertig);
  el.setAttribute('aria-roledescription', ' ');
  try { el.blur(); el.focus(); } catch { /* egal */ }
  if (DIAG_AN) diag(`Ansage am Fokus "${fertig}" | Element: ${tag}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`);
  clearTimeout(_fokusTimer);
  _fokusTimer = setTimeout(echteNamenZurueck, FOKUS_ZURUECK_MS);
  return true;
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
