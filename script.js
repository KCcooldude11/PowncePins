// Shared carousel state for all modals
let carouselImages = [];
let carouselIndex = 0;
const PRODUCTS = [
  {
    id: 'p000',
    blurb: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore.', // placeholder: short character bio for the homepage banner
    name: 'Rankless Story Enamel Pin',
    collectionName: 'Rankless',
    category: 'Story Pins',
    price: 40,
    stock: 100,
    image: 'assets/pins/POWNCE001.webp',
    featured: true,
    description: 'Rankless is a graphic novel. This is the March Pick.',
    newDrop: true,
    pinNumber: '001',
    storyName: 'Rankless',
    needsBacker: false
  },
  {
    id: 'p004',
    blurb: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Excepteur sint occaecat cupidatat non.', // placeholder: short character bio for the homepage banner
    name: 'Apple',
    category: 'Character Pins',
    price: 20,
    stock: 10,
    image: 'assets/pins/apple-001.webp',
    featured: true,
    description: '',
    newDrop: true,
    pinNumber: '001',
    characterName: 'Apple'
  },
  {
    id: 'p006',
    blurb: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Ut enim ad minim veniam, quis nostrud.', // placeholder: short character bio for the homepage banner
    name: 'Inuu',
    category: 'Character Pins',
    price: 20,
    stock: 100,
    image: 'assets/pins/inuu-002.webp',
    featured: true,
    description: '',
    newDrop: true,
    pinNumber: '002',
    characterName: 'Inuu'
  },
  {
    id: 'p007',
    blurb: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Duis aute irure dolor in reprehenderit.', // placeholder: short character bio for the homepage banner
    name: 'Kitty',
    category: 'Character Pins',
    price: 20,
    stock: 100,
    image: 'assets/pins/kitty-002.webp',
    featured: true,
    description: '',
    newDrop: true,
    pinNumber: '003',
    characterName: 'Kitty'
  }
];

// Retired pins: shown as Sold Out with a "Bring it back" button.
const SOLD_OUT_PRODUCT_IDS = new Set([]);

// NOTE: Checkout links and creator metadata loaders removed to restore
// previous stable rendering (these were added for Shopify/creator features).


const BRING_BACK_CAMPAIGN_MAP = {
  p004: 'apple-core'
};

const HOMEPAGE_TIERS = [
  { price: 475, unit: '$9.50 per pin', quantity: '50 custom pins', cta: 'Request Project' },
  { price: 600, unit: '$8.00 per pin', quantity: '75 custom pins', cta: 'Request Project' },
  { price: 700, unit: '$7.00 per pin', quantity: '100 custom pins', cta: 'Request Project' },
  { price: 995, unit: '$4.98 per pin', quantity: '200 custom pins', cta: 'Request Project' }
];

// Send the cart to Shopify: a Netlify function builds a Shopify cart from
// product ids and quantities and returns Shopify's hosted checkout URL.
let checkoutInFlight = false;

function showCheckoutError(message) {
  const footer = document.querySelector('#cartDrawer .cart-footer');
  if (!footer) {
    alert(message);
    return;
  }
  let el = footer.querySelector('#checkoutError');
  if (!el) {
    el = document.createElement('p');
    el.id = 'checkoutError';
    el.className = 'checkout-error';
    el.setAttribute('role', 'alert');
    footer.appendChild(el);
  }
  el.textContent = message;
}

async function startCheckout(items) {
  if (checkoutInFlight || !items.length) return;
  checkoutInFlight = true;
  const buttons = document.querySelectorAll('#checkoutBtn, [data-buy]');
  buttons.forEach((btn) => { btn.disabled = true; });
  const checkoutBtn = document.querySelector('#checkoutBtn');
  const checkoutLabel = checkoutBtn ? checkoutBtn.textContent : '';
  if (checkoutBtn) checkoutBtn.textContent = 'Starting checkout...';
  showCheckoutError('');

  try {
    const res = await fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: items.map((item) => ({ id: item.id, qty: item.qty })),
        shipping: state.shipChoice
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
      return;
    }
    throw new Error(data.error || 'Could not start checkout. Please try again.');
  } catch (err) {
    console.error('Checkout error:', err);
    setCartOpen(true);
    showCheckoutError(err.message || 'Could not start checkout. Please try again.');
  } finally {
    checkoutInFlight = false;
    buttons.forEach((btn) => { btn.disabled = false; });
    if (checkoutBtn) checkoutBtn.textContent = checkoutLabel;
  }
}

// Live price, stock and preorder details from Shopify (via /api/pin-status).
// Shopify is the source of truth; the PRODUCTS list above is the fallback.
window.PIN_STATUS = {};

// The last pin status is remembered in the browser, so a refresh can draw the
// right pins instantly and then quietly check Shopify for changes.
const PIN_STATUS_CACHE_KEY = 'pownce-pin-status-v1';
const PIN_STATUS_CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function applyPinStatus(pins) {
  window.PIN_STATUS = pins || {};
  PRODUCTS.forEach((product) => {
    const status = window.PIN_STATUS[product.id];
    if (!status) return;
    if (typeof status.price === 'number') product.price = status.price;
    if (typeof status.quantityAvailable === 'number') product.stock = status.quantityAvailable;
  });
}

// Returns true when cached status was found and applied.
function primePinStatusFromCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(PIN_STATUS_CACHE_KEY) || 'null');
    if (!saved || !saved.pins || Date.now() - saved.savedAt > PIN_STATUS_CACHE_MAX_AGE_MS) return false;
    applyPinStatus(saved.pins);
    return true;
  } catch (e) {
    return false;
  }
}

async function loadPinStatus() {
  try {
    const res = await fetch('/api/pin-status');
    if (!res.ok) return;
    const data = await res.json();
    applyPinStatus(data.pins);
    try {
      localStorage.setItem(PIN_STATUS_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), pins: window.PIN_STATUS }));
    } catch (e) {
      // storage full or blocked: the page still works, just without the instant redraw
    }
  } catch (e) {
    console.warn('Could not load live pin status', e);
  }
}

function getPinStatus(product) {
  return (window.PIN_STATUS && window.PIN_STATUS[product.id]) || null;
}

function getPreorder(product) {
  const status = getPinStatus(product);
  if (!status || !status.preorder) return null;
  const preorder = status.preorder;
  // Re-check the window in the browser so a page left open flips on time.
  const now = Date.now();
  let state = 'open';
  if (preorder.startsAt && new Date(preorder.startsAt).getTime() > now) state = 'upcoming';
  else if (preorder.endsAt && new Date(preorder.endsAt).getTime() <= now) state = 'closed';
  return { ...preorder, state };
}

// "2027-06-05" -> "June 5, 2027" (a date with no time zone)
function formatShipDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric'
  });
}

// Preorder windows are set in Pacific time in Shopify.
function formatWindowDate(dateTime) {
  return new Date(dateTime).toLocaleDateString('en-US', {
    timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric', year: 'numeric'
  });
}

function preorderNoteHtml(product) {
  const preorder = getPreorder(product);
  if (!preorder) return '';
  const parts = [];
  if (preorder.state === 'upcoming') {
    parts.push('<strong>Coming soon</strong>');
    if (preorder.startsAt) parts.push(`Preorders open ${formatWindowDate(preorder.startsAt)}`);
  } else if (preorder.state === 'closed') {
    parts.push('<strong>Preorder closed</strong>');
  } else {
    parts.push('<strong>Preorder</strong>');
    if (preorder.endsAt) parts.push(`Closes ${formatWindowDate(preorder.endsAt)}`);
  }
  if (preorder.shipDate && preorder.state !== 'closed') parts.push(`Ships by ${formatShipDate(preorder.shipDate)}`);
  return `<p class="preorder-note preorder-${preorder.state}">${parts.join(' · ')}</p>`;
}

// ---------------------------------------------------------------------------
// Preorder countdowns
//   card badge:  "Closes in 4d 12:03:22" / "Opens in 95d 04:10:00"
//                turns red as "Last day · 05:12:09" in the final 24 hours
//   pop-up panel: big Days / Hours / Mins / Secs tiles plus the ship-by date
// Times come from the Shopify preorder dates (see getPreorder).
// ---------------------------------------------------------------------------

function countdownTarget(product) {
  const preorder = getPreorder(product);
  if (!preorder) return null;
  if (preorder.state === 'open' && preorder.endsAt) return { kind: 'close', at: preorder.endsAt, preorder };
  if (preorder.state === 'upcoming' && preorder.startsAt) return { kind: 'open', at: preorder.startsAt, preorder };
  return null;
}

