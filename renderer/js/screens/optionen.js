/**
 * Skularis — Optionen (seit 1.51 nach Themen sortiert).
 *
 * Aufbau: Jeder Punkt des Hauptmenues ist ein Thema, kein Programmbereich mehr.
 *
 *   Sprachausgabe und Schrift   Ansagen an/aus, Schriftgroesse
 *   Audio und Lautstaerke       Bedien-Toene, Lautstaerken, Uebertragung
 *   Tastenbelegung              alle Tasten, je Bereich ein Untermenue
 *   Neuerungen                  Patchnotes der laufenden Version
 *   Ueber Skularis              Programm-Informationen
 *   Diagnose: laufende Dienste  Release-Pruefung auf Dauerlaeufer
 *
 * Vorher standen Tasten, Toene und Schrift in denselben Bereichslisten
 * (Allgemein, Charakterverwaltung, Abenteuertisch, Meistertisch) durcheinander.
 * Jetzt gilt: Eine EINSTELLUNG steht bei ihrem Thema (und zeigt dort rechts die
 * Taste, mit der man sie ueberall erreicht). Das UMBELEGEN einer Taste steht
 * geschlossen unter Tastenbelegung, dort nach Bereichen getrennt.
 *
 * Anzeige, Ansage und Ausloesung der Tasten kommen weiterhin aus derselben
 * Kuerzel-Registry (shortcuts.js) — nach einer Umbelegung stimmen alle drei
 * sofort ueberein.
 */

import * as sprache from '../sprache.js';
import * as sounds from '../sounds.js';
import * as screen from '../ui/screen.js';
import * as einstellungen from './../daten/einstellungen.js';
import * as shortcuts from '../shortcuts.js';
import * as reiterTasten from '../ui/reiter-tasten.js';
import * as kurztasten from '../meister/kurztasten.js';
import { menuScreen } from '../ui/menu-screen.js';
import { knopfDialog, zahlDialog } from '../ui/dialog.js';

// "Über Skularis" — jede Zeile ist mit Pfeiltasten einzeln lesbar. Die
// Versionszeile kommt aus der App (VERSION), der Rest steht hier.
const UEBER_ZEILEN = [
  'Entwickler: Sku',
  'Skularis ist ein Werkzeug, um Charaktere nach dem Regelwerk Ilaris zu erstellen.',
  'Mit dem Abenteuer-Tisch und dem Meister-Tisch stehen beim Spielen Umgebungen bereit, in denen Regeln, Charakter- und Abenteuerinformationen sowie ergänzende Funktionen leicht und barrierefrei erreichbar sind.',
  'Ziel von Skularis ist es, Rollenspielrunden während des Spiels bestmöglich zu unterstützen. Der Entwickler legt besonderen Wert auf vollständige Barrierefreiheit und darauf, die Informationen so bereitzustellen, dass flüssiges und immersives Spielen möglich wird.',
  'Skularis ist ein Fanprojekt und befindet sich in Entwicklung.',
  'Grundlage ist das freie Fan-Regelwerk Ilaris, das kostenlos genutzt werden darf.',
  'Rechtliches:',
  'Skularis ist eine inoffizielle, nichtkommerzielle Fan-Spielhilfe und steht in keiner offiziellen Verbindung zu Ulisses Spiele.',
  'DAS SCHWARZE AUGE, AVENTURIEN und die zugehörigen Namen und Logos sind eingetragene Marken der Ulisses Spiele GmbH. Ihre Nennung erfolgt im Rahmen der Ulisses-Fanrichtlinie und ohne kommerzielle Absicht.',
  'Grundlage ist das freie Fan-Regelwerk Ilaris, Copyright Ulisses Spiele GmbH, das kostenlos genutzt werden darf. Regeltexte und Daten stammen aus Ilaris und dem offenen Werkzeug Sephrasto.',
  'Inhalte können von offiziellen Publikationen abweichen.',
];

