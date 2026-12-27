/**
 * Skularistool 0.1 — Bildschirm-Verwaltung (Stapel)
 *
 * Ein "Bildschirm" (screen) ist ein Objekt:
 *   { title: string, build(): HTMLElement, onShow?(el), onBack?() }
 *
 * Bildschirme werden gestapelt: push() legt einen neuen oben auf,
 * pop() (Escape) kehrt zum vorigen zurück. Jeder Bildschirm ist ein
 * role="application"-Panel; die Pfeil-Navigation (navigation.js) hält den
 * Fokus darin. Beim Zeigen wird Titel + fokussiertes Element angesagt.
 *
 * Fokus-Merkung: Beim Verlassen eines Bildschirms (push) wird die Position
 * des aktuell fokussierten Punktes gemerkt. Beim Zurückspringen (pop) landet
 * der Fokus wieder genau dort — nicht am Anfang des Menüs.
 */

import * as sprache from '../sprache.js';
import * as sounds from '../sounds.js';
import * as navigation from '../navigation.js';

let _container = null;
let _fokusTimer = null;
const _stack = [];

export function init(container) {
  _container = container;
}

export function push(screen) {
  // Fokus-Position des Bildschirms merken, den wir verlassen.
  const cur = current();
  if (cur) cur._focusIndex = _aktuellerFokusIndex();
  _stack.push(screen);
  _render({ sound: true, restore: false });
}

export function replace(screen) {
  if (_stack.length === 0) _stack.push(screen);
  else _stack[_stack.length - 1] = screen;
  _render({ sound: true, restore: false });
}

export function reset(screen) {
  _stack.length = 0;
  _stack.push(screen);
  _render({ sound: false, restore: false });
}

export function pop() {
  if (_stack.length <= 1) return false;
  _stack.pop();
  // Ebenen-Ton: sagt hoerbar, auf welcher Ebene man gelandet ist (Hauptebene =
  // eigener Heimkehr-Klang). Ersetzt den fruehen einheitlichen Schliessen-Ton.
  sounds.playEbene(_stack.length, 'zurueck');
  _render({ sound: false, restore: true });
  return true;
}

/**
 * Zurückgehen mit Wächter. Definiert ein Bildschirm onBack(), wird erst
 * gefragt (z. B. "Charakter wirklich verwerfen?"); nur bei true wird gepoppt.
 * Escape und der sichtbare Zurück-Schalter nutzen beide diesen Weg.
 * @returns {Promise<boolean>} true, wenn tatsächlich zurückgegangen wurde
 */
export async function zurueck() {
  const cur = current();
  if (cur && typeof cur.onBack === 'function') {
    let erlaubt = true;
    try { erlaubt = await cur.onBack(); } catch (e) { console.error('onBack:', e); }
    if (!erlaubt) return false;
  }
  return pop();
}

/**
 * Sicher zum Hauptmenü zurück: Ebene für Ebene über zurueck(), damit alle Wächter
 * greifen (z. B. die Abenteuer-Verlassen-Abfrage, die Gold und Inventar auf den
 * Bogen schreibt). Bricht ab, wenn eine Ebene nicht weitergeht (Abbrechen im
 * Dialog). Für den H-Schalter oben links.
 */
export async function zumHauptmenue() {
  let guard = 0;
  while (_stack.length > 1 && guard++ < 40) {
    const vor = _stack.length;
    await zurueck();
    if (_stack.length >= vor) break; // kam nicht weiter (z. B. Abbrechen) -> stehen bleiben
  }
}

/** Direkt zum Wurzel-Bildschirm (Hauptmenü) zurück, ein einziges Rendern. */
export function zuWurzel() {
  if (_stack.length <= 1) return;
  _stack.length = 1;
  sounds.playEbene(1, 'zurueck'); // direkt zurueck zur Hauptebene: Heimkehr-Klang
  _render({ sound: false, restore: false });
}

export function tiefe() {
  return _stack.length;
}

export function current() {
  return _stack[_stack.length - 1] || null;
}

/** Liegt dieser Bildschirm gerade irgendwo im Stapel? (fuer den Reiter-Hub). */
export function imStack(screen) {
  return _stack.includes(screen);
}

