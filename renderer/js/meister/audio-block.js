/**
 * Skularis — Modul Audio-Block (Meistertisch, im Audio-Bereich F12).
 *
 * Drei Spuren, die gleichzeitig laufen: Musik, Background, SFX. Jede Spur ist
 * eine GEORDNETE Liste von Audiodateien; im Spiel waehlt der Meister darin mit
 * dem Nummernblock und startet sie, ohne ein Menue zu oeffnen.
 *
 * Diese Datei ist Stufe 1: Datenmodell und Menues (Liste bauen, sortieren,
 * loeschen). Der Ton, die Tasten des Nummernblocks, die Lautstaerke je Titel,
 * das Mischschema und die Setups kommen in den Stufen 2 bis 4 dazu.
 *
 * Warum ein eigenes Modul neben den Schnelltasten: Die Schnelltasten binden je
 * einen Klang an je eine Taste — damit ist bei 24 Klaengen Schluss. Der Block
 * bindet die TASTE an eine Spur und laeuft in der Liste, deshalb sind beliebig
 * viele Klaenge in einem Abenteuer moeglich. Beide Wege laufen parallel und
 * mischen sich; die Schnelltasten bleiben unveraendert.
 *
 * Die Zusammenstellung gehoert zum geoeffneten Meisterabenteuer
 * (getMeister().audioBlock) und wird mit ihm gespeichert.
 */

import * as screen from '../ui/screen.js';
import * as sprache from '../sprache.js';
import * as sounds from '../sounds.js';
import { menuScreen } from '../ui/menu-screen.js';
import { jaNeinDialog, textDialog } from '../ui/dialog.js';
import { aktiverBereich } from '../ui/reiter-hub.js';
import * as player from './audio-player.js';
import { getMeister, speichere } from './state.js';
import { diag } from '../core/diag.js';
import * as navigation from '../navigation.js';

const ipc = window.skularis?.ipc;

// Die drei Spuren. Die Reihenfolge ist zugleich die Spaltenfolge auf dem
// Nummernblock (Spalte 1 Musik, Spalte 2 Background, Spalte 3 SFX).
export const SPUREN = [
  { key: 'musik', nr: 1, name: 'Musik', praefix: 'M', schleifeStd: false },
  { key: 'background', nr: 2, name: 'Background', praefix: 'B', schleifeStd: true },
  { key: 'sfx', nr: 3, name: 'SFX', praefix: 'S', schleifeStd: false },
];

/** Beschreibung einer Spur anhand ihres Schluessels. */
export function spurInfo(key) {
  return SPUREN.find(s => s.key === key) || SPUREN[0];
}

/** Anzeigename einer Spur, wie er angesagt wird ("Spur 1 Musik"). */
export function spurTitel(key) {
  const s = spurInfo(key);
  return `Spur ${s.nr} ${s.name}`;
}

// --- Datenmodell ---------------------------------------------------------
//
// {
//   spuren: {
//     musik:      { titel: [ { name, pfad, lautstaerke } ], index: 0, schleife: true },
//     background: { ... },
//     sfx:        { ... }
//   },
//   mischung: 'standard'
// }
//
// lautstaerke ist die Prozentzahl DIESES Titels in DIESER Zusammenstellung
// (Standard 100). index ist der gerade gewaehlte Titel der Spur. Die
// Pause-Stelle lebt nur zur Laufzeit und wird bewusst nicht gespeichert.

function leereSpur(s) {
  return { titel: [], index: 0, schleife: s.schleifeStd };
}

/**
 * Den Block des offenen Meisterabenteuers holen. Fehlt er (aelteres Abenteuer),
 * wird er beim ersten Zugriff angelegt — ohne zu speichern, damit das blosse
 * Oeffnen eines Menues keine Datei anfasst.
 */
export function block() {
  const a = getMeister();
  if (!a) return null;
  if (!a.audioBlock || typeof a.audioBlock !== 'object') a.audioBlock = { spuren: {}, mischung: 'standard' };
  const b = a.audioBlock;
  if (!b.spuren || typeof b.spuren !== 'object') b.spuren = {};
  for (const s of SPUREN) {
    const vorhanden = b.spuren[s.key];
    if (!vorhanden || !Array.isArray(vorhanden.titel)) b.spuren[s.key] = leereSpur(s);
    else {
      if (typeof vorhanden.index !== 'number') vorhanden.index = 0;
      if (typeof vorhanden.schleife !== 'boolean') vorhanden.schleife = s.schleifeStd;
    }
  }
  if (!MISCHUNGEN[b.mischung]) b.mischung = 'standard';
  // Bis 1.57 lief die Musik ab Werk in der Schleife. Das war falsch gewaehlt:
  // Ein Stueck soll ausklingen und die Spur dann stehen. Vorhandene Abenteuer
  // werden einmalig umgestellt; wer die Schleife will, schaltet sie mit dem
  // Komma wieder an, und diese Entscheidung bleibt dann erhalten.
  if (!b.schleifeUmgestellt) {
    b.schleifeUmgestellt = true;
    b.spuren.musik.schleife = false;
  }
  return b;
}

/** Eine einzelne Spur (oder null, wenn kein Meisterabenteuer offen ist). */
export function spur(key) {
  const b = block();
  return b ? b.spuren[key] : null;
}

/** Gibt es ueberhaupt etwas im Block? (Stufe 2 fragt das, bevor sie Tasten abfaengt.) */
export function hatInhalt() {
  const b = block();
  if (!b) return false;
  return SPUREN.some(s => (b.spuren[s.key].titel || []).length > 0);
}

function sichere() { try { speichere(); } catch { /* Nebenspeichern, Fehler egal */ } }

/**
 * Ansage des Blocks. Geht ueber den Fokus, nicht ueber die Live-Region: Der
 * Mitschnitt vom 27.12.2026 hat gezeigt, dass die Region nach Programmwechseln
 * stumm bleibt, obwohl der Text nachweislich darin steht. Siehe
 * sprache.sageAmFokus.
 */
function melde(text) { sprache.sageAmFokus(text); }

/** Nummer eines Titels, wie sie angesagt wird: M1, B3, S12. */
export function nummer(key, i) {
  return `${spurInfo(key).praefix}${i + 1}`;
}

/**
 * Beschriftung eines Titels in der Liste. Die Lautstaerke steht NUR dabei, wenn
 * sie von hundert abweicht — so bleibt die Ansage beim schnellen Durchrollen
 * kurz (Wunsch des Nutzers vom 26.12.).
 */