async function zeigeUeber() {
  let version = '';
  try {
    const info = await window.skularis.ipc.appInfo();
    if (info && info.version) version = String(info.version).replace(/^Skularis\s*/i, '');
  } catch (_e) { /* ohne Versionsnummer weiter */ }

  const zeilen = [version ? `Skularis, Version ${version}` : 'Skularis', ...UEBER_ZEILEN];
  screen.push(menuScreen({
    title: 'Über Skularis',
    subtitle: 'Pfeiltasten lesen Zeile für Zeile. Escape kehrt zurück.',
    items: zeilen.map(z => ({ label: z, onSelect: () => {} })),
    filter: false,
  }));
}

// "Neuerungen" — die Patchnotes aus dem Programmordner, Absatz für Absatz mit
// Pfeiltasten lesbar. Kommt aus der laufenden Version, also immer aktuell.
async function zeigePatchnotes() {
  let text = '';
  try { text = await window.skularis.ipc.patchnotes(); } catch (_e) { /* leer weiter */ }
  const bloecke = String(text || '')
    .split(/\r?\n\s*\r?\n/)
    .map(b => b.replace(/\s*\r?\n\s*/g, ' ').trim())
    .filter(Boolean);
  const items = bloecke.length
    ? bloecke.map(b => ({ label: b, onSelect: () => {} }))
    : [{ label: 'Keine Patchnotes gefunden.', onSelect: () => {} }];
  screen.push(menuScreen({
    title: 'Neuerungen',
    subtitle: 'Die Änderungen je Version, Absatz für Absatz lesbar. Escape kehrt zurück.',
    items, filter: false,
  }));
}

// --- Werte stellen --------------------------------------------------------

function setFont(neu) {
  neu = Math.max(-4, Math.min(8, neu));
  einstellungen.setWert('schrift_offset', neu);
  document.documentElement.style.setProperty('--db-font-offset', `${neu}px`);
  const anzeige = neu > 0 ? `plus ${neu}` : (neu < 0 ? `minus ${Math.abs(neu)}` : 'normal');
  sprache.sage(`Schriftgröße ${anzeige}.`);
  return neu;
}

async function aktuellerFont() {
  return (await einstellungen.get('schrift_offset')) || 0;
}

function fontText(offset) {
  if (offset > 0) return `plus ${offset}`;
  if (offset < 0) return `minus ${Math.abs(offset)}`;
  return 'normal';
}

function setVolume(prozent) {
  const alt = sounds.getVolume();
  prozent = Math.max(0, Math.min(100, prozent));
  sounds.setVolume(prozent);
  const slider = document.getElementById('volume-slider');
  const anzeige = document.getElementById('volume-display');
  if (slider) slider.value = prozent;
  if (anzeige) anzeige.textContent = String(prozent);
  // Keine Ansage der neuen Position mehr (Nutzerwunsch). Nur am Rand (0/100 oder
  // schon am Anschlag) ein Anschlagklang.
  if (prozent === alt || prozent === 0 || prozent === 100) sounds.playGrenze();
  return prozent;
}

/** Anwendungslautstaerke (der Master vom Ziffernblock) hier genauso setzen:
 *  sounds haelt den Wert und meldet ihn Player und Radio ueber ihren Hook. */
function setAppMaster(prozent) {
  const alt = sounds.getAnwendungsLautstaerke();
  prozent = Math.max(0, Math.min(100, Math.round(prozent)));
  sounds.setAnwendungsLautstaerke(prozent);
  einstellungen.setWert('app_master_vol', prozent);
  if (prozent === alt || prozent === 0 || prozent === 100) sounds.playGrenze();
  return prozent;
}

/** Modal: den naechsten Tastendruck als Kombination erfassen (Escape bricht ab). */
function erfasseKombination() {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'db-dialog';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', 'Neue Tastenkombination');
    dlg.insertAdjacentHTML('beforeend',
      '<div class="db-dialog__header" aria-hidden="true"><span class="db-dialog__title">Neue Tastenkombination</span></div>'
      + '<div class="db-dialog__body"><p class="db-dialog__label">Druecke jetzt die gewuenschte Tastenkombination. Escape bricht ab.</p></div>');
    const live = document.createElement('div');
    live.className = 'sr-only'; live.setAttribute('aria-live', 'assertive');
    dlg.appendChild(live);
    document.body.appendChild(dlg);
    const fertig = (v) => { try { dlg.close(); } catch { /* egal */ } dlg.remove(); resolve(v); };
    dlg.addEventListener('keydown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { fertig(null); return; }
      const combo = shortcuts.comboAusEvent(e);
      if (!combo) return; // reiner Modifier: weiter warten
      fertig(combo);
    }, true);
    dlg.showModal();
    requestAnimationFrame(() => { live.textContent = 'Druecke die neue Tastenkombination.'; });
  });
}

