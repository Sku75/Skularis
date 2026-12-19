/**
 * Skularis — Online-Sitzung: NUR noch der Ton (seit 1.52).
 *
 * Bis 1.51 baute die Sitzung unter einem Code zwei Verbindungen auf: das Radio
 * für den Ton und einen PeerJS-Datenkanal für Spielerliste, Würfelprotokoll und
 * einen Herzschlag. Wer den Ton wollte, bekam den Datenkanal zwangsweise dazu —
 * mit zweiter Anmeldung beim Vermittler, zweiter Aushandlung und einer eigenen
 * Wiederverbindungs-Leiter. Seine Meldungen ("Verbindung zum Meister getrennt",
 * "Verbindung gestört") liefen mitten im Spiel, obwohl der Ton einwandfrei lief,
 * und beim Wiederverbinden schickte er sein ganzes Wurf-Protokoll auf einmal
 * nach, genau während der Ton neu aushandelte.
 *
 * Deshalb überträgt Skularis jetzt ausschließlich Ton. Keine Würfe, keine
 * Statuswerte, keine Post. Eine Verbindung, ein Zweck.
 *
 * Spieler: verbindeSpieler(code, name, radioCb) hört den Tisch.
 * Meister: starteMeisterRadio(strom, ...) sendet unter dem Sitzungscode.
 */
import * as radio from './radio.js';
import * as modul from '../core/modul.js';
import { generiereSchluessel } from './radio.js';

// Die Sitzung ist ein DIENST ihres Tisches (1.20): sobald eine Verbindung
// laeuft, traegt sie sich in der Modul-Registry ein. Verlaesst man den Tisch,
// ruft verlasseModul() zwingend trenne() — nichts sendet oder lauscht danach
// weiter, egal auf welchem Weg der Tisch verlassen wurde.
function alsDienstAnmelden() {
  try { modul.dienstRegistrieren('sitzung', () => trenne()); } catch { /* egal */ }
}

let _code = null;      // aktueller Sitzungscode (Spieler: verbunden mit; Meister: eigener)
let _name = null;      // eigener Name (nur Anzeige, wird nicht uebertragen)
let _rolle = null;     // 'spieler' | 'meister' | null
let _radioAn = false;  // hoert/sendet Radio gerade?
let _aenderung = null; // optionaler UI-Refresh-Hook

export function code() { return _code; }
export function name() { return _name; }
export function rolle() { return _rolle; }
export function radioAn() { return _radioAn; }
export function aktiv() { return _rolle !== null; }
export function setAenderung(fn) { _aenderung = typeof fn === 'function' ? fn : null; }
function ping() { try { _aenderung && _aenderung(); } catch { /* egal */ } }

// --- Meister-Sitzungscode ------------------------------------------------

let _meisterCode = null;
/** Stabiler Meister-Code fuer die Tonuebertragung. */
export function meisterCode() { if (!_meisterCode) _meisterCode = generiereSchluessel(); return _meisterCode; }
/** Gespeicherten Code beim Start uebernehmen (nur wenn noch keiner gesetzt ist, damit
 *  ein bereits laufender Code nicht mitten in der Sitzung wechselt). */
export function setMeisterCode(c) { const s = String(c || '').trim(); if (s && !_meisterCode) _meisterCode = s; }
/** Einen NEUEN Meister-Code erzeugen und als aktuellen setzen (fuer "Schluessel
 *  erzeugen"), damit Anzeige, Ansage und der tatsaechliche Sende-Code identisch sind. */
export function neuerMeisterCode() { _meisterCode = generiereSchluessel(); return _meisterCode; }

// --- Spieler -------------------------------------------------------------

/**
 * Spieler hoert den Tisch des Meisters.
 * @param {string} rohCode     der Schluessel des Meisters
 * @param {string} spielerName eigener Name (nur Anzeige, wird nicht uebertragen)
 * @param {object} radioCb     Ton-Callbacks (onVerbunden/onGetrennt/onFehler/onAufgegeben)
 * @returns {boolean} false, wenn der Schluessel fehlt
 */
export function verbindeSpieler(rohCode, spielerName, radioCb = {}) {
  const c = String(rohCode || '').trim();
  if (!c) return false;
  _name = String(spielerName || '').trim() || 'Spieler';
  alsDienstAnmelden();
  starteRadioHoeren(c, radioCb);
  return true;
}

/** Den Radio-Ton zuhoeren. Nur als Teil der Spieler-Sitzung am Abenteuertisch. */
function starteRadioHoeren(rohCode, radioCb = {}) {
  const c = String(rohCode || '').trim();
  if (!c) return false;
  _rolle = 'spieler'; _code = c; _radioAn = false;
  const rc = (k) => { try { radioCb[k] && radioCb[k](); } catch { /* egal */ } };
  radio.starteHoeren(c, {
    onVerbunden: () => { _radioAn = true; ping(); rc('onVerbunden'); },
    onGetrennt: () => { _radioAn = false; ping(); rc('onGetrennt'); },
    onFehler: () => { _radioAn = false; ping(); rc('onFehler'); },
    onReconnectStart: () => { _radioAn = false; ping(); rc('onGetrennt'); },
    onReconnectErfolg: () => { _radioAn = true; ping(); rc('onVerbunden'); },
    // Aufgegeben eigens durchreichen: die Ansage soll den Ausweg (Strg R) nennen.
    onAufgegeben: () => { _radioAn = false; ping(); rc('onAufgegeben'); rc('onGetrennt'); },
  });
  return true;
}

// --- Meister -------------------------------------------------------------

/** Meister-Radio unter dem Sitzungscode senden. Gibt den Code zurueck. */
export function starteMeisterRadio(sendeStrom, radioCb = {}, radioOpts = {}) {
  _rolle = 'meister';
  _code = meisterCode();
  alsDienstAnmelden();
  const rc = { ...radioCb };
  const ob = radioCb.onBereit;
  rc.onBereit = () => { _radioAn = true; ping(); try { ob && ob(); } catch { /* egal */ } };
  radio.starteSenden(_code, sendeStrom, rc, radioOpts);
  return _code;
}

/** Nur das Senden beenden; die Sitzung selbst bleibt bestehen. */
export function stoppeMeisterRadio() { try { radio.stopp(); } catch { /* egal */ } _radioAn = false; ping(); }

// --- Trennen -------------------------------------------------------------

/** Die Verbindung beenden. */
export function trenne() {
  try { radio.stopp(); } catch { /* egal */ }
  _rolle = null; _code = null; _name = null; _radioAn = false;
  try { modul.dienstAbmelden('sitzung'); } catch { /* egal */ }
  ping();
}
