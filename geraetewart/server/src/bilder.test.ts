import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import type { Daten } from './typen';

/** config liest die Umgebung beim Laden – sie muss vor dem Import stehen. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-bilder-'));
const datei = path.join(ordner, 'geraetewart.json');
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({ benutzer: ['Chefin', 'Kai', 'Schlauch', 'Niemand'].map(name => ({ name, passwort: 'geheim' })) }));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

const JPEG = (inhalt: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(inhalt)]).toString('base64');
const TAG = 24 * 60 * 60 * 1000;
let basis = '';
let schliessen = () => {};
let raeume: typeof import('./bilder').raeumeBilder;
const token: Record<string, string> = {};
const hole = (wer: string, methode: string, pfad: string, body?: unknown) => fetch(basis + pfad, {
  method: methode, headers: { 'content-type': 'application/json', ...(token[wer] && { authorization: `Bearer ${token[wer]}` }) }, body: body === undefined ? undefined : JSON.stringify(body),
});
const ruf = async (wer: string, methode: string, pfad: string, body?: unknown) => {
  const r = await hole(wer, methode, pfad, body);
  return { status: r.status, daten: await r.json() as any };
};
const daten = (): Daten => JSON.parse(fs.readFileSync(datei, 'utf-8'));
const mangel = (id: number) => daten().maengel.find(m => m.id === id)!;
const platte = () => (fs.existsSync(path.join(ordner, 'bilder')) ? fs.readdirSync(path.join(ordner, 'bilder')) : []);
const melde = (wer: string, bilder?: unknown, artikelId = daten().artikel[0].id) => ruf(wer, 'POST', '/maengel', { artikelId, beschreibung: 'Riss', bilder });

before(async () => {
  const { app } = await import('./app');
  const { erzeugeToken } = await import('./auth');
  raeume = (await import('./bilder')).raeumeBilder;
  for (const n of ['Chefin', 'Kai', 'Schlauch', 'Niemand']) token[n] = erzeugeToken(n);
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
  assert.equal((await ruf('Chefin', 'POST', '/beispieldaten')).status, 200);
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

test('Ein Bestand von vorher hat einfach keine Bilder', async () => {
  const alt = daten() as any;
  for (const m of alt.maengel) delete m.bilder;
  fs.writeFileSync(datei, JSON.stringify(alt));
  const { status, daten: s } = await ruf('Chefin', 'GET', '/stand');
  assert.equal(status, 200);
  assert.ok(s.maengel.length > 0 && s.maengel.every((m: any) => m.bilder.length === 0));
});

test('Mangel mit Bildern melden, ansehen, nachreichen, ausblenden, entfernen', async () => {
  assert.equal((await melde('Chefin')).status, 200, 'ohne Bild geht es wie bisher');
  const { daten: { id } } = await melde('Chefin', [JPEG('eins'), JPEG('zwei')]);
  const [eins, zwei] = mangel(id).bilder;
  assert.deepEqual(platte().sort(), [`${eins}.jpg`, `${zwei}.jpg`].sort());
  const r = await hole('Chefin', 'GET', `/bilder/${eins}`);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString('base64'), JPEG('eins'));
  assert.equal((await ruf('Chefin', 'POST', `/maengel/${id}/bilder`, { bilder: [JPEG('drei')] })).status, 200);
  assert.equal(mangel(id).bilder.length, 3);
  assert.equal(mangel(id).bildSummen[eins], createHash('sha256').update(Buffer.from(JPEG('eins'), 'base64')).digest('hex'));
  assert.equal((await ruf('Chefin', 'POST', `/bilder/${eins}/ausblenden`, {})).status, 400, 'Grund ist Pflicht');
  assert.equal((await ruf('Chefin', 'POST', `/bilder/${eins}/ausblenden`, { grund: 'unscharf' })).status, 200);
  assert.ok(platte().includes(`${eins}.jpg`) && !mangel(id).bilder.includes(eins));
  assert.equal((await hole('Chefin', 'GET', `/bilder/${eins}`)).status, 200);
  await raeume(Date.now() + 2 * TAG);
  assert.ok(platte().includes(`${eins}.jpg`), 'Aufräumen lässt Ausgeblendetes liegen');
  for (const b of [eins, zwei]) assert.equal((await ruf('Chefin', 'POST', `/bilder/${b}/entfernen`, { grund: 'Person darauf' })).status, 200);
  assert.ok(!platte().includes(`${eins}.jpg`) && !platte().includes(`${zwei}.jpg`));
  assert.deepEqual(mangel(id).ausgeblendet.map(b => [b.bild, b.grund, b.entfernt]), [[eins, 'Person darauf', true], [zwei, 'Person darauf', true]]);
  assert.ok(mangel(id).bildSummen[zwei], 'die Prüfsumme bleibt');
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${eins}`, { inhalt: JPEG('eins') })).status, 404, 'Entferntes kommt nicht zurück');
  assert.ok(daten().verlauf.some(v => v.text.includes('2 Bilder')) && daten().verlauf.some(v => v.text.startsWith('Bild endgültig entfernt')));
});

test('Was kein Bild ist oder zu viel, wird abgelehnt und hinterlässt nichts', async () => {
  const vorher = [platte().length, daten().maengel.length];
  const html = Buffer.from('<script>').toString('base64');
  assert.equal((await melde('Chefin', [JPEG('gut'), html])).status, 400);
  assert.equal((await melde('Chefin', [42])).status, 413);
  assert.equal((await melde('Chefin', [JPEG('x'.repeat(4 * 1024 * 1024))])).status, 413);
  assert.equal((await melde('Chefin', Array(6).fill(JPEG('x')))).status, 400);
  assert.equal((await ruf('Chefin', 'POST', '/maengel', { artikelId: daten().artikel[0].id, beschreibung: '', bilder: [JPEG('x')] })).status, 400, 'ohne Beschreibung');
  assert.deepEqual([platte().length, daten().maengel.length], vorher);
  const { daten: { id } } = await melde('Chefin', Array(4).fill(JPEG('x')));
  assert.equal((await ruf('Chefin', 'POST', `/maengel/${id}/bilder`, { bilder: [JPEG('a'), JPEG('b')] })).status, 409);
  assert.equal(platte().length, vorher[0] + 4);
});

test('Über die ID kommt man an keine andere Datei', async () => {
  for (const id of ['..%2F..%2Foptions', '..%2Fgeraetewart.json', 'x', '0'.repeat(32)]) assert.ok([403, 404].includes((await hole('Chefin', 'GET', `/bilder/${id}`)).status), id);
  const boese = daten() as any;
  boese.maengel[0].bilder = ['../../options'];
  assert.equal((await ruf('Chefin', 'POST', '/sicherung', { daten: boese, grund: 'Test' })).status, 400);
  const doppelt = daten();
  doppelt.maengel[0].bilder = ['a'.repeat(32), 'a'.repeat(32)];
  assert.equal((await ruf('Chefin', 'POST', '/sicherung', { daten: doppelt, grund: 'Test' })).status, 400);
});

test('Sicherung einspielen: Bilder kommen einzeln zurück', async () => {
  const { daten: { id } } = await melde('Chefin', [JPEG('weg')]);
  const [bild] = mangel(id).bilder;
  fs.unlinkSync(path.join(ordner, 'bilder', `${bild}.jpg`));
  assert.equal((await hole('Chefin', 'GET', `/bilder/${bild}`)).status, 404);
  assert.equal((await ruf('Chefin', 'POST', '/sicherung', { daten: daten(), grund: 'Test' })).status, 200);
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${bild}`, { inhalt: Buffer.from('nein!').toString('base64') })).status, 400);
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${bild}`, { inhalt: JPEG('weg') })).status, 200);
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${bild}`, { inhalt: JPEG('anders') })).status, 409, 'ein anderes Bild geht nicht');
  assert.equal(Buffer.from(await (await hole('Chefin', 'GET', `/bilder/${bild}`)).arrayBuffer()).toString('base64'), JPEG('weg'), 'Vorhandenes bleibt');
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${'b'.repeat(32)}`, { inhalt: JPEG('x') })).status, 404);
});

test('Aufräumen löscht nur, was auch in keiner Sicherung mehr steht', async () => {
  const artikelId = daten().artikel[1].id;
  const { daten: { id } } = await melde('Chefin', [JPEG('alt')], artikelId);
  const [bild] = mangel(id).bilder;
  const da = () => platte().includes(`${bild}.jpg`);
  const sicherungen = path.join(ordner, 'sicherungen');
  fs.mkdirSync(sicherungen, { recursive: true });
  fs.copyFileSync(datei, path.join(sicherungen, 'geraetewart-2026-01-01.json'));
  assert.equal((await ruf('Chefin', 'DELETE', `/artikel/${artikelId}`)).status, 409, 'mit Mangel bleibt der Artikel');
  const ohne = daten();
  ohne.maengel = ohne.maengel.filter(m => m.id !== id);
  fs.writeFileSync(datei, JSON.stringify(ohne));
  const andere = platte().length;
  await raeume(Date.now() + 2 * TAG);
  assert.ok(da(), 'eine Sicherung nennt es noch');
  for (const n of fs.readdirSync(ordner).filter(x => x.includes('.backup-'))) fs.unlinkSync(path.join(ordner, n));
  fs.unlinkSync(path.join(sicherungen, 'geraetewart-2026-01-01.json'));
  await raeume();
  assert.ok(da(), 'zu frisch');
  assert.equal(await raeume(Date.now() + 2 * TAG), 1);
  assert.ok(!da());
  assert.equal(platte().length, andere - 1);

  const gut = fs.readFileSync(datei);
  fs.writeFileSync(datei, '{kaputt');
  await assert.rejects(raeume(Date.now() + 2 * TAG));
  assert.equal(platte().length, andere - 1, 'bei defektem Bestand wird nichts gelöscht');
  fs.writeFileSync(datei, gut);
});

test('Bilder sieht nur, wer den Mangel sieht', async () => {
  const d = daten();
  const art = (id: number) => d.kategorien.find(k => k.id === d.artikel.find(a => a.id === id)!.kategorieId)!.art;
  const geraet = d.artikel.find(a => a.status !== 'ausgemustert' && art(a.id) !== 'schlauch')!;
  const { daten: { id } } = await melde('Chefin', [JPEG('geheim')], geraet.id);
  const [bild] = mangel(id).bilder;
  assert.equal((await ruf('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: null })).status, 200);
  const { rollen } = (await ruf('Chefin', 'GET', '/rechte')).daten;
  for (const [name, rolle] of [['Kai', 'Kamerad'], ['Schlauch', 'Schlauchwart']]) {
    assert.equal((await ruf('Chefin', 'PUT', '/rechte/personen', { schluessel: `login:${name.toLowerCase()}`, name, admin: false, rollenIds: [rollen.find((r: any) => r.name === rolle).id] })).status, 200);
  }
  assert.equal((await hole('niemand angemeldet', 'GET', `/bilder/${bild}`)).status, 401);
  for (const [wer, ansehen, dazu] of [['Kai', 200, 200], ['Schlauch', 403, 403], ['Niemand', 403, 403]] as const) {
    assert.equal((await hole(wer, 'GET', `/bilder/${bild}`)).status, ansehen, wer);
    const vorher = platte().length;
    assert.equal((await ruf(wer, 'POST', `/maengel/${id}/bilder`, { bilder: [JPEG(wer)] })).status, dazu, wer);
    assert.equal(platte().length, vorher + (dazu === 200 ? 1 : 0), wer);
    for (const was of ['ausblenden', 'entfernen']) assert.equal((await ruf(wer, 'POST', `/bilder/${bild}/${was}`, { grund: 'x' })).status, 403, wer);
    assert.equal((await ruf(wer, 'PUT', `/bilder/${bild}`, { inhalt: JPEG('x') })).status, 403, wer);
  }
  const stand = (await ruf('Schlauch', 'GET', '/stand')).daten;
  assert.ok(!JSON.stringify(stand).includes(bild));
});
