import { useEffect, useState } from 'react';
import { ruf } from '../api';
import { zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { Benachrichtigung, Gruppe, Nachrichtenziel, Thema } from '../typen';
import { Feld, Formular, Haken, Knopf, Leer } from '../ui';

const THEMEN: [thema: Thema, name: string][] = [
  ['ueberfaellig', 'Überfällige Prüfungen'],
  ['bald', 'Bald fällige Prüfungen'],
  ['maengel', 'Offene Mängel'],
  ['material', 'Material nachbestellen'],
  ['rueckgabe', 'Überfällige Rückgaben'],
];
const TAGE: [tag: number, name: string][] = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];

function wann(n: Benachrichtigung): string {
  const tage = n.wochentage.length === 7 ? 'Täglich' : TAGE.filter(([t]) => n.wochentage.includes(t)).map(([, name]) => name).join(', ');
  const planmaessig = n.themen.length > 0 && tage
    ? `${tage} um ${n.uhrzeit} Uhr: ${THEMEN.filter(([t]) => n.themen.includes(t)).map(([, name]) => name).join(', ')}` : '';
  return [planmaessig, n.mangelSofort && 'Neue Mängel sofort', n.uploadFehler && 'SharePoint-Fehler'].filter(Boolean).join(' · ');
}

const einzelne = (n: Benachrichtigung) => [n.dienst, ...n.weitereDienste].filter(Boolean);
const nutzerZahl = (n: number) => `${n} Nutzer`;
const schalte = <T,>(liste: T[], x: T): T[] => (liste.includes(x) ? liste.filter(y => y !== x) : [...liste, x]);

export function Benachrichtigungen() {
  const { stand, oeffne } = useApp();
  const [ziele, setZiele] = useState<Nachrichtenziel[]>([]);
  const [hinweis, setHinweis] = useState('');
  useEffect(() => {
    ruf<{ moeglich: boolean; ziele: Nachrichtenziel[] }>('GET', '/benachrichtigungen/ziele').then(r => {
      setZiele(r.ziele);
      setHinweis(!r.moeglich ? 'Nachrichten gehen nur, wenn das Add-on in Home Assistant läuft.'
        : r.ziele.length === 0 ? 'Home Assistant kennt noch kein Handy. Bitte zuerst die Home-Assistant-App einrichten.' : '');
    }, (e: Error) => setHinweis(e.message));
  }, []);

  const nameVon = (dienst: string) => ziele.find(z => z.dienst === dienst)?.name ?? dienst;

  return (
    <section className="karte">
      <h2>Benachrichtigungen</h2>
      <p>Wer bekommt wann eine Nachricht von Home Assistant aufs Handy?</p>
      {hinweis && <p className="hinweis gelb">{hinweis}</p>}
      <h3>Gruppen</h3>
      {stand.gruppen.length === 0 ? <p className="blass">Mit einer Gruppe, zum Beispiel „Gerätewarte“, muss man die Nutzer nicht jedes Mal einzeln ankreuzen.</p> : (
        <ul className="liste klickbar">
          {[...stand.gruppen].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(g => (
            <li key={g.id}><button type="button" onClick={() => oeffne(<GruppeFormular ziele={ziele} alt={g} />)}>
              <div><strong>{g.name}</strong><small>{g.dienste.map(nameVon).join(', ')}</small></div>
              <span className="marke grau">{nutzerZahl(g.dienste.length)}</span>
            </button></li>
          ))}
        </ul>
      )}
      <Knopf icon="user-group" disabled={ziele.length === 0} onClick={() => oeffne(<GruppeFormular ziele={ziele} />)}>Gruppe anlegen</Knopf>
      <h3>Nachrichten</h3>
      {stand.benachrichtigungen.length === 0 ? <Leer icon="bell-slash">Noch keine eingerichtet.</Leer> : (
        <ul className="liste klickbar">
          {stand.benachrichtigungen.map(n => (
            <li key={n.id}><button type="button" onClick={() => oeffne(<BenachrichtigungFormular ziele={ziele} alt={n} />)}>
              <div><strong>{n.name}</strong><small>{wann(n)}</small>
                <small>An: {[...stand.gruppen.filter(g => n.gruppenIds.includes(g.id)).map(g => `${g.name} (${nutzerZahl(g.dienste.length)})`), ...einzelne(n).map(nameVon)].join(', ')}</small></div>
              <span className={`marke ${n.aktiv ? 'gruen' : 'grau'}`}>{n.aktiv ? 'Ein' : 'Aus'}</span>
            </button></li>
          ))}
        </ul>
      )}
      <Knopf icon="plus" disabled={ziele.length === 0} onClick={() => oeffne(<BenachrichtigungFormular ziele={ziele} />)}>Benachrichtigung anlegen</Knopf>
    </section>
  );
}

