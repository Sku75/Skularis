/**
 * Skularis 0.1 — App-Bootstrap
 * Initialisiert die Bedienschicht und zeigt das Hauptmenü.
 */

import { on, emit } from './state.js';
import * as sounds from './sounds.js';
import * as sprache from './sprache.js';
import * as shortcuts from './shortcuts.js';
import * as reiterTasten from './ui/reiter-tasten.js';
import * as navigation from './navigation.js';
import * as einstellungen from './daten/einstellungen.js';
import * as screen from './ui/screen.js';
import * as reiterHub from './ui/reiter-hub.js';
import * as modul from './core/modul.js';
import * as startScreen from './screens/start.js';
import { hatInhalt } from './core/infotext.js';
import { knopfDialog } from './ui/dialog.js';
import { diag } from './core/diag.js';
import * as kurztasten from './meister/kurztasten.js';
// Die grossen Audio- und Netzmodule (audio-bereich, audio-player, radio) werden
// hier bewusst NICHT mehr beim Programmstart geladen — sie kommen erst mit ihrem
// Tisch (Performance). Die Anwendungslautstaerke laeuft ueber sounds.js, an dem
// sich Player und Radio beim eigenen Laden anmelden.

const ipc = window.skularis?.ipc;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  // Einstellungen + Sound
  await einstellungen.laden();
  await sounds.init();
  // Die Anwendungslautstaerke haelt sounds.js; Player und Radio melden sich beim
  // eigenen Laden dort an (kein Vorab-Laden der Audio-Module mehr noetig).
  sounds.playStart();
  await new Promise(r => setTimeout(r, 900));

  // Sprache
  await sprache.init();
  const spracheAn = await einstellungen.get('sprache_an');
  if (spracheAn === false) sprache.setAn(false);

  // Schriftgröße anwenden
  const fontOffset = (await einstellungen.get('schrift_offset')) || 0;
  document.documentElement.style.setProperty('--db-font-offset', `${fontOffset}px`);

  // Bedienschicht. Der Kurztasten-Handler wird VOR dem Shortcut-Manager
  // registriert, damit eine belegte Audio-Schnelltaste am Meistertisch Vorrang
  // vor einer globalen Standardbelegung hat (z. B. Strg+0).
  kurztasten.initHandler();
  shortcuts.init();
  navigation.init();
  screen.init(document.getElementById('app-content'));

  // Gespeicherte Tasten-Umbelegungen laden und anwenden (vor dem Registrieren).
  const tastenbelegung = (await einstellungen.get('tastenbelegung')) || {};
  // Migration 1.20: Die Sprachausgabe ist von Strg M (jetzt Manöver) auf Strg T
  // umgezogen. Ein alter Override, der noch auf Strg M zeigt, wird verworfen —
  // eine selbst gewaehlte andere Taste bleibt erhalten.
  if (String(tastenbelegung.sprache || '').toLowerCase().replace(/strg/g, 'ctrl').replace(/\s+/g, '') === 'ctrl+m') {
    delete tastenbelegung.sprache;
    einstellungen.setWert('tastenbelegung', { ...tastenbelegung });
  }
  shortcuts.setOverrides(tastenbelegung, (obj) => einstellungen.setWert('tastenbelegung', obj));
  // Reiter-Tasten der Tische (pro Tisch, mit Menünamen) — umbelegbar in den Optionen.
  const reiterBelegung = (await einstellungen.get('reiter_tasten')) || {};
  reiterTasten.setOverrides(reiterBelegung, (obj) => einstellungen.setWert('reiter_tasten', obj));
  // Audio-Schnelltasten (Strg und AltGr auf der oberen Zahlenreihe) — Belegung global, in den Optionen umbelegbar.
  const kurzBelegung = (await einstellungen.get('kurztasten_belegung')) || {};
  kurztasten.setOverrides(kurzBelegung, (obj) => einstellungen.setWert('kurztasten_belegung', obj));

  registriereShortcuts();
  initKopfzeile();
  registriereEscape();
  registriereFokusWaechter();
  registriereTabKopfzeile();
  registriereFokuswache();
  registriereAudioTaste();
  registriereAnwendungsLautstaerke();
  registriereQuit();

  // Keine eigene Fokus-Ansage mehr: NVDA liest fokussierte Elemente selbst einmal
  // vor. Jedes Element trägt dazu seinen vollständigen Namen (siehe
  // sprache.benenneFuerFokus). Eine zusätzliche Ansage käme sonst doppelt.

  // Hauptmenü zeigen
  screen.reset(startScreen.build());
  sichereStartfokus();
  sprache.sageStatus('Pfeiltasten hoch und runter zum Wählen, Eingabetaste öffnet, Escape zurück. Sound, Schrift und Tasten stellst du unter Optionen ein.');
}

// --- Fokus beim Start und nach jedem Fenster-Wechsel ---
//
// Windows aktiviert das Fenster, bevor der erste Bildschirm steht. In dieser
// Lücke hängt der Fokus am Dokument selbst: NVDA liest dann von ganz oben
// (Kopfzeile), und die Pfeiltasten bewegen nur noch den Lesecursor des
// Screenreaders, statt im Menü zu wandern. Darum wird der Fokus nach dem Aufbau
// mehrfach nachgesetzt und auch jedes Mal geprüft, wenn das Fenster aus dem
// Hintergrund zurückkommt. Nachgesetzt wird nur, wenn er wirklich draußen steht.

/** Fokus zurück in den Bildschirm holen, falls er dort gerade nicht steht. */
function fokusNachsetzen(ton = false) {
  if (document.querySelector('dialog[open]')) return;
  if (navigation.imPanel()) return;
  navigation.zurueckInsPanel(ton);
}

