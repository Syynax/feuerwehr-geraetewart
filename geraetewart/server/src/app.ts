import compression from 'compression';
import express, { type Response } from 'express';
import helmet from 'helmet';
import path from 'path';
import { angemeldetAls, erzeugeToken, istSupervisor, loginBremse, pruefeAnmeldedaten, requireAuth } from './auth';
import { ANMELDE_MODUS, BENUTZER, FEUERWEHR, PUBLIC_DIR } from './config';
import { dienstName, loescheBenachrichtigung, loescheGruppe, speichereBenachrichtigung, speichereGruppe } from './domain/benachrichtigung';
import * as bestand from './domain/bestand';
import { Eingabefehler, id, liste, objekt } from './domain/eingabe';
import { artikelAnsichten, heute, kennzahlen } from './domain/fristen';
import { importiere } from './domain/importieren';
import { ladeZiele, nachrichtenMoeglich, sendeTest } from './haNachrichten';
import { sharepoint } from './sharepoint';
import { aendere, ersetze, lade } from './speicher';
import type { Daten } from './typen';
import { asyncHandler } from './utils/asyncHandler';
import { sperrText } from './utils/bremse';
import { beispielBestand } from './vorlagen';

export const app = express();

// X-Forwarded-For nur dem Supervisor glauben – sonst liesse sich die
// Anmeldebremse mit einem erfundenen Header umgehen.
app.set('trust proxy', (ip: string) => istSupervisor(ip));

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      // Der Barcode-Leser für Browser ohne eigene Erkennung ist WebAssembly.
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'", 'blob:'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      // Ingress zeigt das Add-on in einem iframe derselben Origin.
      'frame-ancestors': ["'self'"],
      'upgrade-insecure-requests': null,
    },
  },
  // Der optionale direkte Port läuft über http.
  hsts: false,
}));
app.use(compression());

// --- Ohne Anmeldung ----------------------------------------------------

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/sitzung', (req, res) => {
  const name = angemeldetAls(req);
  res.json({
    feuerwehr: FEUERWEHR,
    angemeldet: name !== null,
    benutzer: name ?? '',
    // Ohne Benutzer kommt niemand rein – das soll die Anmeldemaske erklären.
    benutzerFehlen: ANMELDE_MODUS !== 'aus' && BENUTZER.length === 0,
  });
});