export function titelLabel(key, i) {
  const sp = spur(key);
  const t = sp && sp.titel[i];
  if (!t) return nummer(key, i);
  const lv = (typeof t.lautstaerke === 'number') ? t.lautstaerke : 100;
  const kopf = nummer(key, i);
  // Viele Dateinamen trangen die Nummer schon selbst ("B01 Feuer in der Jurte").
  // Dann wurde sie doppelt angesagt ("B1 B01 Feuer in der Jurte"). Beginnt der
  // Name mit DERSELBEN Nummer, auch mit fuehrender Null, bleibt er allein stehen.
  const eigene = String(t.name || '').match(/^([A-Za-z]?)0*(\d+)[\s.,:;_-]*/);
  const info = spurInfo(key);
  const passt = eigene
    && Number(eigene[2]) === (i + 1)
    && (eigene[1] === '' || eigene[1].toUpperCase() === info.praefix);
  const text = passt ? String(t.name).trim() : `${kopf} ${t.name}`;
  return lv === 100 ? text : `${text}, ${lv}`;
}

// --- Liste bearbeiten ----------------------------------------------------

/** Eine Datei unten an eine Spur anhaengen. Gibt die neue Nummer zurueck. */
export function fuegeHinzu(key, datei) {
  const sp = spur(key);
  if (!sp || !datei || !datei.pfad) return null;
  sp.titel.push({ name: datei.name, pfad: datei.pfad, lautstaerke: 100 });
  sichere();
  return nummer(key, sp.titel.length - 1);
}

/**
 * Einen Titel um eine Stelle verschieben. richtung -1 ist nach oben, +1 nach
 * unten. Die AUSWAHL der Spur wandert mit, damit der Meister nach dem Sortieren
 * weiter auf demselben Titel steht.
 */
export function verschiebe(key, i, richtung) {
  const sp = spur(key);
  if (!sp) return false;
  const j = i + richtung;
  if (j < 0 || j >= sp.titel.length) return false;
  const merk = sp.titel[i];
  sp.titel[i] = sp.titel[j];
  sp.titel[j] = merk;
  if (sp.index === i) sp.index = j;
  else if (sp.index === j) sp.index = i;
  // Ein laufender Titel laeuft weiter, muss aber seine neue Stelle in der Liste
  // kennen — sonst zeigt die gemerkte Pause spaeter auf den falschen Eintrag.
  const s = laufenderSlot(key);
  if (s) {
    if (s.index === i) s.index = j;
    else if (s.index === j) s.index = i;
  }
  sichere();
  return true;
}

/**
 * Einen Titel entfernen. Die Auswahl rutscht auf den davorliegenden Titel, damit
 * sie nie ins Leere zeigt. (Laeuft der Titel gerade, blendet ihn Stufe 2 vorher
 * aus; hier gibt es noch keinen Ton.)
 */
export function entferne(key, i) {
  const sp = spur(key);
  if (!sp || !sp.titel[i]) return false;
  stoppeWennBetroffen(key, i);
  sp.titel.splice(i, 1);
  if (sp.index >= sp.titel.length) sp.index = Math.max(0, sp.titel.length - 1);
  else if (sp.index > i) sp.index -= 1;
  sichere();
  return true;
}

/** Die Schleife einer Spur umschalten. Gibt den neuen Zustand zurueck. */
export function schleifeUmschalten(key) {
  const sp = spur(key);
  if (!sp) return false;
  sp.schleife = !sp.schleife;
  sichere();
  return sp.schleife;
}

/** Alle drei Spuren leeren. Was gerade laeuft, wird vorher ausgeblendet. */
export function alleLeeren() {
  const b = block();
  if (!b) return;
  stoppeAlles();
  for (const s of SPUREN) b.spuren[s.key] = leereSpur(s);
  b.mischung = 'standard';
  sichere();
}

// --- Menues --------------------------------------------------------------

/** Das Hauptmenue des Moduls (haengt im Audio-Bereich unter den Schnelltasten). */
export function audioBlockScreen() {
  const obj = {
    title: 'Audio-Block',
    build() {
      const b = block();
      if (!b) {
        return menuScreen({
          title: this.title,
          subtitle: 'Kein Meisterabenteuer geladen. Escape zurück.',
          items: [],
          filter: false,
        }).build();
      }
      const items = SPUREN.map(s => {
        const sp = b.spuren[s.key];
        const anzahl = sp.titel.length;
        const stand = anzahl === 0 ? 'leer' : (anzahl === 1 ? '1 Titel' : `${anzahl} Titel`);
        return {
          label: `${spurTitel(s.key)}, ${stand}`,
          hint: `Titel hinzufügen und sortieren. Schleife ${sp.schleife ? 'an' : 'aus'}.`,
          detail: `Die Titel dieser Spur, in der Reihenfolge, in der du sie mit dem Nummernblock `
            + `durchläufst. Die Nummern beginnen mit ${s.praefix}. Im Spiel liegt die Spur auf der `
            + `${s.nr}. Spalte des Nummernblocks: ${s.nr + 6} ein Titel hoch, ${s.nr + 3} ein Titel runter, `
            + `${s.nr} Play und Pause. Schleife steht gerade ${sp.schleife ? 'an' : 'aus'}.`,
          onSelect: () => screen.push(spurScreen(s.key)),
        };
      });
      items.push({
        label: 'Alles leeren',
        hint: 'alle drei Spuren zurücksetzen, nach Rückfrage',
        onSelect: async () => {
          if (!await jaNeinDialog({ titel: 'Alles leeren', frage: 'Alle drei Spuren des Audio-Blocks leeren?' })) return;
          alleLeeren();
          screen.refresh();
          sprache.sage('Alle Spuren geleert.');
        },
      });
      items.push({
        label: 'Setup speichern',
        hint: 'Zusammenstellungen ablegen und wieder laden',
        detail: 'Legt die drei Spurlisten samt Lautstärken unter einem Namen ab. Setups gelten '
          + 'für alle Meisterabenteuer, du kannst eine Zusammenstellung also in jeder Runde laden.',
        onSelect: () => screen.push(setupScreen()),
      });
      items.push({
        label: 'Die Tasten des Audio-Blocks',
        hint: 'nur zum Nachlesen',
        detail: 'Der Nummernblock bildet ein Raster aus drei Spalten, eine je Spur. '
          + 'Obere Reihe 7, 8, 9: ein Titel hoch. Mittlere Reihe 4, 5, 6: ein Titel runter. '
          + 'Untere Reihe 1, 2, 3: Play und Pause. Spalte 1 ist Musik, Spalte 2 Background, '
          + 'Spalte 3 SFX. Schrägstrich macht leiser, Stern lauter, in Fünferschritten, immer '
          + 'für die Spur, die du zuletzt angefasst hast. Die 0 schaltet das Mischschema um: '
          + 'Musik Front nimmt Background um 70 Prozent zurück, ein zweiter Druck stellt '
          + 'Standard wieder her. Das Komma schaltet die Schleife der zuletzt angefassten Spur. '
          + 'Wichtig: NumLock muss an sein, der Nummernblock muss also Zahlen schreiben. Ist er '
          + 'aus, gehören dieselben Tasten der Menü-Navigation und dem Screenreader, und der '
          + 'Block rührt sie nicht an. Die Schnelltasten mit Strg laufen unabhängig weiter und '
          + 'mischen sich dazu.',
        onSelect: () => sprache.sage('Zum Nachlesen im Info-Fenster rechts, mit Strg und I oder Umschalt und Pfeil runter.'),
      });
      return menuScreen({
        title: this.title,
        subtitle: 'Drei Spuren, die gleichzeitig laufen. Gespielt wird mit dem Nummernblock. Escape zurück.',
        items,
        filter: false,
      }).build();
    },
  };
  return obj;
}