/** Startfokus in mehreren Anläufen sichern (Fenster kommt oft später nach vorn). */
function sichereStartfokus() {
  for (const ms of [200, 700, 1500]) setTimeout(() => fokusNachsetzen(false), ms);
}

function registriereFokusWaechter() {
  // Beim Zurueckholen des Fensters auch die Ansage-Regionen frisch einhaengen:
  // Chromium meldet die alten Knoten dem Screenreader danach mitunter nicht mehr,
  // und dann bleiben alle Ansagen stumm, die ohne Fokuswechsel kommen (Audio-Block,
  // Wurfergebnisse). Am Menue faellt das nicht auf, weil NVDA dort das fokussierte
  // Element selbst liest.
  const regionenFrisch = () => { try { sprache.regionenErneuern(); } catch { /* egal */ } };
  window.addEventListener('blur', () => diag('Fenster abgegeben (blur).'));
  window.addEventListener('focus', regionenFrisch);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) regionenFrisch(); });
  window.addEventListener('focus', () => setTimeout(() => {
    // Draußen? Zurückholen. Drinnen? Den Punkt einmal neu setzen, damit der
    // Screenreader beim Zurückkommen sagt, wo man steht — sonst liest er das
    // Fenster von oben vor. Echte Texteingaben bleiben unberührt, damit die
    // Schreibmarke nicht springt.
    if (!navigation.imPanel()) { fokusNachsetzen(false); return; }
    const el = document.activeElement;
    if (!el || istTextfeld(el)) return;
    if (document.querySelector('dialog[open]')) return;
    el.blur();
    el.focus();
  }, 60));
}

/**
 * Fokuswache: Der Fokus gehoert IMMER in den offenen Bildschirm (oder in einen
 * offenen Dialog). Landet er im Nichts — weil ein Element verschwand, ein
 * Bildschirm spaeter nachgeladen wurde oder ein Klick ins Leere ging —, liest
 * der Screenreader das Fenster von oben vor. Diese eine Stelle haelt die Regel
 * fuer ALLE Wege ein, statt sie an jedem Einzelfall nachzubessern.
 */
function registriereFokuswache() {
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (document.querySelector('dialog[open]')) return;
      const el = document.activeElement;
      // Der Parkplatz ist gewollt: dort wartet der Fokus waehrend eines
      // Neuaufbaus, der Bildschirm setzt ihn gleich selbst weiter.
      if (el && el.id === 'fokus-parkplatz') return;
      if (el && el !== document.body && el !== document.documentElement) return;
      if (navigation.imPanel()) return;
      if (navigation.zurueckInsPanel(false)) diag('Fokuswache: Fokus lag im Nichts, zurueck in den Bildschirm.');
    }, 150);
  });
}

// --- Tabulator im Hauptmenü: zwischen Menü und Kopfzeile wechseln ---
//
// Die Schalter der Kopfzeile sind für die Tastatur ausgeklammert (tabindex -1),
// damit der Tabulator die Pfeil-Menü-Welt in den Tischen nicht unterbricht. Im
// Hauptmenü ist dafür Platz: Dort führt der Tabulator in die Kopfzeile, geht
// Schalter für Schalter weiter und kehrt hinter dem letzten wieder ins Menü
// zurück. Umschalt und Tabulator laufen rückwärts. Pfeil hoch oder runter holt
// von jedem Punkt der Kopfzeile sofort zurück (siehe navigation.zurueckInsPanel).
const KOPF_PUNKTE = ['#btn-hauptmenue', '#btn-modulmenue', '#btn-zurueck', '#btn-info',
  '#volume-slider', '#btn-sprache-toggle', '#btn-font-plus', '#btn-font-minus'];

function kopfzeilenPunkte() {
  return KOPF_PUNKTE.map(s => document.querySelector(s)).filter(Boolean);
}

function registriereTabKopfzeile() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (screen.tiefe() > 1) return;          // nur im Hauptmenü
    const punkte = kopfzeilenPunkte();
    if (!punkte.length) return;
    e.preventDefault();
    const rueckwaerts = e.shiftKey;
    const idx = punkte.indexOf(document.activeElement);
    sounds.playNavigation();
    if (idx < 0) {
      // Aus dem Menü in die Kopfzeile: vorwärts der erste, rückwärts der letzte Schalter.
      (rueckwaerts ? punkte[punkte.length - 1] : punkte[0]).focus();
      return;
    }
    const naechster = punkte[idx + (rueckwaerts ? -1 : 1)];
    if (naechster) naechster.focus();
    else navigation.zurueckInsPanel(false);
  });
}

// --- Escape = zurück ---

/** Echtes Texteingabefeld? Dort loescht die Ruecktaste ein Zeichen, statt zurueck zu gehen. */
function istTextfeld(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(t);
  }
  return false;
}

