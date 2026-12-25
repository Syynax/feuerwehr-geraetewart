import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import test, { after, before } from 'node:test';
import os from 'os';
import path from 'path';
import { heute } from './domain/fristen';
import type { Daten, RechteAnsicht, Stand } from './typen';

/** config liest die Umgebung beim Laden – sie muss vor dem Import stehen. */
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'geraetewart-rechte-'));
const datei = path.join(ordner, 'geraetewart.json');
const NAMEN = ['Chefin', 'Kai', 'Schlauch', 'Fuehrung', 'Niemand', 'Geraet'];
fs.writeFileSync(path.join(ordner, 'options.json'), JSON.stringify({
  anmeldung: 'nur_direktzugriff', benutzer: NAMEN.map(name => ({ name, passwort: 'geheim' })),
}));
process.env.OPTIONS_FILE = path.join(ordner, 'options.json');
process.env.DATA_FILE = datei;

/** Home Assistant, soweit wir es brauchen: ein WebSocket, der die Benutzer nennt, und die Prüfung der Passwörter. */
const haFragen: any[] = [];
const anders: Record<string, object> = {};
const PASSWOERTER: Record<string, string> = { kamerad: 'ha-geheim', besitzer: 'ha-chef', weg: 'ha-weg', chefin: 'ha-chefin' };
let pruefung = { anzahl: 0, status: 0, dauer: 0, kopf: {} as http.IncomingHttpHeaders };
const ha = http.createServer((req, res) => {
  let t = '';
  req.on('data', x => { t += x; }).on('end', () => setTimeout(() => {
    const { username, password } = JSON.parse(t) as Record<string, string>;
    pruefung = { ...pruefung, anzahl: pruefung.anzahl + 1, kopf: req.headers };
    const gut = req.url === '/auth' && PASSWOERTER[username.trim().toLowerCase()] === password;
    res.writeHead(pruefung.status || (gut ? 200 : 401), { 'content-type': 'application/json' });
    res.end(JSON.stringify(gut ? { result: 'ok', data: {} } : { result: 'error' }));
  }, pruefung.dauer));
}).on('upgrade', (req, socket) => {
  const antwort = (o: unknown) => {
    const text = Buffer.from(JSON.stringify(o));
    const kopf = text.length < 126 ? Buffer.from([0x81, text.length]) : Buffer.from([0x81, 126, text.length >> 8, text.length & 255]);
    socket.write(Buffer.concat([kopf, text]));
  };
  const schluessel = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${schluessel}\r\n\r\n`);
  antwort({ type: 'auth_required' });
  socket.on('error', () => {});
  socket.on('data', (d: Buffer) => {
    if ((d[0] & 15) !== 1) return void socket.end();
    const maske = d.subarray(2, 6);
    const frage = JSON.parse(Buffer.from(d.subarray(6, 6 + (d[1] & 127)).map((b, i) => b ^ maske[i % 4])).toString());
    haFragen.push({ url: req.url, ...frage });
    if (frage.type === 'auth') return antwort({ type: 'auth_ok' });
    const u = (id: string, name: string, mehr = {}) => ({ id, name, is_owner: false, is_active: true, system_generated: false, group_ids: ['system-users'], username: name.toLowerCase(), local_only: false, ...mehr, ...anders[id] });
    antwort({ id: frage.id, type: 'result', success: true, result: [
      u('a1', 'Besitzer', { is_owner: true }), u('a2', 'Admin', { group_ids: ['system-admin'] }), u('b1', 'Kamerad'),
      u('x1', 'Supervisor', { system_generated: true, group_ids: ['system-admin'] }), u('x2', 'Weg', { is_active: false }),
    ] });
  });
});

let basis = '';
let api: any;
let schliessen = () => {};
const token: Record<string, string> = {};
const ruf = async (wer: string, methode: string, pfad: string, body?: unknown) => {
  const r = await fetch(basis + pfad, {
    method: methode, headers: { 'content-type': 'application/json', authorization: `Bearer ${token[wer]}` }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, daten: await r.json() as any };
};
const stand = async (wer: string): Promise<Stand> => (await ruf(wer, 'GET', '/stand')).daten;
const daten = (): Daten => JSON.parse(fs.readFileSync(datei, 'utf-8'));
const rechte = async (): Promise<RechteAnsicht> => (await ruf('Chefin', 'GET', '/rechte')).daten;
const teileZu = async (wer: string, ...rollen: string[]) => {
  const alle = (await rechte()).rollen;
  const r = await ruf('Chefin', 'PUT', '/rechte/personen', {
    schluessel: `login:${wer.toLowerCase()}`, name: wer, admin: false, rollenIds: rollen.map(n => alle.find(x => x.name === n)!.id),
  });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
};

before(async () => {
  await new Promise<void>(r => { ha.listen(0, () => r()); });
  process.env.HA_API = `http://127.0.0.1:${(ha.address() as AddressInfo).port}/core/api`;
  process.env.SUPERVISOR_API = `http://127.0.0.1:${(ha.address() as AddressInfo).port}`;
  process.env.SUPERVISOR_TOKEN = 'supertoken';
  const { app } = await import('./app');
  const { erzeugeToken } = await import('./auth');
  for (const n of NAMEN) token[n] = erzeugeToken(n);
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  api = (app as any)._router.stack.map((l: any) => l.handle).filter((h: any) => h.stack).pop();
  schliessen = () => { server.close(); ha.close(); ha.closeAllConnections(); };
  assert.equal((await ruf('Kai', 'POST', '/beispieldaten')).status, 200);
});
after(() => { schliessen(); fs.rmSync(ordner, { recursive: true }); });

