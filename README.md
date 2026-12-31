# 4D construction animation planner

A browser application that links a 3D construction site to a clickable schedule. Click any point on a task bar and the site stops at that exact project time. You see what is built, who is working, which machines and tools are assigned, and what is holding up the next operation.

The opening project is fictional: a 12-storey tower in Phnom Penh with one basement, two road sections and two storm-drain sections (455 activities).

## Run it

Requires Node.js 20 or later and a current version of Chrome, Edge, Firefox or Safari.

```sh
npm ci
npm start          # builds, then serves http://localhost:4173
```

`dist/index.html` also opens straight from disk. The IFC reader needs the local server because it loads a separate file.

```sh
npm test                 # engine, imports and the five acceptance fixtures
npm run test:browser     # clicks through the fixtures in Chrome (set CHROME to its path if needed)
npm run samples          # rewrites the files in samples/
```

## The six views

| View | What you do there |
| --- | --- |
| Requirements | Enter scope, building, road and utility sections, calendars, trades, machines and rates. Generate a draft, review its assumptions and approve the baseline. |
| Schedule & Site | Play, pause, scrub and step the 3D site with the Gantt. Switch between Planned, Reported and Forecast. |
| Activity Mapping | Link objects to activities, accept suggested matches, edit concept geometry or import an IFC model. |
| Constraints | See holds, double bookings, blocked routes, deliveries, utility falls, closures and weather. |
| Progress & Releases | Record starts, quantities, inspections and photos. Sign work-zone releases. |
| Scenarios | Test a delay, a failed inspection, a held release or another crane, and see the knock-on effect. |

On a phone, Schedule & Site splits into linked Site, Schedule and Activity tabs. Shortcuts: Space plays or pauses, left and right step one shift, and up and down choose an activity when the schedule has focus.

## Schedule files

| Source | Read as | Limits |
| --- | --- | --- |
| Primavera P6 | XER; XML (APIBusinessObjects) | First project in the file. Costs, activity codes and UDFs are listed, not used. |
| Microsoft Project | XML (MSPDI) | A custom field named "Activity ID" is the stable ID, otherwise the unique ID. Percentage lags read as zero. |
| CSV, XLSX | Mapped columns with a preview | First worksheet. Templates download from the Import dialog. |
| Asta Powerproject, ProjectLibre, Bentley SYNCHRO | Their Microsoft Project XML or P6 XML export | Native files are not read. |

The importers are tested on the files in `samples/`, which this repository generates. They have not been checked against exports from each vendor's own software, so compare the preview with the source the first time you use a new one.

## How it is built

```
src/engine   time zones and calendars, critical path, site state, constraints, scenarios, generator, project store
src/io       XER, P6 XML, Microsoft Project XML, CSV/XLSX and IFC readers
src/ui       three.js scene, canvas Gantt, views, exports
test         engine tests, and browser/ for the click-through tests
```

- `engine/state.js` works out the site as a pure function of the project, the viewing mode and the instant. Seeking to a time from either direction gives the same scene.
- The engine has no knowledge of the interface or the renderer.
- Every accepted import or plan edit is a revision. Reports are only ever appended, each with the time it happened and the time it was recorded.
- Concept objects are drawn as instanced meshes, small services drop out at distance, and only visible Gantt rows are drawn.

## Limits to know about

- Projects are saved in one browser (IndexedDB). There is no shared server, so use the project file or the portable page to pass work on.
- Roles control what each person can do in the interface. They are not a login and do not prove who signed a release.
- Production rates, durations, temporary works and sequences in a generated draft are placeholders for a planner to confirm. This is not an engineering design.
- Positions of people and machines are indicative. Quantities are metric, and the generator covers reinforced-concrete frames.
- Drawings are stored as sources and are not read for geometry. Method statements are scanned for curing times, outputs, closures and start dates, and each suggestion quotes its sentence.
- Revision history keeps the first and the latest 24 revisions.
