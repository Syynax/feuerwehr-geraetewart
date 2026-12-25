import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import test, { after, before, beforeEach } from 'node:test';
import os from 'os';
import path from 'path';
import { speichereBenachrichtigung } from './domain/benachrichtigung';
import { pruefeDaten } from './domain/bestand';
import type { Daten } from './typen';
import { beispielBestand, leererBestand } from './vorlagen';

/** Nachgebautes Microsoft (Anmeldung und Graph) samt Home Assistant. */
let anfragen: { was: string; auth?: string; body: string }[] = [];
let dateien = new Map<string, string>();
let ordner = new Set<string>();
let loginFehler: number | null = null;
let graphStatus = 200;
/** Verfälscht, was ankommt, bzw. verweigert das Löschen. */
let verfaelscht = false;
let loeschStatus = 204;
const SITE = 'firma.sharepoint.com,11111111-1111-1111-1111-111111111111,22222222-2222-2222-2222-222222222222';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', t => { body += t; });
  req.on('end', () => {
    const url = decodeURIComponent(req.url!);
    if (!url.startsWith('/ablage/')) anfragen.push({ was: `${req.method} ${url}`, auth: req.headers.authorization, body });
    const antwort = (status: number, daten: unknown = {}) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(daten)); };
    if (url.startsWith('/login/')) return loginFehler ? antwort(401, { error_codes: [loginFehler] }) : antwort(200, { access_token: 'tok' });
    if (url.startsWith('/ha/')) return antwort(200, []);
    if (url.startsWith('/ablage/')) {
      assert.equal(req.headers.authorization, undefined);
      return res.end(dateien.get(url.slice('/ablage/'.length)));
    }
    if (graphStatus !== 200) return antwort(graphStatus);
    if (url === '/graph/sites/firma.sharepoint.com:/sites/Sicherungen' || url === `/graph/sites/${SITE}`) return antwort(200, { id: SITE });
    const wurzel = `/graph/sites/${SITE}/drive/root`;
    if (req.method === 'POST' && url.startsWith(wurzel) && url.endsWith('/children')) {
      const eltern = url.slice(wurzel.length, -'/children'.length).replace(/^:\/|:$/g, '');
      const neu = [eltern, JSON.parse(body).name].filter(Boolean).join('/');
      if (ordner.has(neu)) return antwort(409);
      ordner.add(neu);
      return antwort(201);
    }
    const kennung = (name: string) => `id-${name}`;
    if (req.method === 'GET' && url.startsWith(wurzel) && url.includes('/children?')) {
      const eltern = url.slice(wurzel.length, url.indexOf('/children?')).replace(/^:\/|:$/g, '');
      const hier = [...dateien.keys()].filter(n => n.split('/').slice(0, -1).join('/') === eltern);
      // In kleinen Seiten, damit auch das Weiterblättern geprüft ist.
      const ab = Number(/skip=(\d+)/.exec(url)?.[1] ?? 0);
      return antwort(200, { value: [{ id: 'ordner', name: 'geraetewart-2020-01-01-0000.json', folder: {} }, ...hier.slice(ab, ab + 2).map(n => ({ id: kennung(n), name: n.split('/').at(-1), file: {} }))],
        ...(hier.length > ab + 2 && { '@odata.nextLink': `http://${req.headers.host}${req.url!.split('&skip')[0]}&skip=${ab + 2}` }) });
    }
    if (req.method === 'DELETE') {
      if (loeschStatus !== 204) return antwort(loeschStatus);
      const name = [...dateien.keys()].find(n => url.endsWith(`/drive/items/${kennung(n)}`));
      if (!name) return antwort(404);
      dateien.delete(name);
      res.writeHead(204);
      return res.end();
    }
    const ziel = url.startsWith(`${wurzel}:/`) && /^(.*):\/content$/.exec(url.slice(wurzel.length + 2))?.[1];
    if (req.method === 'GET' && ziel && dateien.has(ziel)) {
      // Wie bei Microsoft: weitergeleitet an einen anderen Server, dem der Zugang nicht verraten werden darf.
      res.writeHead(302, { location: `http://localhost:${(server.address() as AddressInfo).port}/ablage/${encodeURIComponent(ziel)}` });
      return res.end();
    }
    if (req.method !== 'PUT' || !ziel) return antwort(404);
    const eltern = ziel.split('/').slice(0, -1).join('/');
    if (eltern && !ordner.has(eltern)) return antwort(404);
    dateien.set(ziel, verfaelscht ? body.slice(0, -10) : body);
    antwort(201, { id: kennung(ziel), webUrl: `https://firma.sharepoint.com/${ziel}` });
  });
});

