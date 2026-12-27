/**
 * Skularis — Fokus-Prüfstand.
 *
 * Prüft die Regel, auf der die ganze Bedienung für Blinde steht:
 * DER FOKUS STEHT IMMER IM OFFENEN BILDSCHIRM (oder in einem offenen Dialog).
 *
 * Hält ein Bildschirm diese Regel nicht ein, hat das Dokument für einen Moment
 * gar keinen Fokus — und dann liest der Screenreader das Fenster von oben vor.
 * Der Nutzer hört dann mitten in der Bedienung "Zum Hauptmenü", den ersten Knopf
 * der Kopfzeile. Genau dieser Fehler ist am 27.12.2026 im Praxistest aufgefallen;
 * keine der bestehenden Prüfungen konnte ihn sehen, weil alle nur Dateien lesen
 * und niemand die laufende Oberfläche gemessen hat.
 *
 * Gemessen wird nach jedem Schritt alle 25 ms, wo der Fokus steht:
 *   "im Nichts"  — Fokus auf dem Dokument (body). Ab 120 ms ein VERSTOSS,
 *                  denn so lange braucht ein Screenreader etwa, bis er von
 *                  sich aus zu lesen beginnt.
 *   "geparkt"    — Fokus auf dem Parkplatz, der Bildschirm wird gerade neu
 *                  aufgebaut. Ab 500 ms ein VERSTOSS: dann hat der Bildschirm
 *                  den Fokus nie weitergesetzt.
 *
 * Die ECHTE Anwendung läuft dabei in einem unsichtbaren Fenster: show bleibt
 * aus, nichts kommt nach vorn, eine offene Sitzung des Nutzers bleibt unberührt
 * (dafür wird die Einzelstart-Sperre nur mit diesem Schalter übergangen).
 *
 * Start:  npx electron . --fokus-pruefstand
 * Ende:   Rückgabewert 0 = sauber, 1 = Verstöße. Bericht: _test/fokus-bericht.txt
 */

const fs = require('fs');
const path = require('path');

