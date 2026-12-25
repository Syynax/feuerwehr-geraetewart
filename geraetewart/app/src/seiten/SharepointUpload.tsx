import { useEffect, useState } from 'react';
import { ruf } from '../api';
import { zeitDe } from '../hilfen';
import { useApp } from '../kontext';
import type { SharepointStatus } from '../typen';
import { Knopf } from '../ui';

/** Teil der Karte „Datensicherung“. Eingerichtet wird es in Home Assistant, damit der Schlüssel nie im Browser landet. */
export function SharepointUpload() {
  const { meldung } = useApp();
  const [status, setStatus] = useState<SharepointStatus | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => { ruf<SharepointStatus>('GET', '/sharepoint').then(setStatus, () => undefined); }, []);
  if (!status) return null;

  const hoch = async () => {
    setLaeuft(true);
    try {
      setStatus(await ruf<SharepointStatus>('POST', '/sharepoint/hochladen'));
      meldung('Sicherung nach SharePoint hochgeladen');
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      const neu = await ruf<SharepointStatus>('GET', '/sharepoint').catch(() => null);
      if (neu) setStatus(neu);
      // Den Grund nennt schon der Kasten.
      meldung(neu?.fehler?.text === text ? 'Hochladen hat nicht geklappt' : text, true);
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <>
      <h3>SharePoint</h3>
      {!status.eingerichtet && <p className="blass">Auf Wunsch lädt das Add-on die Sicherung jeden Tag nach SharePoint hoch. Eingerichtet wird das in Home Assistant in der Konfiguration des Add-ons.</p>}
      {status.fehlt.length > 0 && <p className="hinweis gelb">In der Konfiguration des Add-ons fehlt noch: {status.fehlt.join(', ')}.</p>}
      {status.eingerichtet && <>
        {status.fehler && (
          <div className="hinweis rot"><div><strong>Hat zuletzt nicht geklappt</strong> ({zeitDe(status.fehler.zeit)})<br />{status.fehler.text}</div></div>
        )}
        <p>Lädt jeden Tag eine Sicherung {status.ordner ? <>in den Ordner <strong>{status.ordner}</strong></> : 'in die Dokumente der Website'} hoch.{' '}
          {status.zuletzt ? <>Zuletzt am {zeitDe(status.zuletzt.zeit)} Uhr{status.zuletzt.link && <> (<a href={status.zuletzt.link} target="_blank" rel="noreferrer">öffnen</a>)</>}.</>
            : 'Bisher wurde noch nichts hochgeladen.'} Dort bleiben immer zwei: die aktuelle und die vom letzten Tag davor.</p>
        {status.dateien.length > 0 && <p className="blass">Liegt gerade dort: {status.dateien.join(', ')}</p>}
        {status.zusatzFehler && (
          <div className="hinweis gelb"><div><strong>Die tägliche Sicherung ist dort, aber Monatssicherung, Nachweis oder Prüfsumme fehlt</strong> ({zeitDe(status.zusatzFehler.zeit)})<br />{status.zusatzFehler.text}</div></div>
        )}
        <p>Die erste Sicherung jedes Monats liegt zusätzlich im Ordner <strong>Monatssicherungen</strong> und bleibt dort, bis jemand sie von Hand löscht.{' '}
          {status.monat ? <>Zuletzt: {status.monat.link ? <a className="umbruch" href={status.monat.link} target="_blank" rel="noreferrer">{status.monat.datei}</a> : status.monat.datei}.</> : 'Die erste kommt mit dem nächsten Hochladen.'}</p>
        <p>Zum Monatswechsel kommt der Nachweis als PDF in den Ordner <strong>Nachweise</strong> und bleibt dort für immer.{' '}
          {status.nachweis ? <>Zuletzt: {status.nachweis.link ? <a href={status.nachweis.link} target="_blank" rel="noreferrer">{status.nachweis.datei}</a> : status.nachweis.datei}.</> : 'Der erste umfasst alles von Beginn an und kommt mit der nächsten Sicherung.'}
          {status.pruefsumme && <> Die Prüfsumme des Protokolls wurde zuletzt am {zeitDe(status.pruefsumme.zeit)} Uhr hinterlegt.</>}</p>
        {status.aufraeumen && <p className="hinweis gelb">{status.aufraeumen}</p>}
        <Knopf icon="cloud-arrow-up" disabled={laeuft} onClick={() => void hoch()}>{laeuft ? 'Wird hochgeladen …' : 'Jetzt hochladen'}</Knopf>
      </>}
    </>
  );
}
