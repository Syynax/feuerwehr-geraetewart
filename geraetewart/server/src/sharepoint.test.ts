import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import test, { after, before, beforeEach } from 'node:test';
import os from 'os';
import path from 'path';
import { speichereBenachrichtigung } from './domain/benachrichtigung';
import { pruefeDaten } from './domain/bestand';
import type { Entwurf } from './protokoll';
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
let verfaelschtIn = '';
let loeschStatus = 204;
const SITE = 'firma.sharepoint.com,11111111-1111-1111-1111-111111111111,22222222-2222-2222-2222-222222222222';
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', t => { teile.push(t); });
  req.on('end', () => {
    const body = Buffer.concat(teile).toString(req.headers['content-type'] === 'application/pdf' ? 'latin1' : 'utf-8');
    const url = decodeURIComponent(req.url!);
    if (!url.startsWith('/ablage/')) anfragen.push({ was: `${req.method} ${url}`, auth: req.headers.authorization, body });
    const antwort = (status: number, daten: unknown = {}) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(daten)); };
    if (url.startsWith('/login/')) return loginFehler ? antwort(401, { error_codes: [loginFehler] }) : antwort(200, { access_token: 'tok' });
    if (url.startsWith('/ha/')) return antwort(200, []);
    if (url.startsWith('/ablage/')) {
      assert.equal(req.headers.authorization, undefined);
      return res.end(Buffer.from(dateien.get(url.slice('/ablage/'.length))!, url.endsWith('.pdf') ? 'latin1' : 'utf-8'));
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
    const [adresse, umbenennen] = url.split('?@microsoft.graph.conflictBehavior=');
    let ziel = adresse.startsWith(`${wurzel}:/`) && /^(.*):\/content$/.exec(adresse.slice(wurzel.length + 2))?.[1];
    if (req.method === 'GET' && ziel && dateien.has(ziel)) {
      // Wie bei Microsoft: weitergeleitet an einen anderen Server, dem der Zugang nicht verraten werden darf.
      res.writeHead(302, { location: `http://localhost:${(server.address() as AddressInfo).port}/ablage/${encodeURIComponent(ziel)}` });
      return res.end();
    }
    if (req.method !== 'PUT' || !ziel) return antwort(404);
    const eltern = ziel.split('/').slice(0, -1).join('/');
    if (eltern && !ordner.has(eltern)) return antwort(404);
    if (umbenennen === 'rename' && dateien.has(ziel)) ziel = ziel.replace(/(\.\w+)$/, ' 1$1');
    dateien.set(ziel, verfaelscht || (verfaelschtIn && ziel.includes(verfaelschtIn)) ? body.slice(0, -10) : body);
    antwort(201, { id: kennung(ziel), name: ziel.split('/').at(-1), webUrl: `https://firma.sharepoint.com/${ziel}` });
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
beforeEach(() => { anfragen = []; dateien = new Map(); ordner = new Set(); loginFehler = null; graphStatus = 200; verfaelscht = false; verfaelschtIn = ''; loeschStatus = 204; summen = new Map(); vermerkt = []; zeitraeume = []; });

const ANGABEN = { website: 'https://firma.sharepoint.com/sites/Sicherungen/SitePages/Home.aspx', mandant: 'mandant', anwendung: 'app', schluessel: 'streng+geheim&', ordner: 'Feuerwehr/Gerätewart' };
let nr = 0;
const bilder = new Map<string, Buffer>();
let protokollText = '';
let summen = new Map<number, string>();
let vermerkt: Entwurf[] = [];
let zeitraeume: [string | null, string][] = [];
const umgebung = {
  summen: async () => summen, vermerke: async (...e: Entwurf[]) => { vermerkt.push(...e); },
  nachweis: async (_d: Daten, von: string | null, bis: string) => { zeitraeume.push([von, bis]); return { pdf: Buffer.from([37, 80, 68, 70, 200, 255, 0, 10]), vermerk: { aktion: 'Nachweis erstellt', art: 'Vermerk', id: null, artikelId: null, bezeichnung: '' } }; },
};
/** `status`: Sonst liegen Monatssicherung und Nachweise schon dort, damit es in den Tests nur um die Sicherung geht. */
const baue = (d: Daten = beispielBestand(), angaben: Partial<typeof ANGABEN> = {}, status?: object) => {
  const statusDatei = path.join(tmp, `status-${nr++}.json`);
  const a = { ...ANGABEN, ...angaben };
  fs.writeFileSync(statusDatei, JSON.stringify(status ?? { monat: { zeit: '2026-12-01T12:00:00Z', datei: 'x', link: '' }, nachweisBis: '2099-12', zusatzZiel: `${a.website}|${a.ordner}`, pruefsumme: { zeit: '2026-12-01T00:00:00Z', nr: 1 } }));
  const neu = () => sp.erzeugeSharepoint({ angaben: { ...ANGABEN, ...angaben }, statusDatei, lade: async () => d, melde, bild: async id => bilder.get(id) ?? null, protokoll: async () => protokollText, ...umgebung });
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
  const anderswo = sp.erzeugeSharepoint({ angaben: { ...ANGABEN, ordner: 'Neu' }, statusDatei, lade: async () => d, melde, bild: async id => bilder.get(id) ?? null, protokoll: async () => protokollText, ...umgebung });
  await anderswo.jetzt(um(21, 11));
  assert.ok(dateien.has(pfad(a, 'Neu')) && dateien.has(pfad(b, 'Neu')), 'neuer Ordner bekommt alle');
});

