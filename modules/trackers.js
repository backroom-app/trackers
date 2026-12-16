/* @8spine-meta
 * type: TRACKER
 * category: modules
 */

// Trackers: reads any music tracker spreadsheet itself, with no tracker service in between.
//
// - A Google Sheets link (or a bare sheet id, or a "Publish to the web" link) is read from
//   Google's own CSV output, one tab at a time. Sheets whose owner keeps them private or has
//   turned off downloads are not read.
// - CSV or TSV text the app hands over (a file the user picked or pasted) is read the same way.
// - A tracker website is not read here: it makes its own TRACKER module with the same
//   exports (readTracker, resolveLinks; see README.md), and users add that module.
//
// The columns are found by their headers (Era, Name, Notes, Length, dates, Type, Quality,
// Links...), so any layout works as long as the sheet has a header row with a name/title column.

const GOOGLE = 'docs.google.com';

function match(s, re) { const m = re.exec(s); return m ? m[1] : null; }

function clean(s) { return String(s == null ? '' : s).replace(/\r/g, '').trim(); }

async function get(url, ms) {
    try {
        const res = await Promise.race([fetch(url), new Promise(function (r) { setTimeout(function () { r(null); }, ms || 15000); })]);
        if (!res) return { status: 0, text: null };
        return { status: res.status, text: await res.text() };
    } catch (e) { return { status: 0, text: null }; }
}

// ---------- Where a tracker comes from ----------

// Text -> { kind: 'sheet' | 'published', id, gid }
function source(input) {
    const text = clean(typeof input === 'object' && input ? (input.source || input.url || input.sheetId) : input);
    const given = typeof input === 'object' && input && input.gid != null ? clean(input.gid) : '';
    const gid = given || match(text, /[#?&]gid=(\d+)/) || null;
    let id = match(text, /\/spreadsheets\/d\/e\/(2PACX-[\w-]+)/);
    if (id) return { kind: 'published', id: id, gid: gid };
    id = match(text, /\/spreadsheets(?:\/u\/\d+)?\/d\/([\w-]{20,})/);
    if (id) return { kind: 'sheet', id: id, gid: gid };
    if (/^2PACX-[\w-]+$/.test(text)) return { kind: 'published', id: text, gid: gid };
    if (/^[\w-]{20,}$/.test(text)) return { kind: 'sheet', id: text, gid: gid };
    return null;
}

function csvAddress(src) {
    const tab = src.gid ? '&gid=' + encodeURIComponent(src.gid) : '';
    if (src.kind === 'published') return 'https://' + GOOGLE + '/spreadsheets/d/e/' + src.id + '/pub?output=csv' + tab;
    return 'https://' + GOOGLE + '/spreadsheets/d/' + src.id + '/gviz/tq?tqx=out:csv' + tab;
}

// ---------- CSV / TSV ----------

function parseTable(text) {
    text = String(text || '').replace(/^﻿/, '');
    const firstLine = text.split('\n')[0] || '';
    const sep = (firstLine.split('\t').length > firstLine.split(',').length) ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"') {
                if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
            } else cell += c;
        } else if (c === '"' && cell === '') quoted = true;
        else if (c === sep) { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.map(function (r) { return r.map(clean); });
}

// ---------- Columns ----------

const COLUMNS = [
    ['era', /^(era|album|project|era name)$/],
    ['available_length', /available/],
    ['track_length', /length|duration|runtime|time$/],
    ['file_date', /file date|recording date|recorded|record date|made/],
    ['leak_date', /leak|surface|release date|released|date/],
    ['links', /link|url|download|source/],
    ['og_filename', /og file ?name|filename|file name/],
    ['quality', /quality/],
    ['type', /^type|category|status/],
    ['notes', /note|info|description|comment/],
    ['name', /^(name|names|title|song|songs|track|track name|song name|song title)\b/],
];

function columnsOf(header) {
    const cols = {};
    header.forEach(function (raw, i) {
        const h = raw.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!h) return;
        const hit = COLUMNS.find(function (c) { return c[1].test(h); });
        if (!hit) return;
        if (hit[0] === 'links') (cols.links = cols.links || []).push(i);
        else if (cols[hit[0]] == null) cols[hit[0]] = i;
    });
    return cols;
}