test('Ausgeschaltet darf wie bisher jeder alles', async () => {
  const s = await stand('Kai');
  assert.deepEqual([s.rechteAktiv, s.ich.admin], [false, true]);
  assert.equal(s.artikel.length, daten().artikel.length);
  assert.ok(s.pruefungen.length > 0 && s.artikel.some(a => a.ausgabe?.an));
});

test('Wer einschaltet, wird Administrator; alle anderen sehen zunächst nichts', async () => {
  assert.equal((await ruf('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: null })).status, 200);
  assert.equal((await stand('Chefin')).ich.admin, true);
  const s = await stand('Niemand');
  assert.deepEqual(s.ich, { admin: false, rollen: [] });
  for (const [feld, wert] of Object.entries(s)) if (Array.isArray(wert)) assert.equal(wert.length, 0, feld);
  assert.ok(Object.values(s.kennzahlen).every(n => n === 0));
});

test('Ohne Rolle ist jeder Endpunkt zu', async () => {
  const d = daten();
  const ids: Record<string, number> = {
    artikel: d.artikel[0].id, pruefungen: d.pruefungen[0].id, maengel: d.maengel[0].id, standorte: d.standorte[0].id, material: d.material[0].id,
    reservierungen: d.reservierungen[0].id, kategorien: d.kategorien[0].id, rechte: 1,
  };
  const body = { ids: [d.artikel[0].id], artikelId: d.artikel[0].id, kategorieId: d.kategorien[0].id, auftraege: [{ artikelId: d.artikel[0].id }], schritt: 'schmutzig', dienste: ['x'] };
  const vorher = fs.readFileSync(datei, 'utf-8');
  const wege = api.stack.filter((l: any) => l.route).flatMap((l: any) => Object.keys(l.route.methods).map(m => [m.toUpperCase(), l.route.path]));
  assert.ok(wege.length > 40, `nur ${wege.length} Endpunkte gefunden`);
  for (const [m, p] of wege) {
    if (p === '/stand') continue;
    const pfad = p.replace(':id', String(ids[p.split('/')[1]] ?? 1));
    assert.equal((await ruf('Niemand', m, pfad, m === 'GET' ? undefined : body)).status, 403, `${m} ${pfad}`);
  }
  assert.equal(fs.readFileSync(datei, 'utf-8'), vorher);
});

test('Kamerad sieht den Bestand, aber keine Namen, und darf nur melden', async () => {
  await teileZu('Kai', 'Kamerad');
  const { daten: s } = await ruf('Kai', 'GET', '/stand');
  const d = daten();
  assert.equal(s.artikel.length, d.artikel.length);
  assert.equal(s.pruefungen.length, 0);
  assert.ok(s.material.every((m: any) => m.buchungen.length === 0));
  const ausgegeben = d.artikel.filter(a => a.ausgabe);
  assert.ok(ausgegeben.length > 0);
  for (const a of ausgegeben) {
    assert.ok(!JSON.stringify(s.artikel).includes(a.ausgabe!.an), a.ausgabe!.an);
    assert.equal(s.artikel.find((x: any) => x.id === a.id).ausgabe.an, '');
  }
  assert.equal(s.kennzahlen.rueckgabe, 0);
  const artikelId = d.artikel[0].id;
  assert.equal((await ruf('Kai', 'GET', `/artikel/${artikelId}/verlauf`)).status, 403);
  assert.equal((await ruf('Kai', 'POST', '/maengel', { artikelId, beschreibung: 'Riss' })).status, 200);
  assert.equal((await ruf('Kai', 'POST', `/maengel/${daten().maengel.at(-1)!.id}/beheben`, {})).status, 403);
  assert.equal((await ruf('Kai', 'POST', '/pruefungen', { auftraege: [{ artikelId, pruefartId: 1 }] })).status, 403);
  const buchung = await ruf('Kai', 'POST', `/material/${d.material[0].id}/buchen`, { menge: 1 });
  assert.deepEqual(buchung, { status: 200, daten: { id: d.material[0].id } });
});

test('Schlauchwart sieht und ändert nur Schläuche', async () => {
  await teileZu('Schlauch', 'Schlauchwart');
  const s = await stand('Schlauch');
  const d = daten();
  const schlauchKat = new Set(d.kategorien.filter(k => k.art === 'schlauch').map(k => k.id));
  const schlaeuche = d.artikel.filter(a => schlauchKat.has(a.kategorieId));
  const geraet = d.artikel.find(a => !schlauchKat.has(a.kategorieId))!;
  assert.deepEqual(s.artikel.map(a => a.id), schlaeuche.map(a => a.id));
  assert.ok(s.kategorien.every(k => k.art === 'schlauch'));
  assert.ok([...s.pruefungen, ...s.maengel].every(x => schlaeuche.some(a => a.id === x.artikelId)));
  assert.deepEqual([s.material, s.reservierungen, s.gruppen, s.benachrichtigungen], [[], [], [], []]);

  const { id, ...felder } = schlaeuche[0];
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${id}`, { ...felder, fach: 'R1' })).status, 200);
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${id}`, { ...felder, kategorieId: geraet.kategorieId })).status, 403);
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${geraet.id}`, { ...felder, nummer: 'Z-1' })).status, 403);
  assert.equal((await ruf('Schlauch', 'POST', '/umlagern', { ids: [id, geraet.id], standortId: d.standorte[0].id })).status, 403);
  assert.equal((await ruf('Schlauch', 'DELETE', `/artikel/${id}`)).status, 403);
  // Unbekanntes und Verborgenes sind nicht zu unterscheiden.
  assert.deepEqual(await ruf('Schlauch', 'POST', '/umlagern', { ids: [999999] }), await ruf('Schlauch', 'POST', '/umlagern', { ids: [geraet.id] }));
});

test('Prüfer zum Konto: Liste nur für Prüfende, den Namen setzt der Server', async () => {
  await teileZu('Niemand', 'Prüfer');
  assert.equal((await ruf('Kai', 'GET', '/pruefer')).status, 403);
  const { daten: liste } = await ruf('Niemand', 'GET', '/pruefer');
  assert.ok(liste.some((p: any) => p.schluessel === 'login:kai' && Object.keys(p).join() === 'schluessel,name,ich,befaehigungen'));
  const d = daten();
  const k = d.kategorien.find(x => x.name === 'C-Druckschlauch')!;
  const a = d.artikel.find(x => x.kategorieId === k.id && x.status === 'einsatzbereit')!;
  const trageEin = (wer: string, prueferKonto: string) => ruf(wer, 'POST', '/pruefungen', { auftraege: [{ artikelId: a.id, pruefartId: k.pruefarten[0].id }], datum: heute(), druck: 12, bestanden: true, pruefer: 'Jemand anders', prueferKonto });
  assert.equal((await trageEin('Kai', 'login:gibtsnicht')).status, 403, 'verrät nicht, welche Konten es gibt');
  assert.equal((await trageEin('Niemand', 'login:gibtsnicht')).status, 409);
  assert.equal((await trageEin('Niemand', 'login:kai')).status, 200);
  const p = daten().pruefungen.at(-1)!;
  assert.deepEqual([p.pruefer, p.prueferKonto, p.eingetragenVon!.konto], ['Kai', 'login:kai', 'login:niemand']);
  assert.ok(!JSON.stringify((await ruf('Niemand', 'GET', '/stand')).daten.pruefungen).includes('login:'), 'Konten gehen nicht an die Oberfläche');
  await teileZu('Niemand');
});

test('A-Saugschläuche prüft der Gerätewart, nicht der Schlauchwart', async () => {
  await teileZu('Schlauch', 'Schlauchwart');
  await teileZu('Geraet', 'Gerätewart');
  const d = daten();
  const kat = (name: string) => d.kategorien.find(k => k.name === name)!;
  const [saug, druck] = ['A-Saugschlauch', 'C-Druckschlauch'].map(kat);
  assert.deepEqual([saug.pruefungGeraetewart, druck.pruefungGeraetewart, kat('Haltegurt').pruefungGeraetewart], [true, false, false]);
  const a = d.artikel.find(x => x.kategorieId === saug.id && x.status === 'einsatzbereit')!;
  const c = d.artikel.find(x => x.kategorieId === druck.id && x.status === 'einsatzbereit')!;
  const prüfe = (wer: string, x: typeof a, k: typeof saug) => ruf(wer, 'POST', '/pruefungen', { auftraege: [{ artikelId: x.id, pruefartId: k.pruefarten[0].id }], datum: '2026-06-01', nachtragGrund: 'Papier', druck: 10, bestanden: true, pruefer: 'P' });
  assert.equal((await prüfe('Schlauch', c, druck)).status, 200);
  assert.equal((await prüfe('Schlauch', a, saug)).status, 403);

  // Kein Umweg über „Zuletzt geprüft“ oder eine andere Kategorie; alles Übrige geht.
  const plan = [{ id: saug.pruefarten[0].id, zuletzt: '2026-06-01' }];
  const aendere = (mehr: object) => ruf('Schlauch', 'PUT', `/artikel/${a.id}`, { ...a, startPruefungen: undefined, ...mehr });
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${a.id}/fristen`, { pruefplan: plan })).status, 403);
  assert.equal((await aendere({ pruefplan: plan })).status, 403);
  assert.equal((await aendere({ startPruefungen: { [saug.pruefarten[0].id]: '2026-06-01' } })).status, 403);
  assert.equal((await aendere({ kategorieId: druck.id })).status, 403);
  assert.equal((await aendere({ startPruefungen: a.startPruefungen, fach: 'Dach 2' })).status, 200);
  assert.equal((await ruf('Schlauch', 'POST', '/umlagern', { ids: [a.id], standortId: a.standortId, fach: 'Dach' })).status, 200);
  for (const schritt of ['schmutzig', 'gewaschen', 'einlagern']) assert.equal((await ruf('Schlauch', 'POST', '/schlauchpflege', { schritt, ids: [a.id], datum: '2026-06-01', nachtragGrund: 'Papier', druck: 10, pruefer: 'P' })).status, 200, schritt);
  assert.equal(daten().pruefungen.filter(p => p.artikelId === a.id).length, d.pruefungen.filter(p => p.artikelId === a.id).length);
  assert.ok((await stand('Schlauch')).artikel.find(x => x.id === a.id)!.faelligkeiten.length > 0, 'die Frist sieht er');

  assert.equal((await prüfe('Geraet', a, saug)).status, 200);
  assert.equal((await ruf('Geraet', 'PUT', `/artikel/${a.id}/fristen`, { pruefplan: plan })).status, 200);

  // Gehört die Prüfung zu jeder Wäsche, trägt auch das Waschen sie ein.
  const jeWaesche = { ...saug, pruefarten: [{ ...saug.pruefarten[0], intervallMonate: 0 }] };
  assert.equal((await ruf('Geraet', 'PUT', `/kategorien/${saug.id}`, jeWaesche)).status, 200);
  const wasche = (wer: string) => ruf(wer, 'POST', '/schlauchpflege', { schritt: 'gewaschen', ids: [a.id], datum: '2026-06-01', nachtragGrund: 'Papier', druck: 10, pruefer: 'P' });
  assert.equal((await ruf('Schlauch', 'POST', '/schlauchpflege', { schritt: 'schmutzig', ids: [a.id] })).status, 200);
  assert.equal((await wasche('Schlauch')).status, 403);
  assert.equal((await wasche('Geraet')).status, 200);

  // Umstellbar; eine Seite von vor dem Update ändert daran nichts.
  const { pruefungGeraetewart: _, ...alteSeite } = saug;
  assert.equal((await ruf('Geraet', 'PUT', `/kategorien/${saug.id}`, alteSeite)).status, 200);
  assert.equal((await prüfe('Schlauch', a, saug)).status, 403);
  assert.equal((await ruf('Geraet', 'PUT', `/kategorien/${saug.id}`, { ...saug, pruefungGeraetewart: false })).status, 200);
  assert.equal((await prüfe('Schlauch', a, saug)).status, 200);
  assert.equal((await ruf('Geraet', 'PUT', `/kategorien/${saug.id}`, saug)).status, 200);
});

