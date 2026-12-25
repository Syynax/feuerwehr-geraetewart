import crypto from 'crypto';
import { FEUERWEHR } from './config';
import { Eingabefehler } from './domain/eingabe';
import { heute } from './domain/fristen';
import { stelleZusammen, type Auftrag } from './domain/nachweis';
import { zeichneNachweis } from './nachweisPdf';
import { VERMERK, protokoll, sha256, vermerk, type Entwurf } from './protokoll';
import type { Daten, NachweisAuskunft } from './typen';

const tagDe = (t: string) => t.split('-').reverse().join('.');
const AKTION = 'Nachweis erstellt';
const NUMMER = 'Nachweis-Nr.';
const DATEI = 'Prüfsumme der Datei';

export interface FertigerNachweis { nummer: string; pruefwert: string; pdf: Buffer; vermerk: Entwurf }

/** Der Vermerk gehört danach ins Protokoll, erst damit lässt sich der Nachweis später prüfen. */
export async function baueNachweis(d: Daten, auftrag: Auftrag, erstelltVon: string, jetzt = new Date()): Promise<FertigerNachweis> {
  const p = await protokoll.pruefe();
  const inhalt = stelleZusammen(d, auftrag, {
    erstelltAm: jetzt.toISOString(), erstelltVon, feuerwehr: FEUERWEHR,
    protokoll: { eintraege: p.eintraege, nr: p.letzter?.nr ?? 0, hash: p.letzter?.hash ?? '', seit: p.seit, fehler: p.fehler && `Nr. ${p.fehler.nr}: ${p.fehler.grund}` },
  });
  const json = JSON.stringify(inhalt, null, 2);
  const pruefwert = sha256(json);
  const nummer = `${heute(jetzt)}-${pruefwert.slice(0, 8).toUpperCase()}`;
  const pdf = await zeichneNachweis(inhalt, nummer, pruefwert, json);
  const { zahlen: z } = inhalt;
  const felder: [string, string | number][] = [
    [NUMMER, nummer], ['Umfang', inhalt.umfang], ['Zeitraum', `${auftrag.von ? tagDe(auftrag.von) : 'Von Beginn an'} bis ${tagDe(auftrag.bis)}`], ['Schläuche und Geräte', z.artikel], ['Prüfungen', z.pruefungen],
    ['Storniert', z.storniert], ['Mängel', z.maengel], ['Prüfwert', pruefwert], [DATEI, crypto.createHash('sha256').update(pdf).digest('hex')],
  ];
  return { nummer, pruefwert, pdf, vermerk: vermerk(AKTION, felder.map(([feld, neu]) => ({ feld, alt: null, neu }))) };
}

/** Sucht einen Nachweis nach seiner Nummer oder nach der Prüfsumme der PDF-Datei. */
export async function findeNachweis(nach: { nummer: string } | { pdf: Buffer }): Promise<NachweisAuskunft> {
  const [feld, wert] = 'nummer' in nach ? [NUMMER, nach.nummer.trim().toUpperCase()] : [DATEI, crypto.createHash('sha256').update(nach.pdf).digest('hex')];
  if (!wert) throw new Eingabefehler('Bitte die Nachweis-Nr. eingeben.');
  const { fehler } = await protokoll.pruefe();
  const e = await protokoll.finde(x => x.aktion === AKTION && x.art === VERMERK && x.inhalt?.felder.some(f => f.feld === feld && f.neu === wert) === true);
  return {
    gefunden: e && { nr: e.nr, zeit: e.zeit, name: e.inhalt!.name, felder: e.inhalt!.felder.filter(f => f.feld !== DATEI).map(f => ({ feld: f.feld, wert: String(f.neu) })) },
    protokollFehler: fehler ? `Ab Nr. ${fehler.nr}: ${fehler.grund}` : null,
  };
}
