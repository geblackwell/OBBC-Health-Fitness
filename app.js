/* OBBC Health & Fitness Ministry Treasury — app screens.
   All records live in the ministry's Google Sheet; this page talks to the Apps Script web app in config.js. */
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '-$' : '$') + Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => fmt(new Date());
const thisMonth = () => today().slice(0, 7);
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const nice = s => s ? parse(String(s).slice(0, 10)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const monthName = ym => parse(ym + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const sum = a => Math.round(a.reduce((t, x) => t + (+x.amount || 0), 0) * 100) / 100;
const r2 = n => Math.round(n * 100) / 100;

const API = window.OBBC_API_URL;
const S = { auth: null, data: null, incF: 'all', reqF: 'all', stmt: null };
const officer = () => S.auth?.role === 'officer';

/* ---------- sign-in storage ---------- */
function loadAuth() { try { return JSON.parse(localStorage.getItem('obbcAuth') || sessionStorage.getItem('obbcAuth') || 'null'); } catch { return null; } }
function saveAuth(a, remember) { try { (remember ? localStorage : sessionStorage).setItem('obbcAuth', JSON.stringify(a)); } catch { } }
function clearAuth() { try { localStorage.removeItem('obbcAuth'); sessionStorage.removeItem('obbcAuth'); } catch { } }

/* ---------- backend ---------- */
async function api(action, extra = {}, pin, name) {
  if (!API || /PASTE_YOUR/.test(API)) throw new Error('The app is not connected yet: add the Apps Script web app link to config.js.');
  let res;
  try {
    res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, pin: pin ?? S.auth?.pin, name: name ?? S.auth?.name, ...extra }) });
  } catch { throw new Error('Could not reach the ministry records. Check your internet connection and try again.'); }
  let j; try { j = await res.json(); } catch { throw new Error('The ministry records sent back an unexpected answer. Try again in a minute.'); }
  if (!j.ok) { if (/PIN is not right/.test(j.error) && S.auth) { signOut(); } throw new Error(j.error); }
  return j.result;
}

function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3800); }
function status(m) { const s = $('#status'); s.hidden = !m; s.textContent = m || ''; }

/* ---------- sign in / out ---------- */
$('#fLogin').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#lgName').value.trim(), pin = $('#lgPin').value.trim(), b = $('#lgGo');
  $('#lgErr').textContent = ''; b.disabled = true; b.textContent = 'Checking…';
  try {
    const r = await api('login', {}, pin, name);
    S.auth = { name, pin, role: r.role }; saveAuth(S.auth, $('#lgRemember').checked);
    $('#lgPin').value = ''; start();
  } catch (err) { $('#lgErr').textContent = err.message; }
  b.disabled = false; b.textContent = 'Sign in';
});
function signOut() { clearAuth(); S.auth = null; S.data = null; $('#app').hidden = true; $('#login').hidden = false; $('#signOut').hidden = true; document.body.classList.remove('member', 'officer'); }
$('#signOut').addEventListener('click', signOut);

function start() {
  $('#login').hidden = true; $('#app').hidden = false; $('#signOut').hidden = false;
  document.body.classList.toggle('member', !officer()); document.body.classList.toggle('officer', officer());
  $('#tabs').style.setProperty('--n', officer() ? 5 : 3);
  ['#inName', '#rqName'].forEach(s => { if (!$(s).value) $(s).value = S.auth.name; });
  route(); refresh();
}

/* ---------- routing ---------- */
const VIEWS = ['home', 'income', 'receipts', 'statements', 'bank'];
function route() {
  let v = location.hash.slice(1); if (!VIEWS.includes(v) || (!officer() && (v === 'statements' || v === 'bank'))) v = 'home';
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  document.querySelectorAll('nav.tabs a').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (v === 'statements' && S.data) loadStatement();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- data ---------- */
async function refresh() {
  status(S.data ? '' : 'Loading the ministry records…');
  try { S.data = await api('load'); status(''); render(); $('#hUpdated').textContent = 'Updated ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); if ($('#v-statements').classList.contains('on')) loadStatement(); }
  catch (err) { status(err.message); }
}
$('#refresh').addEventListener('click', refresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.auth) refresh(); });