test('Barcodes anlernen: nur beim eigenen Bereich, nie doppelt, nie ersetzt', async () => {
  const d = daten();
  const schlauchKat = new Set(d.kategorien.filter(k => k.art === 'schlauch').map(k => k.id));
  const [a, b] = d.artikel.filter(x => schlauchKat.has(x.kategorieId) && !x.barcode);
  const geraet = d.artikel.find(x => !schlauchKat.has(x.kategorieId) && !x.barcode)!;
  const lerne = (id: number, barcode: string) => ruf('Schlauch', 'POST', `/artikel/${id}/barcodes`, { barcode });
  const entferne = (id: number, barcode: string) => ruf('Schlauch', 'POST', `/artikel/${id}/barcodes/entfernen`, { barcode });
  const jetzt = () => { const x = daten().artikel.find(y => y.id === a.id)!; return [x.barcode, ...x.weitereBarcodes]; };
  assert.equal((await lerne(a.id, '4711')).status, 200);
  assert.equal(daten().artikel.find(x => x.id === a.id)!.barcode, '4711');
  assert.equal((await lerne(b.id, '4711')).status, 409);
  assert.equal((await lerne(b.id, a.nummer.toLowerCase())).status, 409);
  assert.equal((await lerne(a.id, '4712')).status, 200);
  assert.deepEqual(jetzt(), ['4711', '4712'], 'kommt dazu');
  assert.equal((await lerne(b.id, '4712')).status, 409, 'auch der zweite ist vergeben');
  assert.equal((await lerne(a.id, '4712')).status, 200);
  assert.deepEqual(jetzt(), ['4711', '4712'], 'nicht zweimal');
  assert.equal((await lerne(a.id, '')).status, 400);
  assert.equal((await lerne(geraet.id, '4713')).status, 403);
  const { status, daten: antwort } = await lerne(b.id, geraet.nummer);
  assert.equal(status, 409);
  assert.ok(!antwort.error.includes(geraet.bezeichnung));
  assert.equal((await entferne(a.id, '4711')).status, 200);
  assert.deepEqual(jetzt(), ['4712'], 'der zweite rückt nach');
  assert.equal((await entferne(a.id, '4711')).status, 409);
  assert.equal((await entferne(geraet.id, '4713')).status, 403);
  assert.deepEqual(daten().verlauf.slice(-3).map(v => v.text), ['Barcode angelernt: 4711', 'Barcode angelernt: 4712', 'Barcode entfernt: 4711']);
  assert.equal((await entferne(a.id, '4712')).status, 200);
  assert.deepEqual(jetzt(), ['']);
});

