import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { DATA_FILE } from './config';
import { BILDER_JE_MANGEL, BILD_ID, alleBilder } from './domain/bildregeln';
import { Eingabefehler, liste } from './domain/eingabe';
import { lade } from './speicher';
import { sicherungsOrdner } from './utils/sicherung';

/**
 * Bilder an Mängeln liegen als einzelne Dateien neben dem Bestand, im Bestand steht nur ihre ID.
 * Der Browser verkleinert sie vor dem Hochladen.
 */
const ORDNER = path.join(path.dirname(DATA_FILE), 'bilder');
const MAX_BYTES = 3 * 1024 * 1024;
const AUFRAEUMEN_MS = 24 * 60 * 60 * 1000;

function pfad(id: string): string {
  if (!BILD_ID.test(id)) throw new Eingabefehler('Dieses Bild gibt es nicht.', 404);
  return path.join(ORDNER, `${id}.jpg`);
}

function entschluessle(wert: unknown): Buffer {
  if (typeof wert !== 'string' || wert.length > MAX_BYTES * 1.4) throw new Eingabefehler('Das Bild ist zu groß.', 413);
  const inhalt = Buffer.from(wert, 'base64');
  // Nur echte JPEG-Dateien: Sie werden später wieder an Browser ausgeliefert.
  if (inhalt.length < 4 || inhalt[0] !== 0xff || inhalt[1] !== 0xd8 || inhalt[2] !== 0xff) throw new Eingabefehler('Das ist kein Bild im Format JPEG.');
  return inhalt;
}

async function schreibe(id: string, inhalt: Buffer): Promise<void> {
  await fs.mkdir(ORDNER, { recursive: true });
  // Über eine Nebendatei, damit nie ein halbes Bild liegen bleibt.
  const tmp = `${pfad(id)}.tmp`;
  await fs.writeFile(tmp, inhalt);
  await fs.rename(tmp, pfad(id));
}

const pruefsumme = (inhalt: Buffer): string => crypto.createHash('sha256').update(inhalt).digest('hex');

/** Prüft alle, bevor das erste gespeichert wird. Liefert die neuen IDs mit der Prüfsumme der Datei. */
export async function speichereBilder(roh: unknown): Promise<Record<string, string>> {
  const inhalte = liste(roh ?? [], 'Bilder');
  if (inhalte.length > BILDER_JE_MANGEL) throw new Eingabefehler(`Höchstens ${BILDER_JE_MANGEL} Bilder je Mangel.`);
  const neu = inhalte.map(w => ({ id: crypto.randomBytes(16).toString('hex'), inhalt: entschluessle(w) }));
  for (const b of neu) await schreibe(b.id, b.inhalt);
  return Object.fromEntries(neu.map(b => [b.id, pruefsumme(b.inhalt)]));
}

/** null, wenn die Datei fehlt – etwa nach dem Einspielen einer Sicherung ohne Bilder. */
export async function liesBild(id: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(pfad(id));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Nach dem Einspielen einer Sicherung. Vorhandene Bilder bleiben, wie sie sind. Liefert, ob es gefehlt hat. */
export async function stelleBildWiederHer(id: string, wert: unknown, summe?: string): Promise<boolean> {
  const inhalt = entschluessle(wert);
  if (summe && pruefsumme(inhalt) !== summe) throw new Eingabefehler('Dieses Bild ist nicht mehr das ursprüngliche.', 409);
  if (await liesBild(id)) return false;
  await schreibe(id, inhalt);
  return true;
}

export async function loescheBilder(ids: string[]): Promise<void> {
  for (const id of ids) await fs.rm(pfad(id), { force: true });
}

/**
 * Löscht Bilder, die weder im Bestand noch in einer der Sicherungen daneben vorkommen. Solange eine Sicherung sie nennt,
 * bleiben sie, sonst fehlten sie nach dem Einspielen. Ist etwas nicht lesbar, wird nichts gelöscht.
 */
export async function raeumeBilder(jetzt = Date.now()): Promise<number> {
  const dateien = (await fs.readdir(ORDNER).catch(() => [])).filter(n => /^[0-9a-f]{32}\.jpg(\.tmp)?$/.test(n));
  if (dateien.length === 0) return 0;
  const gebraucht = new Set((await lade()).maengel.flatMap(alleBilder));
  const daneben = path.dirname(DATA_FILE);
  const sicherungen = [
    ...(await fs.readdir(daneben)).filter(n => n.startsWith(`${path.basename(DATA_FILE)}.`)).map(n => path.join(daneben, n)),
    ...(await fs.readdir(sicherungsOrdner(DATA_FILE)).catch(() => [])).map(n => path.join(sicherungsOrdner(DATA_FILE), n)),
  ];
  for (const s of sicherungen) for (const [, id] of (await fs.readFile(s, 'utf-8')).matchAll(/"([0-9a-f]{32})"/g)) gebraucht.add(id);
  let geloescht = 0;
  for (const n of dateien) {
    const datei = path.join(ORDNER, n);
    // Frische Dateien gehören vielleicht zu einem Mangel, der gerade erst gespeichert wird.
    if ((n.endsWith('.jpg') && gebraucht.has(n.slice(0, 32))) || jetzt - (await fs.stat(datei)).mtimeMs < AUFRAEUMEN_MS) continue;
    await fs.unlink(datei);
    geloescht++;
  }
  return geloescht;
}

export function starteBilderAufraeumen(): void {
  const lauf = () => void raeumeBilder()
    .then(n => { if (n > 0) console.log(`${n} nicht mehr gebrauchte Bilder gelöscht`); })
    .catch(err => console.warn('Bilder nicht aufgeräumt:', err instanceof Error ? err.message : err));
  lauf();
  setInterval(lauf, AUFRAEUMEN_MS).unref();
}