/** Menü-Eintrag für EIN umbelegbares Kürzel aus der Registry (mit Konfliktprüfung). */
function kuerzelEintrag(k) {
  return {
    label: `${k.beschreibung}: ${shortcuts.kuerzelText(k.combo)}`,
    hint: 'Enter: neu belegen oder auf Standard zurücksetzen',
    onSelect: async () => {
      const w = await knopfDialog({
        titel: k.beschreibung,
        frage: `Aktuell ${shortcuts.kuerzelText(k.combo)}. Standard ${shortcuts.kuerzelText(k.standard)}.`,
        knoepfe: [
          { label: 'Neu belegen', wert: 'neu' },
          { label: 'Auf Standard zurücksetzen', wert: 'std' },
          { label: 'Abbrechen', wert: 'ab' },
        ],
      });
      if (w === 'neu') {
        const c = await erfasseKombination();
        if (!c) return;
        if (!shortcuts.istVergebbar(c)) { sprache.sage(`${shortcuts.kuerzelText(c)} ist für die Navigation reserviert und kann nicht vergeben werden.`); return; }
        const konflikt = shortcuts.konfliktFuer(k.id, c);
        if (konflikt) { sprache.sage(`${shortcuts.kuerzelText(c)} liegt schon auf ${konflikt}. Bitte eine andere Kombination wählen.`); return; }
        shortcuts.neuBelegen(k.id, c);
        screen.refresh();
        sprache.sage(`${k.beschreibung} liegt jetzt auf ${shortcuts.kuerzelText(c)}.`);
      } else if (w === 'std') {
        shortcuts.zuruecksetzen(k.id);
        screen.refresh();
        sprache.sage(`${k.beschreibung} auf Standard zurückgesetzt.`);
      }
    },
  };
}

/** Nicht umbelegbare Taste als lesbare Dokumentations-Zeile. */
function festeZeile(beschreibung, taste, detail) {
  return { label: `${beschreibung}: ${taste} (fest)`, detail: detail || `${beschreibung}. Diese Taste ist fest belegt und nicht umbelegbar.`, onSelect: () => sprache.sage(`${beschreibung}, ${taste}. Fest belegt.`) };
}

// --- Thema: Sprachausgabe und Schrift -------------------------------------

function anzeigeScreen() {
  const scr = {
    title: 'Sprachausgabe und Schrift',
    _offset: 0,
    _geladen: false,
    async lade() {
      scr._offset = await aktuellerFont();
      scr._geladen = true;
      screen.refresh();
    },
    build() {
      const items = [
        {
          label: `Sprachausgabe: ${sprache.istAn() ? 'ein' : 'aus'}`,
          taste: () => shortcuts.comboText('sprache'),
          hint: 'schaltet die gesprochenen Ansagen um',
          detail: 'Schaltet die gesprochenen Ansagen von Skularis ein oder aus. Tasten und alles andere bleiben unverändert. Mit derselben Taste schaltest du überall im Programm um.',
          onSelect: async () => {
            const warAn = sprache.istAn();
            const m = await import('../app.js');
            m.sprachausgabeUmschalten();
            // Beim Ausschalten NICHT neu aufbauen: die Abschalt-Ansage mit der
            // Einschalt-Taste soll stehen bleiben.
            if (!warAn) screen.refresh();
          },
        },
        {
          label: `Schriftgröße: ${fontText(scr._offset)}`,
          hint: 'Enter: Stufe eingeben, minus 4 bis plus 8',
          detail: 'Die Schriftgröße des ganzen Programms. Rahmen und Zeilenhöhe wachsen mit. Enter öffnet die Eingabe, minus 4 bis plus 8.',
          onSelect: async () => {
            const v = await zahlDialog({ titel: 'Schriftgröße', label: 'Stufe, minus 4 bis plus 8', wert: scr._offset, min: -4, max: 8 });
            if (v === null) return;
            scr._offset = setFont(v);
            screen.refresh();
          },
        },
        {
          label: 'Schrift vergrößern',
          taste: () => shortcuts.comboText('schrift_plus'),
          hint: 'einen Schritt größer',
          onSelect: () => { scr._offset = setFont(scr._offset + 1); screen.refresh(); },
        },
        {
          label: 'Schrift verkleinern',
          taste: () => shortcuts.comboText('schrift_minus'),
          hint: 'einen Schritt kleiner',
          onSelect: () => { scr._offset = setFont(scr._offset - 1); screen.refresh(); },
        },
        {
          label: 'Schrift auf Normalgröße',
          taste: () => shortcuts.comboText('schrift_reset'),
          hint: 'zurück auf die Ausgangsgröße',
          onSelect: () => { scr._offset = setFont(0); screen.refresh(); },
        },
      ];
      return menuScreen({
        title: 'Sprachausgabe und Schrift',
        subtitle: 'Ansagen und Schriftgröße. Die Tasten rechts gelten überall; umbelegen kannst du sie unter Tastenbelegung. Escape zurück.',
        items, filter: false,
      }).build();
    },
    onShow() { if (!scr._geladen) scr.lade(); },
  };
  return scr;
}

