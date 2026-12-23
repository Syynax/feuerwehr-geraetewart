import { istDatum } from './fristen';

/** Fehler in den Eingaben – die Meldung ist für den Benutzer bestimmt. */
export class Eingabefehler extends Error {
  constructor(meldung: string, public readonly status = 400) {
    super(meldung);
    this.name = 'Eingabefehler';
  }
}

export type Roh = Record<string, unknown>;

export function objekt(wert: unknown, name = 'Eingabe'): Roh {
  if (!wert || typeof wert !== 'object' || Array.isArray(wert)) throw new Eingabefehler(`${name}: Objekt erwartet.`);
  return wert as Roh;
}

export function liste(wert: unknown, name: string): unknown[] {
  if (!Array.isArray(wert)) throw new Eingabefehler(`${name}: Liste erwartet.`);
  return wert;
}

export function text(wert: unknown, name: string, { pflicht = false, max = 200 } = {}): string {
  if (wert !== undefined && wert !== null && typeof wert !== 'string') throw new Eingabefehler(`${name}: Text erwartet.`);
  const t = (wert ?? '').trim();
  if (pflicht && !t) throw new Eingabefehler(`${name} fehlt.`);
  if (t.length > max) throw new Eingabefehler(`${name} ist zu lang (höchstens ${max} Zeichen).`);
  return t;
}

export function zahl(wert: unknown, name: string, min: number, max: number): number {
  if (typeof wert !== 'number' || !Number.isFinite(wert) || wert < min || wert > max) {
    throw new Eingabefehler(`${name}: Zahl zwischen ${min} und ${max} erwartet.`);
  }
  return wert;
}

export function ganzzahl(wert: unknown, name: string, min: number, max: number): number {
  const n = zahl(wert, name, min, max);
  if (!Number.isInteger(n)) throw new Eingabefehler(`${name}: ganze Zahl erwartet.`);
  return n;
}

export const oderNull = <T>(wert: unknown, pruefe: (w: unknown) => T): T | null =>
  wert === null || wert === undefined || wert === '' ? null : pruefe(wert);

export const id = (wert: unknown, name = 'ID'): number => ganzzahl(wert, name, 1, Number.MAX_SAFE_INTEGER);

export function idListe(wert: unknown): number[] {
  const ids = [...new Set(liste(wert, 'Auswahl').map(w => id(w)))];
  if (ids.length === 0) throw new Eingabefehler('Es ist nichts ausgewählt.');
  return ids;
}

export function janein(wert: unknown, name: string): boolean {
  if (typeof wert !== 'boolean') throw new Eingabefehler(`${name}: Ja oder Nein erwartet.`);
  return wert;
}

export function datum(wert: unknown, name: string): string {
  if (typeof wert !== 'string' || !istDatum(wert)) throw new Eingabefehler(`${name}: gültiges Datum erwartet.`);
  return wert;
}

/** Ortszeit ohne Zone, wie sie <input type="datetime-local"> liefert. */
export function zeitpunkt(wert: unknown, name: string): string {
  if (typeof wert !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(wert) || !istDatum(wert.slice(0, 10))) {
    throw new Eingabefehler(`${name}: Datum und Uhrzeit erwartet.`);
  }
  return wert;
}

export function auswahl<T extends string>(wert: unknown, name: string, erlaubt: readonly T[]): T {
  if (!erlaubt.includes(wert as T)) throw new Eingabefehler(`${name}: ungültiger Wert.`);
  return wert as T;
}