let sp: typeof import('./sharepoint');
let melde: typeof import('./haNachrichten').meldeUploadFehler;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-sp-'));
before(async () => {
  await new Promise<void>(r => { server.listen(0, '127.0.0.1', r); });
  const basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { LOGIN_API: `${basis}/login`, GRAPH_API: `${basis}/graph`, HA_API: `${basis}/ha`, SUPERVISOR_TOKEN: 't', DATA_FILE: path.join(tmp, 'geraetewart.json') });
  sp = await import('./sharepoint');
  melde = (await import('./haNachrichten')).meldeUploadFehler;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true }); });
beforeEach(() => { anfragen = []; dateien = new Map(); ordner = new Set(); loginFehler = null; graphStatus = 200; verfaelscht = false; loeschStatus = 204; });

const ANGABEN = { website: 'https://firma.sharepoint.com/sites/Sicherungen/SitePages/Home.aspx', mandant: 'mandant', anwendung: 'app', schluessel: 'streng+geheim&', ordner: 'Feuerwehr/Gerätewart' };
let nr = 0;
const bilder = new Map<string, Buffer>();
let protokollText = '';
const baue = (d: Daten = beispielBestand(), angaben: Partial<typeof ANGABEN> = {}) => {
  const statusDatei = path.join(tmp, `status-${nr++}.json`);
  const neu = () => sp.erzeugeSharepoint({ angaben: { ...ANGABEN, ...angaben }, statusDatei, lade: async () => d, melde, bild: async id => bilder.get(id) ?? null, protokoll: async () => protokollText });
  return { d, statusDatei, neu, s: neu() };
};
const um = (tag: number, stunde: number, minute = 0) => new Date(2026, 11, tag, stunde, minute);
const nachrichten = () => anfragen.filter(a => a.was.includes('/notify/'));

test('Lädt einmal am Tag hoch, legt den Ordner an und die Datei lässt sich wieder einspielen', async () => {
  const { d, s, neu } = baue();
  await s.takt(um(20, 0, 5));
  await s.takt(um(20, 1, 5));
  await neu().takt(um(20, 9)); // nach einem Neustart
  assert.deepEqual([...dateien.keys()], ['Feuerwehr/Gerätewart/geraetewart-2026-12-20-0005.json']);
  assert.deepEqual(pruefeDaten(JSON.parse([...dateien.values()][0])), pruefeDaten(d));
  assert.equal(new URLSearchParams(anfragen[0].body).get('client_secret'), ANGABEN.schluessel);
  assert.ok(anfragen.slice(1).every(a => a.auth === 'Bearer tok'));
  await s.takt(um(21, 0, 5));
  assert.equal(dateien.size, 2, 'die vom Vortag bleibt');
});

const O = 'Feuerwehr/Gerätewart/';
const liegt = () => [...dateien.keys()].map(n => n.replace(O, '')).sort();

test('Es bleiben die aktuelle und die vom letzten Tag, jede mit ihrem Protokoll', async t => {
  protokollText = '{"nr":1}\n';
  t.after(() => { protokollText = ''; });
  ordner.add('Feuerwehr').add('Feuerwehr/Gerätewart');
  // Von früher, dazu Fremdes, das niemand anrühren darf.
  const fremd = ['geraetewart-alt.json', 'geraetewart-2026-12-01-0005 (Kopie).json', 'Dienstplan.xlsx'];
  for (const n of ['geraetewart-2026-11-30-0005.json', 'geraetewart-2026-12-10-0005.json', 'geraetewart-2026-12-15-0005.json', ...fremd]) dateien.set(O + n, 'x');
  const { s } = baue();
  await s.takt(um(20, 0, 5));
  const paar = (n: string) => [`${n}-protokoll.jsonl`, `${n}.json`];
  assert.deepEqual(liegt(), [...fremd, 'geraetewart-2026-12-15-0005.json', ...paar('geraetewart-2026-12-20-0005')].sort());
  assert.equal(dateien.get(`${O}geraetewart-2026-12-20-0005-protokoll.jsonl`), protokollText);
  await s.takt(um(21, 0, 5));
  const status = await s.jetzt(um(21, 15, 30));
  assert.deepEqual(liegt(), [...fremd, ...paar('geraetewart-2026-12-20-0005'), ...paar('geraetewart-2026-12-21-1530')].sort(), 'von Hand ersetzt die von heute, nicht die von gestern');
  assert.deepEqual(status.dateien, ['geraetewart-2026-12-21-1530.json', 'geraetewart-2026-12-20-0005.json']);
  assert.ok(anfragen.every(a => !a.was.startsWith('DELETE') || a.was.includes('geraetewart-2026-')));
});