/* ---------- money rules ---------- */
// Ministry meetings: first Saturday of each month, except July and December.
function meetingIn(y, m) { if (m === 6 || m === 11) return null; const d = new Date(y, m, 1); d.setDate(1 + (6 - d.getDay() + 7) % 7); return fmt(d); }
function nextMeeting(from) { const f = parse(from); for (let i = 0; i < 14; i++) { const d = new Date(f.getFullYear(), f.getMonth() + i, 1), m = meetingIn(d.getFullYear(), d.getMonth()); if (m && m >= from) return m; } return null; }
function payBy(r) { const d15 = addDays(r.submittedDate, 15), m = nextMeeting(r.submittedDate); return (m && m < d15) ? m : d15; }
function reqState(r) {
  if (r.status === 'paid') return ['Paid ' + nice(r.paidDate) + (r.checkNo ? ' · check ' + r.checkNo : ''), 'ok'];
  if (r.status === 'denied') return ['Not approved', 'warn'];
  const due = payBy(r), late = today() > due;
  if (r.status === 'approved') return [(late ? 'Overdue · was due ' : 'Approved · pay by ') + nice(due), late ? 'warn' : 'pur'];
  return ['Waiting for approval · pay by ' + nice(due), late ? 'warn' : ''];
}

/* ---------- render ---------- */
function render() { if (!S.data) return; renderHome(); renderIncome(); renderReqs(); if (officer()) { renderArchive(); renderBank(); renderResend(); renderSettings(); } }

function renderHome() {
  const d = S.data, inc = d.income, req = d.requests;
  const pendInc = inc.filter(x => x.status !== 'confirmed'), wait = req.filter(x => x.status === 'submitted'), appr = req.filter(x => x.status === 'approved');
  if (officer()) {
    $('#hLabel').textContent = 'Book balance today';
    $('#hBal').textContent = money(d.balance);
    $('#hBalNote').textContent = d.settings.startDate ? 'Since ' + nice(d.settings.startDate) + ', from confirmed income and paid reimbursements' : 'Set the opening balance under Bank';
    const m = thisMonth(), inM = x => (x || '').slice(0, 7) === m;
    const k = [['Income this month', money(sum(inc.filter(x => x.status === 'confirmed' && inM(x.date))))], ['Paid out this month', money(sum(req.filter(x => x.status === 'paid' && inM(x.paidDate))))], ['Waiting on treasurer', money(sum(pendInc))], ['Owed to members', money(sum(wait) + sum(appr))]];
    $('#hKpis').innerHTML = k.map(([a, b]) => `<div class="kpi"><b>${esc(b)}</b><span>${esc(a)}</span></div>`).join('');
    const todo = [];
    const late = [...wait, ...appr].filter(r => today() > payBy(r));
    if (late.length) todo.push(['warn', `${late.length} reimbursement${late.length > 1 ? 's are' : ' is'} past the pay-by date`, '#receipts']);
    if (wait.length) todo.push(['', `${wait.length} check request${wait.length > 1 ? 's' : ''} waiting for approval`, '#receipts']);
    if (appr.length) todo.push(['pur', `${appr.length} approved request${appr.length > 1 ? 's' : ''} waiting for a check`, '#receipts']);
    if (pendInc.length) todo.push(['', `${pendInc.length} income entr${pendInc.length > 1 ? 'ies' : 'y'} waiting for the treasurer to confirm`, '#income']);
    const lm = fmt(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)).slice(0, 7);
    if (!(d.bank || []).some(b => b.month === lm)) todo.push(['', `${monthName(lm)} bank statement not uploaded yet`, '#bank']);
    if (!d.settings.treasurerEmail) todo.push(['warn', 'Officer emails are not set, so no alerts are being sent', '#bank']);
    $('#hTodoTitle').textContent = 'Needs attention';
    $('#hTodo').innerHTML = todo.length ? todo.map(([c, t, h]) => `<a class="item" href="${h}" style="text-decoration:none;color:inherit"><div class="top"><span>${esc(t)}</span><span class="chip ${c}">Open</span></div></a>`).join('') : '<div class="empty">All caught up.</div>';
  } else {
    $('#hLabel').textContent = 'Welcome';
    $('#hBal').textContent = S.auth.name.split(' ')[0];
    $('#hBalNote').textContent = 'Turn in income or submit a receipt for reimbursement.';
    $('#hKpis').innerHTML = '';
    const me = S.auth.name.toLowerCase();
    const mine = req.filter(r => (r.requester || '').toLowerCase() === me).sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || '')).slice(0, 5);
    $('#hTodoTitle').textContent = 'Your check requests';
    $('#hTodo').innerHTML = mine.length ? mine.map(r => { const [t, c] = reqState(r); return `<a class="item" href="#receipts" style="text-decoration:none;color:inherit"><div class="top"><span class="amt">${money(r.amount)}</span><span class="chip ${c}">${esc(t)}</span></div><div class="muted">${esc(r.vendor)} · submitted ${esc(nice(r.submittedDate))}</div></a>`; }).join('') : '<div class="empty">You have no check requests yet.</div>';
  }
}

