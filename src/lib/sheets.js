/**
 * sheets.js — the spreadsheet a user picked for Operations › Import (CSV, or Excel .xlsx: its first
 * visible sheet) as { headers, rows }, and CSV files to download.
 *
 * rows: one object per row that isn't blank, keyed by header, with __idx = its row number in the
 * spreadsheet − 2 (the header is row 1), so a message can point at the row in the user's own file.
 * Excel dates come out as 2026-10-31 (or 2026-10-31 14:05), numbers without float noise.
 */
const BOM = String.fromCharCode(0xfeff);
const MAX_BYTES = 30 * 1024 * 1024;

/** code: FORMAT (not CSV or .xlsx), XLS (old or password protected Excel), TOO_BIG, READ_FAILED */
export class SheetError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** A → 0, Z → 25, AA → 26 */
const columnIndex = (ref) => {
  let n = 0;
  for (const ch of String(ref).replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};
/** 0 → A, 26 → AA */
export const columnName = (i) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/**
 * Records ([[cell]]) with their spreadsheet row numbers → { headers, rows }. The first row that isn't
 * blank is the header; repeated headers get " (2)", empty ones "Column C"; columns with neither a
 * header nor any value are left out.
 */
function toTable(records, rowNumbers) {
  const blank = (r) => !r || r.every(v => !String(v ?? '').trim());
  const at = records.findIndex(r => !blank(r));
  if (at < 0) return { headers: [], rows: [] };
  let width = 0;
  const used = [];
  for (let k = at; k < records.length; k++) {
    const r = records[k] || [];
    width = Math.max(width, r.length);
    r.forEach((v, i) => { if (String(v ?? '').trim()) used[i] = true; });
  }
  const seen = new Map();
  const headers = [];
  const cols = [];
  for (let i = 0; i < width; i++) {
    if (!used[i]) continue;
    const name = String(records[at][i] ?? '').trim().replace(/^["']|["']$/g, '').trim() || `Column ${columnName(i)}`;
    const n = (seen.get(name.toLowerCase()) || 0) + 1;
    seen.set(name.toLowerCase(), n);
    headers.push(n > 1 ? `${name} (${n})` : name);
    cols.push(i);
  }
  const rows = [];
  for (let k = at + 1; k < records.length; k++) {
    if (blank(records[k])) continue;
    const row = {};
    headers.forEach((h, j) => { row[h] = String(records[k][cols[j]] ?? '').trim(); });
    row.__idx = rowNumbers[k] - 2;
    rows.push(row);
  }
  return { headers, rows };
}

/* ── CSV ── */
/** The separator of the header line: comma, or semicolon / tab (Excel in many European languages) */
function sniffDelimiter(text) {
  let line = '', inQuotes = false;
  for (let i = 0; i < text.length && i < 50000; i++) {
    const c = text[i];
    if (c === '"') inQuotes = !inQuotes;
    if (!inQuotes && (c === '\n' || c === '\r')) {
      if (line.trim()) break;
      line = '';
      continue;
    }
    if (!inQuotes) line += c;
  }
  const best = [',', ';', '\t'].map(ch => [ch, line.split(ch).length - 1]).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ',';
}

/** RFC-4180-style: quoted fields may hold the separator, "" escapes and line breaks */
export function parseCSVRecords(text, delimiter = ',') {
  const records = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"' && field.trim() === '') {
      inQuotes = true; field = '';
    } else if (c === delimiter) {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); records.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); records.push(row); }
  return records;
}

export function parseCSV(text) {
  let s = String(text || '');
  if (s.startsWith(BOM)) s = s.slice(1);
  const records = parseCSVRecords(s, sniffDelimiter(s));
  return toTable(records, records.map((_, i) => i + 1));
}

/** UTF-8 (or UTF-16 with its mark); Excel's plain "CSV" on Windows is in the Arabic or Western code page */
function decodeText(buf) {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    const lang = String(document.documentElement.lang || navigator.language || '').slice(0, 2).toLowerCase();
    return new TextDecoder(['ar', 'ur', 'fa'].includes(lang) ? 'windows-1256' : 'windows-1252').decode(buf);
  }
}

