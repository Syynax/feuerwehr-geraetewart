import compression from 'compression';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import path from 'path';
import { doppelteAnmeldung, erzeugeHaToken, erzeugeToken, identitaet, istLokal, istSupervisor, loginSchluessel, loginBremse, pruefeAnmeldedaten, requireAuth } from './auth';
import { ANMELDE_MODUS, BENUTZER, DATA_FILE, FEUERWEHR, HA_ANMELDUNG, PUBLIC_DIR } from './config';
import { dienstName, loescheBenachrichtigung, loescheGruppe, speichereBenachrichtigung, speichereGruppe } from './domain/benachrichtigung';
import * as bestand from './domain/bestand';
import { Eingabefehler, id, idListe, janein, liste, objekt } from './domain/eingabe';
import { heute, pruefungBeimWaschen } from './domain/fristen';
import { importiere } from './domain/importieren';
import { darfFristen, stufe, type Bereich, type Ich } from './domain/rechte';
import * as rollen from './domain/rollen';
import { sichtbarerStand, stufeBei } from './domain/sicht';
import { liesBild, loescheBilder, speichereBilder, stelleBildWiederHer } from './bilder';
import { istHaAdmin, ladeHaBenutzer, pruefeHaAnmeldung } from './haBenutzer';
import { ladeZiele, nachrichtenMoeglich, sendeTest } from './haNachrichten';
import { sharepoint } from './sharepoint';
import { aendere, ersetze, lade } from './speicher';
import type { Daten, PersonAnsicht, RechteAnsicht, Stand } from './typen';
import { asyncHandler } from './utils/asyncHandler';
import { sperrText } from './utils/bremse';
import { DatenDefektError } from './utils/fileStore';
import { liesSicherungsdatei, listeSicherungen } from './utils/sicherung';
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

app.get('/api/sitzung', asyncHandler(async (req, res) => {
  const person = await identitaet(req);
  res.json({
    feuerwehr: FEUERWEHR,
    angemeldet: person !== null,
    benutzer: person?.name ?? '',
    // Ohne Benutzer kommt niemand rein – das soll die Anmeldemaske erklären.
    benutzerFehlen: ANMELDE_MODUS !== 'aus' && BENUTZER.length === 0 && !HA_ANMELDUNG,
    haAnmeldung: HA_ANMELDUNG,
    doppelt: doppelteAnmeldung(req),
  });
}));