function filters(el, key, opts) { $(el).innerHTML = opts.map(([v, l]) => `<button type="button" data-f="${v}" data-k="${key}" aria-pressed="${S[key] === v}">${l}</button>`).join(''); }

function renderIncome() {
  filters('#incFilters', 'incF', [['all', 'All'], ['pending', 'Waiting to confirm'], ['confirmed', 'Confirmed']]);
  const rows = S.data.income.filter(x => S.incF === 'all' || (S.incF === 'confirmed' ? x.status === 'confirmed' : x.status !== 'confirmed')).sort((a, b) => (b.date + b.recordedAt).localeCompare(a.date + a.recordedAt));
  $('#incList').innerHTML = rows.length ? rows.map(x => `<div class="item">
    <div class="top"><span class="amt">${money(x.amount)}</span><span class="chip ${x.status === 'confirmed' ? 'ok' : ''}">${x.status === 'confirmed' ? 'Confirmed by treasurer' : 'Waiting for treasurer'}</span></div>
    <div><b>${esc(x.turnedInBy)}</b> · ${esc(x.source)}${x.sourceOther ? ' (' + esc(x.sourceOther) + ')' : ''}</div>
    <div class="muted">Turned in ${esc(nice(x.date))} · ${esc(x.method)}${x.ref ? ' #' + esc(x.ref) : ''}${x.notes ? ' · ' + esc(x.notes) : ''}</div>
    ${x.status === 'confirmed' ? `<div class="muted">Received ${esc(nice(x.confirmedAt))} by ${esc(x.confirmedBy || 'the treasurer')}</div>` : ''}
    ${x.status !== 'confirmed' && officer() ? `<div class="acts"><button class="btn sm" data-act="confirm" data-id="${esc(x.id)}">Confirm received</button><button class="btn sm alt" data-act="delinc" data-id="${esc(x.id)}">Remove</button></div>` : ''}
  </div>`).join('') : '<div class="empty">No income recorded yet.</div>';
}