// --- Thema: Audio und Lautstärke ------------------------------------------

function audioScreen() {
  return {
    title: 'Audio und Lautstärke',
    build() {
      const items = [
        {
          label: `Bedien-Töne: ${sounds.istSoundAn() ? 'ein' : 'aus'}`,
          hint: 'die Klicks, Ebenen- und Anschlagtöne der Bedienung',
          detail: 'Die kurzen Töne der Bedienung: Klick, Ebene vor und zurück, Anschlag am Reglerende, Fehlerton. Aus heißt: Skularis bedient sich stumm. Abenteuer-Audio, Radio und Sprachausgabe bleiben davon unberührt.',
          onSelect: () => {
            const neu = !sounds.istSoundAn();
            sounds.setSoundAn(neu);
            screen.refresh();
            sprache.sage(neu ? 'Bedien-Töne ein.' : 'Bedien-Töne aus.');
          },
        },
        {
          label: `Lautstärke der Bedien-Töne: ${sounds.getVolume()}`,
          hint: 'Enter: Wert eingeben, 0 bis 100',
          detail: 'Wie laut die Bedien-Töne im Verhältnis zum Rest klingen. Enter öffnet die Eingabe. Überall im Programm regeln das auch die beiden Tasten darunter.',
          onSelect: async () => {
            const v = await zahlDialog({ titel: 'Lautstärke der Bedien-Töne', label: '0 bis 100', wert: sounds.getVolume(), min: 0, max: 100 });
            if (v === null) return;
            setVolume(v);
            screen.refresh();
            sprache.sage(`Lautstärke der Bedien-Töne ${sounds.getVolume()}.`);
          },
        },
        {
          label: 'Bedien-Töne lauter',
          taste: () => shortcuts.comboText('lautstaerke_plus'),
          hint: 'fünf Schritte lauter',
          onSelect: () => { setVolume(sounds.getVolume() + 5); screen.refresh(); },
        },
        {
          label: 'Bedien-Töne leiser',
          taste: () => shortcuts.comboText('lautstaerke_minus'),
          hint: 'fünf Schritte leiser',
          onSelect: () => { setVolume(sounds.getVolume() - 5); screen.refresh(); },
        },
        {
          label: `Anwendungslautstärke: ${sounds.getAnwendungsLautstaerke()}`,
          taste: () => 'Numpad Plus und Minus',
          hint: 'Enter: Wert eingeben, 0 bis 100',
          detail: 'Ein Master über alles, was du hörst: Bedien-Töne, Abenteuer-Audio und Radio-Empfang. Damit stellst du deine eigene Hörlautstärke und die Balance zu Discord ein. Ändert NICHT, wie laut die Spieler hören, und verschiebt nicht das Verhältnis der Audio-Kanäle. Am Ziffernblock regeln das Plus und Minus überall, mit Strg in Fünferschritten.',
          onSelect: async () => {
            const v = await zahlDialog({ titel: 'Anwendungslautstärke', label: '0 bis 100', wert: sounds.getAnwendungsLautstaerke(), min: 0, max: 100 });
            if (v === null) return;
            setAppMaster(v);
            screen.refresh();
            sprache.sage(`Anwendungslautstärke ${sounds.getAnwendungsLautstaerke()}.`);
          },
        },
        {
          label: 'Übertragung zu den Spielern',
          hint: 'Qualität und Stereo oder Mono für das Meister-Radio',
          detail: 'Die Einstellungen für das Meister-Radio: Übertragungsqualität in kbit pro Sekunde und Stereo oder Mono. Niedriger spart Daten. Wirkt ab dem nächsten Senden.',
          onSelect: () => screen.push(uebertragungScreen()),
        },
        {
          label: 'Kanal-Lautstärken: im Meistertisch',
          hint: 'Abhören und Hintergrundstimmung stehen dort, wo sie klingen',
          detail: 'Die Lautstärken der einzelnen Audio-Kanäle, also Abhören und Hintergrundstimmung, stellst du im Meistertisch unter F12, Punkt Lautstärken. Hier stehen nur die Werte, die überall im Programm gelten.',
          onSelect: () => sprache.sage('Die Kanal-Lautstärken stehen im Meistertisch unter F12, Punkt Lautstärken.'),
        },
      ];
      return menuScreen({
        title: 'Audio und Lautstärke',
        subtitle: 'Bedien-Töne, Lautstärken und die Übertragung. Escape zurück.',
        items, filter: false,
      }).build();
    },
  };
}

