import type { Anmeldung, Auskunft, Daten, ProtokollEintrag } from '../typen';
import { artikelName } from './fristen';

/** Alles, wo eine Person vorkommt – für eine Auskunft nach Artikel 15 DSGVO. Lieber ein Treffer zu viel als einer zu wenig. */

const tagDe = (t: string) => t.slice(0, 10).split('-').reverse().join('.');

export function gibAuskunft(d: Daten, protokoll: ProtokollEintrag[], anmeldungen: Anmeldung[], name: string, konto: string): Auskunft {
  const worte = name.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  // Als ganzes Wort: "Kim" soll nicht "Kimme" finden.
  const muster = worte ? new RegExp(`(?<![\\p{L}\\p{N}])${worte}(?![\\p{L}\\p{N}])`, 'iu') : null;
  const trifft = (w: unknown): boolean => {
    if (typeof w === 'string') return (konto !== '' && w === konto) || (muster?.test(w) ?? false);
    return w !== null && typeof w === 'object' && Object.values(w).some(trifft);
  };
  const gruppen: Auskunft['gruppen'] = [];
  const sammle = <T>(titel: string, liste: T[], zeile: (x: T) => { zeit: string; text: string }) => {
    const eintraege = liste.filter(trifft).map(zeile).sort((a, b) => b.zeit.localeCompare(a.zeit));
    if (eintraege.length > 0) gruppen.push({ titel, eintraege });
  };
  const geraet = (id: number) => { const a = d.artikel.find(x => x.id === id); return a ? artikelName(d, a) : 'Unbekannter Artikel'; };

  sammle('Rechte', d.rechte.personen, p => ({ zeit: '', text: [p.name, p.admin && 'Administrator', ...p.rollenIds.map(r => d.rechte.rollen.find(x => x.id === r)?.name)].filter(Boolean).join(', ') }));
  sammle('Befähigungen', d.rechte.befaehigungen, b => ({ zeit: b.seit, text: [b.name, b.qualifikation, b.bis && `bis ${tagDe(b.bis)}`, b.beauftragtVon && `beauftragt durch ${b.beauftragtVon}`].filter(Boolean).join(', ') }));
  sammle('Prüfungen', d.pruefungen, p => ({ zeit: p.datum, text: [`${p.pruefart}: ${geraet(p.artikelId)}`, `geprüft von ${p.pruefer}`, p.eingetragenVon && `eingetragen von ${p.eingetragenVon.name}`, p.bemerkung].filter(Boolean).join(', ') }));
  sammle('Mängel', d.maengel, m => ({ zeit: m.gemeldetAm, text: [`${geraet(m.artikelId)}: ${m.beschreibung}`, `gemeldet von ${m.gemeldetVon}`, m.behobenVon && `behoben von ${m.behobenVon}`].filter(Boolean).join(', ') }));
  sammle('Zurzeit ausgegeben', d.artikel.filter(a => a.ausgabe && trifft(a.ausgabe)), a => ({ zeit: a.ausgabe!.seit, text: `${artikelName(d, a)}, an ${a.ausgabe!.an}` }));
  sammle('Reservierungen', d.reservierungen, r => ({ zeit: r.von, text: `${d.standorte.find(s => s.id === r.standortId)?.name ?? 'Fahrzeug'}: ${r.zweck}, von ${r.wer}` }));
  sammle('Materialbuchungen', d.material.flatMap(m => m.buchungen.map(b => ({ ...b, material: m.name }))), b => ({ zeit: b.zeit, text: `${b.material}: ${b.menge}${b.grund ? `, ${b.grund}` : ''}, von ${b.wer}` }));
  sammle('Benachrichtigungen und Gruppen', [...d.benachrichtigungen, ...d.gruppen], b => ({ zeit: '', text: b.name }));
  sammle('Sonstige Angaben an Geräten', d.artikel.map(a => ({ a, texte: [a.bezeichnung, a.bemerkung, a.fach, a.sperre] })).filter(x => trifft(x.texte)), x => ({ zeit: '', text: [artikelName(d, x.a), x.a.bemerkung, x.a.sperre?.grund].filter(Boolean).join(', ') }));
  sammle('Verlauf in den Akten', d.verlauf, v => ({ zeit: v.zeit, text: `${geraet(v.artikelId)}: ${v.text}, von ${v.wer}` }));
  sammle('Anmeldungen der letzten 90 Tage', anmeldungen, a => ({ zeit: a.zeit, text: `${a.name}, ${a.ergebnis}` }));
  sammle('Protokoll', protokoll.filter(e => trifft([e.inhalt, e.id])), e => ({ zeit: e.zeit, text: `Nr. ${e.nr}: ${e.aktion}${e.inhalt?.bezeichnung ? `, ${e.inhalt.bezeichnung}` : ''}${e.inhalt ? `, von ${e.inhalt.name}` : ', Inhalt gelöscht'}` }));
  return { name, gruppen };
}