test('Geht beim Hochladen etwas schief, bleiben die alten liegen', async () => {
  const { s } = baue();
  await s.takt(um(20, 0, 5));
  await s.takt(um(21, 0, 5));
  const vorher = liegt();
  verfaelscht = true;
  await s.takt(um(22, 0, 5));
  assert.deepEqual(liegt(), vorher, 'die unvollständige ist wieder weg, sonst fehlt nichts');
  assert.match((await s.status()).fehler!.text, /nicht vollständig/);
  verfaelscht = false;
  graphStatus = 507;
  await s.takt(um(22, 1, 5));
  assert.deepEqual(liegt(), vorher);
  graphStatus = 200;
  await s.takt(um(22, 2, 5));
  assert.deepEqual(liegt(), ['geraetewart-2026-12-21-0005.json', 'geraetewart-2026-12-22-0205.json']);
});

test('Lässt sich Altes nicht löschen, gilt die Sicherung trotzdem, und es steht da', async () => {
  const { s } = baue();
  for (const tag of [18, 19]) await s.takt(um(tag, 0, 5));
  loeschStatus = 423;
  await s.takt(um(20, 0, 5));
  const status = await s.status();
  assert.equal(status.fehler, null);
  assert.match(status.aufraeumen!, /nicht löschen/);
  assert.equal(dateien.size, 3);
  loeschStatus = 204;
  await s.takt(um(21, 0, 5));
  assert.equal((await s.status()).aufraeumen, null);
  assert.equal(dateien.size, 2);
});

test('Bilder gehen vor der Sicherung hoch, jedes nur einmal je Ziel', async () => {
  const [a, b, weg] = ['a', 'b', 'c'].map(x => x.repeat(32));
  bilder.set(a, Buffer.from('BildA')).set(b, Buffer.from('BildB'));
  const { d, s, statusDatei } = baue();
  d.maengel[0].bilder = [a, weg];
  await s.takt(um(20, 9));
  const pfad = (id: string, basis = 'Feuerwehr/Gerätewart') => `${basis}/Bilder/${id}.jpg`;
  assert.deepEqual([...dateien.keys()], [pfad(a), 'Feuerwehr/Gerätewart/geraetewart-2026-12-20-0900.json']);
  assert.equal(dateien.get(pfad(a)), 'BildA');
  d.maengel[0].bilder.push(b);
  anfragen = [];
  graphStatus = 503;
  await s.takt(um(21, 9));
  graphStatus = 200;
  await s.takt(um(21, 10));
  assert.ok(dateien.has(pfad(b)));
  assert.ok(!anfragen.some(x => x.was.startsWith('PUT') && x.was.includes(a)), 'nicht noch einmal');
  const anderswo = sp.erzeugeSharepoint({ angaben: { ...ANGABEN, ordner: 'Neu' }, statusDatei, lade: async () => d, melde, bild: async id => bilder.get(id) ?? null, protokoll: async () => protokollText });
  await anderswo.jetzt(um(21, 11));
  assert.ok(dateien.has(pfad(a, 'Neu')) && dateien.has(pfad(b, 'Neu')), 'neuer Ordner bekommt alle');
});