function registriereEscape() {
  document.addEventListener('keydown', async (e) => {
    // Die Ruecktaste wirkt wie Escape (einen Schritt zurueck) — ausser in einem
    // echten Texteingabefeld, wo sie ein Zeichen loescht.
    const istZurueck = e.key === 'Escape' || e.key === 'Backspace';
    if (!istZurueck) return;
    if (e.key === 'Backspace' && istTextfeld(e.target)) return;
    // Offener Dialog? Dann Dialog-eigenes Escape wirken lassen. Das gilt auch
    // für die Rückfrage aus onBack — mehrfaches Escape verwirft also nichts.
    if (document.querySelector('dialog[open]')) return;
    // Kam das Escape aus einem Dialog (der sich soeben selbst geschlossen hat),
    // NICHT zusätzlich den darunterliegenden Bildschirm verlassen.
    if (e.target && e.target.closest && e.target.closest('dialog')) return;
    // Steht der Fokus außerhalb des Bildschirms (Kopfzeile oder Dokument), holt
    // Escape ihn zuerst dorthin zurück, ohne eine Ebene zu verlassen. Damit ist
    // Escape der verlässliche Weg zurück ins Menü, auch wenn der Screenreader
    // gerade oben in der Kopfzeile gelandet ist.
    if (!navigation.imPanel()) {
      e.preventDefault();
      if (navigation.zurueckInsPanel(true)) return;
    }
    // Kein Reconnect-Sonderfall mehr: seit 1.20 sind alle Verbindungen an ihren
    // Tisch gebunden — das Verlassen des Tisches stoppt auch jedes Wiederverbinden.
    e.preventDefault();
    if (!await screen.zurueck()) {
      if (screen.tiefe() <= 1) sprache.sage('Hauptmenü. Bereits oberste Ebene.');
    }
  });
}

// --- Strg und F12: Klaenge stoppen ---
//
// Das globale nackte F12 (Audio-Bereich von ueberall, auch ohne Abenteuer) ist
// seit 1.20 WEG: Zuhoeren gibt es nur noch am Abenteuertisch (dort ist Audio der
// feste F12-Reiter), Senden nur am Meistertisch. Im Hauptmenue tut F12 nichts.
// Strg und F12 (laufende Klaenge stoppen) bleibt erhalten; das Audio-Modul wird
// dafuer erst bei Bedarf geladen.
function registriereAudioTaste() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F12' || !e.ctrlKey || e.altKey || e.shiftKey) return;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    import('./meister/audio-bereich.js')
      .then(async (m) => {
        // Seit 1.31 dreistufig: 1 Vorhoeren, 2 gesendete Klaenge, 3 gemerkte
        // Stellen. Die ausgeloeste Stufe wird angesagt, damit der Meister hoert,
        // wie weit er schon aufgeraeumt hat. Das Radio bleibt immer verbunden.
        let stufe = 2;
        try { stufe = await m.panikStufe(); } catch { try { m.klaengeStoppen(); } catch { /* egal */ } }
        if (stufe === 1) sprache.sage('Stufe 1, Vorhören beendet.');
        else if (stufe === 3) sprache.sage('Stufe 3, gemerkte Stellen zurückgesetzt.');
        else sprache.sage('Stufe 2, Klänge gestoppt.');
      })
      .catch(() => { /* Modul nicht ladbar: nichts zu stoppen */ });
  }, true);
}

// --- Anwendungslautstaerke am Ziffernblock (global) ---
//
// Plus und Minus am Ziffernblock regeln UEBERALL die Anwendungslautstaerke: einen
// Master ueber alles, was der Nutzer hoert (Bedien-Toene, Player-Audio, Radio-
// Empfang). Damit stellt man schnell die eigene Hoerlautstaerke ein und die
// Balance zu Discord — OHNE das Verhaeltnis der Kanaele (Hintergrund/Abhoer) oder
// die Sende-Lautstaerke an die Spieler zu veraendern. Ohne Sprachansage; nur am
// Rand (0 oder 100, oder schon am Anschlag) ein Anschlagklang. Steht der Fokus auf
// einer Wert-Zeile (eigener Regler), bleibt deren Plus/Minus unangetastet.
function registriereAnwendungsLautstaerke() {
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'NumpadAdd' && e.code !== 'NumpadSubtract') return;
    if (e.altKey || e.shiftKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (istTextfeld(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('.ed-zeile')) return; // Wert-Zeile regelt selbst
    e.preventDefault();
    // Ohne Strg: 1er-Schritte. Mit Strg: 5er-Schritte (schneller lauter/leiser).
    const schritt = e.ctrlKey ? 5 : 1;
    const delta = (e.code === 'NumpadAdd' ? 1 : -1) * schritt;
    const alt = sounds.getAnwendungsLautstaerke();
    const v = Math.max(0, Math.min(100, alt + delta));
    // sounds haelt den Master und benachrichtigt Player und Radio ueber ihren
    // Anmelde-Hook — die Audio-Module muessen dafuer nicht geladen sein.
    sounds.setAnwendungsLautstaerke(v);
    if (ipc && ipc.configSchreiben) { try { ipc.configSchreiben('app_master_vol', v); } catch { /* egal */ } }
    if (v === alt || v === 0 || v === 100) sounds.playGrenze();
  }, true);
}

// --- Beenden ---

let _beendenLaeuft = false;

function registriereQuit() {
  // Menüpunkt "Skularis beenden": mit derselben Abfrage wie Strg+Q.
  on('app-beenden', async () => { if (await beendenAblauf()) beenden(); });

  // Fenster-Schließen (X): dieselbe Abfrage. Bricht der Nutzer ab, bleibt das
  // Fenster offen (Antwort false); sonst schließt der Hauptprozess.
  if (ipc && ipc.onVorSchliessen) {
    ipc.onVorSchliessen(async () => {
      const ok = await beendenAblauf();
      if (ipc.antworteSchliessen) ipc.antworteSchliessen(ok);
    });
  }
}

/**
 * Beenden-Ablauf mit Rückfrage: Ist ein Charakter im Editor oder ein Abenteuer
 * offen, wird gefragt und auf Wunsch gespeichert. Sonst wird ohne Nachfrage
 * beendet. Gibt true zurück, wenn wirklich beendet werden soll (der Aufrufer
 * beendet dann), false bei Abbruch. Speichert hier, quittet aber NICHT selbst.
 */
