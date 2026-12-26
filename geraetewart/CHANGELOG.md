# Änderungen

## 1.24.0

- **Bilder an Prüfungen**: Beim Prüfen lassen sich bis zu fünf Bilder aufnehmen oder auswählen, bei jeder Prüfung und nicht nur bei
  Firmen. Sie stehen als Vorschau in der Akte und lassen sich dort mit „Bild anhängen“ nachreichen. Ist eine Prüfung nicht bestanden,
  zeigt auch der Mangel daraus ihre Bilder.
- Ein Bild ersetzt den Prüfbericht einer Firma nicht, der wird weiter getrennt angehängt.

## 1.23.0

- **Prüfung bei einem Gerät entfernen**: Unter „Fristen bearbeiten“ und beim Anlegen oder Bearbeiten hat jetzt jede Prüfung den Knopf
  „Prüfung entfernen“, auch die aus der Kategorie, etwa nach einem Import. Es gilt nur für dieses Gerät und lässt sich dort wieder
  aufnehmen. Schon eingetragene Prüfungen bleiben im Prüfbuch.

## 1.22.0

- **Importierte Prüfungen löschen**: Administratoren löschen sie einzeln in der Akte (Papierkorb) oder mehrere auf einmal unter
  Prüfungen → Prüfbuch → „Importierte Prüfungen löschen“. Was gelöscht wurde und warum, bleibt im Protokoll stehen. Vorher legt das
  Programm eine Sicherung an. Hier eingetragene Prüfungen lassen sich weiterhin nur stornieren.

## 1.21.0

- **Schläuche entfallen**: Sie laufen über ein anderes Programm. Menüpunkt, Schlauchpflege, die Rolle Schlauchwart und der Sensor
  `sensor.geraetewart_schlaeuche_in_pflege` sind weg. Wer nur Schlauchwart war, braucht eine andere Rolle.
- **A-Saugschläuche bleiben** und sind jetzt ein Gerät wie jedes andere, samt Länge, Fristen und Prüfungen.
- **Schon eingetragene Schläuche** fasst das Update nicht an. Die Übersicht zeigt Administratoren dazu einen Hinweis: Mit einem Knopf
  werden sie entfernt. Gibt es Prüfungen, Mängel oder eine Ausgabe dazu, wird der Schlauch ausgemustert statt gelöscht, der Nachweis bleibt.
- War ein Saugschlauch noch „Schmutzig“ oder „Trocknet“, meldet man ihn über die Übersicht einmal einsatzbereit.
- **Behoben: storniert, aber weiter als geprüft angezeigt.** Das passierte, wenn derselbe Tag auch unter „Zuletzt geprüft“ stand. Beim
  Stornieren lässt er sich jetzt mit entfernen. Bei schon stornierten Prüfungen steht in der Akte ein Hinweis mit „Datum entfernen“.

## 1.20.0

- **Monatssicherungen auf SharePoint**: Es bleiben jetzt die letzten zwölf. Ältere löscht das Add-on, sobald die neue vollständig
  angekommen ist. Nachweise löscht es weiterhin nie.

## 1.19.0

- **Einführung mit Beispiel**: Wer prüfen darf, sieht jetzt gleich am Anfang Schritt für Schritt eine ganze Prüfung an einem ausgedachten
  Gerät: richtig prüfen, Ergebnis, wer und wann, speichern. Dazu, warum das Programm beim Nachtragen, Berichtigen und Stornieren nach
  einem Grund fragt. Gespeichert wird dabei nichts. Neu starten geht im Menü ganz unten über „Kurze Einführung“.

## 1.18.0

- **Monatssicherung auf SharePoint**: Neben den zwei täglichen Sicherungen bleibt jetzt die erste jedes Monats im Ordner
  „Monatssicherungen“ liegen, samt Protokoll. So lässt sich auch ein Fehler beheben, der erst nach Tagen auffällt. Das Add-on löscht dort
  nichts. Die erste kommt gleich mit dem nächsten Hochladen.

## 1.17.0

- **Aufbewahrung**: Unter Protokoll → „Fristen und Auskunft“ steht, was abgelaufen ist, zum Beispiel ausgemusterte Geräte nach zehn
  Jahren. Von selbst löscht das Programm nichts: Einmal im Jahr erinnert es die Administratoren, und nur was sie auswählen, wird gelöscht.
  Im Protokoll verschwindet dabei der Inhalt, die Prüfsummen bleiben.
