/**
 * OBBC Health & Fitness Ministry — Treasury backend (Google Apps Script)
 *
 * Paste this whole file into the Apps Script editor of the ministry's Google Sheet
 * (Extensions > Apps Script), then follow README.md:
 *   1. Project Settings > Script properties: add MEMBER_PIN and OFFICER_PIN.
 *   2. Run setup() once and approve the permissions.
 *   3. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 *
 * Where things are kept:
 *   This spreadsheet  - tabs Income, Requests, BankStatements, Statements, Settings, Log
 *   Google Drive      - folder "OBBC Health & Fitness Treasury" with Receipts, Bank Statements, Monthly Statements
 *   Gmail             - check-request alerts and the monthly statement are sent from this account
 */

const MINISTRY = 'OBBC Health & Fitness Ministry';
const CHURCH = 'Olive Branch Baptist Church';
const COLORS = { coral: '#D95B47', purple: '#463368' };

const SHEETS = {
  Income: ['id', 'date', 'turnedInBy', 'amount', 'source', 'sourceOther', 'method', 'ref', 'notes', 'status', 'recordedAt', 'confirmedBy', 'confirmedAt'],
  Requests: ['id', 'submittedDate', 'submittedAt', 'requester', 'contact', 'amount', 'purchaseDate', 'vendor', 'category', 'purpose', 'payTo', 'receiptFileIds', 'status', 'approvedBy', 'approvedAt', 'denyReason', 'checkNo', 'paidDate', 'paidBy', 'paidAt', 'notifiedAt'],
  BankStatements: ['id', 'month', 'beginningBalance', 'endingBalance', 'fileIds', 'uploadedBy', 'uploadedAt'],
  Statements: ['month', 'opening', 'income', 'expenses', 'closing', 'bankEnding', 'difference', 'pdfFileId', 'generatedAt', 'emailedAt', 'emailedTo'],
  Settings: ['key', 'value', 'notes'],
  Log: ['at', 'role', 'name', 'action', 'detail']
};
// Columns kept as plain text so Sheets never turns them into dates or numbers.
const TEXT_COLS = ['id', 'date', 'submittedDate', 'purchaseDate', 'paidDate', 'month', 'ref', 'checkNo', 'receiptFileIds', 'fileIds', 'pdfFileId', 'contact', 'key', 'value'];
const MONEY_COLS = ['amount', 'beginningBalance', 'endingBalance', 'opening', 'income', 'expenses', 'closing', 'bankEnding', 'difference'];

const SETTING_DEFAULTS = [
  ['treasurerEmail', '', 'Gets check-request alerts and the monthly statement'],
  ['presidentEmail', '', 'Gets check-request alerts and the monthly statement'],
  ['vicePresidentEmail', '', 'Gets check-request alerts and the monthly statement'],
  ['secretaryEmail', '', 'Gets the monthly statement'],
  ['pastorEmail', 'servant.first@gmail.com', 'Gets the monthly statement'],
  ['startBalance', '0', 'Bank balance on the day the books start'],
  ['startDate', '', 'First day these books cover (YYYY-MM-DD)'],
  ['appUrl', '', 'Link to the app on GitHub Pages, used in emails']
];

/* ======================= one-time setup ======================= */

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(name => {
    const cols = SHEETS[name];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground(COLORS.purple).setFontColor('#ffffff');
    sh.setFrozenRows(1);
    cols.forEach((c, i) => {
      const r = sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1);
      if (TEXT_COLS.indexOf(c) >= 0) r.setNumberFormat('@');
      if (MONEY_COLS.indexOf(c) >= 0) r.setNumberFormat('$#,##0.00');
    });
  });
  const first = ss.getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

  const set = ss.getSheetByName('Settings');
  const have = rows_('Settings').map(r => r.key);
  SETTING_DEFAULTS.forEach(d => { if (have.indexOf(d[0]) < 0) set.appendRow(d); });

  const props = PropertiesService.getScriptProperties();
  const root = folder_(props, 'ROOT_FOLDER', 'OBBC Health & Fitness Treasury', null);
  folder_(props, 'RECEIPTS_FOLDER', 'Receipts', root);
  folder_(props, 'BANK_FOLDER', 'Bank Statements', root);
  folder_(props, 'STATEMENTS_FOLDER', 'Monthly Statements', root);

  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'monthlyStatement') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('monthlyStatement').timeBased().onMonthDay(1).atHour(7).create();

  if (!props.getProperty('MEMBER_PIN') || !props.getProperty('OFFICER_PIN')) {
    Logger.log('Setup finished, but add MEMBER_PIN and OFFICER_PIN under Project Settings > Script properties before using the app.');
  } else {
    Logger.log('Setup finished. Next: Deploy > New deployment > Web app.');
  }
}

