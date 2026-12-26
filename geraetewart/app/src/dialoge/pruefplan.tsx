import { useState } from 'react';
import { plusMonate } from '../../../server/src/domain/fristen';
import { ABSTAENDE, abstandText, datumDe, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, Kategorie } from '../typen';
import { Feld, Formular, Knopf, Textfeld, Wahl, Welches } from '../ui';

// --- Abstand -----------------------------------------------------------

/** `frei`: Abstand als eigene Zahl statt aus der Auswahl. */
export interface Abstand { monate: string; frei: boolean }
export const abstandAus = (monate: number | null): Abstand =>
  ({ monate: String(monate ?? ''), frei: monate !== null && monate !== 0 && !ABSTAENDE.includes(monate) });

/** `vorgabe`: Abstand der Kategorie, dann ist „wie dort“ mit in der Auswahl. */
export function AbstandWahl({ wert, setze, vorgabe }: { wert: Abstand; setze: (neu: Abstand) => void; vorgabe?: number }) {
  const ohne = 'ohne feste Frist';
  return <>
    <Wahl label="Abstand" wert={wert.frei ? 'eigen' : wert.monate} setze={w => setze(w === 'eigen' ? { ...wert, frei: true } : { monate: w, frei: false })}
      optionen={[
        ...(vorgabe === undefined ? [] : [['', `${vorgabe === 0 ? ohne : abstandText(vorgabe)} (Vorgabe)`] as [string, string]]),
        ...ABSTAENDE.map((m): [number, string] => [m, abstandText(m)]), [0, ohne], ['eigen', 'anderer Abstand …'],
      ]} />
    {wert.frei && <Feld label="Alle … Monate" type="number" min={1} max={240} required wert={wert.monate} setze={monate => setze({ ...wert, monate })} />}
  </>;
}

// --- Prüfplan eines Artikels -------------------------------------------

/** `entfaellt`: nur bei Prüfungen der Kategorie, eigene verschwinden ganz. */
interface Frist extends Abstand { zuletzt: string; termin: string; entfaellt?: boolean }
interface Eigene extends Frist { schluessel: number; id: number | null; name: string; checkliste: string; grundlage: string }
/** `werte`: Prüfungen der Kategorie, nach deren ID. */
export interface Pruefplan { werte: Record<number, Frist>; eigene: Eigene[] }

const LEER: Frist = { monate: '', frei: false, zuletzt: '', termin: '' };
let zaehler = 0;

export function planVon(a?: ArtikelAnsicht): Pruefplan {
  if (!a) return { werte: {}, eigene: [] };
  const frist = (id: number, monate: number | null): Frist => ({
    ...abstandAus(monate), zuletzt: a.startPruefungen[id] ?? '',
    // Ein von Hand gesetzter Termin, nach dem schon geprüft wurde, ist erledigt.
    termin: a.faelligkeiten.find(f => f.pruefartId === id)?.vonHand ? a.fristen[id]?.termin?.am ?? '' : '',
    entfaellt: a.fristen[id]?.entfaellt,
  });
  return {
    werte: Object.fromEntries([...new Set([...Object.keys(a.startPruefungen), ...Object.keys(a.fristen)])].map(id => [id, frist(Number(id), a.fristen[id]?.intervallMonate ?? null)])),
    eigene: a.eigenePruefarten.map(p => ({ ...frist(p.id, p.intervallMonate), schluessel: zaehler++, id: p.id, name: p.name, checkliste: p.checkliste.join('\n'), grundlage: p.grundlage })),
  };
}

export function planDaten(plan: Pruefplan, kategorie: Kategorie) {
  const frist = (f: Frist) => ({ intervallMonate: zuZahl(f.monate), zuletzt: f.zuletzt || null, termin: f.termin || null });
  return [
    ...kategorie.pruefarten.map(p => ({ id: p.id, ...frist(plan.werte[p.id] ?? LEER), entfaellt: plan.werte[p.id]?.entfaellt ?? false })),
    ...plan.eigene.map(p => ({ id: p.id, name: p.name, checkliste: p.checkliste.split('\n'), grundlage: p.grundlage, ...frist(p) })),
  ];
}