const FALSCH = 'Benutzername oder Passwort stimmt nicht.';
app.post('/api/login', express.json({ limit: '10kb' }), asyncHandler(async (req, res) => {
  const sperre = loginBremse.sperre(req);
  if (sperre > 0) {
    return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${sperrText(sperre)} erneut versuchen.` });
  }
  const { name, passwort } = (req.body ?? {}) as Record<string, unknown>;
  // Zählt vorab als Fehlversuch: Sonst kämen viele gleichzeitige Anfragen an der Sperre vorbei, während Home Assistant noch prüft.
  loginBremse.fehlschlag(req);
  if (typeof name !== 'string' || typeof passwort !== 'string') return res.status(401).json({ error: FALSCH });
  const eigener = pruefeAnmeldedaten(name, passwort);
  if (eigener) {
    loginBremse.zuruecksetzen(req);
    return res.json({ token: erzeugeToken(eigener) });
  }
  const konto = HA_ANMELDUNG ? await pruefeHaAnmeldung(name, passwort).catch(err => {
    loginBremse.nimmZurueck(req);
    throw err;
  }) : null;
  if (!konto) return res.status(401).json({ error: FALSCH });
  loginBremse.zuruecksetzen(req);
  if (konto.nurLokal && !istLokal(req)) return res.status(403).json({ error: 'Dieses Konto darf sich nur im eigenen Netz anmelden. So ist es in Home Assistant eingestellt.' });
  res.json({ token: erzeugeHaToken(konto) });
}));

// --- Mit Anmeldung -----------------------------------------------------

const api = express.Router();
app.use('/api', requireAuth, express.json({ limit: '30mb' }), api);

const wer = (res: Response): string => res.locals.wer as string;
const nr = (roh: string): number => id(Number(roh));

const schluessel = (res: Response): string => res.locals.schluessel as string;

/**
 * Steht vor allem anderen: Ist der jetzige Bestand beschädigt, hilft nur noch die Sicherung.
 * Wer Administrator ist, lässt sich dann nicht nachlesen – es bleiben die von Home Assistant.
 */
api.post('/sicherung', asyncHandler(async (req, res) => {
  const person = { schluessel: schluessel(res), name: wer(res) };
  const alt = await lade().catch(err => {
    if (err instanceof DatenDefektError) return null;
    throw err;
  });
  const haAdmin = await istHaAdmin(person.schluessel);
  if (!(alt ? rollen.ichVon(alt.rechte, person.schluessel, haAdmin).admin : haAdmin)) throw new Eingabefehler('Dafür fehlt dir das Recht.', 403);
  const neu = bestand.pruefeDaten(req.body);
  rollen.rechteNachEinspielen(alt, neu, person);
  await ersetze(neu);
  console.log(`Sicherung eingespielt: ${neu.artikel.length} Artikel`);
  res.json({ artikel: neu.artikel.length });
}));

// --- Rechte ------------------------------------------------------------

/** Wer seit dem Start da war – so findet der Administrator auch Personen, die Home Assistant nicht verrät. */
const gesehen = new Map<string, string>();

api.use(asyncHandler(async (_req, res, next) => {
  if (schluessel(res) && gesehen.size < 500) gesehen.set(schluessel(res), wer(res));
  if ((await lade()).rechte.aktiv) res.locals.immerAdmin = await istHaAdmin(schluessel(res));
  next();
}));

const ich = (d: Daten, res: Response): Ich => rollen.ichVon(d.rechte, schluessel(res), res.locals.immerAdmin === true);

interface Anfrage { d: Daten; ich: Ich; body: unknown; id: number; schluessel: string; bild: string }
type Regel = (a: Anfrage) => boolean;

/** Jeder Endpunkt nennt seine Regel; ohne sie lässt er sich gar nicht anlegen. */
function verlange(a: Anfrage, regel: Regel): void {
  // Auch bei Unbekanntem dieselbe Antwort, sonst verriete sie, was es gibt.
  if (!a.ich.admin && !regel(a)) throw new Eingabefehler('Dafür fehlt dir das Recht.', 403);
}

const nurAdmin: Regel = () => false;
const ab = (bereich: Bereich, n: number): Regel => a => stufe(a.ich, bereich) >= n;
/** Das Recht muss bei jedem betroffenen Artikel gelten. */
const abBei = (bereich: Bereich, n: number, welche: (a: Anfrage) => unknown[]): Regel => a =>
  welche(a).every(aid => stufeBei(a.d, a.ich, bereich, a.d.artikel.find(x => x.id === aid)) >= n);
const ausPfad = (a: Anfrage) => [a.id];
const ausListe = (a: Anfrage) => idListe(objekt(a.body).ids);
const inKategorie = (n: number): Regel => a => stufeBei(a.d, a.ich, 'bestand', { kategorieId: Number(objekt(a.body).kategorieId) }) >= n;

const anfrage = (d: Daten, req: Request, res: Response): Anfrage => ({
  d, ich: ich(d, res), body: req.body, id: req.params.id === undefined ? 0 : nr(req.params.id), schluessel: schluessel(res),
  bild: req.params.bild ?? '',
});

/** Für alles, was den Bestand nicht über `aktion` ändert. */
const mitRecht = (regel: Regel, fn: (req: Request, res: Response, d: Daten) => Promise<void>) => asyncHandler(async (req, res) => {
  const d = await lade();
  verlange(anfrage(d, req, res), regel);
  await fn(req, res, d);
});

type Aktion = (d: Daten, body: unknown, wer: string, id: number, schluessel: string) => unknown;
const aktion = (regel: Regel, fn: Aktion) => asyncHandler(async (req, res) => {
  const ergebnis = await aendere(d => {
    const a = anfrage(d, req, res);
    verlange(a, regel);
    return fn(d, req.body, wer(res), a.id, a.schluessel);
  });
  // Nur die ID: Das ganze Objekt könnte Verborgenes enthalten, etwa Namen.
  const neu = (ergebnis as { id?: number } | undefined)?.id;
  res.json(neu === undefined ? { ok: true } : { id: neu });
});

// --- Bestand -----------------------------------------------------------

/** Alles, was die Oberfläche für ihre Listen braucht – und die Person sehen darf. */
api.get('/stand', asyncHandler(async (_req, res) => {
  const d = await lade();
  const i = ich(d, res);
  const stand: Stand = {
    ...sichtbarerStand(d, i, schluessel(res), heute()), rechteAktiv: d.rechte.aktiv, sharepoint: i.admin && sharepoint.eingerichtet,
  };
  res.json(stand);
}));

/** Lebenslauf eines Artikels. Darin steht alles im Klartext, auch Namen – also nur, wer das alles auch sonst sieht. */
const verlaufSichtbar: Regel = a => abBei('ausgabe', 1, ausPfad)(a) && abBei('pruefungen', 2, ausPfad)(a) && abBei('maengel', 1, ausPfad)(a);
api.get('/artikel/:id/verlauf', mitRecht(verlaufSichtbar, async (req, res, d) => {
  const aid = nr(req.params.id);
  res.json(d.verlauf.filter(v => v.artikelId === aid).reverse());
}));

api.post('/artikel', aktion(inKategorie(3), (d, b, w) => bestand.legeArtikelAn(d, b, w)));
api.post('/artikel/serie', aktion(inKategorie(3), (d, b, w) => { bestand.legeSerieAn(d, b, w); }));
const fristenErlaubt: Regel = a => {
  const k = a.d.kategorien.find(x => x.id === a.d.artikel.find(y => y.id === a.id)?.kategorieId);
  return k !== undefined && darfFristen(a.ich, k);
};
/** Wer die Fristen nicht ändern darf, ändert auch nicht die Kategorie: Damit gälten andere. */
const ohneFristen: Regel = a => {
  const roh = objekt(a.body);
  const alt = a.d.artikel.find(x => x.id === a.id);
  const neu = a.d.kategorien.find(k => k.id === Number(roh.kategorieId));
  if (!alt || !neu || (fristenErlaubt(a) && darfFristen(a.ich, neu))) return true;
  return alt.kategorieId === neu.id && roh.pruefplan === undefined
    && Object.entries(objekt(roh.startPruefungen ?? {})).every(([p, wert]) => (wert || null) === (alt.startPruefungen[Number(p)] ?? null))
    && (roh.startPruefungen === undefined || Object.keys(alt.startPruefungen).every(p => p in objekt(roh.startPruefungen)));
};
// Beim Wechsel der Kategorie zählt die alte wie die neue.
api.put('/artikel/:id', aktion(a => abBei('bestand', 3, ausPfad)(a) && inKategorie(3)(a) && ohneFristen(a), (d, b, w, i) => bestand.aendereArtikel(d, i, b, w)));
api.post('/artikel/:id/barcodes', aktion(abBei('bestand', 3, ausPfad), (d, b, w, i) => bestand.lerneBarcodeAn(d, i, b, w)));
api.post('/artikel/:id/barcodes/entfernen', aktion(abBei('bestand', 3, ausPfad), (d, b, w, i) => bestand.entferneBarcode(d, i, b, w)));
api.put('/artikel/:id/fristen', aktion(fristenErlaubt, (d, b, w, i) => bestand.aendereFristen(d, i, b, w)));
api.delete('/artikel/:id', aktion(abBei('bestand', 4, ausPfad), (d, _b, _w, i) => bestand.loescheArtikel(d, i)));
api.post('/artikel/:id/reaktivieren', aktion(abBei('bestand', 3, ausPfad), (d, _b, w, i) => bestand.reaktiviere(d, i, w)));
api.post('/ausgeben', aktion(abBei('ausgabe', 2, ausListe), (d, b, w) => bestand.gebeAus(d, b, w)));
api.post('/rueckgabe', aktion(abBei('ausgabe', 2, ausListe), (d, b, w) => bestand.nimmZurueck(d, b, w)));
api.post('/umlagern', aktion(abBei('bestand', 2, ausListe), (d, b, w) => bestand.lagereUm(d, b, w)));
api.post('/ausmustern', aktion(abBei('bestand', 3, ausListe), (d, b, w) => bestand.mustereAus(d, b, w)));
api.post('/pruefungen', aktion(abBei('pruefungen', 3, a => liste(objekt(a.body).auftraege, 'Auswahl').map(x => objekt(x, 'Auswahl').artikelId)),
  (d, b, w) => { bestand.pruefe(d, b, w); }));
const vonPruefung = (a: Anfrage) => [a.d.pruefungen.find(p => p.id === a.id)?.artikelId];
api.put('/pruefungen/:id', aktion(abBei('pruefungen', 4, vonPruefung), (d, b, w, i) => bestand.aenderePruefung(d, i, b, w)));
api.delete('/pruefungen/:id', aktion(abBei('pruefungen', 4, vonPruefung),
  (d, _b, w, i) => bestand.loeschePruefung(d, i, w)));
/** Trägt das Waschen eine Prüfung ein, die dem Gerätewart gehört, braucht es dafür dessen Recht. */
const mitWaschpruefung = (a: Anfrage) => (objekt(a.body).schritt !== 'gewaschen' ? [] : ausListe(a).filter(aid => {
  const x = a.d.artikel.find(y => y.id === aid);
  const k = a.d.kategorien.find(y => y.id === x?.kategorieId);
  return x && k?.pruefungGeraetewart && pruefungBeimWaschen(x, k);
}));
api.post('/schlauchpflege', aktion(a => abBei('pflege', objekt(a.body).schritt === 'schmutzig' ? 2 : 3, ausListe)(a) && abBei('pruefungen', 3, mitWaschpruefung)(a),
  (d, b, w) => bestand.schlauchpflege(d, b, w)));
/** Bilder müssen auf der Platte liegen, bevor der Mangel sie nennt. Klappt der nicht, verschwinden sie wieder. */
const mitBildern = (regel: Regel, fn: (d: Daten, body: unknown, wer: string, id: number, bilder: string[]) => { id: number } | void) =>
  mitRecht(regel, async (req, res) => {
    const bilder = await speichereBilder(objekt(req.body).bilder);
    try {
      const neu = await aendere(d => {
        const a = anfrage(d, req, res);
        verlange(a, regel);
        return fn(d, req.body, wer(res), a.id, bilder);
      });
      res.json(neu ? { id: neu.id } : { ok: true });
    } catch (err) {
      await loescheBilder(bilder);
      throw err;
    }
  });
const vomMangel = (a: Anfrage) => [a.d.maengel.find(m => m.id === a.id)?.artikelId];
const vomBild = (a: Anfrage) => [a.d.maengel.find(m => m.bilder.includes(a.bild))?.artikelId];
api.post('/maengel', mitBildern(abBei('maengel', 2, a => [objekt(a.body).artikelId]), (d, b, w, _i, bilder) => bestand.meldeMangel(d, b, w, bilder)));
api.post('/maengel/:id/bilder', mitBildern(abBei('maengel', 2, vomMangel), (d, _b, w, i, bilder) => bestand.haengeBilderAn(d, i, bilder, w)));
api.get('/bilder/:bild', mitRecht(abBei('maengel', 1, vomBild), async (req, res) => {
  const inhalt = await liesBild(req.params.bild);
  if (!inhalt) throw new Eingabefehler('Dieses Bild ist nicht mehr vorhanden.', 404);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type('jpeg').send(inhalt);
}));
api.delete('/bilder/:bild', mitRecht(abBei('maengel', 3, vomBild), async (req, res) => {
  await aendere(d => {
    verlange(anfrage(d, req, res), abBei('maengel', 3, vomBild));
    bestand.entferneBild(d, req.params.bild, wer(res));
  });
  await loescheBilder([req.params.bild]);
  res.json({ ok: true });
}));
/** Einzeln nach dem Einspielen einer Sicherung, damit nie alle zugleich in den Speicher müssen. */
api.put('/bilder/:bild', mitRecht(nurAdmin, async (req, res, d) => {
  if (!d.maengel.some(m => m.bilder.includes(req.params.bild))) throw new Eingabefehler('Zu diesem Bild gibt es keinen Mangel.', 404);
  await stelleBildWiederHer(req.params.bild, objekt(req.body).inhalt);
  res.json({ ok: true });
}));
api.put('/maengel/:id', aktion(abBei('maengel', 3, vomMangel), (d, b, w, i) => bestand.aendereMangel(d, i, b, w)));
api.post('/maengel/:id/beheben', aktion(abBei('maengel', 3, vomMangel),
  (d, b, w, i) => bestand.behebeMangel(d, i, b, w)));
api.post('/standorte', aktion(ab('standorte', 2), (d, b) => bestand.speichereStandort(d, null, b)));
api.put('/standorte/:id', aktion(ab('standorte', 2), (d, b, _w, i) => bestand.speichereStandort(d, i, b)));
api.delete('/standorte/:id', aktion(ab('standorte', 2), (d, _b, _w, i) => bestand.loescheStandort(d, i)));
api.post('/material', aktion(ab('material', 3), (d, b) => bestand.speichereMaterial(d, null, b)));
api.put('/material/:id', aktion(ab('material', 3), (d, b, _w, i) => bestand.speichereMaterial(d, i, b)));
api.delete('/material/:id', aktion(ab('material', 3), (d, _b, _w, i) => bestand.loescheMaterial(d, i)));
api.post('/material/:id/buchen', aktion(ab('material', 2), (d, b, w, i) => bestand.bucheMaterial(d, i, b, w)));
api.post('/reservierungen', aktion(ab('kalender', 2), (d, b, w, _i, s) => bestand.reserviere(d, b, w, s)));
const eigeneReservierung: Regel = a => ab('kalender', 3)(a)
  || (ab('kalender', 2)(a) && a.schluessel !== '' && a.d.reservierungen.find(r => r.id === a.id)?.angelegtVon === a.schluessel);
api.put('/reservierungen/:id', aktion(eigeneReservierung, (d, b, w, i) => bestand.aendereReservierung(d, i, b, w)));
api.delete('/reservierungen/:id', aktion(eigeneReservierung, (d, _b, _w, i) => bestand.loescheReservierung(d, i)));
api.post('/kategorien', aktion(ab('einstellungen', 1), (d, b) => bestand.speichereKategorie(d, null, b)));
api.put('/kategorien/:id', aktion(ab('einstellungen', 1), (d, b, _w, i) => bestand.speichereKategorie(d, i, b)));
api.delete('/kategorien/:id', aktion(ab('einstellungen', 1), (d, _b, _w, i) => bestand.loescheKategorie(d, i)));

// --- Personen und Rechte -----------------------------------------------

api.get('/rechte', mitRecht(nurAdmin, async (_req, res, d) => {
  const ha = await ladeHaBenutzer();
  const bekannt = new Map([...gesehen].map(([s, name]) => [s, { name, haAdmin: false }]));
  // Mit eigener Anmeldung auch unter Home Assistant zählt nur diese – es sei denn, sie nimmt dessen Zugangsdaten.
  if (ANMELDE_MODUS !== 'immer' || HA_ANMELDUNG) for (const u of ha ?? []) bekannt.set(`ha:${u.id}`, { name: u.name, haAdmin: u.admin });
  for (const b of BENUTZER) bekannt.set(loginSchluessel(b.name), { name: b.name, haAdmin: false });
  if (schluessel(res) && !bekannt.has(schluessel(res))) bekannt.set(schluessel(res), { name: wer(res), haAdmin: false });

  const personen: PersonAnsicht[] = [...bekannt].map(([s, { name, haAdmin }]) => {
    const p = d.rechte.personen.find(x => x.schluessel === s);
    return { schluessel: s, name, haAdmin, admin: p?.admin ?? false, rollenIds: p?.rollenIds ?? [], unbekannt: false };
  });
  for (const p of d.rechte.personen) if (!bekannt.has(p.schluessel)) personen.push({ ...p, haAdmin: false, unbekannt: true });
  const antwort: RechteAnsicht = {
    ...d.rechte, rollen: d.rechte.rollen.length > 0 ? d.rechte.rollen : rollen.standardRollen(d.kategorien),
    personen: personen.sort((a, b) => a.name.localeCompare(b.name, 'de')), ich: schluessel(res), haLesbar: ha !== null,
  };
  res.json(antwort);
}));
const rechteAktion = (fn: Aktion) => aktion(nurAdmin, (d, ...rest) => { rollen.richteEin(d); return fn(d, ...rest); });
api.put('/rechte', rechteAktion((d, b, w, _i, s) => rollen.schalteRechte(d, b, { schluessel: s, name: w })));
api.put('/rechte/personen', rechteAktion((d, b) => rollen.speicherePerson(d, b)));
api.post('/rechte/rollen', rechteAktion((d, b) => rollen.speichereRolle(d, null, b)));
api.put('/rechte/rollen/:id', rechteAktion((d, b, _w, i) => rollen.speichereRolle(d, i, b)));
api.delete('/rechte/rollen/:id', rechteAktion((d, _b, _w, i) => rollen.loescheRolle(d, i)));

// --- Sicherung, Import, Nachrichten ------------------------------------

api.get('/sicherung', mitRecht(nurAdmin, async (_req, res, d) => {
  res.json(d);
}));

api.get('/sicherungen', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await listeSicherungen(DATA_FILE));
}));
api.get('/sicherungen/:name', mitRecht(nurAdmin, async (req, res) => {
  const inhalt = await liesSicherungsdatei(DATA_FILE, req.params.name);
  if (inhalt === null) throw new Eingabefehler('Diese Sicherung gibt es nicht mehr.', 404);
  res.type('json').send(inhalt);
}));

api.get('/sharepoint', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await sharepoint.status());
}));
api.post('/sharepoint/hochladen', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await sharepoint.jetzt());
}));

/** Zeigt, was ein Import täte, ohne etwas zu speichern. */
api.post('/import/vorschau', mitRecht(nurAdmin, async (req, res, d) => {
  res.json(importiere(d, req.body, wer(res)));
}));

api.post('/import', mitRecht(nurAdmin, async (req, res) => {
  const ergebnis = await aendere(d => importiere(d, req.body, wer(res)), true);
  console.log(`Import: ${ergebnis.neu} Artikel neu, ${ergebnis.vorhanden} schon vorhanden`);
  res.json(ergebnis);
}));

api.put('/nummern', aktion(ab('einstellungen', 1), (d, b) => { d.nummernZeigen = janein(objekt(b).zeigen, 'Nummern anzeigen'); }));
api.put('/ausgabe', aktion(ab('einstellungen', 1), (d, b) => { d.ausgabeZeigen = janein(objekt(b).zeigen, 'Ausgeben anzeigen'); }));
api.get('/benachrichtigungen/ziele', mitRecht(ab('einstellungen', 1), async (_req, res) => {
  res.json({ moeglich: nachrichtenMoeglich(), ziele: nachrichtenMoeglich() ? await ladeZiele() : [] });
}));
api.post('/benachrichtigungen/test', mitRecht(ab('einstellungen', 1), async (req, res) => {
  await sendeTest([...new Set(liste(objekt(req.body).dienste, 'Geräte').map(dienstName))]);
  res.json({ ok: true });
}));
api.post('/gruppen', aktion(ab('einstellungen', 1), (d, b) => speichereGruppe(d, null, b)));
api.put('/gruppen/:id', aktion(ab('einstellungen', 1), (d, b, _w, i) => speichereGruppe(d, i, b)));
api.delete('/gruppen/:id', aktion(ab('einstellungen', 1), (d, _b, _w, i) => loescheGruppe(d, i)));
api.post('/benachrichtigungen', aktion(ab('einstellungen', 1), (d, b) => speichereBenachrichtigung(d, null, b)));
api.put('/benachrichtigungen/:id', aktion(ab('einstellungen', 1), (d, b, _w, i) => speichereBenachrichtigung(d, i, b)));
api.delete('/benachrichtigungen/:id', aktion(ab('einstellungen', 1), (d, _b, _w, i) => loescheBenachrichtigung(d, i)));

/** Nur solange nichts erfasst ist – echte Daten kann das nie überschreiben. */
api.post('/beispieldaten', aktion(nurAdmin, d => {
  if (d.artikel.length > 0) throw new Eingabefehler('Es sind schon Artikel erfasst.', 409);
  const neu = beispielBestand();
  rollen.uebernimmRechte(d, neu);
  Object.assign(d, neu);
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