// --- Übertragungseinstellungen (Meister-Radio) ----------------------------

function uebertragungScreen() {
  const scr = {
    title: 'Übertragung zu den Spielern',
    _bitrate: 128,
    _mono: false,
    _geladen: false,
    async lade() {
      const b = await einstellungen.get('radio_bitrate');
      const m = await einstellungen.get('radio_mono');
      scr._bitrate = (typeof b === 'number' && b >= 32 && b <= 128) ? b : 128;
      scr._mono = m === true;
      scr._geladen = true;
      screen.refresh();
    },
    build() {
      const items = [
        {
          label: `Übertragungsqualität: ${scr._bitrate} kbit pro Sekunde`,
          hint: 'niedriger spart Daten, 32 bis 128',
          onSelect: async () => {
            const v = await zahlDialog({ titel: 'Übertragungsqualität', label: 'kbit pro Sekunde, 32 bis 128', wert: scr._bitrate, min: 32, max: 128 });
            if (v === null) return;
            scr._bitrate = v; einstellungen.setWert('radio_bitrate', v); screen.refresh();
            sprache.sage(`Übertragungsqualität ${v} kbit pro Sekunde. Gilt beim nächsten Senden.`);
          },
        },
        {
          label: `Ton: ${scr._mono ? 'Mono' : 'Stereo'}`,
          hint: 'Mono spart etwa die Hälfte der Daten',
          onSelect: () => {
            scr._mono = !scr._mono; einstellungen.setWert('radio_mono', scr._mono); screen.refresh();
            sprache.sage(scr._mono ? 'Mono. Gilt beim nächsten Senden.' : 'Stereo. Gilt beim nächsten Senden.');
          },
        },
      ];
      return menuScreen({
        title: 'Übertragung zu den Spielern',
        subtitle: 'Gilt für das Meister-Radio. Niedriger spart Daten. Wirkt ab dem nächsten Senden. Escape zurück.',
        items, filter: false,
      }).build();
    },
    onShow() { if (!scr._geladen) scr.lade(); },
  };
  return scr;
}

// --- Thema: Tastenbelegung ------------------------------------------------

function tastenbelegungScreen() {
  return menuScreen({
    title: 'Tastenbelegung',
    subtitle: 'Alle Tasten, nach Bereichen getrennt. Enter belegt neu oder setzt auf Standard zurück. Escape zurück.',
    items: [
      { label: 'Überall gültige Tasten', hint: 'Sprachausgabe, Schrift, Lautstärke, Hauptmenü, Beenden', onSelect: () => screen.push(tastenAllgemeinScreen()) },
      { label: 'Feste Tasten', hint: 'die nicht umbelegbaren Tasten der Bedienung, zum Nachlesen', onSelect: () => screen.push(festeTastenScreen()) },
      { label: 'Charakterverwaltung', hint: 'Tasten des Charakter-Editors', onSelect: () => screen.push(charakterBereichScreen()) },
      { label: 'Abenteuertisch', hint: 'Reiter-Tasten und die Würfel-Kürzel', onSelect: () => screen.push(tastenAbenteuerScreen()) },
      { label: 'Meistertisch', hint: 'Reiter-Tasten, Audio-Schnelltasten und die Tisch-Kürzel', onSelect: () => screen.push(tastenMeisterScreen()) },
    ],
    filter: false,
  });
}

