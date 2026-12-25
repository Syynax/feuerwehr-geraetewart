# Gerätewart

## Erste Schritte

1. Add-on starten und **In Seitenleiste anzeigen** einschalten.
2. Unter **Fahrzeuge & Lager** die Fahrzeuge und Lagerräume anlegen.
3. Unter **Einstellungen** die Prüffristen durchsehen (siehe unten).
4. **Schläuche anlegen** – mit „Gleich mehrere“ entstehen z. B. C-001 bis C-040 auf einmal.
5. **Geräte anlegen** und das Datum der letzten Prüfung von der Prüfkarte übernehmen.
6. In den Listen auswählen, **Etiketten** drucken und aufkleben.

Zum Ausprobieren gibt es auf der leeren Startseite **Beispieldaten laden**.

## Prüffristen

Die Fristen hängen an der Kategorie und gelten für alle Artikel darin. Eine Änderung wirkt sofort.

> Die mitgelieferten Fristen und Checklisten sind **Vorschläge**. Maßgeblich sind der aktuelle DGUV Grundsatz 305-002,
> die Angaben der Hersteller und die Regeln des Landes. Bitte vor dem Einsatz einmal abgleichen.

- **Rot**: Termin vorbei oder noch nie geprüft. **Gelb**: in den nächsten 30 Tagen fällig.
- Nur eine **bestandene** Prüfung setzt die Frist zurück. Eine nicht bestandene legt einen Mangel an, das Gerät gilt als defekt.
- Der Abstand reicht von vierteljährlich bis alle 10 Jahre, andere Werte gehen über „anderer Abstand“.
- „Ohne feste Frist“ erzeugt keinen Termin. Bei Druckschläuchen gehört die Prüfung so zu jeder Wäsche.
- Mit einem **Höchstalter** erscheint die Ausmusterung zum Ende des entsprechenden Jahres als Termin.
  Ein eigenes Datum beim Gerät („Auszumustern am“) geht vor.
- Haupt- und UVV-Untersuchung: das Fahrzeug zusätzlich als Gerät der Kategorie „Fahrzeug“ anlegen.

## Daten importieren

Unter **Einstellungen → Daten importieren** kommen Artikel aus einer Datei zum Bestand dazu, etwa aus einem anderen Programm.
Die Datei hat dasselbe Format wie eine Sicherung. Vor dem Übernehmen zeigt eine Vorschau, was passiert.

- Artikel, deren Nummer oder Barcode es schon gibt, werden übersprungen. Der Import lässt sich also wiederholen.
- Fahrzeuge, Lager und Kategorien mit gleichem Namen werden weiterbenutzt. Unterscheiden sich die Prüfungen einer benutzten
  Kategorie, entsteht eine zweite mit dem Zusatz „(Import)“.
- Reservierungen und Benachrichtigungen werden nicht übernommen.

**Sicherung einspielen** ersetzt dagegen den ganzen Bestand.

## Schlauchpflege

| Schritt | Was passiert |
| --- | --- |
| 1 Gebraucht | Schläuche auswählen oder scannen → „Schmutzig“ |
| 2 Waschen & prüfen | Druckprüfung wird eingetragen → „Trocknet“, undichte → „Defekt“ |
| 3 Trocknen | Einlagern am alten oder neuen Platz → „Einsatzbereit“ |

## Scannen

- **Handscanner** (USB/Bluetooth): in das Suchfeld klicken und scannen.
- **Kamera**: Symbol neben dem Suchfeld. Browser geben die Kamera nur über **https** frei; über
  `http://homeassistant.local:8123` geht sie nicht. In der Home-Assistant-App muss sie die Kameraberechtigung haben.
- Vorhandene Etiketten lassen sich weiter nutzen: den Code beim Artikel unter „Barcode“ eintragen.

## Konfiguration