/** Eine Spur: oben Hinzu, darunter der Schleifen-Schalter, darunter die Titel. */
function spurScreen(key) {
  const obj = {
    title: spurTitel(key),
    build() {
      const sp = spur(key);
      const items = [];
      if (!sp) {
        return menuScreen({ title: this.title, subtitle: 'Kein Meisterabenteuer geladen.', items: [], filter: false }).build();
      }
      items.push({
        label: 'Hinzu',
        hint: 'Audiodateien auswählen und unten anhängen',
        detail: 'Öffnet deine Audio-Ordner. Die Eingabetaste auf einer Datei hängt sie unten an '
          + 'die Liste an und bleibt im Ordner stehen, so dass du mehrere Titel hintereinander '
          + 'wählen kannst. Ganz oben steht zusätzlich der Punkt, der den ganzen Ordner anhängt.',
        onSelect: () => oeffneAuswahl(key, obj),
      });
      items.push({
        label: `Schleife: ${sp.schleife ? 'an' : 'aus'}`,
        hint: sp.schleife ? 'der Titel beginnt nach dem Auslaufen von vorn' : 'die Spur hält am Ende von selbst an',
        detail: 'Steht die Schleife an, beginnt der Titel nach dem Auslaufen wieder von vorn. '
          + 'Steht sie aus, hält die Spur am Ende an, und der nächste Druck auf Play startet den '
          + 'gewählten Titel von vorn. Im Spiel schaltest du das mit dem Komma um, für die Spur, '
          + 'die du zuletzt angefasst hast.',
        onSelect: () => {
          const an = schleifeUmschalten(key);
          screen.refresh();
          sprache.sage(`Schleife ${an ? 'an' : 'aus'}, ${spurInfo(key).name}.`);
        },
      });
      sp.titel.forEach((t, i) => {
        items.push({
          label: titelLabel(key, i),
          hint: 'verschieben oder löschen',
          detail: `${t.name}. Nummer ${nummer(key, i)} von ${sp.titel.length}. `
            + `Lautstärke ${typeof t.lautstaerke === 'number' ? t.lautstaerke : 100} Prozent.`,
          onSelect: () => screen.push(titelScreen(key, i)),
        });
      });
      return menuScreen({
        title: this.title,
        subtitle: sp.titel.length ? 'Escape zurück.' : 'Noch keine Titel. Oben mit Hinzu auswählen. Escape zurück.',
        items,
      }).build();
    },
  };
  return obj;
}

/** Untermenue eines Titels: nach oben, nach unten, loeschen. */
function titelScreen(key, i) {
  const obj = {
    title: titelLabel(key, i),
    build() {
      const sp = spur(key);
      const t = sp && sp.titel[i];
      if (!t) {
        return menuScreen({ title: this.title, subtitle: 'Dieser Titel ist nicht mehr da.', items: [], filter: false }).build();
      }
      const items = [
        {
          label: 'Nach oben',
          hint: 'tauscht mit dem Titel darüber',
          onSelect: () => {
            if (verschiebe(key, i, -1)) { screen.pop(); sprache.sage(`Nach oben, jetzt ${nummer(key, i - 1)}.`); }
            else sprache.sage('Schon ganz oben.');
          },
        },
        {
          label: 'Nach unten',
          hint: 'tauscht mit dem Titel darunter',
          onSelect: () => {
            if (verschiebe(key, i, 1)) { screen.pop(); sprache.sage(`Nach unten, jetzt ${nummer(key, i + 1)}.`); }
            else sprache.sage('Schon ganz unten.');
          },
        },
        {
          label: 'Löschen',
          hint: 'nimmt den Titel aus dieser Spur, nach Rückfrage',
          onSelect: async () => {
            if (!await jaNeinDialog({ titel: 'Löschen', frage: `${t.name} aus ${spurTitel(key)} entfernen?` })) return;
            entferne(key, i);
            screen.pop();
            sprache.sage('Gelöscht.');
          },
        },
      ];
      return menuScreen({ title: this.title, subtitle: 'Escape zurück.', items, filter: false }).build();
    },
  };
  return obj;
}

// --- Dateiauswahl --------------------------------------------------------
//
// Laeuft ueber dieselben Wurzeln wie die Bibliothek: den Ordner Audio-Dateien
// im Meister-Ordner und, falls eingerichtet, den eigenen Audio-Ordner des
// Nutzers. Enter auf einer Datei haengt sie an und BLEIBT stehen, damit sich
// eine Musikliste in einem Durchgang bauen laesst.

async function oeffneAuswahl(key, zurueckZu) {
  let wurzeln = null;
  try { wurzeln = await ipc.audioWurzeln(); } catch { wurzeln = null; }
  if (!wurzeln || !wurzeln.audioDaten) { sprache.sage('Der Audio-Ordner wurde nicht gefunden.'); return; }
  screen.push(ordnerScreen(wurzeln.audioDaten, 'Audio-Dateien', key, zurueckZu, wurzeln.meineAudios));
}

function ordnerScreen(pfad, titel, key, zurueckZu, meineAudios) {
  const obj = {
    title: titel,
    _inhalt: null,
    async lade() {
      try { obj._inhalt = await ipc.audioInhalt(pfad); }
      catch { obj._inhalt = { ordner: [], dateien: [] }; }
      screen.refresh();
    },
    build() {
      const inhalt = obj._inhalt || { ordner: [], dateien: [] };
      const items = [];
      if (inhalt.dateien.length > 0) {
        items.push({
          label: 'Diesen Ordner komplett hinzufügen',
          hint: `alle ${inhalt.dateien.length} Dateien dieses Ordners anhängen`,
          detail: 'Hängt die Dateien dieses Ordners in der angezeigten Reihenfolge unten an die '
            + 'Spur an. Unterordner bleiben außen vor.',
          onSelect: () => {
            let letzte = null;
            for (const d of inhalt.dateien) letzte = fuegeHinzu(key, d);
            sprache.sage(`${inhalt.dateien.length} Titel hinzugefügt, bis ${letzte}.`);
          },
        });
      }
      for (const o of inhalt.ordner) {
        items.push({
          label: `${o.name} (Ordner)`,
          hint: 'Ordner öffnen',
          onSelect: () => screen.push(ordnerScreen(o.pfad, o.name, key, zurueckZu)),
        });
      }
      if (meineAudios) {
        items.push({
          label: 'Meine Audios (Ordner)',
          hint: 'dein eigener Audio-Ordner',
          onSelect: () => screen.push(ordnerScreen(meineAudios, 'Meine Audios', key, zurueckZu)),
        });
      }
      for (const d of inhalt.dateien) {
        items.push({
          label: d.name,
          hint: 'an die Spur anhängen',
          onSelect: () => {
            const nr = fuegeHinzu(key, d);
            sprache.sage(nr ? `Hinzugefügt, ${nr}.` : 'Konnte nicht hinzugefügt werden.');
          },
        });
      }
      if (!items.length) {
        return menuScreen({
          title: this.title,
          subtitle: 'Dieser Ordner ist leer. Escape zurück.',
          items: [],
          filter: false,
        }).build();
      }
      return menuScreen({
        title: this.title,
        subtitle: `Eingabetaste hängt an ${spurTitel(key)} an und bleibt stehen. Escape zurück.`,
        items,
      }).build();
    },
    onShow() { if (obj._inhalt === null) obj.lade(); },
  };
  return obj;
}