function tastenAllgemeinScreen() {
  return {
    title: 'Überall gültige Tasten',
    build() {
      const items = [];
      for (const k of shortcuts.belegbareListe('global')) items.push(kuerzelEintrag(k));
      return menuScreen({
        title: 'Überall gültige Tasten',
        subtitle: 'Diese Tasten wirken in jedem Bereich. Enter belegt neu oder setzt auf Standard zurück. Escape zurück.',
        items, filter: false,
      }).build();
    },
  };
}

function festeTastenScreen() {
  return menuScreen({
    title: 'Feste Tasten',
    subtitle: 'Diese Tasten gehören zur Bedienung und sind nicht umbelegbar. Escape zurück.',
    items: [
      festeZeile('Zurück', 'Escape oder Rücktaste'),
      festeZeile('Im Menü ganz nach oben oder unten', 'Pos1 und Ende'),
      festeZeile('Tooltip lesen', 'Umschalt halten und Pfeil runter'),
      festeZeile('Zur nächsten Überschrift', 'Strg und Pfeil hoch oder runter'),
      festeZeile('Anwendungslautstärke', 'Numpad Plus und Minus', 'Ein Master über alles, was du hörst (Bedien-Töne, Player, Radio-Empfang). Mit Strg in 5er-Schritten. Den Wert findest du auch unter Audio und Lautstärke.'),
      festeZeile('Audio-Bereich öffnen', 'F12', 'Am Abenteuertisch das Spieler-Audio zum Zuhören, am Meistertisch der Meister-Audio-Bereich mit Bibliothek, Schlüssel und Senden.'),
    ],
    filter: false,
  });
}

function charakterBereichScreen() {
  return menuScreen({
    title: 'Charakterverwaltung',
    subtitle: 'Tasten des Charakter-Editors. Escape zurück.',
    items: [
      festeZeile('Editor-Bereiche', 'F1 bis F12', 'Im Editor springen die F-Tasten direkt zwischen den Bereichen (Attribute, Fertigkeiten, Ausrüstung und so weiter), in der Reihenfolge des Editor-Menüs.'),
      festeZeile('Bereich frisch oben öffnen', 'Umschalt und F-Taste'),
      festeZeile('Zum Hauptmenü des Editors', 'Strg Pos1'),
    ],
    filter: false,
  });
}

// --- Reiter-Tasten (Umbelegung je Tisch) ----------------------------------

function reiterEintrag(bereich, nr, name, frisch) {
  const combo = reiterTasten.comboFuer(bereich, nr, frisch);
  const bez = frisch ? `${name} Menü oben` : `${name} an Merkposition`;
  const std = frisch ? `Shift+F${nr}` : `F${nr}`;
  return {
    label: `${bez}: ${shortcuts.kuerzelText(combo)}`,
    hint: frisch
      ? 'springt in den Reiter und stellt den Fokus oben auf den ersten Punkt'
      : 'springt in den Reiter an die zuletzt verlassene Stelle',
    onSelect: async () => {
      const w = await knopfDialog({
        titel: bez,
        frage: `Aktuell ${shortcuts.kuerzelText(combo)}. Standard ${shortcuts.kuerzelText(std)}.`,
        knoepfe: [
          { label: 'Neu belegen', wert: 'neu' },
          { label: 'Auf Standard zurücksetzen', wert: 'std' },
          { label: 'Abbrechen', wert: 'ab' },
        ],
      });
      if (w === 'neu') {
        const c = await erfasseKombination();
        if (!c) return;
        if (!shortcuts.istVergebbar(c)) { sprache.sage(`${shortcuts.kuerzelText(c)} ist für die Navigation reserviert.`); return; }
        reiterTasten.setCombo(bereich, nr, frisch, c);
        screen.refresh();
        sprache.sage(`${bez} liegt jetzt auf ${shortcuts.kuerzelText(c)}.`);
      } else if (w === 'std') {
        reiterTasten.reset(bereich, nr, frisch);
        screen.refresh();
        sprache.sage(`${bez} auf Standard zurückgesetzt.`);
      }
    },
  };
}

