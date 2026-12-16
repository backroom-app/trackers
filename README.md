# trackers

Two TRACKER modules for Backroom.

| Module | File | What it does |
|---|---|---|
| **Trackers** | `modules/trackers.js` | Reads any tracker spreadsheet itself: a Google Sheets link (or sheet id), or CSV / TSV text the app hands over. No tracker service in between. |
| **ArtistGrid** | `modules/artistgrid.js` | ArtistGrid's artist list, its tracker API and artist images (this was the old Trackers module). |

Raw URLs:
- https://raw.githubusercontent.com/backroom-app/trackers/main/modules/trackers.js
- https://raw.githubusercontent.com/backroom-app/trackers/main/modules/artistgrid.js

## How Trackers reads a sheet

- "Publish to the web" links are not read: Google answers them from servers whose names change, and a module reaches only the exact servers it lists.
- Google Sheets are read from Google's own CSV output (`gviz/tq?tqx=out:csv`), one tab at a time (the link's `gid`, else the first tab). A sheet whose owner keeps it private or has turned off downloads is not read; the module says so.
- The header row is the first of the top 25 rows with a name/title column. Other columns are found by their header: Era, Notes, Length, Available Length, File/Recording Date, Leak/Surface Date, Type, Quality, OG Filename, and every Link/URL/Download column.
- Eras come from the Era column. A row whose name cell is stats (`2 OG File`, `5 Snippet`...) or that has an era and no name is the era's header row: its stats and notes become the era's stats and description. With no Era column, a row with one filled cell starts a new section.
- `resolveLinks` plays pillows.su, Pixeldrain, Google Drive, imgur.gg, juicewrldapi.com, SoundCloud and direct audio files, with no ArtistGrid proxy.

## Your tracker site

Sites are not built into these modules. A tracker website makes its own TRACKER module with the same exports, and users add it in Settings › Modules:

```js
return {
    id: 'mytracker', name: 'My Tracker', version: '1.0.0', type: 'TRACKER',
    hosts: ['mytracker.net'],                 // every server the module talks to
    readTracker: async function (input) { /* -> { name, tabs, eras: [{ name, tracks: [{ name: { raw, title, credits }, links: [{ url }] }] }] } */ },
    resolveLinks: async function (urls) { /* -> a playable https URL, or null */ },
};
```

`readTracker` returns the same JSON as ArtistGrid's tracker API (snake_case keys: `track_length`, `leak_date`, `available_length`...).

## Test

```bash
node test.mjs     # offline
```