- **Nach Unfall sperren**: neuer Knopf unten in der Akte. Zu diesem Gerät wird dann nichts mehr gelöscht, bis ein Administrator die Sperre
  aufhebt.
- **Auskunft zu einer Person**: zeigt alles, was zu einem Namen gespeichert ist, auch als Textdatei.

## 1.16.0

- **Befähigung**: Unter „Personen & Rechte“ steht jetzt, wer was seit wann prüfen darf und wer das beauftragt hat. Fehlt sie oder ist sie
  abgelaufen, warnt das Programm beim Prüfen und schreibt es in den Nachweis. Gesperrt wird nichts.
- **Bestätigung**: Wer seine Prüfung selbst einträgt, bestätigt sie damit. Trägt jemand anderes ein, bekommt der Prüfer auf der Übersicht
  einen Hinweis und stimmt mit dem eigenen Konto zu.
- **Prüfbericht der Firma**: Bei Prüfungen durch eine Firma lässt sich der Bericht als PDF oder Foto anhängen, einmal für alle Geräte
  auf dem Bericht. Er ist in der Sicherung und in SharePoint im Ordner „Pruefberichte“ dabei.

## 1.15.0

- **Nachweis als PDF**: für alles, eine Kategorie oder ein Gerät, mit Zeitraum, Checklisten, Stornos, Berichtigungen, Mängeln und Platz
  für die Unterschrift. Zu finden im Prüfbuch und unten in der Akte.
- **Jeden Monat nach SharePoint**: Der Nachweis kommt von selbst in den Ordner „Nachweise“ und wird dort nie gelöscht. Der erste umfasst
  alles von Beginn an.
- **Nachweis prüfen** unter Protokoll: zeigt, ob ein PDF hier erstellt und danach nicht verändert wurde.
- **Prüfsumme außer Haus**: Jeden Tag wird in SharePoint hinterlegt, wie weit das Protokoll war. Passt es später nicht mehr, warnt die Übersicht.

## 1.14.0

- **Stornieren statt löschen**: Eine falsch eingetragene Prüfung bleibt durchgestrichen stehen, mit Grund. Sie zählt nicht mehr.
- **Berichtigen** von Prüfungen und Mängeln braucht einen Grund, die alte Fassung bleibt lesbar.
- **Geprüft von**: Auswahl aus den bekannten Personen, für Externe mit Firma. Wer es eingetragen hat und wann, steht getrennt daneben.
- **Nachtragen**: Liegt das Prüfdatum mehr als 14 Tage zurück, fragt das Programm nach dem Grund.
- **Prüfdruck** ist bei bestandenen Druckprüfungen Pflicht.
- **Geprüft nach**: neues Feld je Prüfung, zum Beispiel „DGUV Grundsatz 305-002“. Bitte unter Einstellungen → Kategorien abgleichen.
- **Bilder** werden ausgeblendet statt gelöscht. Endgültig entfernen kann sie nur ein Administrator.
- **Geräte löschen** geht nur noch, solange es keine Prüfung, keinen Mangel und keine Ausgabe dazu gibt. Sonst: ausmustern.
- Danach bitte nicht auf eine ältere Version zurückgehen: Sie kennt Stornos und Gründe nicht und würde sie beim Speichern verwerfen.

## 1.13.0

- **Protokoll**: Jede Änderung steht dort mit Konto, Zeit, altem und neuem Wert, auch Gelöschtes. Prüfsummen zeigen, ob später jemand
  etwas daran geändert hat. Sichtbar für Administratoren und mit dem neuen Recht „Protokoll“.
- **SharePoint**: Dort liegen jetzt immer zwei Sicherungen, die aktuelle und die vom letzten Tag davor. **Ältere löscht das Add-on**, aber
  erst, wenn die neue vollständig angekommen ist. Das Protokoll liegt als eigene Datei daneben. Laden mehrere Installationen
  auf dieselbe Website hoch, braucht jede ihren eigenen Ordner.
- **Sicherung einspielen** nimmt keine Prüfungen und Mängel mehr weg. Was in der Sicherung fehlt, bleibt erhalten; ein Grund ist Pflicht.
- **Verlauf** nennt bei Änderungen den alten und den neuen Wert. Er zeigt auch, wenn ein Gerät einsatzbereit wird, weil eine Prüfung in
  der Kategorie entfallen ist.