// --- Tonmaschine ---------------------------------------------------------
//
// Musik und Background laufen als DATENSTROM ueber ein Audio-Element, das sich
// an den gemeinsamen Mix haengt (player.mixAnschluss). Damit gehen sie wie alles
// andere in den Sendestrom ans Radio, und Pause, Stelle im Titel und Schleife
// kommen vom Element selbst. Der sonst uebliche Weg dekodiert die ganze Datei in
// den Arbeitsspeicher — fuenf Minuten Stereo sind rund hundert Megabyte, und der
// Block soll durch lange Musiklisten laufen. Das waere der falsche Weg.
//
// SFX laeuft dagegen ueber den bewaehrten dekodierten Puffer (Kanal 'blockSfx'):
// Effekte sind kurz, muessen sofort anspringen und werden oft wiederholt, also
// nuetzt dort der Zwischenspeicher.

// Blendzeiten in Sekunden, je Spur drei Werte:
//   ein   Einblenden, wenn vorher nichts lief
//   aus   Ausblenden ohne Nachfolger (Stopp, Pause, Panik)
//   ueber Ueberblenden, wenn ein anderer Titel DERSELBEN Spur gestartet wird
// Musik blendet auf Wunsch des Nutzers ueber 6 Sekunden aus und ebenso lang in
// den neuen Titel hinueber (Stand 1.64; vorher 9,6 Sekunden aus und beim
// Titelwechsel ein harter Schnitt ohne jede Blende).
const FADES = {
  musik: { ein: 4.8, aus: 6.0, ueber: 6.0 },
  background: { ein: 4.8, aus: 4.8, ueber: 4.8 },
};
const FADE_WEITER = 1.2;   // Fortsetzen nach einer Pause: kurz, man kennt die Stelle ja
const SFX_FADE_MAX = 1.0;  // Deckel fuer das dynamische Einblenden von SFX
const SFX_FADE_AUS = 0.25; // Abbrechen eines Effekts
const PANIK_FADE = 0.4;    // Alles stoppen: schnell, aber ohne Knacken

// Laufende Datenstroeme je Spur: { el, quelle, gain, url, index, name, pfad,
// status: 'laeuft' | 'pause', pos, halt }
const _slots = { musik: null, background: null };

/** Der laufende oder pausierte Datenstrom einer Spur (oder null). SFX hat keinen,
 *  er laeuft ueber den Puffer-Kanal des Players. */
function laufenderSlot(key) { return _slots[key] || null; }

// Stroeme, die gerade ausklingen. Waehrend einer Ueberblendung laufen auf einer
// Spur kurz ZWEI Titel: der neue steht in _slots, der alte haengt hier und geht
// herunter. Ohne diese Liste wuerde "Alles stoppen" den ausklingenden Titel nicht
// erwischen, und er waere nach dem Panikknopf noch sekundenlang zu hoeren.
let _ausklang = [];

/** Einen abgehaengten Strom herunterblenden und danach wegraeumen. */
function ausblendenUndRaeumen(s, dauer) {
  if (!s) return;
  // Ein noch offener Halt-Auftrag (vom Pausieren) gilt nicht mehr.
  if (s.halt) { clearTimeout(s.halt); s.halt = null; }
  _ausklang.push(s);
  rampe(s.gain.gain, 0, dauer);
  const weg = () => {
    _ausklang = _ausklang.filter((x) => x !== s);
    raeumeSlot(s);
  };
  s.halt = setTimeout(weg, Math.round(dauer * 1000) + 150);
}

/** Alle ausklingenden Stroeme sofort kurz abwuergen (Panikknopf, Setup laden). */
function ausklangKuerzen(dauer = 0.2) {
  for (const s of _ausklang.slice()) {
    if (s.halt) { clearTimeout(s.halt); s.halt = null; }
    rampe(s.gain.gain, 0, dauer);
    setTimeout(() => {
      _ausklang = _ausklang.filter((x) => x !== s);
      raeumeSlot(s);
    }, Math.round(dauer * 1000) + 120);
  }
}

// Die zuletzt angefasste Spur. Daran haengen Lautstaerke, Schleife und die
// Ansage — angefasst heisst gestartet ODER in der Liste bewegt.
let _letzteSpur = 'musik';
// Fuer welche Spur der Lautstaerke-Name zuletzt angesagt wurde. Beim ersten
// Druck nach einem Wechsel kommt "Musik 75", danach nur noch die Zahl.
let _pegelAngesagtFuer = null;

function beruehre(key) {
  if (_letzteSpur !== key) { _letzteSpur = key; _pegelAngesagtFuer = null; }
}

/** Verzoegertes Speichern: Auswahl und Lautstaerke aendern sich im Spiel
 *  schnell hintereinander, und jedes Speichern schreibt die ganze
 *  Abenteuer-Datei. Deshalb erst Ruhe abwarten. */
let _sichernTimer = null;
function sichereSpaeter() {
  if (_sichernTimer) clearTimeout(_sichernTimer);
  _sichernTimer = setTimeout(() => { _sichernTimer = null; sichere(); }, 1500);
}

// Mischschemata: Je Schema steht hier, wie stark die Spuren gedaempft werden.
// 1 heisst volle Lautstaerke des Titels, 0.4 heisst 40 Prozent davon. Die Effekte
// (sfx) stehen bewusst in keinem Schema: Ein Effekt soll immer voll durchkommen,
// er ist ja der Akzent. Taste 0 schaltet der Reihe nach durch MISCH_FOLGE.
//
// Ein weiteres Schema ist eine Zeile hier und ein Eintrag in MISCH_FOLGE — sonst
// nichts, weil effPegel() die Zahlen nachschlaegt statt sie abzufragen.
const MISCHUNGEN = {
  standard:   { name: 'Standard',    musik: 1,   background: 1   },
  musikFront: { name: 'Musik Front', musik: 1,   background: 0.3 },
  musikLeise: { name: 'Musik leise', musik: 0.4, background: 1   },
};