app.post('/api/login', express.json({ limit: '10kb' }), (req, res) => {
  const sperre = loginBremse.sperre(req);
  if (sperre > 0) {
    return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${sperrText(sperre)} erneut versuchen.` });
  }
  const { name, passwort } = (req.body ?? {}) as Record<string, unknown>;
  const treffer = typeof name === 'string' && typeof passwort === 'string' ? pruefeAnmeldedaten(name, passwort) : null;
  if (!treffer) {
    loginBremse.fehlschlag(req);
    return res.status(401).json({ error: 'Benutzername oder Passwort stimmt nicht.' });
  }
  loginBremse.zuruecksetzen(req);
  res.json({ token: erzeugeToken(treffer) });
});

// --- Mit Anmeldung -----------------------------------------------------

const api = express.Router();
app.use('/api', requireAuth, express.json({ limit: '30mb' }), api);

const wer = (res: Response): string => res.locals.wer as string;
const nr = (roh: string): number => id(Number(roh));

/** Alles, was die Oberfläche für ihre Listen braucht. */
api.get('/stand', asyncHandler(async (_req, res) => {
  const d = await lade();
  const artikel = artikelAnsichten(d, heute());
  res.json({
    heute: heute(),
    kategorien: d.kategorien,
    standorte: d.standorte,
    artikel,
    maengel: d.maengel,
    pruefungen: d.pruefungen,
    material: d.material,
    reservierungen: d.reservierungen,
    gruppen: d.gruppen,
    benachrichtigungen: d.benachrichtigungen,
    sharepoint: sharepoint.eingerichtet,
    kennzahlen: kennzahlen(artikel, d.material, heute()),
  });
}));

/** Lebenslauf eines Artikels. */
api.get('/artikel/:id/verlauf', asyncHandler(async (req, res) => {
  const d = await lade();
  const aid = nr(req.params.id);
  res.json(d.verlauf.filter(v => v.artikelId === aid).reverse());
}));

type Aktion = (d: Daten, body: unknown, wer: string, id: number) => unknown;
const aktion = (fn: Aktion) => asyncHandler(async (req, res) => {
  const zielId = req.params.id === undefined ? 0 : nr(req.params.id);
  res.json((await aendere(d => fn(d, req.body, wer(res), zielId))) ?? { ok: true });
});

api.post('/artikel', aktion((d, b, w) => bestand.legeArtikelAn(d, b, w)));
api.post('/artikel/serie', aktion((d, b, w) => bestand.legeSerieAn(d, b, w)));
api.put('/artikel/:id', aktion((d, b, w, i) => bestand.aendereArtikel(d, i, b, w)));
api.delete('/artikel/:id', aktion((d, _b, _w, i) => bestand.loescheArtikel(d, i)));
api.post('/artikel/:id/reaktivieren', aktion((d, _b, w, i) => bestand.reaktiviere(d, i, w)));
api.post('/ausgeben', aktion((d, b, w) => bestand.gebeAus(d, b, w)));
api.post('/rueckgabe', aktion((d, b, w) => bestand.nimmZurueck(d, b, w)));
api.post('/umlagern', aktion((d, b, w) => bestand.lagereUm(d, b, w)));
api.post('/ausmustern', aktion((d, b, w) => bestand.mustereAus(d, b, w)));
api.post('/pruefungen', aktion((d, b, w) => bestand.pruefe(d, b, w)));
api.delete('/pruefungen/:id', aktion((d, _b, w, i) => bestand.loeschePruefung(d, i, w)));
api.post('/schlauchpflege', aktion((d, b, w) => bestand.schlauchpflege(d, b, w)));
api.post('/maengel', aktion((d, b, w) => bestand.meldeMangel(d, b, w)));
api.post('/maengel/:id/beheben', aktion((d, b, w, i) => bestand.behebeMangel(d, i, b, w)));
api.post('/standorte', aktion((d, b) => bestand.speichereStandort(d, null, b)));
api.put('/standorte/:id', aktion((d, b, _w, i) => bestand.speichereStandort(d, i, b)));
api.delete('/standorte/:id', aktion((d, _b, _w, i) => bestand.loescheStandort(d, i)));
api.post('/material', aktion((d, b) => bestand.speichereMaterial(d, null, b)));
api.put('/material/:id', aktion((d, b, _w, i) => bestand.speichereMaterial(d, i, b)));
api.delete('/material/:id', aktion((d, _b, _w, i) => bestand.loescheMaterial(d, i)));
api.post('/material/:id/buchen', aktion((d, b, w, i) => bestand.bucheMaterial(d, i, b, w)));
api.post('/reservierungen', aktion((d, b, w) => bestand.reserviere(d, b, w)));
api.delete('/reservierungen/:id', aktion((d, _b, _w, i) => bestand.loescheReservierung(d, i)));
api.post('/kategorien', aktion((d, b) => bestand.speichereKategorie(d, null, b)));
api.put('/kategorien/:id', aktion((d, b, _w, i) => bestand.speichereKategorie(d, i, b)));
api.delete('/kategorien/:id', aktion((d, _b, _w, i) => bestand.loescheKategorie(d, i)));

api.get('/sicherung', asyncHandler(async (_req, res) => {
  res.json(await lade());
}));

api.post('/sicherung', asyncHandler(async (req, res) => {
  const neu = bestand.pruefeDaten(req.body);
  await ersetze(neu);
  console.log(`Sicherung eingespielt: ${neu.artikel.length} Artikel`);
  res.json({ artikel: neu.artikel.length });
}));

api.get('/sharepoint', asyncHandler(async (_req, res) => {
  res.json(await sharepoint.status());
}));
api.post('/sharepoint/hochladen', asyncHandler(async (_req, res) => {
  res.json(await sharepoint.jetzt());
}));

/** Zeigt, was ein Import täte, ohne etwas zu speichern. */
api.post('/import/vorschau', asyncHandler(async (req, res) => {
  res.json(importiere(structuredClone(await lade()), req.body, wer(res)));
}));

api.post('/import', asyncHandler(async (req, res) => {
  const ergebnis = await aendere(d => importiere(d, req.body, wer(res)), true);
  console.log(`Import: ${ergebnis.neu} Artikel neu, ${ergebnis.vorhanden} schon vorhanden`);
  res.json(ergebnis);
}));

api.get('/benachrichtigungen/ziele', asyncHandler(async (_req, res) => {
  res.json({ moeglich: nachrichtenMoeglich(), ziele: nachrichtenMoeglich() ? await ladeZiele() : [] });
}));
api.post('/benachrichtigungen/test', asyncHandler(async (req, res) => {
  await sendeTest([...new Set(liste(objekt(req.body).dienste, 'Geräte').map(dienstName))]);
  res.json({ ok: true });
}));
api.post('/gruppen', aktion((d, b) => speichereGruppe(d, null, b)));
api.put('/gruppen/:id', aktion((d, b, _w, i) => speichereGruppe(d, i, b)));
api.delete('/gruppen/:id', aktion((d, _b, _w, i) => loescheGruppe(d, i)));
api.post('/benachrichtigungen', aktion((d, b) => speichereBenachrichtigung(d, null, b)));
api.put('/benachrichtigungen/:id', aktion((d, b, _w, i) => speichereBenachrichtigung(d, i, b)));
api.delete('/benachrichtigungen/:id', aktion((d, _b, _w, i) => loescheBenachrichtigung(d, i)));

/** Nur solange nichts erfasst ist – echte Daten kann das nie überschreiben. */
api.post('/beispieldaten', aktion(d => {
  if (d.artikel.length > 0) throw new Eingabefehler('Es sind schon Artikel erfasst.', 409);
  Object.assign(d, beispielBestand());
}));

api.use((_req, res) => {
  res.status(404).json({ error: 'Unbekannter Endpunkt' });
});

// --- Oberfläche --------------------------------------------------------

app.use(express.static(PUBLIC_DIR, { index: false, maxAge: '1h' }));
app.get('/', (_req, res) => {
  // Nach einem Update muss sofort die neue Seite kommen, sie verweist auf neue Dateinamen.
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  if (err instanceof Eingabefehler) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Die Datei ist zu groß.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Das ist keine gültige JSON-Datei.' });
  console.error('Serverfehler:', err);
  res.status(500).json({ error: 'Interner Serverfehler – Einzelheiten stehen im Protokoll des Add-ons.' });
});
