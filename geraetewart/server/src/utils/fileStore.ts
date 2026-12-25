import fs from 'fs/promises';
import { constants as fsConstants } from 'fs';
import path from 'path';

// In-memory mutex per file path — serializes concurrent read-modify-write operations
const locks = new Map<string, Promise<void>>();

/** Wie viele Schreibvorgänge gerade laufen – fürs saubere Herunterfahren. */
let offeneSchreibvorgaenge = 0;

export function laufendeSchreibvorgaenge(): number {
  return offeneSchreibvorgaenge;
}

export async function withFileLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(filePath) ?? Promise.resolve();

  let resolve: () => void;
  const current = new Promise<void>(r => { resolve = r; });
  locks.set(filePath, current);

  await previous;
  offeneSchreibvorgaenge++;
  try {
    return await fn();
  } finally {
    offeneSchreibvorgaenge--;
    resolve!();
    if (locks.get(filePath) === current) {
      locks.delete(filePath);
    }
  }
}

/**
 * Räumt die Nebendatei eines abgebrochenen Schreibvorgangs weg. Sie ist immer
 * unvollständig – die echte Datei ist dann noch der Stand von davor.
 */
export async function raeumeAbbruchReste(filePath: string): Promise<boolean> {
  try {
    await fs.unlink(`${filePath}.tmp`);
    return true;
  } catch {
    return false;
  }
}

/** Wird geworfen, wenn eine vorhandene Datei nicht lesbar ist. */
export class DatenDefektError extends Error {
  constructor(public readonly datei: string, public readonly ursache: unknown) {
    super(`Die Datei ${datei} ist vorhanden, aber nicht lesbar: ${ursache instanceof Error ? ursache.message : ursache}`);
    this.name = 'DatenDefektError';
  }
}

/** Zeitstempel für Dateinamen – dieselbe Form wie bei den Import-Sicherungen. */
export const dateiStempel = (): string => new Date().toISOString().replace(/[:.]/g, '-');

/**
 * Legt eine beschädigte Datei unverändert als `<datei>.defekt-<zeitstempel>`
 * daneben ab und gibt den neuen Pfad zurück.
 *
 * Kopiert statt verschoben: Scheitert der anschliessende Schreibvorgang, bleibt
 * die defekte Datei an ihrem Platz und das Add-on verweigert weiterhin das
 * Schreiben – statt mit einem leeren Bestand weiterzumachen.
 */
export async function legeDefekteDateiBeiseite(filePath: string): Promise<string> {
  const ziel = `${filePath}.defekt-${dateiStempel()}`;
  // COPYFILE_EXCL: eine bereits beiseitegelegte Datei wird nie überschrieben.
  await fs.copyFile(filePath, ziel, fsConstants.COPYFILE_EXCL);
  return ziel;
}

/**
 * Zwischenspeicher der geparsten Datei.
 *
 * Jede Anzeige im Frontend liest den kompletten Datenbestand; ein einziger
 * Klick löste bisher ein knappes Dutzend vollständiger
 * Lese- und Parse-Vorgänge aus. Der Vergleich von Änderungszeit und Grösse
 * kostet einen `stat`, das Parsen dagegen die ganze Datei.
 *
 * Über `stat` statt eines eigenen Zählers, damit auch eine von aussen
 * ausgetauschte Datei erkannt wird – etwa wenn jemand eine Sicherung
 * zurückkopiert, während das Add-on läuft.
 */
const parseCache = new Map<string, { mtimeMs: number; size: number; daten: unknown }>();

/** Zwischenspeicher einer Datei verwerfen. */
export function verwerfeCache(filePath: string): void {
  parseCache.delete(filePath);
}

/**
 * Lädt eine JSON-Datei.
 *
 * Der Fallback greift **nur**, wenn die Datei gar nicht existiert – also beim
 * allerersten Start. Ist sie vorhanden, aber beschädigt, wird geworfen statt
 * stillschweigend mit leerem Bestand weiterzulaufen: sonst würde die nächste
 * Buchung den leeren Stand über die noch reparierbare Datei schreiben und der
 * gesamte Bestand wäre weg.
 *
 * `beimLesen` bekommt den Text, sobald er wirklich von der Platte kommt.
 */
export async function loadJsonFile<T>(filePath: string, fallback: T, beimLesen?: (raw: string) => void): Promise<T> {
  let stand: { mtimeMs: number; size: number } | null = null;
  try {
    const info = await fs.stat(filePath);
    stand = { mtimeMs: info.mtimeMs, size: info.size };

    const gecacht = parseCache.get(filePath);
    if (gecacht && gecacht.mtimeMs === stand.mtimeMs && gecacht.size === stand.size) {
      // Tiefe Kopie: Die Aufrufer verändern die Daten (Buchen, Storno …).
      // Ohne Kopie würden sie in den Zwischenspeicher zurückschlagen.
      return structuredClone(gecacht.daten) as T;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return fallback;
    throw new DatenDefektError(filePath, err);
  }

  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return fallback;
    throw new DatenDefektError(filePath, err);
  }

  beimLesen?.(raw);

  // Leere Datei: kann durch einen abgebrochenen Schreibvorgang entstehen.
  // Sie ist nicht "kein Bestand", sondern ein Defekt.
  if (raw.trim() === '') {
    throw new DatenDefektError(filePath, new Error('Die Datei ist leer'));
  }

  let daten: T;
  try {
    daten = JSON.parse(raw) as T;
  } catch (err) {
    throw new DatenDefektError(filePath, err);
  }

  if (stand) {
    parseCache.set(filePath, { ...stand, daten });
    return structuredClone(daten);
  }
  return daten;
}

/**
 * Schreibt atomar und dauerhaft: erst in eine Nebendatei, die auf die Platte
 * durchgereicht wird, dann umbenennen. Ein Absturz oder ein gestopptes Add-on
 * mitten im Schreiben lässt damit immer die alte, vollständige Datei zurück –
 * nie eine halbe.
 */
export const saveJsonFile = (filePath: string, data: unknown): Promise<void> => schreibeText(filePath, alsText(data));

export const alsText = (data: unknown): string => JSON.stringify(data, null, 2);

export async function schreibeText(filePath: string, inhalt: string): Promise<void> {
  const tmpPath = `${filePath}.tmp`;

  // Der alte Stand ist ab jetzt überholt – auch falls das Schreiben scheitert.
  verwerfeCache(filePath);

  const datei = await fs.open(tmpPath, 'w');
  try {
    await datei.writeFile(inhalt, 'utf-8');
    // Ohne fsync liegt der Inhalt nur im Cache des Betriebssystems und wäre bei
    // einem Stromausfall trotz erfolgreichem rename weg.
    await datei.sync();
  } finally {
    await datei.close();
  }

  await fs.rename(tmpPath, filePath);

  // Auch das Verzeichnis muss durchgereicht werden, damit der neue Name hält.
  try {
    const verzeichnis = await fs.open(path.dirname(filePath), 'r');
    try {
      await verzeichnis.sync();
    } finally {
      await verzeichnis.close();
    }
  } catch {
    // Auf manchen Dateisystemen (u.a. Windows) lässt sich ein Verzeichnis nicht
    // öffnen. Der rename ist dort trotzdem atomar – kein Grund abzubrechen.
  }
}