function countdownParts(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    mins: Math.floor((total % 3600) / 60),
    secs: total % 60
  };
}

const pad2 = (n) => String(n).padStart(2, '0');

// "December 5, 11:59 PM PST"
function formatWindowDateTime(dateTime) {
  return new Date(dateTime).toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }).replace(' at ', ', ');
}

function badgeText(at, kind, now = Date.now()) {
  const remain = new Date(at).getTime() - now;
  const t = countdownParts(remain);
  const clock = `${pad2(t.hours)}:${pad2(t.mins)}:${pad2(t.secs)}`;
  const urgent = kind === 'close' && remain > 0 && remain < 24 * 3600 * 1000;
  if (remain <= 0) return { text: kind === 'close' ? 'Preorder closed' : 'Open now', urgent: false };
  if (urgent) return { text: `Last day \u00b7 ${clock}`, urgent };
  const label = kind === 'close' ? 'Closes in' : 'Opens in';
  return { text: t.days > 0 ? `${label} ${t.days}d ${clock}` : `${label} ${clock}`, urgent };
}

function countdownBadgeHtml(product) {
  const preorder = getPreorder(product);
  if (preorder && preorder.state === 'closed') {
    return '<span class="pin-countdown is-closed">Preorder closed</span>';
  }
  const target = countdownTarget(product);
  if (!target) return '';
  const initial = badgeText(target.at, target.kind);
  const kindClass = product.category === 'Character Pins' ? ' is-character' : '';
  return `<span class="pin-countdown is-${target.kind}${kindClass}${initial.urgent ? ' is-urgent' : ''}" data-countdown-at="${target.at}" data-countdown-kind="${target.kind}" data-countdown-style="badge" aria-live="off">${initial.text}</span>`;
}

function countdownPanelHtml(product) {
  const target = countdownTarget(product);
  if (!target) return '';
  const heading = target.kind === 'close'
    ? `Preorder closes ${formatWindowDateTime(target.at)}`
    : `Preorders open ${formatWindowDateTime(target.at)}`;
  const ship = target.preorder.shipDate
    ? `<div class="countdown-ship"><span>Preorder item · estimated shipping</span><strong>By ${formatShipDate(target.preorder.shipDate)}</strong></div>`
    : '';
  return `
    <div class="countdown-panel is-${target.kind}${product.category === 'Character Pins' ? ' is-character' : ''}">
      <p class="countdown-panel-title">${heading}</p>
      <div class="jelly-countdown" data-countdown-at="${target.at}" data-countdown-kind="${target.kind}" data-countdown-style="jelly" role="timer"></div>
      ${ship}
    </div>`;
}

const JELLY_UNITS = ['Days', 'Hours', 'Mins', 'Secs'];

function renderJelly(el, t) {
  const groups = [String(t.days).padStart(2, '0'), pad2(t.hours), pad2(t.mins), pad2(t.secs)];
  const shape = groups.map((g) => g.length).join(',');
  if (el.dataset.jellyShape !== shape) {
    el.dataset.jellyShape = shape;
    el.innerHTML = groups.map((g, i) => `
      <div class="jelly-unit">
        <div class="jelly-digits">${'<span class="jelly-slot"><span class="jelly-digit"></span></span>'.repeat(g.length)}</div>
        <small>${JELLY_UNITS[i]}</small>
      </div>`).join('<span class="jelly-sep" aria-hidden="true"><span>:</span></span>');
    el.setAttribute('aria-label', `${t.days} days, ${t.hours} hours, ${t.mins} minutes left`);
  }
  const digits = el.querySelectorAll('.jelly-digit');
  groups.join('').split('').forEach((ch, i) => {
    const digit = digits[i];
    if (!digit || digit.textContent === ch) return;
    const first = digit.textContent === '';
    digit.textContent = ch;
    if (first) return; // no hop on the first paint
    digit.classList.remove('is-hopping');
    void digit.offsetWidth; // restart the animation
    digit.classList.add('is-hopping');
  });
  if (t.secs === 0) el.setAttribute('aria-label', `${t.days} days, ${t.hours} hours, ${t.mins} minutes left`);
}

function updateCountdowns() {
  const now = Date.now();
  document.querySelectorAll('[data-countdown-at]').forEach((el) => {
    const remain = new Date(el.dataset.countdownAt).getTime() - now;
    const kind = el.dataset.countdownKind;
    if (remain > 0) el.dataset.countdownLive = '1';

    // The window just opened or closed while the page was open: reload once so
    // buttons, sections and badges all switch over together.
    if (remain <= 0 && el.dataset.countdownLive === '1' && !window._countdownReloading) {
      window._countdownReloading = true;
      setTimeout(() => window.location.reload(), 1500);
    }

    const t = countdownParts(remain);
    if (el.dataset.countdownStyle === 'jelly') {
      renderJelly(el, t);
      return;
    }

    const badge = badgeText(el.dataset.countdownAt, kind, now);
    el.classList.toggle('is-urgent', badge.urgent);
    el.textContent = badge.text;
  });
}

function startCountdowns() {
  if (window._countdownInterval) clearInterval(window._countdownInterval);
  updateCountdowns();
  window._countdownInterval = setInterval(updateCountdowns, 1000);
}

// Load drop schedule data (drops.json)
async function loadDrops() {
  try {
    const res = await fetch('/drops.json');
    if (res.ok) {
      window.DROPS = await res.json();
    } else {
      window.DROPS = {};
    }
  } catch (e) {
    window.DROPS = {};
    console.warn('Could not load drops.json', e);
  }
}

function getDropFor(productId) {
  if (!window.DROPS) return null;
  return window.DROPS[productId] || null;
}

function dropTimerHtml(product) {
  const drop = getDropFor(product.id);
  if (!drop) return '';
  try {
    const start = new Date(drop.startedAt);
    const end = new Date(start.getTime() + (parseFloat(drop.durationHours || 0) * 3600 * 1000));
    return `
      <div class="drop-timer" data-drop-start="${start.toISOString()}" data-drop-end="${end.toISOString()}">
        <span class="countdown" data-countdown></span>
      </div>
    `;
  } catch (e) {
    return '';
  }
}

function startDropTimers() {
  if (window._dropTimerInterval) {
    clearInterval(window._dropTimerInterval);
  }

  function updateAll() {
    const nodes = document.querySelectorAll('[data-countdown]');
    const now = Date.now();
    nodes.forEach((el) => {
      const parent = el.closest('[data-drop-end]') || el.closest('[data-drop-start]');
      const endAttr = parent && parent.getAttribute('data-drop-end');
      const startAttr = parent && parent.getAttribute('data-drop-start');
      if (!endAttr || !startAttr) return;
      const end = new Date(endAttr).getTime();
      const start = new Date(startAttr).getTime();
      if (now < start) {
        const remain = start - now;
        const hrs = Math.floor(remain / (1000 * 60 * 60));
        const mins = Math.floor((remain % (1000 * 60 * 60)) / (1000 * 60));
        const secs = Math.floor((remain % (1000 * 60)) / 1000);
        el.textContent = `Starts in ${hrs}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
      } else if (now >= start && now < end) {
        const remain = end - now;
        const hrs = Math.floor(remain / (1000 * 60 * 60));
        const mins = Math.floor((remain % (1000 * 60 * 60)) / (1000 * 60));
        const secs = Math.floor((remain % (1000 * 60)) / 1000);
        el.textContent = `${hrs}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
      } else {
        el.innerHTML = '<span class="drop-ended">Ended</span>';
      }
    });
  }

  updateAll();
  window._dropTimerInterval = setInterval(updateAll, 1000);
}

const CUSTOM_QUOTES = [
  {
    text: '“Our convention run sold out in one weekend — packaging and quality were incredible.”',
    by: '— Event Organizer, Midwest Fandom Expo'
  },
  {
    text: '“The quote process was clear, fast, and we got exactly the style we wanted.”',
    by: '— Indie Creator, NeonByte Studio'
  },
  {
    text: '“From sketch review to delivery, every step felt professional and easy.”',
    by: '— Community Lead, Pixel Guild'
  }
];