test('Fristen je Gerät ändert nur, wer das Gerät ändern darf', async () => {
  const d = daten();
  const schlauchKat = new Set(d.kategorien.filter(k => k.art === 'schlauch').map(k => k.id));
  const [schlauch, geraet] = [true, false].map(x => d.artikel.find(a => schlauchKat.has(a.kategorieId) === x && a.status !== 'ausgemustert')!);
  const plan = { pruefplan: [{ id: null, name: 'Geheimprüfung', intervallMonate: 12 }] };
  assert.equal((await ruf('Kai', 'PUT', `/artikel/${schlauch.id}/fristen`, plan)).status, 403);
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${geraet.id}/fristen`, plan)).status, 403);
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${schlauch.id}/fristen`, plan)).status, 200);
  assert.ok(JSON.stringify(await stand('Schlauch')).includes('Geheimprüfung'));
  assert.equal((await ruf('Schlauch', 'PUT', `/artikel/${schlauch.id}/fristen`, { pruefplan: [] })).status, 200);
});

test('Mehrere Rollen ergänzen sich, vermischen sich aber nicht', async () => {
  await teileZu('Schlauch', 'Schlauchwart', 'Kamerad');
  const d = daten();
  const s = await stand('Schlauch');
  assert.equal(s.artikel.length, d.artikel.length);
  const geraet = s.artikel.find(a => a.art === 'geraet')!;
  assert.equal((await ruf('Schlauch', 'POST', '/umlagern', { ids: [geraet.id] })).status, 403);
  assert.ok(s.artikel.filter(a => a.art === 'geraet').every(a => !a.ausgabe?.an));
});

