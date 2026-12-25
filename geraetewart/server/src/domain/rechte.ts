import type { ArtikelArt } from '../typen';

/**
 * Wer darf was? Diese Datei benutzen Server und Oberfläche gemeinsam, damit beide dasselbe meinen.
 * Entscheidend ist immer der Server: Er liefert Verborgenes gar nicht erst aus.
 *
 * Je Bereich gibt es Stufen, jede schliesst die vorigen ein. Der Index ist die Stufe.
 */
export const BEREICHE = {
  bestand: { name: 'Schläuche und Geräte', jeArtikel: true, stufen: ['Nicht sichtbar', 'Ansehen', 'Umlagern', 'Anlegen, ändern und ausmustern', 'Auch falsch Angelegtes löschen'] },
  ausgabe: { name: 'Ausgabe an Personen', jeArtikel: true, stufen: ['Namen verborgen', 'Sehen, wer etwas hat', 'Ausgeben und zurücknehmen'] },
  pruefungen: { name: 'Prüfungen', jeArtikel: true, stufen: ['Nicht sichtbar', 'Fristen sehen', 'Auch das Prüfbuch sehen', 'Prüfungen eintragen', 'Auch berichtigen und stornieren'] },
  maengel: { name: 'Mängel', jeArtikel: true, stufen: ['Nicht sichtbar', 'Ansehen', 'Melden', 'Beheben'] },
  pflege: { name: 'Schlauchpflege', jeArtikel: true, stufen: ['Nicht sichtbar', 'Ansehen', 'Gebrauchte Schläuche melden', 'Waschen, prüfen und einlagern'] },
  standorte: { name: 'Fahrzeuge & Lager', jeArtikel: false, stufen: ['Nicht sichtbar', 'Ansehen', 'Anlegen und ändern'] },
  material: { name: 'Material', jeArtikel: false, stufen: ['Nicht sichtbar', 'Ansehen', 'Entnehmen und auffüllen', 'Anlegen und ändern'] },
  kalender: { name: 'Fahrzeugkalender', jeArtikel: false, stufen: ['Nicht sichtbar', 'Ansehen', 'Reservieren', 'Auch fremde Reservierungen löschen'] },
  einstellungen: { name: 'Einstellungen', jeArtikel: false, stufen: ['Nicht sichtbar', 'Kategorien, Fristen und Benachrichtigungen ändern'] },
  protokoll: { name: 'Protokoll', jeArtikel: false, stufen: ['Nicht sichtbar', 'Alles ansehen, auch Namen'] },
} as const;

export type Bereich = keyof typeof BEREICHE;
export const BEREICH_NAMEN = Object.keys(BEREICHE) as Bereich[];
export type Stufen = Record<Bereich, number>;

/** Für welche Artikel eine Rolle gilt; eine Liste nennt Kategorien. */
export type Geltung = 'alle' | ArtikelArt | number[];

export interface Rolle {
  id: number;
  name: string;
  beschreibung: string;
  fuer: Geltung;
  stufen: Stufen;
}

/** Was die angemeldete Person darf. */
export interface Ich {
  /** Darf alles, auch Rechte vergeben und Sicherungen einspielen. Ohne Rechtesystem gilt das für jeden. */
  admin: boolean;
  rollen: Pick<Rolle, 'name' | 'fuer' | 'stufen'>[];
}

type Kat = { id: number; art: ArtikelArt; pruefungGeraetewart: boolean };
export const gilt = (fuer: Geltung, k: Pick<Kat, 'id' | 'art'>): boolean => fuer === 'alle' || (Array.isArray(fuer) ? fuer.includes(k.id) : fuer === k.art);

/** Höchste Stufe aus allen Rollen; bei Artikeln zählen nur Rollen, die für deren Kategorie gelten. */
export function stufe(ich: Ich, bereich: Bereich, kategorie?: Kat): number {
  if (ich.admin) return BEREICHE[bereich].stufen.length - 1;
  const passend = ich.rollen.filter(r => !kategorie || gilt(r.fuer, kategorie));
  // Prüft hier der Gerätewart, bleibt der Schlauchwart beim Zusehen.
  const hoechste = (b: Bereich) => Math.max(0, ...passend.map(r =>
    (b === 'pruefungen' && kategorie?.pruefungGeraetewart && r.fuer === 'schlauch' ? Math.min(2, r.stufen[b]) : r.stufen[b])));
  // Was man nicht sieht, kann man auch nicht prüfen, ausgeben …
  return kategorie && hoechste('bestand') < 1 ? 0 : hoechste(bereich);
}

/** Prüft hier der Gerätewart, darf auch nur die Fristen ändern, wer prüfen darf: „Zuletzt geprüft“ wirkt wie eine Prüfung. */
export const darfFristen = (ich: Ich, k: Kat): boolean =>
  stufe(ich, 'bestand', k) >= 3 && (!k.pruefungGeraetewart || stufe(ich, 'pruefungen', k) >= 3);