## 1.12.0

- **Kurze Einführung**: Wer das Programm zum ersten Mal öffnet, bekommt auf der Übersicht eine Einführung angeboten. Sie zeigt in etwa einer Minute die wichtigsten Knöpfe, passend zu den eigenen Rechten, und speichert dabei nichts.
- Im Menü ganz unten lässt sie sich jederzeit neu starten.

## 1.11.4

- **Ausgeben ausblenden**: Wer nichts verleiht, schaltet die Funktion unter Einstellungen → Ausgeben an Personen ab. Was noch
  ausgegeben ist, bleibt sichtbar, bis es zurückgenommen ist.
- **Kann einen Barcode haben**: neues Häkchen beim Anlegen und Bearbeiten. Ist es aus, fehlt das Gerät unter „Barcodes anlernen“ und
  bekommt keinen Barcode und kein Etikett. Bei allem Vorhandenen ist es an.
- **Mangel melden**: Die Auswahl heißt nur noch „Weiter einsatzbereit“.

## 1.11.3

- **A-Saugschläuche prüft der Gerätewart**: Wer nur eine Rolle für Schläuche hat, sieht dort die Fristen, kann aber keine Prüfung
  eintragen und die Fristen nicht ändern. Umlagern, waschen und Mängel melden geht weiter. Einstellbar je Schlauchkategorie unter
  Einstellungen → Kategorien und Prüffristen.
- **Anmeldung**: Erscheint die Maske, obwohl man schon bei Home Assistant angemeldet ist, steht dort jetzt, woran es liegt und wie
  es ohne geht. Die Option `anmeldung` ist in der Konfiguration erklärt.

## 1.11.2

- **Durchgefallen heißt durchgefallen**: Ein Gerät mit nicht bestandener Prüfung geht erst wieder in Dienst, wenn der Mangel behoben
  **und** die Prüfung bestanden ist. Bis dahin steht dort „Nachprüfung fehlt“.
- **Schläuche** mit behobenem Mangel gehen zurück ins Waschen oder Trocknen, wenn sie noch dort waren, auch nach dem Ausmustern.
- **Fahrzeuge und Lager** zeigen auch überfällige Prüfungen an, „Einsatzbereit“ steht dort nur noch, wenn nichts überfällig ist.
- **Gleichzeitig bearbeiten**: Wer speichert, dreht Änderungen anderer nicht mehr zurück. Haben zwei dasselbe geändert, kommt ein Hinweis.
- **Automatische Sicherungen** lassen sich unter Einstellungen ansehen, herunterladen und einspielen.
- **Ausgeben** warnt bei überfälligen Geräten.
- **Berichtigen**: Prüfungen, Mängel und Reservierungen lassen sich ändern. Wird eine falsch eingetragene, nicht bestandene Prüfung
  gelöscht, schließt sich auch der Mangel daraus.
- **Anzeige** aktualisiert sich jede Minute von selbst und meldet, wenn die Verbindung fehlt.
- **Kategorie** beim Anlegen und Bearbeiten: tippen, um in der Liste zu suchen.
- **Geräteraum / Fach** schlägt vor, was es am gewählten Fahrzeug oder Lager schon gibt, auch beim Umlagern.
- **Personen & Rechte**: In der Liste steht „Admin“ statt „Darf alles“.

## 1.11.1

- **Handy**: In der Leiste unten steht jetzt „Fahrzeuge“ (Fahrzeuge & Lager) statt „Geräte“. Die Geräte sind weiter im Menü.

## 1.11.0

- **Fristen je Gerät**: In der Akte unter „Fristen bearbeiten“ lassen sich Abstand, letzte Prüfung und nächster Termin für ein
  einzelnes Gerät oder einen Schlauch ändern. Die Kategorie bleibt die Vorgabe für alle anderen.
- **Mehrere Prüfungen je Gerät**: Mit „Prüfung hinzufügen“ bekommt ein Gerät beliebige weitere Prüfungen mit eigenem Abstand und
  eigener Checkliste, auch gleich beim Anlegen.
- Ein von Hand gesetzter Termin gilt bis zur nächsten bestandenen Prüfung, danach rechnet das Programm wieder selbst.
- Jede Änderung an den Fristen steht im Verlauf der Akte.

## 1.10.0

- **Mehrere Barcodes je Gerät**: Ein Gerät wie „2x Kupplungsschlüssel“ darf mehrere Aufkleber haben, jeder davon öffnet dasselbe
  Gerät.