test('Eigene Reservierungen darf man löschen, fremde nur mit Recht', async () => {
  await teileZu('Fuehrung', 'Gruppenführer');
  const fahrzeug = daten().standorte.find(s => s.art === 'fahrzeug')!.id;
  const reserviere = (wer: string, tag: string) => ruf(wer, 'POST', '/reservierungen', { standortId: fahrzeug, von: `${tag}T10:00`, bis: `${tag}T12:00`, zweck: 'Übung' });
  const eigene = await reserviere('Fuehrung', '2031-01-01');
  const fremde = await reserviere('Chefin', '2031-01-02');
  assert.deepEqual([eigene.status, fremde.status], [200, 200]);
  assert.equal((await reserviere('Kai', '2031-01-03')).status, 403);
  const s = await stand('Fuehrung');
  assert.deepEqual([eigene, fremde].map(r => s.reservierungen.find(x => x.id === r.daten.id)!.eigene), [true, false]);
  assert.ok(!JSON.stringify(s).includes('login:'));
  assert.equal((await ruf('Fuehrung', 'DELETE', `/reservierungen/${fremde.daten.id}`)).status, 403);
  const neu = { standortId: fahrzeug, von: '2027-03-01T10:00', bis: '2027-03-01T12:00', zweck: 'Geändert' };
  assert.equal((await ruf('Fuehrung', 'PUT', `/reservierungen/${fremde.daten.id}`, neu)).status, 403);
  assert.equal((await ruf('Fuehrung', 'PUT', `/reservierungen/${eigene.daten.id}`, neu)).status, 200);
  assert.equal((await ruf('Fuehrung', 'DELETE', `/reservierungen/${eigene.daten.id}`)).status, 200);
});

