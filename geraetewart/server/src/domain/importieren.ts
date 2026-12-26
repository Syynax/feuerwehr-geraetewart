import type { Artikel, Daten, Importergebnis, Kategorie, Pruefart } from '../typen';
import { pruefeDaten } from './bestand';
import { barcodesVon } from './nummern';
import { stelleUm } from './schlaeuche';

/**
 * Übernimmt Artikel aus einer Datei in den laufenden Bestand. Anders als beim
 * Einspielen einer Sicherung bleibt alles Vorhandene stehen: Was es unter der
 * Nummer schon gibt, wird übersprungen. Derselbe Import lässt sich also
 * gefahrlos wiederholen.
 */

const code = (s: string) => s.trim().toLowerCase();
const pruefSchluessel = (p: Pruefart) => `${code(p.name)}|${p.intervallMonate}`;
const gleichePruefungen = (a: Kategorie, b: Kategorie) =>
  a.pruefarten.map(pruefSchluessel).sort().join('\n') === b.pruefarten.map(pruefSchluessel).sort().join('\n');

const NACHTRAG = 'Aus einer Datei importiert';

export function importiere(d: Daten, eingabe: unknown, wer: string, konto = ''): Importergebnis {
  const quelle = stelleUm(pruefeDaten(eingabe));
  const neueId = () => d.naechsteId++;
  const ergebnis: Importergebnis = { neu: 0, vorhanden: 0, kategorienNeu: [], kategorienAngepasst: [], standorte: [], material: 0 };

  const codes = (a: Artikel) => [a.nummer, ...barcodesVon(a)].map(code);
  const vergeben = new Set(d.artikel.flatMap(codes));
  const artikel = quelle.artikel.filter(a => !codes(a).some(c => vergeben.has(c)));
  ergebnis.neu = artikel.length;
  ergebnis.vorhanden = quelle.artikel.length - artikel.length;
  const material = quelle.material.filter(m => !d.material.some(v => code(v.name) === code(m.name)));
  ergebnis.material = material.length;

  // --- Kategorien: nur die gebrauchten, gleichnamige wiederverwenden ---
  const kategorieIds = new Map<number, number>();
  const pruefartIds = new Map<number, number>();
  const belegt = new Set(d.artikel.map(a => a.kategorieId));
  const gebraucht = new Set(artikel.map(a => a.kategorieId));

  for (const k of quelle.kategorien.filter(q => gebraucht.has(q.id))) {
    const passt = (v: Kategorie) => v.art === k.art && (gleichePruefungen(v, k) || !belegt.has(v.id));
    // Passt die vorhandene nicht, dürfen sich deren Fristen nicht ändern – dann entsteht eine zweite.
    let name = k.name;
    let ziel = d.kategorien.find(v => code(v.name) === code(name));
    for (let n = 1; ziel && !passt(ziel); n++) {
      name = `${k.name.slice(0, 45)} (Import${n > 1 ? ` ${n}` : ''})`;
      const gesucht = code(name);
      ziel = d.kategorien.find(v => code(v.name) === gesucht);
    }
    if (!ziel) {
      ziel = { ...k, id: neueId(), name, pruefarten: k.pruefarten.map(p => ({ ...p, id: neueId() })) };
      d.kategorien.push(ziel);
      ergebnis.kategorienNeu.push(name);
    } else if (!gleichePruefungen(ziel, k)) {
      ziel.pruefarten = k.pruefarten.map(p => ({ ...p, id: neueId() }));
      ergebnis.kategorienAngepasst.push(ziel.name);
    }
    belegt.add(ziel.id);
    kategorieIds.set(k.id, ziel.id);
    const frei = [...ziel.pruefarten];
    for (const p of k.pruefarten) {
      const i = frei.findIndex(z => pruefSchluessel(z) === pruefSchluessel(p));
      pruefartIds.set(p.id, frei.splice(i, 1)[0].id);
    }
  }

  // --- Standorte: nur die gebrauchten ---
  const standortIds = new Map<number, number>();
  const orte = new Set([...artikel, ...material].map(e => e.standortId));
  for (const s of quelle.standorte.filter(q => orte.has(q.id) || !quelle.artikel.some(a => a.standortId === q.id))) {
    let ziel = d.standorte.find(v => code(v.name) === code(s.name));
    if (!ziel) {
      ziel = { ...s, id: neueId() };
      d.standorte.push(ziel);
      ergebnis.standorte.push(s.name);
    }
    standortIds.set(s.id, ziel.id);
  }
  const standort = (id: number | null) => (id === null ? null : standortIds.get(id) ?? null);

  // --- Artikel samt Historie ---
  const artikelIds = new Map<number, number>();
  const zeit = new Date().toISOString();
  for (const a of artikel) {
    const id = neueId();
    artikelIds.set(a.id, id);
    const eigenePruefarten = a.eigenePruefarten.map(p => {
      const neu = neueId();
      pruefartIds.set(p.id, neu);
      return { ...p, id: neu };
    });
    const mitNeuerId = <T>(werte: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(werte).flatMap(([alt, wert]) => {
      const neu = pruefartIds.get(Number(alt));
      return neu === undefined ? [] : [[neu, wert]];
    }));
    d.artikel.push({ ...a, id, kategorieId: kategorieIds.get(a.kategorieId)!, standortId: standort(a.standortId),
      eigenePruefarten, startPruefungen: mitNeuerId(a.startPruefungen), fristen: mitNeuerId(a.fristen) });
  }
  const uebertrage = <T extends { id: number; artikelId: number }>(liste: T[]): T[] =>
    liste.filter(e => artikelIds.has(e.artikelId)).map(e => ({ ...e, id: neueId(), artikelId: artikelIds.get(e.artikelId)! }));

  const pruefungIds = new Map<number, number>();
  for (const p of quelle.pruefungen) {
    const [neu] = uebertrage([p]);
    if (!neu) continue;
    pruefungIds.set(p.id, neu.id);
    // Prüfungen zu einer inzwischen gelöschten Prüfart bleiben als Historie lesbar.
    // Was die Datei über das Eintragen sagt, hat hier niemand geprüft.
    d.pruefungen.push({ ...neu, pruefartId: pruefartIds.get(p.pruefartId) ?? neueId(), prueferKonto: '', eingetragenAm: zeit, eingetragenVon: { konto, name: wer }, nachtragGrund: NACHTRAG,
      befaehigung: null, bestaetigt: null });
  }
  const bilder = new Set(d.maengel.flatMap(m => [...m.bilder, ...m.ausgeblendet.map(b => b.bild)]));
  d.maengel.push(...uebertrage(quelle.maengel).map(m => ({ ...m, bilder: m.bilder.filter(b => !bilder.has(b)), ausgeblendet: m.ausgeblendet.filter(b => !bilder.has(b.bild)),
    eingetragenAm: zeit, eingetragenVon: { konto, name: wer }, pruefungId: pruefungIds.get(m.pruefungId ?? 0) ?? null })));
  d.verlauf.push(...uebertrage(quelle.verlauf));
  for (const id of artikelIds.values()) d.verlauf.push({ id: neueId(), artikelId: id, zeit, wer, text: 'Importiert' });
  d.material.push(...material.map(m => ({ ...m, id: neueId(), standortId: standort(m.standortId) })));
  return ergebnis;
}