function findHeader(rows) {
    for (let i = 0; i < Math.min(rows.length, 25); i++) {
        const cols = columnsOf(rows[i]);
        if (cols.name != null && Object.keys(cols).length >= 2) return { at: i, cols: cols };
    }
    return null;
}

// ---------- Rows ----------

const URL_RE = /https?:\/\/[^\s"'<>,]+/g;

function linksIn(cells) {
    const out = [];
    cells.forEach(function (c) {
        (String(c).match(URL_RE) || []).forEach(function (u) {
            u = u.replace(/[).\]]+$/, '');
            if (!out.some(function (l) { return l.url === u; })) out.push({ url: u });
        });
    });
    return out;
}

const STAT_WORDS = [
    ['total_full', /total full/i], ['og_file', /og files?/i], ['full', /^full/i],
    ['partial_cut', /partial|cut/i], ['snippet', /snippets?/i], ['unavailable', /unavailable/i],
];

function statsOf(text) {
    const stats = {};
    let any = false;
    String(text).split(/\n/).forEach(function (line) {
        const m = /^\s*(\d+)\s+(.+)$/.exec(line);
        if (!m) return;
        const word = STAT_WORDS.find(function (w) { return w[1].test(m[2]); });
        if (word && stats[word[0]] == null) { stats[word[0]] = parseInt(m[1], 10); any = true; }
    });
    return any ? stats : null;
}

