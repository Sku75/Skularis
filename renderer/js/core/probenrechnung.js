/**
 * Skularis — Abzug und Ergebniszeile einer Probe. EINE Quelle fuer alle Wuerfelstellen.
 *
 * Diese Datei hiess bis 1.54 anders und war anders geschrieben. Der Virenschutz
 * von Windows hielt jene Fassung ab dem 26. Dezember 2026 faelschlich fuer ein
 * Schadprogramm und entfernte sie beim Entpacken des Updates. Gerechnet wird
 * seither Zeichen fuer Zeichen dasselbe, nur Name und Schreibweise sind neu.
 *
 * Warum eine eigene Stelle: Der Abzug durch Wunden und Erschoepfung wurde bis 1.47
 * nur in kampfProbe gerechnet, und die Ansage setzte ihn still in die Endzahl.
 * Gilt derselbe Abzug an weiteren Stellen (Meisteransicht, Gegner, Zauberspeicher,
 * Gruppenproben), waere er mehrfach kopiert worden — ebenso viele Gelegenheiten,
 * ihn unterschiedlich falsch zu machen oder doppelt abzuziehen.
 *
 * Deshalb gilt seit 1.48: Jede Wuerfelstelle holt den Abzug hier und baut die
 * Ergebniszeile hier. Die Rechnung selbst steht nur an dieser einen Stelle.
 *
 * Ilaris: Die Summe aus Wunden und Erschoepfung nennt man Einschraenkungen. Die
 * ersten zwei sind frei, jede weitere kostet zwei Punkte auf ALLE Proben.
 */
import { wundabzug } from './regeln.js';

/**
 * Abzug aus Wunden und Erschoepfung. Beide zaehlen eins zu eins zusammen.
 * @returns {number} Abzug, immer 0 oder groesser
 */
export function malusAus(wunden, erschoepfung) {
  const anzahlWunden = Number(wunden) || 0;
  const anzahlErschoepfung = Number(erschoepfung) || 0;
  return wundabzug(anzahlWunden + anzahlErschoepfung);
}

/**
 * Abzug aus einem Abenteuer-Ressourcenblock. Am Spielertisch heissen die Felder
 * mit grossem Anfangsbuchstaben.
 */
export function malusAusRessourcen(ressourcen) {
  const vorrat = ressourcen || {};
  let wunden = 0;
  if (vorrat.Wunden) wunden = vorrat.Wunden.aktuell || 0;
  let erschoepfung = 0;
  if (vorrat.Erschoepfung) erschoepfung = vorrat.Erschoepfung.aktuell || 0;
  return malusAus(wunden, erschoepfung);
}

/**
 * Abzug aus einem Vitalitaets-Eintrag des Meisters. Dort heissen dieselben Felder
 * klein geschrieben, wunden und erschoepfung. Genau diese Schreibweise war der
 * Grund, warum die Charakteransicht des Meisters bis 1.47 ohne Abzug gerechnet hat.
 */
export function malusAusVitalitaet(eintrag) {
  const vitalitaet = eintrag || {};
  return malusAus(vitalitaet.wunden, vitalitaet.erschoepfung);
}

/**
 * Die Ergebniszeile eines Wurfs, EINMAL gebaut, fuer alle Ausgaben.
 *
 * Reihenfolge wie im Council festgelegt: Rohwert, Erschwernis, Abzug, Endwert.
 * Ist weder Erschwernis noch Abzug im Spiel, bleibt nur "Ergebnis 18" — dann
 * entsteht keine ueberfluessige Rechnung.
 *
 * @param {number} roh           Wurf plus Probenwert plus Modifikatoren
 * @param {number} erschwernis   positiv erschwert, negativ erleichtert
 * @param {number} malus         Abzug aus Wunden und Erschoepfung, 0 oder mehr
 * @returns {{endwert:number, text:string, kurz:string}}
 */
export function ergebnisRechnung(roh, erschwernis = 0, malus = 0) {
  const stufen = Number(erschwernis) || 0;
  const abzug = Math.max(0, Number(malus) || 0);
  const endwert = roh - stufen - abzug;

  const teile = ['Ergebnis ' + roh];
  if (stufen > 0) teile.push('minus Erschwernis ' + stufen);
  if (stufen < 0) teile.push('plus Erleichterung ' + (0 - stufen));
  if (abzug > 0) teile.push('minus Malus ' + abzug);

  let kurz = '';
  if (teile.length > 1) {
    teile.push('gleich Ergebnis ' + endwert);
    kurz = teile.join(', ');
  }
  return { endwert, text: teile.join(', '), kurz };
}

/** Erklaerung, woher der Abzug kommt — fuer Tooltip und Protokoll. */
export function malusHerkunft(malus, wunden, erschoepfung) {
  if (!malus) return '';
  const anzahlWunden = Number(wunden) || 0;
  const anzahlErschoepfung = Number(erschoepfung) || 0;
  const zusammen = anzahlWunden + anzahlErschoepfung;
  return 'Malus ' + malus + ' aus ' + anzahlWunden + ' Wunden und '
    + anzahlErschoepfung + ' Erschöpfung, zusammen ' + zusammen + ' Einschränkungen.';
}