/** Nutzer zum Ankreuzen, mit Testnachricht an alle Angekreuzten. */
function NutzerWahl({ ziele, dienste, setze }: { ziele: Nachrichtenziel[]; dienste: string[]; setze: (d: string[]) => void }) {
  // Ein abgemeldetes Handy bleibt sichtbar, damit man es bewusst abwählen kann.
  const [abgemeldet] = useState(() => dienste.filter(g => !ziele.some(z => z.dienst === g)).map(g => ({ dienst: g, name: `${g} (nicht gefunden)` })));
  return (
    <div>
      {[...ziele, ...abgemeldet].map(z => <Haken key={z.dienst} label={z.name} wert={dienste.includes(z.dienst)} setze={() => setze(schalte(dienste, z.dienst))} />)}
    </div>
  );
}

function TestKnopf({ dienste }: { dienste: string[] }) {
  const { tue } = useApp();
  return (
    <Knopf icon="paper-plane" disabled={dienste.length === 0} onClick={() => void tue('POST', '/benachrichtigungen/test', { dienste }, 'Testnachricht verschickt')}>
      {dienste.length > 1 ? `Testnachricht an ${nutzerZahl(dienste.length)}` : 'Testnachricht'}
    </Knopf>
  );
}

function GruppeFormular({ ziele, alt }: { ziele: Nachrichtenziel[]; alt?: Gruppe }) {
  const { stand, sende, oeffne, schliesse } = useApp();
  const [name, setName] = useState(alt?.name ?? '');
  const [dienste, setDienste] = useState(alt?.dienste ?? []);
  const benutzt = alt ? stand.benachrichtigungen.filter(n => n.gruppenIds.includes(alt.id)) : [];
  return (
    <Formular titel={alt ? alt.name : 'Gruppe anlegen'} knopf="Speichern" absenden={() => {
      if (dienste.length === 0) throw new Error('Bitte mindestens einen Nutzer ankreuzen.');
      return sende(alt ? 'PUT' : 'POST', alt ? `/gruppen/${alt.id}` : '/gruppen', { name, dienste }, `${name} gespeichert`);
    }}>
      <Feld label="Name" required autoFocus={!alt} maxLength={60} wert={name} setze={setName} placeholder="z. B. Gerätewarte" />
      <h3>Nutzer</h3>
      <NutzerWahl ziele={ziele} dienste={dienste} setze={setDienste} />
      <TestKnopf dienste={dienste} />
      {benutzt.length > 0 && <p className="blass">Änderungen gelten sofort für: {benutzt.map(n => n.name).join(', ')}</p>}
      {alt && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${alt.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/gruppen/${alt.id}`, undefined, 'Gruppe gelöscht');
          schliesse();
        }}><p>Das geht nur, wenn keine Benachrichtigung mehr an diese Gruppe geht.</p></Formular>)}>Gruppe löschen</Knopf>}
    </Formular>
  );
}

function BenachrichtigungFormular({ ziele, alt }: { ziele: Nachrichtenziel[]; alt?: Benachrichtigung }) {
  const { stand, sende, oeffne, schliesse } = useApp();
  const [name, setName] = useState(alt?.name ?? '');
  const [gruppenIds, setGruppenIds] = useState(alt?.gruppenIds ?? []);
  const [dienste, setDienste] = useState(alt ? einzelne(alt) : ziele.length === 1 && stand.gruppen.length === 0 ? [ziele[0].dienst] : []);
  const [einzelnOffen] = useState(dienste.length > 0);
  const [aktiv, setAktiv] = useState(alt?.aktiv ?? true);
  const [wochentage, setWochentage] = useState(alt?.wochentage ?? [1]);
  const [uhrzeit, setUhrzeit] = useState(alt?.uhrzeit ?? '18:00');
  const [themen, setThemen] = useState<Thema[]>(alt?.themen ?? ['ueberfaellig', 'bald']);
  const [vorlauf, setVorlauf] = useState(String(alt?.vorlaufTage ?? 30));
  const [mangelSofort, setMangelSofort] = useState(alt?.mangelSofort ?? false);
  const [uploadFehler, setUploadFehler] = useState(alt?.uploadFehler ?? false);

  // Wie auf dem Server: Wer in mehreren Gruppen ist, zählt einmal.
  const alle = [...new Set([...stand.gruppen.filter(g => gruppenIds.includes(g.id)).flatMap(g => g.dienste), ...dienste])];
  const nutzer = <NutzerWahl ziele={ziele} dienste={dienste} setze={setDienste} />;

  return (
    <Formular titel={alt ? alt.name : 'Benachrichtigung anlegen'} knopf="Speichern" absenden={() => {
      const [dienst = '', ...weitereDienste] = dienste;
      if (alle.length === 0) throw new Error('Bitte mindestens eine Gruppe oder einen Nutzer ankreuzen.');
      return sende(alt ? 'PUT' : 'POST', alt ? `/benachrichtigungen/${alt.id}` : '/benachrichtigungen',
        { name, gruppenIds, dienst, weitereDienste, aktiv, wochentage, uhrzeit, themen, vorlaufTage: zuZahl(vorlauf), mangelSofort, uploadFehler }, `${name} gespeichert`);
    }}>
      <Feld label="Name" required maxLength={60} wert={name} setze={setName} placeholder="z. B. Wochenübersicht" />
      <h3>An wen</h3>
      {stand.gruppen.length === 0 ? nutzer : <>
        <div>
          {stand.gruppen.map(g => <Haken key={g.id} wert={gruppenIds.includes(g.id)} setze={() => setGruppenIds(l => schalte(l, g.id))}
            label={<>{g.name}<small>{nutzerZahl(g.dienste.length)}</small></>} />)}
        </div>
        <details open={einzelnOffen}><summary>Einzelne Nutzer{dienste.length > 0 && ` (${dienste.length})`}</summary>{nutzer}</details>
      </>}
      <TestKnopf dienste={alle} />
      <h3>Worüber</h3>
      <div>
        {THEMEN.filter(([t]) => t !== 'rueckgabe' || stand.ausgabeZeigen || alt?.themen.includes(t)).map(([t, text]) => <Haken key={t} label={text} wert={themen.includes(t)} setze={() => setThemen(l => schalte(l, t))} />)}
      </div>
      {themen.includes('bald') && <Feld label="Bald fällig: Tage im Voraus" type="number" min={1} max={365} required wert={vorlauf} setze={setVorlauf} />}
      <h3>Wann</h3>
      <div className="chips" role="group" aria-label="Wochentage">
        {TAGE.map(([t, text]) => <button key={t} type="button" aria-pressed={wochentage.includes(t)} onClick={() => setWochentage(l => schalte(l, t))}>{text}</button>)}
      </div>
      <Feld label="Uhrzeit" type="time" required wert={uhrzeit} setze={setUhrzeit} hilfe="Gibt es nichts zu melden, kommt keine Nachricht." />
      <Haken label="Neue Mängel zusätzlich sofort melden" wert={mangelSofort} setze={setMangelSofort} />
      {(stand.sharepoint || uploadFehler) && <Haken label="Melden, wenn die Sicherung nicht nach SharePoint kommt" wert={uploadFehler} setze={setUploadFehler} />}
      <Haken label="Eingeschaltet" wert={aktiv} setze={setAktiv} />
      {alt && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${alt.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/benachrichtigungen/${alt.id}`, undefined, 'Benachrichtigung gelöscht');
          schliesse();
        }}><p>Diese Nachrichten bekommt dann niemand mehr.</p></Formular>)}>Benachrichtigung löschen</Knopf>}
    </Formular>
  );
}