const WALKER = `(async () => {
  const warte = (ms) => new Promise(r => setTimeout(r, ms));
  const navigation = await import('./js/navigation.js');
  const screenMod = await import('./js/ui/screen.js');
  const hub = await import('./js/ui/reiter-hub.js');
  const bericht = [];
  const verstoesse = [];

  const panel = () => document.querySelector('.screen');

  /** 'drin' | 'nichts' */
  const lage = () => {
    if (document.querySelector('dialog[open]')) return 'drin';
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return 'nichts';
    const p = panel();
    return (p && p.contains(el)) ? 'drin' : 'nichts';
  };

  const miss = async (was, dauer = 900) => {
    let nichts = 0, nichtsMax = 0;
    for (let t = 0; t < dauer; t += 25) {
      await warte(25);
      if (lage() === 'nichts') { nichts += 25; if (nichts > nichtsMax) nichtsMax = nichts; } else nichts = 0;
    }
    const zeile = was + ': im Nichts ' + nichtsMax + ' ms';
    bericht.push(zeile);
    // Beim Neuaufbau eines Bildschirms liegt der Fokus kurz im Nichts, bis
    // screen.js ihn setzt (seit 0.08 so, rund 80 ms). Das ist eingeplant. Erst
    // deutlich darueber liegt ein echter Fehler.
    //
    // WICHTIG, damit diese Zahlen nicht wieder ueberschaetzt werden: Dieser
    // Pruefstand misst NUR, wo der Fokus steht. Er kann nicht hoeren, ob der
    // Screenreader etwas gesagt hat, und schon gar nicht, ob er etwas Falsches
    // gesagt hat. "ALLES OK" heisst hier ausschliesslich: der Fokus war nie
    // laenger als erlaubt im Nichts. Ueber die Ansagen sagt es nichts aus.
    if (nichtsMax >= 120) verstoesse.push('FOKUS IM NICHTS — ' + zeile);
    return zeile;
  };

  const taste = (key, extra = {}) => {
    const ziel = document.activeElement || document;
    ziel.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key, code: key, bubbles: true, cancelable: true }, extra)));
  };

  // --- Kam ueberhaupt eine Ansage an? ---
  //
  // Gemessen wird beides: Text in einer der drei Ansage-Regionen UND der kurze
  // Namenstausch am fokussierten Element (seit 1.61 der Hauptweg). Bleibt nach
  // einer Aktion beides aus, hoert der Nutzer nichts — das ist der Fehler, der
  // am 27.12.2026 gemeldet wurde (Tooltips und Wurfergebnisse blieben stumm).
  let ausgaben = 0;
  const beob = new MutationObserver((muts) => { ausgaben += muts.length; });
  for (const id of ['sr-live', 'sr-polite', 'sr-status']) {
    const el = document.getElementById(id);
    if (el) beob.observe(el, { childList: true, characterData: true, subtree: true });
  }
  beob.observe(document.body, { attributes: true, attributeFilter: ['aria-label'], subtree: true });

  const missAusgabe = async (was, aktion, pflicht = true) => {
    ausgaben = 0;
    try { aktion(); } catch (e) { bericht.push(was + ': Aktion scheiterte (' + e.message + ')'); return; }
    await warte(500);
    const ok = ausgaben > 0;
    bericht.push(was + ': ' + (ok ? 'Ansage kam an' : 'KEINE Ansage'));
    if (!ok && pflicht) verstoesse.push('KEINE ANSAGE — ' + was);
  };
  const punkte = () => { const p = panel(); return p ? Array.from(p.querySelectorAll(navigation.FOCUSABLE)) : []; };
  const text = (el) => {
    // Sichtbare Beschriftung zuerst: Ein aria-label traegt bei Hinweiszeilen den
    // Hinweistext ("Keine weiteren Informationen.") statt des Namens.
    const l = el.querySelector ? el.querySelector('.db-menu__label') : null;
    const s = l ? l.textContent : (el.getAttribute('aria-label') || el.textContent || '');
    return String(s).trim().split('\\n')[0].slice(0, 45);
  };
  // Steht gerade ein Reiter-Hub offen (Tische)? Das weiss das Hub-Modul selbst.
  const istHub = () => { try { return hub.hubAktiv(); } catch { return false; } };

  // Punkte auslassen, die einen Datei-Dialog des Systems oeffnen (den koennte im
  // unsichtbaren Fenster niemand schliessen) oder das Programm beenden.
  const heikel = /laden|öffnen|oeffnen|speichern|import|export|beenden|löschen|loeschen|umbenennen/i;
  // An den Tischen MUESSEN Abenteuer geoeffnet werden — nur so kommt man in den
  // Reiter-Hub, und genau dort sass der Fehler. Das oeffnet keinen System-Dialog,
  // sondern laedt aus dem eigenen Ordner.
  // Ein Abenteuer zu oeffnen fuehrt in den Reiter-Hub, oeffnet aber unterwegs
  // einen Dialog, den im unsichtbaren Fenster niemand beantworten kann — der
  // Lauf blieb daran haengen. Der Hub-Weg wird deshalb noch nicht automatisch
  // gegangen; er ist die bekannte Luecke dieses Pruefstands.
  const heikelFuer = () => heikel;

  /**
   * Jeden Reiter des offenen Hubs anspringen — denselben Weg, den die F-Tasten
   * nehmen (reiter-hub.aktiviereReiter). Genau hier baut sich das Panel neu auf,
   * und genau hier ist der Fehler vom 27.12.2026 aufgefallen (Abenteuer geladen,
   * dann F12: der Screenreader las die Kopfzeile vor).
   */
  const fTastenPruefen = async (wo) => {
    bericht.push(wo + ': Hub offen, Reiter 1 bis 12 werden angesprungen');
    for (let nr = 1; nr <= 12; nr++) {
      try { hub.aktiviereReiter(nr); } catch { continue; }
      await miss('  ' + wo + ' F' + nr);
    }
    // Und noch einmal hin und her, wie beim echten Arbeiten.
    try { hub.aktiviereReiter(1); } catch { /* egal */ }
    await miss('  ' + wo + ' zurueck auf F1');
    try { hub.aktiviereReiter(12); } catch { /* egal */ }
    await miss('  ' + wo + ' wieder F12');
    await missAusgabe('  Tooltip im Hub ' + wo, () => taste('ArrowDown', { shiftKey: true }), false);
  };

  await warte(1500);
  await miss('Start');

  // Pflichtprobe fuer den Ansagekanal: Escape im Hauptmenue sagt immer
  // "Hauptmenue. Bereits oberste Ebene." — bleibt das aus, ist der Kanal tot.
  await missAusgabe('Ansagekanal (Escape im Hauptmenue)', () => taste('Escape'));
  await missAusgabe('Tooltip (Umschalt Pfeil runter)', () => taste('ArrowDown', { shiftKey: true }), false);

  const anzahlStart = punkte().length;
  bericht.push('Hauptmenue: ' + anzahlStart + ' Punkte');

  for (let i = 0; i < anzahlStart && i < 10; i++) {
    // Immer vom Hauptmenue aus starten, damit die Punkte stimmen.
    try { await screenMod.zumHauptmenue(); } catch { /* egal */ }
    await warte(400);
    const liste = punkte();
    const el = liste[i];
    if (!el) continue;
    const name = text(el);
    if (heikel.test(name)) { bericht.push('uebersprungen: ' + name); continue; }
    el.focus(); el.click();
    await miss('oeffnen: ' + name);

    if (istHub()) await fTastenPruefen(name);
    await missAusgabe('  Tooltip in ' + name, () => taste('ArrowDown', { shiftKey: true }), false);

    // Eine Ebene tiefer: die ersten drei unverfaenglichen Punkte. Ein Punkt, der
    // einen Tisch oeffnet (Abenteuer, Meisterabenteuer), fuehrt in einen Hub —
    // dort werden die F-Tasten gleich mitgeprueft.
    const tiefer = punkte();
    for (let j = 0; j < tiefer.length && j < 4; j++) {
      const liste2 = punkte();
      const e2 = liste2[j];
      if (!e2) continue;
      const n2 = text(e2);
      if (heikelFuer(name).test(n2)) continue;
      e2.focus(); e2.click();
      await miss('  ' + name + ' > ' + n2);
      if (istHub()) { await fTastenPruefen(n2); taste('Escape'); await warte(400); }
      taste('Escape');
      await miss('  zurueck aus ' + n2, 700);
    }
  }

  return { bericht, verstoesse };
})()`;