// Reihenfolge der Taste 0, vom Nutzer so festgelegt: aus Standard zuerst nach
// Musik Front, dann Musik leise, dann zurueck auf Standard.
const MISCH_FOLGE = ['standard', 'musikFront', 'musikLeise'];

/** Das Mischschema des geoeffneten Abenteuers, notfalls Standard. */
function mischung() {
  const b = block();
  const m = b && b.mischung;
  return MISCHUNGEN[m] ? m : 'standard';
}

/** Wirksame Lautstaerke eines Titels: sein eigener Wert mal der Daempfung, die
 *  das Mischschema fuer SEINE Spur vorsieht. */
function effPegel(key, t) {
  const roh = (t && typeof t.lautstaerke === 'number') ? t.lautstaerke : 100;
  const m = MISCHUNGEN[mischung()];
  const daempfung = (typeof m[key] === 'number') ? m[key] : 1;
  return Math.max(0.0001, (roh / 100) * daempfung);
}

/** Weiche Rampe auf einem eigenen Gain-Knoten (der Player haelt seine eigene). */
function rampe(param, ziel, dauer) {
  const { ctx } = player.mixAnschluss();
  const t = ctx.currentTime;
  try {
    param.cancelScheduledValues(t);
    param.setValueAtTime(Math.max(0.0001, param.value), t);
    if (ziel <= 0.0001) param.exponentialRampToValueAtTime(0.0001, t + dauer);
    else param.linearRampToValueAtTime(ziel, t + dauer);
  } catch { /* egal */ }
}

/** Dateityp aus der Endung, damit das Audio-Element den Strom sicher erkennt. */
function typFuer(pfad) {
  const e = String(pfad || '').toLowerCase().split('.').pop();
  if (e === 'mp3') return 'audio/mpeg';
  if (e === 'ogg' || e === 'oga') return 'audio/ogg';
  if (e === 'wav') return 'audio/wav';
  if (e === 'm4a' || e === 'mp4' || e === 'aac') return 'audio/mp4';
  if (e === 'flac') return 'audio/flac';
  if (e === 'opus') return 'audio/ogg';
  return 'audio/mpeg';
}

function raeumeSlot(s) {
  if (!s) return;
  if (s.halt) { clearTimeout(s.halt); s.halt = null; }
  try { s.el.pause(); } catch { /* egal */ }
  try { s.quelle.disconnect(); } catch { /* egal */ }
  try { s.gain.disconnect(); } catch { /* egal */ }
  try { s.el.removeAttribute('src'); s.el.load(); } catch { /* egal */ }
  try { URL.revokeObjectURL(s.url); } catch { /* egal */ }
}

/** Blendzeiten einer Spur (SFX laeuft nicht als Strom, hat hier also nichts verloren). */
function fades(key) { return FADES[key] || { ein: 1, aus: 1, ueber: 1 }; }

// Laufende Startvorgaenge je Spur. Ein Start muss auf die Datei warten; druckt
// der Meister in dieser Zeit noch einmal, darf der erste Start sich nicht
// nachtraeglich einhaengen — sonst liefe ein Klang, den niemand mehr stoppen
// kann. Jeder Start zieht deshalb eine Marke und prueft sie nach dem Warten.
const _startMarke = { musik: 0, background: 0 };

/** Den Datenstrom einer Spur sofort wegwerfen (ohne Ausblenden). */
function stromVerwerfen(key) {
  _startMarke[key] = (_startMarke[key] || 0) + 1;
  const s = _slots[key];
  if (!s) return;
  _slots[key] = null;
  raeumeSlot(s);
}

/** Den Datenstrom einer Spur ausblenden und danach wegwerfen. */
function stromStoppen(key, dauer) {
  _startMarke[key] = (_startMarke[key] || 0) + 1;
  const s = _slots[key];
  if (!s) return false;
  _slots[key] = null;
  ausblendenUndRaeumen(s, (typeof dauer === 'number') ? dauer : fades(key).aus);
  return true;
}

/** Nur die Startmarke weiterzaehlen: ein laufender Startvorgang dieser Spur gilt
 *  damit als ueberholt und bricht sich selbst ab. Der gerade klingende Titel
 *  bleibt dabei UNANGETASTET — er wird erst in dem Augenblick uebergeblendet, in
 *  dem der neue Titel wirklich zu spielen beginnt (siehe stromStarten). */
function markeZiehen(key) {
  _startMarke[key] = (_startMarke[key] || 0) + 1;
}

/** Einen Titel als Datenstrom starten.
 *
 *  Laeuft auf dieser Spur schon ein Titel, wird UEBERGEBLENDET: der neue kommt
 *  hoch, waehrend der alte heruntergeht, beide sind fuer die Dauer der Blende
 *  gleichzeitig zu hoeren. Vorher wurde der alte Titel in derselben
 *  Hundertstelsekunde weggeworfen, in der der neue anfing — ein harter Schnitt,
 *  und weil der neue erst einblenden musste, klang es wie ein Loch.
 *
 *  Entscheidend ist der ZEITPUNKT: Der alte Titel geht erst in dem Augenblick
 *  herunter, in dem der neue wirklich zu spielen beginnt. Das Laden der Datei
 *  liegt davor und dauert je nach Groesse unterschiedlich lang; wuerde die Blende
 *  schon beim Tastendruck anfangen, waere sie beim Start des neuen Titels schon
 *  halb vorbei. Nebenwirkung, die erwuenscht ist: Laesst sich die neue Datei gar
 *  nicht laden, laeuft die alte Musik einfach weiter, statt dass es still wird. */