async function beendenAblauf() {
  if (_beendenLaeuft) return false;            // keine doppelte Abfrage
  // Ein offener Dialog hat Vorrang — nicht mittendrin die Beenden-Abfrage stapeln.
  if (document.querySelector('dialog[open]')) return false;
  _beendenLaeuft = true;
  try {
    let editorMod = null, stateMod = null;
    try { editorMod = await import('./editor/editor.js'); } catch { /* egal */ }
    try { stateMod = await import('./abenteuer/state.js'); } catch { /* egal */ }
    const editorAuf = !!(editorMod && editorMod.editorOffen && editorMod.editorOffen());
    const ab = stateMod && stateMod.getAbenteuer && stateMod.getAbenteuer();

    if (editorAuf) {
      const w = await knopfDialog({
        titel: 'Skularis beenden',
        frage: 'Du bearbeitest gerade einen Charakter.',
        knoepfe: [
          { label: 'Speichern und beenden', wert: 'speichern' },
          { label: 'Ohne Speichern beenden', wert: 'ohne' },
          { label: 'Abbrechen', wert: 'abbrechen' },
        ],
      });
      if (!w || w === 'abbrechen') return false;
      if (w === 'speichern') { try { await editorMod.speichere(); } catch { /* egal */ } }
      return true;
    }
    // An einem Tisch (Abenteuer- ODER Meistertisch) IMMER nachfragen — auch wenn
    // scheinbar nichts geaendert wurde. hubAktiv() ist wahr, solange ein Tisch-Hub
    // offen ist (auch in dessen Unterschirmen).
    if (ab || (reiterHub.hubAktiv && reiterHub.hubAktiv())) {
      const w = await knopfDialog({
        titel: 'Skularis beenden',
        frage: 'Du bist an einem Tisch. Skularis wirklich beenden?',
        knoepfe: [
          { label: 'Speichern und beenden', wert: 'speichern' },
          { label: 'Beenden ohne Speichern', wert: 'ohne' },
          { label: 'Abbrechen', wert: 'abbrechen' },
        ],
      });
      if (!w || w === 'abbrechen') return false;
      if (w === 'speichern') {
        try { if (stateMod && stateMod.speichere) await stateMod.speichere(); } catch { /* egal */ }
        try { const m = await import('./meister/state.js'); if (m && m.speichere) await m.speichere(); } catch { /* egal */ }
      }
      return true;
    }
    // Nichts offen (Hauptmenue): ohne Nachfrage beenden.
    return true;
  } finally {
    _beendenLaeuft = false;
  }
}

function beenden() {
  // Derselbe Aufraeumweg wie beim Tischverlassen: alle registrierten Dienste
  // (Radio, Timer, Audio) sauber stoppen, dann schliessen.
  try { modul.verlasseModul(); } catch { /* egal */ }
  sounds.playSchliessen();
  sprache.sage('Skularis wird beendet.');
  setTimeout(() => {
    if (ipc && ipc.antworteSchliessen) ipc.antworteSchliessen(true);
  }, 250);
}

// --- Shortcuts (nur global sinnvolle) ---

/** Sprachausgabe umschalten (Strg T, umbelegbar). Die Aus-Ansage nennt den
 *  Rueckweg und laeuft direkt ueber die aria-live-Region, damit NVDA sie auch
 *  nach dem internen Stummschalten noch vorliest. */
export function sprachausgabeUmschalten() {
  const neu = !sprache.istAn();
  sprache.setAn(neu);
  sounds.playClick();
  const st = document.getElementById('sprache-status-text');
  if (st) st.textContent = neu ? 'Sprache an' : 'Sprache aus';
  if (neu) sprache.sage('Sprachausgabe aktiviert.');
  else {
    // sageImmer laeuft trotz abgeschalteter Sprachausgabe und benutzt denselben
    // abgesicherten Weg wie jede andere Ansage (mit Notbremse, falls der
    // Bildaufbau steht). Vorher stand hier ein eigenes requestAnimationFrame,
    // das bei verdecktem Fenster nie feuerte.
    const taste = shortcuts.comboText('sprache') || 'Strg T';
    sprache.sageImmer(`Sprachausgabe deaktiviert. ${taste} schaltet wieder ein.`);
  }
}

/** Software-Sound-Lautstaerke (Bedien-Toene) verstellen — auch per Taste. */
export function soundLautstaerke(delta) {
  const alt = sounds.getVolume();
  const v = Math.max(0, Math.min(100, alt + delta));
  sounds.setVolume(v);
  const slider = document.getElementById('volume-slider');
  const anzeige = document.getElementById('volume-display');
  if (slider) slider.value = v;
  if (anzeige) anzeige.textContent = String(v);
  if (v === alt || v === 0 || v === 100) sounds.playGrenze();
  else sprache.sage(`Lautstärke ${v}.`);
}