const ETSY_REVIEWS = [
  {
    author: 'Kiarra',
    date: 'Mar 2, 2026',
    rating: 5,
    text: 'Beautiful quality and got here SO fast!',
    item: 'Limited Edition Salem Enamel Pin Rankless Graphic Novel'
  },
  {
    author: 'TechnoGecko',
    date: 'Feb 28, 2026',
    rating: 5,
    text: 'A lovely little pin with very cute art!',
    item: 'Limited Edition Rose Gold Apple Enamel Pin Rankless Graphic Novel'
  },
  {
    author: 'Alex',
    date: 'Feb 24, 2026',
    rating: 5,
    text: 'I loved this pin, she is so precious.',
    item: 'Limited Edition Rose Gold Apple Enamel Pin Rankless Graphic Novel'
  },
  {
    author: 'Riley',
    date: 'Feb 22, 2026',
    rating: 5,
    text: "Quality is a chef's kiss! Mwa! Art is top tier! Everything about these pins and how quickly they were shipped is perfect.",
    item: 'Limited Edition Salem Enamel Pin Rankless Graphic Novel'
  },
  {
    author: 'Serenah',
    date: 'Feb 25, 2026',
    rating: 5,
    text: "I love this so much. So happy I ordered it. It's not a heavy sweater at all and I've gotten so many compliments.",
    item: 'Rankless dragon Crewneck Sweatshirt'
  },
  {
    author: 'Spirits',
    date: 'Feb 23, 2026',
    rating: 5,
    text: "Lovely quality, I've ordered pins before and they're always so nice!",
    item: 'Limited Edition Rose Gold Apple Enamel Pin Rankless Graphic Novel'
  }
];

const FAQ_ITEMS = [
  {
    q: 'How long does a custom pin project take?',
    a: 'Most projects run about 4-6 months including design, sampling, and manufacturing windows.'
  },
  {
    q: 'Can I order fewer than 50 custom pins?',
    a: 'Our minimum project size is 50 units to keep production quality and unit cost consistent.'
  },
  {
    q: 'Do you offer pride and event-exclusive product lines?',
    a: 'Yes. We run seasonal categories, event exclusives, and identity-forward collections throughout the year.'
  },
  {
    q: 'What if my package is marked delivered but missing?',
    a: 'Contact us right away and we will help with a shipping investigation and next-step resolution options.'
  },
  {
    q: 'Do sold-out pins restock?',
    a: 'Core products may return, but most drop-based pins are limited runs and may not be reproduced.'
  }
];

const QUOTE_STYLE_MODIFIERS = {
  'soft-enamel': 1,
  'hard-enamel': 1.08,
  glitter: 1.15,
  'screen-print': 1.12
};

const state = {
  filter: 'All',
  search: '',
  cart: JSON.parse(localStorage.getItem('pownce-cart') || '{}'),
  shipChoice: localStorage.getItem('pownce-ship-choice') === 'separate' ? 'separate' : 'together',
  bringBackRequests: JSON.parse(localStorage.getItem('pownce-bring-back-requests') || '[]'),
  bringBackProductId: ''
};

const urlSearch = new URLSearchParams(window.location.search);
const initialSearch = (urlSearch.get('search') || '').trim();
if (initialSearch) {
  state.search = initialSearch;
}

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function setupAccountMenu() {
  const accountLink = document.querySelector('.account-btn');
  if (!accountLink || accountLink.dataset.accountReady === 'true') return;
  if (!window.supabase) {
    window.setTimeout(setupAccountMenu, 100);
    return;
  }
  accountLink.dataset.accountReady = 'true';

  const accountWrap = document.createElement('div');
  accountWrap.className = 'account-menu-wrap';
  accountLink.parentNode.insertBefore(accountWrap, accountLink);
  accountWrap.appendChild(accountLink);

  const menu = document.createElement('div');
  menu.className = 'account-menu';
  menu.hidden = true;
  menu.innerHTML = `
    <a href="account-settings.html">Account Settings</a>
    <a href="creator-portal.html" data-creator-portal-link hidden>Creator Portal</a>
    <button type="button" data-account-logout>Log Out</button>
  `;
  accountWrap.appendChild(menu);

  const creatorLink = menu.querySelector('[data-creator-portal-link]');

  const render = (session, creatorProfile = null) => {
    if (!session) {
      accountLink.href = 'login-signup.html';
      accountLink.textContent = 'Account';
      accountLink.removeAttribute('aria-haspopup');
      accountLink.removeAttribute('aria-expanded');
      creatorLink.hidden = true;
      menu.hidden = true;
      return;
    }

    accountLink.href = '#';
    accountLink.textContent = 'Account';
    accountLink.setAttribute('aria-haspopup', 'menu');
    accountLink.setAttribute('aria-expanded', 'false');
    creatorLink.hidden = !creatorProfile;
  };

  accountLink.addEventListener('click', (event) => {
    if (accountLink.getAttribute('aria-haspopup') !== 'menu') return;
    event.preventDefault();
    menu.hidden = !menu.hidden;
    accountLink.setAttribute('aria-expanded', String(!menu.hidden));
  });

  creatorLink.addEventListener('click', async (event) => {
    event.preventDefault();
    const { data } = await window.supabase.auth.getSession();
    window.location.href = data.session ? 'creator-portal.html' : 'login-signup.html';
  });

  menu.querySelector('[data-account-logout]').addEventListener('click', async () => {
    const { error } = await window.supabase.auth.signOut();
    if (error) {
      window.alert(error.message);
      return;
    }
    window.location.href = 'index.html';
  });

  const updateSessionMenu = async (session) => {
    if (!session) {
      render(null);
      return;
    }

    const { data } = await window.supabase.rpc('get_my_creator_profile');
    render(session, data?.[0] || null);
  };

  window.supabase.auth.getSession().then(({ data }) => updateSessionMenu(data.session));
  window.supabase.auth.onAuthStateChange((_event, session) => updateSessionMenu(session));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupAccountMenu);
} else {
  setupAccountMenu();
}

function saveCart() {
  localStorage.setItem('pownce-cart', JSON.stringify(state.cart));
}

function saveBringBackRequests() {
  localStorage.setItem('pownce-bring-back-requests', JSON.stringify(state.bringBackRequests));
}

function isSoldOut(product) {
  const status = getPinStatus(product);
  if (status) return !status.availableForSale || status.quantityAvailable === 0;
  return product.stock <= 0 || SOLD_OUT_PRODUCT_IDS.has(product.id);
}

function stockText(product) {
  const status = getPinStatus(product);
  if (status && typeof status.quantityAvailable !== 'number') return '';
  return getPreorder(product) ? `${product.stock} available` : `Stock: ${product.stock}`;
}

function getBringBackCountByCampaign(campaignId) {
  return state.bringBackRequests.filter((request) => request.campaignId === campaignId).length;
}

