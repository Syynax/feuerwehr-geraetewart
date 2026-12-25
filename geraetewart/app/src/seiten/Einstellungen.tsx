import { useRef, useState } from 'react';
import { merker, ruf, setzeToken } from '../api';
import { liesSicherung, schickeBilder, sicherungMitBildern } from '../bilder';
import { ABSTAENDE, abstandText, ladeHerunter, zuZahl } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelArt, Kategorie } from '../typen';
import { Feld, Formular, Knopf, Schalter, Seite, Textfeld, Wahl } from '../ui';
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

  const waehleDatei = async (dateien: File[]) => {
    if (dateien.length === 0) return;
    let s: Awaited<ReturnType<typeof liesSicherung>>;
    try {
      s = await liesSicherung(dateien);
    } catch (err) {
      return meldung(err instanceof SyntaxError || err instanceof TypeError ? 'Das ist keine gültige Sicherungsdatei.' : (err as Error).message, true);
    }
    const { name, inhalt, bilder, fehlend } = s;
    oeffne(
      <Formular titel="Sicherung einspielen?" knopf="Einspielen" art="gefahr" absenden={async () => {
        await sende('POST', '/sicherung', inhalt, 'Sicherung eingespielt');
        const fehler = await schickeBilder(bilder);
        if (fehler > 0) meldung(`Sicherung eingespielt, aber ${fehler} von ${bilder.size} Bildern kamen nicht an.`, true);
      }}>
        <p>Der jetzige Bestand ({stand.artikel.length} Artikel) wird durch „{name}“ ersetzt
          ({Array.isArray(inhalt.artikel) ? inhalt.artikel.length : 0} Artikel{bilder.size > 0 && `, ${bilder.size} Bilder`}). Der alte Stand bleibt als Datei im Add-on liegen.</p>
        {fehlend > 0 && <p className="hinweis gelb">{fehlend} Bilder sind nicht dabei. Bei einer Sicherung aus SharePoint die Dateien aus dem Ordner „Bilder“ mit auswählen. Was im Add-on noch liegt, bleibt erhalten.</p>}
      </Formular>);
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
      </>}

      {admin && <>
      <Datenimport />

      <section className="karte">
        <h2>Datensicherung</h2>
        <p>Das Add-on legt täglich selbst eine Sicherung an. Für den Umzug oder zur Sicherheit gibt es sie hier zum Herunterladen.</p>
        <div className="knoepfe">
          <Knopf icon="download" onClick={() => void sichere()}>Sicherung herunterladen</Knopf>
          <Knopf icon="upload" onClick={() => datei.current?.click()}>Sicherung einspielen</Knopf>
          <input ref={datei} type="file" accept=".json,application/json,.jpg,image/jpeg" multiple hidden onChange={e => {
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

/** `eigen`: Abstand als freie Zahl statt aus der Auswahl. */
interface PruefartEingabe { schluessel: number; id: number | null; name: string; monate: string; eigen: boolean; checkliste: string }
let zaehler = 0;

function KategorieFormular({ kategorie }: { kategorie?: Kategorie }) {
  const { stand, sende, oeffne, schliesse } = useApp();
  const [name, setName] = useState(kategorie?.name ?? '');
  const [art, setArt] = useState<ArtikelArt>(kategorie?.art ?? 'geraet');
  const [praefix, setPraefix] = useState(kategorie?.praefix ?? '');
  const [maxAlter, setMaxAlter] = useState(String(kategorie?.maxAlterJahre ?? ''));
  const [pruefarten, setPruefarten] = useState<PruefartEingabe[]>(() => (kategorie?.pruefarten ?? []).map(p => ({
    schluessel: zaehler++, id: p.id, name: p.name, monate: String(p.intervallMonate),
    eigen: p.intervallMonate !== 0 && !ABSTAENDE.includes(p.intervallMonate), checkliste: p.checkliste.join('\n'),
  })));
  const aendere = (schluessel: number, feld: Partial<PruefartEingabe>) =>
    setPruefarten(alt => alt.map(p => (p.schluessel === schluessel ? { ...p, ...feld } : p)));

  return (
    <Formular titel={kategorie ? kategorie.name : 'Kategorie anlegen'} knopf="Speichern" breit absenden={() => sende(
      kategorie ? 'PUT' : 'POST', kategorie ? `/kategorien/${kategorie.id}` : '/kategorien', {
        name, art, praefix, maxAlterJahre: zuZahl(maxAlter),
        pruefarten: pruefarten.map(p => ({ id: p.id, name: p.name, intervallMonate: zuZahl(p.monate), checkliste: p.checkliste.split('\n') })),
      }, `${name} gespeichert`)}>
      {!kategorie && <Schalter label="Art" wert={art} setze={setArt} optionen={[{ wert: 'geraet', text: 'Gerät' }, { wert: 'schlauch', text: 'Schlauch' }]} />}
      <div className="felder">
        <Feld label="Name" required wert={name} setze={setName} maxLength={60} />
        {stand.nummernZeigen && <Feld label="Nummernkürzel" wert={praefix} setze={setPraefix} hilfe={`Neue Nummern: ${praefix || '…'}-001`} maxLength={20} />}
        <Feld label="Höchstalter (Jahre)" inputMode="numeric" wert={maxAlter} setze={setMaxAlter} hilfe="Leer lassen, wenn es keines gibt" />
      </div>
      <h3>Prüfungen</h3>
      {pruefarten.map(p => (
        <div key={p.schluessel} className="kasten">
          <div className="felder">
            <Feld label="Name der Prüfung" required wert={p.name} setze={w => aendere(p.schluessel, { name: w })} maxLength={80} />
            <Wahl label="Abstand" wert={p.eigen ? 'eigen' : p.monate}
              setze={w => aendere(p.schluessel, w === 'eigen' ? { eigen: true } : { eigen: false, monate: w })}
              optionen={[
                ...ABSTAENDE.map((m): [number, string] => [m, abstandText(m)]),
                [0, art === 'schlauch' ? 'bei jeder Wäsche' : 'ohne feste Frist'], ['eigen', 'anderer Abstand …'],
              ]} />
            {p.eigen && <Feld label="Alle … Monate" type="number" min={1} max={240} required wert={p.monate} setze={w => aendere(p.schluessel, { monate: w })} />}
            <Textfeld label="Checkliste" wert={p.checkliste} setze={w => aendere(p.schluessel, { checkliste: w })} hilfe="Ein Punkt je Zeile. Leer lassen, wenn keine nötig ist." />
          </div>
          <Knopf icon="trash" art="flach" onClick={() => setPruefarten(alt => alt.filter(x => x.schluessel !== p.schluessel))}>Prüfung entfernen</Knopf>
        </div>
      ))}
      <Knopf icon="plus" onClick={() => setPruefarten(alt => [...alt, { schluessel: zaehler++, id: null, name: '', monate: '12', eigen: false, checkliste: '' }])}>Prüfung hinzufügen</Knopf>
      {kategorie && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${kategorie.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/kategorien/${kategorie.id}`, undefined, 'Kategorie gelöscht');
          schliesse();
        }}><p>Das geht nur, wenn es keine Artikel dieser Kategorie mehr gibt.</p></Formular>)}>Kategorie löschen</Knopf>}
    </Formular>
  );
}