function registriereShortcuts() {
  // Sprachausgabe: seit 1.20 auf Strg T (T wie Ton) — Strg M gehoert jetzt den
  // Manoevern am Abenteuertisch.
  shortcuts.registriere('Ctrl+T', sprachausgabeUmschalten, 'Sprachausgabe ein/aus', 'sprache');

  // Schriftgröße auf Strg und Bild-hoch/Bild-runter — damit Strg und Plus/Minus
  // am Ziffernblock frei sind für die Lautstärke (5er-Schritte).
  shortcuts.registriere('Ctrl+PageUp', () => schriftAendern(1), 'Schrift vergrößern', 'schrift_plus');
  shortcuts.registriere('Ctrl+PageDown', () => schriftAendern(-1), 'Schrift verkleinern', 'schrift_minus');
  shortcuts.registriere('Ctrl+0', () => schriftReset(), 'Schrift zurücksetzen', 'schrift_reset');

  // Bedien-Ton-Lautstaerke (die Funktion der Kopfzeilen-Box) als umbelegbare
  // Tasten, seit die Box nur noch mit der Maus bedienbar ist.
  shortcuts.registriere('Ctrl+Shift+PageUp', () => soundLautstaerke(5), 'Lautstärke erhöhen', 'lautstaerke_plus');
  shortcuts.registriere('Ctrl+Shift+PageDown', () => soundLautstaerke(-5), 'Lautstärke verringern', 'lautstaerke_minus');

  // Strg und Pos1: von ueberall im Tisch-Hub zurueck zum Hauptmenue des Tisches
  // (oberster Eintrag mit Fokus). Pos1 allein bleibt "im Menue ganz nach oben".
  shortcuts.registriere('Ctrl+Home', () => { if (reiterHub.hubAktiv()) reiterHub.zumHubTop(); }, 'Zum Hauptmenü des Tisches', 'zum_hauptmenue');

  // Strg und Q: Skularis beenden. Ist ein Charakter oder ein Abenteuer offen,
  // wird vorher gefragt und auf Wunsch gespeichert.
  shortcuts.registriere('Ctrl+Q', async () => { if (await beendenAblauf()) beenden(); }, 'Skularis beenden', 'beenden');

  registriereTischKuerzel();

  // Shift halten und Pfeil: Tooltip. Strg und I oder Doppelklick: Info-Fenster.
  // Beides steuert das Info-Fenster auf der rechten Bildschirmhälfte
  // (ui/infofenster.js). Registriert wird das direkt über keydown/keyup, weil
  // der Shortcut-Manager nur auf Drücken hört, nicht auf Loslassen.
  registriereInfoFenster();
}

// --- Tischgebundene Kuerzel (nur mit offenem Tisch wirksam) ---------------
//
// Die Wuerfel-Familie des Abenteuertisches (Strg K, P, Z, M, W, A) springt in
// den Reiter 1 (Meine Initiative-Phase) und oeffnet dort direkt das Ziel-Menue
// mit dem Fokus oben — Escape fuehrt danach wie gewohnt eine Ebene zurueck.
// Ausserhalb des Tisches existieren diese Tasten nicht (Modul-Registry).
function registriereTischKuerzel() {
  const oeffneInPhase = (lade) => async () => {
    if (document.querySelector('dialog[open]')) return;
    if (!reiterHub.aktiviereReiter(1, { frisch: true })) return;
    try {
      const scr = await lade();
      if (scr) screen.push(scr);
    } catch (e) { console.error('Tisch-Kuerzel:', e); }
  };

  shortcuts.registriere('Ctrl+K', oeffneInPhase(async () => {
    const m = await import('./abenteuer/live-spiel.js');
    return m.kampfwerteScreen();
  }), 'Kampf (Kämpfen-Menü)', 'ab_kampf', { modul: 'abenteuer' });

  shortcuts.registriere('Ctrl+P', oeffneInPhase(async () => {
    const m = await import('./abenteuer/kampf-menues.js');
    return m.profanScreen();
  }), 'Profane Fertigkeiten und Talente', 'ab_profan', { modul: 'abenteuer' });

  shortcuts.registriere('Ctrl+Z', oeffneInPhase(async () => {
    const [km, st, db] = await Promise.all([
      import('./abenteuer/kampf-menues.js'),
      import('./abenteuer/state.js'),
      import('./core/db-laden.js'),
    ]);
    const a = st.getAbenteuer();
    if (!a || !km.zauberVorhanden(a.charakter, db.getDb())) { sprache.sage('Keine Zauber bekannt.'); return null; }
    return km.zauberScreen();
  }), 'Zauber und Rituale', 'ab_zauber', { modul: 'abenteuer' });

  shortcuts.registriere('Ctrl+M', oeffneInPhase(async () => {
    const m = await import('./abenteuer/kampf-menues.js');
    return m.manoeverScreen();
  }), 'Manöver', 'ab_manoever', { modul: 'abenteuer' });

  shortcuts.registriere('Ctrl+W', oeffneInPhase(async () => {
    const m = await import('./abenteuer/live-spiel.js');
    return m.schnellwuerfeScreen();
  }), 'Schnellwürfe', 'ab_schnellwuerfe', { modul: 'abenteuer' });

  shortcuts.registriere('Ctrl+A', oeffneInPhase(async () => {
    const m = await import('./abenteuer/kampf-menues.js');
    return m.attributsprobenScreen();
  }), 'Attributsproben', 'ab_attribute', { modul: 'abenteuer' });

  // Strg R am Abenteuertisch: die Tonverbindung kurz trennen und mit dem
  // gemerkten Schluessel neu aufbauen (2-Sekunden-Sperre im Audio-Modul).
  shortcuts.registriere('Ctrl+R', async () => {
    if (document.querySelector('dialog[open]')) return;
    try { const m = await import('./meister/audio-bereich.js'); m.radioErneuern(); }
    catch (e) { console.error('Reconnect:', e); }
  }, 'Reconnect (Verbindung erneuern)', 'ab_reconnect', { modul: 'abenteuer' });

  // Strg B ist seit 1.52 frei: die Post ruht, es gibt nichts mehr abzurufen.

  // Strg R am Meistertisch: Senden starten oder erneuern (gleicher Schluessel,
  // die Hoerer verbinden sich neu).
  shortcuts.registriere('Ctrl+R', async () => {
    if (document.querySelector('dialog[open]')) return;
    try { const m = await import('./meister/audio-bereich.js'); m.sendenErneuern(); }
    catch (e) { console.error('Senden erneuern:', e); }
  }, 'Senden starten oder erneuern', 'me_senden_erneuern', { modul: 'meister' });

}