function getBringBackItemsByCampaign(campaignId) {
  return state.bringBackRequests
    .filter((request) => request.campaignId === campaignId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((request) => {
      const product = PRODUCTS.find((item) => item.id === request.productId);
      return {
        ...request,
        productName: product ? product.name : 'Unknown Pin'
      };
    });
}

// comingSoonCard removed; use productCard(product, true) instead

function getBackerForProduct(product) {
  if (product.category === 'Story Pins' && product.needsBacker !== false) {
    return 'assets/StoryBacker2.webp';
  }
  // No backer for Character Pins or Special Releases
  return '';
}

function productCard(product, isComingSoon = false) {
  const soldOut = isSoldOut(product);
  const backer = getBackerForProduct(product);

  // Add data-story-pin="true" for Rankless Story Pin (id: p000)
  const isRanklessStoryPin = product.id === 'p000' && product.category === 'Story Pins';
  return `
    <article class="card ${isComingSoon ? 'coming-soon' : ''}" data-product-id="${product.id}"${isRanklessStoryPin ? ' data-story-pin="true"' : ''}>
      <div class="art">
        ${backer ? `<img class="product-backer" src="${backer}" alt="" aria-hidden="true" />` : ''}
        <img class="pin-img" src="${product.image}" alt="${product.name}" loading="lazy" />
        ${countdownBadgeHtml(product)}
        ${(document.body && document.body.classList.contains('collection-page') && product.pinNumber) ? `
          <div class="pin-overlay">
            <span class="pin-number">#${product.pinNumber}</span>
          </div>
        ` : ''}
      </div>

      ${
        document.body && document.body.classList.contains('collection-page')
          ? `
            <div class="card-body">
              <h3>${product.collectionName || product.name}</h3>
            </div>
          `
          : isComingSoon
            ? `
              <div class="card-body">
                <h3>${product.name}</h3>
              </div>
            `
            : `
              <div class="card-body">
                <h3>${product.name}</h3>
                <p class="card-desc">${product.description}</p>
                <div class="meta">
                  <span class="tag">${product.category}</span>
                  <span class="price">${currency.format(product.price)}</span>
                </div>
                ${preorderNoteHtml(product)}
                <p class="stock ${soldOut ? 'sold-out-text' : ''}">
                  ${soldOut ? 'Sold Out' : stockText(product)}
                </p>
                ${dropTimerHtml(product)}
                ${cardCtasHtml(product, soldOut)}
              </div>
            `
      }
    </article>
  `;
}

function cardCtasHtml(product, soldOut) {
  const preorder = getPreorder(product);
  if (soldOut) {
    return `<button class="btn btn-ghost full btn-bring-back" data-bring-back="${product.id}">Bring it back</button>`;
  }
  if (preorder && preorder.state === 'upcoming') {
    return '<button class="btn btn-ghost full" disabled>Coming soon</button>';
  }
  if (preorder && preorder.state === 'closed') {
    return '<button class="btn btn-ghost full" disabled>Preorder closed</button>';
  }
  const addLabel = preorder ? 'Preorder now' : 'Add to Cart';
  return `<div class="card-ctas"><button class="btn btn-primary full" data-add="${product.id}">${addLabel}</button><button class="btn btn-secondary full" data-buy="${product.id}">Buy Now</button></div>`;
}

// Minimal presale card: only title and countdown (no buttons, price, or metadata)
function presaleCard(product) {
  // Use the same outer structure so styles are consistent
  const drop = getDropFor(product.id);
  let dropHtml = '';
  if (drop) {
    try {
      const start = new Date(drop.startedAt);
      const end = new Date(start.getTime() + (parseFloat(drop.durationHours || 0) * 3600 * 1000));
      dropHtml = `
        <div class="drop-timer presale-drop" data-drop-start="${start.toISOString()}" data-drop-end="${end.toISOString()}">
          <span class="countdown presale-countdown" data-countdown></span>
        </div>
      `;
    } catch (e) {
      dropHtml = '';
    }
  }

  return `
    <article class="card presale-card" data-product-id="${product.id}">
      <div class="art">
        <img class="pin-img" src="${product.image}" alt="${product.name}" loading="lazy" />
      </div>
      <div class="card-body presale-body">
        <h3 class="presale-title">${product.name}</h3>
        ${dropHtml}
      </div>
    </article>
  `;
}

function getFilteredProducts() {
  return PRODUCTS.filter((product) => {
    const filterMatch = state.filter === 'All' || product.category === state.filter;
    const searchMatch = product.name.toLowerCase().includes(state.search.toLowerCase());
    return filterMatch && searchMatch;
  });
}

// Homepage pin sections. With only one or two pins, the grid gets a
// "big-cards" class so desktop shows larger, centered cards instead of a
// mostly empty row (styles.css; phones are unchanged).
function fillPinSection(root, products, emptyMessage) {
  root.classList.remove('big-cards', 'big-1', 'big-2');
  if (!products.length) {
    root.innerHTML = `<p class="lead">${emptyMessage}</p>`;
    return;
  }
  root.innerHTML = products.map((product) => productCard(product)).join('');
  if (products.length <= 2) root.classList.add('big-cards', `big-${products.length}`);
}

// Homepage banner carousel: one slide per pin (selling now first, then
// upcoming): big number + name, a short blurb, and a button. Advances every few seconds, pauses on hover/focus, has dots and
// swipe, and doesn't auto-advance for people who prefer reduced motion.
const HERO_INTERVAL_MS = 12000;
let heroTimer = null;

function heroPins() {
  // Every pin that isn't sold out: selling now first (closing soonest first),
  // then upcoming (opening soonest first).
  const selling = [];
  const upcoming = [];
  PRODUCTS.forEach((product) => {
    if (isSoldOut(product)) return;
    const preorder = getPreorder(product);
    if (preorder && preorder.state === 'upcoming') upcoming.push(product);
    else if (!preorder || preorder.state === 'open') selling.push(product);
  });
  selling.sort((a, b) => new Date((getPreorder(a) || {}).endsAt || 8.64e15) - new Date((getPreorder(b) || {}).endsAt || 8.64e15));
  upcoming.sort((a, b) => new Date(getPreorder(a).startsAt || 0) - new Date(getPreorder(b).startsAt || 0));
  return [...selling, ...upcoming];
}

function heroSlideHtml(product, index, total) {
  const preorder = getPreorder(product);
  const upcoming = preorder && preorder.state === 'upcoming';
  let action = `<button class="btn btn-primary potm-btn" data-add="${product.id}">${preorder ? 'Preorder now' : 'Add to cart'}</button>`;
  if (upcoming) action = '<a class="btn btn-ghost potm-btn" href="#newGrid2">Coming soon</a>';
  if (isSoldOut(product)) action = '';
  const number = product.pinNumber ? `#${product.pinNumber} ` : '';
  const name = product.collectionName || product.name;
  return `
    <div class="potm-card potm-slide${index === 0 ? ' is-active' : ''}" role="group" aria-roledescription="slide"
      aria-label="${index + 1} of ${total}: ${name}"${index === 0 ? '' : ' aria-hidden="true"'}>
      <a class="potm-link" href="${upcoming ? '#newGrid2' : '#newGrid'}" aria-label="See ${name}"${index === 0 ? '' : ' tabindex="-1"'}>
        <img src="${product.image}" alt="${name} pin" />
      </a>
      <div class="potm-copy">
        <h3>${number}${name}</h3>
        <p class="potm-blurb">${product.blurb || product.description || ''}</p>
        ${action}
      </div>
    </div>`;
}

function renderHeroFeature() {
  const root = document.querySelector('.hero-potm');
  if (!root) return;
  const pins = heroPins();
  if (!pins.length) return;

  if (heroTimer) clearInterval(heroTimer);
  const many = pins.length > 1;
  root.innerHTML = `
    <div class="potm-carousel" aria-roledescription="carousel" aria-label="Featured pins">
      <div class="potm-slides">${pins.map((product, i) => heroSlideHtml(product, i, pins.length)).join('')}</div>
      ${many ? `<div class="potm-dots" role="tablist" aria-label="Choose a pin">${pins.map((product, i) => `
        <button type="button" class="potm-dot${i === 0 ? ' is-active' : ''}" role="tab" aria-selected="${i === 0}"
          aria-label="Show ${product.collectionName || product.name}" data-slide="${i}"></button>`).join('')}</div>` : ''}
    </div>`;
  if (!many) return;

  const carousel = root.querySelector('.potm-carousel');
  const slides = [...root.querySelectorAll('.potm-slide')];
  const dots = [...root.querySelectorAll('.potm-dot')];
  let current = 0;

  const show = (index) => {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const on = i === current;
      slide.classList.toggle('is-active', on);
      if (on) slide.removeAttribute('aria-hidden');
      else slide.setAttribute('aria-hidden', 'true');
      slide.querySelectorAll('a, button').forEach((el) => { if (on) el.removeAttribute('tabindex'); else el.setAttribute('tabindex', '-1'); });
    });
    dots.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === current);
      dot.setAttribute('aria-selected', String(i === current));
    });
  };

  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let paused = false;
  const start = () => {
    if (heroTimer) clearInterval(heroTimer);
    if (reduceMotion) return;
    heroTimer = setInterval(() => { if (!paused && !document.hidden) show(current + 1); }, HERO_INTERVAL_MS);
  };

  dots.forEach((dot) => dot.addEventListener('click', () => { show(Number(dot.dataset.slide)); start(); }));
  carousel.addEventListener('mouseenter', () => { paused = true; });
  carousel.addEventListener('mouseleave', () => { paused = false; });
  carousel.addEventListener('focusin', () => { paused = true; });
  carousel.addEventListener('focusout', () => { paused = false; });

  show(0); // sets aria-hidden / tabindex on every slide from the start

  let touchX = null;
  carousel.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; paused = true; }, { passive: true });
  carousel.addEventListener('touchend', (e) => {
    if (touchX !== null) {
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 40) { show(current + (dx < 0 ? 1 : -1)); start(); }
    }
    touchX = null;
    paused = false;
  });

  start();
}