test('Gerätewart richtet ein, kommt aber nicht an Sicherung und Rechte', async () => {
  await teileZu('Geraet', 'Gerätewart');
  const d = daten();
  assert.equal((await stand('Geraet')).artikel.length, d.artikel.length);
  assert.equal((await ruf('Geraet', 'GET', `/artikel/${d.artikel[0].id}/verlauf`)).status, 200);
  assert.equal((await ruf('Geraet', 'POST', '/kategorien', { name: 'Neu', art: 'geraet', praefix: 'N', pruefarten: [] })).status, 200);
  assert.equal((await stand('Geraet')).nummernZeigen, false);
  assert.equal((await ruf('Schlauch', 'PUT', '/nummern', { zeigen: true })).status, 403);
  assert.equal((await ruf('Geraet', 'PUT', '/nummern', { zeigen: 'ja' })).status, 400);
  assert.equal((await ruf('Geraet', 'PUT', '/nummern', { zeigen: true })).status, 200);
  assert.equal((await stand('Schlauch')).nummernZeigen, true);
  assert.equal((await ruf('Schlauch', 'PUT', '/ausgabe', { zeigen: false })).status, 403);
  assert.equal((await ruf('Geraet', 'PUT', '/ausgabe', { zeigen: false })).status, 200);
  assert.equal((await stand('Schlauch')).ausgabeZeigen, false);
  assert.equal((await ruf('Geraet', 'PUT', '/ausgabe', { zeigen: true })).status, 200);
  for (const [m, p] of [['GET', '/sicherung'], ['POST', '/sicherung'], ['POST', '/import'], ['GET', '/rechte'], ['PUT', '/rechte'], ['PUT', '/rechte/personen'], ['GET', '/sharepoint'], ['GET', '/protokoll'], ['GET', '/protokoll/pruefen'], ['GET', '/protokoll/datei'], ['GET', '/anmeldungen'], ['POST', '/sicherung/vorschau']]) {
    assert.equal((await ruf('Geraet', m, p, m === 'GET' ? undefined : {})).status, 403, `${m} ${p}`);
  }
});

test('Personen kommen aus Home Assistant und der Konfiguration; Systemkonten nicht', async () => {
  const r = await rechte();
  assert.equal(r.haLesbar, true);
  assert.deepEqual(r.personen.filter(p => p.schluessel.startsWith('ha:')).map(p => [p.name, p.haAdmin]), [['Admin', true], ['Besitzer', true], ['Kamerad', false]]);
  assert.equal(r.personen.filter(p => p.schluessel.startsWith('login:')).length, NAMEN.length);
  assert.deepEqual(haFragen.slice(0, 2), [{ url: '/core/websocket', type: 'auth', access_token: 'supertoken' }, { url: '/core/websocket', id: 1, type: 'config/auth/list' }]);
  const { istHaAdmin } = await import('./haBenutzer');
  assert.deepEqual(await Promise.all(['ha:a1', 'ha:a2', 'ha:b1', 'ha:x1', 'login:a1', ''].map(istHaAdmin)), [true, true, false, false, false, false]);
});

test('Niemand sperrt sich aus: letzter Administrator, benutzte Rollen', async () => {
  assert.equal((await ruf('Chefin', 'PUT', '/rechte/personen', { schluessel: 'login:chefin', name: 'Chefin', admin: false, rollenIds: [] })).status, 409);
  const kamerad = (await rechte()).rollen.find(r => r.name === 'Kamerad')!;
  assert.equal((await ruf('Chefin', 'DELETE', `/rechte/rollen/${kamerad.id}`)).status, 409);
});

