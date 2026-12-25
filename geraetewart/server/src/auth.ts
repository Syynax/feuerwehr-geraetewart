import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { ANMELDE_MODUS, BENUTZER, DATA_FILE, SITZUNGSDAUER_MS } from './config';
import { erzeugeBremse } from './utils/bremse';

/**
 * Anmeldung ohne Session-Store und ohne Cookies: die Sitzung steckt in einem
 * signierten Token, das das Frontend als "Authorization: Bearer …" mitschickt.
 * Unter dem Ingress wechselt der Pfad, ein Cookie-Path liefe dort ins Leere.
 */

const SECRET_DATEI = path.join(path.dirname(DATA_FILE), '.session-secret');

/** Liegt in /data, damit Anmeldungen Neustart und Update überleben. */
function ladeOderErzeugeSecret(): Buffer {
  try {
    const vorhanden = fs.readFileSync(SECRET_DATEI);
    if (vorhanden.length >= 32) return vorhanden;
  } catch {
    /* erster Start */
  }
  const secret = crypto.randomBytes(48);
  try {
    fs.mkdirSync(path.dirname(SECRET_DATEI), { recursive: true });
    fs.writeFileSync(SECRET_DATEI, secret, { mode: 0o600 });
  } catch (err) {
    console.warn('Sitzungsschlüssel nicht speicherbar – Anmeldungen gelten nur bis zum Neustart.', err);
  }
  return secret;
}

const SECRET = ladeOderErzeugeSecret();
const signiere = (nutzlast: string) => crypto.createHmac('sha256', SECRET).update(nutzlast).digest('base64url');

/** Vergleich mit konstanter Laufzeit – über den Hash, damit die Länge egal ist. */
function gleich(a: string, b: string): boolean {
  const hash = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

/**
 * Das Passwort fliesst als Fingerabdruck ins Token ein: Wer es in den Optionen
 * ändert, meldet damit auch alle alten Sitzungen ab.
 */
const fingerabdruck = (name: string, passwort: string) => signiere(`pw:${name}:${passwort}`).slice(0, 16);

export function erzeugeToken(name: string): string {
  const passwort = BENUTZER.find(b => b.name === name)?.passwort ?? '';
  const nutzlast = Buffer.from(
    JSON.stringify({ n: name, exp: Date.now() + SITZUNGSDAUER_MS, p: fingerabdruck(name, passwort) }),
  ).toString('base64url');
  return `${nutzlast}.${signiere(nutzlast)}`;
}

/** Benutzername, oder null wenn das Token ungültig oder abgelaufen ist. */
export function pruefeToken(token: string | undefined): string | null {
  const [nutzlast, signatur] = token?.split('.') ?? [];
  if (!nutzlast || !signatur || !gleich(signiere(nutzlast), signatur)) return null;
  try {
    const { n, exp, p } = JSON.parse(Buffer.from(nutzlast, 'base64url').toString('utf-8')) as Record<string, unknown>;
    if (typeof exp !== 'number' || Date.now() > exp) return null;
    const benutzer = BENUTZER.find(b => b.name === n);
    return benutzer && p === fingerabdruck(benutzer.name, benutzer.passwort) ? benutzer.name : null;
  } catch {
    return null;
  }
}

/** Läuft immer alle Einträge durch – die Antwortzeit verrät keine Benutzernamen. */
export function pruefeAnmeldedaten(name: string, passwort: string): string | null {
  let treffer: string | null = null;
  for (const b of BENUTZER) {
    const nameOk = gleich(b.name.toLowerCase(), name.trim().toLowerCase());
    const passwortOk = gleich(b.passwort, passwort);
    if (nameOk && passwortOk) treffer = b.name;
  }
  return treffer;
}

/**
 * Feste Adresse, von der aus der Supervisor Ingress-Anfragen weiterreicht.
 * Header allein genügen nicht: Über den optionalen Port könnte sie jeder setzen.
 */
export function istSupervisor(ip: string | undefined): boolean {
  return ip === '172.30.32.2' || ip === '::ffff:172.30.32.2';
}

export function anmeldungNoetig(req: Request): boolean {
  if (ANMELDE_MODUS === 'aus') return false;
  return !(ANMELDE_MODUS === 'nur_direktzugriff' && istSupervisor(req.socket.remoteAddress));
}

export interface Identitaet {
  /** Anzeigename, kann leer sein. */
  name: string;
  /** Woran die Rechte hängen: "ha:<ID>" oder "login:<Benutzername>". Leer, wenn unbekannt ist, wer da ist. */
  schluessel: string;
}

export const loginSchluessel = (name: string): string => `login:${name.toLowerCase()}`;

/** In Home Assistant angemeldeter Benutzer, vom Supervisor mitgeschickt. */
function haIdentitaet(req: Request): Identitaet {
  if (!istSupervisor(req.socket.remoteAddress)) return { name: '', schluessel: '' };
  const kopf = req.headers['x-remote-user-display-name'] ?? req.headers['x-remote-user-name'];
  const id = req.headers['x-remote-user-id'];
  return {
    // Node liest Header als latin1, der Supervisor schickt UTF-8.
    name: typeof kopf === 'string' ? Buffer.from(kopf, 'latin1').toString('utf-8').trim().slice(0, 80) : '',
    // Ein doppelt gesetzter Kopf käme als "a, b" an und zählt nicht.
    schluessel: typeof id === 'string' && /^[\w-]{1,100}$/.test(id) ? `ha:${id}` : '',
  };
}

/** Wer stellt die Anfrage? null = nicht angemeldet. */
export function identitaet(req: Request): Identitaet | null {
  const kopf = req.headers.authorization;
  const name = pruefeToken(kopf?.startsWith('Bearer ') ? kopf.slice(7).trim() : undefined);
  if (name) return { name, schluessel: loginSchluessel(name) };
  return anmeldungNoetig(req) ? null : haIdentitaet(req);
}

export const loginBremse = erzeugeBremse(10, 15 * 60 * 1000);

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const person = identitaet(req);
  if (person === null) {
    res.status(401).json({ error: 'Nicht angemeldet' });
    return;
  }
  res.locals.wer = person.name || 'Unbekannt';
  res.locals.schluessel = person.schluessel;
  next();
}