function renderHomeSections() {
  const featuredRoot = document.querySelector('#featuredGrid');
  const newestRoot = document.querySelector('#newGrid');
  const newestRoot2 = document.querySelector('#newGrid2');
  const tiersRoot = document.querySelector('#tierGrid');
  const quoteRoot = document.querySelector('#quoteGrid');
  const reviewRoot = document.querySelector('#etsyReviewGrid');
  const featured = PRODUCTS.filter((item) => item.featured).slice(0, 4);
  const newestAll = PRODUCTS.filter((item) => item.newDrop);
  // Prioritize items that have a configured drop so their countdown is visible first
  newestAll.sort((a, b) => {
    const aHas = !!getDropFor(a.id);
    const bHas = !!getDropFor(b.id);
    if (aHas === bHas) return PRODUCTS.indexOf(a) - PRODUCTS.indexOf(b);
    return (bHas ? 1 : 0) - (aHas ? 1 : 0);
  });
  const newest = newestAll.slice(0, 4);

  if (featuredRoot) {
    featuredRoot.innerHTML = featured.map((product) => productCard(product)).join('');
  }

  // Selling now: anything you can buy right now (in stock or an open preorder).
  // Upcoming: preorders that haven't opened yet. Both come from live Shopify data.
  const sellingNow = PRODUCTS.filter((product) => {
    const preorder = getPreorder(product);
    return !isSoldOut(product) && (!preorder || preorder.state === 'open');
  });
  const upcoming = PRODUCTS
    .filter((product) => getPreorder(product) && getPreorder(product).state === 'upcoming')
    .sort((a, b) => new Date(getPreorder(a).startsAt || 0) - new Date(getPreorder(b).startsAt || 0));

  renderHeroFeature();

  if (newestRoot) {
    fillPinSection(newestRoot, sellingNow, 'Nothing is on sale right now. Check out the upcoming pins below.');
  }

  if (newestRoot2) {
    fillPinSection(newestRoot2, upcoming, 'New pins are on the way. Check back soon.');
  }

  if (tiersRoot) {
    tiersRoot.innerHTML = HOMEPAGE_TIERS.map(
      (tier) => `
      <article class="panel">
        <h3>${currency.format(tier.price)} USD</h3>
        <p class="lead">${tier.unit}</p>
        <p>${tier.quantity}</p>
        <button class="btn btn-primary full" data-request="${tier.quantity}">${tier.cta}</button>
      </article>
    `
    ).join('');
  }

  if (quoteRoot) {
    quoteRoot.innerHTML = CUSTOM_QUOTES.map(
      (quote) => `
      <article class="panel">
        <p>${quote.text}</p>
        <h3>${quote.by}</h3>
      </article>
    `
    ).join('');
  }

  if (reviewRoot) {
    reviewRoot.innerHTML = ETSY_REVIEWS.map(
      (review) => `
      <article class="review-card">
        <div class="review-head">
          <h3>${review.author}</h3>
          <p>${review.date}</p>
        </div>
        <p class="review-stars" aria-label="${review.rating} out of 5 stars">${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</p>
        <p>${review.text}</p>
        <p class="review-item">${review.item}</p>
      </article>
    `
    ).join('');
  }
}

function renderShop() {
  const gridRoot = document.querySelector('#shopGrid');
  const filtersRoot = document.querySelector('#filters');
  const searchInput = document.querySelector('#searchInput');
  if (!gridRoot || !filtersRoot || !searchInput) {
    return;
  }

  const categories = ['All', ...new Set(PRODUCTS.map((item) => item.category))];
  filtersRoot.innerHTML = categories
    .map((category) => `<button class="chip ${category === state.filter ? 'active' : ''}" data-filter="${category}">${category}</button>`)
    .join('');

  const rows = getFilteredProducts();
  gridRoot.innerHTML = rows.length ? rows.map((product) => productCard(product)).join('') : '<p class="empty">No products match your filters.</p>';

  searchInput.value = state.search;
}

function renderFaq() {
  const faqRoot = document.querySelector('#faqList');
  if (!faqRoot) {
    return;
  }

  faqRoot.innerHTML = FAQ_ITEMS.map(
    (item, index) => `
      <article class="faq-item ${index === 0 ? 'open' : ''}">
        <button class="faq-q" data-faq>${item.q}</button>
        <div class="faq-a"><p>${item.a}</p></div>
      </article>
    `
  ).join('');
}