/** Titel eines fokussierten Eintrags für die Fensterüberschrift. */
function eintragTitel(el) {
  if (!el) return 'Eintrag';
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  // Zusammengesetzte Zeilen (Wertzeile mit Plus- und Minus-Knopf) tragen ihren
  // sauberen Vorlesetext in data-sr-label. Ohne ihn stand im Fenstertitel der
  // reine Textinhalt samt der beiden Knopf-Zeichen, also "−Mut: 12+" (1.51).
  const zeile = (el.closest && el.closest('.db-row')) || el;
  return norm(zeile.getAttribute && zeile.getAttribute('data-sr-label'))
    || norm(el.querySelector && el.querySelector('.db-menu__label')?.textContent)
    || norm(el.getAttribute && el.getAttribute('aria-label'))
    || norm((el.textContent || '').split('\n')[0])
    || 'Eintrag';
}

// Das Info-Fenster wird verzoegert geladen und modulweit gehalten, damit es
// sowohl das Kuerzel (Strg I) als auch der i-Schalter in der Kopfzeile bedienen
// koennen.
let infofenster = null;

/**
 * Info-Fenster zum fokussierten Eintrag EIN- und AUSSCHALTEN (Strg I und der
 * i-Schalter oben). Ist es offen, schliesst der zweite Druck es wieder.
 */
// Soll der Begleiter laufen? Beim Betreten eines Moduls an, per Strg und I aus.
// Die Entscheidung gilt bis zum Programmende, nicht nur fuer einen Bildschirm.
let _begleiterAn = false;

/**
 * Den dauerhaften Begleiter rechts einschalten. Wird beim Betreten von
 * Charaktereditor, Abenteuertisch und Meistertisch gerufen. Hat der Nutzer ihn
 * mit Strg und I weggeschaltet, bleibt er weg.
 */
export function begleiterStarten() {
  _begleiterAn = true;
  begleiterNachziehen();
}

/** Begleiter ausschalten (Modulwechsel ins Hauptmenue, Strg und I). */
export function begleiterBeenden() {
  _begleiterAn = false;
  if (infofenster && infofenster.imBegleiter()) infofenster.schliesse();
}

/**
 * Den Begleiter auf den gerade fokussierten Eintrag nachziehen.
 *
 * Bis 1.47 blieb bei einer Zeile ohne Inhalt der ALTE Stand stehen. Wer von
 * einem Zauber zum naechsten ging, las dann weiter die Werte des vorigen — der
 * Fehler, der als "das Fenster wechselt nicht mit" gemeldet wurde. Ab 1.48 zieht
 * das Fenster IMMER nach: der Titel nennt stets die Zeile, zu der der Inhalt
 * gehoert, und hat die Zeile nichts zu erklaeren, steht das auch so da.
 */
async function begleiterNachziehen() {
  if (!_begleiterAn || !infofenster) return;
  if (infofenster.istOffen() && !infofenster.imBegleiter()) return; // Info oder Tooltip hat Vorrang
  const el = document.activeElement;
  if (!el || (el.closest && el.closest('.ii-overlay'))) return;
  const detail = await detailBaustein(el);
  // Verzoegert geladene Infos (die Pakete der gefuehrten Erstellung lesen erst
  // ihre Datei) kommen spaeter zurueck. Ist der Fokus inzwischen weitergewandert,
  // gehoert dieser Text nicht mehr ins Fenster: sonst stand dort der Text der
  // VORIGEN Zeile und blieb stehen, weil fuer die neue Zeile kein Fokuswechsel
  // mehr folgt (1.51). Die sichtbare Leiste hatte diese Pruefung immer.
  if (document.activeElement !== el) return;
  const titel = eintragTitel(el);
  infofenster.oeffneBegleiter(titel, hatInhalt(detail) ? detail : null);
}

export async function infoFensterUmschalten() {
  if (!infofenster) return;
  // Der dauerhafte Begleiter laesst sich mit derselben Taste wegschalten.
  if (infofenster.imBegleiter()) { begleiterBeenden(); sprache.sage('Info-Fenster aus.'); return; }
  if (infofenster.istOffen()) { infofenster.schliesse(); sprache.sage('Info-Fenster geschlossen.'); return; }
  const el = document.activeElement;
  const detail = await detailBaustein(el);
  if (!hatInhalt(detail)) { sprache.sage('Keine weiteren Informationen.'); return; }
  infofenster.oeffneInfo(eintragTitel(el), detail);
}

