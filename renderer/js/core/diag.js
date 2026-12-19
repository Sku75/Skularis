/**
 * Skularis — stiller Diagnose-Mitschnitt.
 *
 * Schreibt Zeilen in <Portable>/skularis-diagnose.log (über den Hauptprozess).
 * Bewusst OHNE Ton und OHNE Ansage — die Diagnose darf das Spiel nie stören.
 * Seit 1.52 ruft NICHTS mehr diag() auf: der Datenkanal, dessen Reconnects hier
 * mitgeschnitten wurden, ist abgeschaltet. Die Funktion bleibt als Werkzeug
 * stehen, falls wieder etwas zu beobachten ist.
 */
export function diag(text) {
  try {
    const ipc = window.skularis && window.skularis.ipc;
    if (ipc && ipc.diagLog) ipc.diagLog(String(text));
  } catch { /* Diagnose darf nie stören */ }
}
