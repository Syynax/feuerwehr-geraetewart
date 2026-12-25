import type { Aufbewahrung, Daten, ProtokollEintrag } from '../typen';
import { ganzzahl, objekt } from './eingabe';
import { NAMEN } from './vergleich';

/**
 * Was ist nach Ablauf der Fristen zu löschen? Von selbst löscht das Programm nichts: Es zeigt die Liste, ein Administrator
 * bestätigt. Im Protokoll verschwindet nur der Inhalt, die Prüfsummen bleiben, damit die Kette weiter stimmt.
 */

export const AUFBEWAHRUNG = (): Aufbewahrung => ({ nachweiseJahre: 10, ausgabenJahre: 3, sonstigesJahre: 3, zuletzt: null });

export function aufbewahrungFelder(eingabe: unknown): Omit<Aufbewahrung, 'zuletzt'> {
  const roh = objekt(eingabe, 'Aufbewahrung');
  return {
    nachweiseJahre: ganzzahl(roh.nachweiseJahre, 'Jahre für Nachweise', 1, 100), ausgabenJahre: ganzzahl(roh.ausgabenJahre, 'Jahre für Ausgaben', 1, 100),
    sonstigesJahre: ganzzahl(roh.sonstigesJahre, 'Jahre für das Übrige', 1, 100),
  };
}

/** Im Protokoll: Reservierungen, Material, Einstellungen, Rechte. Kategorien, Befähigungen und Vermerke gehören zu den Nachweisen und bleiben. */
const SONSTIGE = new Set(['Reservierung', 'Material', 'Einstellung', 'Benachrichtigung', 'Gruppe', 'Rolle', 'Person', 'Standort']);

/** Beiseitegelegte Kopie und seit wann. */
export interface Kopie { datei: string; am: string }

export interface AbgelaufenesGeraet { id: number; name: string; nummer: string; letztes: string; pruefungen: number; maengel: number }
export interface Abgelaufen {
  geraete: AbgelaufenesGeraet[];
  ausgaben: { verlauf: number[]; protokoll: number[] };
  /** `dateien`: Kopien neben dem Protokoll, siehe `alteKopien` in speicher.ts. */
  sonstiges: { reservierungen: number[]; buchungen: number; protokoll: number[]; dateien: string[] };
}

export const vorJahren = (heute: string, jahre: number): string => `${String(Number(heute.slice(0, 4)) - jahre).padStart(4, '0')}${heute.slice(4)}`;

/** Letztes Ereignis je Gerät. Ab da zählt die Frist, also frühestens ab dem Ausmustern. */
function letzteEreignisse(d: Daten, protokoll: ProtokollEintrag[]): Map<number, string> {
  const letzte = new Map<number, string>();
  const merke = (artikelId: number | null, ...zeiten: (string | null | undefined)[]) => {
    if (artikelId === null) return;
    for (const z of zeiten) if (z && z > (letzte.get(artikelId) ?? '')) letzte.set(artikelId, z);
  };
  for (const v of d.verlauf) merke(v.artikelId, v.zeit);
  for (const p of d.pruefungen) merke(p.artikelId, p.datum, p.eingetragenAm, p.storniert?.am, p.bestaetigt?.am, ...p.fassungen.map(f => f.bis), ...p.berichte.map(b => b.entfernt?.am ?? b.am));
  for (const m of d.maengel) merke(m.artikelId, m.gemeldetAm, m.behobenAm, m.eingetragenAm, ...m.fassungen.map(f => f.bis), ...m.ausgeblendet.map(b => b.am));
  for (const e of protokoll) merke(e.artikelId, e.zeit);
  return letzte;
}

/** Eine Ausgabe ist erst mit der Rückgabe zu Ende. `schluessel` null: beendet sie nur, steht selbst nicht zum Löschen an. */
interface Schritt { artikelId: number; art: 'aus' | 'zurueck'; zeit: string; schluessel: number | null }
function abgelaufeneAusgaben(schritte: Schritt[], grenze: string, laeuft: (artikelId: number) => boolean, letzte: Map<number, string>): number[] {
  const jeArtikel = new Map<number, Schritt[]>();
  for (const s of [...schritte].sort((a, b) => a.zeit.localeCompare(b.zeit))) jeArtikel.set(s.artikelId, [...jeArtikel.get(s.artikelId) ?? [], s]);
  const weg: number[] = [];
  for (const [artikelId, liste] of jeArtikel) {
    let offen: number[] = [];
    const beende = (ende: string) => { if (ende < grenze) weg.push(...offen); offen = []; };
    for (const s of liste) {
      if (s.schluessel !== null) offen.push(s.schluessel);
      if (s.art === 'zurueck') beende(s.zeit);
    }
    if (offen.length > 0 && !laeuft(artikelId)) beende(letzte.get(artikelId) ?? '9999');
  }
  return weg;
}