function reiterBereichScreen(bereich) {
  return {
    title: '',
    build() {
      this.title = `Reiter-Tasten ${reiterTasten.bereichName(bereich)}`;
      const items = [];
      for (const r of reiterTasten.liste(bereich)) {
        items.push(reiterEintrag(bereich, r.nr, r.name, false));
        items.push(reiterEintrag(bereich, r.nr, r.name, true));
      }
      return menuScreen({
        title: this.title,
        subtitle: 'Jede Funktion hat eine eigene Taste. Enter belegt neu oder setzt auf Standard zurück. Escape zurück.',
        items, filter: false,
      }).build();
    },
  };
}

// --- Audio-Schnelltasten (Meistertisch) -----------------------------------

function kurztastenBelegungScreen() {
  return {
    title: 'Audio-Schnelltasten',
    build() {
      const items = kurztasten.liste().map(k => ({
        label: `Schnelltaste ${k.nr}: ${shortcuts.kuerzelText(k.combo)}`,
        hint: 'Enter: neu belegen oder auf Standard zurücksetzen',
        onSelect: async () => {
          const w = await knopfDialog({
            titel: `Schnelltaste ${k.nr}`,
            frage: `Aktuell ${shortcuts.kuerzelText(k.combo)}. Standard ${shortcuts.kuerzelText(k.std)}.`,
            knoepfe: [
              { label: 'Neu belegen', wert: 'neu' },
              { label: 'Auf Standard zurücksetzen', wert: 'std' },
              { label: 'Abbrechen', wert: 'ab' },
            ],
          });
          if (w === 'neu') {
            const c = await erfasseKombination();
            if (!c) return;
            if (!shortcuts.istVergebbar(c)) { sprache.sage(`${shortcuts.kuerzelText(c)} ist für die Navigation reserviert.`); return; }
            kurztasten.setCombo(k.nr, c);
            screen.refresh();
            sprache.sage(`Schnelltaste ${k.nr} liegt jetzt auf ${shortcuts.kuerzelText(c)}.`);
          } else if (w === 'std') {
            kurztasten.reset(k.nr);
            screen.refresh();
            sprache.sage(`Schnelltaste ${k.nr} auf Standard zurückgesetzt.`);
          }
        },
      }));
      return menuScreen({
        title: 'Audio-Schnelltasten (Meistertisch)',
        subtitle: 'Die 24 Tasten für die Audio-Schnelltasten (Block 1 mit Strg, Block 2 mit Strg und Umschalt). Was jede Taste abspielt, legst du im Meistertisch unter F12, Bibliothek, Kurztasten fest. Escape zurück.',
        items, filter: false,
      }).build();
    },
  };
}

// --- Tasten der beiden Tische ---------------------------------------------

function tastenAbenteuerScreen() {
  return {
    title: 'Tasten Abenteuertisch',
    build() {
      const items = [
        { label: 'Reiter-Tasten (F1 bis F12)', hint: 'jede Reiter-Funktion einzeln umbelegen', onSelect: () => screen.push(reiterBereichScreen('abenteuer')) },
      ];
      for (const k of shortcuts.belegbareListe('abenteuer')) items.push(kuerzelEintrag(k));
      items.push(festeZeile('Spieler-Audio (Zuhören)', 'F12', 'Der Audio-Reiter des Abenteuertisches: Schlüssel eingeben und den Tisch des Meisters anhören.'));
      return menuScreen({
        title: 'Tasten Abenteuertisch',
        subtitle: 'Diese Tasten wirken nur am Abenteuertisch mit geladenem Abenteuer. Escape zurück.',
        items, filter: false,
      }).build();
    },
    onShow() { sprache.sage('Tasten Abenteuertisch. Sie wirken nur mit geladenem Abenteuer.'); },
  };
}