/**
 * Reiter-Hub: sorgt dafuer, dass ueber dem Anker-Bildschirm genau `tab` liegt.
 * Der Fokus des bisher obersten Bildschirms wird gesichert, der gemerkte Fokus
 * von `tab` wiederhergestellt. So springt man mit den F-Tasten von Reiter zu
 * Reiter, und jeder Reiter steht wieder an seiner letzten Fokusstelle.
 */
export function reiterZeigen(anker, tab) {
  const ai = _stack.indexOf(anker);
  if (ai < 0) return;
  const cur = current();
  if (cur) cur._focusIndex = _aktuellerFokusIndex();
  _stack.length = ai + 1;
  if (tab && tab !== anker) _stack.push(tab);
  _render({ sound: false, restore: true });
}

/** Reiter-Hub: das aktuelle Stapel-Segment ueber dem Anker (tiefe Navigation). */
export function segmentUeberAnker(anker) {
  const ai = _stack.indexOf(anker);
  if (ai < 0) return [];
  return _stack.slice(ai + 1);
}

/**
 * Reiter-Hub: das Segment ueber dem Anker durch ein gemerktes Array ersetzen und
 * den Fokus des obersten Bildschirms wiederherstellen. So kehrt man mit der
 * F-Taste zur genauen tiefen Position eines Reiters zurueck.
 */
export function reiterSegmentZeigen(anker, segment) {
  const ai = _stack.indexOf(anker);
  if (ai < 0) return;
  const cur = current();
  if (cur) cur._focusIndex = _aktuellerFokusIndex();
  _stack.length = ai + 1;
  for (const s of (segment || [])) _stack.push(s);
  _render({ sound: false, restore: true });
}

/** Bis zu einem bestimmten Bildschirm zurueck (dieser wird oberster). */
export function zurueckBis(zielScreen) {
  const i = _stack.indexOf(zielScreen);
  if (i < 0) return false;
  const cur = current();
  if (cur) cur._focusIndex = _aktuellerFokusIndex();
  _stack.length = i + 1;
  _render({ sound: false, restore: true });
  return true;
}

/** Reiter-Hub verlassen: den Anker und alles darueber entfernen, einmal rendern. */
export function entferneAb(screen) {
  const i = _stack.indexOf(screen);
  if (i <= 0) return;
  _stack.length = i;
  _render({ sound: false, restore: true });
}

/**
 * Aktuellen Bildschirm neu aufbauen (z. B. nach Datenänderung).
 * @param {string} [fokusSelector] Optionaler CSS-Selektor: das passende Element
 *   im neuen Aufbau bekommt den Fokus, statt der gemerkten Listenposition.
 */
export function refresh(fokusSelector) {
  if (_stack.length) {
    const cur = current();
    if (cur) cur._focusIndex = _aktuellerFokusIndex();
    _render({ sound: false, restore: true, fokusSelector });
  }
}

function _aktuellerFokusIndex() {
  const panel = _container && _container.firstElementChild;
  if (!panel) return null;
  const alle = Array.from(panel.querySelectorAll(navigation.FOCUSABLE));
  const idx = alle.indexOf(document.activeElement);
  return idx >= 0 ? idx : null;
}