test('Von Hand ersetzt die Sicherung von heute, der Stand nennt sie ohne die Zugangsdaten', async () => {
  const { s, statusDatei } = baue();
  await s.takt(um(20, 0, 5));
  const status = await s.jetzt(um(20, 15, 30));
  assert.equal(dateien.size, 1);
  assert.equal(status.zuletzt?.datei, 'geraetewart-2026-12-20-1530.json');
  assert.match(status.zuletzt!.link, /^https:\/\/firma/);
  for (const text of [JSON.stringify(status), fs.readFileSync(statusDatei, 'utf-8')]) assert.ok(!text.includes('geheim') && !text.includes('tok'));
});

test('Ein leerer Bestand wird nicht von selbst hochgeladen', async () => {
  const { s } = baue(leererBestand());
  await s.takt(um(20, 9));
  assert.equal(anfragen.length, 0);
});

test('Site-ID statt Adresse und Ablage ohne Ordner', async () => {
  const { s } = baue(undefined, { website: SITE, ordner: '' });
  await s.jetzt(um(20, 9));
  assert.deepEqual([...dateien.keys()], ['geraetewart-2026-12-20-0900.json']);
});

test('Fehler werden erklärt', async () => {
  const { s } = baue();
  const erwarte = (text: RegExp) => assert.rejects(s.jetzt(um(20, 9)), text);
  loginFehler = 7000222;
  await erwarte(/abgelaufen/);
  loginFehler = 7000215;
  await erwarte(/nicht die „Geheime ID“/);
  loginFehler = 50076;
  await erwarte(/AADSTS50076/);
  loginFehler = null;
  graphStatus = 403;
  await erwarte(/darf auf dieser Website nicht schreiben/);
  assert.match((await s.status()).fehler!.text, /nicht schreiben/);
  graphStatus = 200;
  assert.equal((await s.jetzt(um(20, 9))).fehler, null);
  await assert.rejects(baue(undefined, { website: 'https://firma.sharepoint.com/:f:/s/Sicherungen/abc' }).s.jetzt(), /Adresse der Website/);
  await assert.rejects(baue(undefined, { ordner: 'a:b' }).s.jetzt(), /Ordnername/);
});

test('Nachricht erst beim dritten Fehlschlag, tagsüber und einmal am Tag', async () => {
  const { d, s } = baue();
  await s.takt(um(19, 12));
  graphStatus = 503;
  for (const stunde of [0, 1, 2, 3, 7]) await s.takt(um(20, stunde));
  assert.equal(nachrichten().length, 0, 'nachts nicht');
  await s.takt(um(20, 8));
  await s.takt(um(20, 9));
  // Hat niemand angekreuzt, geht es an die Glocke in Home Assistant.
  assert.deepEqual(nachrichten().map(a => a.was), ['POST /ha/services/notify/persistent_notification']);
  assert.match(JSON.parse(nachrichten()[0].body).message, /nicht nach SharePoint[\s\S]*Letzte Sicherung dort: 19\.12\.2026/);
  anfragen = [];
  const eingabe = { name: 'A', dienst: 'mobile_app_a', aktiv: true, wochentage: [], uhrzeit: '18:00', themen: [], vorlaufTage: 30, mangelSofort: false };
  assert.throws(() => speichereBenachrichtigung(d, null, eingabe), /Thema/);
  speichereBenachrichtigung(d, null, { ...eingabe, uploadFehler: true });
  await s.takt(um(21, 8));
  assert.deepEqual(nachrichten().map(a => a.was), ['POST /ha/services/notify/mobile_app_a']);
  graphStatus = 200;
  await s.takt(um(21, 9));
  graphStatus = 503;
  anfragen = [];
  await s.takt(um(22, 9));
  assert.equal(nachrichten().length, 0, 'nach einem Erfolg zählt es von vorn');
});

test('Unvollständig eingerichtet: nichts geschieht, der Stand nennt was fehlt', async () => {
  const { s } = baue(undefined, { schluessel: '' });
  await s.takt(um(20, 9));
  assert.equal(anfragen.length, 0);
  assert.deepEqual((await s.status()).fehlt, ['Schlüssel']);
  await assert.rejects(s.jetzt(), /Es fehlt noch: Schlüssel/);
  assert.deepEqual((await baue(undefined, { website: '', mandant: '', anwendung: '', schluessel: '' }).s.status()).fehlt, []);
});
