import fs from 'fs';
const load = (f) => new Function('AsyncStorage', fs.readFileSync(new URL('./modules/' + f, import.meta.url), 'utf8'))({});
let failed = 0;
const eq = (a, b, n) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(a)); };

// ArtistGrid (the old Trackers module, renamed)
const ag = load('artistgrid.js');
eq([ag.id, ag.name, ag.type], ['artistgrid', 'ArtistGrid', 'TRACKER'], 'artistgrid names itself');
eq(await ag.resolveLinks(['https://pillows.su/f/47bf0495be0f1af721cfb718834c48f3']), 'https://api.pillows.su/api/download/47bf0495be0f1af721cfb718834c48f3', 'artistgrid pillows');
eq(await ag.resolveLinks(['https://pixeldrain.com/u/AbC123']), 'https://fuck-unvaulted.artistgrid.cx/AbC123', 'artistgrid pixeldrain');
eq(await ag.resolveLinks(['https://youtu.be/abc', 'https://pixeldrain.com/d/Q1']), 'https://fuck-unvaulted.artistgrid.cx/Q1', 'artistgrid skips to next');

// Trackers (reads any spreadsheet)
const t = load('trackers.js');
const T = t._test;
eq([t.id, t.name, t.type], ['trackers', 'Trackers', 'TRACKER'], 'trackers names itself');
eq(t.hosts.includes('docs.google.com') && !t.hosts.some((h) => h.includes('artistgrid')), true, 'trackers needs no ArtistGrid server');

eq(T.source('https://docs.google.com/spreadsheets/d/1ivoRJskby8zykhH_szifY4a1HIQCTnVh6c2WfIfMbkM/edit#gid=81595546'),
   { kind: 'sheet', id: '1ivoRJskby8zykhH_szifY4a1HIQCTnVh6c2WfIfMbkM', gid: '81595546' }, 'sheet link with tab');
eq(T.source('1ivoRJskby8zykhH_szifY4a1HIQCTnVh6c2WfIfMbkM').kind, 'sheet', 'bare sheet id');
eq(T.source('https://docs.google.com/spreadsheets/d/e/2PACX-1vAbc_d-e/pubhtml').kind, 'published', 'published link');
eq(T.source('https://example.com/whatever'), null, 'a website is not read (it makes its own module)');
eq(T.csvAddress({ kind: 'sheet', id: 'ABC', gid: '5' }), 'https://docs.google.com/spreadsheets/d/ABC/gviz/tq?tqx=out:csv&gid=5', 'csv address');
eq(T.csvAddress({ kind: 'published', id: '2PACX-x', gid: null }), 'https://docs.google.com/spreadsheets/d/e/2PACX-x/pub?output=csv', 'published csv address');

eq(T.parseTable('a,"b ""q"", c","multi\nline"\n1,2,3'), [['a', 'b "q", c', 'multi\nline'], ['1', '2', '3']], 'csv quotes and line breaks');
eq(T.parseTable('a\tb\n1\t2'), [['a', 'b'], ['1', '2']], 'tsv');

eq(T.trackName('Room for the Ladies (feat. Lil Uzi Vert & Young Nudy) [V2]\n(prod. Pi\'erre)'),
   { raw: 'Room for the Ladies (feat. Lil Uzi Vert & Young Nudy) [V2]\n(prod. Pi\'erre)', title: 'Room for the Ladies [V2]', credits: ['Lil Uzi Vert', 'Young Nudy'] }, 'track name and features');

// Tracker-style sheet: banner line, header, era rows with stats, tracks with era column.
const csv = [
  'Welcome to the tracker,,,,,,',
  'Era,Name,Notes,Track Length,Leak Date,Quality,Link(s)',
  'Killing Me Softly,"0 OG File\n2 Snippet\n1 Unavailable",A project teased in 2011.,,,,',
  'Killing Me Softly,Room for the Ladies,Lost song.,N/A,"Jul 18, 2011",Not Available,https://x.com/a/status/1',
  'Killing Me Softly,Other Song (feat. Uzi),,2:31,,Lossless,"https://pillows.su/f/abc https://pixeldrain.com/u/Q1"',
  ',,,,,,',
  'Die Lit,Shoota,,3:00,,CD Quality,https://pillows.su/f/def',
].join('\n');
const tr = await t.readTracker({ text: csv, name: 'Test Tracker' });
eq(tr.name, 'Test Tracker', 'tracker name');
eq(tr.eras.map((e) => [e.name, e.tracks.length]), [['Killing Me Softly', 2], ['Die Lit', 1]], 'eras grouped');
eq(tr.eras[0].stats, { og_file: 0, snippet: 2, unavailable: 1 }, 'era stats');
eq(tr.eras[0].description, 'A project teased in 2011.', 'era description');
eq(tr.eras[0].tracks[1].links.map((l) => l.url), ['https://pillows.su/f/abc', 'https://pixeldrain.com/u/Q1'], 'several links in one cell');
eq([tr.eras[0].tracks[0].leak_date, tr.eras[0].tracks[0].quality, tr.eras[0].tracks[1].track_length], ['Jul 18, 2011', 'Not Available', '2:31'], 'columns by header');

// Sheet with no era column: a lone cell starts a section.
const plain = 'Title,Length,Download\nAlbum One,,\nSong A,1:00,https://example.com/a.mp3\nAlbum Two,,\nSong B,2:00,\n';
const p = await t.readTracker({ text: plain, name: 'Plain' });
eq(p.eras.map((e) => [e.name, e.tracks.map((x) => x.name.title)]), [['Album One', ['Song A']], ['Album Two', ['Song B']]], 'sections without an era column');

let threw = null;
try { await t.readTracker({ text: 'just,some\nwords,here' }); } catch (e) { threw = e.message; }
eq(threw, 'No header row with a name or title column was found.', 'a sheet with no name column says so');

eq(await t.resolveLinks(['https://pillowcase.su/f/abc123']), 'https://api.pillows.su/api/download/abc123', 'pillows');
eq(await t.resolveLinks(['https://pixeldrain.com/u/AbC123']), 'https://pixeldrain.com/api/file/AbC123', 'pixeldrain without a proxy');
eq(await t.resolveLinks(['https://drive.google.com/file/d/XYZ_-1/view']), 'https://drive.usercontent.google.com/download?id=XYZ_-1&export=download', 'drive without a proxy');
eq(await t.resolveLinks(['https://soundcloud.com/a/b?x=1']), 'https://sc.monochrome.tf/_/restream/a/b', 'soundcloud');
eq(await t.resolveLinks(['https://youtu.be/abc', 'https://files.example.com/song.flac']), 'https://files.example.com/song.flac', 'direct audio file');
eq(await t.resolveLinks(['https://youtu.be/abc']), null, 'youtube is not played');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
