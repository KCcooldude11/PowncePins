import { supabase } from './supabaseClient.js';

// Creator portal: sign-in, then four tabs (overview, sales, payouts, payment
// settings) rendered from GET /api/creator/summary.

// Shown on the Payouts tab. Keep in step with the creator agreement.
const PAYOUT_SCHEDULE = 'Royalties are paid by PayPal each month for the previous month’s sales, once your balance reaches $10. Smaller balances roll over.';

const $ = (selector) => document.querySelector(selector);

// Supabase reports failed sign-ins (e.g. Google) in the URL; show them instead of silently returning.
function takeAuthError() {
  const params = new URLSearchParams(location.hash.slice(1));
  new URLSearchParams(location.search).forEach((value, key) => params.set(key, value));
  const description = params.get('error_description') || params.get('error');
  if (!description) return '';
  const clean = new URLSearchParams(location.search);
  ['error', 'error_code', 'error_description'].forEach((key) => clean.delete(key));
  history.replaceState(null, '', `${location.pathname}${clean.toString() ? `?${clean}` : ''}`);
  return `Sign-in failed: ${description.replace(/\+/g, ' ')}`;
}
const authError = takeAuthError();
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const PORTAL_URL = `${window.location.origin}${window.location.pathname}`;
const PENDING_PAYPAL_KEY = 'pownce-pending-paypal-email';

let summary = null;
let session = null;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const formatPercent = (rate) => `${Math.round(Number(rate) * 1000) / 10}%`;

function show(view) {
  ['#cpLoading', '#cpSignIn', '#cpReset', '#cpNotCreator', '#cpApp'].forEach((id) => { $(id).hidden = id !== view; });
  $('#cpSignOut').hidden = !session || view === '#cpSignIn';
  $('#cpUser').textContent = session && view !== '#cpSignIn' ? session.user.email : '';
}