test('Eigene Rolle nur für eine Kategorie; prüfen heißt auch ansehen', async () => {
  const kat = daten().kategorien.find(k => k.name === 'Tragbare Leiter')!.id;
  const { rollen: [vorlage] } = await rechte();
  const stufen = Object.fromEntries(Object.keys(vorlage.stufen).map(b => [b, 0]));
  const neu = await ruf('Chefin', 'POST', '/rechte/rollen', { name: 'Leiterprüfer', beschreibung: '', fuer: [kat], stufen: { ...stufen, pruefungen: 3 } });
  assert.equal(neu.status, 200);
  assert.equal((await ruf('Chefin', 'POST', '/rechte/rollen', { name: 'leer', beschreibung: '', fuer: [], stufen })).status, 400);
  assert.equal((await ruf('Chefin', 'POST', '/rechte/rollen', { name: 'zu viel', beschreibung: '', fuer: 'alle', stufen: { ...stufen, pflege: 9 } })).status, 400);
  await teileZu('Niemand', 'Leiterprüfer');
  const s = await stand('Niemand');
  assert.ok(s.artikel.length > 0 && s.artikel.every(a => a.kategorieId === kat));
  await teileZu('Niemand');
  assert.equal((await stand('Niemand')).artikel.length, 0);
});

