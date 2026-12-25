import assert from 'node:assert/strict';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import type { Request } from 'express';

/** config liest die Umgebung beim Laden – sie muss vor dem Import stehen. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-app-'));
const datei = path.join(ordner, 'geraetewart.json');
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({
  feuerwehr: 'FF Test', anmeldung: 'nur_direktzugriff', benutzer: [{ name: 'Anna', passwort: 'geheim' }],
}));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

let basis = '';
let token = '';
let schliessen = () => {};

const ruf = async (methode: string, pfad: string, body?: unknown, kopf: Record<string, string> = { authorization: `Bearer ${token}` }) => {
  const r = await fetch(basis + pfad, {
    method: methode, headers: { 'content-type': 'application/json', ...kopf }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, daten: await r.json() as any };
};

before(async () => {
  const { app } = await import('./app');
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

test('Ohne Anmeldung kommt niemand an die Daten', async () => {
  assert.equal((await ruf('GET', '/stand', undefined, {})).status, 401);
  assert.equal((await ruf('GET', '/sicherung', undefined, {})).status, 401);
});

test('Ein nachgemachter Ingress-Header hebelt die Anmeldung nicht aus', async () => {
  const kopf = { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-name': 'admin', 'x-forwarded-for': '172.30.32.2' };
  assert.equal((await ruf('GET', '/stand', undefined, kopf)).status, 401);
});

test('Anfragen vom Supervisor brauchen keine Anmeldung und bringen den Namen mit', async () => {
  const { identitaet } = await import('./auth');
  const anfrage = (remoteAddress: string) => ({
    socket: { remoteAddress }, headers: { 'x-remote-user-id': 'abc123', 'x-remote-user-display-name': Buffer.from('Jörg', 'utf-8').toString('latin1') },
  }) as unknown as Request;
  assert.deepEqual(await identitaet(anfrage('172.30.32.2')), { name: 'Jörg', schluessel: 'ha:abc123' });
  assert.equal(await identitaet(anfrage('192.168.1.5')), null);
});

test('Anmelden: falsches und richtiges Passwort', async () => {
  assert.equal((await ruf('POST', '/login', { name: 'Anna', passwort: 'falsch' }, {})).status, 401);
  const gut = await ruf('POST', '/login', { name: 'anna', passwort: 'geheim' }, {});
  assert.equal(gut.status, 200);
  token = gut.daten.token;
  assert.deepEqual((await ruf('GET', '/sitzung')).daten, { feuerwehr: 'FF Test', angemeldet: true, benutzer: 'Anna', benutzerFehlen: false, haAnmeldung: false, doppelt: false });
});

test('Manipuliertes Token wird abgelehnt', async () => {
  const [, sig] = token.split('.');
  const falsch = Buffer.from(JSON.stringify({ n: 'Anna', exp: Date.now() * 2 })).toString('base64url');
  assert.equal((await ruf('GET', '/stand', undefined, { authorization: `Bearer ${falsch}.${sig}` })).status, 401);
});

test('Anlegen, Mangel, Verlauf mit Benutzername', async () => {
  const { daten: stand } = await ruf('GET', '/stand');
  const kategorieId = stand.kategorien.find((k: any) => k.name === 'Sonstiges').id;
  const neu = await ruf('POST', '/artikel', { kategorieId, nummer: 'G-1' });
  assert.equal(neu.status, 200);
  assert.equal((await ruf('POST', '/maengel', { artikelId: neu.daten.id, beschreibung: 'Kaputt' })).status, 200);
  const { daten } = await ruf('GET', '/stand');
  assert.equal(daten.kennzahlen.maengel, 1);
  const verlauf = await ruf('GET', `/artikel/${neu.daten.id}/verlauf`);
  assert.deepEqual(verlauf.daten.map((v: any) => v.wer), ['Anna', 'Anna']);
});

test('Scheitert eine Sammelaktion, bleibt alles beim Alten', async () => {
  const vorher = fs.readFileSync(datei, 'utf-8');
  const { daten: stand } = await ruf('GET', '/stand');
  const r = await ruf('POST', '/umlagern', { ids: [stand.artikel[0].id, 999999], standortId: stand.standorte[0].id });
  assert.equal(r.status, 404);
  assert.equal(fs.readFileSync(datei, 'utf-8'), vorher);
});

test('Gleichzeitige Änderungen gehen nicht verloren', async () => {
  const { daten: stand } = await ruf('GET', '/stand');
  const kategorieId = stand.kategorien[0].id;
  await Promise.all(Array.from({ length: 20 }, (_, i) => ruf('POST', '/artikel', { kategorieId, nummer: `X-${i}` })));
  assert.equal((await ruf('GET', '/stand')).daten.artikel.length, stand.artikel.length + 20);
});

test('Beispieldaten nur in leeren Bestand; kaputte Sicherung ändert nichts', async () => {
  assert.equal((await ruf('POST', '/beispieldaten')).status, 409);
  const vorher = fs.readFileSync(datei, 'utf-8');
  assert.equal((await ruf('POST', '/sicherung', { daten: { version: 1 }, grund: 'Test' })).status, 400);
  assert.equal(fs.readFileSync(datei, 'utf-8'), vorher);
});

test('Sicherung einspielen legt den alten Stand daneben', async () => {
  const sicherung = (await ruf('GET', '/sicherung')).daten;
  assert.equal((await ruf('POST', '/sicherung', { daten: sicherung, grund: 'Test' })).status, 200);
  assert.ok(fs.readdirSync(ordner).some(n => n.startsWith('geraetewart.json.backup-')));
});

test('Automatische Sicherungen: auflisten und lesen, aber keine andere Datei', async () => {
  fs.mkdirSync(path.join(ordner, 'sicherungen'), { recursive: true });
  fs.writeFileSync(path.join(ordner, 'sicherungen', 'geraetewart-2026-01-01.json'), '{"version":1}');
  const liste = (await ruf('GET', '/sicherungen')).daten as { name: string; art: string }[];
  assert.ok(liste.some(s => s.art === 'taeglich' && s.name === 'geraetewart-2026-01-01.json'));
  assert.ok(liste.some(s => s.art === 'vorher'));
  assert.deepEqual((await ruf('GET', '/sicherungen/geraetewart-2026-01-01.json')).daten, { version: 1 });
  for (const n of ['options.json', '.session-secret', 'geraetewart.json', '..%2Foptions.json', '..%2F..%2Fetc%2Fpasswd']) assert.equal((await ruf('GET', `/sicherungen/${n}`)).status, 404, n);
  assert.equal((await ruf('GET', '/sicherungen', undefined, {})).status, 401);
});

test('Import: Vorschau speichert nichts, Übernehmen sichert vorher', async () => {
  const { daten: quelle } = await ruf('GET', '/sicherung');
  quelle.artikel = [{ ...quelle.artikel[0], nummer: 'NEU-1', barcode: '' }];
  Object.assign(quelle, { pruefungen: [], maengel: [], verlauf: [] });
  const vorher = fs.readFileSync(datei, 'utf-8');
  const sicherungen = () => fs.readdirSync(ordner).filter(n => n.includes('.backup-')).length;
  const anzahl = sicherungen();
  assert.equal((await ruf('POST', '/import/vorschau', quelle)).daten.neu, 1);
  assert.equal(fs.readFileSync(datei, 'utf-8'), vorher);
  assert.equal((await ruf('POST', '/import', quelle)).daten.neu, 1);
  assert.equal(sicherungen(), anzahl + 1);
  assert.ok((await ruf('GET', '/stand')).daten.artikel.some((a: any) => a.nummer === 'NEU-1'));
  assert.equal((await ruf('POST', '/import', { version: 1 })).status, 400);
});

test('Ohne Home Assistant: keine Ziele, Testnachricht wird erklärt', async () => {
  assert.deepEqual((await ruf('GET', '/benachrichtigungen/ziele')).daten, { moeglich: false, ziele: [] });
  assert.equal((await ruf('POST', '/benachrichtigungen/test', { dienste: ['mobile_app_x'] })).status, 409);
  assert.equal((await ruf('GET', '/benachrichtigungen/ziele', undefined, {})).status, 401);
});

test('Bremse nach zu vielen Fehlversuchen, auch mit wechselndem X-Forwarded-For', async () => {
  let status = 0;
  for (let i = 0; i < 11; i++) {
    status = (await ruf('POST', '/login', { name: 'Anna', passwort: 'x' }, { 'x-forwarded-for': `10.0.0.${i}` })).status;
  }
  assert.equal(status, 429);
});