function renderReqs() {
  filters('#reqFilters', 'reqF', [['all', 'All'], ['submitted', 'Waiting'], ['approved', 'Approved'], ['paid', 'Paid'], ['denied', 'Not approved']]);
  const rows = S.data.requests.filter(x => S.reqF === 'all' || x.status === S.reqF).sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
  $('#reqList').innerHTML = rows.length ? rows.map(x => { const [t, c] = reqState(x); const ids = (x.receiptFileIds || '').split(',').filter(Boolean); return `<div class="item">
    <div class="top"><span class="amt">${money(x.amount)}</span><span class="chip ${c}">${esc(t)}</span></div>
    <div><b>${esc(x.requester)}</b> · ${esc(x.vendor)} · ${esc(x.category)}</div>
    <div class="muted">${esc(x.purpose)}</div>
    <div class="muted">Bought ${esc(nice(x.purchaseDate))} · submitted ${esc(nice(x.submittedDate))} · check to ${esc(x.payTo)}${x.contact ? ' · ' + esc(x.contact) : ''}</div>
    <div class="muted">${x.notifiedAt ? 'Officers emailed' : 'Officers not emailed yet'}${x.approvedBy ? ' · ' + (x.status === 'denied' ? 'declined' : 'approved') + ' by ' + esc(x.approvedBy) : ''}${x.denyReason ? ' · ' + esc(x.denyReason) : ''}</div>
    <div class="acts">
      ${ids.map((id, i) => `<button class="btn sm alt" data-act="file" data-id="${esc(id)}">Receipt${ids.length > 1 ? ' ' + (i + 1) : ''}</button>`).join('')}
      ${x.status === 'submitted' && officer() ? `<button class="btn sm" data-act="approve" data-id="${esc(x.id)}">Approve</button><button class="btn sm alt" data-act="deny" data-id="${esc(x.id)}">Decline</button>` : ''}
      ${x.status === 'approved' && officer() ? `<button class="btn sm pur" data-act="pay" data-id="${esc(x.id)}">Mark check paid</button>` : ''}
    </div></div>`; }).join('') : '<div class="empty">No check requests yet.</div>';
}