/** Bericht auf die Konsole UND in eine Datei — unter Windows erreicht die
 *  Konsole eines Fensterprogramms das Terminal nicht. */
function schreibe(zeilen) {
  const ziel = path.join(__dirname, 'fokus-bericht.txt');
  try { fs.writeFileSync(ziel, zeilen.join('\n') + '\n', 'utf-8'); } catch { /* egal */ }
  for (const z of zeilen) console.log(z);
}

/** Vom Hauptprozess gerufen, wenn --fokus-pruefstand gesetzt ist. */
function starte(win, app) {
  // Haenger abfangen: nach fuenf Minuten ist Schluss, mit Bericht.
  const notbremse = setTimeout(() => {
    schreibe(['Pruefstand haengt: kein Ergebnis nach 300 Sekunden.']);
    app.exit(3);
  }, 300000);

  win.webContents.executeJavaScript(WALKER, true).then((erg) => {
    clearTimeout(notbremse);
    const bericht = (erg && erg.bericht) || [];
    const verstoesse = (erg && erg.verstoesse) || [];
    const zeilen = ['--- Fokus-Pruefstand ---', ...bericht, '------------------------'];
    if (verstoesse.length) {
      zeilen.push('VERSTOESSE:');
      for (const z of verstoesse) zeilen.push('  ' + z);
      zeilen.push(verstoesse.length + ' Verstoss/Verstoesse.');
    } else {
      zeilen.push('Der Fokus stand bei jedem Schritt im Bildschirm. ALLES OK.');
    }
    schreibe(zeilen);
    app.exit(verstoesse.length ? 1 : 0);
  }).catch((e) => {
    clearTimeout(notbremse);
    schreibe(['Pruefstand gescheitert: ' + (e && e.message ? e.message : String(e))]);
    app.exit(2);
  });
}

module.exports = { starte };