export function ermittle(d: Daten, protokoll: ProtokollEintrag[], heute: string, kopien: Kopie[] = []): Abgelaufen {
  const { nachweiseJahre, ausgabenJahre, sonstigesJahre } = d.aufbewahrung;
  const [nachweise, ausgaben, sonstiges] = [nachweiseJahre, ausgabenJahre, sonstigesJahre].map(j => vorJahren(heute, j));
  const artikel = new Map(d.artikel.map(a => [a.id, a]));
  const gesperrt = (id: number | null) => id !== null && Boolean(artikel.get(id)?.sperre);
  const letzte = letzteEreignisse(d, protokoll);
  const mitInhalt = protokoll.filter(e => e.inhalt !== null && !gesperrt(e.artikelId));
  const laeuft = (id: number) => Boolean(artikel.get(id)?.ausgabe);

  return {
    geraete: d.artikel.filter(a => a.status === 'ausgemustert' && !a.sperre && letzte.has(a.id) && letzte.get(a.id)! < nachweise).map(a => ({
      id: a.id, name: a.bezeichnung, nummer: a.nummer, letztes: letzte.get(a.id)!.slice(0, 10),
      pruefungen: d.pruefungen.filter(p => p.artikelId === a.id).length, maengel: d.maengel.filter(m => m.artikelId === a.id).length,
    })),
    ausgaben: {
      verlauf: abgelaufeneAusgaben(d.verlauf.filter(v => !gesperrt(v.artikelId)).flatMap((v): Schritt[] => {
        if (v.text.startsWith('Ausgegeben an ')) return [{ artikelId: v.artikelId, art: 'aus', zeit: v.zeit, schluessel: v.id }];
        if (v.text.startsWith('Zurück von ')) return [{ artikelId: v.artikelId, art: 'zurueck', zeit: v.zeit, schluessel: v.id }];
        return v.text.startsWith('Ausgemustert') ? [{ artikelId: v.artikelId, art: 'zurueck', zeit: v.zeit, schluessel: null }] : [];
      }), ausgaben, laeuft, letzte),
      protokoll: abgelaufeneAusgaben(mitInhalt.flatMap((e): Schritt[] => {
        const f = e.art === 'Artikel' ? e.inhalt!.felder.find(x => x.feld === NAMEN.ausgabe) : undefined;
        // Steht im selben Eintrag noch anderes, gehört er zum Gerät und bleibt mit ihm.
        return f ? [{ artikelId: e.artikelId!, art: f.neu === null ? 'zurueck' : 'aus', zeit: e.zeit, schluessel: e.inhalt!.felder.length === 1 ? e.nr : null }] : [];
      }), ausgaben, laeuft, letzte),
    },
    sonstiges: {
      reservierungen: d.reservierungen.filter(r => r.bis < sonstiges).map(r => r.id),
      buchungen: d.material.reduce((s, m) => s + m.buchungen.filter(b => b.zeit < sonstiges).length, 0),
      // Zu Geräten, die es nicht mehr gibt: so lange wie Nachweise. Nach dem Einspielen eines fremden Bestands sind es welche.
      protokoll: mitInhalt.filter(e => (e.artikelId === null ? SONSTIGE.has(e.art) && e.zeit < sonstiges : !artikel.has(e.artikelId) && e.zeit < nachweise)).map(e => e.nr),
      // Darin steht der ganze Bestand von damals, auch das Gesperrte.
      dateien: d.artikel.some(a => a.sperre) ? [] : kopien.filter(k => k.am < nachweise).map(k => k.datei),
    },
  };
}

export const anzahl = (a: Abgelaufen): number =>
  a.geraete.length + a.ausgaben.verlauf.length + a.ausgaben.protokoll.length + a.sonstiges.reservierungen.length + a.sonstiges.buchungen + a.sonstiges.protokoll.length + a.sonstiges.dateien.length;

/** Entfernt es aus dem Bestand. Liefert die Nummern der Protokolleinträge, deren Inhalt noch zu löschen ist. */
export function entferne(d: Daten, a: Abgelaufen, wahl: { geraete: number[]; ausgaben: boolean; sonstiges: boolean }, protokoll: ProtokollEintrag[], heute: string): Set<number> {
  const weg = new Set(a.geraete.filter(g => wahl.geraete.includes(g.id)).map(g => g.id));
  const ohne = <T extends { artikelId: number }>(liste: T[]): T[] => liste.filter(x => !weg.has(x.artikelId));
  const verlauf = new Set(wahl.ausgaben ? a.ausgaben.verlauf : []);
  Object.assign(d, {
    artikel: d.artikel.filter(x => !weg.has(x.id)), pruefungen: ohne(d.pruefungen), maengel: ohne(d.maengel), verlauf: ohne(d.verlauf).filter(v => !verlauf.has(v.id)),
  });
  const nummern = new Set(protokoll.filter(e => e.artikelId !== null && weg.has(e.artikelId) && e.inhalt !== null).map(e => e.nr));
  if (wahl.ausgaben) for (const nr of a.ausgaben.protokoll) nummern.add(nr);
  if (wahl.sonstiges) {
    const grenze = vorJahren(heute, d.aufbewahrung.sonstigesJahre);
    d.reservierungen = d.reservierungen.filter(r => !a.sonstiges.reservierungen.includes(r.id));
    for (const m of d.material) m.buchungen = m.buchungen.filter(b => b.zeit >= grenze);
    for (const nr of a.sonstiges.protokoll) nummern.add(nr);
  }
  return nummern;
}

/** 3, 4, 5, 9 → "3–5, 9". Steht im Vermerk, damit sich fehlende Inhalte später erklären lassen. */
export function bereiche(nummern: Iterable<number>): string {
  const teile: [number, number][] = [];
  for (const n of [...nummern].sort((a, b) => a - b)) {
    const letzter = teile.at(-1);
    if (letzter && letzter[1] === n - 1) letzter[1] = n;
    else teile.push([n, n]);
  }
  return teile.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');
}

/** Einmal im Jahr erinnern, wenn es etwas zu sehen gibt. `beginn`: erster Eintrag im Protokoll. */
export function erinnern(d: Daten, beginn: string | null, heute: string): boolean {
  if (d.aufbewahrung.zuletzt && d.aufbewahrung.zuletzt.am.slice(0, 10) > vorJahren(heute, 1)) return false;
  const kurz = vorJahren(heute, Math.min(d.aufbewahrung.ausgabenJahre, d.aufbewahrung.sonstigesJahre));
  return (beginn !== null && beginn < kurz) || anzahl(ermittle(d, [], heute)) > 0;
}
