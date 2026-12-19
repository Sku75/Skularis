/**
 * Skularis — Abenteuertisch (Spieler): Verbindung zum Tisch, Post ruht (1.52).
 *
 * Die Post ist stillgelegt. Sie hing an einem zweiten Kanal neben dem Ton, der
 * im Spiel immer wieder Verbindungsmeldungen abgab, obwohl der Ton lief. Der
 * Menuepunkt bleibt als Platzhalter stehen, damit die gewohnte Stelle nicht
 * verschwindet; dahinter passiert nichts mehr.
 *
 * Was hier bleibt, ist das Verbinden mit dem Tisch: ein Schluessel, ein Ton.
 * Alte Nachrichten in Posteingang und Postausgang bleiben in der
 * Abenteuer-Datei gespeichert und gehen nicht verloren.
 */
import * as screen from '../ui/screen.js';
import * as sprache from '../sprache.js';
import { menuScreen } from '../ui/menu-screen.js';
import { textDialog } from '../ui/dialog.js';
import { getAbenteuer } from './state.js';
import * as sitzung from '../net/sitzung.js';
import { comboText } from '../shortcuts.js';

/** Vorschlagsname (der Charaktername) — nur Anzeige, er wird nicht uebertragen. */
export function vorschlagName() { const a = getAbenteuer(); return (a && a.charakter && a.charakter.name) || ''; }

/**
 * Die Spieler-Sitzung aufbauen: Ton des Meisters hoeren. Wird beim Oeffnen des
 * Abenteuers, ueber F12 und von Strg R (Reconnect) genutzt.
 */
export function verbindeSitzung(code, name, radioCb) {
  const eigen = String(name || '').trim() || 'Spieler';
  return sitzung.verbindeSpieler(String(code || '').trim(), eigen,
    radioCb || {
      onVerbunden: () => { sprache.sage('Ton des Meisters verbunden.'); },
      onAufgegeben: () => { sprache.sage(`Wiederverbinden aufgegeben. ${comboText('ab_reconnect') || 'Strg R'} verbindet neu.`); },
    });
}

async function verbinde() {
  const code = await textDialog({ titel: 'Mit dem Tisch verbinden', label: 'Schlüssel vom Meister eingeben. Du hörst dann seinen Ton.' });
  if (code === null || !code.trim()) return;
  verbindeSitzung(code.trim(), vorschlagName() || 'Spieler');
  sprache.sage('Verbinde …');
}

/**
 * Platzhalter-Bildschirm. Erklaert in einer lesbaren Zeile, warum hier nichts
 * mehr steht, und bietet darunter das Verbinden und Trennen des Tons an.
 */
export function meisterpostScreen() {
  return {
    title: 'Post, ruht',
    build() {
      const verbunden = sitzung.aktiv();
      const items = [
        {
          label: 'Die Post ruht.',
          hint: 'der Tisch überträgt nur noch Ton',
          detail: 'Die Post ist seit 1.52 abgeschaltet. Sie lief über einen zweiten Kanal neben dem Ton und meldete im Spiel immer wieder Verbindungsabbrüche, obwohl der Ton einwandfrei lief. Übertragen wird jetzt ausschließlich der Ton des Meisters. Deine alten Nachrichten bleiben in der Abenteuer-Datei gespeichert.',
          onSelect: () => sprache.sage('Die Post ruht. Der Tisch überträgt nur noch Ton.'),
        },
      ];
      if (verbunden) {
        items.push({
          label: 'Verbindung trennen',
          hint: 'beendet den Ton des Meisters',
          detail: 'Trennt die Tonverbindung zum Tisch. Verbinden geht danach hier oder im Audio-Bereich wieder.',
          onSelect: () => { sitzung.trenne(); sprache.sage('Verbindung getrennt.'); screen.refresh(); },
        });
      } else {
        items.push({
          label: 'Mit dem Tisch verbinden',
          hint: 'Schlüssel des Meisters eingeben',
          detail: 'Fragt den Schlüssel des Meisters ab und verbindet dich mit seinem Ton.',
          onSelect: () => verbinde(),
        });
      }
      return menuScreen({
        title: 'Post, ruht',
        subtitle: verbunden ? 'Mit dem Tisch verbunden. Escape zurück.' : 'Nicht verbunden. Escape zurück.',
        items,
      }).build();
    },
    onShow() { sprache.sage(sitzung.aktiv() ? 'Post ruht. Mit dem Tisch verbunden.' : 'Post ruht. Nicht verbunden.'); },
  };
}