function tastenMeisterScreen() {
  return {
    title: 'Tasten Meistertisch',
    build() {
      const items = [
        { label: 'Reiter-Tasten (F1 bis F12)', hint: 'jede Reiter-Funktion einzeln umbelegen', onSelect: () => screen.push(reiterBereichScreen('meister')) },
        { label: 'Audio-Schnelltasten', hint: 'Strg 1 bis Strg Akzent und dieselben mit AltGr, frei umbelegbar', onSelect: () => screen.push(kurztastenBelegungScreen()) },
      ];
      for (const k of shortcuts.belegbareListe('meister')) items.push(kuerzelEintrag(k));
      items.push(festeZeile('Meister-Audio (Senden)', 'F12', 'Der Audio-Reiter des Meistertisches: Bibliothek, Playlists, Schlüssel und Senden.'));
      items.push(festeZeile('Privates Vorhören', 'Strg und Eingabetaste', 'Im Audio-Bereich: Datei nur für den Meister anhören, der Spieler-Stream läuft unverändert weiter.'));
      items.push(festeZeile('Klänge stoppen', 'Strg F12', 'Stoppt alle laufenden Klänge (Kanäle, Playlist, Vorhören). Das Radio-Senden läuft weiter.'));
      return menuScreen({
        title: 'Tasten Meistertisch',
        subtitle: 'Diese Tasten wirken nur am Meistertisch mit geladenem Meisterabenteuer. Escape zurück.',
        items, filter: false,
      }).build();
    },
    onShow() { sprache.sage('Tasten Meistertisch. Sie wirken nur mit geladenem Meisterabenteuer.'); },
  };
}

// --- Diagnose -------------------------------------------------------------

// Welche Dienste laufen gerade? Nach dem Verlassen eines Tisches muss die Liste
// leer sein (Release-Prüfung gegen heimliche Dauerläufer).
function zeigeDienste() {
  import('../core/modul.js').then((m) => {
    const liste = m.aktiveDienste();
    sprache.sage(liste.length ? `${liste.length} aktive Dienste: ${liste.join(', ')}.` : 'Keine aktiven Dienste. Alles ruhig.');
  }).catch(() => sprache.sage('Diagnose nicht verfügbar.'));
}

// --- Einstieg -------------------------------------------------------------

export function build() {
  return menuScreen({
    title: 'Optionen',
    subtitle: 'Nach Themen sortiert: Sprachausgabe und Schrift, Audio, Tastenbelegung. Escape kehrt zurück.',
    items: [
      {
        label: 'Sprachausgabe und Schrift',
        hint: 'Ansagen ein oder aus, Schriftgröße',
        detail: 'Die gesprochenen Ansagen ein- oder ausschalten und die Schriftgröße des ganzen Programms stellen.',
        onSelect: () => screen.push(anzeigeScreen()),
      },
      {
        label: 'Audio und Lautstärke',
        hint: 'Bedien-Töne, Lautstärken und die Übertragung zu den Spielern',
        detail: 'Bedien-Töne ein oder aus, ihre Lautstärke, die Anwendungslautstärke über alles Hörbare und die Qualität der Radio-Übertragung.',
        onSelect: () => screen.push(audioScreen()),
      },
      {
        label: 'Tastenbelegung',
        hint: 'alle Tasten, nach Bereichen getrennt umbelegen',
        detail: 'Hier liegen alle Tasten beisammen: die überall gültigen, die festen zum Nachlesen und je ein Untermenü für Charakterverwaltung, Abenteuertisch und Meistertisch.',
        onSelect: () => screen.push(tastenbelegungScreen()),
      },
      {
        label: 'Neuerungen',
        hint: 'Was sich in dieser und den letzten Versionen geändert hat',
        onSelect: () => zeigePatchnotes(),
      },
      {
        label: 'Über Skularis',
        hint: 'Programm-Informationen, Zeile für Zeile lesbar',
        onSelect: () => zeigeUeber(),
      },
      {
        label: 'Diagnose: laufende Dienste',
        hint: 'zeigt registrierte Dienste des aktiven Moduls; nach Tischverlassen leer',
        detail: 'Sagt an, welche Hintergrunddienste gerade registriert sind. Nach dem Verlassen eines Tisches muss die Liste leer sein.',
        onSelect: () => zeigeDienste(),
      },
    ],
    filter: false,
  });
}