/* ── Excel (.xlsx) ── */
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const byTag = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
const childrenNamed = (node, tag) => Array.from(node.children).filter(n => n.localName === tag);

function xmlOf(files, path) {
  const data = files[path];
  if (!data) return null;
  let text = new TextDecoder().decode(data);
  if (text.startsWith(BOM)) text = text.slice(1);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new SheetError('READ_FAILED');
  return doc;
}

/** A shared or inline string: rich text runs joined, phonetic hints left out */
const textOf = (node) => byTag(node, 't').filter(t => t.parentNode?.localName !== 'rPh').map(t => t.textContent).join('');

// Excel's built-in date and time formats
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** For each cell style (the s of a cell): whether it shows a date or time */
function dateStyles(styles) {
  if (!styles) return [];
  const custom = new Map(byTag(styles, 'numFmt').map(f => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']));
  const isDate = (id) => {
    if (DATE_FORMAT_IDS.has(id)) return true;
    const code = custom.get(id);
    if (!code) return false;
    // Quoted text, escaped characters and [colour] / [$currency] parts aren't date tokens
    const bare = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
    return /[dmyhs]/i.test(bare);
  };
  const xfs = byTag(styles, 'cellXfs')[0];
  return xfs ? childrenNamed(xfs, 'xf').map(xf => isDate(Number(xf.getAttribute('numFmtId') || 0))) : [];
}

const pad = (n) => String(n).padStart(2, '0');
/** An Excel date serial → 2026-10-31, 2026-10-31 14:05, or 14:05 for a time alone */
function serialText(serial, date1904) {
  const minutes = Math.round(serial * 1440);
  const day = Math.floor(minutes / 1440);
  const rest = minutes - day * 1440;
  const time = `${pad(Math.floor(rest / 60))}:${pad(rest % 60)}`;
  if (serial < 1) return time;
  const d = new Date(Date.UTC(1899, 11, 30) + (day + (date1904 ? 1462 : 0)) * 86400000);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return rest ? `${date} ${time}` : date;
}

/** 0.30000000000000004 → 0.3; big whole numbers (phone numbers) stay digits */
function numberText(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v).trim();
  return String(Number.isInteger(n) ? n : parseFloat(n.toPrecision(15)));
}

function cellText(c, shared, dateXf, date1904) {
  const type = c.getAttribute('t') || 'n';
  const v = childrenNamed(c, 'v')[0]?.textContent ?? '';
  switch (type) {
    case 's': return shared[Number(v)] ?? '';
    case 'inlineStr': { const is = childrenNamed(c, 'is')[0]; return is ? textOf(is) : v; }
    case 'str': return v;
    case 'b': return v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
    case 'e': return '';
    case 'd': {
      const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(v);
      return m ? (m[2] && m[2] !== '00:00' ? `${m[1]} ${m[2]}` : m[1]) : v;
    }
    default:
      if (v === '') return '';
      return dateXf[Number(c.getAttribute('s') || 0)] && Number.isFinite(Number(v)) ? serialText(Number(v), date1904) : numberText(v);
  }
}

async function readXlsx(buffer) {
  const { unzipSync } = await import('fflate');
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer), {
      filter: (f) => ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml'].includes(f.name)
        || f.name.startsWith('xl/worksheets/'),
    });
  } catch {
    throw new SheetError('READ_FAILED');
  }
  const wb = xmlOf(files, 'xl/workbook.xml');
  if (!wb) throw new SheetError('FORMAT');
  const date1904 = ['1', 'true'].includes(byTag(wb, 'workbookPr')[0]?.getAttribute('date1904') || '');
  const sheets = byTag(wb, 'sheet');
  const sheet = sheets.find(s => !['hidden', 'veryHidden'].includes(s.getAttribute('state'))) || sheets[0];
  if (!sheet) return { headers: [], rows: [], sheet: '' };
  const rid = sheet.getAttributeNS(NS_REL, 'id') || sheet.getAttribute('r:id');
  const rels = xmlOf(files, 'xl/_rels/workbook.xml.rels');
  const target = (rels && byTag(rels, 'Relationship').find(r => r.getAttribute('Id') === rid)?.getAttribute('Target')) || 'worksheets/sheet1.xml';
  const doc = xmlOf(files, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  if (!doc) throw new SheetError('READ_FAILED');
  const sst = xmlOf(files, 'xl/sharedStrings.xml');
  const shared = sst ? childrenNamed(sst.documentElement, 'si').map(textOf) : [];
  const dateXf = dateStyles(xmlOf(files, 'xl/styles.xml'));

  const records = [], numbers = [];
  let next = 1;
  for (const r of byTag(doc, 'row')) {
    const rn = Number(r.getAttribute('r')) || next;
    next = rn + 1;
    const cells = [];
    let col = 0;
    for (const c of childrenNamed(r, 'c')) {
      const ref = c.getAttribute('r');
      if (ref) col = columnIndex(ref);
      cells[col] = cellText(c, shared, dateXf, date1904);
      col += 1;
    }
    records.push(Array.from(cells, v => v ?? ''));
    numbers.push(rn);
  }
  return { ...toTable(records, numbers), sheet: sheet.getAttribute('name') || '' };
}