function stmtHTML(s) {
  const tr = o => Object.entries(o).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${money(v)}</td></tr>`).join('') || '<tr><td class="muted">None</td><td></td></tr>';
  return `<div class="stmt">
  <div style="display:flex;gap:12px;align-items:center"><img src="logo.png" alt="" style="width:54px;height:54px;border-radius:10px;background:#fff;padding:3px"><div><h3>Statement of activity · ${esc(monthName(s.month))}</h3><div class="muted">OBBC Health &amp; Fitness Ministry · built from current records</div></div></div>
  <div class="grid"><div><b>${money(s.opening)}</b><span>Beginning balance</span></div><div><b>${money(s.income)}</b><span>Income received</span></div><div><b>${money(s.expenses)}</b><span>Paid out</span></div><div><b>${money(s.closing)}</b><span>Ending balance</span></div></div>
  <table><thead><tr><th>Income by source</th><th class="n">Amount</th></tr></thead><tbody>${tr(s.incomeBySource)}<tr class="tot"><td>Total income</td><td class="n">${money(s.income)}</td></tr></tbody></table>
  <table style="margin-top:14px"><thead><tr><th>Expenses by category</th><th class="n">Amount</th></tr></thead><tbody>${tr(s.expensesByCategory)}<tr class="tot"><td>Total expenses</td><td class="n">${money(s.expenses)}</td></tr></tbody></table>
  <table style="margin-top:14px"><thead><tr><th>Bank reconciliation</th><th class="n"></th></tr></thead><tbody>
    <tr><td>Ending balance per books</td><td class="n">${money(s.closing)}</td></tr>
    <tr><td>Ending balance per bank statement</td><td class="n">${s.bankEnding == null ? 'Not uploaded' : money(s.bankEnding)}</td></tr>
    <tr class="tot"><td>Difference</td><td class="n">${s.difference == null ? '—' : money(s.difference)}</td></tr></tbody></table>
  ${s.difference ? `<p class="note" style="margin-top:10px">The bank and the books differ by ${money(s.difference)}. Common causes: income not yet confirmed, checks not yet cashed, or bank fees not recorded.</p>` : ''}
  <p class="muted" style="margin-top:12px">Outstanding at month end: ${s.pendingIncomeCount} unconfirmed income entr${s.pendingIncomeCount === 1 ? 'y' : 'ies'} (${money(s.pendingIncome)}) and ${s.unpaidCount} unpaid check request${s.unpaidCount === 1 ? '' : 's'} (${money(s.unpaidRequests)}).</p>
  <div class="scroll"><table class="stack" style="margin-top:10px"><thead><tr><th>Date</th><th>Income from</th><th>Source</th><th class="n">Amount</th></tr></thead><tbody>${s.incomeItems.map(i => `<tr><td>${esc(nice(i.date))}</td><td>${esc(i.from)}</td><td>${esc(i.source)}</td><td class="n">${money(i.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No income this month</td></tr>'}</tbody></table></div>
  <div class="scroll"><table class="stack" style="margin-top:10px"><thead><tr><th>Date paid</th><th>Paid to</th><th>Category</th><th>Check</th><th class="n">Amount</th></tr></thead><tbody>${s.expenseItems.map(i => `<tr><td>${esc(nice(i.date))}</td><td>${esc(i.payTo)}</td><td>${esc(i.category)}</td><td>${esc(i.checkNo)}</td><td class="n">${money(i.amount)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No payments this month</td></tr>'}</tbody></table></div>
  </div>`;
}
async function loadStatement() {
  const ym = $('#stMonth').value || thisMonth();
  $('#stView').innerHTML = '<div class="empty">Building the statement…</div>';
  try { S.stmt = await api('statement', { month: ym }); $('#stView').innerHTML = stmtHTML(S.stmt); }
  catch (err) { $('#stView').innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}
function renderArchive() {
  const rows = [...(S.data.statements || [])].sort((a, b) => b.month.localeCompare(a.month));
  $('#stArchive').innerHTML = rows.length ? rows.map(s => `<div class="item"><div class="top"><b>${esc(monthName(s.month))}</b><span class="chip ${s.emailedAt ? 'ok' : ''}">${s.emailedAt ? 'Emailed ' + esc(nice(s.emailedAt)) : 'Saved'}</span></div>
    <div class="muted">Beginning ${money(s.opening)} · income ${money(s.income)} · paid out ${money(s.expenses)} · ending ${money(s.closing)}</div>
    <div class="acts"><button class="btn sm" data-act="file" data-id="${esc(s.pdfFileId)}">Open PDF</button></div></div>`).join('') : '<div class="empty">No saved statements yet. The first one is saved on the 1st of next month.</div>';
}
function renderBank() {
  const rows = [...(S.data.bank || [])].sort((a, b) => b.month.localeCompare(a.month));
  $('#bkList').innerHTML = rows.length ? rows.map(b => { const ids = (b.fileIds || '').split(',').filter(Boolean); return `<div class="item"><div class="top"><b>${esc(monthName(b.month))}</b><span class="amt">${money(b.endingBalance)}</span></div>
    <div class="muted">Beginning ${money(b.beginningBalance)} · ending ${money(b.endingBalance)} · uploaded ${esc(nice(b.uploadedAt))} by ${esc(b.uploadedBy)}</div>
    <div class="acts">${ids.map((id, i) => `<button class="btn sm alt" data-act="file" data-id="${esc(id)}">File${ids.length > 1 ? ' ' + (i + 1) : ''}</button>`).join('')}</div></div>`; }).join('') : '<div class="empty">No bank statements uploaded yet.</div>';
}
const OFFICERS = [['treasurer', 'Treasurer'], ['president', 'President'], ['vicePresident', 'Vice president'], ['secretary', 'Secretary'], ['pastor', 'Pastor']];
function renderResend() {
  const sel = $('#rsMonth'), keep = sel.value, rows = [...(S.data.statements || [])].sort((a, b) => b.month.localeCompare(a.month));
  sel.innerHTML = rows.length ? rows.map(r => `<option value="${esc(r.month)}">${esc(monthName(r.month))}${r.emailedAt ? ' · first sent ' + esc(nice(r.emailedAt)) : ''}</option>`).join('') : '<option value="">No saved statements yet</option>';
  if (rows.some(r => r.month === keep)) sel.value = keep;
  const st = S.data.settings, box = $('#rsWho');
  if (!box.children.length) box.innerHTML = OFFICERS.map(([k, l]) => `<label class="check" style="margin:0"><input type="checkbox" id="rs-${k}" value="${k}"> <span id="rsl-${k}"></span></label>`).join('');
  OFFICERS.forEach(([k, l]) => { const em = st[k + 'Email'] || '', cb = $('#rs-' + k); $('#rsl-' + k).textContent = l + (em ? ' (' + em + ')' : ' (no email saved)'); cb.disabled = !em; if (!em) cb.checked = false; });
  $('#rsSend').disabled = !rows.length;
  $('#rsNote').textContent = rows.length ? 'The statement is sent exactly as it was saved, as a PDF attachment.' : 'Statements appear here once one has been saved, on the 1st of each month or from the Statements tab.';
}
$('#rsAll').addEventListener('click', () => { const boxes = [...document.querySelectorAll('#rsWho input:not(:disabled)')], all = boxes.every(b => b.checked); boxes.forEach(b => b.checked = !all); });
$('#fResend').addEventListener('submit', e => { e.preventDefault();
  const roles = [...document.querySelectorAll('#rsWho input:checked')].map(b => b.value), month = $('#rsMonth').value;
  if (!month) return toast('There is no saved statement to resend yet.');
  if (!roles.length) return toast('Choose at least one officer.');
  busy($('#rsSend'), 'Sending…', async () => { const r = await api('resendStatement', { month, roles }); toast(monthName(month) + ' statement sent to ' + r.emailedTo); document.querySelectorAll('#rsWho input').forEach(b => b.checked = false); });
});

function renderSettings() {
  const st = S.data.settings, f = $('#fSet');
  if (f.dataset.dirty) return;
  $('#sMeet').textContent = parse(nextMeeting(today())).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); $('#sBal').value = st.startBalance ?? ''; $('#sStart').value = st.startDate || '';
  $('#sTre').value = st.treasurerEmail || ''; $('#sPre').value = st.presidentEmail || ''; $('#sVp').value = st.vicePresidentEmail || ''; $('#sSec').value = st.secretaryEmail || ''; $('#sPas').value = st.pastorEmail || 'servant.first@gmail.com';
  $('#sUrl').value = st.appUrl || '';
}
$('#fSet').addEventListener('input', e => e.currentTarget.dataset.dirty = 1);

/* ---------- modal ---------- */
function openModal(html) { $('#sheet').innerHTML = html; $('#modal').classList.add('on'); $('#sheet').querySelector('input,button')?.focus(); }
function closeModal() { $('#modal').classList.remove('on'); $('#sheet').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const hd = t => `<div class="hd"><h3>${esc(t)}</h3><button class="btn sm alt" data-close type="button">Close</button></div>`;

/* ---------- files ---------- */
const b64ToBlob = (b64, type) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
async function shrink(file) {
  if (!file.type.startsWith('image/')) return file;
  try { const bmp = await createImageBitmap(file); const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', .82)); } catch { return file; }
}
async function packFiles(list) {
  const out = [];
  for (const f of list) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf && !f.type.startsWith('image/')) throw new Error(f.name + ' is not a photo or PDF.');
    const b = isPdf ? f : await shrink(f);
    if (b.size > 15 * 1024 * 1024) throw new Error(f.name + ' is larger than 15 MB.');
    out.push({ name: f.name, type: isPdf ? 'application/pdf' : (b.type || 'image/jpeg'), data: await blobToB64(b) });
  }
  return out;
}
async function showFile(id, btn) {
  btn && (btn.disabled = true);
  try {
    const f = await api('getFile', { id });
    const url = URL.createObjectURL(b64ToBlob(f.data, f.type));
    if (f.type.startsWith('image/')) openModal(hd(f.name) + `<img src="${url}" alt="${esc(f.name)}">`);
    else openModal(hd(f.name) + `<p>This file is a PDF.</p><p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="${url}" target="_blank" rel="noopener">Open PDF</a><a class="btn alt" href="${url}" download="${esc(f.name)}">Save to phone</a></p>`);
  } catch (err) { toast(err.message); }
  btn && (btn.disabled = false);
}

/* ---------- forms ---------- */
$('#inDate').value = today(); $('#rqDate').value = today(); $('#stMonth').value = thisMonth();
// Bank statement months: October 2026 through September 2029.
{ const opts = []; for (let i = 0; i < 36; i++) { const d = new Date(2026, 9 + i, 1); opts.push(fmt(d).slice(0, 7)); }
  const last = fmt(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)).slice(0, 7);
  $('#bkMonth').innerHTML = '<option value="">Choose a month…</option>' + opts.map(v => `<option value="${v}"${v === last ? ' selected' : ''}>${monthName(v)}</option>`).join(''); }
$('#inSource').addEventListener('change', e => { $('#inOtherWrap').hidden = e.target.value !== 'Other'; });
$('#stMonth').addEventListener('change', loadStatement);

async function busy(btn, label, fn) { const old = btn.textContent; btn.disabled = true; btn.textContent = label; document.body.classList.add('loading'); try { await fn(); } catch (err) { toast(err.message); } btn.disabled = false; btn.textContent = old; document.body.classList.remove('loading'); }

$('#fIncome').addEventListener('submit', e => { e.preventDefault(); busy($('#inSave'), 'Saving…', async () => {
  await api('addIncome', { data: { turnedInBy: $('#inName').value.trim(), amount: r2(+$('#inAmount').value), date: $('#inDate').value, source: $('#inSource').value, sourceOther: $('#inSource').value === 'Other' ? $('#inOther').value.trim() : '', method: $('#inMethod').value, ref: $('#inRef').value.trim(), notes: $('#inNotes').value.trim() } });
  e.target.reset(); $('#inDate').value = today(); $('#inName').value = S.auth.name; $('#inOtherWrap').hidden = true;
  toast('Income recorded. The treasurer will confirm receipt.'); await refresh();
}); });

$('#fReq').addEventListener('submit', e => { e.preventDefault(); busy($('#rqSave'), 'Uploading…', async () => {
  const files = await packFiles([...$('#rqFiles').files]);
  const r = await api('addRequest', { files, data: { requester: $('#rqName').value.trim(), contact: $('#rqContact').value.trim(), amount: r2(+$('#rqAmount').value), purchaseDate: $('#rqDate').value, vendor: $('#rqVendor').value.trim(), category: $('#rqCat').value, purpose: $('#rqPurpose').value.trim(), payTo: $('#rqPayTo').value.trim() } });
  e.target.reset(); $('#rqDate').value = today(); $('#rqName').value = S.auth.name;
  toast(r.emailed ? 'Submitted. The officers have been emailed. Pay by ' + nice(r.payBy) + '.' : 'Submitted. Pay by ' + nice(r.payBy) + '.'); await refresh();
}); });

$('#fBank').addEventListener('submit', e => { e.preventDefault(); busy($('#bkSave'), 'Uploading…', async () => {
  const files = await packFiles([...$('#bkFile').files]);
  await api('addBank', { files, data: { month: $('#bkMonth').value, beginningBalance: r2(+$('#bkBegin').value), endingBalance: r2(+$('#bkEnd').value) } });
  e.target.reset(); toast('Bank statement uploaded.'); await refresh();
}); });

$('#fSet').addEventListener('submit', e => { e.preventDefault(); busy($('#sSave'), 'Saving…', async () => {
  S.data.settings = await api('saveSettings', { data: { startBalance: $('#sBal').value || '0', startDate: $('#sStart').value, treasurerEmail: $('#sTre').value.trim(), presidentEmail: $('#sPre').value.trim(), vicePresidentEmail: $('#sVp').value.trim(), secretaryEmail: $('#sSec').value.trim(), pastorEmail: $('#sPas').value.trim(), appUrl: $('#sUrl').value.trim() } });
  delete $('#fSet').dataset.dirty; toast('Settings saved.'); await refresh();
}); });

$('#stPdf').addEventListener('click', e => busy(e.currentTarget, 'Making PDF…', async () => {
  const f = await api('statementPdf', { month: $('#stMonth').value || thisMonth() });
  const url = URL.createObjectURL(b64ToBlob(f.data, f.type));
  openModal(hd('Statement ready') + `<p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="${url}" target="_blank" rel="noopener">Open PDF</a><a class="btn alt" href="${url}" download="${esc(f.name)}">Save to phone</a></p>`);
}));
$('#stSave').addEventListener('click', () => { const ym = $('#stMonth').value || thisMonth(); openModal(hd('Save and email ' + monthName(ym) + '?') + `<p>This saves the statement to the archive and emails the PDF to the treasurer, president, vice president and secretary.</p><p style="display:flex;gap:8px"><button class="btn" data-act="saveSt" data-id="${esc(ym)}" type="button">Save and email</button><button class="btn alt" data-close type="button">Cancel</button></p>`); });

/* ---------- list actions ---------- */
document.addEventListener('click', async e => {
  const f = e.target.closest('[data-f]'); if (f) { S[f.dataset.k] = f.dataset.f; f.dataset.k === 'incF' ? renderIncome() : renderReqs(); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const id = a.dataset.id, act = a.dataset.act, find = arr => arr.find(x => x.id === id);
  const run = (label, fn) => busy(a, label, fn);
  if (act === 'file') return showFile(id, a);
  if (act === 'confirm') return run('Saving…', async () => { await api('confirmIncome', { id }); toast('Receipt confirmed.'); await refresh(); });
  if (act === 'delinc') return openModal(hd('Remove this income entry?') + `<p>This deletes the unconfirmed entry for ${money(find(S.data.income).amount)}. The removal is kept in the Log tab.</p><p style="display:flex;gap:8px"><button class="btn" data-act="delinc2" data-id="${esc(id)}" type="button">Remove</button><button class="btn alt" data-close type="button">Keep it</button></p>`);
  if (act === 'delinc2') return run('Removing…', async () => { await api('removeIncome', { id }); closeModal(); toast('Entry removed.'); await refresh(); });
  if (act === 'approve') return run('Saving…', async () => { await api('approve', { id }); toast('Approved. Pay by ' + nice(payBy(find(S.data.requests))) + '.'); await refresh(); });
  if (act === 'deny') return openModal(hd('Decline this request?') + `<label for="dnWhy">Reason (shown on the request)</label><input id="dnWhy"><p style="display:flex;gap:8px;margin-top:12px"><button class="btn" data-act="deny2" data-id="${esc(id)}" type="button">Decline</button><button class="btn alt" data-close type="button">Cancel</button></p>`);
  if (act === 'deny2') return run('Saving…', async () => { await api('deny', { id, reason: $('#dnWhy').value.trim() }); closeModal(); toast('Request declined.'); await refresh(); });
  if (act === 'pay') { const r = find(S.data.requests); return openModal(hd('Record check payment') + `<p>${money(r.amount)} to ${esc(r.payTo)}</p><div class="row"><div><label for="pyNo">Check number</label><input id="pyNo" inputmode="numeric"></div><div><label for="pyDate">Date paid</label><input id="pyDate" type="date" value="${today()}"></div></div><p style="display:flex;gap:8px;margin-top:12px"><button class="btn" data-act="pay2" data-id="${esc(id)}" type="button">Save payment</button><button class="btn alt" data-close type="button">Cancel</button></p>`); }
  if (act === 'pay2') return run('Saving…', async () => { await api('pay', { id, checkNo: $('#pyNo').value.trim(), paidDate: $('#pyDate').value || today() }); closeModal(); toast('Payment recorded.'); await refresh(); });
  if (act === 'saveSt') return run('Sending…', async () => { const r = await api('saveStatement', { month: id, email: true }); closeModal(); toast(r.emailedTo ? 'Saved and emailed to ' + r.emailedTo : 'Saved. Add officer emails under Bank to send it.'); await refresh(); });
});

/* ---------- install tip & boot ---------- */
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (!standalone) $('#installTip').textContent = ios ? 'Tip: tap the Share button, then "Add to Home Screen" to keep this app on your phone.' : 'Tip: open your browser menu and choose "Add to Home screen" or "Install app".';
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
S.auth = loadAuth();
if (S.auth) { $('#lgName').value = S.auth.name; start(); } else route();
})();
