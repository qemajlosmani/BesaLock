import type { HelpTexts } from './topics.ts';

/** The signs are explained in parse.ts. Every topic has the same blocks as in English. */
export const de: HelpTexts = {
  start: `
    BesaLock bewahrt Passwörter, Karten und Notizen einer Firma auf. Alles wird auf deinem Gerät verschlüsselt, bevor es zum Server geht.
    ## Wenn du eingeladen wurdest
    1. Öffne den Link, den du bekommen hast.
    1. Wähle eine Passphrase. Mehrere Wörter ohne Zusammenhang sind gut, zusammen mindestens 12 Zeichen.
    1. Sichere dein Notfallblatt. Die Seite wird nur einmal gezeigt.
    1. Warte, bis ein Inhaber dich bestätigt. [[waiting.check]] zeigt, ob es schon so weit ist.
    ## Wenn du die erste Person bist
    1. Wähle [[welcome.create]].
    1. Gib den Namen deiner Firma und den [[form.server-code]] ein. Das Programm, das den Server betreibt, zeigt diesen Code beim Start.
    1. Wähle deine E-Mail-Adresse und eine Passphrase.
    1. Sichere dein Notfallblatt.
    ## Danach
    - Lege mit [[entries.new.short]] deinen ersten Eintrag an, oder bring alles aus einem anderen Programm mit: [[nav.settings]], [[nav.transfer]].
    - Füge die Browser-Erweiterung hinzu. Sie füllt deine Logins aus.
    - Auf dem Handy zeigt die Web-App weitere Bereiche unter [[nav.more]].
    ! Bisher hat keine Fachperson von außen BesaLock geprüft. Bis das geschehen ist, gehören keine echten Passwörter hinein.
  `,
  kit: `
    Das Notfallblatt ist eine Seite mit deiner E-Mail-Adresse, der Serveradresse, deinem [[form.setup-code]] und deinem [[form.recovery-key]]. Drucke es aus und bewahre es nicht beim Computer auf, zum Beispiel in einem Tresor.
    ! Wer das Notfallblatt hat, kann dein Konto ohne deine Passphrase öffnen.
    ## Wofür die Codes sind
    - Der [[form.setup-code]] fügt zusammen mit deiner Passphrase ein weiteres Gerät hinzu.
    - Der [[form.recovery-key]] ersetzt zusammen mit dem Einrichtungscode eine vergessene Passphrase.
    ## Du hast deine Passphrase vergessen
    1. Wähle auf der Sperrseite [[unlock.other]]. Auf einem neuen Gerät ist das nicht nötig.
    1. Wähle [[welcome.recover]].
    1. Gib beide Codes vom Notfallblatt ein und wähle eine neue Passphrase.
    Das Notfallblatt gilt danach weiter.
    ## Du hast das Notfallblatt verloren oder nie gesichert
    Solange du deine Passphrase kennst, erstelle ein neues:
    1. Öffne [[nav.settings]], [[nav.kit]].
    1. Gib deine Passphrase ein und wähle [[kit.new]]. Ein Passkey reicht nicht.
    1. Drucke die Seite und gib die letzten 4 Zeichen des Notfallschlüssels ein.
    Dein altes Blatt gilt bis zu diesem letzten Schritt. Danach funktioniert der alte Notfallschlüssel nicht mehr. Bricht dazwischen die Verbindung ab, sagt dir BesaLock, welches Blatt gilt. Behalte bis dahin beide.
    Dieselbe Seite zeigt, ob und wann ein Notfallblatt bestätigt wurde.
    ## Passphrase und Notfallblatt sind beide weg
    - Dann kann niemand dein Konto öffnen, auch nicht die Person, die den Server betreibt.
    - Ein Inhaber kann dich mit einer anderen E-Mail-Adresse neu einladen. So bekommst du die geteilten Tresore zurück. Was nur in deinem privaten Tresor lag, ist verloren.
    ## Jemand anderes könnte das Notfallblatt haben
    1. Erstelle ein neues Notfallblatt, wie oben beschrieben. Der alte Notfallschlüssel funktioniert dann nicht mehr.
    1. Suche unter [[nav.settings]], [[nav.devices]] nach einem Gerät, das du nicht kennst, und melde es ab.
    ! Der Einrichtungscode bleibt gleich, weil er deinen geheimen Schlüssel (Secret Key) enthält. Wer das alte Blatt und dazu eine alte Kopie der Server-Datenbank hat, könnte deine Tresore weiter öffnen.
    Ist das möglich, bitte einen Inhaber, dein Konto zu entfernen und dich mit einer anderen Adresse einzuladen. Nimm deine privaten Einträge vorher mit einem Export mit.
  `,
  entries: `
    Ein Eintrag ist ein Login, eine Notiz oder eine Karte. Er gehört zu einem Tresor, und alle in diesem Tresor können ihn sehen.
    ## Anlegen und ändern
    1. Wähle [[entries.new.short]], dann [[entry.type.login]], [[entry.type.note]] oder [[entry.type.card]].
    1. Fülle die Felder aus. [[entry.generate]] macht ein neues Passwort. Beginnst du mit der Website, schlägt BesaLock den Titel vor.
    1. Gib die Adresse der Website ein. Die Erweiterung füllt einen Login nur auf genau dieser Adresse aus.
    1. Wähle [[app.save]].
    Unter [[entry.section.more]] ist [[entry.field.add]] für alles Weitere, zum Beispiel eine Kundennummer. Mit [[entry.field.secret]] erscheint der Inhalt als Punkte.
    ## Finden
    - Die Suche beachtet Titel, Benutzernamen, Websites, Schlagwörter und Notizen. Passwörter und andere verdeckte Felder beachtet sie nie.
    - [[nav.favourites]] enthält die Einträge, die du mit dem Stern markiert hast. Nur du siehst deine Favoriten.
    ## Mehrere auf einmal
    Mit [[entries.select]] markierst du Einträge. Danach kannst du sie verschieben, löschen oder zu den Favoriten nehmen.
    ## Frühere Werte
    Änderst du ein Passwort oder eine Notiz, bleibt das alte unter [[entry.history]]. Wer den Eintrag bearbeiten darf, kann dort einen früheren Wert oder alle löschen. Sicherungen des Servers und ältere Exportdateien enthalten sie weiter.
    ## Einmalcodes
    Öffne [[entry.section.codes]] und trage den Schlüssel, den dir eine Website gibt, bei [[field.totp.key]] ein. Der Eintrag zeigt dann den aktuellen Code.
    ## Verschieben und löschen
    Hinter den drei Punkten neben [[entry.edit]] findest du [[entry.move]] und [[entry.delete]].
    ! Löschst du einen Eintrag, ist er für alle in diesem Tresor gelöscht.
  `,
  notes: `
    [[nav.notes]] enthält Texte wie einen Türcode oder eine Anleitung. Eine Notiz ist verschlüsselt wie ein Passwort und lässt sich über ihren Tresor teilen.
    1. Öffne [[nav.notes]] und wähle [[entries.new.short]].
    1. Gib einen Titel und den Text ein.
    1. Wähle den Tresor und dann [[app.save]].
    - Eine Notiz ist einfacher Text mit bis zu 100.000 Zeichen. Webadressen, die mit |https://| beginnen, kannst du anklicken.
    - [[note.hide]] schützt vor einem Blick über deine Schulter. Die Suche findet die Notiz dann nur über Titel und Schlagwörter. Es ist keine zusätzliche Verschlüsselung.
    - Frühere Texte bleiben unter [[entry.history]]. Ein Geheimnis, das du aus einer Notiz entfernst, steht dort noch, bis du es auch dort löschst.
    - Ändern zwei Personen dieselbe Notiz gleichzeitig, geht nichts verloren: Der spätere Text wird gezeigt, der andere steht unter [[entry.history]].
  `,
  vaults: `
    ## Der Unterschied
    - Ein Tresor bestimmt, wer etwas lesen kann. Jeder Tresor hat seine eigene Liste von Personen.
    - Eine Gruppe ordnet nur innerhalb eines Tresors, wie ein Ordner. Alle im Tresor sehen alle seine Gruppen.
    Nimm also einen Tresor für Personen, die dasselbe sehen sollen, und Gruppen für Themen.
    ## Tresore
    1. Öffne [[nav.people]].
    1. Gib in der Karte [[nav.new-vault]] einen Namen ein.
    1. Wähle eine Person und ihre Rechte, dann [[vault.add]].
    - [[vault.role.reader]]: sieht alles im Tresor, auch die Passwörter, und ändert nichts.
    - [[vault.role.editor]]: legt auch Einträge und Gruppen an, ändert und löscht sie.
    - [[vault.role.manager]]: bestimmt auch, wer im Tresor ist.
    Du beginnst mit einem Tresor, den nur du lesen kannst. Dort werden deine Favoriten gespeichert.
    ## Gruppen
    - Der Ordner mit dem Plus neben einem Tresor legt eine Gruppe an. Gruppen können in Gruppen liegen, bis zu 8 Ebenen tief.
    - Der Knopf neben einer Gruppe benennt sie um, verschiebt oder löscht sie. Mit der Maus kannst du Gruppen und Einträge auch ziehen.
    - [[group.subgroups]] bestimmt, ob eine Gruppe auch zeigt, was in ihren Untergruppen liegt.
    ## In einen anderen Tresor verschieben
    Öffne einen Eintrag und seine Schaltfläche mit den drei Punkten. [[entry.move]] und dann [[move.to-vault]] zeigt dir zuerst, wer den Eintrag danach lesen kann und wer nicht mehr.
    ! Wer ein Passwort lesen konnte, kennt es vielleicht noch. Ändere es, wenn die Person es nicht mehr benutzen soll.
  `,
  generator: `
    [[nav.generator]] macht Passwörter, die niemand errät. Du findest es unter [[nav.generator.short]], in jedem Eintrag beim Passwort und in der Erweiterung.
    - [[generator.characters]] ist die beste Wahl, wenn die Erweiterung oder das Kopieren dir das Tippen abnimmt.
    - [[generator.syllables]] macht Gruppen aus Silben, für ein Passwort, das du selbst tippen musst.
    - Lehnt eine Website ein Passwort ab, schalte [[generator.symbols]] aus oder mach es kürzer.
    - [[generator.again]] macht das nächste.
    Ein neues Passwort für eine Website musst du auch dort ändern. Das kann BesaLock nicht für dich tun.
  `,
  review: `
    ## Prüfen
    [[nav.review.short]] zeigt die Einträge, deren Passwort du ändern solltest, jeweils mit dem Grund.
    - [[security.weak]]: leicht zu erraten.
    - [[security.reused]]: Verliert eine Website es, sind auch die anderen offen.
    - [[security.leaked]]: aus einem Datenleck bekannt. Ändere diese zuerst.
    [[nav.security.short]] zeigt dasselbe in Zahlen. Notizen und Karten gehören nicht dazu. All das wird auf deinem Gerät ermittelt.
    ## Nach Datenlecks suchen
    Diese Prüfung ist aus, bis du [[leaks.on]] einschaltest, auf jedem Gerät neu. Sie fragt den Dienst Have I Been Pwned.
    - Gesendet werden die ersten fünf Zeichen eines SHA-1-Hashs von jedem Passwort. Etwa 2.000 bekannte Passwörter haben dieselben fünf Zeichen.
    - Der Dienst sieht auch deine IP-Adresse, die Uhrzeit und die Adresse dieser App.
    - Er bekommt nie ein Passwort, einen Benutzernamen oder einen Titel.
    „Nicht gefunden“ bedeutet nicht, dass ein Passwort stark ist.
    ## Ein Passwort ändern
    1. Wähle [[leaks.change]] im Eintrag. Die Website öffnet sich.
    1. Ändere das Passwort dort.
    1. Speichere das neue im Eintrag, oder lass es die Erweiterung aktualisieren.
  `,
  extension: `
    Die Erweiterung füllt Logins aus und bietet an, neue zu speichern. Sie läuft in Edge und Chrome auf einem Computer.
    ## Installieren
    1. Öffne |edge://extensions| oder |chrome://extensions| und schalte den Entwicklermodus ein.
    1. Lade die entpackte Erweiterung aus dem Ordner |dist/extension|. Hast du eine Zip-Datei bekommen, entpacke sie in einen Ordner, der bleibt, und wähle diesen.
    1. Hefte BesaLock an die Symbolleiste, damit du es siehst.
    ## Mit deinem Konto verbinden
    1. Öffne in der Web-App [[nav.settings]], [[settings.setup-code]] und wähle [[settings.setup-code.show]].
    1. Klicke auf das BesaLock-Symbol in der Symbolleiste und wähle [[welcome.device]]. Ein Tab öffnet sich.
    1. Gib dort den Code und deine Passphrase ein.
    1. Der Browser fragt, ob die Erweiterung deinen Server erreichen darf. Erlaube es.
    ## Benutzen
    - Öffne eine Login-Seite und klicke auf das Symbol in der Symbolleiste. BesaLock zeigt, was für diese Website gespeichert ist, und ein Klick füllt es aus.
    - Du kannst dort auch suchen und kopieren, und mit [[nav.generator]] ein Passwort machen.
    Klicke nach einem Update auf der Seite mit den Erweiterungen auf den Pfeil zum Neuladen bei BesaLock. Neu verbinden musst du sie nicht.
  `,
  fill: `
    ## Das Symbol einschalten
    1. Klicke in der Symbolleiste auf BesaLock und öffne oben [[nav.settings]].
    1. Schalte [[popup.icons.on]] ein.
    1. Der Browser fragt, ob BesaLock Daten auf allen Websites lesen und ändern darf. Das braucht es, um Login-Felder zu finden.
    ## Was das Symbol tut
    - Es erscheint in den Feldern für Benutzername und Passwort. Ein Klick füllt deinen Login aus. Bei mehreren Logins öffnet sich eine Liste.
    - Ein graues Symbol bedeutet, dass BesaLock gesperrt ist. Klicke darauf, um es zu entsperren.
    - Es sendet das Formular nie ab. Das tust immer du selbst.
    ## Logins speichern
    Meldest du dich mit etwas an, das noch nicht gespeichert ist, fragt BesaLock, ob es den Login speichern oder das Passwort aktualisieren soll. Ohne deine Antwort wird nichts gespeichert. [[offer.never]] beendet die Frage dort. Diese Websites findest du in den Einstellungen der Erweiterung und kannst [[offer.never.remove]] wählen.
    ## Warum erscheint kein Symbol?
    - Für genau diese Adresse ist kein Login gespeichert. |accounts.example.com| und |example.com| sind zwei Adressen. Das schützt dich vor gefälschten Websites. Im Menü der Erweiterung kannst du einem Login eine weitere Adresse derselben Website geben.
    - Das Symbol ist ausgeschaltet, ganz oder für diese Website.
    - Die Seite ist nicht verschlüsselt. BesaLock füllt nur auf |https|-Seiten und auf |localhost| aus.
    - Die Felder liegen in einem Rahmen, oder die Website versteckt sie in eigenen Bausteinen. Nimm dort das Menü der Erweiterung, oder kopiere das Passwort.
    - Die Seite war schon offen, als du die Erweiterung installiert oder aktualisiert hast. Lade sie neu.
  `,
  passkeys: `
    Mit einem Passkey entsperrst du die Web-App mit Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel.
    1. Öffne [[nav.settings]] und geh zu [[settings.passkeys]].
    1. Wähle [[settings.passkeys.add]], gib deine Passphrase ein und wähle es noch einmal.
    1. Folge deinem Browser. Danach bietet die Sperrseite auch [[unlock.passkey]] an.
    - Deine Passphrase funktioniert weiter, und ein neues Gerät braucht sie zusammen mit dem Einrichtungscode. Vergiss sie also nicht.
    - Browser und Gerät müssen eine Funktion namens PRF unterstützen. Tun sie es nicht, sagt BesaLock das und fügt nichts hinzu.
    - Ein Passkey gilt nur an der Adresse, an der du ihn gemacht hast, und nicht an einer IP-Adresse.
    - Die Erweiterung und die Befehlszeile entsperren nur mit der Passphrase.
    Verlierst du ein Gerät oder einen Sicherheitsschlüssel, entferne hier den Passkey dazu.
  `,
  devices: `
    ## Ein Gerät hinzufügen
    1. Öffne auf einem Gerät, das schon läuft, [[nav.settings]], [[settings.setup-code]] und wähle [[settings.setup-code.show]]. Der Code steht auch auf deinem Notfallblatt.
    1. Öffne auf dem neuen Gerät die Web-App und wähle [[welcome.device]].
    1. Gib den Code und deine Passphrase ein.
    ## Ein Gerät verloren
    1. Öffne [[nav.settings]], [[nav.devices]].
    1. Wähle daneben [[devices.sign-out]]. Es bekommt dann nichts Neues mehr vom Server.
    1. Was es schon geladen hatte, liegt verschlüsselt noch darauf. Könnte jemand deine Passphrase kennen, ändere deine wichtigsten Passwörter.
    ## Sperren
    - [[app.lock]] schließt sofort alles.
    - Die Web-App sperrt sich selbst, wenn du eine Weile nichts tust. Die Zeit stellst du unter [[settings.lock-after]] ein.
    - Die Erweiterung sperrt sich nach 10 Minuten ohne Maus und Tastatur, sofort, wenn der Computer gesperrt wird, und wenn du den Browser schließt.
    ## Ohne Verbindung
    In der Erweiterung und auf einer Seite, die schon offen ist, kannst du weiter entsperren und lesen. Zum Ändern braucht es den Server.
    [[activity.title]] auf derselben Seite zeigt, wer was in deinen Tresoren getan hat.
  `,
  install: `
    Du kannst BesaLock aus dem Browser installieren. Es hat dann ein eigenes Symbol und ein eigenes Fenster. Es bleibt die Web-App deines Servers, mit demselben Schutz: Sie sperrt sich von selbst, und auch das Schließen des Fensters sperrt sie.
    ## Am Computer mit Edge oder Chrome
    1. Öffne BesaLock im Browser.
    1. Öffne [[nav.settings]] und wähle [[install.title]]. Fehlt der Knopf, nimm das Symbol zum Installieren in der Adresszeile oder das Menü des Browsers.
    ## Auf einem Android-Handy mit Chrome
    1. Öffne BesaLock in Chrome.
    1. Öffne [[nav.settings]] und wähle [[install.title]], oder im Menü von Chrome „Zum Startbildschirm hinzufügen“.
    ## Auf einem iPhone oder iPad
    1. Öffne BesaLock in Safari.
    1. Wähle den Teilen-Knopf und dann „Zum Home-Bildschirm“. In BesaLock gibt es dafür keinen Knopf, weil Safari das nicht anbietet.
    ## Was dafür nötig ist
    - Ein Handy braucht einen Server, den es über HTTPS mit einer echten Domain erreicht. Der Weg dorthin ist die Docker-Einrichtung in der README. Ein BesaLock, das nur auf deinem Laptop läuft, lässt sich vom Handy nicht benutzen.
    - Auf deinem eigenen Computer funktioniert die App nur, solange \`node besalock.ts\` läuft. Sonst sagt dir das eine Seite.
    ## Im eigenen Fenster
    - Websites öffnen sich in deinem normalen Browser.
    - Schließe nach einem Update von BesaLock das Fenster und öffne es wieder.
    - Entfernen kannst du die App im Menü ihres Fensters. Deine Einträge bleiben auf dem Server.
  `,
  import: `
    1. Exportiere deine Passwörter im alten Programm, siehe unten.
    1. Öffne [[nav.settings]], [[nav.transfer]].
    1. Wähle den Tresor bei [[transfer.into]] und dann die Datei.
    1. BesaLock zeigt, wie viele Einträge es gefunden hat. Gespeichert ist noch nichts. Prüfe die Zahlen und starte den Import.
    ! Lösche die exportierte Datei danach, auch aus dem Papierkorb. Sie enthält alle deine Passwörter und ist nicht verschlüsselt.
    ## Die richtige Datei
    - KeePass: XML-Datei aus KeePass 2, oder CSV-Datei aus KeePassXC.
    - Bitwarden: JSON-Datei, ohne Verschlüsselung. Eine CSV-Datei geht auch.
    - 1Password: CSV-Datei.
    - Andere: eine CSV-Tabelle, deren erste Zeile die Spalten benennt, darunter eine für das Passwort.
    ## Gut zu wissen
    - Aus Ordnern werden Gruppen. Einträge, die schon im Tresor sind, werden ausgelassen. Ein zweiter Versuch legt also nichts doppelt an.
    - Anhänge und Passkeys werden nicht übernommen. Vergleiche die Zahlen, bevor du das alte Programm löschst.
    - Die Datei wird auf deinem Gerät gelesen. Der Server bekommt sie nie.
  `,
  export: `
    Der Export speichert alle Einträge, die du lesen kannst, in einer verschlüsselten Datei. Er hilft, wenn der Server weg ist oder du zu einem anderen umziehst.
    1. Öffne [[nav.settings]], [[nav.transfer]].
    1. Wähle bei [[transfer.export]] eine Passphrase für die Datei. Sie sollte so gut sein wie deine eigene.
    1. Wähle [[transfer.export.start]].
    - Ohne diese Passphrase kann niemand die Datei öffnen. BesaLock kennt sie nicht.
    - Importiere sie auf derselben Seite. BesaLock fragt nach der Passphrase und zeigt, was darin ist.
    - Die Datei enthält auch frühere Werte. Personen, Rechte und Favoriten enthält sie nicht.
  `,
  privacy: `
    ## Was der Server nie bekommt
    Titel, Websites, Benutzernamen, Passwörter, Notizen und Karten. Sie werden auf deinem Gerät verschlüsselt. Deine Passphrase und deine Schlüssel verlassen es nie in lesbarer Form.
    ## Was der Server sehen kann
    - E-Mail-Adressen, und wer mit welchen Rechten in welcher Firma und welchem Tresor ist
    - Wie viele Einträge es gibt und ungefähr wie groß sie sind
    - Wann etwas geändert wurde, IP-Adressen und die Namen deiner Geräte
    ## Wo die Grenzen liegen
    - Ein Programm, das deinen entsperrten Computer übernommen hat, kann lesen, was du lesen kannst.
    - Wer den Server betreibt, liefert auch die Web-App. Eine veränderte Web-App könnte deine Passphrase abgreifen. Die Erweiterung und die Befehlszeile haben diese Schwachstelle nicht.
    - Wer in einem Tresor war, hat seine Passwörter vielleicht kopiert.
    - Ein Server kann die neuesten Änderungen zurückhalten. BesaLock merkt, wenn etwas fehlt oder veraltet ist, das du schon gesehen hast, und warnt dich.
    ## Hat das jemand geprüft?
    ! Nein. Bisher hat keine Fachperson von außen den Entwurf und den Code von BesaLock geprüft. Es kann Fehler geben, die noch niemand bemerkt hat. Nimm keine echten Passwörter, bis die Prüfung fertig ist und ernste Funde behoben sind.
  `,
  keys: `
    ## In der Web-App
    - |/| springt in die Suche, überall wo Einträge stehen.
    - |Pfeil runter| geht von der Suche in die Liste. |Pfeil runter| und |Pfeil hoch| bewegen dich darin, und |Pfeil hoch| beim ersten Eintrag führt zurück zur Suche.
    - |Eingabe| öffnet den Eintrag.
    - |Strg+Eingabe| speichert einen Eintrag, während du ihn bearbeitest.
    - |Esc| verlässt das Formular und schließt Listen, Menüs und Fragen.
    - |Tab| erreicht jeden Knopf. Der erste führt an der Leiste vorbei zum Inhalt.
    ## In einer Auswahlliste
    - |Pfeil runter| öffnet sie. Tippe, um etwas zu suchen, und wähle mit |Eingabe|.
    ## In der Erweiterung
    Suche und Liste funktionieren genauso. In der Liste des Symbols wählen |Pfeil runter| und |Pfeil hoch| einen Login, |Eingabe| füllt ihn aus und |Esc| schließt sie.
  `,
  problems: `
    ## Die Passphrase wird nicht angenommen
    Achte auf die Feststelltaste und die Sprache der Tastatur. Das Auge im Feld zeigt, was du getippt hast. Hast du sie vergessen, nimm dein Notfallblatt.
    ## Keine Verbindung
    Du kannst lesen, aber nicht ändern. Frag die Person, die den Server betreibt, ob er läuft. BesaLock macht von selbst weiter, sobald der Server antwortet.
    ## „Zu viele Versuche“
    Warte eine Viertelstunde. Das schützt dein Konto vor dem Erraten.
    ## Deine Einladung funktioniert nicht
    Sie gilt 7 Tage und nur einmal. Bitte um eine neue.
    ## Eine Warnung zum Server
    BesaLock lehnt Daten ab, die verändert wurden, älter sind als das, was du gesehen hast, oder von niemandem genehmigt sind. Sag es der Person, die den Server betreibt. Nach der Rückkehr zu einer Sicherung ist das normal: Exportiere, was auf dem Server noch fehlt, wähle dann auf der Sperrseite [[unlock.other]] und füge das Gerät neu hinzu.
    ## Das Ausfüllen funktioniert nicht
    Siehe das Thema [[help.fill]].
    ## Ein Eintrag ist verschwunden
    Vielleicht hat ihn jemand gelöscht oder verschoben, oder du bist nicht mehr in seinem Tresor. [[nav.settings]], [[nav.devices]] zeigt, was geschehen ist.
  `,
  people: `
    Inhaber bestimmen, wer zur Firma gehört. Wer einen Tresor verwaltet, bestimmt, wer in diesem Tresor ist.
    ## Jemanden einladen
    1. Öffne [[nav.people]], gib die E-Mail-Adresse ein und wähle [[people.invite]].
    1. Schicke den Link selbst, zum Beispiel als Handynachricht. BesaLock verschickt keine E-Mails. Der Link gilt 7 Tage.
    1. Hat die Person angenommen, erscheint etwas unter [[nav.notifications]]. Wähle [[people.confirm]].
    1. Vergleicht am Telefon den [[people.code]]. Seht ihr beide denselben, hat niemand die Schlüssel vertauscht.
    1. Füge die Person den Tresoren hinzu, die sie braucht.
    ## Rollen in der Firma
    - [[people.role.member]]: benutzt die Tresore, denen die Person hinzugefügt wurde, und kann Tresore anlegen.
    - [[people.role.owner]]: lädt auch Personen ein, bestätigt und entfernt sie und ändert den Namen der Firma.
    Habt mindestens zwei Inhaber. Ein Inhaber sieht keine Tresore, denen er nicht hinzugefügt wurde.
    ## Jemanden entfernen
    1. Wähle bei der Person [[people.revoke]].
    1. Jeder Tresor, in dem die Person war, bekommt einen neuen Schlüssel. Bei Tresoren, die du nicht verwaltest, geschieht das, sobald dort jemand mit diesem Recht BesaLock entsperrt.
    1. Ändere die Passwörter, die die Person kannte. BesaLock kann nicht zurückholen, was jemand gelesen hat.
    ! Verwaltet die Person als Einzige einen deiner Tresore, lehnt BesaLock ab. Lass ihn zuerst jemand anderen verwalten. Was nur im privaten Tresor der Person liegt, ist für die Firma verloren.
  `,
  run: `
    Das ist für die Person, die BesaLock betreibt. Alle Befehle gehören in ein Terminal im Ordner von BesaLock.
    ## Starten und beenden
    $ node besalock.ts
    - Die Web-App ist dann unter |http://localhost:8686|. Das Fenster muss offen bleiben. Strg+C beendet BesaLock.
    - In Visual Studio Code tut Strg+Umschalt+B dasselbe.
    - Nur dieser Computer erreicht es. Für ein Team siehe das Thema [[help.team]].
    ## Aktualisieren
    1. Mach eine Sicherung.
    1. Hole den neuen Quellcode in den Ordner.
    1. Baue die neue Version. Sie liegt neben der laufenden.
    1. Beende BesaLock mit Strg+C und starte es neu.
    1. Lade die Erweiterung und die offenen Seiten neu.
    $ node besalock.ts backup
    $ node besalock.ts update
    ## Es startet nicht
    - |Port 8686 is taken|: BesaLock läuft wahrscheinlich in einem anderen Fenster.
    - |written by a newer server|: Die Daten gehören zu einer neueren Version. Starte diese.
    - |THE BACKUP FAILED|: Lies den Grund dahinter. Meist ist die Festplatte voll.
    Die Daten liegen im Ordner |BesaLock| in deinem Benutzerordner, nicht beim Programm. Kein Befehl löscht sie.
  `,
  backup: `
    BesaLock macht jeden Tag eine Sicherung, prüft, ob sie lesbar ist, und behält die neuesten 14. Sie liegen in |BesaLock/backups| im Benutzerordner der Person, die es betreibt.
    ! Sie liegen auf derselben Festplatte wie die Daten. Kopiere sie regelmäßig auf ein anderes Gerät.
    Einträge bleiben in einer Sicherung verschlüsselt. Eine Sicherung ersetzt also keine verlorene Passphrase und kein verlorenes Notfallblatt.
    ## Jetzt eine machen, und alle zeigen
    $ node besalock.ts backup
    $ node besalock.ts backups
    ## Zu einer Sicherung zurückkehren
    1. Hat ein Gerät noch neuere Einträge, exportiere sie dort zuerst.
    1. Beende BesaLock mit Strg+C.
    1. Führe den Befehl mit dem Namen der Datei aus der Liste aus.
    1. Starte BesaLock wieder.
    $ node besalock.ts restore <file>
    Die jetzigen Daten bleiben als |before-restore-<time>.db| erhalten. Eine beschädigte Datei ändert nichts.
    ## Danach
    - Geräte, die neuere Daten gesehen haben, warnen und lehnen den älteren Stand ab. Wähle dort [[unlock.other]] und füge das Gerät neu hinzu.
    - Personen, Geräte und Passkeys, die nach der Sicherung entfernt wurden, sind wieder da. Entferne sie noch einmal.
  `,
  team: `
    Für ein Team läuft BesaLock in Docker auf einem Server. Du brauchst Docker mit Compose, eine Domain, die auf den Server zeigt, und die offenen Ports 80 und 443.
    1. Baue das Programm und kopiere den Ordner |dist/besalock-<version>| auf den Server.
    1. Setze deine Domain und starte es dort.
    1. Lies im Protokoll den [[form.server-code]], öffne deine Domain und wähle [[welcome.create]].
    $ export BESALOCK_DOMAIN=vault.example.com
    $ docker compose -f deploy/compose.yaml up -d --build
    $ docker compose -f deploy/compose.yaml logs server
    Das Zertifikat für die verschlüsselte Verbindung wird automatisch geholt. Der Server selbst hat keinen Weg ins Internet.
    ## Sicherungen
    $ docker compose -f deploy/compose.yaml exec server node server.mjs backup
    $ docker compose -f deploy/compose.yaml cp server:/backups ./besalock-backups
    Kopiere sie auf einen anderen Rechner, und sieh ab und zu im Protokoll nach |THE BACKUP FAILED|.
    ## Zu einer Sicherung zurückkehren
    $ docker compose -f deploy/compose.yaml stop server
    $ docker compose -f deploy/compose.yaml run --rm --no-deps server node server.mjs restore /backups/<file>
    $ docker compose -f deploy/compose.yaml start server
    ! Lösche nie die Docker-Volumes |data| und |backups|. Die Daten liegen nur dort.
  `,
  sign: `
    Mit einer Signatur lehnen Browser nach dem ersten Besuch eine veränderte oder ältere Web-App ab. Sie ist freiwillig. Solange niemand einen Schlüssel gemacht hat, sind Versionen nicht signiert.
    ## Einmal
    Mach den Schlüssel auf einem Computer, dem du vertraust, auf einem leeren USB-Stick.
    $ node release/sign.ts --new-key E:\\besalock-release.key
    ! Der geheime Schlüssel gehört nur auf den Stick, mit einer zweiten Kopie an einem anderen sicheren Ort. Nie auf den Server.
    ## Für jede Version
    1. Baue sie.
    1. Signiere sie.
    1. Prüfe von außen, was der Server ausliefert.
    $ node release/build.ts
    $ node release/sign.ts dist/besalock-<version> E:\\besalock-release.key
    $ node dist/besalock-<version>/cli/besalock.mjs verify <address>
    ## Das solltest du vorher wissen
    - Browser, die eine signierte Version gesehen haben, nehmen danach nur noch signierte an. Es gibt keinen Weg zurück.
    - Geht der Schlüssel verloren, müssen alle die Websitedaten löschen und ihr Gerät neu hinzufügen.
    - Wer den Server ganz beherrscht, kann sie trotzdem umgehen. Die Erweiterung und die Befehlszeile sind sicherer.
  `,
};
