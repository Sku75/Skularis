/**
 * Skularis — Meistertisch F5: Notizen und Ablageregal (Post ruht, 1.52).
 *
 * Die Post ist stillgelegt. Sie hing an einem zweiten PeerJS-Kanal neben dem
 * Ton, der dauernd lief, einen Herzschlag schickte und im Spiel immer wieder
 * Verbindungsmeldungen abgab. Uebertragen wird jetzt ausschliesslich Ton.
 *
 * Geblieben sind die beiden Teile, die nichts mit dem Netz zu tun haben: die
 * Notizen je Charakter und das Ablageregal. Alte Nachrichten im Regal bleiben
 * lesbar. Der Posteingang bleibt in der Meister-Datei gespeichert und geht
 * nicht verloren, er wird nur nicht mehr angezeigt.
 */
import * as screen from '../ui/screen.js';
import * as sprache from '../sprache.js';
import { menuScreen } from '../ui/menu-screen.js';
import { textDialog, knopfDialog } from '../ui/dialog.js';
import { getMeister, speichere } from './state.js';

function kurz(t) { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 50 ? s.slice(0, 50) + '…' : s; }

// --- Ablageregal ---------------------------------------------------------

function ablageScreen() {
  return {
    title: 'Ablage',
    build() {
      const a = getMeister();
      const liste = a.postAblage || [];
      const items = liste.map((m, i) => ({
        label: `Post von ${m.von}`,
        detail: `Post von ${m.von}. ${m.text}`,
        hint: 'öffnen: vorlesen, löschen',
        onSelect: () => screen.push({
          title: `Post von ${m.von}`,
          build() {
            return menuScreen({
              title: `Post von ${m.von}`, subtitle: 'Escape zurück.',
              items: [
                { label: 'Vorlesen', hint: 'liest Absender und Text vor', onSelect: () => sprache.sage(`Post von ${m.von}. ${m.text}`) },
                { label: 'Löschen', hint: 'löscht die Nachricht aus der Ablage, dauerhaft', onSelect: async () => { a.postAblage.splice(i, 1); await speichere(); screen.pop(); sprache.sage('Gelöscht.'); } },
              ],
            }).build();
          },
        }),
      }));
      return menuScreen({ title: 'Ablage', subtitle: 'Das Ablageregal für verschobene Post. Escape zurück.', items, leer: 'Ablage ist leer.' }).build();
    },
    onShow() { sprache.sage('Ablage.'); },
  };
}

// --- Notizen (je Charakter) ----------------------------------------------

function charNotizen(a, name) {
  a.charNotizen = a.charNotizen || {};
  let v = a.charNotizen[name];
  if (typeof v === 'string') v = v.trim() ? [{ text: v.trim(), spieltag: a.spieltag || 1 }] : [];
  if (!Array.isArray(v)) v = [];
  a.charNotizen[name] = v;
  return v;
}

async function bearbeiteNotiz(a, name, i) {
  const eintraege = charNotizen(a, name);
  const e = eintraege[i];
  if (!e) return;
  const w = await knopfDialog({ titel: 'Notiz', frage: e.text, knoepfe: [{ label: 'Bearbeiten', wert: 'edit' }, { label: 'Löschen', wert: 'del' }, { label: 'Zurück', wert: 'zur' }] });
  if (w === 'edit') {
    const t = await textDialog({ titel: 'Notiz bearbeiten', label: 'Notiz', wert: e.text, mehrzeilig: true });
    if (t === null) return;
    e.text = t.trim(); await speichere(); screen.refresh(); sprache.sage('Notiz geändert.');
  } else if (w === 'del') {
    eintraege.splice(i, 1); await speichere(); screen.refresh(); sprache.sage('Notiz gelöscht.');
  }
}

function charNotizScreen(name) {
  return {
    title: '',
    build() {
      const a = getMeister();
      const eintraege = charNotizen(a, name);
      this.title = `Notizen zu ${name}`;
      const items = [
        {
          label: 'Neue Notiz', hint: 'schnell etwas zu diesem Charakter festhalten',
          onSelect: async () => {
            const t = await textDialog({ titel: `Notiz zu ${name}`, label: 'Notiz', mehrzeilig: true });
            if (t === null || !t.trim()) return;
            eintraege.unshift({ text: t.trim(), spieltag: a.spieltag || 1 });
            await speichere(); screen.refresh(); sprache.sage('Notiz gespeichert.');
          },
        },
      ];
      eintraege.forEach((e, i) => items.push({
        label: `Spieltag ${e.spieltag || 1}: ${kurz(e.text)}`,
        hint: 'Enter: bearbeiten oder löschen', detail: e.text,
        onSelect: () => bearbeiteNotiz(a, name, i),
      }));
      return menuScreen({ title: this.title, subtitle: 'Neueste oben. Escape zurück.', items, leer: 'Noch keine Notiz.' }).build();
    },
  };
}

function notizenScreen() {
  return {
    title: 'Notizen',
    build() {
      const a = getMeister();
      const items = (a.charaktere || []).map(c => ({
        label: c.name, hint: 'Notizen zu diesem Charakter',
        onSelect: () => screen.push(charNotizScreen(c.name)),
      }));
      return menuScreen({ title: 'Notizen', subtitle: 'Je Charakter. Escape zurück.', items, leer: 'Noch keine Helden in der Gruppe.' }).build();
    },
    onShow() { sprache.sage('Notizen. Wähle einen Charakter.'); },
  };
}

// --- Hauptbildschirm F5 --------------------------------------------------

export function postkastenScreen() {
  return {
    title: 'Notizen und Ablageregal',
    build() {
      const items = [
        { label: 'Notizen', hint: 'je Charakter', onSelect: () => screen.push(notizenScreen()) },
        { label: 'Ablage', hint: 'Ablageregal für verschobene Post', onSelect: () => screen.push(ablageScreen()) },
        {
          label: 'Die Post ruht.',
          hint: 'der Tisch überträgt nur noch Ton',
          detail: 'Die Post ist seit 1.52 abgeschaltet. Sie lief über einen zweiten Kanal neben dem Ton, hielt eine eigene Verbindung samt Herzschlag offen und meldete im Spiel immer wieder Abbrüche, obwohl der Ton einwandfrei lief. Übertragen wird jetzt ausschließlich dein Ton an die Spieler. Alte Nachrichten im Ablageregal bleiben lesbar.',
          onSelect: () => sprache.sage('Die Post ruht. Der Tisch überträgt nur noch Ton.'),
        },
      ];
      return menuScreen({
        title: 'Notizen und Ablageregal',
        subtitle: 'Notizen je Charakter und das Ablageregal. Escape zurück.',
        items,
      }).build();
    },
    onShow() { sprache.sage('Notizen und Ablageregal.'); },
  };
}