function _render({ sound, restore, fokusSelector }) {
  const screen = current();
  if (!screen || !_container) return;

  // Fokus auf den Parkplatz, SOLANGE neu aufgebaut wird. Sonst steht der Fokus
  // vom Leeren bis zum Setzen (unten, nach der Titelansage) im Nichts, und der
  // Screenreader liest in dieser Luecke das Fenster von oben vor. Bei schweren
  // Bildschirmen (Abenteuer laden, Audio-Bereich) dauert der Aufbau laenger, dort
  // fiel es auf. Der Parkplatz ist leer und namenlos: nichts zu lesen.
  const parkplatz = document.getElementById('fokus-parkplatz');
  if (parkplatz && !document.querySelector('dialog[open]')) {
    try { parkplatz.focus({ preventScroll: true }); } catch { /* egal */ }
  }

  _container.innerHTML = '';
  const el = screen.build();
  el.classList.add('screen');
  // role="application": NVDA liest fokussierte Elemente nicht selbst vor —
  // wir steuern die Ansagen über aria-live. Kein aria-label, damit der Titel
  // nicht zusätzlich zur aria-live-Ansage vorgelesen wird.
  el.setAttribute('role', 'application');
  el.tabIndex = -1;
  _container.appendChild(el);

  navigation.setAktivesPanel(el);

  if (sound) sounds.playEbene(_stack.length, 'vor');

  // Fokusziel bestimmen: bei pop() der gemerkte Punkt, sonst der erste.
  const alle = Array.from(el.querySelectorAll(navigation.FOCUSABLE));
  let ziel = alle[0] || null;
  if (restore && typeof screen._focusIndex === 'number' && alle[screen._focusIndex]) {
    ziel = alle[screen._focusIndex];
  }
  // Ausdrückliches Fokusziel (z. B. "Vorteil hinzufügen" nach dem Hinzufügen)
  // hat Vorrang vor der gemerkten Position.
  if (fokusSelector) {
    const gewuenscht = el.querySelector(fokusSelector);
    if (gewuenscht) ziel = gewuenscht;
  }
  screen._focusIndex = null;

  // Beim Öffnen nur den Titel ansagen. Das fokussierte Element liest NVDA gleich
  // selbst vor (siehe _setzeFokus), sonst käme die erste Zeile doppelt.
  sprache.sage(screen.title);

  if (typeof screen.onShow === 'function') {
    try { screen.onShow(el); } catch (e) { console.error('onShow:', e); }
  }

  // Ein noch offener Fokus-Auftrag von einem vorigen Aufbau wird verworfen.
  // Sonst würde er kurz danach auf ein Element zeigen, das es nicht mehr gibt;
  // der Fokus landete dann auf dem Dokument selbst und die Pfeiltasten waren tot.
  if (_fokusTimer) clearTimeout(_fokusTimer);
  _fokusTimer = setTimeout(() => {
    _fokusTimer = null;
    // Hat sich in der Zwischenzeit ein Dialog geoeffnet, gehoert ihm der Fokus.
    if (document.querySelector('dialog[open]')) return;
    _setzeFokus(ziel);
  }, 80);
}

/**
 * Bei einem Textfeld den Cursor ans Ende setzen (statt den Inhalt zu markieren).
 * Gilt fuer einzeilige Eingaben und mehrzeilige Textbereiche.
 */
export function cursorAnsEnde(el) {
  if (!el) return;
  const istText = (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'search'))
    || el.tagName === 'TEXTAREA';
  if (!istText) return;
  const n = (el.value || '').length;
  try { el.setSelectionRange(n, n); } catch { /* manche Feldtypen erlauben das nicht */ }
}

/**
 * Fokus sicher setzen. Ist das Ziel inzwischen aus dem Dokument verschwunden
 * (weil zwischenzeitlich neu aufgebaut wurde), wird der erste Punkt des
 * aktuellen Bildschirms genommen. So bleibt der Fokus nie im Nichts hängen.
 */
function _setzeFokus(ziel) {
  const panel = _container && _container.firstElementChild;
  if (!panel) return;

  let el = (ziel && panel.contains(ziel)) ? ziel : panel.querySelector(navigation.FOCUSABLE);
  if (!el) el = panel;

  // Zusammengesetzte Zeilen vollständig benennen, damit NVDA den Fokus einmal
  // und komplett vorliest.
  sprache.benenneFuerFokus(el);
  el.focus();
  // Cursor ans Ende statt alles zu markieren: beim Betreten eines Textfeldes
  // (Aussehen, Beschreibung ...) will man weiterschreiben, nicht versehentlich
  // den ganzen Inhalt ueberschreiben.
  cursorAnsEnde(el);
  if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

  // Letzte Sicherung: hat der Fokus das Panel trotzdem nicht erreicht, das
  // Panel selbst nehmen, damit die Pfeil-Navigation wieder greift.
  if (!panel.contains(document.activeElement)) panel.focus();
}

/** Fokus zurück in den aktuellen Bildschirm holen (siehe navigation.js). */
export function fokusZurueckHolen() {
  _setzeFokus(null);
}