function renderCollection() {
  const collectionRoot = document.querySelector('#collectionGrid');
  if (!collectionRoot) {
    return;
  }


  const storyIds = ['p000'];
  const characterIds = ['p004', 'p006', 'p007'];
  let currentTab = 'story';

  // Switching tabs swipes the cards: to Character Pins they leave to the left
  // and the new ones come in from the right; back to Story Pins, the reverse.
  const SWIPE_OUT_MS = 220;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let swipeTimer = null;

  function renderTab(tab) {
    const previous = currentTab;
    const animate = !reduceMotion && tab !== previous && collectionRoot.children.length > 0;
    if (!animate) {
      drawTab(tab, null);
      return;
    }
    const direction = tab === 'character' ? 'left' : 'right';
    clearTimeout(swipeTimer);
    collectionRoot.classList.remove('swipe-in-left', 'swipe-in-right', 'swipe-out-left', 'swipe-out-right');
    void collectionRoot.offsetWidth;
    collectionRoot.classList.add(`swipe-out-${direction}`);
    swipeTimer = setTimeout(() => drawTab(tab, direction), SWIPE_OUT_MS);
  }

  function drawTab(tab, direction) {
    currentTab = tab;
    // Update tab highlighting
    const storyTab = document.getElementById('tabStoryPins');
    const charTab = document.getElementById('tabCharacterPins');
    if (storyTab && charTab) {
      if (tab === 'story') {
        storyTab.classList.add('active');
        charTab.classList.remove('active');
      } else {
        charTab.classList.add('active');
        storyTab.classList.remove('active');
      }
    }
    const ids = tab === 'story' ? storyIds : characterIds;
    const products = PRODUCTS.filter(p => ids.includes(p.id));

    collectionRoot.innerHTML = products.map((p) => productCard(p)).join('');
    collectionRoot.classList.remove('swipe-out-left', 'swipe-out-right', 'swipe-in-left', 'swipe-in-right');
    if (direction) {
      void collectionRoot.offsetWidth;
      collectionRoot.classList.add(`swipe-in-${direction}`);
    }
    // 🔥 NOW elements exist → safe to bind
    setupCarouselModals();
    if (typeof updateCountdowns === 'function') updateCountdowns();
  }

  function setupCarouselModals() {
    const storyCard = collectionRoot.querySelector('[data-story-pin="true"]');
    const appleCard = collectionRoot.querySelector('[data-product-id="p004"]');
    const inuuCard = collectionRoot.querySelector('[data-product-id="p006"]');
    const kittyCard = collectionRoot.querySelector('[data-product-id="p007"]');
    const storyModal = document.getElementById('storyModal');
    const current = document.getElementById('imgCurrent');
    const next = document.getElementById('imgNext');
    const carouselNext = document.getElementById('carouselNext');
    const carouselPrev = document.getElementById('carouselPrev');
    const storyModalClose = document.querySelector('.story-modal-close');

    // Helper to open modal with given images and alt text
    function openCarouselModal(images, product) {
      carouselImages = images;
      carouselIndex = 0;
      current.className = 'carousel-img active';
      next.className = 'carousel-img';
      current.style.transition = 'none';
      next.style.transition = 'none';
      current.style.transform = 'translateX(0)';
      next.style.transform = 'translateX(100%)';
      current.src = carouselImages[0].src;
      current.alt = carouselImages[0].alt;


      // Update modal info for the selected pin
      const modalInfo = storyModal.querySelector('.modal-product-info');
      if (product && modalInfo) {
        // Rebuild the title row with flex: title left, button right
        let titleRow = modalInfo.querySelector('.product-title-row');
        if (!titleRow) {
          // Remove old title and button if present
          let oldTitle = modalInfo.querySelector('.product-title');
          let oldBtn = modalInfo.querySelector('.btn-reader');
          if (oldTitle) oldTitle.remove();
          if (oldBtn) oldBtn.remove();
          titleRow = document.createElement('div');
          titleRow.className = 'product-title-row';
          modalInfo.prepend(titleRow);
        }
        titleRow.innerHTML = '';
        const titleEl = document.createElement('h2');
        titleEl.className = 'product-title';
        titleEl.textContent = product.collectionName || product.name;
        titleRow.appendChild(titleEl);
        // Add Become a Reader button if needed
        let readerBtn = null;
        if (product.category !== 'Character Pins' && window.STORY_PIN_URLS && window.STORY_PIN_URLS[product.id]) {
          readerBtn = document.createElement('a');
          readerBtn.href = window.STORY_PIN_URLS[product.id];
          readerBtn.target = '_blank';
          readerBtn.rel = 'noopener noreferrer';
          readerBtn.className = 'btn btn-reader';
          readerBtn.title = 'Become a Reader';
          readerBtn.innerHTML = 'Become a Reader <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7-7-7"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
          titleRow.appendChild(readerBtn);
        }
        // Update rest of modal info
        const desc = modalInfo.querySelector('.product-desc');
        if (desc) desc.textContent = product.description || '';
        const tag = modalInfo.querySelector('.product-tag');
        if (tag) tag.textContent = product.category === 'Character Pins' ? 'Character Pin' : 'Story Pin';
        const price = modalInfo.querySelector('.product-price');
        if (price) price.textContent = currency.format(product.price);
        const stock = modalInfo.querySelector('.product-stock');
        const soldOut = isSoldOut(product);
        if (stock) {
          stock.textContent = soldOut ? 'Sold Out' : stockText(product);
        }
        const oldNote = modalInfo.querySelector('.preorder-note');
        if (oldNote) oldNote.remove();
        const oldPanel = modalInfo.querySelector('.countdown-panel');
        if (oldPanel) oldPanel.remove();
        // The countdown panel already shows the close/open and ship dates, so the
        // one-line preorder note is only used when there's no panel.
        const panelHtml = countdownPanelHtml(product);
        const noteHtml = panelHtml ? '' : preorderNoteHtml(product);
        if (noteHtml && stock) stock.insertAdjacentHTML('beforebegin', noteHtml);
        if (panelHtml && stock) stock.insertAdjacentHTML('beforebegin', panelHtml);
        updateCountdowns();
      }

      storyModal.removeAttribute('hidden');
      document.body.style.overflow = 'hidden';

      // Only show Add to Cart/Bring Back for Character Pins
      const addBtn = storyModal.querySelector('.modal-product-info .btn.full:not(.btn-reader)');
      if (!addBtn || !product) return;

      // Clear previous state
      addBtn.removeAttribute('data-add');
      addBtn.removeAttribute('data-bring-back');
      addBtn.classList.remove('btn-ghost', 'btn-primary', 'btn-bring-back');
      addBtn.disabled = false;

      const soldOut = isSoldOut(product);
      const hasCampaign = BRING_BACK_CAMPAIGN_MAP[product.id];

      if (soldOut && hasCampaign) {
        addBtn.textContent = 'Bring it back';
        addBtn.classList.add('btn-ghost', 'btn-bring-back');
        addBtn.setAttribute('data-bring-back', product.id);
        addBtn.disabled = false;
      } else if (soldOut) {
        addBtn.textContent = 'Sold Out';
        addBtn.classList.add('btn-ghost');
        addBtn.disabled = true;
      } else if (getPreorder(product) && getPreorder(product).state !== 'open') {
        addBtn.textContent = getPreorder(product).state === 'upcoming' ? 'Coming soon' : 'Preorder closed';
        addBtn.classList.add('btn-ghost');
        addBtn.disabled = true;
      } else {
        addBtn.textContent = getPreorder(product) ? 'Preorder now' : 'Add to Cart';
        addBtn.classList.add('btn-primary');
        addBtn.setAttribute('data-add', product.id);
        addBtn.disabled = false;
      }
    }

    // Story pin modal
    if (storyCard && storyModal && current && next && carouselNext && carouselPrev && storyModalClose) {
      storyCard.style.cursor = 'pointer';
      storyCard.onclick = () => {
        openCarouselModal([
          {
            src: 'assets/pins/POWNCE001.webp',
            alt: 'Rankless Story Enamel Pin'
          },
          {
            src: 'assets/pins/cards/RanklessStoryCardFront.webp',
            alt: 'Rankless Story Trading Card (Front)'
          }
        ], PRODUCTS.find(p => p.id === 'p000'));
      };
    }

    // Apple pin modal
    if (appleCard && storyModal && current && next && carouselNext && carouselPrev && storyModalClose) {
      appleCard.style.cursor = 'pointer';
      appleCard.onclick = () => {
        openCarouselModal([
          {
            src: 'assets/pins/apple-001.webp',
            alt: 'Apple Character Pin'
          },
          {
            src: 'assets/pins/cards/AppleCharacterCardFront.webp',
            alt: 'Apple Character Card (Front)'
          },
          {
            src: 'assets/pins/cards/AppleCharacterCardBack.webp',
            alt: 'Apple Character Card (Back)'
          }
        ], PRODUCTS.find(p => p.id === 'p004'));
      };
    }

    // Inuu pin modal
    if (inuuCard && storyModal && current && next && carouselNext && carouselPrev && storyModalClose) {
      inuuCard.style.cursor = 'pointer';
      inuuCard.onclick = () => {
        openCarouselModal([
          { src: 'assets/pins/inuu-002.webp', alt: 'Inuu Character Pin' }
        ], PRODUCTS.find(p => p.id === 'p006'));
      };
    }

    // Kitty pin modal
    if (kittyCard && storyModal && current && next && carouselNext && carouselPrev && storyModalClose) {
      kittyCard.style.cursor = 'pointer';
      kittyCard.onclick = () => {
        openCarouselModal([
          { src: 'assets/pins/kitty-002.webp', alt: 'Kitty Character Pin' }
        ], PRODUCTS.find(p => p.id === 'p007'));
      };
    }

    // Carousel navigation (shared)
    if (carouselNext && carouselPrev && current && next) {
      carouselNext.onclick = () => {
        const nextIndex = (carouselIndex + 1) % carouselImages.length;
        next.src = carouselImages[nextIndex].src;
        next.alt = carouselImages[nextIndex].alt;
        next.style.transition = 'none';
        next.style.transform = 'translateX(100%)';
        current.style.transition = 'none';
        current.style.transform = 'translateX(0)';
        void next.offsetWidth;
        next.style.transition = 'transform 0.35s ease';
        current.style.transition = 'transform 0.35s ease';
        next.style.transform = 'translateX(0)';
        current.style.transform = 'translateX(-100%)';
        setTimeout(() => {
          carouselIndex = nextIndex;
          current.src = next.src;
          current.alt = next.alt;
          current.style.transition = 'none';
          next.style.transition = 'none';
          current.style.transform = 'translateX(0)';
          next.style.transform = 'translateX(100%)';
        }, 350);
      };
      carouselPrev.onclick = () => {
        const prevIndex = (carouselIndex - 1 + carouselImages.length) % carouselImages.length;
        next.src = carouselImages[prevIndex].src;
        next.alt = carouselImages[prevIndex].alt;
        next.style.transition = 'none';
        next.style.transform = 'translateX(-100%)';
        current.style.transition = 'none';
        current.style.transform = 'translateX(0)';
        void next.offsetWidth;
        next.style.transition = 'transform 0.35s ease';
        current.style.transition = 'transform 0.35s ease';
        next.style.transform = 'translateX(0)';
        current.style.transform = 'translateX(100%)';
        setTimeout(() => {
          carouselIndex = prevIndex;
          current.src = next.src;
          current.alt = next.alt;
          current.style.transition = 'none';
          next.style.transition = 'none';
          current.style.transform = 'translateX(0)';
          next.style.transform = 'translateX(-100%)';
        }, 350);
      };
    }

    // Modal close logic (shared)
    if (storyModalClose && storyModal) {
      storyModalClose.onclick = () => {
        storyModal.setAttribute('hidden', '');
        document.body.style.overflow = '';
      };
      storyModal.addEventListener('click', (e) => {
        if (e.target === storyModal) {
          storyModal.setAttribute('hidden', '');
          document.body.style.overflow = '';
        }
      });
      document.addEventListener('keydown', function escListener(evt) {
        if (!storyModal.hasAttribute('hidden') && evt.key === 'Escape') {
          storyModal.setAttribute('hidden', '');
          document.body.style.overflow = '';
        }
      });
    }
  }

  // Bind tab click handlers (once)
  if (!window._collectionTabsBound) {
    document.getElementById('tabStoryPins').addEventListener('click', function() {
      renderTab('story');
    });
    document.getElementById('tabCharacterPins').addEventListener('click', function() {
      renderTab('character');
    });
    window._collectionTabsBound = true;
  }

  // If URL includes ?product=pXXX, open that product's tab/modal directly
  const urlParams = new URLSearchParams(window.location.search);
  const productParam = (urlParams.get('product') || '').trim();

  if (productParam) {
    const isStory = storyIds.includes(productParam);
    const isCharacter = characterIds.includes(productParam);
    if (isStory) {
      renderTab('story');
    } else if (isCharacter) {
      renderTab('character');
    } else {
      renderTab('story');
    }

    // Attempt to open the product modal after rendering
    setTimeout(() => {
      const targetCard = collectionRoot.querySelector(`[data-product-id="${productParam}"]`);
      if (targetCard) {
        targetCard.click();
      }
    }, 50);
  } else {
    // Initial render: show Story Pins
    renderTab('story');
  }
}

