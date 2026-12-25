import assert from 'node:assert/strict';
import http from 'http';
import type { AddressInfo } from 'net';
import test, { after, before, beforeEach } from 'node:test';
import { bericht, loescheBenachrichtigung, loescheGruppe, speichereBenachrichtigung, speichereGruppe } from './domain/benachrichtigung';
import * as b from './domain/bestand';
import { heute, plusTage } from './domain/fristen';
import type { Daten } from './typen';
import { leererBestand } from './vorlagen';

/** Nachgebautes Home Assistant, das mitschreibt, was ankommt. */
let empfangen: { url: string; auth?: string; body: any }[] = [];
let antwortStatus = 200;
/** Dienste, die gerade nicht gehen. */
let kaputt: string[] = [];
let personen: unknown = [];
const ha = http.createServer((req, res) => {
  let roh = '';
  req.on('data', t => { roh += t; });
  req.on('end', () => {
    if (req.method === 'POST') empfangen.push({ url: req.url!, auth: req.headers.authorization, body: JSON.parse(roh) });
    res.writeHead(kaputt.some(k => req.url!.endsWith(`/${k}`)) ? 400 : antwortStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url === '/states' ? personen : req.url === '/services' ? [
      { domain: 'light', services: { turn_on: {} } },
      { domain: 'notify', services: { send_message: {}, persistent_notification: {}, mobile_app_pixel_8: {} } },
    ] : []));
  });
});

let nachrichten: typeof import('./haNachrichten');
before(async () => {
  await new Promise<void>(r => { ha.listen(0, '127.0.0.1', r); });
  // config liest die Umgebung beim Laden – sie muss vor dem Import stehen.
  process.env.HA_API = `http://127.0.0.1:${(ha.address() as AddressInfo).port}`;
  process.env.SUPERVISOR_TOKEN = 'test-token';
  nachrichten = await import('./haNachrichten');
});
after(() => { ha.close(); });
beforeEach(() => { empfangen = []; antwortStatus = 200; kaputt = []; personen = []; });

const EINGABE = {
  name: 'Anna', dienst: 'mobile_app_pixel_8', aktiv: true, wochentage: [0, 1, 2, 3, 4, 5, 6], uhrzeit: '18:00',
  themen: ['ueberfaellig', 'bald'], vorlaufTage: 30, mangelSofort: false,
};
const um = (zeit: string, tage = 0) => new Date(`${plusTage(heute(), tage)}T${zeit}:00`);

function mitGeraet() {
  const d = leererBestand();
  d.nummernZeigen = true;
  const k = d.kategorien.find(x => x.name === 'Tragbare Leiter')!;
  const a = b.legeArtikelAn(d, { kategorieId: k.id, nummer: 'LEI-1', bezeichnung: 'Steckleiter' }, 'T');
  const versand = nachrichten.erzeugeVersand(async () => d, async fn => { fn(d); });
  return { d, a, k, versand };
}

test('Ziele: Handys zuerst, unbrauchbare Dienste fehlen', async () => {
  assert.deepEqual(await nachrichten.ladeZiele(), [
    { dienst: 'mobile_app_pixel_8', name: 'Handy: pixel 8' },
    { dienst: 'persistent_notification', name: 'Nur in Home Assistant (Glocke)' },
  ]);
});

test('Nachricht kommt zur eingestellten Zeit und nur einmal am Tag', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('09:00'));
  await versand(um('17:59'));
  assert.equal(empfangen.length, 0);
  await versand(um('18:00'));
  await versand(um('18:01'));
  assert.equal(empfangen.length, 1);
  assert.equal(empfangen[0].url, '/services/notify/mobile_app_pixel_8');
  assert.equal(empfangen[0].auth, 'Bearer test-token');
  assert.match(empfangen[0].body.message, /Prüfungen überfällig: 1\n• Steckleiter \(LEI-1\): .*nie geprüft/);
  await versand(um('18:00', 1));
  assert.equal(empfangen.length, 2);
});

test('Falscher Wochentag, ausgeschaltet oder nichts zu melden: keine Nachricht', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, { ...EINGABE, wochentage: [(um('18:00').getDay() + 1) % 7] }, um('09:00'));
  speichereBenachrichtigung(d, null, { ...EINGABE, aktiv: false }, um('09:00'));
  speichereBenachrichtigung(d, null, { ...EINGABE, themen: ['material'] }, um('09:00'));
  await versand(um('18:00'));
  assert.equal(empfangen.length, 0);
});

test('Nach der Uhrzeit angelegt: heute kommt nichts mehr', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('19:00'));
  await versand(um('19:01'));
  assert.equal(empfangen.length, 0);
});