- „Barcodes anlernen“ erkennt „2x“ bis „10x“ am Anfang des Namens und bleibt bei dem Gerät, bis alle Aufkleber gescannt sind.
  Solche Geräte mit erst einem Barcode stehen deshalb wieder in der Liste.
- Beim Anlernen kommt ein neuer Barcode jetzt immer dazu und ersetzt keinen mehr. Entfernen geht unter „Bearbeiten“.
- Hat ein Gerät mehrere Barcodes, druckt „Etikett“ für jeden eins.

## 1.9.0

- **Bilder am Mangel**: Beim Melden lassen sich bis zu fünf Bilder anhängen, direkt mit der Kamera aufgenommen oder aus den
  vorhandenen ausgewählt. Nachreichen geht auch später. Zu sehen sind sie in der Akte, unter „Mängel“ und beim Beheben.
- Das Handy verkleinert die Bilder vor dem Hochladen, Angaben wie der Aufnahmeort fallen dabei weg.
- Ein Bild sieht nur, wer auch den Mangel sehen darf. Löschen kann es, wer Mängel beheben darf.
- „Sicherung herunterladen“ enthält die Bilder. Ist SharePoint eingerichtet, gehen sie dort in den Unterordner „Bilder“.

## 1.8.0

- **Anmelden mit Home Assistant**: Wer das Programm direkt über den Port öffnet, nimmt Benutzername und Passwort von Home Assistant
  und hat dieselben Rechte wie über die Seitenleiste. Eigene Benutzer in der Konfiguration sind nicht mehr nötig, gehen aber
  weiter. Abschalten: `ha_anmeldung`.
- Über die Seitenleiste ändert sich nichts, dort ist man schon angemeldet.
- Viele gleichzeitige Anmeldeversuche kommen nicht mehr an der Sperre nach zehn Fehlversuchen vorbei.

## 1.7.0

- **Nummern ausgeblendet**: Die Nummern der Geräte und Schläuche (z. B. C-001) erscheinen nicht mehr, auch nicht in Ausdrucken und
  Benachrichtigungen. Einblenden geht unter „Einstellungen“ für alle. Gespeichert bleiben sie. Heißen mehrere gleich, steht ihr
  Barcode hinter dem Namen.
- **Bessere Kamera**: Antippen stellt scharf, dazu je nach Handy Zoom, Schärfe von Hand, Licht und Wechsel der Kamera.
- **Foto machen** als Ausweg: nimmt die Kamera-App des Handys und geht auch ohne https.
- **Scanner am PC** funktionieren auf jeder Seite, ohne vorher in ein Feld zu klicken. Unter „Einstellungen“ gibt es einen Testcode,
  der auch falsch eingestellte Tastatursprachen erkennt.
- Am Handy war unter „Prüfungen“ der Knopf „Ausmustern“ abgeschnitten.
- Beim Anlernen darf auf dem Aufkleber auch die eigene Nummer des Geräts stehen.

## 1.6.0

- **Barcodes anlernen** (neuer Menüpunkt): vorhandene Barcode-Aufkleber zügig den Geräten und Schläuchen zuordnen, mit
  Handscanner oder Kamera. Entweder erst den Aufkleber scannen und dann das Gerät antippen, oder eine Liste der Reihe nach
  durchgehen.
- Scannt die Kamera neben dem Suchfeld einen unbekannten Code, lässt er sich direkt anlernen.
- Die Kamera nimmt Strichcodes schärfer auf und übernimmt einen Code erst, wenn zwei Bilder dasselbe ergeben.

## 1.5.0

- **Rechtesystem** (neuer Menüpunkt „Personen & Rechte“): Jeder sieht nur noch, wofür er eine Rolle hat. Fertige Rollen gibt es
  für Kamerad, Gruppenführer, Wehrführung, Prüfer, Schlauchwart, Atemschutzgerätewart und Gerätewart; sie lassen sich ändern
  und durch eigene ergänzen, auch nur für bestimmte Kategorien.
- Verborgenes schickt das Add-on gar nicht erst an den Browser, und jede Änderung wird geprüft.
- **Nach dem Update ist es aus**, es ändert sich also zunächst nichts. Wer es einschaltet, wird Administrator. Administratoren
  von Home Assistant dürfen immer alles, damit sich niemand aussperrt.
