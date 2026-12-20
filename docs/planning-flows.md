# Planungs-Abläufe: Tag abschließen, Tagescheck, Woche planen

Stand: 2026-12-19, Ergebnis der Grilling-Session. Umgesetzt in der Web-App.

## Begriffe (alles nativ in Taskwarrior)

| Begriff | Definition |
|---|---|
| Plan-Datum | `scheduled` (Einstellung „Plan by“) |
| Top 3 von Tag X | `+next` **und** `scheduled` am Tag X. Höchstens 3 pro Tag; die Web-App lässt keinen 4. zu (per CLI weiterhin möglich) |
| +next-Verstoß | `+next` ohne `scheduled`, mit `scheduled` vor heute oder mehr als 3 am selben Tag |
| Überfällig | pending, nicht wartend, `scheduled` vor heute |
| Tag geplant | nichts überfällig **und** mindestens ein Top-3-Task heute; wird abgeleitet, kein gespeicherter Zustand |
| Someday | `wait:someday`, dazu `scheduled:` und `-next` |
| Aufgetaucht | pending, `wait` in den letzten 7 Tagen abgelaufen |
| Dauer-Verschieber | `postponed` ≥ 5 (UDA, gepflegt von `hooks/on-modify-postponed.py`) |

`+next` hebt die Urgency (Koeffizient 15). Top-3-Tasks stehen deshalb in nach Urgency sortierten Listen von selbst oben.

## Karte (gemeinsam für alle Abläufe)

Ein Task pro Karte mit großen Buttons, die am Handy mit einer Hand bedienbar sind:

**Heute · Morgen · Datum… · Someday · Fertig · Löschen · Überspringen**

- **Überspringen** ändert nichts: Der Task bleibt überfällig, und der Hinweis bleibt stehen.
- **Bei einem `+next`-Task**, der auf einen anderen Tag wandert, fragt der Ablauf „Top 3 behalten?“. Hat der Zieltag schon 3, fällt `+next` weg, und die Karte sagt das.
- **Ab `postponed` ≥ 5** zeigt die Karte ein Badge „5× verschoben“ und bietet zusätzlich **Zerlegen** an. Zerlegen öffnet den Add-Dialog mit vorbelegtem Projekt und Tags; der alte Task kann danach gelöscht werden.
- Jede Aktion ist ein eigener Taskwarrior-Befehl und lässt sich über den bestehenden Undo-Toast zurücknehmen.

## Abläufe

Alle Abläufe laufen **im Planner**: Ein Schritt-Panel über den Tagesspalten zeigt den Fortschritt („Schritt 2/3“) und eine Karte oder Liste pro Schritt. Der Unplanned-Backlog darunter bietet die Aktionen des Schritts an. Leere Schritte werden übersprungen. Jeder Ablauf lässt sich einzeln starten und jederzeit abbrechen. Wer den Planner verlässt, beendet den Ablauf. Danach gelten wieder der vorherige Zeitraum und die vorherige Sortierung.

Der Backlog ist der gemeinsame Ort zum Finden:

- Der Filter ist ein Taskwarrior-Filter wie bei der Suche, mit Autovervollständigung.
- „Projects“ öffnet einen Projektbaum, ein Klick filtert auf das Projekt.
- „By project“ gruppiert in einklappbare Projekte.
- Der Filter bleibt stehen, wenn ein Task eingeplant wird.

Der Stern auf einer Planner-Karte setzt oder entfernt `+next` für den Plantag (hartes Limit 3), die Tagesköpfe zeigen „★ 2/3“.

### Tag abschließen (abends)

1. **Erledigt heute**: Liste der heute erledigten Tasks, Top 3 markiert.
2. **Offen heute**: Unerledigte Tasks von heute als Karten. Top-3-Tasks werden wie alle anderen behandelt.
3. **Top 3 für morgen**: Aus den für morgen geplanten Tasks bis zu 3 als `+next` wählen, mit Zähler „2/3“. Weitere Tasks lassen sich aus dem Backlog („Plan tomorrow“) für morgen einplanen.