function folder_(props, key, name, parent) {
  const id = props.getProperty(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recreate below */ } }
  const f = parent ? parent.createFolder(name) : DriveApp.createFolder(name);
  props.setProperty(key, f.getId());
  return f;
}

/* ======================= web app entry ======================= */

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, service: MINISTRY + ' treasury' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const role = auth_(req.pin);
    const name = String(req.name || '').slice(0, 80);
    out = { ok: true, role: role, result: handle_(req, role, name) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function auth_(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinFails') || 0);
  if (fails >= 25) throw new Error('Too many wrong PIN attempts. Try again in 15 minutes.');
  const p = PropertiesService.getScriptProperties();
  const member = p.getProperty('MEMBER_PIN'), officer = p.getProperty('OFFICER_PIN');
  if (!member || !officer) throw new Error('The app is not set up yet: PINs are missing.');
  pin = String(pin || '').trim();
  if (pin && pin === officer) return 'officer';
  if (pin && pin === member) return 'member';
  cache.put('pinFails', String(fails + 1), 900);
  Utilities.sleep(800);
  throw new Error('That PIN is not right.');
}

function need_(role, want) { if (want === 'officer' && role !== 'officer') throw new Error('Only officers can do that.'); }

function handle_(req, role, name) {
  const a = req.action;
  switch (a) {
    case 'login': return { role: role };
    case 'load': return load_(role);
    case 'addIncome': return addIncome_(req.data, role, name);
    case 'confirmIncome': need_(role, 'officer'); return patch_('Income', req.id, { status: 'confirmed', confirmedBy: name, confirmedAt: now_() }, role, name, 'Confirmed income', r => r.status !== 'confirmed');
    case 'removeIncome': need_(role, 'officer'); return removeRow_('Income', req.id, r => r.status !== 'confirmed', role, name);
    case 'addRequest': return addRequest_(req.data, req.files || [], role, name);
    case 'approve': need_(role, 'officer'); return patch_('Requests', req.id, { status: 'approved', approvedBy: name, approvedAt: now_() }, role, name, 'Approved request', r => r.status === 'submitted');
    case 'deny': need_(role, 'officer'); return patch_('Requests', req.id, { status: 'denied', approvedBy: name, approvedAt: now_(), denyReason: String(req.reason || '').slice(0, 300) }, role, name, 'Declined request', r => r.status === 'submitted');
    case 'pay': need_(role, 'officer'); return patch_('Requests', req.id, { status: 'paid', checkNo: String(req.checkNo || '').slice(0, 30), paidDate: ymd_(req.paidDate) || today_(), paidBy: name, paidAt: now_() }, role, name, 'Recorded check payment', r => r.status === 'approved');
    case 'addBank': need_(role, 'officer'); return addBank_(req.data, req.files || [], role, name);
    case 'getFile': return getFile_(req.id, role);
    case 'statement': need_(role, 'officer'); return buildStatement_(ym_(req.month));
    case 'statementPdf': need_(role, 'officer'); { const s = buildStatement_(ym_(req.month)); const b = statementPdf_(s); return { name: b.getName(), type: 'application/pdf', data: Utilities.base64Encode(b.getBytes()) }; }
    case 'saveStatement': need_(role, 'officer'); return saveStatement_(ym_(req.month), !!req.email, role, name);
    case 'resendStatement': need_(role, 'officer'); return resendStatement_(ym_(req.month), req.roles || [], role, name);
    case 'saveSettings': need_(role, 'officer'); return saveSettings_(req.data || {}, role, name);
    default: throw new Error('Unknown action.');
  }
}

/* ======================= sheet helpers ======================= */

function sheet_(name) { return SpreadsheetApp.getActive().getSheetByName(name); }
function tz_() { return SpreadsheetApp.getActive().getSpreadsheetTimeZone() || Session.getScriptTimeZone(); }
function now_() { return new Date().toISOString(); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function ymd_(s) { s = String(s || ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function ym_(s) { s = String(s || ''); if (!/^\d{4}-\d{2}$/.test(s)) throw new Error('Pick a month.'); return s; }
function r2_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function money_(n) { n = r2_(n); return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function uid_() { return Utilities.getUuid().slice(0, 13); }
function clean_(v, max) { return String(v == null ? '' : v).replace(/^[=+\-@]/, "'$&").slice(0, max || 500); }

function rows_(name) {
  const sh = sheet_(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const vals = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = vals[0];
  return vals.slice(1).filter(r => r.join('') !== '').map(r => {
    const o = {};
    head.forEach((h, i) => {
      let v = r[i];
      if (v instanceof Date) v = Utilities.formatDate(v, tz_(), h === 'month' ? 'yyyy-MM' : (/At$/.test(h) ? "yyyy-MM-dd'T'HH:mm:ss" : 'yyyy-MM-dd'));
      if (MONEY_COLS.indexOf(h) >= 0) v = v === '' ? '' : r2_(v);
      else v = String(v);
      o[h] = v;
    });
    return o;
  });
}

function append_(name, obj) {
  const cols = SHEETS[name];
  sheet_(name).appendRow(cols.map(c => obj[c] == null ? '' : obj[c]));
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function findRow_(name, id) {
  const sh = sheet_(name);
  const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => String(r[0]));
  const i = ids.indexOf(String(id));
  if (i < 1) throw new Error('That record was not found. Refresh and try again.');
  return { sh: sh, row: i + 1 };
}

function patch_(name, id, patch, role, who, what, guard) {
  return withLock_(() => {
    const f = findRow_(name, id);
    const cols = SHEETS[name];
    const cur = rows_(name).filter(r => r.id === String(id))[0];
    if (guard && !guard(cur)) throw new Error('This record has already been updated by someone else. Refresh to see it.');
    Object.keys(patch).forEach(k => {
      const c = cols.indexOf(k);
      if (c >= 0) f.sh.getRange(f.row, c + 1).setValue(k === 'checkNo' || k === 'paidDate' ? String(patch[k]) : patch[k]);
    });
    log_(role, who, what, name + ' ' + id);
    return { id: id };
  });
}

function removeRow_(name, id, guard, role, who) {
  return withLock_(() => {
    const cur = rows_(name).filter(r => r.id === String(id))[0];
    if (!cur || (guard && !guard(cur))) throw new Error('Only unconfirmed entries can be removed.');
    const f = findRow_(name, id);
    f.sh.deleteRow(f.row);
    log_(role, who, 'Removed ' + name, JSON.stringify(cur).slice(0, 400));
    return { id: id };
  });
}

function log_(role, who, action, detail) {
  try { append_('Log', { at: now_(), role: role, name: clean_(who, 80), action: action, detail: clean_(detail, 500) }); } catch (e) { }
}

function settings_() {
  const o = {};
  rows_('Settings').forEach(r => o[r.key] = r.value);
  return o;
}

/* ======================= actions ======================= */

function load_(role) {
  const st = settings_();
  const base = {
    income: rows_('Income'),
    requests: rows_('Requests').map(r => { const x = Object.assign({}, r); x.receiptCount = (r.receiptFileIds ? r.receiptFileIds.split(',').length : 0); if (role !== 'officer') delete x.contact; return x; }),
    settings: { startDate: st.startDate || '' },
    today: today_()
  };
  if (role === 'officer') {
    base.bank = rows_('BankStatements');
    base.statements = rows_('Statements');
    base.settings = st;
    base.balance = balanceAsOf_(today_());
  }
  return base;
}

function addIncome_(d, role, who) {
  d = d || {};
  const amount = r2_(d.amount);
  if (!(amount > 0)) throw new Error('Enter an amount.');
  if (!ymd_(d.date)) throw new Error('Enter the date it was turned in.');
  if (!String(d.turnedInBy || '').trim()) throw new Error('Enter who turned it in.');
  if (!String(d.source || '').trim()) throw new Error('Choose the income source.');
  const row = {
    id: 'inc-' + uid_(), date: d.date, turnedInBy: clean_(d.turnedInBy, 80), amount: amount,
    source: clean_(d.source, 60), sourceOther: clean_(d.sourceOther, 120), method: clean_(d.method, 30),
    ref: clean_(d.ref, 40), notes: clean_(d.notes, 400), status: 'pending', recordedAt: now_()
  };
  withLock_(() => append_('Income', row));
  log_(role, who || row.turnedInBy, 'Recorded income', money_(amount) + ' from ' + row.turnedInBy);
  return { id: row.id };
}

function saveFiles_(files, folderKey, prefix) {
  if (!files.length) return [];
  if (files.length > 12) throw new Error('Please upload 12 files or fewer at a time.');
  const folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty(folderKey));
  return files.map((f, i) => {
    const type = String(f.type || '');
    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$|^application\/pdf$/.test(type)) throw new Error('Upload photos or PDF files only.');
    const bytes = Utilities.base64Decode(String(f.data || ''));
    if (bytes.length > 15 * 1024 * 1024) throw new Error('Each file must be under 15 MB.');
    const ext = type === 'application/pdf' ? 'pdf' : type.split('/')[1].replace('jpeg', 'jpg');
    const blob = Utilities.newBlob(bytes, type, prefix + '-' + (i + 1) + '.' + ext);
    return folder.createFile(blob).getId();
  });
}

function addRequest_(d, files, role, who) {
  d = d || {};
  const amount = r2_(d.amount);
  if (!(amount > 0)) throw new Error('Enter the amount spent.');
  ['requester', 'contact', 'vendor', 'category', 'purpose', 'payTo'].forEach(k => { if (!String(d[k] || '').trim()) throw new Error('Please fill in every field.'); });
  if (!ymd_(d.purchaseDate)) throw new Error('Enter the purchase date.');
  if (!files.length) throw new Error('Attach a photo or PDF of the receipt.');
  const id = 'req-' + uid_();
  const date = today_();
  const prefix = date + ' ' + String(d.requester).replace(/[^\w ]/g, '').slice(0, 30) + ' ' + money_(amount).replace(/[$,]/g, '');
  const fileIds = saveFiles_(files, 'RECEIPTS_FOLDER', prefix);
  const row = {
    id: id, submittedDate: date, submittedAt: now_(), requester: clean_(d.requester, 80), contact: clean_(d.contact, 120),
    amount: amount, purchaseDate: d.purchaseDate, vendor: clean_(d.vendor, 120), category: clean_(d.category, 60),
    purpose: clean_(d.purpose, 600), payTo: clean_(d.payTo, 120), receiptFileIds: fileIds.join(','), status: 'submitted'
  };
  withLock_(() => append_('Requests', row));
  log_(role, who || row.requester, 'Submitted check request', money_(amount) + ' ' + row.vendor);
  let emailed = false;
  try { emailed = notifyRequest_(row, fileIds); } catch (e) { log_('system', '', 'Email failed', String(e)); }
  if (emailed) patch_('Requests', id, { notifiedAt: now_() }, 'system', '', 'Officers emailed');
  return { id: id, emailed: emailed, payBy: payBy_(row) };
}

function payBy_(r) {
  const d = new Date(r.submittedDate + 'T12:00:00');
  d.setDate(d.getDate() + 15);
  const d15 = Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
  const m = nextMeeting_(r.submittedDate);
  return (m && m < d15) ? m : d15;
}

/** Ministry meetings are the first Saturday of each month, except July and December. */
function nextMeeting_(from) {
  const f = new Date(from + 'T12:00:00');
  for (let i = 0; i < 14; i++) {
    const d = new Date(f.getFullYear(), f.getMonth() + i, 1, 12);
    if (d.getMonth() === 6 || d.getMonth() === 11) continue;
    d.setDate(1 + (6 - d.getDay() + 7) % 7);
    const s = Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
    if (s >= from) return s;
  }
  return '';
}

function prettyDate_(s) { return s ? Utilities.formatDate(new Date(s + 'T12:00:00'), tz_(), 'MMM d, yyyy') : ''; }
function monthName_(ym) { return Utilities.formatDate(new Date(ym + '-15T12:00:00'), tz_(), 'MMMM yyyy'); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function emailShell_(title, inner) {
  const st = settings_();
  return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:auto;color:#241a38">' +
    '<div style="background:' + COLORS.purple + ';color:#fff;padding:16px 20px;border-radius:12px 12px 0 0">' +
    '<div style="font-size:13px;opacity:.85">' + esc_(CHURCH) + '</div><div style="font-size:20px;font-weight:bold">Health &amp; Fitness Ministry</div></div>' +
    '<div style="border:1px solid #e6deef;border-top:4px solid ' + COLORS.coral + ';padding:18px 20px;border-radius:0 0 12px 12px">' +
    '<h2 style="margin:0 0 12px;color:' + COLORS.purple + ';font-size:18px">' + esc_(title) + '</h2>' + inner +
    (st.appUrl ? '<p style="margin-top:18px"><a href="' + esc_(st.appUrl) + '" style="background:' + COLORS.coral + ';color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open the treasury app</a></p>' : '') +
    '</div></div>';
}

function notifyRequest_(r, fileIds) {
  const st = settings_();
  const to = [st.treasurerEmail, st.presidentEmail, st.vicePresidentEmail].filter(x => /@/.test(x || ''));
  if (!to.length) return false;
  const rows = [['Submitted by', r.requester], ['Contact', r.contact], ['Amount', money_(r.amount)], ['Purchased', prettyDate_(r.purchaseDate) + ' at ' + r.vendor],
    ['Category', r.category], ['What it was for', r.purpose], ['Make check payable to', r.payTo], ['Pay by', prettyDate_(payBy_(r))]];
  const table = '<table style="border-collapse:collapse;width:100%">' + rows.map(x => '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee;color:#5e5370;width:42%">' + esc_(x[0]) + '</td><td style="padding:6px 8px;border-bottom:1px solid #eee">' + esc_(x[1]) + '</td></tr>').join('') + '</table>';
  const attachments = [];
  let size = 0;
  fileIds.forEach(id => { const b = DriveApp.getFileById(id).getBlob(); size += b.getBytes().length; if (size < 20 * 1024 * 1024) attachments.push(b); });
  MailApp.sendEmail({
    to: to.join(','),
    subject: 'Check request: ' + money_(r.amount) + ' for ' + r.requester,
    htmlBody: emailShell_('New check request', '<p>A receipt was turned in for reimbursement. It needs approval, then a check from the treasurer.</p>' + table + '<p style="color:#5e5370;font-size:13px">The receipt is attached. Approved reimbursements are paid within 15 days of submission or at the next ministry meeting, whichever comes first.</p>'),
    attachments: attachments,
    name: MINISTRY + ' Treasury'
  });
  return true;
}

function addBank_(d, files, role, who) {
  d = d || {};
  const month = ym_(d.month);
  if (month < '2026-10' || month > '2029-09') throw new Error('Choose a month between October 2026 and September 2029.');
  if (!files.length) throw new Error('Attach the bank statement.');
  const ids = saveFiles_(files, 'BANK_FOLDER', month + ' bank statement');
  const row = { id: 'bank-' + uid_(), month: month, beginningBalance: r2_(d.beginningBalance), endingBalance: r2_(d.endingBalance), fileIds: ids.join(','), uploadedBy: clean_(who, 80), uploadedAt: now_() };
  withLock_(() => append_('BankStatements', row));
  log_(role, who, 'Uploaded bank statement', month);
  return { id: row.id };
}

function getFile_(id, role) {
  id = String(id || '');
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('File not found.');
  const inList = (rows, col) => rows.some(r => String(r[col] || '').split(',').indexOf(id) >= 0);
  const ok = inList(rows_('Requests'), 'receiptFileIds') ||
    (role === 'officer' && (inList(rows_('BankStatements'), 'fileIds') || inList(rows_('Statements'), 'pdfFileId')));
  if (!ok) throw new Error('File not found.');
  const f = DriveApp.getFileById(id), b = f.getBlob();
  return { name: f.getName(), type: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) };
}

function saveSettings_(d, role, who) {
  const allowed = ['treasurerEmail', 'presidentEmail', 'vicePresidentEmail', 'secretaryEmail', 'pastorEmail', 'startBalance', 'startDate', 'appUrl'];
  return withLock_(() => {
    const sh = sheet_('Settings');
    const keys = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => String(r[0]));
    Object.keys(d).forEach(k => {
      if (allowed.indexOf(k) < 0) return;
      let v = String(d[k] == null ? '' : d[k]).trim();
      if (/Email$/.test(k) && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw new Error('Check the email address for ' + k.replace('Email', ''));
      if (k === 'startDate' && v && !ymd_(v)) throw new Error('Dates must look like 2027-01-15.');
      if (k === 'startBalance') v = String(r2_(v));
      if (k === 'appUrl' && v && !/^https:\/\//.test(v)) throw new Error('The app link must start with https://');
      const i = keys.indexOf(k);
      if (i >= 1) sh.getRange(i + 1, 2).setNumberFormat('@').setValue(v);
      else sh.appendRow([k, v, '']);
    });
    log_(role, who, 'Changed settings', Object.keys(d).join(', '));
    return settings_();
  });
}

/* ======================= statements ======================= */

function balanceAsOf_(end) {
  const st = settings_();
  const start = st.startDate || '0000-01-01';
  const inc = rows_('Income').filter(x => x.status === 'confirmed' && x.date >= start && x.date <= end);
  const exp = rows_('Requests').filter(x => x.status === 'paid' && x.paidDate >= start && x.paidDate <= end);
  return r2_(r2_(st.startBalance) + sum_(inc) - sum_(exp));
}
function sum_(a) { return r2_(a.reduce((t, x) => t + (Number(x.amount) || 0), 0)); }
function group_(a, k) { const g = {}; a.forEach(x => { const key = x[k] || 'Other'; g[key] = r2_((g[key] || 0) + Number(x.amount)); }); return g; }
function dayBefore_(ymd) { const d = new Date(ymd + 'T12:00:00'); d.setDate(d.getDate() - 1); return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function monthEnd_(ym) { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0, 12); return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }

function buildStatement_(ym) {
  const st = settings_();
  const booksStart = st.startDate || '0000-01-01';
  const start = ym + '-01', end = monthEnd_(ym);
  const incomeRows = rows_('Income'), reqRows = rows_('Requests');
  const opening = start <= booksStart ? r2_(st.startBalance) : balanceAsOf_(dayBefore_(start));
  const inc = incomeRows.filter(x => x.status === 'confirmed' && x.date >= start && x.date <= end && x.date >= booksStart).sort((a, b) => a.date < b.date ? -1 : 1);
  const exp = reqRows.filter(x => x.status === 'paid' && x.paidDate >= start && x.paidDate <= end && x.paidDate >= booksStart).sort((a, b) => a.paidDate < b.paidDate ? -1 : 1);
  const income = sum_(inc), expenses = sum_(exp), closing = r2_(opening + income - expenses);
  const bank = rows_('BankStatements').filter(b => b.month === ym).sort((a, b) => a.uploadedAt < b.uploadedAt ? 1 : -1)[0];
  const pendInc = incomeRows.filter(x => x.status !== 'confirmed' && x.date <= end);
  const unpaid = reqRows.filter(x => (x.status === 'submitted' || x.status === 'approved') && x.submittedDate <= end);
  return {
    month: ym, opening: opening, income: income, expenses: expenses, closing: closing,
    incomeBySource: group_(inc, 'source'), expensesByCategory: group_(exp, 'category'),
    incomeItems: inc.map(x => ({ date: x.date, from: x.turnedInBy, source: x.source, amount: x.amount })),
    expenseItems: exp.map(x => ({ date: x.paidDate, payTo: x.payTo, category: x.category, checkNo: x.checkNo, amount: x.amount })),
    bankEnding: bank ? bank.endingBalance : null, difference: bank ? r2_(bank.endingBalance - closing) : null,
    pendingIncome: sum_(pendInc), pendingIncomeCount: pendInc.length, unpaidRequests: sum_(unpaid), unpaidCount: unpaid.length,
    generatedAt: now_()
  };
}

function statementHtml_(s) {
  const tr = (l, v, b) => '<tr' + (b ? ' style="font-weight:bold;border-top:2px solid #241a38"' : '') + '><td style="padding:5px 6px;border-bottom:1px solid #ddd">' + esc_(l) + '</td><td style="padding:5px 6px;border-bottom:1px solid #ddd;text-align:right;white-space:nowrap">' + esc_(v) + '</td></tr>';
  const sec = t => '<h3 style="color:' + COLORS.purple + ';font-size:14px;margin:18px 0 4px">' + esc_(t) + '</h3>';
  const obj = o => Object.keys(o).map(k => tr(k, money_(o[k]))).join('') || tr('None', '');
  const tbl = x => '<table style="width:100%;border-collapse:collapse;font-size:12px">' + x + '</table>';
  return '<html><body style="font-family:Arial,Helvetica,sans-serif;color:#241a38;font-size:12px">' +
    '<div style="border-bottom:3px solid ' + COLORS.coral + ';padding-bottom:8px"><div style="font-size:18px;font-weight:bold;color:' + COLORS.purple + '">' + esc_(MINISTRY) + '</div>' +
    '<div style="font-size:14px;color:' + COLORS.coral + ';font-weight:bold">Statement of Activity · ' + esc_(monthName_(s.month)) + '</div>' +
    '<div style="color:#666">' + esc_(CHURCH) + ' · prepared ' + esc_(prettyDate_(today_())) + '</div></div>' +
    sec('Summary') + tbl(tr('Beginning balance', money_(s.opening)) + tr('Plus: income received', money_(s.income)) + tr('Less: expenses paid', money_(s.expenses)) + tr('Ending balance', money_(s.closing), true)) +
    sec('Income by source') + tbl(obj(s.incomeBySource) + tr('Total income', money_(s.income), true)) +
    sec('Expenses by category') + tbl(obj(s.expensesByCategory) + tr('Total expenses', money_(s.expenses), true)) +
    sec('Bank reconciliation') + tbl(tr('Ending balance per books', money_(s.closing)) + tr('Ending balance per bank statement', s.bankEnding == null ? 'Not uploaded' : money_(s.bankEnding)) + tr('Difference', s.difference == null ? '—' : money_(s.difference), true)) +
    sec('Outstanding at month end') + tbl(tr('Unconfirmed income (' + s.pendingIncomeCount + ')', money_(s.pendingIncome)) + tr('Unpaid check requests (' + s.unpaidCount + ')', money_(s.unpaidRequests))) +
    sec('Income detail') + tbl(s.incomeItems.map(i => tr(prettyDate_(i.date) + ' · ' + i.from + ' · ' + i.source, money_(i.amount))).join('') || tr('No income this month', '')) +
    sec('Payments detail') + tbl(s.expenseItems.map(i => tr(prettyDate_(i.date) + ' · ' + i.payTo + ' · ' + i.category + (i.checkNo ? ' · check ' + i.checkNo : ''), money_(i.amount))).join('') || tr('No payments this month', '')) +
    '<table style="width:100%;margin-top:48px;font-size:11px;color:#555"><tr><td style="border-top:1px solid #888;width:42%;padding-top:4px">Treasurer</td><td></td><td style="border-top:1px solid #888;width:42%;padding-top:4px">President</td></tr></table>' +
    '</body></html>';
}

function statementPdf_(s) {
  return Utilities.newBlob(statementHtml_(s), 'text/html', 'statement.html').getAs('application/pdf')
    .setName('OBBC Health and Fitness Statement ' + s.month + '.pdf');
}

function saveStatement_(ym, email, role, who) {
  const s = buildStatement_(ym);
  const pdf = statementPdf_(s);
  const folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('STATEMENTS_FOLDER'));
  const file = folder.createFile(pdf);
  let emailedTo = '';
  if (email) {
    const st = settings_();
    const to = [st.treasurerEmail, st.presidentEmail, st.vicePresidentEmail, st.secretaryEmail, st.pastorEmail].filter(x => /@/.test(x || ''));
    if (to.length) {
      const summary = '<table style="border-collapse:collapse;width:100%">' + [['Beginning balance', s.opening], ['Income received', s.income], ['Expenses paid', s.expenses], ['Ending balance', s.closing]]
        .map(x => '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">' + x[0] + '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;font-weight:bold">' + money_(x[1]) + '</td></tr>').join('') + '</table>' +
        (s.difference ? '<p style="color:' + COLORS.coral + '">The books and the bank statement differ by ' + money_(s.difference) + '. Please review before the meeting.</p>' : '') +
        (s.bankEnding == null ? '<p style="color:#5e5370">The bank statement for this month has not been uploaded yet.</p>' : '') +
        '<p style="color:#5e5370">Outstanding: ' + s.unpaidCount + ' unpaid check request(s) totaling ' + money_(s.unpaidRequests) + ', and ' + s.pendingIncomeCount + ' unconfirmed income entr' + (s.pendingIncomeCount === 1 ? 'y' : 'ies') + ' totaling ' + money_(s.pendingIncome) + '.</p>';
      MailApp.sendEmail({ to: to.join(','), subject: MINISTRY + ' financial statement · ' + monthName_(ym), htmlBody: emailShell_('Financial statement for ' + monthName_(ym), summary + '<p>The full statement is attached as a PDF.</p>'), attachments: [file.getBlob()], name: MINISTRY + ' Treasury' });
      emailedTo = to.join(', ');
    }
  }
  withLock_(() => {
    const sh = sheet_('Statements');
    const months = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => r[0] instanceof Date ? Utilities.formatDate(r[0], tz_(), 'yyyy-MM') : String(r[0])) : [];
    const i = months.indexOf(ym);
    const prev = i >= 0 ? rows_('Statements').filter(r => r.month === ym)[0] : null;
    const vals = [ym, s.opening, s.income, s.expenses, s.closing, s.bankEnding == null ? '' : s.bankEnding, s.difference == null ? '' : s.difference, file.getId(), s.generatedAt,
      emailedTo ? now_() : (prev ? prev.emailedAt : ''), emailedTo || (prev ? prev.emailedTo : '')];
    if (i >= 0) sh.getRange(i + 2, 1, 1, vals.length).setValues([vals]);
    else sh.appendRow(vals);
  });
  log_(role, who, email ? 'Saved and emailed statement' : 'Saved statement', ym);
  return { month: ym, pdfFileId: file.getId(), emailedTo: emailedTo };
}

/** Sends a saved statement's PDF again to the officers chosen in the app. */
function resendStatement_(ym, roles, role, who) {
  const saved = rows_('Statements').filter(r => r.month === ym)[0];
  if (!saved || !saved.pdfFileId) throw new Error('That statement has not been saved yet.');
  const st = settings_();
  const keys = { treasurer: 'treasurerEmail', president: 'presidentEmail', vicePresident: 'vicePresidentEmail', secretary: 'secretaryEmail', pastor: 'pastorEmail' };
  const to = roles.filter(r => keys[r]).map(r => st[keys[r]]).filter(x => /@/.test(x || ''));
  if (!to.length) throw new Error('None of the chosen officers has an email saved in Ministry settings.');
  const pdf = DriveApp.getFileById(saved.pdfFileId).getBlob();
  const summary = '<p>Here is another copy of the ' + esc_(monthName_(ym)) + ' financial statement, sent at your request' + (who ? ' by ' + esc_(who) : '') + '.</p>' +
    '<table style="border-collapse:collapse;width:100%">' + [['Beginning balance', saved.opening], ['Income received', saved.income], ['Expenses paid', saved.expenses], ['Ending balance', saved.closing]]
      .map(x => '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">' + x[0] + '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;font-weight:bold">' + money_(x[1]) + '</td></tr>').join('') + '</table>' +
    '<p>The full statement is attached as a PDF. Tip: search your email for "' + esc_(MINISTRY) + ' financial statement" to find earlier months.</p>';
  MailApp.sendEmail({ to: to.join(','), subject: MINISTRY + ' financial statement · ' + monthName_(ym) + ' (copy)', htmlBody: emailShell_('Financial statement for ' + monthName_(ym), summary), attachments: [pdf], name: MINISTRY + ' Treasury' });
  log_(role, who, 'Resent statement', ym + ' to ' + to.join(', '));
  return { month: ym, emailedTo: to.join(', ') };
}

/** Runs automatically on the 1st of each month (installed by setup). */
function monthlyStatement() {
  const d = new Date();
  d.setDate(1); d.setMonth(d.getMonth() - 1);
  const ym = Utilities.formatDate(d, tz_(), 'yyyy-MM');
  saveStatement_(ym, true, 'system', 'Monthly schedule');
}

/** Optional: run from the editor to send yourself a test check-request email. */
function testEmail() {
  const st = settings_();
  const to = st.treasurerEmail || Session.getActiveUser().getEmail();
  MailApp.sendEmail({ to: to, subject: 'Test from the ' + MINISTRY + ' treasury app', htmlBody: emailShell_('Email is working', '<p>Check-request alerts and monthly statements will arrive like this.</p>'), name: MINISTRY + ' Treasury' });
}