test('Prüfberichte liegen in einem eigenen Ordner, jede Datei einmal', async () => {
  const [pdf, foto, fort] = ['d', 'e', 'f'].map(x => x.repeat(32));
  for (const x of [pdf, foto, fort]) bilder.set(x, Buffer.from(x));
  const { d, s } = baue();
  const bericht = (datei: string, art: 'pdf' | 'jpg', weg = false) => ({ datei, art, name: 'B', summe: '', am: '', von: { konto: '', name: 'T' }, entfernt: weg ? { am: '', von: { konto: '', name: 'T' }, grund: 'x' } : null });
  d.pruefungen[0].berichte = [bericht(pdf, 'pdf'), bericht(foto, 'jpg'), bericht(fort, 'pdf', true)];
  d.pruefungen[1].berichte = [bericht(pdf, 'pdf')];
  await s.takt(um(20, 9));
  assert.deepEqual([...dateien.keys()].slice(0, -1), [`Feuerwehr/Gerätewart/Pruefberichte/${pdf}.pdf`, `Feuerwehr/Gerätewart/Pruefberichte/${foto}.jpg`]);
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

const summenDatei = () => dateien.get(`${O}Pruefsummen/2026-12.txt`) ?? '';

test('Zum Monatswechsel kommt der Nachweis dazu, versäumte Monate auch, und keiner wird gelöscht', async () => {
  const { s, neu } = baue(undefined, {}, {});
  await s.takt(um(20, 0, 5));
  await s.takt(um(20, 1, 5));
  await neu().takt(um(21, 0, 5));
  assert.deepEqual(zeitraeume, [[null, '2026-11-30']], 'der erste reicht von Beginn an');
  assert.equal(dateien.get(`${O}Nachweise/Nachweis-bis-2026-11.pdf`), Buffer.from([37, 80, 68, 70, 200, 255, 0, 10]).toString('latin1'));
  assert.deepEqual(vermerkt[0].felder, [{ feld: 'Abgelegt in SharePoint', alt: null, neu: 'Nachweis-bis-2026-11.pdf' }]);
  // Drei Monate war das Add-on aus. Eine Datei mit dem Namen liegt schon dort.
  dateien.set(`${O}Nachweise/Nachweis-2027-01.pdf`, 'von jemand anderem');
  await s.takt(new Date(2027, 2, 3, 0, 5));
  assert.deepEqual(zeitraeume.slice(1), [['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-31'], ['2027-02-01', '2027-02-28']]);
  assert.deepEqual([...dateien.keys()].filter(n => n.includes('Nachweise/')).map(n => n.split('/').at(-1)).sort(),
    ['Nachweis-2026-12.pdf', 'Nachweis-2027-01 1.pdf', 'Nachweis-2027-01.pdf', 'Nachweis-2027-02.pdf', 'Nachweis-bis-2026-11.pdf']);
  assert.equal(dateien.get(`${O}Nachweise/Nachweis-2027-01.pdf`), 'von jemand anderem');
  assert.equal((await s.status()).nachweis!.datei, 'Nachweis-2027-02.pdf');
});

const monatlich = () => liegt().filter(n => n.startsWith('Monatssicherungen/')).map(n => n.split('/')[1]);
const paarVom = (n: string) => [`${n}-protokoll.jsonl`, `${n}.json`];

test('Die erste Sicherung jedes Monats bleibt, samt Protokoll, neben den zwei täglichen', async t => {
  protokollText = '{"nr":1}\n';
  t.after(() => { protokollText = ''; });
  const { d, s, neu } = baue(undefined, {}, {});
  await s.takt(um(20, 0, 5));
  await s.takt(um(20, 1, 5));
  await neu().takt(um(21, 0, 5));
  await neu().jetzt(um(21, 9));
  const dezember = paarVom('geraetewart-2026-12-20-0005');
  assert.deepEqual(monatlich(), dezember, 'einmal im Monat, auch nach Neustart und von Hand');
  const text = dateien.get(`${O}Monatssicherungen/geraetewart-2026-12-20-0005.json`)!;
  assert.deepEqual(pruefeDaten(JSON.parse(text)), pruefeDaten(d), 'lässt sich einspielen');
  for (const tag of [1, 2, 3]) await s.takt(new Date(2027, 0, tag, 0, 5));
  // Im Februar war das Add-on aus. Dafür gibt es nichts nachzuholen.
  await s.takt(new Date(2027, 2, 3, 0, 5));
  await s.takt(new Date(2027, 2, 4, 0, 5));
  assert.deepEqual(monatlich(), [...dezember, ...paarVom('geraetewart-2027-01-01-0005'), ...paarVom('geraetewart-2027-03-03-0005')]);
  assert.deepEqual(liegt().filter(n => !n.includes('/') && n.endsWith('.json')), ['geraetewart-2027-03-03-0005.json', 'geraetewart-2027-03-04-0005.json'], 'täglich weiter genau zwei');
  assert.equal(dateien.get(`${O}Monatssicherungen/geraetewart-2026-12-20-0005.json`), text, 'unverändert');
  assert.ok(!anfragen.some(a => a.was.startsWith('DELETE') && a.was.includes('Monatssicherungen')));
  assert.equal((await s.status()).monat!.datei, 'geraetewart-2027-03-03-0005.json');
});

test('Kommt die Monatssicherung nur halb an, verschwindet sie wieder und wird nachgeholt', async t => {
  protokollText = '{"nr":1,"text":"lang genug"}\n';
  t.after(() => { protokollText = ''; });
  const { s } = baue(undefined, {}, {});
  verfaelschtIn = 'Monatssicherungen/geraetewart-2026-12-20-0005.json';
  await s.takt(um(20, 0, 5));
  let status = await s.status();
  assert.deepEqual([monatlich(), status.fehler, status.monat], [[], null, null], 'auch das Protokoll dazu ist wieder weg');
  assert.match(status.zusatzFehler!.text, /Monatssicherung ist nicht vollständig/);
  assert.deepEqual(status.dateien, ['geraetewart-2026-12-20-0005.json'], 'die tägliche gilt');
  verfaelschtIn = '';
  await s.takt(um(20, 1, 5));
  status = await s.status();
  assert.deepEqual([monatlich(), status.zusatzFehler], [paarVom('geraetewart-2026-12-20-0105'), null]);
});

test('Es bleiben die letzten zwölf Monatssicherungen, Fremdes und alle Nachweise', async t => {
  protokollText = '{"nr":1}\n';
  t.after(() => { protokollText = ''; });
  const { s } = baue(undefined, {}, {});
  const M = `${O}Monatssicherungen/`;
  const fremd = ['geraetewart-2020-01-01-0005 (Kopie).json', 'geraetewart-alt.json', 'Notiz.txt'];
  await s.takt(new Date(2026, 11, 1, 0, 5));
  for (const n of fremd) dateien.set(M + n, 'x');
  dateien.set(`${M}geraetewart-2026-12-01-0005 1.json`, 'x').set(`${M}geraetewart-2026-12-01-0005-protokoll 1.jsonl`, 'x');
  const monate = () => [...new Set(monatlich().filter(n => !fremd.includes(n)).map(n => n.slice(12, 19)))];
  for (let m = 0; m < 11; m++) await s.takt(new Date(2027, m, 1, 0, 5));
  assert.equal(monate().length, 12);
  assert.equal(monate()[0], '2026-12', 'zwölf, noch ist nichts zu alt');

  loeschStatus = 423;
  await s.takt(new Date(2027, 11, 1, 0, 5));
  assert.equal(monate().length, 13);
  assert.deepEqual([(await s.status()).zusatzFehler, (await s.status()).monat!.datei], [null, 'geraetewart-2027-12-01-0005.json'], 'nicht löschbar: Die neue gilt trotzdem');
  loeschStatus = 204;
  await s.takt(new Date(2028, 0, 1, 0, 5));
  assert.deepEqual([monate().length, monate()[0], monate().at(-1)], [12, '2027-02', '2028-01'], 'holt auch das vom Vormonat nach');
  assert.deepEqual(monatlich().filter(n => fremd.includes(n)).sort(), [...fremd].sort());
  assert.equal(monatlich().length, 24 + fremd.length, 'jede mit Protokoll');
  assert.equal(liegt().filter(n => n.startsWith('Nachweise/')).length, 14, 'Nachweise bleiben alle');

  // Fünf Jahre aus: Die alten sind dann das Einzige, was es von früher gibt.
  await s.takt(new Date(2033, 0, 1, 0, 5));
  assert.deepEqual([monate().length, monate()[0]], [12, '2027-03']);
});

test('Ein anderer Ordner bekommt eine eigene Monatssicherung, eine vorhandene wird nie überschrieben', async () => {
  const { d, statusDatei, s } = baue(undefined, {}, {});
  dateien.set(`${O}Monatssicherungen/geraetewart-2026-12-20-0900.json`, 'schon da');
  await s.takt(um(20, 9));
  assert.deepEqual(monatlich(), ['geraetewart-2026-12-20-0900 1.json', 'geraetewart-2026-12-20-0900.json']);
  assert.equal(dateien.get(`${O}Monatssicherungen/geraetewart-2026-12-20-0900.json`), 'schon da');
  await sp.erzeugeSharepoint({ angaben: { ...ANGABEN, ordner: 'Neu' }, statusDatei, lade: async () => d, melde, bild: async () => null, protokoll: async () => '', ...umgebung }).jetzt(um(20, 11));
  assert.ok(dateien.has('Neu/Monatssicherungen/geraetewart-2026-12-20-1100.json'));
});

test('Klappt der Nachweis nicht, gilt die Sicherung trotzdem, und er kommt später', async () => {
  const { d, statusDatei } = baue(undefined, {}, {});
  let kaputt = true;
  const s = sp.erzeugeSharepoint({ angaben: ANGABEN, statusDatei, lade: async () => d, melde, bild: async () => null, protokoll: async () => '', ...umgebung,
    nachweis: async (x, von, bis) => { if (kaputt) throw new Error('Schrift fehlt'); return umgebung.nachweis(x, von, bis); } });
  for (const stunde of [8, 9]) await s.takt(um(20, stunde));
  assert.equal(nachrichten().length, 0);
  await s.takt(um(20, 10));
  await s.takt(um(20, 11));
  assert.equal(nachrichten().length, 1);
  assert.match(JSON.parse(nachrichten()[0].body).message, /Die tägliche Sicherung ist dort/);
  let status = await s.status();
  assert.deepEqual([status.fehler, status.zuletzt!.datei, status.zusatzFehler!.text], [null, 'geraetewart-2026-12-20-0800.json', 'Unerwarteter Fehler beim Hochladen.']);
  kaputt = false;
  await s.takt(um(20, 12));
  status = await s.status();
  assert.deepEqual([status.zusatzFehler, status.nachweis!.datei], [null, 'Nachweis-bis-2026-11.pdf']);
});

test('Prüfsummen: jeden Tag eine Zeile, ein ausgetauschtes oder gekürztes Protokoll fällt auf', async () => {
  const { s } = baue();
  summen = new Map([[1, 'a1'], [2, 'a2']]);
  await s.takt(um(20, 9));
  await s.takt(um(20, 10));
  summen.set(3, 'a3');
  await s.takt(um(21, 9));
  assert.deepEqual(summenDatei().trim().split('\n').slice(1).map(z => z.split(' ').slice(1).join(' ')), ['2 a2', '3 a3']);
  assert.equal((await s.status()).abweichung, null);
  // Eine ältere Sicherung von Home Assistant kennt Nr. 3 nicht.
  summen = new Map([[1, 'a1'], [2, 'a2']]);
  await s.takt(um(22, 9));
  assert.match((await s.status()).abweichung!.text, /Am 21\.12\.2026 ging es bis Nr\. 3, hier endet es bei Nr\. 2/);
  assert.equal(nachrichten().length, 1);
  assert.equal(vermerkt.length, 1);
  await s.takt(um(23, 9));
  assert.deepEqual([nachrichten().length, vermerkt.length], [1, 1], 'nur einmal');
  await s.nimmZurKenntnis(um(23, 10));
  await s.takt(um(24, 9));
  assert.equal((await s.status()).abweichung, null, 'ab jetzt zählt nur Neues');
  summen.set(2, 'gefälscht');
  await s.takt(um(25, 9));
  assert.match((await s.status()).abweichung!.text, /ausgetauscht oder geändert: Nr\. 2/);
  assert.equal(summenDatei().trim().split('\n').length, 7);
  await assert.rejects(baue().s.nimmZurKenntnis(), /keine offene Abweichung/);
});

test('Nach dem Monatswechsel zählen auch die Prüfsummen vom alten Monat', async () => {
  const { s } = baue();
  summen = new Map([[1, 'a1'], [2, 'a2']]);
  await s.takt(um(31, 9));
  summen = new Map([[1, 'a1']]);
  await s.takt(new Date(2027, 0, 1, 9));
  assert.match((await s.status()).abweichung!.text, /fehlen Einträge/);
  assert.ok(dateien.has(`${O}Pruefsummen/2027-01.txt`));
});