test('Rolle für alle ohne Rolle', async () => {
  const kamerad = (await rechte()).rollen.find(r => r.name === 'Kamerad')!.id;
  await ruf('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: kamerad });
  assert.ok((await stand('Niemand')).artikel.length > 0);
  await ruf('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: null });
  assert.equal((await stand('Niemand')).artikel.length, 0);
});

test('Eine alte Sicherung öffnet nichts und behält die Zuordnung', async () => {
  const { rechte: _weg, ...alt } = (await ruf('Chefin', 'GET', '/sicherung')).daten;
  assert.equal((await ruf('Chefin', 'POST', '/sicherung', { daten: alt, grund: 'Test' })).status, 200);
  assert.equal(daten().rechte.aktiv, true);
  assert.equal((await stand('Niemand')).artikel.length, 0);
  assert.ok((await stand('Kai')).artikel.length > 0);
});

test('Einspielen: Kategorien werden am Namen wiedererkannt; nach Neuinstallation gilt die Sicherung', async () => {
  const { leererBestand } = await import('./vorlagen');
  const { rechteNachEinspielen, standardRollen, ichVon } = await import('./domain/rollen');
  const alt = leererBestand();
  alt.rechte = { aktiv: true, rollen: standardRollen(alt.kategorien), personen: [], ohneRolle: null, befaehigungen: [] };
  const neu = leererBestand();
  neu.kategorien.forEach(k => { k.id += 5000; });
  neu.kategorien = neu.kategorien.filter(k => k.name !== 'Atemschutzmaske');
  rechteNachEinspielen(alt, neu, { schluessel: '', name: '' });
  assert.deepEqual(neu.rechte.rollen.find(r => r.name === 'Atemschutzgerätewart')!.fuer, [neu.kategorien.find(k => k.name === 'Pressluftatmer')!.id]);

  const frisch = leererBestand();
  rechteNachEinspielen(frisch, neu, { schluessel: 'ha:neu', name: 'Neu' });
  assert.equal(neu.rechte.aktiv, true);
  assert.equal(ichVon(neu.rechte, 'ha:neu', false).admin, true);
  assert.equal(ichVon(neu.rechte, 'ha:andere', false).admin, false);
  assert.equal(ichVon(neu.rechte, 'ha:andere', true).admin, true);
  rechteNachEinspielen(frisch, neu, { schluessel: '', name: '' });
  assert.equal(neu.rechte.aktiv, false);
});

test('Ausschalten öffnet wieder alles und vergisst die Rollen nicht', async () => {
  await ruf('Chefin', 'PUT', '/rechte', { aktiv: false, ohneRolle: null });
  assert.equal((await stand('Niemand')).ich.admin, true);
  assert.ok(daten().rechte.personen.length > 1);
});

// --- Anmelden mit den Zugangsdaten von Home Assistant ------------------

const melde = async (name: unknown, passwort: unknown, kopf: Record<string, string> = {}) => {
  const r = await fetch(`${basis}/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...kopf }, body: JSON.stringify({ name, passwort }) });
  return { status: r.status, daten: await r.json() as any };
};
const mitKopf = async (t: string, pfad: string, kopf: Record<string, string> = {}) =>
  (await fetch(basis + pfad, { headers: { authorization: `Bearer ${t}`, ...kopf } })).status;
const ladeNeu = async () => (await import('./haBenutzer')).ladeHaBenutzer(true);

test('Anmelden mit Home Assistant: dieselbe Person mit denselben Rechten wie über die Seitenleiste', async () => {
  const { daten: s } = await ruf('Niemand', 'GET', '/sitzung');
  assert.deepEqual([s.haAnmeldung, s.benutzerFehlen], [true, false]);
  assert.equal((await melde('kamerad', 'falsch')).status, 401);
  const gut = await melde(' Kamerad ', 'ha-geheim');
  assert.equal(gut.status, 200);
  assert.equal(pruefung.kopf['x-supervisor-token'], 'supertoken');
  assert.equal(pruefung.kopf.authorization, undefined);
  token.HaKamerad = gut.daten.token;
  assert.equal((await ruf('HaKamerad', 'GET', '/sitzung')).daten.benutzer, 'Kamerad');
  assert.equal((await ruf('Chefin', 'PUT', '/rechte', { aktiv: true, ohneRolle: null })).status, 200);
  const rolle = (await rechte()).rollen.find(r => r.name === 'Schlauchwart')!;
  assert.equal((await ruf('Chefin', 'PUT', '/rechte/personen', { schluessel: 'ha:b1', name: 'Kamerad', admin: false, rollenIds: [rolle.id] })).status, 200);
  const st = await stand('HaKamerad');
  assert.deepEqual([st.ich.admin, st.ich.rollen.map(r => r.name)], [false, ['Schlauchwart']]);
  token.HaChef = (await melde('besitzer', 'ha-chef')).daten.token;
  assert.equal((await stand('HaChef')).ich.admin, true);
  assert.ok(!JSON.stringify(daten()).includes('ha-geheim'));
});

test('Eigene Benutzer gehen vor, ein gleicher Name in Home Assistant ist trotzdem eine andere Person', async () => {
  const vorher = pruefung.anzahl;
  token.X = (await melde('Chefin', 'geheim')).daten.token;
  assert.equal(pruefung.anzahl, vorher);
  assert.equal((await stand('X')).ich.admin, true);
  // Passwort stimmt, aber es gibt dazu kein Konto in der Liste.
  assert.equal((await melde('Chefin', 'ha-chefin')).status, 401);
});

test('Gesperrte Konten kommen nicht herein und fliegen heraus', async () => {
  assert.equal((await melde('weg', 'ha-weg')).status, 401);
  assert.equal(await mitKopf(token.HaKamerad, '/stand'), 200);
  anders.b1 = { is_active: false };
  await ladeNeu();
  assert.equal(await mitKopf(token.HaKamerad, '/stand'), 401);
  assert.equal((await melde('kamerad', 'ha-geheim')).status, 401);
  delete anders.b1;
  await ladeNeu();
  assert.equal(await mitKopf(token.HaKamerad, '/stand'), 200);
});

test('„Nur lokal“ gilt beim Anmelden und danach', async () => {
  anders.b1 = { local_only: true };
  await ladeNeu();
  const fern = { 'x-forwarded-for': '203.0.113.7' };
  assert.equal((await melde('kamerad', 'ha-geheim', fern)).status, 403);
  assert.equal((await melde('kamerad', 'ha-geheim')).status, 200);
  assert.equal(await mitKopf(token.HaKamerad, '/stand'), 200);
  assert.equal(await mitKopf(token.HaKamerad, '/stand', fern), 401);
  delete anders.b1;
  await ladeNeu();
  const { istLokal } = await import('./auth');
  const von = (remoteAddress: string) => istLokal({ socket: { remoteAddress }, headers: {} } as any);
  assert.deepEqual(['192.168.1.5', '::ffff:10.0.0.8', 'fe80::1%eth0', '172.30.32.2', '127.0.0.1'].map(von), [true, true, true, true, true]);
  assert.deepEqual(['203.0.113.7', '172.30.32.1', '172.30.33.4', '::ffff:172.30.32.1', '2001:db8::1', ''].map(von), [false, false, false, false, false, false]);
});

test('Home Assistant antwortet nicht: verständliche Meldung, kein Fehlversuch', async () => {
  pruefung.status = 500;
  for (let i = 0; i < 12; i++) assert.equal((await melde('kamerad', 'ha-geheim')).status, 503);
  pruefung.status = 400; // so antworten ältere Supervisor auf ein falsches Passwort
  assert.equal((await melde('kamerad', 'falsch')).status, 401);
  pruefung.status = 0;
  assert.equal((await melde('kamerad', 'ha-geheim')).status, 200);
});

test('Viele Versuche auf einmal kommen nicht an der Sperre vorbei', async () => {
  pruefung.dauer = 100;
  const vorher = pruefung.anzahl;
  const antworten = await Promise.all(Array.from({ length: 40 }, () => melde('kamerad', 'falsch')));
  pruefung.dauer = 0;
  assert.equal(pruefung.anzahl - vorher, 10);
  assert.equal(antworten.filter(a => a.status === 429).length, 30);
  assert.equal((await melde('kamerad', 'ha-geheim')).status, 429);
  assert.equal(await mitKopf(token.HaKamerad, '/stand'), 200);
});
