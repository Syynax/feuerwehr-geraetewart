import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { DATA_FILE } from './config';
import { BERICHTE_BYTES, BERICHTE_JE_PRUEFUNG, BILDER_JE_EINTRAG, BILD_ID, alleDateien, type Ablage } from './domain/bildregeln';
import type { NeuerBericht } from './domain/bestand';
import { Eingabefehler, liste, objekt, text } from './domain/eingabe';
import { lade } from './speicher';
import { sicherungsOrdner } from './utils/sicherung';

/**
 * Bilder und Prüfberichte liegen als einzelne Dateien neben dem Bestand, im Bestand steht nur ihre ID.
 * Bilder verkleinert der Browser vor dem Hochladen.
 */
const ORDNER = path.join(path.dirname(DATA_FILE), 'bilder');
const MAX_BYTES = 3 * 1024 * 1024;
const AUFRAEUMEN_MS = 24 * 60 * 60 * 1000;

type Art = Ablage['art'];

function pfad(id: string, art: Art): string {
  if (!BILD_ID.test(id)) throw new Eingabefehler('Dieses Bild gibt es nicht.', 404);
  return path.join(ORDNER, `${id}.${art}`);
}

function entschluessle(wert: unknown, art: Art): Buffer {
  const [was, hoechstens] = art === 'pdf' ? ['Der Prüfbericht', BERICHTE_BYTES] as const : ['Das Bild', MAX_BYTES] as const;
  if (typeof wert !== 'string' || wert.length > hoechstens * 1.4) throw new Eingabefehler(`${was} ist zu groß.`, 413);
  const inhalt = Buffer.from(wert, 'base64');
  // Nur echte JPEG- und PDF-Dateien: Sie werden später wieder an Browser ausgeliefert.
  if (art === 'pdf') {
    if (inhalt.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Eingabefehler('Das ist keine PDF-Datei.');
    return inhalt;
  }
  if (inhalt.length < 4 || inhalt[0] !== 0xff || inhalt[1] !== 0xd8 || inhalt[2] !== 0xff) throw new Eingabefehler('Das ist kein Bild im Format JPEG.');
  return inhalt;
}

async function schreibe(id: string, art: Art, inhalt: Buffer): Promise<void> {
  await fs.mkdir(ORDNER, { recursive: true });
  // Über eine Nebendatei, damit nie ein halbes Bild liegen bleibt.
  const tmp = `${pfad(id, art)}.tmp`;
  await fs.writeFile(tmp, inhalt);
  await fs.rename(tmp, pfad(id, art));
}

const pruefsumme = (inhalt: Buffer): string => crypto.createHash('sha256').update(inhalt).digest('hex');

/** Prüft alle, bevor das erste gespeichert wird. Liefert die neuen IDs mit der Prüfsumme der Datei. */
export async function speichereBilder(roh: unknown): Promise<Record<string, string>> {
  const inhalte = liste(roh ?? [], 'Bilder');
  if (inhalte.length > BILDER_JE_EINTRAG) throw new Eingabefehler(`Höchstens ${BILDER_JE_EINTRAG} Bilder je Mangel.`);
  const neu = inhalte.map(w => ({ id: crypto.randomBytes(16).toString('hex'), inhalt: entschluessle(w, 'jpg') }));
  for (const b of neu) await schreibe(b.id, 'jpg', b.inhalt);
  return Object.fromEntries(neu.map(b => [b.id, pruefsumme(b.inhalt)]));
}

/** Prüfberichte und Bilder einer Prüfung. Ob ein Bericht PDF oder Foto ist, entscheidet der Inhalt, nicht der Name. */
export async function speichereBerichte(roh: unknown, bilder?: unknown): Promise<NeuerBericht[]> {
  const eintraege = liste(roh ?? [], 'Prüfberichte').map(w => objekt(w, 'Prüfbericht'));
  if (eintraege.length > BERICHTE_JE_PRUEFUNG) throw new Eingabefehler(`Höchstens ${BERICHTE_JE_PRUEFUNG} Prüfberichte je Prüfung.`);
  const fotos = liste(bilder ?? [], 'Bilder');
  if (fotos.length > BILDER_JE_EINTRAG) throw new Eingabefehler(`Höchstens ${BILDER_JE_EINTRAG} Bilder je Prüfung.`);
  const neu: (Omit<NeuerBericht, 'summe'> & { inhalt: Buffer })[] = eintraege.map(e => {
    const art: Art = typeof e.inhalt === 'string' && e.inhalt.startsWith('/9j/') ? 'jpg' : 'pdf';
    return { datei: crypto.randomBytes(16).toString('hex'), art, name: text(e.name, 'Dateiname', { max: 1000 }).slice(-120) || 'Prüfbericht', inhalt: entschluessle(e.inhalt, art) };
  });
  for (const f of fotos) neu.push({ datei: crypto.randomBytes(16).toString('hex'), art: 'jpg', foto: true, name: 'Bild', inhalt: entschluessle(f, 'jpg') });
  if (neu.reduce((s, b) => s + b.inhalt.length, 0) > BERICHTE_BYTES) throw new Eingabefehler(`Die Dateien sind zusammen größer als ${BERICHTE_BYTES / 1024 / 1024} MB.`, 413);
  for (const b of neu) await schreibe(b.datei, b.art, b.inhalt);
  return neu.map(({ inhalt, ...b }) => ({ ...b, summe: pruefsumme(inhalt) }));
}

/** null, wenn die Datei fehlt – etwa nach dem Einspielen einer Sicherung ohne Bilder. */
export async function liesBild(id: string, art: Art = 'jpg'): Promise<Buffer | null> {
  try {
    return await fs.readFile(pfad(id, art));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Nach dem Einspielen einer Sicherung. Vorhandene Bilder bleiben, wie sie sind. Liefert, ob es gefehlt hat. */
export async function stelleBildWiederHer(id: string, art: Art, wert: unknown, summe?: string): Promise<boolean> {
  const inhalt = entschluessle(wert, art);
  if (summe && pruefsumme(inhalt) !== summe) throw new Eingabefehler('Diese Datei ist nicht mehr die ursprüngliche.', 409);
  if (await liesBild(id, art)) return false;
  await schreibe(id, art, inhalt);
  return true;
}

export async function loescheBilder(ids: string[], art: Art = 'jpg'): Promise<void> {
  for (const id of ids) await fs.rm(pfad(id, art), { force: true });
}

/**
 * Löscht Bilder, die weder im Bestand noch in einer der Sicherungen daneben vorkommen. Solange eine Sicherung sie nennt,
 * bleiben sie, sonst fehlten sie nach dem Einspielen. Ist etwas nicht lesbar, wird nichts gelöscht.
 */
export async function raeumeBilder(jetzt = Date.now()): Promise<number> {
  const dateien = (await fs.readdir(ORDNER).catch(() => [])).filter(n => /^[0-9a-f]{32}\.(jpg|pdf)(\.tmp)?$/.test(n));
  if (dateien.length === 0) return 0;
  const gebraucht = new Set(alleDateien(await lade()).map(a => a.id));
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
    if ((!n.endsWith('.tmp') && gebraucht.has(n.slice(0, 32))) || jetzt - (await fs.stat(datei)).mtimeMs < AUFRAEUMEN_MS) continue;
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
