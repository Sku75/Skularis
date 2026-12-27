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
 * Den Text in die Region schreiben — schlicht als Textinhalt.
 *
 * In 1.56 stand hier ein frisch eingehaengter Kindknoten, als Versuch gegen die
 * stumm gewordenen Ansagen. Geholfen hat er nicht (die Ursache lag nicht hier,
 * siehe sprache.sageAmFokus), gestoert hat er dagegen: Bei jedem
 * Bildschirmwechsel wird der Titel angesagt, und waehrend der kurzen Zeit, in
 * der der Fokus nach dem Neuaufbau noch auf dem Dokument steht, hat NVDA wegen
 * der geaenderten Knoten seine Ansicht neu aufgebaut und von oben vorgelesen —
 * man hoerte bei Eingabetaste und Ruecktaste staendig "Zum Hauptmenue", den
 * ersten Knopf der Kopfzeile. Deshalb wieder der ruhige Weg: nur Text tauschen.
 */
function schreibeInRegion(elId, text) {
  const el = document.getElementById(elId);
  if (!el) { diag(`Ansage ${elId} FEHLT im Dokument: "${text}"`); return; }
  el.textContent = text;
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
 * Die drei Regionen leeren, wenn das Fenster zurueckkommt (app.js). Der
 * Knotentausch von 1.56 ist hier raus: Er hat die stumm gewordenen Ansagen nicht
 * geheilt und dafuer den Screenreader zum Vorlesen der Kopfzeile verleitet.
 */
export function regionenErneuern() {
  for (const id of REGIONEN) {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
    if (_pending[id]) { clearTimeout(_pending[id]); _pending[id] = 0; }
  }
  _letzterText = '';
  _letzteZeit = -100000;
}

/**
 * Steht der Fokus auf einem Element, ueber das angesagt werden KANN?
 * Textfelder scheiden aus (dort wuerde der Name die Eingabe ueberdecken), ein
 * offener Dialog ebenso, und der Parkplatz waehrend eines Neuaufbaus auch.
 * @returns {Element|null}
 */
function fokusTauglich() {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  if (el.id === 'fokus-parkplatz') return null;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return null;
  if (el.isContentEditable === true) return null;
  if (document.querySelector('dialog[open]')) return null;
  return el;
}

/**
 * Den Text ueber den FOKUS ansagen: Das Element bekommt ihn kurz als Namen und
 * wird neu angesprungen. Danach steht sein echter Name wieder da.
 * @returns {boolean} ob es geklappt hat
 */
function ueberFokus(el, fertig) {
  // Steht noch ein alter Name zum Zuruecksetzen an, erst den erledigen.
  if (_fokusZurueck && _fokusZurueck.el !== el) { clearTimeout(_fokusTimer); echteNamenZurueck(); }
  if (!_fokusZurueck) {
    _fokusZurueck = {
      el,
      label: el.getAttribute('aria-label'),
      rolle: el.getAttribute('aria-roledescription'),
      ansage: fertig,
    };
  }
  el.setAttribute('aria-label', fertig);
  el.setAttribute('aria-roledescription', ' ');
  _fokusZurueck.ansage = fertig;
  try { el.blur(); el.focus(); } catch { /* egal */ }
  // Hat das Anspringen nicht geklappt (Element inzwischen entfernt, verdeckt
  // oder abgeschaltet), steht der Fokus jetzt im Nichts — und dann liest der
  // Screenreader das Fenster von oben vor. Also sofort zurueckholen.
  if (document.activeElement !== el) {
    try { navigationZurueck(); } catch { /* egal */ }
    return false;
  }
  if (DIAG_AN) diag(`Ansage ueber FOKUS "${fertig}" | Element: ${el.tagName}${el.id ? '#' + el.id : ''}`);
  clearTimeout(_fokusTimer);
  _fokusTimer = setTimeout(echteNamenZurueck, FOKUS_ZURUECK_MS);
  return true;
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
    // HAUPTWEG FOKUS, RUECKFALL REGION.
    //
    // Die Live-Region ist in dieser Umgebung nicht verlaesslich: Am 26. und
    // 27.12.2026 hat der Mitschnitt gezeigt, dass der Text nachweislich in der
    // Region steht (Fenster im Vordergrund, Dokument mit Fokus) und der
    // Screenreader trotzdem schweigt, sobald zwischendurch andere Programme
    // benutzt wurden. Betroffen ist ALLES, was ohne Fokuswechsel angesagt wird:
    // Tooltips (Umschalt Pfeil runter), Wurfergebnisse nach dem Wuerfelgeraeusch,
    // der Audio-Block. Im Menue faellt es nicht auf, weil dort das angesprungene
    // Element gelesen wird — und genau dieser Weg lief ohne einen Aussetzer.
    //
    // Deshalb geht jede dringende Ansage ueber den Fokus, wenn der Fokus auf
    // einem brauchbaren Element steht. Beim Oeffnen eines Bildschirms steht er
    // auf dem Parkplatz (Neuaufbau laeuft) — dort greift wie bisher die Region,
    // die Reihenfolge Titel-dann-Punkt bleibt also unveraendert.
    const el = fokusTauglich();
    if (el && ueberFokus(el, text)) return;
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
    // Nur zuruecksetzen, solange noch UNSERE Ansage als Name dort steht. Hat das
    // Element zwischendurch einen neuen, richtigen Namen bekommen (etwa durch
    // benenneFuerFokus beim Anspringen einer Zeile), wuerde das Zuruecksetzen
    // einen veralteten Namen einsetzen — dann bleibt der neue stehen.
    if (z.ansage != null && z.el.getAttribute('aria-label') !== z.ansage) return;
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
function navigationZurueck() {
  // navigation.js importiert sprache.js — deshalb hier spaet und lose laden.
  import('./navigation.js').then(m => m.zurueckInsPanel(false)).catch(() => { /* egal */ });
}

export function sageAmFokus(text) {
  if (!_an || !text) return false;
  const el = fokusTauglich();
  if (!el) { sage(text); return false; }
  const fertig = _aufbereiten(text);
  const jetzt = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (fertig === _letzterText && (jetzt - _letzteZeit) < DUBLETTE_MS) return true;
  _letzterText = fertig;
  _letzteZeit = jetzt;
  return ueberFokus(el, fertig);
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