function setMessage(el, text, kind = 'error') {
  el.textContent = text;
  el.className = `cp-message ${text ? kind : ''}`;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

async function api(path, options = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers }
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

let loadingPortal = null;
let recovering = false;

function loadPortal() {
  if (!loadingPortal) loadingPortal = fetchPortal().finally(() => { loadingPortal = null; });
  return loadingPortal;
}

async function fetchPortal() {
  show('#cpLoading');
  const { ok, status, body } = await api('/api/creator/summary');
  if (recovering) return;
  if (status === 401) { show('#cpSignIn'); return; }
  if (status === 403) {
    $('#cpNotCreatorText').textContent = body.error || 'This account isn’t linked to a creator.';
    show('#cpNotCreator');
    return;
  }
  if (!ok) {
    show('#cpApp');
    $('#cpError').textContent = body.error || 'Your portal couldn’t load. Please refresh to try again.';
    return;
  }
  summary = body;
  renderAll();
  show('#cpApp');
  selectTab(location.hash.replace('#', '') || 'overview');
  resumePendingPaypalChange();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderAll() {
  const { creator, totals } = summary;
  $('#cpWelcome').textContent = `Hi, ${creator.name}`;
  $('#cpSubhead').textContent = summary.pins.length
    ? `You have ${summary.pins.length} pin${summary.pins.length === 1 ? '' : 's'} with Pownce Pins.`
    : 'Your pins will show up here once they’re added to the shop.';

  renderAlerts();
  $('#cpStats').innerHTML = [
    stat('Pins sold', totals.units.toLocaleString('en-US')),
    stat('Net sales', money.format(totals.netSales)),
    stat('Royalties earned', money.format(totals.royaltiesEarned)),
    stat('Balance owed', money.format(totals.balance), 'Paid out so far: ' + money.format(totals.paidOut), true)
  ].join('');
  renderPins();
  $('#cpRecentSales').innerHTML = salesTable(summary.sales.slice(0, 5), { compact: true });
  renderSalesTab();
  renderPayouts();
  renderSettings();
}

function stat(label, value, note = '', highlight = false) {
  return `<div class="cp-stat${highlight ? ' is-highlight' : ''}">
    <div class="cp-stat-label">${escapeHtml(label)}</div>
    <div class="cp-stat-value">${escapeHtml(value)}</div>
    ${note ? `<div class="cp-stat-note">${escapeHtml(note)}</div>` : ''}
  </div>`;
}

function renderAlerts() {
  const { creator } = summary;
  const alerts = [];
  if (!creator.paypalEmail) alerts.push('Add your PayPal email so we can pay your royalties.');
  if (creator.taxFormStatus === 'missing') alerts.push('We still need your tax form before we can send payouts.');
  $('#cpAlerts').innerHTML = alerts.length
    ? `<div class="cp-panel" style="border-color:var(--cp-warn);background:var(--cp-warn-bg)">
        <strong>To get paid:</strong>
        <ul style="margin:6px 0 10px;padding-left:20px">${alerts.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
        <button class="cp-btn small" type="button" data-goto="settings">Go to payment settings</button>
      </div>`
    : '';
}

function renderPins() {
  $('#cpPins').innerHTML = summary.pins.length
    ? summary.pins.map((pin) => `
      <article class="cp-pin">
        ${pin.imageUrl ? `<img src="${escapeHtml(pin.imageUrl)}" alt="" loading="lazy" />` : ''}
        <div>
          <h3>${escapeHtml(pin.title)}</h3>
          <dl>
            <dt>Sold</dt><dd>${pin.units.toLocaleString('en-US')}</dd>
            <dt>Royalties</dt><dd>${money.format(pin.royalties)}</dd>
            <dt>Rate</dt><dd>${formatPercent(pin.royaltyRate)}</dd>
          </dl>
        </div>
      </article>`).join('')
    : '<p class="cp-empty">No pins yet.</p>';
}

function saleStatus(sale) {
  if (sale.test) return '<span class="cp-badge">Test order</span>';
  if (sale.refundedQuantity >= sale.quantity || (sale.refundedAmount > 0 && sale.refundedAmount >= sale.netSales)) {
    return '<span class="cp-badge bad">Refunded</span>';
  }
  if (sale.refundedAmount > 0) return '<span class="cp-badge warn">Partly refunded</span>';
  if (sale.preorder) return '<span class="cp-badge good">Preorder</span>';
  return '<span class="cp-badge good">Sold</span>';
}

function salesTable(sales, { compact = false } = {}) {
  if (!sales.length) return '<p class="cp-empty">No sales yet. They’ll appear here as soon as orders come in.</p>';
  const rows = sales.map((sale) => `
    <tr class="${sale.test ? 'is-test' : ''}">
      <td>${formatDate(sale.orderedAt)}</td>
      ${compact ? '' : `<td>${escapeHtml(sale.orderName || '')}</td>`}
      <td>${escapeHtml(sale.pinTitle)}</td>
      <td class="num">${sale.quantity}</td>
      ${compact ? '' : `<td class="num">${money.format(sale.netSales - sale.refundedAmount)}</td>`}
      <td class="num">${money.format(sale.royalty)}</td>
      <td>${saleStatus(sale)}</td>
    </tr>`).join('');
  return `<table class="cp-table">
    <thead><tr>
      <th scope="col">Date</th>
      ${compact ? '' : '<th scope="col">Order</th>'}
      <th scope="col">Pin</th>
      <th scope="col" class="num">Qty</th>
      ${compact ? '' : '<th scope="col" class="num">Net sales</th>'}
      <th scope="col" class="num">Your royalty</th>
      <th scope="col">Status</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function filteredSales() {
  const pin = $('#cpPinFilter').value;
  return pin ? summary.sales.filter((sale) => sale.productId === pin) : summary.sales;
}

function renderSalesTab() {
  const filter = $('#cpPinFilter');
  const current = filter.value;
  filter.innerHTML = '<option value="">All pins</option>' + summary.pins
    .map((pin) => `<option value="${escapeHtml(pin.productId)}">${escapeHtml(pin.title)}</option>`).join('');
  filter.value = current;
  $('#cpSalesTable').innerHTML = salesTable(filteredSales());
  $('#cpDownload').disabled = !summary.sales.length;
}

function downloadCsv() {
  const header = ['Date', 'Order', 'Pin', 'Quantity', 'Refunded quantity', 'Net sales', 'Refunded', 'Royalty rate', 'Royalty', 'Preorder', 'Test order'];
  const cell = (value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = filteredSales().map((sale) => [
    sale.orderedAt.slice(0, 10), sale.orderName, sale.pinTitle, sale.quantity, sale.refundedQuantity,
    sale.netSales.toFixed(2), sale.refundedAmount.toFixed(2), sale.royaltyRate, sale.royalty.toFixed(2),
    sale.preorder ? 'yes' : 'no', sale.test ? 'yes' : 'no'
  ].map(cell).join(','));
  const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `pownce-pins-sales-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function renderPayouts() {
  const { totals, payouts } = summary;
  $('#cpPayoutStats').innerHTML = [
    stat('Balance owed', money.format(totals.balance), '', true),
    stat('Paid out', money.format(totals.paidOut)),
    stat('Royalties earned', money.format(totals.royaltiesEarned))
  ].join('');
  $('#cpPayoutSchedule').textContent = PAYOUT_SCHEDULE;
  $('#cpPayoutsTable').innerHTML = payouts.length
    ? `<table class="cp-table">
        <thead><tr><th scope="col">Date</th><th scope="col">For</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col" class="num">Amount</th></tr></thead>
        <tbody>${payouts.map((p) => `<tr>
          <td>${formatDate(p.paidAt)}</td>
          <td>${escapeHtml(p.period || '')}</td>
          <td>${escapeHtml(p.method === 'paypal' ? 'PayPal' : p.method)}</td>
          <td>${escapeHtml(p.reference || '')}</td>
          <td class="num">${money.format(p.amount)}</td>
        </tr>`).join('')}</tbody>
      </table>`
    : '<p class="cp-empty">No payouts yet.</p>';
}

function usesPassword() {
  return (session?.user?.identities || []).some((identity) => identity.provider === 'email');
}

function renderSettings() {
  const { creator } = summary;
  $('#cpPaypalCurrent').textContent = creator.paypalEmail || 'Not set';
  $('#cpPaypalUpdated').textContent = creator.paypalEmailUpdatedAt ? formatDate(creator.paypalEmailUpdatedAt) : '—';
  const taxLabels = {
    missing: '<span class="cp-badge warn">Not received</span>',
    received: '<span class="cp-badge">Received, being checked</span>',
    verified: '<span class="cp-badge good">On file</span>'
  };
  $('#cpTaxStatus').innerHTML = taxLabels[creator.taxFormStatus] || taxLabels.missing;
  $('#cpTaxHelp').hidden = creator.taxFormStatus === 'verified';
  $('#cpAccountEmail').textContent = creator.accountEmail || '';
  $('#cpRoyaltyRate').textContent = `${formatPercent(creator.royaltyRate)} of net pin sales${summary.pins.some((p) => p.royaltyRate !== creator.royaltyRate) ? ' (some pins have their own rate)' : ''}`;
  $('#cpJoined').textContent = formatDate(creator.joinedAt);
  $('#cpConfirmField').hidden = !usesPassword();
  $('#cpConfirmGoogle').hidden = usesPassword();
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function selectTab(name) {
  const tabs = ['overview', 'sales', 'payouts', 'settings'];
  const active = tabs.includes(name) ? name : 'overview';
  document.querySelectorAll('[data-tab]').forEach((tab) => {
    const selected = tab.dataset.tab === active;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== active; });
  if (location.hash !== `#${active}`) history.replaceState(null, '', `#${active}`);
}

document.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-tab]');
  if (tab) selectTab(tab.dataset.tab);
  const goto = event.target.closest('[data-goto]');
  if (goto) { selectTab(goto.dataset.goto); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});

$('.cp-tabs').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const index = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  selectTab(next.dataset.tab);
  next.focus();
});

