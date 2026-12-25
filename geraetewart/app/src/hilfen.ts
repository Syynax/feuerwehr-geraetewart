import { barcodesVon } from '../../server/src/domain/nummern';
import type { ArtikelAnsicht, Dringlichkeit, Stand, Status } from './typen';

export const datumDe = (d: string | null): string => (d ? d.slice(0, 10).split('-').reverse().join('.') : '–');

/** "2026-05-01T18:00" (Ortszeit) bzw. ISO-Zeitstempel → "01.05.2026, 18:00" */
export const zeitDe = (z: string): string =>
  new Date(z).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const zahlDe = (n: number): string => n.toLocaleString('de-DE');

/** Übliche Prüfabstände in Monaten. */
export const ABSTAENDE = [3, 6, 12, 24, 36, 60, 72, 120];

export function abstandText(monate: number): string {
  const fest: Record<number, string> = { 0: 'ohne feste Frist', 1: 'monatlich', 3: 'vierteljährlich', 6: 'halbjährlich', 12: 'jährlich' };
  return fest[monate] ?? (monate % 12 === 0 ? `alle ${monate / 12} Jahre` : `alle ${monate} Monate`);
}

/** Eingabefeld → Zahl; leer = null, Komma erlaubt. */
export function zuZahl(text: string): number | null {
  const t = text.trim().replace(',', '.');
  return t === '' ? null : Number(t);
}

export const STATUS_NAME: Record<Status, string> = {
  einsatzbereit: 'Einsatzbereit',
  schmutzig: 'Schmutzig',
  trocknet: 'Trocknet',
  defekt: 'Defekt',
  ausgemustert: 'Ausgemustert',
};

const RANG: Record<Dringlichkeit, number> = { ueberfaellig: 0, bald: 1, ok: 2 };

export interface Termin {
  artikel: ArtikelAnsicht;
  /** null = Ausmusterung statt Prüfung */
  pruefartId: number | null;
  name: string;
  letzte: string | null;
  datum: string | null;
  dringlichkeit: Dringlichkeit;
  nachpruefung: boolean;
}

/** Alle anstehenden Prüfungen und Ausmusterungen eines Artikels, Dringendes zuerst. */
export function termine(a: ArtikelAnsicht): Termin[] {
  const liste: Termin[] = a.faelligkeiten
    // "Ohne feste Frist" hat keinen Termin, "nie geprüft" ist dagegen überfällig.
    .filter(f => f.naechste !== null || f.dringlichkeit !== 'ok')
    .map(f => ({ artikel: a, pruefartId: f.pruefartId, name: f.name, letzte: f.letzte, datum: f.naechste, dringlichkeit: f.dringlichkeit, nachpruefung: f.nachpruefung }));
  if (a.ausmustern) {
    liste.push({ artikel: a, pruefartId: null, name: 'Ausmustern', letzte: null, nachpruefung: false, ...a.ausmustern });
  }
  return liste.sort(nachDringlichkeit);
}

export function nachDringlichkeit(a: Termin, b: Termin): number {
  return RANG[a.dringlichkeit] - RANG[b.dringlichkeit]
    || (a.datum ?? '').localeCompare(b.datum ?? '')
    || nachName(a.artikel, b.artikel);
}

/** Einsatzbereit, an seinem Platz und nichts überfällig? */
export const nichtBereit = (a: ArtikelAnsicht): boolean => a.status !== 'einsatzbereit' || a.ausgabe !== null;
export const ueberfaellig = (a: ArtikelAnsicht): boolean => termine(a).some(t => t.dringlichkeit === 'ueberfaellig');

type Benannt = Pick<ArtikelAnsicht, 'bezeichnung' | 'nummer'>;

/** Name zuerst, Kennung dahinter – so steht es überall, für Listen gibt es <ArtikelName>. */
export const artikelName = (a: Pick<ArtikelAnsicht, 'bezeichnung' | 'kennung'>): string => (a.kennung ? `${a.bezeichnung} (${a.kennung})` : a.bezeichnung);

/** Alle Namen hintereinander, Gleiches zusammengefasst: „3 × C-Druckschlauch, Steckleiter“. */
export function aufzaehlung(artikel: ArtikelAnsicht[]): string {
  const anzahl = new Map<string, number>();
  for (const a of artikel) anzahl.set(artikelName(a), (anzahl.get(artikelName(a)) ?? 0) + 1);
  return [...anzahl].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(', ');
}

export const nachName = (a: Benannt, b: Benannt): number =>
  a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }) || a.nummer.localeCompare(b.nummer, 'de', { numeric: true });

export const standortName = (stand: Stand, id: number | null): string =>
  stand.standorte.find(s => s.id === id)?.name ?? 'Ohne Standort';

export const ort = (stand: Stand, a: ArtikelAnsicht): string =>
  standortName(stand, a.standortId) + (a.fach ? ` · ${a.fach}` : '');

export function passt(stand: Stand, a: ArtikelAnsicht, suche: string): boolean {
  const heu = [
    a.nummer, ...barcodesVon(a), a.bezeichnung, a.hersteller, a.seriennummer, a.fach, a.bemerkung, a.ausgabe?.an,
    standortName(stand, a.standortId), stand.kategorien.find(k => k.id === a.kategorieId)?.name,
  ].join(' ').toLowerCase();
  return suche.toLowerCase().split(/\s+/).every(wort => heu.includes(wort));
}

/** Gescannter oder getippter Code: Nummer und Barcode zählen gleich. */
export function findeCode(stand: Stand, code: string): ArtikelAnsicht | undefined {
  const c = code.trim().toLowerCase();
  return c ? stand.artikel.find(a => [a.nummer, ...barcodesVon(a)].some(x => x.toLowerCase() === c)) : undefined;
}

export function ladeHerunter(name: string, inhalt: BlobPart | BlobPart[], typ: string): void {
  const url = URL.createObjectURL(new Blob([inhalt].flat(), { type: typ }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** CSV für deutsches Excel: Semikolon und BOM. */
export function ladeCsv(name: string, kopf: string[], zeilen: (string | number | null)[][]): void {
  const feld = (w: string | number | null) => {
    let t = typeof w === 'number' ? String(w).replace('.', ',') : w ?? '';
    // Texte, die Excel als Formel ausführen würde, entschärfen.
    if (typeof w === 'string' && /^[=+\-@\t]/.test(t)) t = `'${t}`;
    return /[";\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  ladeHerunter(name, `\uFEFF${[kopf, ...zeilen].map(z => z.map(feld).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
}
