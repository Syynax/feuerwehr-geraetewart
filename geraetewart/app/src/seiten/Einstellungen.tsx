import { useEffect, useRef, useState } from 'react';
import { merker, ruf, setzeToken } from '../api';
import { liesSicherung, schickeBilder, sicherungMitBildern } from '../bilder';
import { AbstandWahl, abstandAus, type Abstand } from '../dialoge/pruefplan';
import { abstandText, ladeHerunter, zeitDe, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelArt, Einspielvorschau, Kategorie } from '../typen';
import { Dialog, Feld, Formular, Haken, Knopf, Leer, Schalter, Seite, Textfeld } from '../ui';
import { Benachrichtigungen } from './Benachrichtigungen';
import { Datenimport } from './Datenimport';
import { ScannerTest } from './ScannerTest';
import { SharepointUpload } from './SharepointUpload';

const FARBSCHEMA = 'geraetewart.farbschema';
type Schema = 'auto' | 'hell' | 'dunkel';
const liesSchema = () => (merker.lies(FARBSCHEMA) as Schema | null) ?? 'auto';
export function wendeSchemaAn(s: Schema = liesSchema()): void {
  document.documentElement.dataset.schema = s;
}

export function Einstellungen() {
  const { stand, darf, sitzung, oeffne, sende, tue, meldung } = useApp();
  const ausgegeben = stand.artikel.filter(a => a.ausgabe).length;
  const { admin, rollen } = stand.ich;
  const datei = useRef<HTMLInputElement>(null);
  const [schema, setSchema] = useState(liesSchema);

  const sichere = async () => {
    try {
      ladeHerunter(`geraetewart-sicherung-${stand.heute}.json`, await sicherungMitBildern(await ruf('GET', '/sicherung')), 'application/json');
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };

  /** `vomAddon`: Die Dateien dazu liegen noch hier. */
  const waehleDatei = async (dateien: File[], vomAddon = false) => {
    if (dateien.length === 0) return;
    let s: Awaited<ReturnType<typeof liesSicherung>>;
    try {
      s = await liesSicherung(dateien);
    } catch (err) {
      return meldung(err instanceof SyntaxError || err instanceof TypeError ? 'Das ist keine gültige Sicherungsdatei.' : (err as Error).message, true);
    }
    const { name, inhalt, bilder, fehlend } = s;
    let vorschau: Einspielvorschau;
    try {
      vorschau = await ruf<Einspielvorschau>('POST', '/sicherung/vorschau', { daten: inhalt });
    } catch (err) {
      return meldung(err instanceof Error ? err.message : String(err), true);
    }
    oeffne(<Einspielen name={name} vorschau={vorschau} bilder={bilder.size} fehlend={vomAddon ? 0 : fehlend} absenden={async grund => {
      await sende('POST', '/sicherung', { daten: inhalt, grund }, 'Sicherung eingespielt');
      const fehler = await schickeBilder(bilder);
      if (fehler > 0) meldung(`Sicherung eingespielt, aber ${fehler} von ${bilder.size} Dateien kamen nicht an.`, true);
    }} />);
  };

  return (
    <Seite titel="Einstellungen">
      {darf('einstellungen', 1) && <>
      <Benachrichtigungen />

      <section className="karte">
        <h2>Kategorien und Prüffristen</h2>
        <p className="hinweis gelb">Die mitgelieferten Fristen sind Vorschläge. Bitte einmal mit dem aktuellen DGUV Grundsatz 305-002 und den Herstellerangaben abgleichen.</p>
        <details>
          <summary>{stand.kategorien.length} Kategorien ansehen und ändern</summary>
          <ul className="liste klickbar">
            {stand.kategorien.map(k => (
              <li key={k.id}><button type="button" onClick={() => oeffne(<KategorieFormular kategorie={k} />)}>
                <div><strong>{k.name}</strong><small>{[
                  k.pruefungGeraetewart && 'Prüft der Gerätewart',
                  ...k.pruefarten.map(p => `${p.name} (${abstandText(p.intervallMonate)})`),
                  k.maxAlterJahre && `max. ${k.maxAlterJahre} Jahre`].filter(Boolean).join(' · ') || 'Keine Prüfung'}</small></div>
                <span className="blass">{k.art === 'schlauch' ? 'Schlauch' : 'Gerät'}</span>
              </button></li>
            ))}
          </ul>
        </details>
        <Knopf icon="plus" onClick={() => oeffne(<KategorieFormular />)}>Kategorie anlegen</Knopf>
      </section>

      <section className="karte">
        <h2>Nummern der Geräte und Schläuche</h2>
        <Schalter label="Nummern" wert={stand.nummernZeigen ? 'an' : 'aus'} setze={w => void tue('PUT', '/nummern', { zeigen: w === 'an' }, w === 'an' ? 'Nummern werden angezeigt' : 'Nummern sind ausgeblendet')}
          optionen={[{ wert: 'aus', text: 'Ausgeblendet' }, { wert: 'an', text: 'Angezeigt' }]} />
        <p className="blass">Gilt für alle, auch in Listen, Ausdrucken und Benachrichtigungen. Ausgeblendete Nummern bleiben gespeichert. Heißen mehrere gleich, steht dann ihr Barcode dahinter.</p>
      </section>

      <section className="karte">
        <h2>Ausgeben an Personen</h2>
        <Schalter label="Ausgeben" wert={stand.ausgabeZeigen ? 'an' : 'aus'} setze={w => void tue('PUT', '/ausgabe', { zeigen: w === 'an' }, w === 'an' ? 'Ausgeben wird angezeigt' : 'Ausgeben ist ausgeblendet')}
          optionen={[{ wert: 'aus', text: 'Ausgeblendet' }, { wert: 'an', text: 'Angezeigt' }]} />
        <p className="blass">Damit hält man fest, wer etwas ausgeliehen hat. Gilt für alle.{!stand.ausgabeZeigen && ausgegeben > 0
          && ` Noch ${ausgegeben} ausgegeben: Das bleibt sichtbar, bis es zurückgenommen ist.`}</p>
      </section>
      </>}

      {admin && <>
      <Datenimport />

      <section className="karte">
        <h2>Datensicherung</h2>
        <p>Das Add-on legt täglich selbst eine Sicherung an. Für den Umzug oder zur Sicherheit lässt sich der jetzige Stand samt Bildern und Prüfberichten herunterladen.</p>
        <div className="knoepfe">
          <Knopf icon="download" onClick={() => void sichere()}>Sicherung herunterladen</Knopf>
          <Knopf icon="upload" onClick={() => datei.current?.click()}>Sicherung einspielen</Knopf>
          <Knopf icon="clock-rotate-left" onClick={() => oeffne(<Sicherungsliste spieleEin={d => void waehleDatei([d], true)} />)}>Automatische Sicherungen</Knopf>
          <input ref={datei} type="file" accept=".json,application/json,.jpg,image/jpeg,.pdf,application/pdf" multiple hidden onChange={e => {
            void waehleDatei([...(e.target.files ?? [])]);
            e.target.value = '';
          }} />
        </div>
        <SharepointUpload />
      </section>
      </>}

      <section className="karte">
        <h2>Darstellung</h2>
        <Schalter<Schema> label="Farbschema" wert={schema} setze={s => { setSchema(s); merker.setze(FARBSCHEMA, s); wendeSchemaAn(s); }}
          optionen={[{ wert: 'auto', text: 'Automatisch' }, { wert: 'hell', text: 'Hell' }, { wert: 'dunkel', text: 'Dunkel' }]} />
      </section>

      <ScannerTest />

      {stand.rechteAktiv && (
        <section className="karte">
          <h2>Deine Rolle</h2>
          <p>{admin ? 'Administrator – du darfst alles.' : rollen.map(r => r.name).join(', ') || 'Noch keine.'}</p>
        </section>
      )}

      {merker.lies('geraetewart.token') && (
        <section className="karte">
          <h2>Anmeldung</h2>
          <p>Angemeldet als <strong>{sitzung.benutzer}</strong>. Benutzer und Passwörter werden in Home Assistant gepflegt.</p>
          <Knopf icon="right-from-bracket" onClick={() => { setzeToken(null); location.reload(); }}>Abmelden</Knopf>
        </section>
      )}
    </Seite>
  );
}

function Einspielen({ name, vorschau: v, bilder, fehlend, absenden }: { name: string; vorschau: Einspielvorschau; bilder: number; fehlend: number; absenden: (grund: string) => Promise<void> }) {
  const { stand } = useApp();
  const [grund, setGrund] = useState('');
  const bleibt = [v.pruefungen > 0 && `${v.pruefungen} ${v.pruefungen === 1 ? 'Prüfung' : 'Prüfungen'}`, v.maengel > 0 && `${v.maengel} ${v.maengel === 1 ? 'Mangel' : 'Mängel'}`].filter(Boolean).join(' und ');
  return (
    <Formular titel="Sicherung einspielen?" knopf="Einspielen" art="gefahr" absenden={() => absenden(grund)}>
      <p>Geräte, Fahrzeuge, Material und Einstellungen kommen aus „{name}“ ({v.artikel} Artikel{bilder > 0 && `, ${bilder} Bilder und Prüfberichte`}). Jetzt sind es {stand.artikel.length} Artikel. Der alte Stand bleibt als Datei im Add-on liegen.</p>
      {v.fremd
        ? <p className="hinweis rot">Diese Sicherung gehört zu einem anderen Bestand. Der jetzige wird ganz ersetzt, auch alle Prüfungen und Mängel.</p>
        : <p>Eingetragene Prüfungen und Mängel gehen dabei nicht verloren.{bleibt && ` Nicht in der Sicherung enthalten und trotzdem weiter da: ${bleibt}.`}</p>}
      {v.geraete.length > 0 && <details open={v.geraete.length <= 6}><summary>Kommen als ausgemustert zurück ({v.geraete.length})</summary>
        <p className="blass">Sie fehlen in der Sicherung, haben aber Prüfungen oder Mängel: {v.geraete.join(', ')}</p></details>}
      {fehlend > 0 && <p className="hinweis gelb">{fehlend} Bilder oder Prüfberichte sind nicht dabei. Bei einer Sicherung aus SharePoint die Dateien aus den Ordnern „Bilder“ und „Pruefberichte“ mit auswählen. Was im Add-on noch liegt, bleibt erhalten.</p>}
      <Feld label="Grund" required maxLength={500} wert={grund} setze={setGrund} hilfe="Steht danach im Protokoll" />
    </Formular>
  );
}

interface Sicherungsdatei { name: string; zeit: string; art: 'taeglich' | 'vorher' }

/** Was das Add-on von selbst gesichert hat – zum Zurückholen ohne Umweg über Home Assistant. */
function Sicherungsliste({ spieleEin }: { spieleEin: (datei: File) => void }) {
  const { meldung } = useApp();
  const [liste, setListe] = useState<Sicherungsdatei[] | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => { ruf<Sicherungsdatei[]>('GET', '/sicherungen').then(setListe, (e: Error) => setFehler(e.message)); }, []);
  const hole = async (s: Sicherungsdatei, dann: (inhalt: string) => void) => {
    try {
      dann(JSON.stringify(await ruf('GET', `/sicherungen/${encodeURIComponent(s.name)}`), null, 2));
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };
  return (
    <Dialog titel="Automatische Sicherungen" breit>
      <div className="inhalt">
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {liste?.length === 0 && <Leer icon="clock-rotate-left">Noch keine vorhanden.</Leer>}
        <ul className="liste">
          {liste?.map(s => (
            <li key={s.name}>
              <div><strong>{zeitDe(s.zeit)}</strong><small>{s.art === 'taeglich' ? 'Tägliche Sicherung' : 'Vor dem Einspielen oder Import'}</small></div>
              <Knopf icon="download" art="flach" aria-label={`Herunterladen, ${zeitDe(s.zeit)}`} onClick={() => void hole(s, t => ladeHerunter(`${s.name.replace(/\.json$/, '')}.json`, t, 'application/json'))} />
              <Knopf icon="upload" onClick={() => void hole(s, t => spieleEin(new File([t], `Sicherung vom ${zeitDe(s.zeit)}.json`)))}>Einspielen</Knopf>
            </li>
          ))}
        </ul>
        <p className="blass">Beim Herunterladen fehlen hier Bilder und Prüfberichte.</p>
      </div>
    </Dialog>
  );
}

interface PruefartEingabe extends Abstand { schluessel: number; id: number | null; name: string; checkliste: string; grundlage: string }
let zaehler = 0;

function KategorieFormular({ kategorie }: { kategorie?: Kategorie }) {
  const { stand, sende, oeffne, schliesse } = useApp();
  const [name, setName] = useState(kategorie?.name ?? '');
  const [art, setArt] = useState<ArtikelArt>(kategorie?.art ?? 'geraet');
  const [praefix, setPraefix] = useState(kategorie?.praefix ?? '');
  const [maxAlter, setMaxAlter] = useState(String(kategorie?.maxAlterJahre ?? ''));
  const [geraetewart, setGeraetewart] = useState(kategorie?.pruefungGeraetewart ?? false);
  const [pruefarten, setPruefarten] = useState<PruefartEingabe[]>(() => (kategorie?.pruefarten ?? []).map(p => ({
    schluessel: zaehler++, id: p.id, name: p.name, ...abstandAus(p.intervallMonate), checkliste: p.checkliste.join('\n'), grundlage: p.grundlage,
  })));
  const aendere = (schluessel: number, feld: Partial<PruefartEingabe>) =>
    setPruefarten(alt => alt.map(p => (p.schluessel === schluessel ? { ...p, ...feld } : p)));

  return (
    <Formular titel={kategorie ? kategorie.name : 'Kategorie anlegen'} knopf="Speichern" breit absenden={() => sende(
      kategorie ? 'PUT' : 'POST', kategorie ? `/kategorien/${kategorie.id}` : '/kategorien', {
        name, art, praefix, maxAlterJahre: zuZahl(maxAlter), pruefungGeraetewart: art === 'schlauch' && geraetewart,
        pruefarten: pruefarten.map(p => ({ id: p.id, name: p.name, intervallMonate: zuZahl(p.monate), checkliste: p.checkliste.split('\n'), grundlage: p.grundlage })),
        vorher: kategorie,
      }, `${name} gespeichert`)}>
      {!kategorie && <Schalter label="Art" wert={art} setze={setArt} optionen={[{ wert: 'geraet', text: 'Gerät' }, { wert: 'schlauch', text: 'Schlauch' }]} />}
      <div className="felder">
        <Feld label="Name" required wert={name} setze={setName} maxLength={60} />
        {stand.nummernZeigen && <Feld label="Nummernkürzel" wert={praefix} setze={setPraefix} hilfe={`Neue Nummern: ${praefix || '…'}-001`} maxLength={20} />}
        <Feld label="Höchstalter (Jahre)" inputMode="numeric" wert={maxAlter} setze={setMaxAlter} hilfe="Leer lassen, wenn es keines gibt" />
      </div>
      <h3>Prüfungen</h3>
      {art === 'schlauch' && <Haken wert={geraetewart} setze={setGeraetewart} label={<><strong>Prüft der Gerätewart, nicht der Schlauchwart</strong>
        <small>Rollen nur für Schläuche sehen die Fristen, dürfen hier aber nichts prüfen.</small></>} />}
      {pruefarten.map(p => (
        <div key={p.schluessel} className="kasten">
          <div className="felder">
            <Feld label="Name der Prüfung" required wert={p.name} setze={w => aendere(p.schluessel, { name: w })} maxLength={80} />
            <AbstandWahl art={art} wert={p} setze={({ monate, frei }) => aendere(p.schluessel, { monate, frei })} />
            <Feld label="Geprüft nach" wert={p.grundlage} setze={w => aendere(p.schluessel, { grundlage: w })} maxLength={120} hilfe="Steht danach in jeder Prüfung, z. B. DGUV Grundsatz 305-002" />
            <Textfeld label="Checkliste" wert={p.checkliste} setze={w => aendere(p.schluessel, { checkliste: w })} hilfe="Ein Punkt je Zeile. Leer lassen, wenn keine nötig ist." />
          </div>
          <Knopf icon="trash" art="flach" onClick={() => setPruefarten(alt => alt.filter(x => x.schluessel !== p.schluessel))}>Prüfung entfernen</Knopf>
        </div>
      ))}
      <Knopf icon="plus" onClick={() => setPruefarten(alt => [...alt, { schluessel: zaehler++, id: null, name: '', monate: '12', frei: false, checkliste: '', grundlage: '' }])}>Prüfung hinzufügen</Knopf>
      {kategorie && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${kategorie.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/kategorien/${kategorie.id}`, undefined, 'Kategorie gelöscht');
          schliesse();
        }}><p>Das geht nur, wenn es keine Artikel dieser Kategorie mehr gibt.</p></Formular>)}>Kategorie löschen</Knopf>}
    </Formular>
  );
}