test('Fehlschlag wird nach einer Pause wiederholt', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, EINGABE, um('09:00'));
  antwortStatus = 500;
  await versand(um('18:00'));
  await versand(um('18:01'));
  assert.equal(empfangen.length, 1);
  antwortStatus = 200;
  await versand(um('18:10'));
  assert.equal(empfangen.length, 2);
  assert.equal(d.benachrichtigungen[0].zuletzt, heute());
});

test('Vorlauf bestimmt, was als bald fällig gemeldet wird', () => {
  const { d, a, k } = mitGeraet();
  a.startPruefungen[k.pruefarten[0].id] = plusTage(heute(), -340);
  const n = speichereBenachrichtigung(d, null, EINGABE);
  assert.match(bericht(d, n, heute())!, /Fällig in den nächsten 30 Tagen: 1/);
  assert.equal(bericht(d, { ...n, vorlaufTage: 3 }, heute()), null);
});

test('Neuer Mangel wird sofort und nur einmal gemeldet', async () => {
  const { d, a } = mitGeraet();
  speichereBenachrichtigung(d, null, { ...EINGABE, themen: [], mangelSofort: true });
  speichereBenachrichtigung(d, null, EINGABE);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Alt' }, 'T');
  const melde = nachrichten.erzeugeMangelMelder(d);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Sprosse gebrochen' }, 'Anna');
  await melde(d);
  await melde(d);
  assert.deepEqual(empfangen.map(e => e.body.message), ['Neuer Mangel: 1\n• Steckleiter (LEI-1): Sprosse gebrochen – Anna']);
});

test('Eingaben werden geprüft, Sicherung mit und ohne Benachrichtigungen lädt', () => {
  const d = leererBestand();
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, dienst: '../light/turn_on' }), /ungültiger Name/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, uhrzeit: '25:00' }), /Uhrzeit/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, themen: [] }), /mindestens/);
  const n = speichereBenachrichtigung(d, null, EINGABE);
  assert.deepEqual(b.pruefeDaten(structuredClone(d)), d);
  loescheBenachrichtigung(d, n.id);
  const { benachrichtigungen: _, ...alt } = structuredClone(d);
  assert.deepEqual((b.pruefeDaten(alt) as Daten).benachrichtigungen, []);
});

const ZWEI = { ...EINGABE, dienst: 'mobile_app_a', weitereDienste: ['mobile_app_b', 'mobile_app_a', 'mobile_app_b'] };
const an = () => empfangen.map(e => e.url.split('/').pop()).sort();

test('Mehrere Geräte: jedes bekommt die Nachricht genau einmal', async () => {
  const { d, versand } = mitGeraet();
  speichereBenachrichtigung(d, null, ZWEI, um('09:00'));
  await versand(um('18:00'));
  await versand(um('18:01'));
  assert.deepEqual(an(), ['mobile_app_a', 'mobile_app_b']);
});

test('Fällt ein Gerät aus, wird nur bei diesem wiederholt', async () => {
  const { d, versand } = mitGeraet();
  const n = speichereBenachrichtigung(d, null, ZWEI, um('09:00'));
  kaputt = ['mobile_app_b'];
  await versand(um('18:00'));
  assert.deepEqual(an(), ['mobile_app_a', 'mobile_app_b']);
  assert.equal(n.zuletzt, heute());
  empfangen = [];
  await versand(um('18:05'));
  assert.deepEqual(an(), []);
  kaputt = [];
  await versand(um('18:10'));
  await versand(um('18:30'));
  assert.deepEqual(an(), ['mobile_app_b']);
});

test('Am nächsten Tag wird Liegengebliebenes nicht nachgeholt, und Ausschalten beendet das Wiederholen', async () => {
  const { d, versand } = mitGeraet();
  const n = speichereBenachrichtigung(d, null, ZWEI, um('09:00'));
  kaputt = ['mobile_app_b'];
  await versand(um('18:00'));
  kaputt = [];
  empfangen = [];
  await versand(um('08:00', 1));
  assert.deepEqual(an(), []);
  kaputt = ['mobile_app_b'];
  await versand(um('18:00', 1));
  kaputt = [];
  empfangen = [];
  n.aktiv = false;
  await versand(um('18:20', 1));
  assert.deepEqual(an(), []);
});

test('Mangel sofort: an alle Geräte, auch bei Überschneidung nur einmal', async () => {
  const { d, a } = mitGeraet();
  speichereBenachrichtigung(d, null, { ...ZWEI, mangelSofort: true });
  speichereBenachrichtigung(d, null, { ...EINGABE, dienst: 'mobile_app_b', mangelSofort: true });
  const melde = nachrichten.erzeugeMangelMelder(d);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Riss' }, 'T');
  await melde(d);
  assert.deepEqual(an(), ['mobile_app_a', 'mobile_app_b']);
});

