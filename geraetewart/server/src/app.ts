import compression from 'compression';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import path from 'path';
import { doppelteAnmeldung, erzeugeHaToken, erzeugeToken, identitaet, istLokal, istSupervisor, loginSchluessel, loginBremse, pruefeAnmeldedaten, requireAuth } from './auth';
import { ANMELDE_MODUS, BENUTZER, DATA_FILE, FEUERWEHR, HA_ANMELDUNG, PUBLIC_DIR } from './config';
import { dienstName, loescheBenachrichtigung, loescheGruppe, speichereBenachrichtigung, speichereGruppe } from './domain/benachrichtigung';
import * as bestand from './domain/bestand';
import { befaehigungenVon } from './domain/befaehigung';
import { anzahl, aufbewahrungFelder, bereiche, entferne, erinnern, ermittle, type Abgelaufen } from './domain/aufbewahrung';
import { gibAuskunft } from './domain/auskunft';
import { alleDateien } from './domain/bildregeln';
import { pruefeAuftrag, type Umfang } from './domain/nachweis';
import { Eingabefehler, datum, id, idListe, janein, liste, objekt, text, type Roh } from './domain/eingabe';
import { heute, plusTage } from './domain/fristen';
import { importiere } from './domain/importieren';
import { entferneSchlaeuche, stelleUm } from './domain/schlaeuche';
import { darfFristen, stufe, type Bereich, type Ich } from './domain/rechte';
import * as rollen from './domain/rollen';
import { sichtbarerStand, stufeBei } from './domain/sicht';
import { fuehreSicherungZusammen } from './domain/zusammenfuehren';
import { liesAnmeldungen, merkeAnmeldung } from './anmeldungen';
import { liesBild, loescheBilder, speichereBerichte, speichereBilder, stelleBildWiederHer } from './bilder';
import { istHaAdmin, ladeHaBenutzer, pruefeHaAnmeldung } from './haBenutzer';
import { ladeZiele, nachrichtenMoeglich, sendeTest } from './haNachrichten';
import { baueNachweis, findeNachweis } from './nachweis';
import { protokoll, sha256, vermerk } from './protokoll';
import { sharepoint } from './sharepoint';
import { aendere, alteKopien, ersetze, lade, loescheAbgelaufenes, uebernimmProtokoll, vermerke } from './speicher';
import type { AufbewahrungAnsicht, Daten, Einspielvorschau, PersonAnsicht, PrueferAnsicht, RechteAnsicht, Stand, Urheber } from './typen';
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
    await merkeAnmeldung({ name: '', konto: '', ergebnis: 'gesperrt' });
    return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${sperrText(sperre)} erneut versuchen.` });
  }
  const { name, passwort } = (req.body ?? {}) as Record<string, unknown>;
  // Zählt vorab als Fehlversuch: Sonst kämen viele gleichzeitige Anfragen an der Sperre vorbei, während Home Assistant noch prüft.
  loginBremse.fehlschlag(req);
  if (typeof name !== 'string' || typeof passwort !== 'string') return res.status(401).json({ error: FALSCH });
  const eigener = pruefeAnmeldedaten(name, passwort);
  if (eigener) {
    loginBremse.zuruecksetzen(req);
    await merkeAnmeldung({ name: eigener, konto: loginSchluessel(eigener), ergebnis: 'angemeldet' });
    return res.json({ token: erzeugeToken(eigener) });
  }
  const konto = HA_ANMELDUNG ? await pruefeHaAnmeldung(name, passwort).catch(err => {
    loginBremse.nimmZurueck(req);
    throw err;
  }) : null;
  if (!konto) return res.status(401).json({ error: FALSCH });
  loginBremse.zuruecksetzen(req);
  if (konto.nurLokal && !istLokal(req)) return res.status(403).json({ error: 'Dieses Konto darf sich nur im eigenen Netz anmelden. So ist es in Home Assistant eingestellt.' });
  await merkeAnmeldung({ name: konto.name, konto: `ha:${konto.id}`, ergebnis: 'angemeldet' });
  res.json({ token: erzeugeHaToken(konto) });
}));

// --- Mit Anmeldung -----------------------------------------------------

const api = express.Router();
app.use('/api', requireAuth, express.json({ limit: '30mb' }), api);

const wer = (res: Response): string => res.locals.wer as string;
const nr = (roh: string): number => id(Number(roh));

const schluessel = (res: Response): string => res.locals.schluessel as string;
const urheber = (res: Response): Urheber => ({ konto: schluessel(res), name: wer(res), weg: res.locals.weg as Urheber['weg'] });

/**
 * Steht vor allem anderen: Ist der jetzige Bestand beschädigt, hilft nur noch die Sicherung.
 * Wer Administrator ist, lässt sich dann nicht nachlesen – es bleiben die von Home Assistant.
 */
async function darfEinspielen(res: Response): Promise<Daten | null> {
  const alt = await lade().catch(err => {
    if (err instanceof DatenDefektError) return null;
    throw err;
  });
  const haAdmin = await istHaAdmin(schluessel(res));
  if (!(alt ? rollen.ichVon(alt.rechte, schluessel(res), haAdmin).admin : haAdmin)) throw new Eingabefehler('Dafür fehlt dir das Recht.', 403);
  return alt;
}
/** Zeigt, was erhalten bliebe, ohne etwas zu ändern. */
api.post('/sicherung/vorschau', asyncHandler(async (req, res) => {
  const alt = await darfEinspielen(res);
  const neu = stelleUm(bestand.pruefeDaten(objekt(req.body).daten));
  const leer: Einspielvorschau = { artikel: neu.artikel.length, fremd: false, pruefungen: 0, maengel: 0, geraete: [] };
  res.json(alt ? fuehreSicherungZusammen(alt, neu).vorschau : leer);
}));
api.post('/sicherung', asyncHandler(async (req, res) => {
  await darfEinspielen(res);
  const roh = objekt(req.body);
  if (roh.daten === undefined) throw new Eingabefehler('Bitte die Seite neu laden und noch einmal versuchen.', 409);
  const grund = text(roh.grund, 'Grund', { pflicht: true, max: 500 });
  const sicherung = stelleUm(bestand.pruefeDaten(roh.daten));
  const person = { schluessel: schluessel(res), name: wer(res) };
  const neu = await ersetze(alt => {
    // Alles noch einmal prüfen: Zusammengeführt muss es genauso in Ordnung sein.
    const daten = alt ? bestand.pruefeDaten(fuehreSicherungZusammen(alt, sicherung).daten) : sicherung;
    rollen.rechteNachEinspielen(alt, daten, person);
    return daten;
  }, { aktion: 'Sicherung eingespielt', wer: urheber(res), grund, vermerke: [
    vermerk('Sicherung eingespielt', [{ feld: 'Prüfsumme der Sicherung', alt: null, neu: sha256(JSON.stringify(roh.daten)) }], grund)] });
  console.log(`Sicherung eingespielt: ${sicherung.artikel.length} Artikel`);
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

type Aktion = (d: Daten, body: unknown, wer: string, id: number, schluessel: string, bild: string) => unknown;
/** `was` steht im Protokoll. `vorherSichern`: wenn etwas verschwindet, liegt der ganze Bestand vorher als Sicherung daneben. */
const aktion = (was: string, regel: Regel, fn: Aktion, vorherSichern = false) => asyncHandler(async (req, res) => {
  const ergebnis = await aendere(d => {
    const a = anfrage(d, req, res);
    verlange(a, regel);
    return fn(d, req.body, wer(res), a.id, a.schluessel, a.bild);
  }, { aktion: was, wer: urheber(res), grund: text((req.body as Roh | undefined)?.grund ?? '', 'Grund', { max: 500 }) }, vorherSichern);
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
    protokollWarnung: i.admin && sharepoint.eingerichtet ? (await sharepoint.status()).abweichung?.text ?? null : null,
    aufbewahrungFaellig: i.admin && erinnern(d, await protokoll.beginn(), heute()),
  };
  res.json(stand);
}));

/** Lebenslauf eines Artikels. Darin steht alles im Klartext, auch Namen – also nur, wer das alles auch sonst sieht. */
const verlaufSichtbar: Regel = a => abBei('ausgabe', 1, ausPfad)(a) && abBei('pruefungen', 2, ausPfad)(a) && abBei('maengel', 1, ausPfad)(a);
api.get('/artikel/:id/verlauf', mitRecht(verlaufSichtbar, async (req, res, d) => {
  const aid = nr(req.params.id);
  res.json(d.verlauf.filter(v => v.artikelId === aid).reverse());
}));

api.post('/artikel', aktion('Angelegt', inKategorie(3), (d, b, w) => bestand.legeArtikelAn(d, b, w)));
api.post('/artikel/serie', aktion('Serie angelegt', inKategorie(3), (d, b, w) => { bestand.legeSerieAn(d, b, w); }));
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
api.put('/artikel/:id', aktion('Geändert', a => abBei('bestand', 3, ausPfad)(a) && inKategorie(3)(a) && ohneFristen(a), (d, b, w, i) => bestand.aendereArtikel(d, i, b, w)));
api.post('/artikel/:id/barcodes', aktion('Barcode angelernt', abBei('bestand', 3, ausPfad), (d, b, w, i) => bestand.lerneBarcodeAn(d, i, b, w)));
api.post('/artikel/:id/barcodes/entfernen', aktion('Barcode entfernt', abBei('bestand', 3, ausPfad), (d, b, w, i) => bestand.entferneBarcode(d, i, b, w)));
api.put('/artikel/:id/fristen', aktion('Fristen geändert', fristenErlaubt, (d, b, w, i) => bestand.aendereFristen(d, i, b, w)));
api.delete('/artikel/:id', aktion('Endgültig gelöscht', abBei('bestand', 4, ausPfad), (d, _b, _w, i) => bestand.loescheArtikel(d, i)));
/** Sperren darf, wer das Gerät betreut. Aufheben kann nur ein Administrator. */
api.post('/artikel/:id/sperre', aktion('Sperre nach Unfall', a => objekt(a.body).sperren === true && abBei('bestand', 3, ausPfad)(a), (d, b, w, i, s) => bestand.setzeSperre(d, i, b, w, s)));
api.post('/artikel/:id/reaktivieren', aktion('Ausmusterung zurückgenommen', abBei('bestand', 3, ausPfad), (d, _b, w, i) => bestand.reaktiviere(d, i, w)));
api.post('/ausgeben', aktion('Ausgegeben', abBei('ausgabe', 2, ausListe), (d, b, w) => bestand.gebeAus(d, b, w)));
api.post('/rueckgabe', aktion('Zurückgenommen', abBei('ausgabe', 2, ausListe), (d, b, w) => bestand.nimmZurueck(d, b, w)));
api.post('/umlagern', aktion('Umgelagert', abBei('bestand', 2, ausListe), (d, b, w) => bestand.lagereUm(d, b, w)));
api.post('/ausmustern', aktion('Ausgemustert', abBei('bestand', 3, ausListe), (d, b, w) => bestand.mustereAus(d, b, w)));
api.post('/schlaeuche/freigeben', aktion('Schläuche einsatzbereit gemeldet', abBei('bestand', 3, ausListe), (d, b, w) => bestand.gebeSchlaeucheFrei(d, b, w)));
api.post('/schlaeuche/entfernen', aktion('Schläuche aus dem Programm genommen', abBei('bestand', 4, ausListe), (d, b, w) => entferneSchlaeuche(d, b, w), true));
/** Zur Auswahl beim Prüfen. Nur für alle, die selbst Prüfungen eintragen. */
const darfPruefen: Regel = a => a.d.kategorien.some(k => stufe(a.ich, 'pruefungen', k) >= 3);
api.get('/pruefer', mitRecht(darfPruefen, async (_req, res, d) => {
  const { bekannt } = await bekannte(res);
  const alle = d.rechte.befaehigungen;
  const antwort: PrueferAnsicht[] = [...bekannt].map(([s, p]) => ({ schluessel: s, name: p.name, ich: s === schluessel(res), befaehigungen: befaehigungenVon(alle, s, p.name) }));
  for (const name of new Set(alle.filter(b => b.konto === '').map(b => b.name))) antwort.push({ schluessel: '', name, ich: false, befaehigungen: befaehigungenVon(alle, '', name) });
  res.json(antwort.sort((a, b) => a.name.localeCompare(b.name, 'de')));
}));
/** Den Namen zum Konto setzt der Server: Sonst ließe sich eine Prüfung mit falschem Namen einem Konto zuschreiben. */
const pruefeKonto = asyncHandler(async (req, res, next) => {
  const roh = objekt(req.body);
  if (roh.prueferKonto) {
    verlange(anfrage(await lade(), req, res), darfPruefen);
    const person = (await bekannte(res)).bekannt.get(text(roh.prueferKonto, 'Konto'));
    if (!person) throw new Eingabefehler('Das Konto des Prüfers gibt es nicht mehr. Bitte neu auswählen.', 409);
    roh.pruefer = person.name.slice(0, 80);
  }
  next();
});
/** Die Dateien müssen auf der Platte liegen, bevor die Prüfung sie nennt. Klappt der Eintrag nicht, verschwinden sie wieder. */
const mitBerichten = (was: string, regel: Regel, fn: (d: Daten, body: unknown, wer: string, id: number, berichte: bestand.NeuerBericht[], schluessel: string) => void) =>
  mitRecht(regel, async (req, res) => {
    const berichte = await speichereBerichte(objekt(req.body).berichte, objekt(req.body).bilder);
    try {
      await aendere(d => {
        const a = anfrage(d, req, res);
        verlange(a, regel);
        fn(d, req.body, wer(res), a.id, berichte, a.schluessel);
      }, { aktion: was, wer: urheber(res) });
      res.json({ ok: true });
    } catch (err) {
      for (const b of berichte) await loescheBilder([b.datei], b.art);
      throw err;
    }
  });
api.post('/pruefungen', pruefeKonto, mitBerichten('Prüfung eingetragen', abBei('pruefungen', 3, a => liste(objekt(a.body).auftraege, 'Auswahl').map(x => objekt(x, 'Auswahl').artikelId)),
  (d, b, w, _i, berichte, s) => { bestand.pruefe(d, b, w, s, berichte); }));
const vonPruefung = (a: Anfrage) => [a.d.pruefungen.find(p => p.id === a.id)?.artikelId];
api.put('/pruefungen/:id', pruefeKonto, aktion('Prüfung berichtigt', abBei('pruefungen', 4, vonPruefung), (d, b, w, i, s) => bestand.aenderePruefung(d, i, b, w, s)));
api.post('/pruefungen/:id/stornieren', aktion('Prüfung storniert', abBei('pruefungen', 4, vonPruefung), (d, b, w, i, s) => bestand.stornierePruefung(d, i, b, w, s)));
api.post('/pruefungen/loeschen', aktion('Importierte Prüfung gelöscht', nurAdmin, (d, b, w, _i, s) => bestand.loescheImportierte(d, b, w, s), true));
const eigenePruefungen: Regel = a => a.schluessel !== '' && idListe(objekt(a.body).ids).every(i => {
  const p = a.d.pruefungen.find(x => x.id === i);
  return p?.prueferKonto === a.schluessel && abBei('pruefungen', 2, () => [p.artikelId])(a);
});
api.post('/pruefungen/bestaetigen', aktion('Prüfung bestätigt', eigenePruefungen, (d, b, w, _i, s) => bestand.bestaetige(d, b, w, s)));
api.post('/pruefungen/:id/berichte', mitBerichten('Prüfbericht angehängt', abBei('pruefungen', 3, vonPruefung), (d, _b, w, i, berichte, s) => bestand.haengeBerichteAn(d, i, berichte, w, s)));
api.post('/pruefungen/:id/bilder', mitBerichten('Bild an Prüfung angehängt', abBei('pruefungen', 3, vonPruefung), (d, _b, w, i, bilder, s) => bestand.haengeBerichteAn(d, i, bilder, w, s)));
/** Es genügt, eine der Prüfungen zu sehen, an denen er hängt. */
const siehtBericht: Regel = a => a.d.pruefungen.some(p => p.berichte.some(b => b.datei === a.bild && !b.entfernt) && abBei('pruefungen', 2, () => [p.artikelId])(a));
const berichtVon = (d: Daten, datei: string) => d.pruefungen.flatMap(p => p.berichte).find(b => b.datei === datei);
api.get('/berichte/:bild', mitRecht(siehtBericht, async (req, res, d) => {
  const art = berichtVon(d, req.params.bild)?.art;
  const inhalt = art && await liesBild(req.params.bild, art);
  if (!inhalt) throw new Eingabefehler('Diese Datei ist nicht mehr vorhanden.', 404);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type(art).send(inhalt);
}));
api.post('/berichte/:bild/entfernen', mitRecht(nurAdmin, async (req, res, d) => {
  const alt = berichtVon(d, req.params.bild);
  await aendere(neu => {
    verlange(anfrage(neu, req, res), nurAdmin);
    bestand.entferneBericht(neu, req.params.bild, req.body, wer(res), schluessel(res));
  }, { aktion: alt?.foto ? 'Bild von Prüfung entfernt' : 'Prüfbericht entfernt', wer: urheber(res) });
  await loescheBilder([req.params.bild], alt?.art);
  res.json({ ok: true });
}));
/** Bilder müssen auf der Platte liegen, bevor der Mangel sie nennt. Klappt der nicht, verschwinden sie wieder. */
const mitBildern = (was: string, regel: Regel, fn: (d: Daten, body: unknown, wer: string, id: number, bilder: bestand.NeueBilder, schluessel: string) => { id: number } | void) =>
  mitRecht(regel, async (req, res) => {
    const bilder = await speichereBilder(objekt(req.body).bilder);
    try {
      const neu = await aendere(d => {
        const a = anfrage(d, req, res);
        verlange(a, regel);
        return fn(d, req.body, wer(res), a.id, bilder, a.schluessel);
      }, { aktion: was, wer: urheber(res) });
      res.json(neu ? { id: neu.id } : { ok: true });
    } catch (err) {
      await loescheBilder(Object.keys(bilder));
      throw err;
    }
  });
const vomMangel = (a: Anfrage) => [a.d.maengel.find(m => m.id === a.id)?.artikelId];
const vomBild = (a: Anfrage) => [a.d.maengel.find(m => m.bilder.includes(a.bild))?.artikelId];
api.post('/maengel', mitBildern('Mangel gemeldet', abBei('maengel', 2, a => [objekt(a.body).artikelId]), (d, b, w, _i, bilder, s) => bestand.meldeMangel(d, b, w, bilder, s)));
api.post('/maengel/:id/bilder', mitBildern('Bilder hinzugefügt', abBei('maengel', 2, vomMangel), (d, _b, w, i, bilder) => bestand.haengeBilderAn(d, i, bilder, w)));
const ausgeblendet = (a: Anfrage) => [a.d.maengel.find(m => m.ausgeblendet.some(b => b.bild === a.bild && !b.entfernt))?.artikelId];
api.get('/bilder/:bild', mitRecht(a => abBei('maengel', 1, vomBild)(a) || abBei('maengel', 3, ausgeblendet)(a), async (req, res) => {
  const inhalt = await liesBild(req.params.bild);
  if (!inhalt) throw new Eingabefehler('Dieses Bild ist nicht mehr vorhanden.', 404);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type('jpeg').send(inhalt);
}));
api.post('/bilder/:bild/ausblenden', aktion('Bild ausgeblendet', abBei('maengel', 3, vomBild), (d, b, w, _i, s, bild) => bestand.blendeBildAus(d, bild, b, w, s)));
api.post('/bilder/:bild/entfernen', mitRecht(nurAdmin, async (req, res) => {
  await aendere(d => {
    verlange(anfrage(d, req, res), nurAdmin);
    bestand.entferneBild(d, req.params.bild, req.body, wer(res), schluessel(res));
  }, { aktion: 'Bild endgültig entfernt', wer: urheber(res) });
  await loescheBilder([req.params.bild]);
  res.json({ ok: true });
}));
/** Einzeln nach dem Einspielen einer Sicherung, damit nie alle zugleich in den Speicher müssen. */
api.put('/bilder/:bild', mitRecht(nurAdmin, async (req, res, d) => {
  const id = req.params.bild;
  const datei = alleDateien(d).find(x => x.id === id);
  if (!datei) throw new Eingabefehler('Zu dieser Datei gibt es keinen Eintrag.', 404);
  const summe = datei.bereich === 'bilder' ? d.maengel.find(m => id in m.bildSummen)?.bildSummen[id] : d.pruefungen.flatMap(p => p.berichte).find(b => b.datei === id)?.summe;
  if (await stelleBildWiederHer(id, datei.art, objekt(req.body).inhalt, summe)) await vermerke(urheber(res), vermerk(datei.bereich === 'bilder' ? 'Bild aus Sicherung zurückgeholt' : 'Prüfbericht aus Sicherung zurückgeholt', [{ feld: datei.bereich === 'bilder' ? 'Bild' : 'Datei', alt: null, neu: req.params.bild }]));
  res.json({ ok: true });
}));
api.put('/maengel/:id', aktion('Mangel berichtigt', abBei('maengel', 3, vomMangel), (d, b, w, i, s) => bestand.aendereMangel(d, i, b, w, s)));
api.post('/maengel/:id/beheben', aktion('Mangel behoben', abBei('maengel', 3, vomMangel),
  (d, b, w, i, s) => bestand.behebeMangel(d, i, b, w, s)));
api.post('/standorte', aktion('Standort angelegt', ab('standorte', 2), (d, b) => bestand.speichereStandort(d, null, b)));
api.put('/standorte/:id', aktion('Standort geändert', ab('standorte', 2), (d, b, _w, i) => bestand.speichereStandort(d, i, b)));
api.delete('/standorte/:id', aktion('Standort gelöscht', ab('standorte', 2), (d, _b, _w, i) => bestand.loescheStandort(d, i)));
api.post('/material', aktion('Material angelegt', ab('material', 3), (d, b) => bestand.speichereMaterial(d, null, b)));
api.put('/material/:id', aktion('Material geändert', ab('material', 3), (d, b, _w, i) => bestand.speichereMaterial(d, i, b)));
api.delete('/material/:id', aktion('Material gelöscht', ab('material', 3), (d, _b, _w, i) => bestand.loescheMaterial(d, i)));
api.post('/material/:id/buchen', aktion('Material gebucht', ab('material', 2), (d, b, w, i) => bestand.bucheMaterial(d, i, b, w)));
api.post('/reservierungen', aktion('Reserviert', ab('kalender', 2), (d, b, w, _i, s) => bestand.reserviere(d, b, w, s)));
const eigeneReservierung: Regel = a => ab('kalender', 3)(a)
  || (ab('kalender', 2)(a) && a.schluessel !== '' && a.d.reservierungen.find(r => r.id === a.id)?.angelegtVon === a.schluessel);
api.put('/reservierungen/:id', aktion('Reservierung geändert', eigeneReservierung, (d, b, w, i) => bestand.aendereReservierung(d, i, b, w)));
api.delete('/reservierungen/:id', aktion('Reservierung gelöscht', eigeneReservierung, (d, _b, _w, i) => bestand.loescheReservierung(d, i)));
api.post('/kategorien', aktion('Kategorie angelegt', ab('einstellungen', 1), (d, b, w) => bestand.speichereKategorie(d, null, b, w)));
api.put('/kategorien/:id', aktion('Kategorie geändert', ab('einstellungen', 1), (d, b, w, i) => bestand.speichereKategorie(d, i, b, w)));
api.delete('/kategorien/:id', aktion('Kategorie gelöscht', ab('einstellungen', 1), (d, _b, _w, i) => bestand.loescheKategorie(d, i)));

// --- Personen und Rechte -----------------------------------------------

/** Alle Konten, von denen das Programm weiß, nach Schlüssel. */
async function bekannte(res: Response) {
  const ha = await ladeHaBenutzer();
  const bekannt = new Map([...gesehen].map(([s, name]) => [s, { name, haAdmin: false }]));
  // Mit eigener Anmeldung auch unter Home Assistant zählt nur diese – es sei denn, sie nimmt dessen Zugangsdaten.
  if (ANMELDE_MODUS !== 'immer' || HA_ANMELDUNG) for (const u of ha ?? []) bekannt.set(`ha:${u.id}`, { name: u.name, haAdmin: u.admin });
  for (const b of BENUTZER) bekannt.set(loginSchluessel(b.name), { name: b.name, haAdmin: false });
  if (schluessel(res) && !bekannt.has(schluessel(res))) bekannt.set(schluessel(res), { name: wer(res), haAdmin: false });
  return { ha, bekannt };
}
api.get('/rechte', mitRecht(nurAdmin, async (_req, res, d) => {
  const { ha, bekannt } = await bekannte(res);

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
const rechteAktion = (was: string, fn: Aktion) => aktion(was, nurAdmin, (d, ...rest) => { rollen.richteEin(d); return fn(d, ...rest); });
api.put('/rechte', rechteAktion('Rechtesystem geändert', (d, b, w, _i, s) => rollen.schalteRechte(d, b, { schluessel: s, name: w })));
api.put('/rechte/personen', rechteAktion('Rechte einer Person geändert', (d, b) => rollen.speicherePerson(d, b)));
api.post('/rechte/rollen', rechteAktion('Rolle angelegt', (d, b) => rollen.speichereRolle(d, null, b)));
api.put('/rechte/rollen/:id', rechteAktion('Rolle geändert', (d, b, _w, i) => rollen.speichereRolle(d, i, b)));
/** Den Namen zum Konto setzt auch hier der Server. */
const befaehigungKonto = asyncHandler(async (req, res, next) => {
  const roh = objekt(req.body);
  if (roh.konto) {
    const d = await lade();
    verlange(anfrage(d, req, res), nurAdmin);
    const konto = text(roh.konto, 'Konto');
    // Beim Ändern darf das Konto inzwischen weg sein, dann bleibt der gespeicherte Name.
    const name = (await bekannte(res)).bekannt.get(konto)?.name ?? d.rechte.befaehigungen.find(b => b.id === Number(req.params.id) && b.konto === konto)?.name;
    if (!name) throw new Eingabefehler('Diese Person gibt es nicht mehr. Bitte neu auswählen.', 409);
    roh.name = name.slice(0, 80);
  }
  next();
});
api.post('/rechte/befaehigungen', befaehigungKonto, aktion('Befähigung eingetragen', nurAdmin, (d, b) => rollen.speichereBefaehigung(d, null, b)));
api.put('/rechte/befaehigungen/:id', befaehigungKonto, aktion('Befähigung geändert', nurAdmin, (d, b, _w, i) => rollen.speichereBefaehigung(d, i, b)));
api.delete('/rechte/befaehigungen/:id', aktion('Befähigung gelöscht', nurAdmin, (d, _b, _w, i) => rollen.loescheBefaehigung(d, i)));
api.delete('/rechte/rollen/:id', rechteAktion('Rolle gelöscht', (d, _b, _w, i) => rollen.loescheRolle(d, i)));

// --- Aufbewahrung und Datenschutz --------------------------------------

/** Ändert sich etwas an der Liste, seit sie jemand gesehen hat, passt der Prüfwert nicht mehr. */
const listenwert = (a: Abgelaufen): string => sha256(JSON.stringify(a));
api.get('/aufbewahrung', mitRecht(nurAdmin, async (_req, res, d) => {
  const a = ermittle(d, await protokoll.seit(0), heute(), await alteKopien());
  const antwort: AufbewahrungAnsicht = {
    fristen: d.aufbewahrung, geraete: a.geraete, ausgaben: a.ausgaben.verlauf.length + a.ausgaben.protokoll.length,
    sonstiges: { reservierungen: a.sonstiges.reservierungen.length, buchungen: a.sonstiges.buchungen, protokoll: a.sonstiges.protokoll.length, dateien: a.sonstiges.dateien.length },
    gesperrt: d.artikel.filter(x => x.sperre).map(x => ({ id: x.id, name: x.bezeichnung, grund: x.sperre!.grund })), liste: listenwert(a),
  };
  res.json(antwort);
}));
api.put('/aufbewahrung', aktion('Aufbewahrung geändert', nurAdmin, (d, b) => { Object.assign(d.aufbewahrung, aufbewahrungFelder(b)); }));
/** Ohne Auswahl heißt es: durchgesehen, nichts gelöscht. Beides steht im Protokoll. */
api.post('/aufbewahrung/loeschen', mitRecht(nurAdmin, async (req, res) => {
  const roh = objekt(req.body);
  const wahl = { geraete: liste(roh.geraete, 'Geräte').map(w => id(w)), ausgaben: janein(roh.ausgaben, 'Ausgaben'), sonstiges: janein(roh.sonstiges, 'Übriges') };
  await loescheAbgelaufenes((d, eintraege, kopien) => {
    verlange(anfrage(d, req, res), nurAdmin);
    const a = ermittle(d, eintraege, heute(), kopien);
    if (listenwert(a) !== roh.liste) throw new Eingabefehler('Die Liste hat sich inzwischen geändert. Bitte noch einmal ansehen.', 409);
    const geraete = a.geraete.filter(g => wahl.geraete.includes(g.id));
    if (geraete.length !== wahl.geraete.length) throw new Eingabefehler('Eines der Geräte steht nicht zum Löschen an.', 409);
    const nummern = entferne(d, a, wahl, eintraege, heute());
    d.aufbewahrung.zuletzt = { am: new Date().toISOString(), von: { konto: schluessel(res), name: wer(res) } };
    const etwas = anzahl(a) > 0 && (geraete.length > 0 || wahl.ausgaben || wahl.sonstiges);
    const felder: [string, string | number][] = !etwas ? [] : [
      ['Geräte', geraete.map(g => `${g.name} (${g.nummer})`).join(', ') || 'keine'], ['Prüfungen', geraete.reduce((s, g) => s + g.pruefungen, 0)], ['Mängel', geraete.reduce((s, g) => s + g.maengel, 0)],
      ['Ausgaben im Verlauf', wahl.ausgaben ? a.ausgaben.verlauf.length : 0], ['Reservierungen', wahl.sonstiges ? a.sonstiges.reservierungen.length : 0], ['Materialbuchungen', wahl.sonstiges ? a.sonstiges.buchungen : 0],
      ['Alte Kopien', wahl.sonstiges ? a.sonstiges.dateien.length : 0],
      ['Inhalt gelöscht bei Nr.', bereiche(nummern) || 'keiner'],
    ];
    return { nummern, dateien: wahl.sonstiges ? a.sonstiges.dateien : [], vermerk: vermerk(etwas ? 'Nach Ablauf der Aufbewahrung gelöscht' : 'Aufbewahrung durchgesehen, nichts gelöscht', felder.map(([feld, neu]) => ({ feld, alt: null, neu }))) };
  }, urheber(res));
  res.json({ ok: true });
}));
/** Der Name steht nicht im Vermerk, sonst entstünde aus jeder Auskunft ein neuer Eintrag über die Person. */
api.post('/auskunft', mitRecht(nurAdmin, async (req, res, d) => {
  const roh = objekt(req.body);
  const name = text(roh.name, 'Name', { pflicht: true, max: 80 });
  if (name.length < 2) throw new Eingabefehler('Bitte den ganzen Namen eingeben.');
  const antwort = gibAuskunft(d, await protokoll.seit(0), await liesAnmeldungen(), name, text(roh.konto, 'Konto'));
  await vermerke(urheber(res), vermerk('Auskunft über eine Person erstellt'));
  res.json(antwort);
}));

// --- Sicherung, Import, Nachrichten ------------------------------------

api.get('/sicherung', mitRecht(nurAdmin, async (_req, res, d) => {
  await vermerke(urheber(res), vermerk('Sicherung heruntergeladen'));
  res.json(d);
}));

api.get('/sicherungen', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await listeSicherungen(DATA_FILE));
}));
api.get('/sicherungen/:name', mitRecht(nurAdmin, async (req, res) => {
  const inhalt = await liesSicherungsdatei(DATA_FILE, req.params.name);
  if (inhalt === null) throw new Eingabefehler('Diese Sicherung gibt es nicht mehr.', 404);
  await vermerke(urheber(res), vermerk('Sicherung heruntergeladen', [{ feld: 'Datei', alt: null, neu: req.params.name }]));
  res.type('json').send(inhalt);
}));

api.get('/sharepoint', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await sharepoint.status());
}));
api.post('/sharepoint/hochladen', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await sharepoint.jetzt());
}));

api.post('/sharepoint/abweichung', mitRecht(nurAdmin, async (req, res) => {
  const grund = text(objekt(req.body).grund, 'Grund', { pflicht: true, max: 500 });
  const { abweichung } = await sharepoint.status();
  await sharepoint.nimmZurKenntnis();
  await vermerke(urheber(res), vermerk('Abweichung des Protokolls zur Kenntnis genommen', [{ feld: 'Meldung', alt: null, neu: abweichung?.text ?? '' }], grund));
  res.json({ ok: true });
}));

/** Zeigt, was ein Import täte, ohne etwas zu speichern. */
api.post('/import/vorschau', mitRecht(nurAdmin, async (req, res, d) => {
  res.json(importiere(d, req.body, wer(res)));
}));

api.post('/import', mitRecht(nurAdmin, async (req, res) => {
  const ergebnis = await aendere(d => importiere(d, req.body, wer(res), schluessel(res)), { aktion: 'Importiert', wer: urheber(res), vermerke: [
    vermerk('Import aus Datei', [{ feld: 'Prüfsumme der Datei', alt: null, neu: sha256(JSON.stringify(req.body)) }], 'Verlauf und Prüfungen daraus stammen aus der Datei und sind nicht nachprüfbar.')] }, true);
  console.log(`Import: ${ergebnis.neu} Artikel neu, ${ergebnis.vorhanden} schon vorhanden`);
  res.json(ergebnis);
}));

// --- Nachweis ----------------------------------------------------------

/** Wer einen Nachweis erstellt, muss alles darin auch so sehen dürfen. */
const nachweisErlaubt: Regel = a => {
  const u = (a.body as { umfang?: Umfang } | undefined)?.umfang;
  if (!u) return false;
  const kategorien = u.art === 'alles' ? a.d.kategorien
    : a.d.kategorien.filter(k => k.id === (u.art === 'kategorie' ? u.id : a.d.artikel.find(x => x.id === u.id)?.kategorieId));
  return kategorien.length > 0 && kategorien.every(k => stufe(a.ich, 'pruefungen', k) >= 2 && stufe(a.ich, 'maengel', k) >= 1);
};
const UMLAUTE: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
/** Für Dateinamen, die auf jedem Gerät gehen. */
const sprechend = (s: string): string => s.replace(/[äöüÄÖÜß]/g, u => UMLAUTE[u]).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
api.post('/nachweis', mitRecht(nachweisErlaubt, async (req, res, d) => {
  const auftrag = pruefeAuftrag(req.body, heute());
  const n = await baueNachweis(d, auftrag, wer(res));
  await vermerke(urheber(res), n.vermerk);
  const { umfang: u } = auftrag;
  const was = u.art === 'alles' ? '' : `-${sprechend(u.art === 'kategorie' ? d.kategorien.find(k => k.id === u.id)!.name : d.artikel.find(a => a.id === u.id)!.bezeichnung)}`;
  res.json({ name: `Nachweis${was}-${n.nummer}.pdf`, nummer: n.nummer, pdf: n.pdf.toString('base64') });
}));
const siehtPruefbuch: Regel = a => a.d.kategorien.some(k => stufe(a.ich, 'pruefungen', k) >= 2);
api.get('/nachweis/:nummer', mitRecht(siehtPruefbuch, async (req, res) => {
  res.json(await findeNachweis({ nummer: text(req.params.nummer, 'Nachweis-Nr.', { max: 40 }) }));
}));
api.post('/nachweis/pruefen', express.raw({ type: 'application/pdf', limit: '100mb' }), mitRecht(siehtPruefbuch, async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 5).toString() !== '%PDF-') throw new Eingabefehler('Das ist keine PDF-Datei.');
  res.json(await findeNachweis({ pdf: req.body }));
}));

// --- Protokoll ---------------------------------------------------------

const tagOderLeer = (w: unknown): string => (w ? datum(w, 'Datum') : '');
api.get('/protokoll', mitRecht(ab('protokoll', 1), async (req, res) => {
  const q = req.query;
  res.json(await protokoll.suche({
    anzahl: 50, vor: q.vor ? id(Number(q.vor)) : undefined, artikelId: q.artikel ? id(Number(q.artikel)) : undefined,
    // Tage in Ortszeit, die Einträge in UTC.
    von: q.von ? new Date(`${tagOderLeer(q.von)}T00:00:00`).toISOString() : undefined,
    bis: q.bis ? new Date(`${plusTage(tagOderLeer(q.bis), 1)}T00:00:00`).toISOString() : undefined,
    suche: text(q.suche, 'Suche', { max: 200 }),
  }));
}));
api.get('/protokoll/pruefen', mitRecht(ab('protokoll', 1), async (_req, res) => {
  res.json(await protokoll.pruefe());
}));
api.get('/protokoll/datei', mitRecht(nurAdmin, async (_req, res) => {
  await vermerke(urheber(res), vermerk('Protokoll heruntergeladen'));
  res.type('application/x-ndjson').send(await protokoll.text());
}));
/** Nach einem Totalausfall. Die hiesigen Einträge bleiben in einem eigenen Ordner liegen. */
api.post('/protokoll/einspielen', express.text({ type: 'application/x-ndjson', limit: '250mb' }), mitRecht(nurAdmin, async (req, res) => {
  if (typeof req.body !== 'string') throw new Eingabefehler('Das ist kein Protokoll aus dem Gerätewart.');
  res.json(await uebernimmProtokoll(req.body, urheber(res)));
}));
api.get('/anmeldungen', mitRecht(nurAdmin, async (_req, res) => {
  res.json(await liesAnmeldungen());
}));

api.put('/nummern', aktion('Einstellung geändert', ab('einstellungen', 1), (d, b) => { d.nummernZeigen = janein(objekt(b).zeigen, 'Nummern anzeigen'); }));
api.put('/ausgabe', aktion('Einstellung geändert', ab('einstellungen', 1), (d, b) => { d.ausgabeZeigen = janein(objekt(b).zeigen, 'Ausgeben anzeigen'); }));
api.get('/benachrichtigungen/ziele', mitRecht(ab('einstellungen', 1), async (_req, res) => {
  res.json({ moeglich: nachrichtenMoeglich(), ziele: nachrichtenMoeglich() ? await ladeZiele() : [] });
}));
api.post('/benachrichtigungen/test', mitRecht(ab('einstellungen', 1), async (req, res) => {
  await sendeTest([...new Set(liste(objekt(req.body).dienste, 'Geräte').map(dienstName))]);
  res.json({ ok: true });
}));
api.post('/gruppen', aktion('Gruppe angelegt', ab('einstellungen', 1), (d, b) => speichereGruppe(d, null, b)));
api.put('/gruppen/:id', aktion('Gruppe geändert', ab('einstellungen', 1), (d, b, _w, i) => speichereGruppe(d, i, b)));
api.delete('/gruppen/:id', aktion('Gruppe gelöscht', ab('einstellungen', 1), (d, _b, _w, i) => loescheGruppe(d, i)));
api.post('/benachrichtigungen', aktion('Benachrichtigung angelegt', ab('einstellungen', 1), (d, b) => speichereBenachrichtigung(d, null, b)));
api.put('/benachrichtigungen/:id', aktion('Benachrichtigung geändert', ab('einstellungen', 1), (d, b, _w, i) => speichereBenachrichtigung(d, i, b)));
api.delete('/benachrichtigungen/:id', aktion('Benachrichtigung gelöscht', ab('einstellungen', 1), (d, _b, _w, i) => loescheBenachrichtigung(d, i)));

/** Nur solange nichts erfasst ist – echte Daten kann das nie überschreiben. */
api.post('/beispieldaten', aktion('Beispieldaten geladen', nurAdmin, d => {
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