- Eigene Fahrzeugreservierungen lassen sich ohne weitere Rechte wieder löschen, fremde nicht.

## 1.4.0

- **Sicherung nach SharePoint:** Das Add-on lädt jeden Tag eine Sicherung auf eine SharePoint-Website hoch, angemeldet über eine
  App-Registrierung in Entra ID. Einrichten in der Konfiguration des Add-ons, siehe Dokumentation.
- Knopf **Jetzt hochladen** und Stand der letzten Sicherung unter Einstellungen → Datensicherung.
- Klappt es mehrmals nicht, kommt eine Nachricht. Wer sie bekommt, lässt sich bei den Benachrichtigungen ankreuzen.

## 1.3.0

- **Gruppen für Benachrichtigungen** (Einstellungen): Nutzer einmal zu einer Gruppe zusammenfassen, zum Beispiel „Gerätewarte“,
  und in beliebig vielen Benachrichtigungen verwenden. Wer in mehreren Gruppen ist, bekommt jede Nachricht nur einmal.
- Ist ein Handy in Home Assistant einer **Person** zugeordnet, steht ihr Name dabei.
- Vorhandene Benachrichtigungen gelten unverändert weiter.

## 1.2.0

Überarbeitete Bedienung, vor allem am Handy:

- **Listen** für Schläuche, Geräte, Prüfungen und Prüfbuch sind fest geordnet: Name und Einzelheiten links, Knopf rechts.
  „Alle wählen“ gibt es jetzt auch am Handy, und beim Auswählen reagiert der ganze Rand statt nur das kleine Kästchen.
- **Filter** liegen am Handy hinter einem Knopf, die Knöpfe für die Auswahl unten. So ist mehr von der Liste zu sehen.
- **Schlauchpflege** steht in der unteren Leiste. Alles Weitere öffnet ☰; ein gelber Punkt zeigt, dass dort etwas offen ist.
- **Material**: Die Knöpfe stehen am Handy unter dem Namen, der jetzt lesbar ist.
- **Löschen und Ausmustern** sind rot umrandet und nicht mehr mit „Speichern“ zu verwechseln.
- Bei Schläuchen ist die **Nummer** so kräftig wie der Name.
- **Einstellungen**: Benachrichtigungen stehen oben, die Kategorien sind eingeklappt.
- Fahrzeugsymbole sind im dunklen Modus besser zu erkennen, die Schrift der unteren Leiste ist größer.

## 1.1.4

- Der Punkt in der Seitenleiste ist jetzt für **alle Benutzer** von Home Assistant sichtbar, nicht mehr nur für Administratoren.

## 1.1.3

- **Benachrichtigungen an mehrere Geräte**: In einer Benachrichtigung lassen sich beliebig viele Handys ankreuzen. Fällt eins aus,
  wird es nur dort noch einmal versucht. Vorhandene Benachrichtigungen gelten unverändert weiter.

## 1.1.2

- Das **Menü lässt sich ein- und ausklappen**, auf jeder Bildschirmgröße mit dem Knopf oben links. Auf Handy und Tablet
  schließt es sich nach der Auswahl von selbst, am PC merkt es sich den Zustand.

## 1.1.1

- Überall steht jetzt der **Name vorne und die Nummer dahinter**: Listen, Akte, Dialoge, Meldungen, Etiketten,
  Ausdrucke und Excel-Listen. Sortiert wird nach dem Namen.

## 1.1.0

- **Daten importieren** (Einstellungen): übernimmt Artikel aus einer Datei zum vorhandenen Bestand, mit Vorschau.
  Vorhandene Nummern bleiben unangetastet, vorher entsteht eine Sicherung.
- **Benachrichtigungen** (Einstellungen): je Handy festlegen, an welchen Tagen, um welche Uhrzeit und worüber
  Home Assistant eine Nachricht schickt. Neue Mängel auf Wunsch sofort.
- **Prüfabstände** zur Auswahl: vierteljährlich, halbjährlich, jährlich, alle 2, 3, 5, 6 oder 10 Jahre, oder frei in Monaten.

## 1.0.0

Erste Version: Schläuche und Geräte, Schlauchpflege, Prüffristen mit Prüfberichten und Checklisten,
Mängel, Fahrzeuge und Lager, Ausgabe an Personen, Verbrauchsmaterial, Fahrzeugkalender,
QR-Etiketten und Sensoren für Home Assistant.
