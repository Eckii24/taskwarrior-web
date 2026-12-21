# Monatskalender

Spezifikation aus der Grilling-Session vom 2026-12-20. Umgesetzt.

## Ort

- Der Monat ist der Modus **Month** des Planners (Umschalter **Week | Month** in der Toolbar), kein eigener Eintrag in der Seitenleiste. Der Eintrag „Planner“ öffnet den zuletzt benutzten Modus (localStorage `taskwarrior-web.planner-mode`).
- Wird der Planner unter Settings → Sidebar ausgeblendet (`nav_planner`), verschwindet auch der Monat.
- Intern bleibt er ein eigener View-Typ (`calendar`) mit eigener URL.
- Die Toolbar ist die des Planners: Titel, Week | Month, Blättern, rechts das Menü **Planning** (startet einen Planungsablauf im Week-Modus), darunter die Chips.
- Die URL merkt sich den Monat (`?viewType=calendar&month=2026-12`).

## Monat

- Die Woche beginnt am Montag.
- Pfeile blättern zum vorigen und nächsten Monat, „Today“ springt zurück.
- Eine Tageszelle zeigt:
  - oben farbige Zähler pro angezeigtem Typ
  - darunter die ersten 3 Einträge als kurze Zeilen in der Farbe ihres Typs, dann „+N more“
- Am Handy zeigt die Zelle nur die Zähler.
- Ein Klick auf einen Tag öffnet seine vollständige Liste: am Desktop als Overlay am rechten Rand, das den Monat nicht verschiebt (Esc oder × schließt es; beim Ziehen wird es blass und lässt Drops auf die Tage darunter durch), am Handy unter dem Monat.
- Ein Klick auf einen Eintrag öffnet den Task.

## Typen („Show“, Mehrfachauswahl)

| Typ | Datum | Farbe |
| --- | --- | --- |
| Scheduled | `scheduled` | Mauve |
| Due | `due` | Rot |
| Wait | `wait` | Blau |
| Recurring | berechnete Vorschau | Türkis, gestrichelt, kursiv |
| Completed | `end` | Grün, durchgestrichen |

- Standard: Scheduled, Due, Wait.
- Die Chips im Kopf dienen zugleich als Legende.
- Die Auswahl ist eine App-Einstellung (`calendar_show`) und gilt auf allen Geräten.
- Ein Task erscheint an jedem Tag, an dem eines seiner angezeigten Daten liegt, also z. B. am Montag als Scheduled und am Freitag als Due.
- Liegen mehrere Daten auf demselben Tag, erscheint er dort nur einmal und zählt einmal, als der erste Typ in der Reihenfolge Due, Scheduled, Wait. Das Tagespanel zeigt alle seine Typen als Badges.

## Verschieben („Move sets“, Mehrfachauswahl)

- Ein Task lässt sich aus dem Monat oder dem Unplanned-Backlog auf einen Tag oder ins offene Tagespanel ziehen. Beim Ziehen aus dem Tagespanel werden die Tage dahinter erreichbar.
- Das setzt jedes Datum, das unter „Move sets“ gewählt ist (`scheduled`, `due`, `wait`), auf diesen Tag.
- Standard ist nur `scheduled`. Die Auswahl ist ebenfalls eine App-Einstellung (`calendar_move`).
- Ist nichts gewählt, weist ein Hinweis darauf hin.
- Erledigte Tasks und Vorschauen lassen sich nicht ziehen.
- Unter dem Kalender steht derselbe Unplanned-Backlog wie im Planner: Taskwarrior-Filter, Projektbaum, Gruppen. Eine Karte zurück in den Backlog zu ziehen entfernt das Plandatum.

## Wiederholungs-Vorschau

Die Vorschau zeigt nur Termine ab heute, read-only. Ein Klick öffnet das Template bzw. den Iter-Task.

- **recur** (Template mit `status:recurring`): Ab `due` des Templates werden die Termine nach der zuletzt erzeugten Instanz berechnet, bis `until`.
- **iter** (Taskwarrior 3.6, `status:iterative`, siehe task-iterative(5)): Ab dem Datum, das vorrückt (`due` vor `scheduled` vor `wait`), werden die folgenden Termine berechnet. Ein `COUNT` bzw. „three times“ endet bei `iter_count`.
  - Bei `chained` ist die Vorschau eine Annahme: Sie geht davon aus, dass der Task pünktlich erledigt wird.
- Verstandene Intervalle:
  - Taskwarrior-Dauern (`weekly`, `3wk`, `2mo`, `weekdays`, …)
  - ISO-Dauern (`P2W`)
  - RRULE (`FREQ`, `INTERVAL`, `BYDAY`, auch `3FR`/`-1FR`, `BYMONTHDAY`, `COUNT`, `UNTIL`)
  - die gängigen englischen Formen („every monday and thursday“, „every other week“, „monthly on the 15th“, „monthly on the third friday“, „every last friday of the month“, „… N times“)
- Andere Formen, z. B. „every year on the last monday of may“, bekommen keine Vorschau.

## Technik

- Reine Logik:
  - `public/js/lib/calendar.js`: Raster und Einträge pro Tag
  - `public/js/lib/recurrence.js`: Intervalle und Vorschau
  - Tests in `tests/ui/recurrence-lib.test.js`, UI-Tests in `tests/ui/calendar.test.js`
- `public/js/features/calendar.js`: Laden, Chips, Drop. Es werden geladen:
  - die Planner-Basis (`+PENDING`) und `+WAITING`
  - `status:recurring`, wenn Recurring angezeigt wird
  - die erledigten Tasks des sichtbaren Zeitraums, wenn Completed angezeigt wird
- Der Backlog ist die gemeinsame Komponente `<planner-backlog>`.