/** Alle Prüfungen eines Artikels mit ihren Fristen, dazu eigene nur für ihn. */
export function PruefplanFelder({ plan, setze, kategorie, artikel }: {
  plan: Pruefplan; setze: (fn: (alt: Pruefplan) => Pruefplan) => void; kategorie: Kategorie; artikel?: ArtikelAnsicht;
}) {
  const { stand } = useApp();
  const setzeWert = (id: number, neu: Partial<Frist>) => setze(alt => ({ ...alt, werte: { ...alt.werte, [id]: { ...LEER, ...alt.werte[id], ...neu } } }));
  const setzeEigene = (schluessel: number, neu: Partial<Eigene>) =>
    setze(alt => ({ ...alt, eigene: alt.eigene.map(p => (p.schluessel === schluessel ? { ...p, ...neu } : p)) }));

  const felder = (f: Frist, setzeFrist: (neu: Partial<Frist>) => void, id: number | null, vorgabe?: number) => {
    const letzte = artikel?.faelligkeiten.find(x => x.pruefartId === id)?.letzte ?? '';
    // Steht im Prüfbuch eine spätere, zählt die.
    const ausBuch = letzte && letzte !== artikel?.startPruefungen[id!] ? letzte : '';
    const zaehlt = f.zuletzt > ausBuch ? f.zuletzt : ausBuch;
    const monate = zuZahl(f.monate) ?? vorgabe ?? 0;
    return <>
      <AbstandWahl wert={f} setze={setzeFrist} vorgabe={vorgabe} />
      <Feld label="Zuletzt geprüft" type="date" max={stand.heute} wert={f.zuletzt} setze={zuletzt => setzeFrist({ zuletzt })}
        hilfe={ausBuch ? `Laut Prüfbuch ${datumDe(ausBuch)}, das spätere Datum zählt` : undefined} />
      <Feld label="Nächster Termin" type="date" wert={f.termin} setze={termin => setzeFrist({ termin })}
        hilfe={f.termin ? 'Gilt bis zur nächsten bestandenen Prüfung' : monate === 0 ? 'Leer: kein Termin'
          : zaehlt ? `Leer: berechnet, ${datumDe(plusMonate(zaehlt, monate))}` : 'Leer: überfällig, weil noch nie geprüft'} />
    </>;
  };

  return <>
    {kategorie.pruefarten.map(p => (
      <div key={p.id} className="kasten">
        <strong>{p.name}</strong>
        {plan.werte[p.id]?.entfaellt ? <>
          <p className="blass">Entfällt bei diesem Gerät.</p>
          <Knopf icon="arrow-rotate-left" art="flach" onClick={() => setzeWert(p.id, { entfaellt: false })}>Wieder aufnehmen</Knopf>
        </> : <>
          <div className="felder">{felder(plan.werte[p.id] ?? LEER, neu => setzeWert(p.id, neu), p.id, p.intervallMonate)}</div>
          <Knopf icon="trash" art="flach" onClick={() => setzeWert(p.id, { entfaellt: true })}>Prüfung entfernen</Knopf>
        </>}
      </div>
    ))}
    {plan.eigene.map(p => (
      <div key={p.schluessel} className="kasten">
        <div className="felder">
          <Feld label="Name der Prüfung" required wert={p.name} setze={name => setzeEigene(p.schluessel, { name })} maxLength={80} hilfe="Nur bei diesem Gerät" />
          {felder(p, neu => setzeEigene(p.schluessel, neu), p.id)}
          <Feld label="Geprüft nach" wert={p.grundlage} setze={grundlage => setzeEigene(p.schluessel, { grundlage })} maxLength={120} hilfe="z. B. DGUV Grundsatz 305-002 oder Herstellerangabe" />
          <Textfeld label="Checkliste" wert={p.checkliste} setze={checkliste => setzeEigene(p.schluessel, { checkliste })} hilfe="Ein Punkt je Zeile. Leer lassen, wenn keine nötig ist." />
        </div>
        <Knopf icon="trash" art="flach" onClick={() => setze(alt => ({ ...alt, eigene: alt.eigene.filter(x => x.schluessel !== p.schluessel) }))}>Prüfung entfernen</Knopf>
      </div>
    ))}
    <Knopf icon="plus" onClick={() => setze(alt => ({ ...alt, eigene: [...alt.eigene, { ...LEER, monate: '12', schluessel: zaehler++, id: null, name: '', checkliste: '', grundlage: '' }] }))}>Prüfung hinzufügen</Knopf>
  </>;
}

/** Prüfplan wie bisher, nur ohne das Datum unter „Zuletzt geprüft“ bei dieser Prüfart. */
export function planOhneZuletzt(a: ArtikelAnsicht, kategorie: Kategorie, pruefartId: number) {
  return planDaten(planVon(a), kategorie).map(p => (p.id === pruefartId ? { ...p, zuletzt: null } : p));
}

/** Nur die Fristen, direkt aus der Akte. */
export function FristenFormular({ artikel, kategorie }: { artikel: ArtikelAnsicht; kategorie: Kategorie }) {
  const { sende } = useApp();
  const [plan, setPlan] = useState(() => planVon(artikel));
  return (
    <Formular titel={`Fristen: ${artikel.bezeichnung}`} knopf="Speichern" breit absenden={() =>
      sende('PUT', `/artikel/${artikel.id}/fristen`, { pruefplan: planDaten(plan, kategorie), vorher: artikel }, 'Fristen gespeichert')}>
      <Welches a={artikel} />
      <p className="blass">Gilt nur für dieses Gerät. Die Vorgabe für alle in „{kategorie.name}“ steht unter „Einstellungen“.</p>
      <PruefplanFelder plan={plan} setze={setPlan} kategorie={kategorie} artikel={artikel} />
    </Formular>
  );
}