async function stromStarten(key, index, offset = 0) {
  const sp = spur(key);
  const t = sp && sp.titel[index];
  if (!t) return false;
  markeZiehen(key);
  const marke = _startMarke[key];
  const { ctx, mixBus } = player.mixAnschluss();
  let url = null;
  let el = null;
  let quelle = null;
  let gain = null;
  try {
    const r = await ipc.audioDatei(t.pfad);
    if (!r || r.fehler || !r.bytes) throw new Error((r && r.fehler) || 'Datei nicht lesbar');
    if (marke !== _startMarke[key]) return false; // inzwischen anders entschieden
    url = URL.createObjectURL(new Blob([r.bytes], { type: typFuer(t.pfad) }));
    el = new Audio();
    el.preload = 'auto';
    el.loop = !!sp.schleife;
    el.src = url;
    // Erst wenn die Kopfdaten da sind, laesst sich eine Stelle setzen.
    await new Promise((fertig, schief) => {
      el.onloadedmetadata = () => fertig();
      el.onerror = () => schief(new Error('Datei nicht lesbar'));
    });
    if (marke !== _startMarke[key]) throw new Error('abgebrochen');
    if (offset > 0 && isFinite(el.duration)) {
      try { el.currentTime = Math.min(offset, Math.max(0, el.duration - 0.2)); } catch { /* egal */ }
    }
    quelle = ctx.createMediaElementSource(el);
    gain = ctx.createGain();
    gain.gain.value = 0.0001;
    quelle.connect(gain);
    gain.connect(mixBus);
    const slot = { el, quelle, gain, url, index, name: t.name, pfad: t.pfad, status: 'laeuft', pos: 0, halt: null };
    // Natuerliches Ende ohne Schleife: Platz raeumen, der naechste Druck faengt
    // wieder von vorn an.
    el.onended = () => { if (_slots[key] === slot) { _slots[key] = null; raeumeSlot(slot); } };
    // Bis hierher ist der neue Titel stumm (gain steht auf 0,0001) und der alte
    // laeuft unveraendert weiter. Erst play() bringt ihn wirklich zum Klingen.
    await el.play();
    if (marke !== _startMarke[key]) throw new Error('abgebrochen');
    // UEBERGABE, jetzt und keinen Augenblick frueher: Der bisherige Titel dieser
    // Spur wird abgehaengt und heruntergeblendet, der neue tritt an seine Stelle
    // und kommt genauso lang hoch, wie der alte heruntergeht — damit die
    // Lautstaerke in der Mitte der Blende nicht einbricht.
    const alt = _slots[key];
    if (alt) ausblendenUndRaeumen(alt, fades(key).ueber);
    _slots[key] = slot;
    rampe(gain.gain, effPegel(key, t), alt ? fades(key).ueber : fades(key).ein);
    return true;
  } catch (e) {
    // Aufraeumen, damit kein stummes Element, kein Blob und kein Tonweg am
    // Mischpult liegen bleibt. Die Uebergabe hat hier noch nicht stattgefunden,
    // der bisher laufende Titel bleibt also unangetastet und spielt weiter —
    // genau das ist gewollt: Eine Datei, die sich nicht laden laesst, darf nicht
    // dazu fuehren, dass es am Spieltisch still wird.
    if (_slots[key] && _slots[key].el === el) _slots[key] = null;
    try { if (el) { el.pause(); el.removeAttribute('src'); el.load(); } } catch { /* egal */ }
    try { if (quelle) quelle.disconnect(); } catch { /* egal */ }
    try { if (gain) gain.disconnect(); } catch { /* egal */ }
    try { if (url) URL.revokeObjectURL(url); } catch { /* egal */ }
    if (String(e && e.message) === 'abgebrochen') return false;
    throw e;
  }
}

/** Den Datenstrom anhalten und die Stelle merken. Das Element bleibt bestehen,
 *  damit der naechste Druck ohne Nachladen an derselben Stelle weitergeht. */
function stromPausieren(key) {
  const s = _slots[key];
  if (!s || s.status !== 'laeuft') return false;
  s.status = 'pause';
  try { s.pos = s.el.currentTime; } catch { s.pos = 0; }
  const aus = fades(key).aus;
  rampe(s.gain.gain, 0, aus);
  s.halt = setTimeout(() => { s.halt = null; try { s.el.pause(); } catch { /* egal */ } }, Math.round(aus * 1000) + 120);
  return true;
}

/** An der gemerkten Stelle weiterspielen. */
async function stromWeiter(key) {
  const s = _slots[key];
  if (!s || s.status !== 'pause') return false;
  if (s.halt) { clearTimeout(s.halt); s.halt = null; }
  const sp = spur(key);
  const t = sp && sp.titel[s.index];
  s.status = 'laeuft';
  try { s.el.currentTime = s.pos || 0; } catch { /* egal */ }
  s.el.loop = !!(sp && sp.schleife);
  try { await s.el.play(); } catch { /* egal */ }
  rampe(s.gain.gain, effPegel(key, t), FADE_WEITER);
  return true;
}

// --- SFX ueber den Puffer-Kanal -----------------------------------------

function sfxLaeuft() { return player.laeuftName('blockSfx') !== null; }

async function sfxStarten(index) {
  const sp = spur('sfx');
  const t = sp && sp.titel[index];
  if (!t) return false;
  await player.spieleKanal('blockSfx', { name: t.name, pfad: t.pfad }, {
    loop: !!sp.schleife,
    pegel: effPegel('sfx', t),
    fadeEin: 'auto',
    fadeMax: SFX_FADE_MAX,
    fadeAus: SFX_FADE_AUS,
  });
  return true;
}

// --- Bedienung ----------------------------------------------------------

function leerMelden(key) { melde(`${spurTitel(key)} ist leer.`); }

/** Play und Pause einer Spur (Tasten 1, 2, 3). */
async function playPause(key) {
  beruehre(key);
  const sp = spur(key);
  if (!sp) return;
  if (!sp.titel.length) { leerMelden(key); return; }

  if (key === 'sfx') {
    // Ein Effekt kennt keine Pause: Laeuft er, wird er abgebrochen, der naechste
    // Druck beginnt wieder von vorn.
    if (sfxLaeuft()) {
      player.stoppeKanal('blockSfx');
      melde(`${nummer(key, sp.index)} gestoppt.`);
      return;
    }
    melde(`${nummer(key, sp.index)} läuft.`);
    try { await sfxStarten(sp.index); }
    catch (e) { console.error('Audio-Block SFX:', e); melde('Der Klang konnte nicht gestartet werden.'); }
    return;
  }

  // Angesagt wird SOFORT, vor dem Laden: So weiss der Meister gleich, dass die
  // Taste angekommen ist, auch wenn die Datei noch gelesen wird.
  const s = _slots[key];
  if (s && s.status === 'laeuft') {
    // Pausieren nur, wenn die Auswahl noch auf DEMSELBEN Titel steht. Hat der
    // Meister inzwischen einen anderen gewaehlt (Tasten 7 und 4), ist die Taste
    // ein Startbefehl fuer diesen Titel, kein Halt fuer den laufenden: Es wird
    // sofort hinuebergeblendet, das Stoppen entfaellt.
    //
    // Vorher musste man zweimal druecken — der erste Druck hielt den laufenden
    // Titel an, der zweite startete den neuen. Das war ein Erbe aus der Zeit, als
    // ein Titelwechsel noch ein harter Schnitt war und deshalb zwingend ein
    // Ausblenden davor brauchte. Seit der Ueberblendung (1.64) blendet der neue
    // Titel den alten selbst heraus, der Zwischenschritt ist also ueberfluessig.
    if (s.index === sp.index) {
      melde(`${nummer(key, s.index)} pausiert.`);
      stromPausieren(key);
      return;
    }
  }
  if (s && s.status === 'pause') {
    // Steht die Auswahl noch auf demselben Titel, geht es an der Stelle weiter.
    // Hat der Meister inzwischen die Nummer verstellt, startet der neu gewaehlte
    // Titel von vorn, und die gemerkte Stelle ist hinfaellig.
    if (s.index === sp.index) {
      melde(`${nummer(key, s.index)} weiter.`);
      await stromWeiter(key);
      return;
    }
    // Kein Verwerfen mehr: Der laufende Titel wird von stromStarten
    // uebergeblendet, sobald der neue wirklich spielt.
  }
  melde(`${nummer(key, sp.index)} läuft.`);
  try { await stromStarten(key, sp.index, 0); }
  catch (e) { console.error('Audio-Block starten:', e); melde('Der Titel konnte nicht gestartet werden.'); }
}

