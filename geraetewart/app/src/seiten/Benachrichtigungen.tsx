import { useEffect, useState } from 'react';
import { ruf } from '../api';
import { zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { Benachrichtigung, Nachrichtenziel, Thema } from '../typen';
import { Feld, Formular, Haken, Knopf, Leer, Wahl } from '../ui';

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
  return [planmaessig, n.mangelSofort && 'Neue Mängel sofort'].filter(Boolean).join(' · ');
}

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

  return (
    <section className="karte">
      <h2>Benachrichtigungen</h2>
      <p>Wer bekommt wann eine Nachricht von Home Assistant aufs Handy?</p>
      {hinweis && <p className="hinweis gelb">{hinweis}</p>}
      {stand.benachrichtigungen.length === 0 ? <Leer icon="bell-slash">Noch keine eingerichtet.</Leer> : (
        <ul className="liste klickbar">
          {stand.benachrichtigungen.map(n => (
            <li key={n.id}><button type="button" onClick={() => oeffne(<BenachrichtigungFormular ziele={ziele} alt={n} />)}>
              <div><strong>{n.name}</strong><small>{wann(n)}</small></div>
              <span className={`marke ${n.aktiv ? 'gruen' : 'grau'}`}>{n.aktiv ? 'Ein' : 'Aus'}</span>
            </button></li>
          ))}
        </ul>
      )}
      <Knopf icon="plus" disabled={ziele.length === 0} onClick={() => oeffne(<BenachrichtigungFormular ziele={ziele} />)}>Benachrichtigung anlegen</Knopf>
    </section>
  );
}

function BenachrichtigungFormular({ ziele, alt }: { ziele: Nachrichtenziel[]; alt?: Benachrichtigung }) {
  const { sende, tue, oeffne, schliesse } = useApp();
  const [name, setName] = useState(alt?.name ?? '');
  const [dienst, setDienst] = useState(alt?.dienst ?? ziele[0]?.dienst ?? '');
  const [aktiv, setAktiv] = useState(alt?.aktiv ?? true);
  const [wochentage, setWochentage] = useState(alt?.wochentage ?? [1]);
  const [uhrzeit, setUhrzeit] = useState(alt?.uhrzeit ?? '18:00');
  const [themen, setThemen] = useState<Thema[]>(alt?.themen ?? ['ueberfaellig', 'bald']);
  const [vorlauf, setVorlauf] = useState(String(alt?.vorlaufTage ?? 30));
  const [mangelSofort, setMangelSofort] = useState(alt?.mangelSofort ?? false);
  const schalte = <T,>(liste: T[], x: T): T[] => (liste.includes(x) ? liste.filter(y => y !== x) : [...liste, x]);

  const optionen = ziele.map((z): [string, string] => [z.dienst, z.name]);
  // Ein abgemeldetes Handy soll beim Bearbeiten nicht stillschweigend durch ein anderes ersetzt werden.
  if (dienst && !ziele.some(z => z.dienst === dienst)) optionen.push([dienst, `${dienst} (nicht gefunden)`]);

  return (
    <Formular titel={alt ? alt.name : 'Benachrichtigung anlegen'} knopf="Speichern" absenden={() => sende(
      alt ? 'PUT' : 'POST', alt ? `/benachrichtigungen/${alt.id}` : '/benachrichtigungen',
      { name, dienst, aktiv, wochentage, uhrzeit, themen, vorlaufTage: zuZahl(vorlauf), mangelSofort }, `${name} gespeichert`)}>
      <div className="felder">
        <Feld label="Für wen" required maxLength={60} wert={name} setze={setName} />
        <Wahl label="Gerät" required wert={dienst} setze={setDienst} optionen={optionen} />
      </div>
      <Knopf icon="paper-plane" onClick={() => void tue('POST', '/benachrichtigungen/test', { dienst }, 'Testnachricht verschickt')}>Testnachricht</Knopf>
      <h3>Worüber</h3>
      <div>
        {THEMEN.map(([t, text]) => <Haken key={t} label={text} wert={themen.includes(t)} setze={() => setThemen(l => schalte(l, t))} />)}
      </div>
      {themen.includes('bald') && <Feld label="Bald fällig: Tage im Voraus" type="number" min={1} max={365} required wert={vorlauf} setze={setVorlauf} />}
      <h3>Wann</h3>
      <div className="chips" role="group" aria-label="Wochentage">
        {TAGE.map(([t, text]) => <button key={t} type="button" aria-pressed={wochentage.includes(t)} onClick={() => setWochentage(l => schalte(l, t))}>{text}</button>)}
      </div>
      <Feld label="Uhrzeit" type="time" required wert={uhrzeit} setze={setUhrzeit} hilfe="Gibt es nichts zu melden, kommt keine Nachricht." />
      <Haken label="Neue Mängel zusätzlich sofort melden" wert={mangelSofort} setze={setMangelSofort} />
      <Haken label="Eingeschaltet" wert={aktiv} setze={setAktiv} />
      {alt && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${alt.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/benachrichtigungen/${alt.id}`, undefined, 'Benachrichtigung gelöscht');
          schliesse();
        }}><p>Es kommen dann keine Nachrichten mehr an dieses Gerät.</p></Formular>)}>Benachrichtigung löschen</Knopf>}
    </Formular>
  );
}
