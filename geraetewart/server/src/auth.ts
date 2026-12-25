import crypto from 'crypto';
import fs from 'fs';
import { BlockList, isIP } from 'net';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { ANMELDE_MODUS, BENUTZER, DATA_FILE, HA_ANMELDUNG, SITZUNGSDAUER_MS } from './config';
import { haKonto, type HaBenutzer } from './haBenutzer';
import type { Urheber } from './typen';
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

function token(inhalt: object): string {
  const nutzlast = Buffer.from(JSON.stringify({ ...inhalt, exp: Date.now() + SITZUNGSDAUER_MS })).toString('base64url');
  return `${nutzlast}.${signiere(nutzlast)}`;
}

export function erzeugeToken(name: string): string {
  const passwort = BENUTZER.find(b => b.name === name)?.passwort ?? '';
  return token({ n: name, p: fingerabdruck(name, passwort) });
}

export const erzeugeHaToken = (konto: HaBenutzer): string => token({ ha: konto.id });

type Sitzung = { name: string } | { haId: string };

/** Wem das Token gehört, oder null wenn es ungültig oder abgelaufen ist. */
function pruefeToken(token: string | undefined): Sitzung | null {
  const [nutzlast, signatur] = token?.split('.') ?? [];
  if (!nutzlast || !signatur || !gleich(signiere(nutzlast), signatur)) return null;
  try {
    const { n, exp, p, ha } = JSON.parse(Buffer.from(nutzlast, 'base64url').toString('utf-8')) as Record<string, unknown>;
    if (typeof exp !== 'number' || Date.now() > exp) return null;
    if (typeof ha === 'string') return HA_ANMELDUNG ? { haId: ha } : null;
    const benutzer = BENUTZER.find(b => b.name === n);
    return benutzer && p === fingerabdruck(benutzer.name, benutzer.passwort) ? { name: benutzer.name } : null;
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

const eigenesNetz = new BlockList();
for (const [netz, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]] as const) eigenesNetz.addSubnet(netz, bits, 'ipv4');
for (const [netz, bits] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) eigenesNetz.addSubnet(netz, bits, 'ipv6');
/** Netz der Add-ons: Von hier kommen Reverse Proxys und umgeleitete Verbindungen, hinter denen jeder stecken kann. */
const addonNetz = new BlockList();
addonNetz.addSubnet('172.30.32.0', 23, 'ipv4');

/** Sitzt die Person sicher im eigenen Netz? Im Zweifel nein. */
export function istLokal(req: Request): boolean {
  // Über Ingress hat das Home Assistant schon geprüft.
  if (istSupervisor(req.socket.remoteAddress)) return true;
  if (['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip'].some(k => req.headers[k] !== undefined)) return false;
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '').replace(/%.*$/, '');
  const art = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  return isIP(ip) !== 0 && eigenesNetz.check(ip, art) && !addonNetz.check(ip, art);
}

export function anmeldungNoetig(req: Request): boolean {
  if (ANMELDE_MODUS === 'aus') return false;
  return !(ANMELDE_MODUS === 'nur_direktzugriff' && istSupervisor(req.socket.remoteAddress));
}

/** Home Assistant hat die Person schon angemeldet, die Option verlangt es trotzdem noch einmal. */
export const doppelteAnmeldung = (req: Request): boolean => ANMELDE_MODUS === 'immer' && istSupervisor(req.socket.remoteAddress);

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
export async function identitaet(req: Request): Promise<Identitaet | null> {
  const kopf = req.headers.authorization;
  const sitzung = pruefeToken(kopf?.startsWith('Bearer ') ? kopf.slice(7).trim() : undefined);
  if (sitzung && 'name' in sitzung) return { name: sitzung.name, schluessel: loginSchluessel(sitzung.name) };
  if (sitzung) {
    // Jedes Mal nachsehen: In Home Assistant gesperrte Konten verlieren so auch hier den Zugang.
    const konto = await haKonto(sitzung.haId);
    // Derselbe Schlüssel wie über die Seitenleiste, also auch dieselben Rechte.
    if (konto && (!konto.nurLokal || istLokal(req))) return { name: konto.name.slice(0, 80), schluessel: `ha:${konto.id}` };
  }
  return anmeldungNoetig(req) ? null : haIdentitaet(req);
}

export const loginBremse = erzeugeBremse(10, 15 * 60 * 1000);

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  identitaet(req).then(person => {
    if (person === null) {
      res.status(401).json({ error: 'Nicht angemeldet' });
      return;
    }
    res.locals.wer = person.name || 'Unbekannt';
    res.locals.schluessel = person.schluessel;
    const weg: Urheber['weg'] = person.schluessel.startsWith('login:') || req.headers.authorization ? 'Anmeldung' : istSupervisor(req.socket.remoteAddress) ? 'Seitenleiste' : 'Ohne Anmeldung';
    res.locals.weg = weg;
    next();
  }).catch(next);
}