/** A picked file → { headers, rows, sheet? }; throws SheetError */
export async function readSheetFile(file) {
  const ext = (/\.([a-z0-9]+)$/i.exec(file?.name || '')?.[1] || '').toLowerCase();
  if (file.size > MAX_BYTES) throw new SheetError('TOO_BIG');
  if (['xls', 'xlsb'].includes(ext)) throw new SheetError('XLS');
  if (!['xlsx', 'xlsm', 'csv', 'txt', 'tsv'].includes(ext)) throw new SheetError('FORMAT');
  let buf;
  try { buf = await file.arrayBuffer(); } catch { throw new SheetError('READ_FAILED'); }
  if (ext === 'xlsx' || ext === 'xlsm') {
    const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    if (b[0] === 0xd0 && b[1] === 0xcf) throw new SheetError('XLS'); // an old .xls, or a password protected file
    if (b[0] !== 0x50 || b[1] !== 0x4b) throw new SheetError('FORMAT');
    return readXlsx(buf);
  }
  return parseCSV(decodeText(buf));
}

/* ── Columns ── */
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

/**
 * { field key: header } — each field the column whose header is its key, label or one of its aliases;
 * then headers that contain one or are contained in one (4 letters or more: "cod" is not in "Postal
 * code"), except for fields marked exact. A column feeds one field.
 */
export function matchColumns(headers, fields) {
  const map = {};
  const used = new Set();
  const names = new Map(fields.map(f => [f.key, [f.key, f.label, ...(f.aliases || [])].map(norm).filter(Boolean)]));
  const passes = [
    (h, ns) => ns.includes(h),
    (h, ns) => h.length >= 4 && ns.some(n => n.length >= 4 && (h.includes(n) || n.includes(h))),
  ];
  passes.forEach((ok, pass) => {
    for (const f of fields) {
      if (map[f.key] || (f.exact && pass > 0)) continue;
      const hit = headers.find(h => !used.has(h) && ok(norm(h), names.get(f.key)));
      if (hit) { map[f.key] = hit; used.add(hit); }
    }
  });
  return map;
}

/** 'mdy' when the dates in these values read month first (10/31/2026), else 'dmy' */
export function guessDateOrder(values) {
  let dmy = 0, mdy = 0;
  for (const v of values) {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(String(v || '').trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dmy += 1;
    else if (Number(m[2]) > 12) mdy += 1;
  }
  return mdy > dmy ? 'mdy' : 'dmy';
}

/* ── CSV out ── */
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** [[cell]] → CSV text Excel opens as UTF-8 */
export const toCSV = (rows) => BOM + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

export function downloadCSV(fileName, rows) {
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