| Option | Bedeutung |
| --- | --- |
| `feuerwehr` | Name in der Kopfzeile, auf Etiketten und Ausdrucken |
| `anmeldung` | `nur_direktzugriff`: in Home Assistant reicht dessen Anmeldung · `immer`: zusätzlich eigene Anmeldung · `aus`: nie, auch nicht über den Port |
| `benutzer` | Name und Passwort für die eigene Anmeldung |
| `sitzungsdauer_tage` | So lange bleibt man angemeldet |
| `ha_sensoren` | Kennzahlen als Sensoren melden |
| `automatische_sicherung`, `sicherungen_behalten` | Tägliche Kopie der Daten und wie viele davon bleiben |

Der Punkt in der Seitenleiste ist für **alle Benutzer** von Home Assistant sichtbar. Wer ihn öffnet, darf alles: auch löschen,
Einstellungen ändern und Sicherungen einspielen. Soll das nicht jeder, `anmeldung` auf `immer` stellen und nur den gewünschten
Personen unter `benutzer` einen Zugang geben. Erscheint der Punkt nach dem Update nicht, Home Assistant einmal neu starten.

Für Kameraden ohne Home-Assistant-Konto unter `benutzer` Zugänge anlegen und unter **Netzwerk** den Port 8099 freigeben. Aus dem Internet nur über einen
Reverse Proxy mit https erreichbar machen.

## Benachrichtigungen

Unter **Einstellungen → Benachrichtigungen** wird festgelegt, wer an welchen Wochentagen, um welche Uhrzeit und worüber
eine Nachricht bekommt: überfällige und bald fällige Prüfungen, offene Mängel, Material und Rückgaben. Gibt es nichts zu
melden, kommt auch nichts. Neue Mängel lassen sich zusätzlich sofort melden.

**Gruppen** fassen Nutzer zusammen, zum Beispiel „Gerätewarte“ oder „Führung“. Eine Benachrichtigung geht an eine oder mehrere
Gruppen, an einzelne Nutzer oder beides; wer mehrfach vorkommt, bekommt sie einmal. Eine Änderung an der Gruppe gilt sofort
überall. Löschen lässt sie sich erst, wenn keine Benachrichtigung mehr an sie geht.

Zur Auswahl stehen die Handys, auf denen die **Home-Assistant-App** mit erlaubten Benachrichtigungen angemeldet ist. Fehlt ein
neues Handy, Home Assistant einmal neu starten. Der Name der Person erscheint, wenn ihr das Handy in Home Assistant unter
**Einstellungen → Personen** zugeordnet ist. Mit **Testnachricht** lässt sich prüfen, ob alles ankommt.

## Sensoren und Automationen

- `sensor.geraetewart_pruefungen_ueberfaellig`
- `sensor.geraetewart_pruefungen_bald_faellig`
- `sensor.geraetewart_offene_maengel`
- `sensor.geraetewart_schlaeuche_in_pflege`
- `sensor.geraetewart_material_nachbestellen`
- `sensor.geraetewart_rueckgabe_ueberfaellig`

Für eigene Automationen, zum Beispiel eine Nachricht, wenn etwas überfällig wird (`notify.mobile_app_…` anpassen):

```yaml
alias: Gerätewart – Prüfung überfällig
triggers:
  - trigger: numeric_state
    entity_id: sensor.geraetewart_pruefungen_ueberfaellig
    above: 0
actions:
  - action: notify.mobile_app_dein_handy
    data:
      title: Gerätewart
      message: "{{ states('sensor.geraetewart_pruefungen_ueberfaellig') }} Prüfung(en) überfällig"
```

## Datensicherung

Alles liegt im Add-on unter `/data/geraetewart.json`, tägliche Kopien daneben in `/data/sicherungen`. Beides ist in den
Sicherungen von Home Assistant enthalten, wenn das Add-on mit gesichert wird. **Beim Deinstallieren kann alles gelöscht werden** –
vorher unter **Einstellungen → Sicherung herunterladen**.

Ist die Datei beschädigt, startet das Add-on absichtlich nicht, damit nichts überschrieben wird. Der Grund steht im Protokoll.
