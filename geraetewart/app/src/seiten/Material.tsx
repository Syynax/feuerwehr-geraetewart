import { useState } from 'react';
import { standortName, zahlDe, zeitDe, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { Material as MaterialTyp } from '../typen';
import { Feld, Formular, Knopf, Leer, Seite, Wahl } from '../ui';

export function Material() {
  const { stand, darf, oeffne } = useApp();
  const aendern = darf('material', 3);
  const liste = [...stand.material].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return (
    <Seite titel="Verbrauchsmaterial" aktionen={aendern && <Knopf icon="plus" art="haupt" onClick={() => oeffne(<MaterialFormular />)}>Anlegen</Knopf>}>
      {liste.length === 0 ? <Leer icon="box-open">Noch nichts angelegt – zum Beispiel Ölbindemittel, Schaummittel oder Handschuhe.</Leer> : (
        <section className="karte"><ul className="liste klickbar">
          {liste.map(m => {
            const zeile = <>
              <div><strong>{m.name}</strong><small>{standortName(stand, m.standortId)} · mindestens {zahlDe(m.mindestbestand)}</small></div>
              <span className={`marke ${m.bestand < m.mindestbestand ? 'rot' : 'gruen'}`}>{zahlDe(m.bestand)} {m.einheit}</span>
            </>;
            return <li key={m.id}>
              {aendern ? <button type="button" onClick={() => oeffne(<MaterialFormular material={m} />)}>{zeile}</button> : <div className="zeile">{zeile}</div>}
              {darf('material', 2) && <><Knopf icon="minus" onClick={() => oeffne(<BuchenFormular material={m} richtung={-1} />)}>Entnehmen</Knopf>
              <Knopf icon="plus" onClick={() => oeffne(<BuchenFormular material={m} richtung={1} />)}>Auffüllen</Knopf></>}
            </li>;
          })}
        </ul></section>
      )}
    </Seite>
  );
}

function BuchenFormular({ material, richtung }: { material: MaterialTyp; richtung: 1 | -1 }) {
  const { sende } = useApp();
  const [menge, setMenge] = useState('1');
  const [grund, setGrund] = useState('');
  return (
    <Formular titel={`${material.name} ${richtung > 0 ? 'auffüllen' : 'entnehmen'}`} knopf="Buchen" absenden={() => {
      const n = zuZahl(menge);
      if (!n || n < 0 || Number.isNaN(n)) throw new Error('Bitte eine Menge größer als 0 eingeben.');
      return sende('POST', `/material/${material.id}/buchen`, { menge: n * richtung, grund }, 'Gebucht');
    }}>
      <p>Vorhanden: <strong>{zahlDe(material.bestand)} {material.einheit}</strong></p>
      <Feld label={`Menge (${material.einheit})`} inputMode="decimal" required autoFocus wert={menge} setze={setMenge} />
      <Feld label={richtung > 0 ? 'Woher?' : 'Wofür?'} wert={grund} setze={setGrund} maxLength={200} />
    </Formular>
  );
}

function MaterialFormular({ material }: { material?: MaterialTyp }) {
  const { stand, sende, oeffne, schliesse } = useApp();
  const [name, setName] = useState(material?.name ?? '');
  const [einheit, setEinheit] = useState(material?.einheit ?? 'Stück');
  const [bestand, setBestand] = useState('0');
  const [mindest, setMindest] = useState(material ? String(material.mindestbestand).replace('.', ',') : '0');
  const [standortId, setStandortId] = useState(String(material?.standortId ?? ''));
  return (
    <Formular titel={material ? material.name : 'Material anlegen'} knopf="Speichern" breit absenden={() => sende(
      material ? 'PUT' : 'POST', material ? `/material/${material.id}` : '/material',
      { name, einheit, bestand: zuZahl(bestand), mindestbestand: zuZahl(mindest), standortId: standortId ? Number(standortId) : null, vorher: material },
      `${name} gespeichert`)}>
      <div className="felder">
        <Feld label="Name" required autoFocus={!material} wert={name} setze={setName} maxLength={80} />
        <Feld label="Einheit" wert={einheit} setze={setEinheit} placeholder="Stück, Sack, Liter …" maxLength={20} />
        {!material && <Feld label="Aktueller Bestand" inputMode="decimal" required wert={bestand} setze={setBestand} />}
        <Feld label="Mindestbestand" inputMode="decimal" required wert={mindest} setze={setMindest} hilfe="Darunter erscheint eine Warnung" />
        <Wahl label="Standort" wert={standortId} setze={setStandortId}
          optionen={[['', 'Ohne Standort'], ...stand.standorte.map(s => [s.id, s.name] as [number, string])]} />
      </div>
      {material && material.buchungen.length > 0 && <>
        <h3>Letzte Buchungen</h3>
        <ul className="liste">{material.buchungen.slice(0, 15).map((b, i) => (
          <li key={i}><div><strong>{b.menge > 0 ? '+' : '−'}{zahlDe(Math.abs(b.menge))} {material.einheit}</strong><small>{[b.grund, b.wer, zeitDe(b.zeit)].filter(Boolean).join(' · ')}</small></div></li>
        ))}</ul>
      </>}
      {material && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${material.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/material/${material.id}`, undefined, 'Gelöscht');
          schliesse();
        }}><p>Bestand und Buchungen gehen verloren.</p></Formular>)}>Löschen</Knopf>}
    </Formular>
  );
}