$('#cpPinFilter').addEventListener('change', () => { $('#cpSalesTable').innerHTML = salesTable(filteredSales()); });
$('#cpDownload').addEventListener('click', downloadCsv);

// ---------------------------------------------------------------------------
// PayPal email change (needs a fresh sign-in)
// ---------------------------------------------------------------------------

async function savePaypalEmail(paypalEmail) {
  const message = $('#cpPaypalMessage');
  const { ok, body } = await api('/api/creator/settings', { method: 'POST', body: JSON.stringify({ paypalEmail }) });
  if (!ok) {
    setMessage(message, body.error || 'Couldn’t save. Please try again.');
    return false;
  }
  summary.creator.paypalEmail = body.paypalEmail;
  if (body.updatedAt) summary.creator.paypalEmailUpdatedAt = body.updatedAt;
  renderSettings();
  renderAlerts();
  $('#cpPaypalForm').reset();
  setMessage(message, body.unchanged ? 'That’s already your PayPal email.' : 'PayPal email saved.', 'success');
  return true;
}

$('#cpPaypalForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#cpPaypalMessage');
  const button = event.submitter || $('#cpPaypalForm button');
  const paypalEmail = $('#cpPaypalEmail').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail)) {
    setMessage(message, 'Enter a valid PayPal email address.');
    return;
  }
  setMessage(message, '');
  button.disabled = true;
  try {
    if (usesPassword()) {
      const password = $('#cpConfirmPassword').value;
      if (!password) { setMessage(message, 'Enter your password to confirm.'); return; }
      const { data, error } = await supabase.auth.signInWithPassword({ email: session.user.email, password });
      if (error) { setMessage(message, 'That password isn’t right.'); return; }
      session = data.session;
      await savePaypalEmail(paypalEmail);
    } else {
      // Google accounts confirm by signing in with Google again; we finish the change on return.
      sessionStorage.setItem(PENDING_PAYPAL_KEY, paypalEmail);
      await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${PORTAL_URL}#settings` } });
    }
  } finally {
    button.disabled = false;
  }
});