### Tagescheck (morgens, nur als Fallback)

Wird nur gebraucht, wenn der Tag noch nicht geplant ist, also der Abend ausgefallen ist.

1. **Überfällig** als Karten.
2. **+next aufräumen**: Verstöße einem Tag zuordnen oder `+next` entfernen. Beim ersten Lauf trifft das die 7 bestehenden `+next`-Tasks.
3. **Top 3 für heute**: wählen, falls keine gesetzt sind, sonst nur bestätigen.

### Woche planen (Desktop)

1. **Überfällig** als Karten.
2. **Someday + Aufgetauchte** sichten: zurückholen (einen Tag zuordnen), liegen lassen oder löschen.
3. **Verteilen**: Der Planner zeigt die kommende Woche, der Backlog ist nach Projekt gruppiert. Jede Backlog-Karte hat:
   - Tag-Buttons mit Zähler pro Tag und Warnung über „Tasks per day“
   - „Today“, wenn vor der Woche geplant wird (z. B. sonntags)
   - „Someday“
   - „Keep“: bewusst ungeplant lassen, nur für diesen Lauf ausgeblendet

   Erledigen geht über die Checkbox der Karte, Einplanen auch per Drag and Drop.
4. **Dauer-Verschieber** (`postponed` ≥ 5): zerlegen, Someday, löschen oder bewusst behalten.

Am Ende merkt sich die App serverseitig, dass die kommende Woche geplant ist (ISO-Wochenschlüssel).

## Hinweise (Banner, keine Push-Nachrichten, nur beim Öffnen der App)

Es wird immer nur ein Banner gezeigt, und zwar das erste, das zutrifft:

1. **Woche planen**: ab dem eingestellten Wochentag (Standard Sonntag), bis die kommende Woche als geplant gemerkt ist.
2. **Tag abschließen**: ab der eingestellten Uhrzeit (Standard 17:00), solange morgen keine Top 3 hat.
3. **Tag noch nicht geplant**: wenn der Tag nicht geplant ist.

Dazu startet das Menü **Planning** in der Toolbar von Planner und Kalender jeden der drei Abläufe.

## Neue Settings und Zustand

- `plan_evening_time` (Standard `17:00`) und `plan_week_day` (Standard `sunday`)
- serverseitiger Zustand `plan_week_done` mit dem ISO-Wochenschlüssel der zuletzt geplanten Woche

## Technik

- `public/js/lib/planning-flows.js`: reine Regeln (Top 3, Verstöße, Tag geplant, Schritte, Hinweis, ISO-Wochen), getestet in `tests/ui/planning-flows-lib.test.js`.
- `public/js/features/planning-flows.js` + `<planning-flow-card>`: Schritt-Panel im Planner, Banner, Planning-Menü (`planningMenuOptions`, `<dropdown-menu>`), Top-3-Stern auf `<planner-task-card>` (Slot für die Aktionen des Schritts auf Backlog-Karten). Backlog-Filter, Gruppen und Projektbaum (`<backlog-project-node>`) in `public/js/features/planner.js`. UI-Tests in `tests/ui/planning-flows.test.js`.
- Daten: `status:pending`, `+WAITING` und `status:completed end.after:today`, neu geladen nach jeder Änderung (`refreshCurrentPanel`).
- Änderungen laufen als einzelne `task <uuid> mod …` mit `rc.recurrence.confirmation=no` (nur diese Instanz) und lassen sich per Undo-Toast zurücknehmen.
- „Später“ im Banner gilt für den Tag und wird im Browser gemerkt (localStorage).

## Bewusst nicht enthalten

- `estimate` und Zeitbudgets, weil sie nicht gepflegt werden
- Tastaturkürzel
- ein Triage-Modus in schedule (TUI): kommt erst, wenn die Web-Abläufe sitzen