function trackName(cell) {
    const raw = clean(cell);
    const first = raw.split('\n')[0];
    const credits = [];
    const title = first.replace(/\s*[(\[](?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/gi, function (_, who) {
        who.split(/,|&| and /i).map(clean).filter(Boolean).forEach(function (n) { credits.push(n); });
        return '';
    }).trim();
    return { raw: raw, title: title || first, credits: credits };
}

function value(row, i) { return i == null ? null : (clean(row[i]) || null); }

function readRows(rows, name) {
    const header = findHeader(rows);
    if (!header) throw new Error('No header row with a name or title column was found.');
    const cols = header.cols;
    const headerRow = rows[header.at];
    const eras = [];
    const byName = {};
    let current = null;

    function era(nameText) {
        const key = nameText || 'Tracks';
        if (!byName[key]) { byName[key] = { name: key, tracks: [] }; eras.push(byName[key]); }
        return byName[key];
    }

    rows.slice(header.at + 1).forEach(function (row) {
        const filled = row.filter(Boolean);
        if (!filled.length) return;
        const eraText = value(row, cols.era);
        const nameText = value(row, cols.name);
        const stats = nameText ? statsOf(nameText) : null;
        if (stats || (!nameText && eraText)) {
            current = era(eraText || (current && current.name));
            if (stats) { current.stats = stats; current.stats_raw = nameText; }
            const about = value(row, cols.notes);
            if (about && !current.description) current.description = about;
            return;
        }
        if (!nameText) return;
        if (cols.era == null && filled.length === 1) { current = era(nameText); return; }
        const linkCells = cols.links ? cols.links.map(function (i) { return row[i]; }) : row;
        const links = linksIn(linkCells);
        const target = eraText ? era(eraText) : (current || era(null));
        const track = { name: trackName(nameText), links: links };
        [['notes'], ['track_length'], ['file_date'], ['leak_date'], ['available_length'], ['quality'], ['type'], ['og_filename']]
            .forEach(function (k) { const v = value(row, cols[k[0]]); if (v) track[k[0]] = v; });
        target.tracks.push(track);
    });

    return {
        name: name || 'Tracker',
        headers: headerRow.filter(Boolean),
        eras: eras.filter(function (e) { return e.tracks.length; }),
        last_updated: Math.floor(Date.now() / 1000),
    };
}

// ---------- Reading ----------

async function readSheet(src, name) {
    const res = await get(csvAddress(src));
    const looksLikePage = res.text && /^\s*<(!doctype|html)/i.test(res.text);
    if (res.status === 401 || res.status === 403 || looksLikePage) {
        throw new Error("This sheet can't be read: its owner keeps it private or has turned off downloads.");
    }
    if (res.status < 200 || res.status >= 300 || res.text == null) {
        throw new Error('Google Sheets answered with error ' + res.status + '.');
    }
    const tracker = readRows(parseTable(res.text), name);
    const tab = { name: 'Main', slug: 'main', gid: src.gid || '0' };
    tracker.tab = tab;
    tracker.tabs = [tab];
    return tracker;
}

// readTracker('https://docs.google.com/spreadsheets/d/<id>/edit#gid=123')
// readTracker({ source: '<sheet link or id>', gid: '123', name: 'Shown name' })
// readTracker({ text: '<csv or tsv>', name: 'Shown name' })
async function readTracker(input) {
    if (input && typeof input === 'object' && typeof input.text === 'string') {
        return readRows(parseTable(input.text), input.name);
    }
    const src = source(input);
    if (!src) throw new Error("That isn't a Google Sheets link.");
    const name = input && typeof input === 'object' ? input.name : null;
    return readSheet(src, name);
}

// ---------- Links ----------

const AUDIO = /\.(mp3|m4a|aac|flac|wav|ogg|opus|alac|aiff?)(?:[?#]|$)/i;

function normalize(url) { return String(url || '').trim().replace('pillowcase.su', 'pillows.su'); }

async function resolveOne(raw) {
    const url = normalize(raw);
    let id;
    if (/https?:\/\/pillows\.su\/f\//.test(url)) {
        id = match(url, /pillows\.su\/f\/([a-f0-9]+)/);
        return id ? 'https://api.pillows.su/api/download/' + id : null;
    }
    if (/https?:\/\/pixeldrain\.com\/[du]\//.test(url)) {
        id = match(url, /pixeldrain\.com\/[du]\/([a-zA-Z0-9]+)/);
        return id ? 'https://pixeldrain.com/api/file/' + id : null;
    }
    if (/https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?)/.test(url)) {
        id = match(url, /\/file\/d\/([\w-]+)/) || match(url, /[?&]id=([\w-]+)/);
        return id ? 'https://drive.usercontent.google.com/download?id=' + id + '&export=download' : null;
    }
    if (/https?:\/\/juicewrldapi\.com\/juicewrld/.test(url)) return url;
    if (/https?:\/\/(?:[\w-]+\.)?imgur\.gg/.test(url)) {
        id = match(url, /\/f\/([a-zA-Z0-9]+)/) || match(url, /\/([a-zA-Z0-9]+)(?:\?|$)/);
        if (!id) return null;
        const res = await get('https://imgur.gg/api/file/' + id, 8000);
        let f = null;
        try { f = res.status >= 200 && res.status < 300 ? JSON.parse(res.text) : null; } catch (e) { f = null; }
        if (!f) return null;
        const type = f.mediaType || f.mimeType || f.type || '';
        if (type.indexOf('image/') === 0) return null;
        return f.cdnUrl || f.url || null;
    }
    if (/https?:\/\/(www\.)?soundcloud\.com\//.test(url)) {
        const path = match(url, /soundcloud\.com\/([^/]+\/[^/?#]+)/);
        return path ? 'https://sc.monochrome.tf/_/restream/' + path : null;
    }
    if (/^https:\/\//.test(url) && AUDIO.test(url)) return url;
    return null;
}

function needsNetwork(url) { return /imgur\.gg/.test(normalize(url)); }

async function resolveLinks(urls) {
    urls = (urls || []).map(String);
    for (const u of urls) {
        if (!needsNetwork(u)) { const r = await resolveOne(u); if (r) return r; }
    }
    for (const u of urls.filter(needsNetwork)) {
        const r = await resolveOne(u);
        if (r) return r;
    }
    return null;
}

return {
    id: 'trackers',
    name: 'Trackers',
    version: '2.0.0',
    type: 'TRACKER',
    hosts: [GOOGLE, 'imgur.gg'],
    description: 'Reads any tracker spreadsheet (Google Sheets links, CSV and TSV files).',
    readTracker: readTracker,
    resolveLinks: resolveLinks,
    _test: { parseTable: parseTable, readRows: readRows, source: source, csvAddress: csvAddress, trackName: trackName },
};