/** Einen Titel hoch oder runter waehlen (Tasten 7, 8, 9 und 4, 5, 6).
 *  Das laedt bewusst KEINE Datei — nur so bleibt das Durchrollen fluessig. */
function schritt(key, richtung) {
  beruehre(key);
  const sp = spur(key);
  if (!sp) return;
  if (!sp.titel.length) { leerMelden(key); return; }
  const neu = sp.index + richtung;
  if (neu < 0 || neu >= sp.titel.length) {
    sounds.play('grenze');
    melde(titelLabel(key, sp.index));
    return;
  }
  sp.index = neu;
  sichereSpaeter();
  melde(titelLabel(key, sp.index));
}

/** Die Lautstaerke des gewaehlten Titels der zuletzt angefassten Spur aendern. */
function lautstaerkeAendern(richtung) {
  const key = _letzteSpur;
  const sp = spur(key);
  if (!sp) return;
  // Geregelt wird, was man HOERT: laeuft die Spur gerade, gilt es ihrem laufenden
  // Titel, auch wenn die Auswahl inzwischen weitergewandert ist. Laeuft nichts,
  // gilt es dem gewaehlten Titel und ist damit die Voreinstellung fuer den
  // naechsten Start.
  const s = (key === 'sfx') ? null : _slots[key];
  const idx = (s && s.status === 'laeuft') ? s.index : sp.index;
  const t = sp.titel[idx];
  if (!t) { leerMelden(key); return; }
  const alt = (typeof t.lautstaerke === 'number') ? t.lautstaerke : 100;
  const neu = Math.max(0, Math.min(100, alt + richtung * 5));
  if (neu === alt) sounds.play('grenze');
  else {
    t.lautstaerke = neu;
    sichereSpaeter();
    wendePegelAn(key, 0.2);
  }
  if (_pegelAngesagtFuer !== key) { _pegelAngesagtFuer = key; melde(`${spurInfo(key).name} ${neu}`); }
  else melde(String(neu));
}

/** Die Lautstaerke eines laufenden Titels nachziehen (nach Regeln oder Mischen). */
function wendePegelAn(key, dauer = 0.3) {
  const sp = spur(key);
  if (!sp) return;
  if (key === 'sfx') {
    const t = sp.titel[sp.index];
    if (t && sfxLaeuft()) player.setzePegelKanal('blockSfx', effPegel('sfx', t), dauer);
    return;
  }
  const s = _slots[key];
  if (!s || s.status !== 'laeuft') return;
  const t = sp.titel[s.index];
  rampe(s.gain.gain, effPegel(key, t), dauer);
}

/** Mischschema weiterschalten (Taste 0). Reihenfolge siehe MISCH_FOLGE.
 *
 *  Nachgezogen werden BEIDE Spuren, nicht nur der Background: Seit es "Musik
 *  leise" gibt, aendert ein Schemawechsel auch den Pegel der Musik. */
function mischungUmschalten() {
  const b = block();
  if (!b) return;
  const i = MISCH_FOLGE.indexOf(mischung());
  b.mischung = MISCH_FOLGE[(i + 1) % MISCH_FOLGE.length];
  sichereSpaeter();
  wendePegelAn('musik', 0.8);
  wendePegelAn('background', 0.8);
  melde(MISCHUNGEN[b.mischung].name + '.');
}

/** Schleife der zuletzt angefassten Spur umschalten (Komma). */
function schleifeTaste() {
  const key = _letzteSpur;
  const sp = spur(key);
  if (!sp) return;
  const an = schleifeUmschalten(key);
  const s = _slots[key];
  if (s) { try { s.el.loop = an; } catch { /* egal */ } }
  melde(`Schleife ${an ? 'an' : 'aus'}, ${spurInfo(key).name}.`);
}

/**
 * Alles des Blocks stoppen. Wird vom Audio-Bereich mitgerufen (Alles stoppen,
 * Strg und F12) und beim Verlassen des Meistertisches.
 */
export function stoppeAlles(dauer = PANIK_FADE) {
  stromStoppen('musik', dauer);
  stromStoppen('background', dauer);
  // Auch ein Titel, der gerade aus einer Ueberblendung ausklingt, muss weg —
  // sonst ist er nach dem Panikknopf noch sekundenlang zu hoeren.
  ausklangKuerzen(dauer);
  try { player.stoppeKanal('blockSfx'); } catch { /* egal */ }
}

/** Laeuft gerade etwas aus dem Block? */
export function istAktiv() {
  return Boolean(_slots.musik || _slots.background || _ausklang.length || sfxLaeuft());
}

/** Beim Loeschen oder Ersetzen eines Titels: laeuft genau dieser, wird er
 *  ausgeblendet, damit kein Klang ohne Eintrag weiterlaeuft. */
function stoppeWennBetroffen(key, i) {
  if (key === 'sfx') { if (sfxLaeuft()) player.stoppeKanal('blockSfx'); return; }
  const s = _slots[key];
  if (s && s.index === i) stromStoppen(key);
  else if (s && s.index > i) s.index -= 1;
}

// --- Tasten des Nummernblocks -------------------------------------------
//
// Das Raster: obere Reihe (7, 8, 9) ein Titel hoch, mittlere Reihe (4, 5, 6) ein
// Titel runter, untere Reihe (1, 2, 3) Play und Pause. Spalte 1 ist Musik,
// Spalte 2 Background, Spalte 3 SFX. Dazu Schraegstrich leiser, Stern lauter,
// 0 Mischschema, Komma Schleife.
//
// Erkannt wird ueber den physischen Tastencode, denn mit NumLock an meldet
// Windows dieselben Zeichen wie die obere Zahlenreihe. ZUSAETZLICH muss NumLock
// AN sein: Mit ausgeschaltetem NumLock sind dieselben Tasten Pos1, Ende, Bild
// auf, Bild ab und die Pfeile — die gehoeren dann der Menue-Navigation und dem
// Screenreader, und der Block haelt sich heraus.
const TASTEN = {
  Numpad1: ['play', 'musik'],
  Numpad2: ['play', 'background'],
  Numpad3: ['play', 'sfx'],
  Numpad4: ['runter', 'musik'],
  Numpad5: ['runter', 'background'],
  Numpad6: ['runter', 'sfx'],
  Numpad7: ['hoch', 'musik'],
  Numpad8: ['hoch', 'background'],
  Numpad9: ['hoch', 'sfx'],
  NumpadDivide: ['leiser'],
  NumpadMultiply: ['lauter'],
  Numpad0: ['mischung'],
  NumpadDecimal: ['schleife'],
};

let _handlerInstalliert = false;