function registriereInfoFenster() {
  import('./ui/infofenster.js').then(m => { infofenster = m; begleiterNachziehen(); });

  // Der Begleiter folgt dem Fokus: Wer sich durch ein Menue bewegt, sieht rechts
  // immer die Erklaerung zum aktuellen Eintrag. Verzoegert, damit schnelles
  // Durchblaettern nicht bei jedem Schritt neu aufbaut.
  let _nachziehTimer = null;
  document.addEventListener('focusin', () => {
    if (!_begleiterAn) return;
    clearTimeout(_nachziehTimer);
    _nachziehTimer = setTimeout(() => begleiterNachziehen(), 120);
  });

  // Wertzeilen (Plus und Minus) aendern ihren Inhalt OHNE Fokuswechsel und melden
  // das mit 'detail-refresh'. Bis 1.50 hoerte nur die untere Detailleiste darauf;
  // seit sie weg ist, zieht das Fenster hier selbst nach (1.51) — sonst stuende
  // darin weiter der Text zum alten Wert.
  document.addEventListener('detail-refresh', () => {
    if (!_begleiterAn) return;
    clearTimeout(_nachziehTimer);
    _nachziehTimer = setTimeout(() => begleiterNachziehen(), 120);
  });

  // Tooltip: Shift gehalten und Pfeil. Läuft in der Erfassungsphase, damit die
  // Pfeil-Navigation im Panel diese Kombination nicht auch verarbeitet.
  document.addEventListener('keydown', async (e) => {
    if (!infofenster) return;
    if (!e.shiftKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (document.querySelector('dialog[open]')) return;
    // Nur im ausdrücklich geöffneten Info-Modus steuert das Fenster selbst. Der
    // dauerhafte Begleiter lässt sich dagegen vorlesen — vorher stieg der
    // Handler hier aus, und Shift mit Pfeil tat gar nichts mehr.
    if (infofenster.istOffen() && !infofenster.imTooltip() && !infofenster.imBegleiter()) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.repeat) return; // Halten der Pfeiltaste nicht durchlaufen lassen

    // Begleiter läuft: im bereits angezeigten Inhalt lesen bzw. springen.
    if (infofenster.imBegleiter()) {
      if (e.ctrlKey) infofenster.begleiterUeberschrift(e.key === 'ArrowDown' ? 1 : -1);
      else infofenster.begleiterLesen(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }

    if (!infofenster.imTooltip()) {
      // Öffnen: erste Zeile lesen. Mit Strg zusätzlich zur ersten Überschrift.
      // Ohne Inhalt geht der Tooltip gar nicht auf.
      const el = document.activeElement;
      const detail = await detailBaustein(el);
      if (!hatInhalt(detail)) { sprache.sage('Keine weiteren Informationen.'); return; }
      infofenster.oeffneTooltip(eintragTitel(el), detail);
      if (e.ctrlKey) infofenster.zurUeberschrift(1);
      return;
    }
    // Bereits offen: navigieren.
    if (e.ctrlKey) infofenster.zurUeberschrift(e.key === 'ArrowDown' ? 1 : -1);
    else infofenster.weiter(e.key === 'ArrowDown' ? 1 : -1);
  }, true);

  // Shift losgelassen: Tooltip schließt sich.
  document.addEventListener('keyup', (e) => {
    if (!infofenster) return;
    if (e.key === 'Shift' && infofenster.imTooltip()) infofenster.schliesseTooltip();
  }, true);

  // Strg und I: Info-Fenster ein und aus (seit 1.22 ein Umschalter, damit der
  // i-Schalter in der Kopfzeile dasselbe tut).
  shortcuts.registriere('Ctrl+I', () => infoFensterUmschalten(), 'Info-Fenster ein und aus', 'info');

  // Der Doppelklick öffnete früher das Info-Fenster. Seit 1.47 löst er die Zeile
  // aus, und das Info-Fenster läuft ohnehin dauerhaft rechts mit — der alte Weg
  // ist damit überflüssig und würde sich mit dem Auslösen in die Quere kommen.
  registriereZeilenKlick();
}

// --- Einfacher Klick wählt, Doppelklick löst aus -------------------------
//
// Vorher löste schon der erste Klick auf einen Zauber oder eine Aktion den Wurf
// aus. Jetzt setzt ein einzelner Klick nur den Rahmen auf die Zeile; das
// Info-Fenster rechts zieht über den Fokus nach. Erst Doppelklick oder die
// Eingabetaste lösen aus. Damit verhält sich die Maus wie die Pfeiltasten.
//
// Abgegrenzt wird über e.detail: Ein echter Einzelklick der Maus hat 1, der
// Doppelklick 2, und ein per Tastatur ausgelöster Klick (Eingabetaste, auch
// element.click() aus der Pfeil-Navigation) hat 0 — Enter bleibt also unberührt.
// Ab 1.48 auch .ed-zeile (die Wertzeilen mit Plus und Minus) und .ed-ueberschrift
// (die Abschnitts-Zeilen im Editor, Wunsch c). Die Plus- und Minus-Schalter in
// einer Wertzeile sind Schalter INNERHALB der Zeile und behalten ihren
// Einzelklick — das regelt die Abfrage auf button weiter unten.
const ZEILEN_WAHL = '.db-menu__item, .ed-aktion, .ed-zeile, .ed-ueberschrift';

function registriereZeilenKlick() {
  document.addEventListener('click', (e) => {
    if (e.detail !== 1) return;                       // 0 = Tastatur, 2 = Doppelklick
    const zeile = e.target.closest(ZEILEN_WAHL);
    if (!zeile) return;
    // Schalter in Dialogen und im Info-Fenster wirken sofort.
    if (zeile.closest('dialog') || zeile.closest('.ii-overlay')) return;
    // Ein eigener Schalter INNERHALB der Zeile (Abspielen, Schleife, Vorhören,
    // Stop in der Audio-Liste) behält seinen Einzelklick.
    const direkt = e.target.closest('button, [role="button"], input, select, a');
    if (direkt && direkt !== zeile) return;
    e.preventDefault();
    e.stopPropagation();
    if (document.activeElement !== zeile) {
      sprache.benenneFuerFokus(zeile);
      zeile.focus();
      sounds.playNavigation();
    }
  }, true);
}

/**
 * Vollinfo eines fokussierten Elements ermitteln, als String oder als
 * strukturierte Zeilenliste. Verzögert geladene (Funktions-)Details werden
 * aufgelöst und gecacht.
 */
async function detailBaustein(el) {
  if (!el) return null;
  const d0 = el.__detail;
  if (d0 === undefined) return null;
  // Ein Detail als FUNKTION wird jedes Mal neu gebaut. Genau deshalb ist es eine
  // Funktion: Der letzte Wurf, der aktuelle Geldstand, die Wunden aendern sich
  // im Spiel. Ein Zwischenspeicher hat hier bis 1.47 den Stand des ersten
  // Aufrufs festgehalten. Nur feste Texte werden gemerkt.
  if (typeof d0 === 'function') {
    try { return (await d0()) || null; } catch { return null; }
  }
  if (el.__detailCache !== undefined) return el.__detailCache;
  el.__detailCache = d0 || null;
  return el.__detailCache;
}

async function schriftAendern(delta) {
  const aktuell = (await einstellungen.get('schrift_offset')) || 0;
  const neu = Math.max(-4, Math.min(8, aktuell + delta));
  einstellungen.setWert('schrift_offset', neu);
  document.documentElement.style.setProperty('--db-font-offset', `${neu}px`);
  sounds.playClick();
  sprache.sage(`Schriftgröße ${neu >= 0 ? '+' : ''}${neu}`);
}

function schriftReset() {
  einstellungen.setWert('schrift_offset', 0);
  document.documentElement.style.setProperty('--db-font-offset', '0px');
  sounds.playClick();
  sprache.sage('Schriftgröße zurückgesetzt.');
}

// --- Kopfzeile (Barrierefreiheits-Box) ---

/**
 * Die Hoehe der Titelleiste als CSS-Marke fuehren (1.51). Das Info-Fenster
 * rechts beginnt damit genau UNTER der Leiste, statt ihre rechte Haelfte
 * (Lautstaerke, Sprache an, A plus und minus) zu ueberdecken. Die Leiste waechst
 * mit der Schriftgroesse, deshalb wird die Hoehe beobachtet und nicht geraten.
 */
function fuehreKopfHoehe() {
  const kopf = document.querySelector('.db-header');
  if (!kopf) return;
  const setze = () => {
    const h = Math.round(kopf.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--db-kopf-hoehe', `${h}px`);
  };
  setze();
  if (typeof ResizeObserver === 'function') {
    try { new ResizeObserver(setze).observe(kopf); } catch { /* ohne Beobachter weiter */ }
  }
  window.addEventListener('resize', setze);
}

function initKopfzeile() {
  fuehreKopfHoehe();
  const volumeSlider = document.getElementById('volume-slider');
  const volumeDisplay = document.getElementById('volume-display');
  const btnSprache = document.getElementById('btn-sprache-toggle');
  const btnFontPlus = document.getElementById('btn-font-plus');
  const btnFontMinus = document.getElementById('btn-font-minus');

  if (volumeSlider) {
    volumeSlider.value = sounds.getVolume();
    if (volumeDisplay) volumeDisplay.textContent = String(sounds.getVolume());
    volumeSlider.addEventListener('input', () => {
      const v = parseInt(volumeSlider.value, 10);
      sounds.setVolume(v);
      if (volumeDisplay) volumeDisplay.textContent = String(v);
    });
  }

  if (btnSprache) btnSprache.addEventListener('click', () => sprachausgabeUmschalten());

  if (btnFontPlus) btnFontPlus.addEventListener('click', () => schriftAendern(1));
  if (btnFontMinus) btnFontMinus.addEventListener('click', () => schriftAendern(-1));

  // Navigations-Schalter oben links (nur Maus, kein Tastatur-Fokus; Blinde
  // nutzen die Tasten): H zum Hauptmenue, M zum Menue des offenen Moduls,
  // Pfeil eine Ebene zurueck, i schaltet das Info-Fenster um.
  const btnHaupt = document.getElementById('btn-hauptmenue');
  const btnModul = document.getElementById('btn-modulmenue');
  const btnZurueck = document.getElementById('btn-zurueck');
  const btnInfo = document.getElementById('btn-info');

  // H: Es gibt nur zwei Zustaende — Hauptmenue oder ein Modul mit geladenem
  // Inhalt. H fuehrt ins Hauptmenue, schliesst also einen offenen Tisch bzw.
  // Charakter. Deshalb laeuft ZUERST dieselbe Abfrage wie bei Escape
  // (Speichern und schliessen / ohne Speichern / Abbrechen); bei Abbrechen
  // bleibt alles offen. Danach ist nichts mehr im Hintergrund geladen.
  if (btnHaupt) {
    btnHaupt.addEventListener('click', async () => {
      sounds.playClick();
      if (!await reiterHub.verlasseAktivenMitAbfrage()) return; // abgebrochen
      await screen.zumHauptmenue();
    });
  }

  // M: zum Menue des offenen Moduls (wie Strg Pos1).
  if (btnModul) {
    btnModul.addEventListener('click', () => {
      sounds.playClick();
      if (reiterHub.hubAktiv()) reiterHub.zumHubTop();
      else sprache.sage('Kein Tisch geladen. Das Modul-Menue gibt es nur im Charakter-Editor, am Abenteuertisch und am Meistertisch.');
    });
  }

  if (btnZurueck) btnZurueck.addEventListener('click', () => { sounds.playClick(); screen.zurueck(); });
  if (btnInfo) btnInfo.addEventListener('click', () => { sounds.playClick(); infoFensterUmschalten(); });
}