test('Testnachricht nennt die Geräte, bei denen es nicht geklappt hat', async () => {
  kaputt = ['mobile_app_b'];
  await assert.rejects(nachrichten.sendeTest(['mobile_app_a', 'mobile_app_b']), /Nicht verschickt an: Handy: b\./);
  await assert.rejects(nachrichten.sendeTest([]), /mindestens ein Gerät/);
});

test('Benachrichtigung aus Version 1.1 lädt unverändert', () => {
  const d = leererBestand();
  speichereBenachrichtigung(d, null, EINGABE);
  const alt = structuredClone(d) as any;
  delete alt.benachrichtigungen[0].weitereDienste;
  delete alt.benachrichtigungen[0].gruppenIds;
  delete alt.gruppen;
  assert.deepEqual(b.pruefeDaten(alt), d);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...EINGABE, weitereDienste: ['../x'] }), /ungültiger Name/);
});

const NUR_GRUPPE = { ...EINGABE, dienst: '', weitereDienste: [] };

test('Gruppen: jeder Nutzer bekommt die Nachricht einmal, auch bei Überschneidung', async () => {
  const { d, versand } = mitGeraet();
  const warte = speichereGruppe(d, null, { name: 'Gerätewarte', dienste: ['mobile_app_a', 'mobile_app_b'] });
  const fuehrung = speichereGruppe(d, null, { name: 'Führung', dienste: ['mobile_app_b', 'mobile_app_c'] });
  speichereBenachrichtigung(d, null, { ...NUR_GRUPPE, gruppenIds: [warte.id, fuehrung.id], dienst: 'mobile_app_c' }, um('09:00'));
  await versand(um('18:00'));
  assert.deepEqual(an(), ['mobile_app_a', 'mobile_app_b', 'mobile_app_c']);
});

test('Gruppe geändert: gilt sofort für ihre Benachrichtigungen, auch bei Mangel sofort', async () => {
  const { d, a, versand } = mitGeraet();
  const g = speichereGruppe(d, null, { name: 'Gerätewarte', dienste: ['mobile_app_a'] });
  speichereBenachrichtigung(d, null, { ...NUR_GRUPPE, gruppenIds: [g.id], mangelSofort: true }, um('09:00'));
  speichereGruppe(d, g.id, { name: 'Gerätewarte', dienste: ['mobile_app_b', 'mobile_app_c'] });
  await versand(um('18:00'));
  assert.deepEqual(an(), ['mobile_app_b', 'mobile_app_c']);
  empfangen = [];
  const melde = nachrichten.erzeugeMangelMelder(d);
  b.meldeMangel(d, { artikelId: a.id, beschreibung: 'Riss' }, 'T');
  await melde(d);
  assert.deepEqual(an(), ['mobile_app_b', 'mobile_app_c']);
});

test('Gruppen: Eingaben, Löschschutz und Sicherung', () => {
  const d = leererBestand();
  assert.throws(() => speichereGruppe(d, null, { name: 'Leer', dienste: [] }), /mindestens einen Nutzer/);
  assert.throws(() => speichereGruppe(d, null, { name: 'X', dienste: ['../x'] }), /ungültiger Name/);
  const g = speichereGruppe(d, null, { name: 'Gerätewarte', dienste: ['mobile_app_a'] });
  assert.throws(() => speichereGruppe(d, null, { name: 'gerätewarte', dienste: ['mobile_app_b'] }), /gibt es schon/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...NUR_GRUPPE, gruppenIds: [999] }), /gibt es nicht/);
  assert.throws(() => speichereBenachrichtigung(d, null, { ...NUR_GRUPPE, gruppenIds: [] }), /Gerät fehlt/);
  const n = speichereBenachrichtigung(d, null, { ...NUR_GRUPPE, gruppenIds: [g.id] });
  assert.deepEqual(b.pruefeDaten(structuredClone(d)), d);
  assert.throws(() => loescheGruppe(d, g.id), /noch benutzt: Anna/);
  loescheBenachrichtigung(d, n.id);
  loescheGruppe(d, g.id);
  assert.deepEqual(d.gruppen, []);
});

test('Ziele zeigen den Namen der Person, wenn Home Assistant ihn kennt', async () => {
  personen = [
    { entity_id: 'light.x' },
    { entity_id: 'person.anna', attributes: { friendly_name: 'Anna', device_trackers: ['device_tracker.pixel_8'] } },
  ];
  assert.equal((await nachrichten.ladeZiele())[0].name, 'Anna (Handy pixel 8)');
});