/** Den globalen Tastendruck-Handler installieren (vom Meistertisch gerufen). */
export function initHandler() {
  if (_handlerInstalliert) return;
  _handlerInstalliert = true;
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    const befehl = TASTEN[e.code];
    if (!befehl) return;
    try { if (!e.getModifierState || !e.getModifierState('NumLock')) return; } catch { return; }
    if (aktiverBereich() !== 'meister') return;
    if (!getMeister()) return;
    if (document.querySelector('dialog[open]')) return;
    const t = e.target;
    if (t && (t.isContentEditable || t.tagName === 'TEXTAREA'
      || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((t.type || 'text').toLowerCase())))) return;
    // Ist der Block leer, wird die Taste NICHT abgefangen — dann bleibt der
    // Nummernblock fuer alles andere frei.
    if (!hatInhalt()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // Steht der Tastatur-Fokus gar nicht im Bildschirm (etwa nach einem Wechsel
    // in ein anderes Programm und zurueck), meldet Chromium Aenderungen der
    // Ansage-Region dem Screenreader teilweise nicht mehr. Deshalb den Fokus
    // vorher still zurueckholen — steht er schon richtig, passiert nichts.
    if (!navigation.imPanel()) { try { navigation.zurueckInsPanel(false); } catch { /* egal */ } }
    const [was, key] = befehl;
    diag(`Block Taste ${e.code} -> ${was} ${key || ''} (Fokus im Panel: ${navigation.imPanel()})`);
    if (was === 'play') playPause(key);
    else if (was === 'hoch') schritt(key, -1);
    else if (was === 'runter') schritt(key, 1);
    else if (was === 'leiser') lautstaerkeAendern(-1);
    else if (was === 'lauter') lautstaerkeAendern(1);
    else if (was === 'mischung') mischungUmschalten();
    else if (was === 'schleife') schleifeTaste();
  }, true);
}

// --- Setups --------------------------------------------------------------
//
// Eine Zusammenstellung laesst sich unter einem Namen ablegen und in JEDEM
// Meisterabenteuer wieder laden. Die Datei liegt neben den Playlists im Ordner
// Meister\Daten-sets, ist also nicht an ein Abenteuer gebunden.

let _setups = null; // { setups: [ { name, spuren, mischung } ] }

async function ladeSetups() {
  if (_setups) return _setups;
  try {
    const r = await ipc.audioblockSetupsLaden();
    const d = r && r.inhalt ? JSON.parse(r.inhalt) : null;
    _setups = (d && Array.isArray(d.setups)) ? d : { setups: [] };
  } catch { _setups = { setups: [] }; }
  return _setups;
}

function speichereSetups() {
  _setups = _setups || { setups: [] };
  try { ipc.audioblockSetupsSpeichern(JSON.stringify(_setups)); } catch { /* egal */ }
}

function kopie(wert) { return JSON.parse(JSON.stringify(wert)); }

/** Das Setup-Menue: oben speichern, darunter die vorhandenen Setups. */
function setupScreen() {
  const obj = {
    title: 'Setup speichern',
    build() {
      const liste = (_setups && _setups.setups) || [];
      const items = [{
        label: 'Speichern',
        hint: 'die drei Spuren unter einem Namen ablegen',
        detail: 'Legt die drei Spurlisten samt Lautstärken und Schleifen unter einem Namen ab. '
          + 'Ein vorhandener Name wird nach Rückfrage überschrieben. Setups gelten für alle '
          + 'Meisterabenteuer.',
        onSelect: async () => {
          const b = block();
          if (!b) { sprache.sage('Kein Meisterabenteuer geladen.'); return; }
          const n = await textDialog({ titel: 'Setup speichern', label: 'Name des Setups' });
          if (n === null || !n.trim()) return;
          const name = n.trim();
          await ladeSetups();
          const vorhanden = _setups.setups.findIndex(s => s.name.toLowerCase() === name.toLowerCase());
          if (vorhanden >= 0) {
            if (!await jaNeinDialog({ titel: 'Überschreiben', frage: `Setup ${name} überschreiben?` })) return;
            _setups.setups[vorhanden] = { name, spuren: kopie(b.spuren), mischung: b.mischung };
          } else {
            _setups.setups.push({ name, spuren: kopie(b.spuren), mischung: b.mischung });
          }
          speichereSetups();
          screen.refresh();
          sprache.sage(`Setup ${name} gespeichert.`);
        },
      }];
      for (let i = 0; i < liste.length; i++) {
        const s = liste[i];
        const anzahl = SPUREN.reduce((n, sp) => n + (((s.spuren || {})[sp.key] || {}).titel || []).length, 0);
        items.push({
          label: `${s.name}, ${anzahl} Titel`,
          hint: 'laden oder löschen',
          onSelect: () => screen.push(einSetupScreen(i)),
        });
      }
      return menuScreen({
        title: this.title,
        subtitle: liste.length ? 'Escape zurück.' : 'Noch kein Setup gespeichert. Escape zurück.',
        items,
      }).build();
    },
    onShow() { if (!_setups) ladeSetups().then(() => screen.refresh()); },
  };
  return obj;
}

function einSetupScreen(i) {
  const obj = {
    title: ((_setups && _setups.setups[i]) || {}).name || 'Setup',
    build() {
      const s = _setups && _setups.setups[i];
      if (!s) return menuScreen({ title: this.title, subtitle: 'Dieses Setup ist nicht mehr da.', items: [], filter: false }).build();
      const items = [
        {
          label: 'Laden',
          hint: 'ersetzt die drei Spuren dieses Abenteuers',
          detail: 'Stoppt alles, was gerade läuft, und ersetzt die drei Spurlisten durch dieses '
            + 'Setup. Die Zusammenstellung des Abenteuers wird dabei überschrieben.',
          onSelect: async () => {
            const b = block();
            if (!b) { sprache.sage('Kein Meisterabenteuer geladen.'); return; }
            if (!await jaNeinDialog({ titel: 'Setup laden', frage: `${s.name} laden? Die jetzigen drei Spuren werden ersetzt.` })) return;
            stoppeAlles();
            stromVerwerfen('musik');
            stromVerwerfen('background');
            b.spuren = kopie(s.spuren || {});
            b.mischung = MISCHUNGEN[s.mischung] ? s.mischung : 'standard';
            block(); // fehlende Felder auffüllen
            sichere();
            screen.pop();
            screen.refresh();
            sprache.sage(`Setup ${s.name} geladen.`);
          },
        },
        {
          label: 'Löschen',
          hint: 'entfernt das Setup dauerhaft, nach Rückfrage',
          onSelect: async () => {
            if (!await jaNeinDialog({ titel: 'Setup löschen', frage: `Setup ${s.name} löschen?` })) return;
            _setups.setups.splice(i, 1);
            speichereSetups();
            screen.pop();
            screen.refresh();
            sprache.sage('Setup gelöscht.');
          },
        },
      ];
      return menuScreen({ title: this.title, subtitle: 'Escape zurück.', items, filter: false }).build();
    },
  };
  return obj;
}