async function resumePendingPaypalChange() {
  const pending = sessionStorage.getItem(PENDING_PAYPAL_KEY);
  if (!pending) return;
  sessionStorage.removeItem(PENDING_PAYPAL_KEY);
  selectTab('settings');
  await savePaypalEmail(pending);
}

// ---------------------------------------------------------------------------
// Sign in, password reset, sign out
// ---------------------------------------------------------------------------

$('#cpSignInForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#cpSignInMessage');
  const email = $('#cpEmail').value.trim();
  const password = $('#cpPassword').value;
  if (!email || !password) { setMessage(message, 'Enter your email and password.'); return; }
  setMessage(message, '');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) setMessage(message, /invalid login/i.test(error.message)
    ? 'Email or password is incorrect. If you joined with Google, use Continue with Google.'
    : error.message);
});

$('#cpGoogle').addEventListener('click', () => {
  supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: PORTAL_URL } });
});

$('#cpForgot').addEventListener('click', async () => {
  const message = $('#cpSignInMessage');
  const email = $('#cpEmail').value.trim();
  if (!email) { setMessage(message, 'Enter your email above first, then click Forgot your password.'); return; }
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: PORTAL_URL });
  setMessage(message, error ? error.message : 'If that email has an account, a reset link is on its way.', error ? 'error' : 'success');
});

$('#cpResetForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#cpResetMessage');
  const password = $('#cpNewPassword').value;
  if (password.length < 8) { setMessage(message, 'Use at least 8 characters.'); return; }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) { setMessage(message, error.message); return; }
  setMessage(message, 'Password updated.', 'success');
  recovering = false;
  setTimeout(loadPortal, 800);
});

async function signOut() {
  await supabase.auth.signOut();
  session = null;
  summary = null;
  show('#cpSignIn');
}
$('#cpSignOut').addEventListener('click', signOut);
$('#cpSwitchAccount').addEventListener('click', signOut);

supabase.auth.onAuthStateChange((eventName, nextSession) => {
  session = nextSession;
  if (eventName === 'PASSWORD_RECOVERY') {
    recovering = true;
    show('#cpReset');
  } else if (eventName === 'SIGNED_IN' && !summary && !recovering) {
    loadPortal();
  } else if (eventName === 'SIGNED_OUT') {
    show('#cpSignIn');
  }
});

const { data } = await supabase.auth.getSession();
session = data.session;
if (!recovering) {
  if (session) loadPortal();
  else show('#cpSignIn');
  if (authError) setMessage($('#cpSignInMessage'), authError);
}