function openBringBackModal(productId) {
  const modal = document.querySelector('#bringBackModal');
  if (!modal) {
    return;
  }

  const product = PRODUCTS.find((item) => item.id === productId);
  const bringBackPinName = document.querySelector('#bringBackPinName');
  const bringBackEmail = document.querySelector('#bringBackEmail');
  const bringBackMessage = document.querySelector('#bringBackMessage');
  state.bringBackProductId = productId;

  if (bringBackPinName) {
    bringBackPinName.textContent = product ? product.name : 'this pin';
  }
  if (bringBackEmail) {
    bringBackEmail.value = '';
  }
  if (bringBackMessage) {
    bringBackMessage.textContent = '';
  }

  modal.hidden = false;
}

function handleBringBack(productId) {
  openBringBackModal(productId);
}

function closeBringBackModal() {
  const modal = document.querySelector('#bringBackModal');
  if (!modal) {
    return;
  }
  modal.hidden = true;
  state.bringBackProductId = '';
}

function initBringBackModal() {
  if (document.querySelector('#bringBackModal')) {
    return;
  }

  const modal = document.createElement('section');
  modal.id = 'bringBackModal';
  modal.className = 'request-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="request-modal-backdrop" data-close-request></div>
    <div class="request-modal-panel" role="dialog" aria-modal="true" aria-labelledby="bringBackTitle">
      <div class="request-modal-head">
        <h3 id="bringBackTitle">Request a Pin Return</h3>
        <button class="small-btn" type="button" data-close-request>Close</button>
      </div>
      <p class="lead">Get notified when <strong id="bringBackPinName">this pin</strong> is back in production.</p>
      <form id="bringBackForm" class="request-form">
        <label>
          Email
          <input id="bringBackEmail" type="email" required placeholder="you@example.com" />
        </label>
        <button class="btn btn-primary full" type="submit">Notify Me</button>
      </form>
      <p id="bringBackMessage" class="lead"></p>
    </div>
  `;
  document.body.append(modal);

  const bringBackForm = modal.querySelector('#bringBackForm');
  if (!bringBackForm) {
    return;
  }

  bringBackForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const bringBackEmail = document.querySelector('#bringBackEmail');
    const bringBackMessage = document.querySelector('#bringBackMessage');

    if (!bringBackEmail || !bringBackMessage || !state.bringBackProductId) {
      return;
    }

    const email = bringBackEmail.value.trim().toLowerCase();
    const productId = state.bringBackProductId;
    const campaignId = BRING_BACK_CAMPAIGN_MAP[productId] || '';

    const alreadyRequested = state.bringBackRequests.some(
      (request) => request.productId === productId && request.email === email
    );

    if (alreadyRequested) {
      bringBackMessage.textContent = 'You already requested this pin. We will email you if it returns.';
      return;
    }

    state.bringBackRequests.push({
      productId,
      campaignId,
      email,
      createdAt: new Date().toISOString()
    });
    saveBringBackRequests();
    bringBackMessage.textContent = 'Request received. The creator has been notified and your email is on the list.';
  });
}



function getUnitPrice(quantity) {
  if (quantity >= 200) {
    return 4.98;
  }
  if (quantity >= 100) {
    return 7;
  }
  if (quantity >= 75) {
    return 8;
  }
  return 9.5;
}

function updateQuoteSummary() {
  const qtyInput = document.querySelector('#quoteQty');
  const styleInput = document.querySelector('#quoteStyle');
  const summaryRoot = document.querySelector('#quoteSummary');
  if (!qtyInput || !styleInput || !summaryRoot) {
    return;
  }

  const quantity = Math.max(50, Number(qtyInput.value) || 50);
  const baseUnit = getUnitPrice(quantity);
  const styleMultiplier = QUOTE_STYLE_MODIFIERS[styleInput.value] || 1;
  const adjustedUnit = baseUnit * styleMultiplier;
  const setupFee = 80;
  const shippingEstimate = quantity >= 150 ? 0 : 24;
  const totalEstimate = adjustedUnit * quantity + setupFee + shippingEstimate;

  summaryRoot.innerHTML = `
    <article class="panel">
      <p class="metric-label">Quantity</p>
      <h3>${quantity} pins</h3>
    </article>
    <article class="panel">
      <p class="metric-label">Estimated Unit Price</p>
      <h3>${currency.format(adjustedUnit)}</h3>
    </article>
    <article class="panel">
      <p class="metric-label">Estimated Total</p>
      <h3>${currency.format(totalEstimate)}</h3>
      <p class="lead">Includes setup and estimated shipping.</p>
    </article>
  `;
}

function bindQuoteForm() {
  const quoteForm = document.querySelector('#quoteForm');
  const quoteQty = document.querySelector('#quoteQty');
  const quoteStyle = document.querySelector('#quoteStyle');
  const quoteMessage = document.querySelector('#quoteMessage');

  if (!quoteForm || !quoteQty || !quoteStyle || !quoteMessage) {
    return;
  }

  quoteQty.addEventListener('input', updateQuoteSummary);
  quoteStyle.addEventListener('change', updateQuoteSummary);
  updateQuoteSummary();

  quoteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const quantity = Math.max(50, Number(quoteQty.value) || 50);
    quoteMessage.textContent = `Quote request received for ${quantity} pins. We will send your detailed proposal within 1 business day.`;
    quoteForm.reset();
    quoteQty.value = '100';
    quoteStyle.value = 'soft-enamel';
    updateQuoteSummary();
  });
}

function getCartEntries() {
  return Object.entries(state.cart)
    .map(([id, qty]) => {
      const product = PRODUCTS.find((item) => item.id === id);
      return product ? { ...product, qty } : null;
    })
    .filter(Boolean);
}

// Mixed carts (in-stock pins plus preorders, or preorders with different
// ship dates) let the shopper wait and ship everything at once, or ship each
// group when it's ready for a flat fee per extra shipment. Keep this fee in
// sync with the "Separate shipment fee" product price in Shopify.
const SEPARATE_SHIPMENT_FEE = 5;

function shipGroups(entries) {
  const keys = new Set(entries.map((item) => {
    const preorder = getPreorder(item);
    return preorder && preorder.shipDate ? preorder.shipDate : 'now';
  }));
  return [...keys].sort((a, b) => (a === 'now' ? -1 : b === 'now' ? 1 : a.localeCompare(b)));
}

function shipChoiceHtml(groups) {
  const last = groups[groups.length - 1];
  const extra = groups.length - 1;
  const option = (value, title, detail) => `
    <label class="ship-option">
      <input type="radio" name="shipChoice" value="${value}" ${state.shipChoice === value ? 'checked' : ''} />
      <span><strong>${title}</strong><small>${detail}</small></span>
    </label>`;
  const separateDetail = groups[0] === 'now'
    ? `In-stock pins ship now, preorders when ready. +${currency.format(SEPARATE_SHIPMENT_FEE * extra)}`
    : `Each preorder ships when it's ready. +${currency.format(SEPARATE_SHIPMENT_FEE * extra)}`;
  return `
    <fieldset id="shipChoice" class="ship-choice">
      <legend>How should we ship your order?</legend>
      ${option('together', 'Ship together', `Everything ships by ${formatShipDate(last)}. Pay shipping once.`)}
      ${option('separate', 'Ship when ready', separateDetail)}
    </fieldset>`;
}

function renderShipChoice(entries) {
  const footer = document.querySelector('#cartDrawer .cart-footer');
  if (!footer) return 0;
  footer.querySelector('#shipChoice')?.remove();
  footer.querySelector('#shipFeeRow')?.remove();
  const groups = shipGroups(entries);
  if (groups.length < 2) return 0;
  const totalRow = footer.querySelector('.total-row');
  footer.insertBefore(document.createRange().createContextualFragment(shipChoiceHtml(groups)), totalRow);
  if (state.shipChoice !== 'separate') return 0;
  const fee = SEPARATE_SHIPMENT_FEE * (groups.length - 1);
  totalRow.insertAdjacentHTML('beforebegin',
    `<div id="shipFeeRow" class="total-row ship-fee-row"><span>Separate shipment fee</span><span>${currency.format(fee)}</span></div>`);
  return fee;
}

