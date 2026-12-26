import assert from 'node:assert/strict';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import * as b from './domain/bestand';
import { heute, plusTage } from './domain/fristen';
import { stelleZusammen, type Nachweis } from './domain/nachweis';
import type { Daten, NachweisAuskunft } from './typen';
import { beispielBestand, leererBestand } from './vorlagen';

const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-nachweis-'));
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({ anmeldung: 'nur_direktzugriff', benutzer: ['Anna', 'Ben'].map(name => ({ name, passwort: 'geheim' })) }));
Object.assign(process.env, { OPTIONS_FILE: path.join(ordner, 'options.json'), DATA_FILE: path.join(ordner, 'geraetewart.json') });

let basis = '';
let schliessen = () => {};
let zeichne: typeof import('./nachweisPdf').zeichneNachweis;
let sha256: typeof import('./protokoll').sha256;
const token: Record<string, string> = {};
const ruf = async (wer: string, methode: string, pfad: string, body?: unknown) => {
  const pdf = body instanceof Uint8Array;
  const r = await fetch(basis + pfad, { method: methode, headers: { 'content-type': pdf ? 'application/pdf' : 'application/json', authorization: `Bearer ${token[wer]}` }, body: body === undefined ? undefined : pdf ? body : JSON.stringify(body) });
  return { status: r.status, daten: await r.json() as any };
};
before(async () => {
  const { app } = await import('./app');
  ({ zeichneNachweis: zeichne } = await import('./nachweisPdf'));
  ({ sha256 } = await import('./protokoll'));
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
  for (const name of ['Anna', 'Ben']) token[name] = (await (await fetch(`${basis}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort: 'geheim' }) })).json() as any).token;
  assert.equal((await ruf('Anna', 'POST', '/beispieldaten')).status, 200);
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

const MEHR = { erstelltAm: new Date().toISOString(), erstelltVon: 'T', feuerwehr: 'FF Test', protokoll: { eintraege: 3, nr: 3, hash: 'ab', seit: '2026-01-01T00:00:00Z', fehler: null } };
/** Holt die beigelegte Datei aus dem PDF. */
function beilage(pdf: Buffer): string {
  for (let i = pdf.indexOf('stream\n'); i >= 0; i = pdf.indexOf('stream\n', i + 7)) {
    try {
      const text = zlib.inflateSync(pdf.subarray(i + 7, pdf.indexOf('endstream', i))).toString('utf-8');
      if (text.startsWith('{\n  "erstelltAm"')) return text;
    } catch { /* andere Art von Inhalt */ }
  }
  return '';
}

function mitGeraet() {
  const d = leererBestand();
  const k = d.kategorien.find(x => x.name === 'Strahlrohr / Armatur')!;
  const art = k.pruefarten[0];
  const a = b.legeArtikelAn(d, { kategorieId: k.id, bezeichnung: 'Rohr' }, 'T');
  const pruefe = (datum: string, bestanden = true) => b.pruefe(d, { auftraege: [{ artikelId: a.id, pruefartId: art.id }], datum, bestanden, pruefer: 'P', nachtragGrund: 'Papier', checklisten: { [art.id]: art.checkliste.map(() => bestanden) } }, 'T', 'ha:geheim')[0];
  return { d, k, a, pruefe };
}
const alles = (d: Daten, von: string | null, bis: string): Nachweis => stelleZusammen(d, { umfang: { art: 'alles' }, von, bis }, MEHR);

test('Im Zeitraum steht auch, was darin nur nachgetragen, berichtigt oder storniert wurde', () => {
  const { d, a, pruefe } = mitGeraet();
  const [alt, berichtigt, storniert, nachgetragen] = [-100, -90, -80, -70].map(t => pruefe(plusTage(heute(), t)));
  for (const p of [alt, berichtigt, storniert]) p.eingetragenAm = `${p.datum}T12:00:00.000Z`;
  b.aenderePruefung(d, berichtigt.id, { datum: berichtigt.datum, pruefer: 'Q', grund: 'Name' }, 'T');
  b.stornierePruefung(d, storniert.id, { grund: 'falsch' }, 'T');
  const ids = (n: Nachweis) => n.artikel.flatMap(x => x.pruefungen.map(p => p.id));
  const n = alles(d, plusTage(heute(), -5), heute());
  assert.deepEqual(ids(n), [berichtigt.id, storniert.id, nachgetragen.id]);
  assert.deepEqual([n.zahlen.pruefungen, n.zahlen.bestanden, n.zahlen.storniert, n.zahlen.berichtigt], [3, 2, 1, 1]);
  assert.deepEqual(ids(alles(d, null, heute())).length, 4);
  assert.deepEqual(ids(alles(d, plusTage(heute(), -105), plusTage(heute(), -95))), [alt.id]);
  assert.ok(!JSON.stringify(n).includes('ha:geheim'), 'Konten stehen nicht darin');
  // Ausgemustertes ohne Eintrag bleibt weg, mit Eintrag nicht.
  b.mustereAus(d, { ids: [a.id] }, 'T');
  assert.equal(alles(d, plusTage(heute(), -5), heute()).artikel.length, 1);
  assert.equal(alles(d, plusTage(heute(), -500), plusTage(heute(), -400)).artikel.length, 0);
});

test('Mängel stehen darin, solange sie offen waren', () => {
  const { d, a } = mitGeraet();
  const m = b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Riss' }, 'T');
  Object.assign(m, { gemeldetAm: '2026-03-10', eingetragenAm: '2026-03-10T08:00:00.000Z', behobenAm: '2026-05-02', behobenVon: 'K' });
  const da = (von: string | null, bis: string) => alles(d, von, bis).artikel.flatMap(x => x.maengel).length;
  assert.deepEqual([da('2026-02-01', '2026-02-28'), da('2026-03-01', '2026-03-31'), da('2026-04-01', '2026-04-30'), da('2026-05-01', '2026-05-31'), da('2026-06-01', '2026-06-30')], [0, 1, 1, 1, 0]);
});

test('PDF: Prüfwert ist die Prüfsumme der beigelegten Datei', async () => {
  const r = await ruf('Anna', 'POST', '/nachweis', { umfang: { art: 'alles' } });
  assert.equal(r.status, 200);
  const pdf = Buffer.from(r.daten.pdf, 'base64');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const json = beilage(pdf);
  const inhalt = JSON.parse(json) as Nachweis;
  assert.equal(inhalt.protokoll.fehler, null);
  assert.ok(inhalt.zahlen.pruefungen > 0);
  assert.equal(r.daten.nummer, `${heute()}-${sha256(json).slice(0, 8).toUpperCase()}`);

  const wert = (a: NachweisAuskunft, feld: string) => a.gefunden!.felder.find(f => f.feld === feld)?.wert;
  const nachDatei = await ruf('Anna', 'POST', '/nachweis/pruefen', pdf);
  assert.deepEqual([wert(nachDatei.daten, 'Prüfwert'), nachDatei.daten.gefunden.name], [sha256(json), 'Anna']);
  const nachNummer = await ruf('Anna', 'GET', `/nachweis/${r.daten.nummer.toLowerCase()}`);
  assert.equal(wert(nachNummer.daten, 'Prüfwert'), sha256(json));
  pdf[pdf.length - 20] ^= 1;
  assert.equal((await ruf('Anna', 'POST', '/nachweis/pruefen', pdf)).daten.gefunden, null, 'verändert');
  assert.equal((await ruf('Anna', 'POST', '/nachweis/pruefen', Buffer.from('nix'))).status, 400);
  assert.equal((await ruf('Anna', 'GET', '/nachweis/2020-01-01-ABCDEF12')).daten.gefunden, null);
});

test('Sehr lange Texte und viele Einträge sprengen keine Seite', async () => {
  const d = beispielBestand();
  d.pruefungen[0].bemerkung = 'Wort '.repeat(400).trim();
  d.pruefungen[1].bemerkung = 'x'.repeat(2000);
  d.maengel[0].beschreibung = 'Zeile\n'.repeat(330).trim();
  d.pruefungen[0].pruefer = 'Łukasz Çelik';
  const vorlage = d.pruefungen[2];
  for (let i = 0; i < 1500; i++) d.pruefungen.push({ ...vorlage, id: 100000 + i });
  const n = alles(d, null, heute());
  const pdf = await zeichne(n, 'N', 'W', JSON.stringify(n, null, 2));
  const seiten = pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length;
  assert.ok(seiten > 30 && seiten < 200, String(seiten));
});

test('Nur wer Prüfbuch und Mängel darin sehen darf, bekommt einen Nachweis', async () => {
  await ruf('Anna', 'PUT', '/rechte', { aktiv: true, ohneRolle: null });
  const { rollen } = (await ruf('Anna', 'GET', '/rechte')).daten;
  const { kategorien } = (await ruf('Anna', 'GET', '/stand')).daten;
  const kat = (name: string) => ({ umfang: { art: 'kategorie', id: kategorien.find((k: any) => k.name === name).id } });
  const gib = (rolle: string) => ruf('Anna', 'PUT', '/rechte/personen', { schluessel: 'login:ben', name: 'Ben', admin: false, rollenIds: [rollen.find((r: any) => r.name === rolle).id] });
  await gib('Atemschutzgerätewart');
  assert.equal((await ruf('Ben', 'POST', '/nachweis', { umfang: { art: 'alles' } })).status, 403);
  assert.equal((await ruf('Ben', 'POST', '/nachweis', kat('Motorsäge'))).status, 403);
  assert.equal((await ruf('Ben', 'POST', '/nachweis', kat('Pressluftatmer'))).status, 200);
  assert.equal((await ruf('Ben', 'POST', '/nachweis', { umfang: { art: 'artikel', id: 99999 } })).status, 403);
  assert.equal((await ruf('Ben', 'POST', '/sharepoint/abweichung', { grund: 'x' })).status, 403);
  await gib('Kamerad');
  assert.equal((await ruf('Ben', 'GET', '/nachweis/2020-01-01-ABCDEF12')).status, 403);
});
