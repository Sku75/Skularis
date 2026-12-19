/**
 * Skularis — Würfelprotokoll des Meisters (rein örtlich, 1.52).
 *
 * Hier sammelt der Meistertisch die EIGENEN Würfe, auch die verdeckten aus der
 * Charakteransicht. Es geht nichts über das Netz: seit 1.52 überträgt Skularis
 * ausschließlich Ton. Die Würfe der Spieler kamen früher über den
 * PeerJS-Datenkanal; dieser Kanal ist abgeschaltet, weil er das Spiel mit
 * Verbindungsmeldungen störte und beim Wiederverbinden sein ganzes Protokoll
 * auf einmal nachschickte — mitten in die Tonübertragung hinein.
 *
 * Die Liste lebt nur, solange das Programm läuft. Sie ist ein Spickzettel für
 * den Abend, kein Archiv.
 */

const MAX = 200;

/** @type {{was: string, ergebnis: string, detail: string, zeit: number}[]} neueste vorn */
const _wuerfe = [];

/** Einen eigenen Wurf des Meisters festhalten. */
export function meisterWurf(rec) {
  if (!rec) return;
  _wuerfe.unshift({
    was: String(rec.was || ''),
    ergebnis: String(rec.ergebnis || ''),
    detail: String(rec.detail || ''),
    zeit: rec.zeit || Date.now(),
  });
  if (_wuerfe.length > MAX) _wuerfe.length = MAX;
}

/** Alle Würfe des Meisters, neueste zuerst. */
export function meisterWuerfe() { return _wuerfe; }

/** Der letzte Wurf oder null. */
export function letzterMeisterWurf() { return _wuerfe[0] || null; }

/** Das Protokoll leeren (Menüpunkt am Meistertisch). */
export function leeren() { _wuerfe.length = 0; }