function renderCart() {
  const cartItems = document.querySelector('#cartItems');
  const cartTotal = document.querySelector('#cartTotal');
  const cartCount = document.querySelectorAll('#cartCount');
  if (!cartItems || !cartTotal || !cartCount.length) {
    return;
  }

  const entries = getCartEntries();
  const count = entries.reduce((sum, item) => sum + item.qty, 0);
  const fee = renderShipChoice(entries);
  const total = entries.reduce((sum, item) => sum + item.qty * item.price, 0) + fee;

  cartCount.forEach((el) => {
    el.textContent = String(count);
  });
  cartTotal.textContent = currency.format(total);

  if (!entries.length) {
    cartItems.innerHTML = '<p class="empty">Your cart is empty.</p>';
    return;
  }

  cartItems.innerHTML = entries
    .map(
      (item) => `
      <div class="cart-item">
        <div class="cart-icon"><img src="${item.image}" alt="${item.name}" loading="lazy" /></div>
        <div>
          <h4>${item.name}</h4>
          <p>${currency.format(item.price)}</p>
          ${getPreorder(item) && getPreorder(item).shipDate ? `<p class="cart-preorder">Preorder · ships by ${formatShipDate(getPreorder(item).shipDate)}</p>` : ''}
          <button class="remove" data-remove="${item.id}">Remove</button>
        </div>
        <div class="qty">
          <button data-dec="${item.id}">-</button>
          <strong>${item.qty}</strong>
          <button data-inc="${item.id}">+</button>
        </div>
      </div>
    `
    )
    .join('');
}

document.addEventListener('change', (event) => {
  if (event.target.name !== 'shipChoice') return;
  state.shipChoice = event.target.value === 'separate' ? 'separate' : 'together';
  localStorage.setItem('pownce-ship-choice', state.shipChoice);
  renderCart();
});

function setCartOpen(nextState) {
  const drawer = document.querySelector('#cartDrawer');
  const backdrop = document.querySelector('#backdrop');
  if (!drawer || !backdrop) {
    return;
  }
  drawer.classList.toggle('open', nextState);
  drawer.setAttribute('aria-hidden', String(!nextState));
  backdrop.hidden = !nextState;
}

function addToCart(productId) {
  state.cart[productId] = (state.cart[productId] || 0) + 1;
  saveCart();
  renderCart();
}

function changeQty(productId, amount) {
  const next = (state.cart[productId] || 0) + amount;
  if (next <= 0) {
    delete state.cart[productId];
  } else {
    state.cart[productId] = next;
  }
  saveCart();
  renderCart();
}

function debugPinNumberPositions() {
  const cards = document.querySelectorAll('.card .art');
  cards.forEach((art, i) => {
    const number = art.querySelector('.pin-number');
    if (number) {
      const artRect = art.getBoundingClientRect();
      const numRect = number.getBoundingClientRect();
      // console.log(`Card ${i}: art w/h=${artRect.width.toFixed(1)}x${artRect.height.toFixed(1)}, number x/y=${numRect.x.toFixed(1)}/${numRect.y.toFixed(1)}`);
    }
  });
}
window.addEventListener('resize', debugPinNumberPositions);
debugPinNumberPositions(); // run on load too

document.addEventListener('click', (event) => {
  const buyButton = event.target.closest('[data-buy]');
  if (buyButton) {
    startCheckout([{ id: buyButton.dataset.buy, qty: 1 }]);
    return;
  }

  const addButton = event.target.closest('[data-add]');
  if (addButton) {
    addToCart(addButton.dataset.add);
    setCartOpen(true);
  }

  const incButton = event.target.closest('[data-inc]');
  if (incButton) {
    changeQty(incButton.dataset.inc, 1);
  }

  const decButton = event.target.closest('[data-dec]');
  if (decButton) {
    changeQty(decButton.dataset.dec, -1);
  }

  const removeButton = event.target.closest('[data-remove]');
  if (removeButton) {
    delete state.cart[removeButton.dataset.remove];
    saveCart();
    renderCart();
  }

  const filterButton = event.target.closest('[data-filter]');
  if (filterButton) {
    state.filter = filterButton.dataset.filter;
    renderShop();
  }

  const bringBackButton = event.target.closest('[data-bring-back]');
  if (bringBackButton) {
    handleBringBack(bringBackButton.dataset.bringBack);
    return;
  }

  const checkoutButton = event.target.closest('#checkoutBtn');
  if (checkoutButton) {
    startCheckout(getCartEntries());
    return;
  }

  const faqToggle = event.target.closest('[data-faq]');
  if (faqToggle) {
    faqToggle.parentElement.classList.toggle('open');
  }

  if (event.target.closest('#cartToggle') || event.target.closest('[data-open-cart]')) {
    setCartOpen(true);
  }

  if (event.target.closest('#closeCart') || event.target.closest('#backdrop')) {
    setCartOpen(false);
  }

  if (event.target.closest('[data-close-request]')) {
    closeBringBackModal();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.matches('#searchInput')) {
    state.search = event.target.value;
    renderShop();
  }
});

// Pin sections (homepage, shop, collection) are drawn only with real pin data:
// straight away from the remembered status when there is one, then again only
// if Shopify's fresh status differs. Until the first draw, the page's
// <html class="pins-loading"> keeps those sections hidden (see styles.css).
// Touch screens have no hover, so on the homepage the hover pop plays as you
// scroll onto a pin card, in either direction: it pops once the card's middle
// is in the middle half of the screen (so the card is mostly visible when it
// happens), and resets only after the card has almost fully left the screen,
// so it replays each time you come back to it.
const CARD_POP_ZONE = [0.32, 0.82]; // card middle must be within this band of the screen height (lower edge = scrolling down, upper = scrolling up)
const CARD_RESET_VISIBLE = 0.12; // reset once less than this much of the card is on screen
let cardPopCards = [];
let cardPopFrame = null;
let cardPopBound = false;

function updateCardPops() {
  cardPopFrame = null;
  const vh = window.innerHeight;
  cardPopCards.forEach((card) => {
    const r = card.getBoundingClientRect();
    if (!r.height) return;
    const middle = (r.top + r.bottom) / 2;
    const visible = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / r.height;
    const active = card.classList.contains('in-view');
    if (!active && middle > vh * CARD_POP_ZONE[0] && middle < vh * CARD_POP_ZONE[1]) {
      card.classList.add('in-view');
    } else if (active && visible < CARD_RESET_VISIBLE) {
      card.classList.remove('in-view');
    }
  });
}

function requestCardPops() {
  if (cardPopFrame === null) cardPopFrame = requestAnimationFrame(updateCardPops);
}

function watchCardsInView() {
  if (!window.matchMedia || !window.matchMedia('(hover: none)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cardPopCards = [...document.querySelectorAll('.home-main .card')];
  if (!cardPopCards.length) return;
  if (!cardPopBound) {
    window.addEventListener('scroll', requestCardPops, { passive: true });
    window.addEventListener('resize', requestCardPops, { passive: true });
    cardPopBound = true;
  }
  requestCardPops();
}

function renderPinSections() {
  try {
    renderHomeSections();
    renderShop();
    renderCollection();
    renderCart();
  } catch (e) {
    console.warn('Could not draw pin sections', e);
  }
  document.documentElement.classList.remove('pins-loading');
  watchCardsInView();
}

async function initShopIntegration() {
  // Never leave sections hidden for long if something goes wrong.
  setTimeout(() => document.documentElement.classList.remove('pins-loading'), 4000);

  const fromCache = primePinStatusFromCache();
  const cachedSnapshot = fromCache ? JSON.stringify(window.PIN_STATUS) : null;
  if (fromCache) {
    renderPinSections();
    startCountdowns();
  }

  await Promise.all([loadDrops(), loadPinStatus()]);
  if (!fromCache || JSON.stringify(window.PIN_STATUS) !== cachedSnapshot) {
    renderPinSections();
  }
  // Start timers after rendering elements
  startDropTimers();
  startCountdowns();
}

// script.js loads at the end of <body>, so the page's elements already exist:
// start now rather than waiting for DOMContentLoaded, so a remembered status is
// drawn before the first paint.
initShopIntegration();

const contactForm = document.querySelector('#contactForm');
if (contactForm) {
  contactForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const confirmation = document.querySelector('#contactMessage');
    if (confirmation) {
      confirmation.textContent = 'Message sent. We will reply within 1-2 business days.';
    }
    contactForm.reset();
  });
}




// Pin sections (homepage, shop, collection) are drawn once, by
// initShopIntegration, after the live Shopify preorder data loads. Drawing
// them earlier showed every pin as on sale for a moment, then jumped.
renderFaq();
bindQuoteForm();
renderCart();
initBringBackModal();
