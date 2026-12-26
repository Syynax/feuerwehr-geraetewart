import assert from 'node:assert/strict';
import fs from 'fs';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import type { Befaehigung, Daten, PrueferAnsicht, Pruefung } from './typen';

/** config liest die Umgebung beim Laden – sie muss vor dem Import stehen. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-befaehigung-'));
const datei = path.join(ordner, 'geraetewart.json');
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({ benutzer: ['Chefin', 'Kai', 'Ben'].map(name => ({ name, passwort: 'geheim' })) }));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

const PDF = (inhalt = 'x') => Buffer.from(`%PDF-1.7 ${inhalt}`).toString('base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const TAG = 24 * 60 * 60 * 1000;
let basis = '';
let schliessen = () => {};
let raeume: typeof import('./bilder').raeumeBilder;
let heute = '';
const token: Record<string, string> = {};
const hole = (wer: string, methode: string, pfad: string, body?: unknown) => fetch(basis + pfad, {
  method: methode, headers: { 'content-type': 'application/json', authorization: `Bearer ${token[wer]}` }, body: body === undefined ? undefined : JSON.stringify(body),
});
const ruf = async (wer: string, methode: string, pfad: string, body?: unknown) => {
  const r = await hole(wer, methode, pfad, body);
  return { status: r.status, daten: await r.json() as any };
};
const gut = async (wer: string, methode: string, pfad: string, body?: unknown) => {
  const r = await ruf(wer, methode, pfad, body);
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  return r.daten;
};
const daten = (): Daten => JSON.parse(fs.readFileSync(datei, 'utf-8'));
const pruefung = (id: number): Pruefung => daten().pruefungen.find(p => p.id === id)!;
const platte = () => (fs.existsSync(path.join(ordner, 'bilder')) ? fs.readdirSync(path.join(ordner, 'bilder')) : []);
let saege = 0;
let art = 0;
let kategorie = 0;
const trageEin = async (wer: string, mehr: object = {}, ids = [saege]) => {
  const r = await ruf(wer, 'POST', '/pruefungen', { datum: heute, bestanden: true, pruefer: wer, prueferKonto: `login:${wer.toLowerCase()}`, checklisten: {}, auftraege: ids.map(artikelId => ({ artikelId, pruefartId: art })), ...mehr });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  return daten().pruefungen.at(-1)!;
};
const BEF = { konto: 'login:kai', name: 'x', qualifikation: 'Gerätewart nach FwDV 2', fuer: 'alle', seit: '2020-01-01', bis: null, beauftragtVon: 'Wehrführung', urkunde: true };

before(async () => {
  const { app } = await import('./app');
  const { erzeugeToken } = await import('./auth');
  raeume = (await import('./bilder')).raeumeBilder;
  heute = (await import('./domain/fristen')).heute();
  for (const n of ['Chefin', 'Kai', 'Ben']) token[n] = erzeugeToken(n);
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  schliessen = () => server.close();
  kategorie = (await gut('Chefin', 'POST', '/kategorien', { name: 'Leinen', art: 'geraet', pruefarten: [{ name: 'Sicht', intervallMonate: 12 }] })).id;
  art = daten().kategorien.find(k => k.id === kategorie)!.pruefarten[0].id;
  saege = (await gut('Chefin', 'POST', '/artikel', { kategorieId: kategorie, bezeichnung: 'Leine' })).id;
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

test('Stand am Prüftag: gültig, abgelaufen, noch nicht, andere Kategorie, Name statt Konto', async () => {
  const { befaehigungenVon, standAm } = await import('./domain/befaehigung');
  const b = (x: Partial<Befaehigung>): Befaehigung => ({ id: 1, konto: 'k', name: 'Kai', qualifikation: 'GW', fuer: 'alle', seit: '2020-01-01', bis: null, beauftragtVon: '', urkunde: false, ...x });
  const k = { id: 5, art: 'geraet' as const };
  assert.deepEqual(standAm([], k, '2026-01-01'), { art: 'fehlt', text: '' });
  assert.equal(standAm([b({})], k, '2026-01-01').art, 'gueltig');
  assert.equal(standAm([b({ bis: '2026-01-01' })], k, '2026-01-01').art, 'gueltig', 'der letzte Tag zählt mit');
  assert.deepEqual(standAm([b({ bis: '2025-12-31' })], k, '2026-01-01'), { art: 'ungueltig', text: 'GW, galt nur bis 31.12.2025' });
  assert.deepEqual(standAm([b({ seit: '2026-02-01' })], k, '2026-01-01'), { art: 'ungueltig', text: 'GW, gilt erst ab 01.02.2026' });
  assert.equal(standAm([b({ bis: '2025-12-31' }), b({ id: 2, seit: '2019-01-01' })], k, '2026-01-01').art, 'gueltig', 'eine gültige genügt');
  assert.equal(standAm([b({ fuer: 'schlauch' })], k, '2026-01-01').art, 'fehlt');
  assert.equal(standAm([b({ fuer: [4] })], k, '2026-01-01').art, 'fehlt');
  assert.equal(standAm([b({ fuer: [5] })], k, '2026-01-01').art, 'gueltig');
  const alle = [b({}), b({ id: 2, konto: '', name: 'Kai' })];
  assert.deepEqual(befaehigungenVon(alle, 'k', 'Kai').map(x => x.id), [1]);
  assert.deepEqual(befaehigungenVon(alle, '', ' kai ').map(x => x.id), [2], 'nur eingetippt gilt die Befähigung des Kontos nicht');
});

test('Befähigung hinterlegen; der Name kommt vom Konto, die Prüfung behält den Stand von damals', async () => {
  const ohne = await trageEin('Kai');
  assert.deepEqual(ohne.befaehigung, { art: 'fehlt', text: '' }, 'gespeichert wird trotzdem');
  const { id } = await gut('Chefin', 'POST', '/rechte/befaehigungen', BEF);
  assert.equal(daten().rechte.befaehigungen[0].name, 'Kai');
  assert.equal((await ruf('Chefin', 'POST', '/rechte/befaehigungen', { ...BEF, konto: 'login:gibtsnicht' })).status, 409);
  assert.equal((await ruf('Chefin', 'POST', '/rechte/befaehigungen', { ...BEF, bis: '2019-01-01' })).status, 400);
  assert.equal((await ruf('Chefin', 'POST', '/rechte/befaehigungen', { ...BEF, fuer: [] })).status, 400);
  const mit = await trageEin('Kai');
  assert.equal(mit.befaehigung!.text, 'Gerätewart nach FwDV 2, seit 01.01.2020, beauftragt durch Wehrführung, Urkunde liegt vor');
  const pruefer = await gut('Kai', 'GET', '/pruefer') as PrueferAnsicht[];
  assert.deepEqual(pruefer.filter(p => p.ich).map(p => [p.name, p.befaehigungen.length]), [['Kai', 1]]);
  await gut('Chefin', 'POST', '/rechte/befaehigungen', { ...BEF, konto: '', name: 'Uwe ohne Konto' });
  assert.ok((await gut('Kai', 'GET', '/pruefer') as PrueferAnsicht[]).some(p => p.schluessel === '' && p.name === 'Uwe ohne Konto'));
  assert.equal((await trageEin('Kai', { pruefer: 'Uwe ohne Konto', prueferKonto: '' })).befaehigung!.art, 'gueltig');
  await gut('Chefin', 'DELETE', `/rechte/befaehigungen/${id}`);
  assert.equal(pruefung(mit.id).befaehigung!.art, 'gueltig');
});

test('Selbst eingetragen ist bestätigt, für andere muss der Prüfer selbst zustimmen', async () => {
  const eigene = await trageEin('Kai');
  assert.equal(eigene.bestaetigt!.von.konto, 'login:kai');
  const fremde = await trageEin('Chefin', { pruefer: 'Kai', prueferKonto: 'login:kai' });
  assert.equal(fremde.bestaetigt, null);
  const offen = async (wer: string) => (await gut(wer, 'GET', '/stand')).zuBestaetigen;
  assert.deepEqual([await offen('Kai'), await offen('Chefin')], [[fremde.id], []]);
  assert.equal((await ruf('Chefin', 'POST', '/pruefungen/bestaetigen', { ids: [fremde.id] })).status, 409, 'auch der Administrator kann nicht für andere bestätigen');
  await gut('Kai', 'POST', '/pruefungen/bestaetigen', { ids: [fremde.id] });
  assert.equal(pruefung(fremde.id).bestaetigt!.von.konto, 'login:kai');
  assert.equal((await gut('Kai', 'GET', '/stand')).pruefungen.find((p: Pruefung) => p.id === fremde.id).bestaetigt.von.konto, '', 'das Konto geht niemanden etwas an');
  assert.deepEqual(await offen('Kai'), []);
  assert.equal((await ruf('Kai', 'POST', '/pruefungen/bestaetigen', { ids: [fremde.id] })).status, 409);

  // Ändert jemand anderes die Angaben, gilt die Bestätigung nicht mehr für sie. Das Konto bleibt auch ohne erneute Angabe.
  await gut('Chefin', 'PUT', `/pruefungen/${fremde.id}`, { datum: heute, pruefer: 'Kai', prueferKonto: '', bemerkung: 'neu', grund: 'Nachtrag' });
  const neu = pruefung(fremde.id);
  assert.deepEqual([neu.bestaetigt, neu.prueferKonto, typeof neu.fassungen.at(-1)!.alt.bestaetigt], [null, 'login:kai', 'string']);
  await gut('Kai', 'PUT', `/pruefungen/${fremde.id}`, { datum: heute, pruefer: 'Kai', prueferKonto: 'login:kai', bemerkung: 'selbst', grund: 'Genauer' });
  assert.ok(pruefung(fremde.id).bestaetigt, 'berichtigt der Prüfer selbst, ist es bestätigt');

  const falsch = await trageEin('Chefin', { pruefer: 'Kai', prueferKonto: 'login:kai' });
  await gut('Chefin', 'POST', `/pruefungen/${falsch.id}/stornieren`, { grund: 'falsch' });
  assert.deepEqual(await offen('Kai'), []);
});

test('Prüfberichte: einmal gespeichert, an allen Prüfungen, als PDF oder Foto', async () => {
  const { id: zweite } = await gut('Chefin', 'POST', '/artikel', { kategorieId: kategorie });
  const vorher = platte().length;
  const firma = { pruefer: 'Herr Extern', prueferKonto: 'login:kai', prueferFirma: 'Prüf GmbH' };
  const p = await trageEin('Chefin', { ...firma, berichte: [{ name: 'Bericht 2026.pdf', inhalt: PDF('a') }, { name: 'foto.jpg', inhalt: JPEG }] }, [saege, zweite]);
  assert.deepEqual([p.befaehigung!.art, p.bestaetigt, p.prueferKonto], ['extern', null, '']);
  assert.equal(platte().length, vorher + 2, 'zwei Dateien, nicht vier');
  const [pdf, foto] = p.berichte;
  assert.deepEqual([pdf.art, pdf.name, foto.art], ['pdf', 'Bericht 2026.pdf', 'jpg']);
  assert.equal(daten().pruefungen.filter(x => x.berichte.some(b => b.datei === pdf.datei)).length, 2);
  const r = await hole('Chefin', 'GET', `/berichte/${pdf.datei}`);
  assert.deepEqual([r.headers.get('content-type'), Buffer.from(await r.arrayBuffer()).toString('base64')], ['application/pdf', PDF('a')]);
  assert.equal((await hole('Chefin', 'GET', `/berichte/${foto.datei}`)).headers.get('content-type'), 'image/jpeg');

  for (const inhalt of [Buffer.from('<html>').toString('base64'), '', 5]) assert.equal((await ruf('Chefin', 'POST', `/pruefungen/${p.id}/berichte`, { berichte: [{ name: 'x.pdf', inhalt }] })).status === 200, false);
  assert.equal((await ruf('Chefin', 'POST', `/pruefungen/${p.id}/berichte`, { berichte: [] })).status, 400);
  assert.equal((await ruf('Chefin', 'POST', `/pruefungen/999999/berichte`, { berichte: [{ name: 'x.pdf', inhalt: PDF() }] })).status, 404);
  const gross = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(6 * 1024 * 1024)]).toString('base64');
  assert.equal((await ruf('Chefin', 'POST', `/pruefungen/${p.id}/berichte`, { berichte: [{ name: 'a', inhalt: gross }, { name: 'b', inhalt: gross }] })).status, 413);
  assert.equal(platte().length, vorher + 2, 'Abgelehntes bleibt nicht liegen');

  await raeume(Date.now() + 2 * TAG);
  assert.equal(platte().length, vorher + 2);
  // Nach dem Einspielen einer Sicherung kommen fehlende Dateien einzeln zurück, aber nur die echten.
  fs.rmSync(path.join(ordner, 'bilder', `${pdf.datei}.pdf`));
  assert.equal((await ruf('Chefin', 'GET', `/berichte/${pdf.datei}`)).status, 404);
  assert.equal((await ruf('Chefin', 'PUT', `/bilder/${pdf.datei}`, { inhalt: PDF('b') })).status, 409);
  await gut('Chefin', 'PUT', `/bilder/${pdf.datei}`, { inhalt: PDF('a') });

  assert.equal((await ruf('Chefin', 'POST', `/berichte/${pdf.datei}/entfernen`, {})).status, 400);
  await gut('Chefin', 'POST', `/berichte/${pdf.datei}/entfernen`, { grund: 'falsche Datei' });
  assert.ok(!platte().includes(`${pdf.datei}.pdf`));
  assert.ok(daten().pruefungen.filter(x => x.berichte.some(b => b.datei === pdf.datei)).every(x => x.berichte[0].entfernt!.grund === 'falsche Datei' && x.berichte[0].summe === pdf.summe));
});

test('Bilder an jeder Prüfung: getrennt vom Prüfbericht der Firma', async () => {
  const { berichtFehlt } = await import('./domain/befaehigung');
  const { pruefeDaten } = await import('./domain/bestand');
  const vorher = platte().length;
  const eigene = await trageEin('Chefin', { pruefer: 'Chefin', bilder: [JPEG, JPEG] });
  assert.deepEqual(eigene.berichte.map(b => [b.art, b.foto, b.name]), [['jpg', true, 'Bild'], ['jpg', true, 'Bild']]);
  const bild = eigene.berichte[0].datei;
  assert.equal((await hole('Chefin', 'GET', `/berichte/${bild}`)).headers.get('content-type'), 'image/jpeg');

  // Ein Foto vom Gerät ersetzt den Bericht der Firma nicht.
  const firma = await trageEin('Chefin', { pruefer: 'Herr Extern', prueferFirma: 'Prüf GmbH', bilder: [JPEG] });
  assert.equal(berichtFehlt(firma), true);
  await gut('Chefin', 'POST', `/pruefungen/${firma.id}/berichte`, { berichte: [{ name: 'B.pdf', inhalt: PDF('z') }] });
  assert.equal(berichtFehlt(daten().pruefungen.find(p => p.id === firma.id)!), false);

  const pfad = `/pruefungen/${eigene.id}/bilder`;
  await gut('Chefin', 'POST', pfad, { bilder: [JPEG, JPEG, JPEG] });
  assert.equal((await ruf('Chefin', 'POST', pfad, { bilder: [JPEG] })).status, 409, 'höchstens fünf');
  await gut('Chefin', 'POST', `/berichte/${bild}/entfernen`, { grund: 'Person zu sehen' });
  assert.ok(!platte().includes(`${bild}.jpg`));
  await gut('Chefin', 'POST', pfad, { bilder: [JPEG] });
  assert.match(daten().verlauf.at(-2)!.text, /^Bild entfernt, .*Person zu sehen/);
  assert.equal((await ruf('Chefin', 'POST', pfad, { bilder: [PDF()] })).status, 400, 'nur Bilder');
  assert.equal((await ruf('Chefin', 'POST', pfad, { bilder: [] })).status, 400);
  assert.equal((await ruf('Chefin', 'POST', pfad, { bilder: Array(6).fill(JPEG) })).status, 400);
  assert.equal(platte().length, vorher + 7, 'Abgelehntes bleibt nicht liegen');
  assert.deepEqual(pruefeDaten(JSON.parse(JSON.stringify(daten()))).pruefungen.at(-1)!.berichte, daten().pruefungen.at(-1)!.berichte);
});

test('Nachweis nennt Befähigung, Bestätigung und Prüfbericht', async () => {
  const { stelleZusammen } = await import('./domain/nachweis');
  const { zeichneNachweis } = await import('./nachweisPdf');
  const p = await trageEin('Chefin', { pruefer: 'Extern', prueferKonto: '', prueferFirma: 'Prüf GmbH' });
  const n = stelleZusammen(daten(), { umfang: { art: 'alles' }, von: null, bis: heute }, { erstelltAm: new Date().toISOString(), erstelltVon: 'T', feuerwehr: 'FW', protokoll: { eintraege: 1, nr: 1, hash: 'h', seit: null, fehler: null } });
  const alle = n.artikel.flatMap(a => a.pruefungen);
  assert.equal(n.befaehigungen, true);
  assert.equal(alle.find(x => x.id === p.id)!.berichtFehlt, true);
  assert.ok(n.zahlen.berichtFehlt === 1 && n.zahlen.ohneBefaehigung > 0 && n.zahlen.unbestaetigt > 0);
  assert.ok(alle.some(x => x.berichte.some(b => b.entfernt === 'falsche Datei')));
  assert.ok((await zeichneNachweis(n, 'N', 'W', JSON.stringify(n))).length > 1000);
});

test('Rechte: nur Administratoren hinterlegen Befähigungen, Berichte sieht nur, wer das Prüfbuch sieht', async () => {
  const bericht = daten().pruefungen.flatMap(p => p.berichte).find(b => !b.entfernt)!;
  await gut('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: null });
  const { rollen } = await gut('Chefin', 'GET', '/rechte');
  const gib = (name: string, rolle: string) => gut('Chefin', 'PUT', '/rechte/personen', { schluessel: `login:${name.toLowerCase()}`, name, admin: false, rollenIds: [rollen.find((r: any) => r.name === rolle).id] });
  await gib('Kai', 'Prüfer');
  await gib('Ben', 'Kamerad');
  assert.equal((await ruf('Kai', 'POST', '/rechte/befaehigungen', BEF)).status, 403);
  assert.equal((await hole('Kai', 'GET', `/berichte/${bericht.datei}`)).status, 200);
  assert.equal((await ruf('Kai', 'POST', `/berichte/${bericht.datei}/entfernen`, { grund: 'x' })).status, 403);
  assert.equal((await ruf('Ben', 'GET', `/berichte/${bericht.datei}`)).status, 403);
  const p = await trageEin('Chefin', { pruefer: 'Ben', prueferKonto: 'login:ben' });
  assert.equal((await ruf('Ben', 'POST', '/pruefungen/bestaetigen', { ids: [p.id] })).status, 403, 'ohne Prüfbuch auch keine Bestätigung');
  assert.equal((await ruf('Kai', 'POST', '/pruefungen/bestaetigen', { ids: [p.id] })).status, 403);
  await gib('Ben', 'Prüfer');
  await gut('Ben', 'POST', '/pruefungen/bestaetigen', { ids: [p.id] });
});

test('Einspielen: jetzige Befähigungen bleiben, ein Bestand von vorher lädt ohne die neuen Angaben', async () => {
  const jetzt = daten();
  const { rechteNachEinspielen } = await import('./domain/rollen');
  const { liesBestand } = { liesBestand: (await import('./domain/bestand')) };
  const alt = structuredClone(jetzt) as any;
  delete alt.rechte.befaehigungen;
  for (const p of alt.pruefungen) { delete p.befaehigung; delete p.bestaetigt; delete p.berichte; }
  const gelesen = liesBestand.pruefeDaten(alt);
  assert.ok(gelesen.pruefungen.every(p => p.befaehigung === null && p.bestaetigt === null && p.berichte.length === 0));
  assert.deepEqual(gelesen.rechte.befaehigungen, []);
  rechteNachEinspielen(jetzt, gelesen, { schluessel: 'login:chefin', name: 'Chefin' });
  assert.deepEqual(gelesen.rechte.befaehigungen, jetzt.rechte.befaehigungen);
  const { wartetAuf } = await import('./domain/befaehigung');
  assert.ok(gelesen.pruefungen.every(p => !wartetAuf(p, p.prueferKonto)), 'Altes verlangt keine Bestätigung');
  assert.deepEqual(liesBestand.pruefeDaten(structuredClone(jetzt)), jetzt, 'eine Sicherung kommt unverändert zurück');
});
