const STORAGE_KEY = 'autoservis-products-v2';
const LEGACY_KEY = 'autoservis-products-v1';
const USERS_KEY = 'autoservis-users-v1';
const SALES_KEY = 'autoservis-sales-v1';
const MOVEMENTS_KEY = 'autoservis-stock-movements-v1';
const ADMIN_KEY = 'autoservis-admin-v1';
const COUNTERS_KEY = 'autoservis-counters-v1';
const CATEGORIES_KEY = 'autoservis-categories-v2';
/* v1: një rresht për detyrim. Nuk shkruhet më, lexohet vetëm derisa të ruhet v2. */
const DEBTS_KEY = 'autoservis-debts-v1';
const DEBT_CLIENTS_KEY = 'autoservis-debt-clients-v2';
const DEBTS_PIN_KEY = 'autoservis-debts-pin-v1';
const TELEGRAM_KEY = 'autoservis-telegram-v1';
const TELEGRAM_QUEUE_KEY = 'autoservis-telegram-queue-v1';
const VEHICLES_KEY = 'autoservis-vehicles-v1';
const OLD_CATEGORIES_KEY = 'autoservis-categories-v1';

function loadProducts() {
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
  const source = stored ?? legacy ?? [];
  return source.map(p => ({ ...p, salePrice: Number(p.salePrice ?? p.price), quantity: Number(p.quantity), price: Number(p.price) }));
}

let products = loadProducts();
let cart = [];
let stockMode = 'add';
let currentUser = null;
let selectedSale = null;
let pendingCancellation = null;
let users = (JSON.parse(localStorage.getItem(USERS_KEY) || 'null') || []).map(user => ({ ...user, active: user.active !== false, createdAt: user.createdAt || new Date().toISOString() }));
let sales = JSON.parse(localStorage.getItem(SALES_KEY) || 'null') || [];
let movements = JSON.parse(localStorage.getItem(MOVEMENTS_KEY) || 'null') || [];
let debtClients = JSON.parse(localStorage.getItem(DEBT_CLIENTS_KEY) || 'null') || groupOldDebts(JSON.parse(localStorage.getItem(DEBTS_KEY) || 'null') || []);
let vehicles = JSON.parse(localStorage.getItem(VEHICLES_KEY) || 'null') || [];
let openClientId = null;
let counters = JSON.parse(localStorage.getItem(COUNTERS_KEY) || 'null') || {};
/* Kategoria mban edhe llojin e vet (goma, vaj, filtër, shërbim…): kështu ndryshimi
   i emrit nuk ia heq produktit fushat e veta dhe servisit sjelljen pa stok. */
function kindFromName(name) {
  const text = String(name || '').trim();
  if (/^(servis|sh[eë]rbim|gomisteri|montim|balancim|riparim)/i.test(text)) return 'service';
  if (/^gom/i.test(text)) return 'tire';
  if (/^vaj/i.test(text)) return 'oil';
  return /^filt/i.test(text) ? 'filter' : 'normal';
}
/* Të dhënat teknike sipas llojit; të gjitha opsionale. */
const SPECS = {
  size: { label: 'Përmasa', placeholder: 'p.sh. 205/55 R16', hints: ['permas', 'dimension'] },
  season: { label: 'Sezoni', options: ['Verore', 'Dimërore', '4 stinë'], hints: ['sezon', 'season'] },
  dot: { label: 'DOT (java dhe viti)', placeholder: 'p.sh. 1226', hints: ['dot'] },
  viscosity: { label: 'Viskoziteti', placeholder: 'p.sh. 5W-30', hints: ['viskozitet', 'viscosity'] },
  liters: { label: 'Paketimi (litra)', placeholder: 'p.sh. 5', hints: ['litra', 'liter'] },
  filterType: { label: 'Lloji i filtrit', options: ['Vaji', 'Ajri', 'Kabine', 'Karburanti'], hints: ['lloji i filtrit'] },
  brand: { label: 'Marka', placeholder: 'p.sh. Michelin, Castrol, Mann', hints: ['marka', 'brand'] },
  fits: { label: 'Për makinat', placeholder: 'p.sh. Golf 7 2.0 TDI, Audi A3', hints: ['per makinat', 'makina', 'modeli'] }
};
const SPEC_KEYS = Object.keys(SPECS);
const KIND_SPECS = { tire: ['size', 'season', 'brand', 'dot'], oil: ['viscosity', 'liters', 'brand', 'fits'], filter: ['filterType', 'brand', 'fits'], normal: ['brand', 'fits'], service: [] };
function specText(p) { return SPEC_KEYS.filter(k => p[k]).map(k => k === 'liters' ? `${p[k]} L` : k === 'dot' ? `DOT ${p[k]}` : p[k]).join(' · '); }
/* "205/55 R16" gjendet edhe kur shkruhet 20555R16 ose 2055516. */
function matchesQuery(p, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q || [p.name, p.sku, ...SPEC_KEYS.map(k => p[k])].some(v => String(v || '').toLowerCase().includes(q))) return true;
  const plain = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''), short = plain(q);
  if (short.length < 3) return false;
  return [p.size, p.viscosity].some(v => plain(v).includes(short)) || (/^\d{5,}$/.test(short) && String(p.size || '').replace(/\D/g, '').includes(short));
}
function sameCategory(a, b) { return String(a).trim().toLocaleLowerCase('sq') === String(b).trim().toLocaleLowerCase('sq'); }
function kindOf(name) { return (categories.find(c => sameCategory(c.name, name)) || { kind: kindFromName(name) }).kind; }
function readCategories(saved, extra) {
  const list = Array.isArray(saved) && saved.length ? saved : ['Goma', 'Vajra', 'Filtra', 'Pjesë këmbimi', 'Gomisteri', 'Servis', ...(Array.isArray(extra) ? extra : [])];
  return list.map(c => typeof c === 'string' ? { name: c, kind: kindFromName(c) } : { name: String(c.name), kind: c.kind || kindFromName(c.name) });
}
let categories = readCategories(JSON.parse(localStorage.getItem(CATEGORIES_KEY) || 'null'), JSON.parse(localStorage.getItem(OLD_CATEGORIES_KEY) || 'null'));
/* Fjalëkalimet nuk ruhen më si tekst i hapur dhe asnjë fjalëkalim nuk është
   i shkruar në kod. Ruhet vetëm PBKDF2-SHA256 me salt (hash i pakthyeshëm).
   Në nisjen e parë programi kërkon vendosjen e fjalëkalimit të administratorit.
   Fjalëkalimet e vjetra në tekst të hapur kalojnë vetë në hash në hyrjen
   e parë të suksesshme. */
const PBKDF2_ITERATIONS = 210000;
const toHex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = hex => new Uint8Array((String(hex).match(/../g) || []).map(h => parseInt(h, 16)));

async function makeCredential(password, saltHex, iterations) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const rounds = Number(iterations) || PBKDF2_ITERATIONS;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' }, key, 256);
  return { algo: 'PBKDF2-SHA256', iterations: rounds, salt: toHex(salt), hash: toHex(new Uint8Array(bits)) };
}
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function credentialOf(record) {
  if (!record) return null;
  if (record.credential && record.credential.hash) return record.credential;
  return record.hash ? record : null;
}
async function checkPassword(password, record) {
  if (!record || !password) return false;
  const credential = credentialOf(record);
  if (credential) {
    const candidate = await makeCredential(password, credential.salt, credential.iterations);
    return sameHash(candidate.hash, credential.hash);
  }
  return typeof record.password === 'string' && record.password.length > 0 && record.password === password;
}
/* Kalim nga tekst i hapur në hash, pa e detyruar përdoruesin të bëjë gjë. */
async function upgradeCredential(record, password) {
  if (credentialOf(record) || typeof record.password !== 'string') return false;
  record.credential = await makeCredential(password);
  delete record.password;
  if (record === ADMIN) saveAdmin(); else saveUsers();
  return true;
}

const savedAdmin = JSON.parse(localStorage.getItem(ADMIN_KEY) || 'null');
const ADMIN = { username: 'admin', role: 'admin', name: 'Administrator' };
if (savedAdmin) {
  if (savedAdmin.credential && savedAdmin.credential.hash) ADMIN.credential = savedAdmin.credential;
  else if (savedAdmin.hash) ADMIN.credential = savedAdmin;
  else if (savedAdmin.password) ADMIN.password = savedAdmin.password;
}
function adminHasPassword() { return Boolean(credentialOf(ADMIN) || ADMIN.password); }
const $ = s => document.querySelector(s);
const money = n => new Intl.NumberFormat('sq-AL', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' Lek';
/* Koka e fatures dhe regjimi i TVSH-se: nje vend i vetem per ndryshim. */
const BUSINESS = {
  /* PËR T'U PLOTËSUAR me të dhënat e servisit; bosh nuk shtypet asgjë. */
  name: 'Premium Tyres Center',
  nipt: '',
  address: '',
  currency: 'ALL',
  vatSubject: false,
  vatRate: 0.2
};

/* Etiketat e pageses janë ato që kërkon fiskalizimi, fjalë për fjalë. Karta
   është pagesë "me para në dorë" (CASH), si kartëmonedhat: pos.al e dërgon
   me invoiceType CASH dhe paymentMethod CARD. */
const PAYMENT_KINDS = {
  cash: { invoice: 'Me para në dorë', payment: 'Kartëmonedha dhe monedha' },
  card: { invoice: 'Me para në dorë', payment: 'Kartë bankare' }
};
/* TVSH-ja: ajo e regjistruar te pos.al (nga "Testo lidhjen") ka përparësi. */
function vatSubject() {
  const config = window.Fiscal ? window.Fiscal.getConfig() : {};
  return typeof config.isVat === 'boolean' ? config.isVat : BUSINESS.vatSubject;
}

/* Shumat ne fature shkruhen me ndares mijesh si te programi fiskal: 3,500. */
const amount = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(n) || 0);

const esc = v => String(v).replace(/[&<>'"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[c]));

function isAdmin() { return currentUser?.role === 'admin'; }
function findUser(username) {
  const key = username.trim().toLowerCase();
  return key === ADMIN.username ? ADMIN : users.find(user => user.username === key);
}
function applyRole() {
  const admin = isAdmin();
  $('#nav-inventory').hidden = !admin;
  $('#nav-sellers').hidden = !admin;
  $('#nav-debts').hidden = !admin; $('#nav-telegram').hidden = !admin; renderDebts();
  if ($('#nav-history')) $('#nav-history').hidden = false;
  if ($('#nav-stock-history')) $('#nav-stock-history').hidden = !admin;
  if ($('#nav-reports')) $('#nav-reports').hidden = !admin;
  $('#nav-categories').hidden = !admin; $('#nav-data').hidden = !admin;
  /* Punëtori ka vetëm Historikun: i del drejtpërdrejt, pa grup. */
  openDataMenu(!admin); $('#nav-products').hidden = !admin;
  $('#nav-export').hidden = !admin;
  if ($('#nav-backup')) $('#nav-backup').hidden = !admin;
  if ($('#nav-fiscal')) $('#nav-fiscal').hidden = !admin;
  if ($('#nav-import')) $('#nav-import').hidden = !admin;
  $('#current-user').textContent = admin ? 'ADMINISTRATOR' : 'SHITËS · ' + (currentUser?.name || '');
  showView(admin ? 'categories' : 'sale');
  backupReminder();
}
async function login(username, password) {
  const key = username.trim().toLowerCase(), account = findUser(key);
  if (!account || account.active === false) return false;
  if (!await checkPassword(password, account)) return false;
  await upgradeCredential(account, password);
  currentUser = { username: key, role: account.role, name: account.name };
  sessionStorage.setItem('autoservis-session', JSON.stringify(currentUser));
  showSetup(false);
  $('#login-screen').hidden = true; $('#app-shell').hidden = false; applyRole();
  if (updateBridge) offerFreshStart();
  return true;
}
/* Dy punëtorë në një turn: te arka shihet kush shet dhe ndërrohet me një klik.
   Shporta mbetet; shitja i shkon atij që është i zgjedhur kur konfirmohet.
   Te administratori kalohet vetëm me fjalëkalim. */
function renderSellerSwitch() {
  const active = users.filter(user => user.active !== false);
  $('#seller-switch').hidden = !active.length;
  $('#seller-switch-list').innerHTML = [...active, { username: ADMIN.username, name: 'Administrator' }].map(user => {
    const on = user.username === currentUser?.username;
    return `<button class="seller-opt${on ? ' active' : ''}" type="button" data-switch-seller="${esc(user.username)}" aria-pressed="${on}">${esc(user.name)}</button>`;
  }).join('');
}
function switchSeller(username) {
  if (!currentUser || username === currentUser.username) return $('#barcode-input').focus();
  if ($('#complete-sale-plain').dataset.busy === '1') return toast('Prit sa të mbyllet shitja');
  if (username === ADMIN.username) {
    $('#switch-admin-form').reset(); $('#switch-admin-error').textContent = '';
    $('#switch-admin-dialog').showModal(); $('#switch-admin-password').focus();
    return;
  }
  const account = users.find(user => user.username === username);
  if (!account || account.active === false) return renderSellerSwitch();
  currentUser = { username: account.username, role: 'seller', name: account.name };
  sessionStorage.setItem('autoservis-session', JSON.stringify(currentUser));
  applyRole();
  toast('Tani shet: ' + account.name);
}
/* Ekrani i konfigurimit fillestar: shfaqet vetëm kur nuk ka fjalëkalim admini. */
function showSetup(on) {
  if ($('#setup-card')) $('#setup-card').hidden = !on;
  if ($('#login-card')) $('#login-card').hidden = Boolean(on);
}
function logout() {
  currentUser = null; cart = []; sessionStorage.removeItem('autoservis-session');
  $('#app-shell').hidden = true; $('#login-screen').hidden = false;
  $('#login-form').reset(); $('#login-error').textContent = ''; setTimeout(() => $('#login-username').focus(), 50);
}

function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2300);
}
/* Pyetjet dhe paralajmerimet bëhen me dialogun e programit, JO me confirm()/alert().
   Ne .exe (Electron ne Windows) pas nje dritareje native fushat nuk pranojne me
   shkrim derisa te kalosh ne nje program tjeter e te kthehesh (gabim i njohur i
   Electron-it, #41602 / #41603). Butoni i paracaktuar eshte "Jo": Enter-i i
   lexuesit te barkodit nuk fshin dot asgje gabimisht. Pyetjet presin radhen. */
let askChain = Promise.resolve();
function ask(text, { title = 'A je i sigurt?', yes = 'Po', no = 'Jo', danger = false, eyebrow = 'KONFIRMIM', only = false } = {}) {
  const open = () => new Promise(resolve => {
    const dialog = $('#ask-dialog');
    $('#ask-eyebrow').textContent = eyebrow;
    $('#ask-title').textContent = title;
    $('#ask-text').textContent = text; $('#ask-text').hidden = !text;
    $('#ask-yes').textContent = yes; $('#ask-yes').classList.toggle('danger', danger);
    $('#ask-no').textContent = no; $('#ask-no').hidden = only;
    /* Pergjigjja merret nga klikimi (ose Esc), jo nga ngjarja "close": ajo vjen
       me vonese dhe mund te kapte pyetjen e radhes. */
    let done = false;
    const finish = value => {
      if (done) return; done = true;
      $('#ask-yes').onclick = $('#ask-no').onclick = dialog.oncancel = dialog.onclose = null;
      if (dialog.open) dialog.close();
      resolve(value);
    };
    $('#ask-yes').onclick = e => { e.preventDefault(); finish(true); };
    $('#ask-no').onclick = e => { e.preventDefault(); finish(false); };
    dialog.oncancel = e => { e.preventDefault(); finish(false); };
    dialog.onclose = () => { if (!dialog.open) finish(false); };
    dialog.showModal();
    (only ? $('#ask-yes') : $('#ask-no')).focus();
  });
  const answer = askChain.then(open);
  askChain = answer.catch(() => {});
  return answer;
}
/* Çdo shkrim kalon nga këtu. Pa këtë, mbushja e memories (QuotaExceededError)
   hidhte gabim pa u kapur dhe shitjet pushonin së ruajtur në heshtje. */
let storageAlerted = false;
function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    const full = error.name === 'QuotaExceededError' || /quota|exceed/i.test(error.message || '');
    const text = full
      ? 'KUJDES: memoria e programit u mbush dhe TË DHËNAT E FUNDIT NUK U RUAJTEN.\n\nHap “Backup & Rikthim”, shkarko një backup të plotë menjëherë, dhe lajmëro mirëmbajtjen.'
      : 'KUJDES: ruajtja e të dhënave dështoi (' + error.name + ').\n\nMos vazhdo me shitje derisa të kontrollohet programi.';
    if (!storageAlerted) { storageAlerted = true; try { ask(text, { eyebrow: 'KUJDES', title: full ? 'Të dhënat nuk u ruajtën' : 'Ruajtja dështoi', yes: 'E kuptova', only: true }); } catch {} }
    toast(full ? 'Memoria u mbush — të dhënat NUK u ruajtën' : 'Ruajtja dështoi');
    return false;
  }
}
function save(message) {
  const ok = safeSet(STORAGE_KEY, products);
  const indicator = $('#last-saved');
  indicator.textContent = ok ? 'Ruajtur ' + new Date().toLocaleTimeString('sq-AL') : '⚠ NUK U RUAJT';
  indicator.classList.toggle('not-saved', !ok);
  if (message && ok) toast(message);
}
function saveUsers() { return safeSet(USERS_KEY, users); }
function saveAdmin() { return safeSet(ADMIN_KEY, credentialOf(ADMIN) ? { credential: ADMIN.credential } : { password: ADMIN.password }); }
function saveSales() { return safeSet(SALES_KEY, sales); }
function saveMovements() { return safeSet(MOVEMENTS_KEY, movements); }
function saveCounters() { return safeSet(COUNTERS_KEY, counters); }

/* Numër faturë sekuencial, seri e veçantë për fiskale (FT) dhe jo-fiskale (KP).
   Kalon mbi numrat e zënë, që humbja e numëratorit të mos prodhojë dublikatë. */
function nextInvoiceNumber(fiscal) {
  const series = (fiscal ? 'FT-' : 'KP-') + new Date().getFullYear();
  const build = number => `${series}-${String(number).padStart(5, '0')}`;
  let next = Number(counters[series] || 0) + 1;
  while (sales.some(sale => sale.id === build(next))) next++;
  counters[series] = next; saveCounters();
  return build(next);
}

const FISCAL_LABELS = {
  sent: ['Fiskalizuar', 'fiscal-ok'],
  /* pos.al e leshoi pa lidhje me tatimet dhe e riprovon vete: s'dergohet dy here. */
  offline: ['Offline — pret NIVF', 'fiscal-pending'],
  pending: ['Pritet fiskalizimi', 'fiscal-pending'],
  'not-configured': ['Pritet fiskalizimi', 'fiscal-pending'],
  error: ['Fiskalizimi dështoi', 'fiscal-error']
};
function fiscalBadge(sale) {
  if (sale.fiscal === true) {
    const [label, cls] = FISCAL_LABELS[sale.fiscalStatus] || FISCAL_LABELS.pending;
    /* Arsyeja e deshtimit del kur kalon miu mbi shenjen: pa te "dështoi" s'thote gje. */
    const why = sale.fiscalStatus === 'error' && sale.fiscalError ? ` title="${esc(sale.fiscalError)}"`
      : sale.fiscalStatus === 'offline' ? ' title="pos.al e riprovon vetë çdo 30 minuta; “Kontrollo” pyet statusin pa e ridërguar."' : '';
    return `<span class="fiscal-pill ${cls}"${why}>${label}</span>`;
  }
  return sale.fiscal === false ? '<span class="fiscal-pill fiscal-none">Jo-fiskale</span>' : '';
}
function updateFiscalStatusLine() {
  const el = $('#fiscal-status'); if (!el) return;
  const ready = Boolean(window.Fiscal && window.Fiscal.isConfigured());
  el.textContent = ready ? '● Programi i fiskalizimit është i lidhur' : '● Pa program fiskal — faturat fiskale ruhen në pritje';
  el.classList.toggle('fiscal-ready', ready);
}
function recordMovement(product, quantity, type, reference = '') {
  movements.push({
    id: crypto.randomUUID(), date: new Date().toISOString(), productId: product.id,
    productName: product.name, sku: product.sku, type, quantity: Math.abs(quantity),
    stockAfter: product.quantity, username: currentUser?.username || 'sistem', userName: currentUser?.name || 'Sistem', reference
  });
  saveMovements();
}
/* Servisi dhe shërbimet nuk kanë stok: shiten gjithmonë, pa sasi fiktive. */
function isService(p) { return kindOf(p?.category) === 'service'; }
function hasStock(p, qty = 1) { return isService(p) || p.quantity >= qty; }
function isLowStock(p) { return !isService(p) && p.quantity <= p.minimum; }
function statusOf(p) {
  if (isService(p)) return ['ok', 'Shërbim'];
  if (p.quantity === 0) return ['out', 'Pa stok'];
  if (p.quantity <= p.minimum) return ['low', 'Stok i ulët'];
  return ['ok', 'Në stok'];
}

/* E njëjta tabelë në dy panele: Inventari vetëm tregon (shitje dhe etiketë),
   te Produktet bëhen ndryshimet. */
function productMatches(p, query, category) {
  return matchesQuery(p, query) && (!category || p.category === category);
}
function productRow(p, editable) {
  const [cls, text] = statusOf(p);
  const buttons = editable
    ? `${isService(p) ? '' : `<button class="icon-btn" data-action="stock" data-id="${p.id}" title="Ndrysho stokun">±</button>`}<button class="icon-btn" data-action="edit" data-id="${p.id}" title="Redakto">✎</button><button class="icon-btn danger" data-action="delete" data-id="${p.id}" title="Fshi">×</button>`
    : `<button class="icon-btn sale-action" data-action="sell" data-id="${p.id}" title="Shit">Shit</button>`;
  return `<tr><td><div class="product-name">${esc(p.name)}</div><div class="sku">▥ ${esc(p.sku)}${specText(p) ? ' · ' + esc(specText(p)) : ''}</div></td><td><span class="category-pill">${esc(p.category)}</span></td><td>${isService(p) ? '—' : `<span class="quantity">${p.quantity}</span> njësi`}</td><td>${money(p.price)}</td><td><strong>${money(p.salePrice)}</strong></td><td><span class="status ${cls}">${text}</span></td><td><div class="actions">${labelAction(p)}${buttons}</div></td></tr>`;
}
const productCategoryNames = () => categories.map(c => c.name);
function fillCategoryFilter(select) {
  const current = select.value, categories = [...new Set([...productCategoryNames(), ...products.map(p => p.category)])].sort((a,b) => a.localeCompare(b, 'sq'));
  select.innerHTML = '<option value="">Të gjitha kategoritë</option>' + categories.map(c => `<option ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('');
}
function renderManage() {
  fillCategoryFilter($('#manage-filter'));
  const opened = $('#manage-filter').value;
  $('#manage-title').textContent = opened || 'Produkte';
  const list = products.filter(p => productMatches(p, $('#manage-search').value.trim().toLowerCase(), $('#manage-filter').value));
  $('#manage-count').textContent = `${list.length} ${list.length === 1 ? 'produkt' : 'produkte'}`;
  $('#manage-list').innerHTML = list.map(p => productRow(p, true)).join('')
    || `<tr><td colspan="7" class="no-results">${$('#manage-search').value.trim() ? 'Nuk u gjet asnjë produkt.' : 'Nuk ka ende produkte këtu. Shtyp “Shto produkt”.'}</td></tr>`;
}

function renderInventory() {
  syncCategories();
  const query = $('#search').value.trim().toLowerCase();
  const category = $('#category-filter').value;
  const filtered = products.filter(p => productMatches(p, query, category));
  $('#stat-products').textContent = products.length;
  $('#stat-units').textContent = products.reduce((s,p) => s + (isService(p) ? 0 : p.quantity), 0).toLocaleString('sq-AL');
  $('#stat-value').textContent = money(products.reduce((s,p) => s + (isService(p) ? 0 : p.quantity * p.price), 0));
  $('#stat-low').textContent = products.filter(isLowStock).length;
  $('#result-count').textContent = `${filtered.length} ${filtered.length === 1 ? 'produkt' : 'produkte'} në inventar`;
  $('#product-list').innerHTML = filtered.map(p => productRow(p, false)).join('');
  $('#empty-state').hidden = filtered.length !== 0;
  $('#product-list').closest('table').hidden = filtered.length === 0;
  fillCategoryFilter($('#category-filter'));
  renderManage();
  renderAlerts();
}

/* Grupi “Raporte & Të dhëna” në menu. */
function openDataMenu(open) {
  $('#nav-data-items').hidden = !open;
  $('#nav-data').setAttribute('aria-expanded', String(open));
}
$('#nav-data').onclick = () => openDataMenu($('#nav-data-items').hidden);

function showView(view) {
  if (view === 'inventory' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'products' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'categories' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'debts' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'debts' && !debtsUnlocked) return openPin(debtsPin() ? 'open' : 'create');
  if (view !== 'debts' && debtsUnlocked) { debtsUnlocked = false; renderDebts(); }
  $('#debts-view').hidden = view !== 'debts'; $('#nav-debts').classList.toggle('active', view === 'debts');
  if (view === 'debts') renderDebts();
  $('#vehicles-view').hidden = view !== 'vehicles'; $('#nav-vehicles').classList.toggle('active', view === 'vehicles');
  if (view === 'vehicles') renderVehicles();
  if (view === 'sellers' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'stock-history' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  if (view === 'reports' && !isAdmin()) { view = 'sale'; toast('Ky panel është vetëm për administratorin'); }
  $('#categories-view').hidden = view !== 'categories'; $('#nav-categories').classList.toggle('active', view === 'categories');
  if (['stock-history','reports','history'].includes(view)) openDataMenu(true);
  if (view === 'categories') renderCategories();
  $('#products-view').hidden = view !== 'products'; $('#nav-products').classList.toggle('active', view === 'products');
  $('#inventory-view').hidden = view !== 'inventory'; $('#sale-view').hidden = view !== 'sale'; $('#sellers-view').hidden = view !== 'sellers';
  if ($('#history-view')) $('#history-view').hidden = view !== 'history';
  if ($('#stock-history-view')) $('#stock-history-view').hidden = view !== 'stock-history';
  if ($('#reports-view')) $('#reports-view').hidden = view !== 'reports';
  $('#nav-inventory').classList.toggle('active', view === 'inventory'); $('#nav-sale').classList.toggle('active', view === 'sale'); $('#nav-sellers').classList.toggle('active', view === 'sellers');
  if ($('#nav-history')) $('#nav-history').classList.toggle('active', view === 'history');
  if ($('#nav-stock-history')) $('#nav-stock-history').classList.toggle('active', view === 'stock-history');
  if ($('#nav-reports')) $('#nav-reports').classList.toggle('active', view === 'reports');
  if (view === 'sale') { renderPlates(); renderSellerSwitch(); renderSaleProducts(); renderCart(); setTimeout(() => $('#barcode-input').focus(), 50); }
  if (view === 'sellers') renderSellers();
  if (view === 'history') renderHistory();
  if (view === 'stock-history') renderMovements();
  if (view === 'reports') renderReports();
}

function openProduct(product, category) {
  fillCategorySelect();
  if (!isAdmin()) return toast('Vetëm administratori mund të ndryshojë inventarin');
  $('#product-form').reset(); $('#product-id').value = product?.id || '';
  $('#modal-title').textContent = product ? 'Redakto produktin' : 'Produkt i ri';
  if (product) ['name','sku','category','quantity','minimum','price','salePrice'].forEach(k => $('#' + k).value = product[k] ?? '');
  else { $('#quantity').value = 0; $('#minimum').value = 2; $('#price').value = 0; $('#salePrice').value = 0; }
  if (!product && categories.some(c => c.name === category)) $('#category').value = category;
  SPEC_KEYS.forEach(k => setSpec(k, product?.[k]));
  toggleSpecFields(); renderSkuPreview();
  $('#product-dialog').showModal();
  setTimeout(() => $(product ? '#name' : '#sku').focus(), 50);
}

function saveCategories() { return safeSet(CATEGORIES_KEY, categories); }
/* Një kategori që vjen me importin hyn vetë në listë. */
function syncCategories() {
  let added = false;
  products.forEach(p => {
    if (!p.category) return;
    const known = categories.find(c => sameCategory(c.name, p.category));
    if (known) { p.category = known.name; return; }
    categories.push({ name: p.category, kind: kindFromName(p.category) }); added = true;
  });
  if (added) saveCategories();
}
function fillCategorySelect() {
  syncCategories();
  const current = $('#category').value;
  $('#category').innerHTML = '<option value="">Zgjidh kategorinë</option>' + categories.map(c => `<option>${esc(c.name)}</option>`).join('');
  $('#category').value = categories.some(c => c.name === current) ? current : '';
}
const productsIn = category => products.filter(p => sameCategory(p.category, category.name));
function renderCategories() {
  syncCategories();
  $('#category-count').textContent = `${categories.length} kategori`;
  $('#category-list').innerHTML = categories.map((c, i) => {
    const items = productsIn(c), low = items.filter(isLowStock).length;
    return `<article class="category-card"><button class="category-open" type="button" data-open-category="${i}"><strong>${esc(c.name)}</strong><span>${items.length} ${items.length === 1 ? 'produkt' : 'produkte'}${c.kind === 'service' ? ' · pa stok' : ''}</span>${low ? `<em>${low} me stok të ulët</em>` : ''}</button><div class="actions"><button class="icon-btn" type="button" data-edit-category="${i}">Edito</button><button class="icon-btn danger" type="button" data-delete-category="${i}">Fshi</button></div></article>`;
  }).join('');
}
/* Kategoria hapet te lista e produkteve të saj; “Shto produkt” e ka të zgjedhur. */
function openCategoryProducts(name) {
  $('#manage-search').value = '';
  fillCategoryFilter($('#manage-filter')); $('#manage-filter').value = name;
  renderManage(); showView('products');
  $('#nav-products').classList.toggle('active', !name); $('#nav-categories').classList.toggle('active', Boolean(name));
  scrollTo(0, 0);
}
function categoriesChanged(message) {
  $('#category-filter').value = ''; $('#manage-filter').value = '';
  save(); renderCategories(); renderInventory(); toast(message);
}
let editedCategory = null;
function openCategory(category) {
  if (!isAdmin()) return toast('Vetëm administratori mund të ndryshojë kategoritë');
  editedCategory = category || null;
  $('#category-title').textContent = category ? 'Edito kategorinë' : 'Shto kategori';
  $('#category-name').value = category ? category.name : '';
  $('#category-service').checked = false; $('#category-service').closest('label').hidden = Boolean(category);
  $('#category-dialog').showModal();
  setTimeout(() => { $('#category-name').focus(); $('#category-name').select(); }, 50);
}
$('#nav-categories').onclick = () => showView('categories');
$('#add-category').onclick = () => openCategory();
$('#category-form').onsubmit = e => {
  e.preventDefault();
  const name = $('#category-name').value.trim().replace(/\s+/g, ' '), category = editedCategory;
  if (!isAdmin() || !name) return;
  if (categories.some(c => c !== category && sameCategory(c.name, name))) return toast('Kjo kategori ekziston tashmë');
  if (category) {
    const moved = productsIn(category);
    category.name = name; moved.forEach(p => { p.category = name; });
  } else categories.push({ name, kind: $('#category-service').checked ? 'service' : kindFromName(name) });
  if (!saveCategories()) return;
  $('#category-dialog').close();
  categoriesChanged(category ? `Kategoria u ndryshua në “${name}”` : `Kategoria “${name}” u shtua`);
};
function removeCategory(category) {
  categories = categories.filter(c => c !== category);
  saveCategories(); categoriesChanged(`Kategoria “${category.name}” u fshi`);
}
/* Kategoria me produkte fshihet vetëm pasi ato të kenë ku të shkojnë. Shërbimet
   kalojnë vetëm te shërbimet: ndryshe do të bëheshin mall me stok 0, dhe anasjelltas. */
let deletedCategory = null;
async function deleteCategory(category) {
  if (!isAdmin()) return;
  if (categories.length === 1) return toast('Duhet të mbetet të paktën një kategori');
  const count = productsIn(category).length;
  if (!count) {
    if (await ask('', { title: `Ta fshijmë kategorinë “${category.name}”?`, yes: 'Fshije', danger: true }) && !productsIn(category).length) removeCategory(category);
    return;
  }
  const targets = categories.filter(c => c !== category && (c.kind === 'service') === (category.kind === 'service'));
  if (!targets.length) return toast(`Ka ${count} produkte dhe s'ka kategori tjetër të njëjtë. Shto një ose fshi produktet.`);
  deletedCategory = category;
  $('#category-move-title').textContent = category.name;
  $('#category-move-text').textContent = `Ka ${count} ${count === 1 ? 'produkt' : 'produkte'}. Produktet nuk fshihen: zgjidh ku të kalojnë.`;
  $('#category-move-to').innerHTML = '<option value="">Zgjidh kategorinë</option>' + targets.map(c => `<option>${esc(c.name)}</option>`).join('');
  $('#category-move-dialog').showModal();
}
$('#category-move-form').onsubmit = e => {
  e.preventDefault();
  const target = $('#category-move-to').value, category = deletedCategory;
  if (!category || !categories.some(c => c.name === target)) return;
  productsIn(category).forEach(p => { p.category = target; });
  $('#category-move-dialog').close(); removeCategory(category);
};
$('#category-list').onclick = e => {
  const button = e.target.closest('[data-open-category],[data-edit-category],[data-delete-category]'); if (!button) return;
  if (button.dataset.openCategory !== undefined) return openCategoryProducts(categories[button.dataset.openCategory].name);
  if (button.dataset.editCategory !== undefined) openCategory(categories[button.dataset.editCategory]);
  else deleteCategory(categories[button.dataset.deleteCategory]);
};
document.querySelectorAll('.close-category').forEach(b => b.onclick = () => $('#category-dialog').close());
document.querySelectorAll('.close-category-move').forEach(b => b.onclick = () => $('#category-move-dialog').close());

$('#spec-fields').innerHTML = SPEC_KEYS.map(k => `<label>${SPECS[k].label}` + (SPECS[k].options
  ? `<select id="spec-${k}"><option value="">—</option>${SPECS[k].options.map(o => `<option>${o}</option>`).join('')}</select>`
  : `<input id="spec-${k}" maxlength="80" autocomplete="off" placeholder="${SPECS[k].placeholder}">`) + '</label>').join('');
/* Një vlerë nga importi që s'është në listë shtohet si opsion, që të mos humbasë. */
function setSpec(key, value) {
  const field = $('#spec-' + key), text = String(value ?? '');
  if (field.tagName === 'SELECT' && text && ![...field.options].some(o => o.value === text)) field.add(new Option(text));
  field.value = text;
}
/* Duken fushat e llojit, dhe çdo fushë tjetër që ka të dhëna: asgjë nuk humbet fshehtas. */
function toggleSpecFields() {
  const category = $('#category').value, own = category ? KIND_SPECS[kindOf(category)] || [] : [];
  let visible = 0;
  SPEC_KEYS.forEach(k => {
    const field = $('#spec-' + k), show = own.includes(k) || Boolean(field.value.trim());
    field.closest('label').hidden = !show; if (show) visible++;
  });
  $('#spec-fields').hidden = !visible;
  /* Servisi nuk ka stok: sasia dhe pragu nuk kërkohen. */
  const service = isService({ category });
  ['quantity','minimum'].forEach(id => { $('#' + id).closest('label').hidden = service; $('#' + id).disabled = service; });
}

/* Pas barcode-it kalohet te fusha e parë bosh. */
function afterBarcode() { $(!$('#name').value.trim() ? '#name' : !$('#category').value ? '#category' : '#salePrice').focus(); }
/* Lexuesit 2D lexojnë edhe QR-në e kutisë dhe shkruajnë linkun e saj. Vetëm
   barcode-i me vija pranohet: linku njihet nga fillimi ("https" mbetet i tillë
   edhe kur tastiera shqipe i ndryshon ":" dhe "/"), nga "://" ose nga gjatësia. */
function isQrText(value) {
  const text = String(value || '').trim();
  return text.length > 60 || /^(https?|www\.|wifi:|begin:|mailto:|tel:|smsto?:|geo:)/i.test(text) || text.includes('://')
    || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,6}[\/?]/i.test(text);
}
function rejectQr(field) {
  if (!isQrText(field.value)) return false;
  field.value = '';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  toast('Ky është kod QR · skano barcode-in me vija');
  field.focus();
  return true;
}
/* Shkronjat vijnë një nga një: kontrollohet kur lexuesi ka mbaruar. */
['#sku','#barcode-input','#sale-search','#search','#manage-search'].forEach(id => {
  const field = $(id); let timer = null;
  field.addEventListener('input', () => { clearTimeout(timer); if (field.value) timer = setTimeout(() => {
    if (!products.some(p => p.sku === field.value.trim())) rejectQr(field);
  }, 250); });
});
/* Skanimi njihet vetëm te fushat e barcode-it. Kur kursori është te çmimi, sasia,
   emri ose komenti, kodi hiqet dhe kthehet ajo që ishte. Lexuesi dallohet nga
   shpejtësia (6+ shenja, secila brenda 50ms; dora s'e bën dot); te numrat
   edhe nga gjatësia: asnjë çmim nuk ka 8 shifra. Enter-i i tij nuk ruan gjë. */
const strayScan = { field: null, before: '', focused: '', text: '', count: 0, last: 0, timer: null };
function scanGuarded(field) { return field instanceof HTMLElement && field.matches('input[type="number"],#name,#category-name,#sale-comment,#sale-plate'); }
function isStrayScan(field) {
  if (strayScan.field !== field) return false;
  if (field.type !== 'number') return strayScan.count >= 8 && (/^\d{8,14}$/.test(strayScan.text) || isQrText(strayScan.text));
  return strayScan.count >= 6 || field.value.replace(/\D/g, '').length >= 8;
}
function undoStrayScan(field) {
  clearTimeout(strayScan.timer);
  field.value = strayScan.count >= 6 ? strayScan.before : strayScan.focused;
  Object.assign(strayScan, { field: null, count: 0, text: '' });
  field.dispatchEvent(new Event('input', { bubbles: true }));
  toast('Barcode-i nuk u mor këtu · kliko te fusha e barcode-it dhe skanoje');
}
document.addEventListener('focusin', e => { if (scanGuarded(e.target)) strayScan.focused = e.target.value; });
document.addEventListener('beforeinput', e => {
  const field = e.target;
  if (!scanGuarded(field) || !String(e.inputType).startsWith('insertText')) return;
  if (strayScan.field !== field || e.timeStamp - strayScan.last > 50) Object.assign(strayScan, { field, before: field.value, text: '', count: 0 });
  strayScan.count++; strayScan.text += e.data || ''; strayScan.last = e.timeStamp;
  clearTimeout(strayScan.timer);
  strayScan.timer = setTimeout(() => { if (isStrayScan(field)) undoStrayScan(field); }, 120);
}, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !scanGuarded(e.target) || e.timeStamp - strayScan.last > 200 || !isStrayScan(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  undoStrayScan(e.target);
}, true);

/* Lexuesi dërgon Enter pas kodit: nuk duhet ta ruajë produktin të paplotësuar. */
$('#sku').onkeydown = e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (rejectQr($('#sku'))) return;
  if ($('#sku').value.trim()) afterBarcode();
};

$('#product-form').addEventListener('submit', e => {
  e.preventDefault();
  const id = $('#product-id').value;
  const previous = id ? products.find(p => p.id === id) : null;
  const data = { id: id || crypto.randomUUID(), name: $('#name').value.trim(), sku: $('#sku').value.trim(), category: $('#category').value.trim(), quantity: Number($('#quantity').value), minimum: Number($('#minimum').value), price: Number($('#price').value), salePrice: Number($('#salePrice').value), ...Object.fromEntries(SPEC_KEYS.map(k => [k, $('#spec-' + k).value.trim()])) };
  if (isService(data)) { data.quantity = isService(previous) ? previous.quantity : 0; data.minimum = 0; }
  if (data.sku !== previous?.sku && rejectQr($('#sku'))) return;
  if (products.some(p => p.sku.toLowerCase() === data.sku.toLowerCase() && p.id !== id)) return toast('Ky barcode ekziston tashmë');
  products = id ? products.map(p => p.id === id ? data : p) : [data, ...products];
  const difference = data.quantity - (previous?.quantity || 0);
  if (difference !== 0) recordMovement(data, difference, difference > 0 ? 'in' : 'out', previous ? 'Ndryshim nga formulari' : 'Stok fillestar');
  save(id ? 'Produkti u përditësua' : 'Produkti u shtua'); $('#product-dialog').close(); renderInventory();
  if (labelAfterSave) { openLabel(data); setTimeout(() => printReceipt(false, true), 100); }
});

const productAction = e => {
  const button = e.target.closest('[data-action]'); if (!button) return;
  const product = products.find(p => p.id === button.dataset.id); if (!product) return;
  if (button.dataset.action === 'sell') { showView('sale'); addToCart(product); }
  if (button.dataset.action === 'label') openLabel(product);
  if (button.dataset.action === 'edit') openProduct(product);
  if (button.dataset.action === 'stock') {
    $('#stock-id').value = product.id; $('#stock-title').textContent = product.name; $('#stock-amount').value = 1; stockMode = 'add';
    document.querySelectorAll('.stock-type').forEach(b => b.classList.toggle('active', b.dataset.type === 'add')); $('#stock-dialog').showModal();
  }
  if (button.dataset.action === 'delete') {
    ask('', { title: `Ta fshijmë “${product.name}”?`, yes: 'Fshije', danger: true }).then(ok => {
      if (!ok || !products.includes(product)) return;
      if (product.quantity > 0) { const removed = { ...product, quantity: 0 }; recordMovement(removed, product.quantity, 'out', 'Produkt i fshirë'); }
      products = products.filter(p => p.id !== product.id); save('Produkti u fshi'); renderInventory();
    });
  }
};
['#product-list','#manage-list'].forEach(id => $(id).addEventListener('click', productAction));

/* ---------------- Barcode i brendshëm (EAN-13) dhe etiketa ----------------
   Artikujt pa barcode (goma, pjesë, shërbime) marrin një kod nga programi:
   EAN-13 me prefiks 200, zona "në dyqan" e GS1, që nuk përkon kurrë me kodin e
   një prodhuesi dhe që çdo scanner USB e lexon. Numri rendor ruhet te counters
   (pra edhe në backup) dhe kalon mbi kodet e zëna, p.sh. pas një importi ose
   rikthimi. Etiketa vizatohet si SVG nga vetë programi, pa bibliotekë. */
const BARCODE_SERIES = 'EAN-200';
const EAN_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function ean13CheckDigit(first12) {
  const sum = [...first12].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return String((10 - sum % 10) % 10);
}
function isEan13(code) {
  const text = String(code ?? '');
  return /^\d{13}$/.test(text) && ean13CheckDigit(text.slice(0, 12)) === text[12];
}
function nextInternalBarcode() {
  const used = new Set();
  products.forEach(p => { if (p.sku) used.add(String(p.sku).trim()); });
  sales.forEach(sale => (sale.items || []).forEach(item => { if (item.sku) used.add(String(item.sku)); }));
  movements.forEach(m => { if (m.sku) used.add(String(m.sku)); });
  let next = Math.max(0, Math.floor(Number(counters[BARCODE_SERIES]) || 0)), code = '';
  do {
    if (++next > 999999999) return null;
    const body = '200' + String(next).padStart(9, '0');
    code = body + ean13CheckDigit(body);
  } while (used.has(code));
  counters[BARCODE_SERIES] = next; saveCounters();
  return code;
}
/* 95 module: roja 101, 6 shifra L/G sipas shifrës së parë, mesi 01010, 6 shifra R, roja 101. */
function ean13Modules(code) {
  const d = [...String(code)].map(Number);
  const right = n => EAN_L[n].replace(/[01]/g, bit => bit === '1' ? '0' : '1');
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += EAN_PARITY[d[0]][i - 1] === 'L' ? EAN_L[d[i]] : [...right(d[i])].reverse().join('');
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += right(d[i]);
  return bits + '101';
}
/* 1 modul = 1 njësi; zona e qetë 11 majtas, 7 djathtas. Rojet zbresin më poshtë,
   shifrat shkruhen poshtë shiritave si në çdo EAN-13. */
function ean13Svg(code) {
  if (!isEan13(code)) return '';
  const bits = ean13Modules(code), quiet = 11, bar = 54, guard = 59;
  const isGuard = i => i < 3 || (i >= 45 && i < 50) || i >= 92;
  let rects = '';
  for (let i = 0; i < 95; i++) {
    if (bits[i] !== '1') continue;
    let run = 1;
    while (bits[i + run] === '1') run++;
    rects += `<rect x="${quiet + i}" y="0" width="${run}" height="${isGuard(i) ? guard : bar}"/>`;
    i += run - 1;
  }
  const digit = (x, n, anchor = 'middle') => `<text x="${x}" y="${bar + 8}" text-anchor="${anchor}">${n}</text>`;
  let digits = digit(quiet - 2, code[0], 'end');
  for (let k = 0; k < 6; k++) digits += digit(quiet + 3 + 7 * k + 3.5, code[1 + k]);
  for (let k = 0; k < 6; k++) digits += digit(quiet + 50 + 7 * k + 3.5, code[7 + k]);
  return `<svg class="label-svg" viewBox="0 0 ${quiet + 95 + 7} ${bar + 10}" shape-rendering="crispEdges" role="img" aria-label="Barcode ${esc(code)}">`
    + `<g fill="#000">${rects}</g><g fill="#000" font-size="8.5" font-family="Arial, Helvetica, sans-serif">${digits}</g></svg>`;
}
/* Code 128 për kodet që s'janë EAN-13: UPC me 12 shifra, kode me shkronja.
   Vlera e çdo simboli është gjerësia e 6 vijave (shirit, hapësirë, …). */
const CODE128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 '
  + '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 '
  + '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 '
  + '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 '
  + '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 '
  + '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
function code128Values(code) {
  const pairs = text => text.match(/../g).map(Number);
  let values;
  if (/^\d{4,}$/.test(code)) {   // vetëm shifra: seti C, dy shifra për simbol
    const even = code.length - code.length % 2;
    values = [105, ...pairs(code.slice(0, even))];
    if (even < code.length) values.push(100, code.charCodeAt(even) - 32);
  } else values = [104, ...[...code].map(ch => ch.charCodeAt(0) - 32)];
  const check = values.reduce((sum, value, i) => sum + value * (i || 1), 0) % 103;
  return [...values, check, 106];
}
/* Etiketa është 40mm: moduli normal 0,25mm; kodet e gjata ngushtohen deri 0,17mm. */
function code128Svg(code) {
  const text = String(code ?? '').trim();
  if (!/^[\x20-\x7e]+$/.test(text)) return '';
  const widths = code128Values(text).map(value => CODE128[value]).join('');
  const total = [...widths].reduce((sum, w) => sum + Number(w), 0) + 20;
  const module = Math.min(0.25, 39 / total);
  if (module < 0.17) return '';
  const mm = 1 / module, bar = 13.4 * mm;
  let x = 10, rects = '';
  [...widths].forEach((w, i) => { if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="${bar.toFixed(2)}"/>`; x += Number(w); });
  return `<svg class="label-svg" style="--w:${(total * module).toFixed(2)}mm" viewBox="0 0 ${total} ${(16 * mm).toFixed(2)}" shape-rendering="crispEdges" role="img" aria-label="Barcode ${esc(text)}">`
    + `<g fill="#000">${rects}</g><text x="${total / 2}" y="${(15.6 * mm).toFixed(2)}" text-anchor="middle" fill="#000" font-size="${(2.2 * mm).toFixed(2)}" font-family="Arial, Helvetica, sans-serif">${esc(text)}</text></svg>`;
}
function barcodeSvg(code) { return isEan13(code) ? ean13Svg(code) : code128Svg(code); }
function labelAction(p) {
  return `<button class="icon-btn" data-action="label" data-id="${p.id}" title="Printo etiketën me barcode" aria-label="Printo etiketën me barcode">▥</button>`;
}
function openLabel(product) {
  if (!product) return;
  const picture = barcodeSvg(product.sku);
  if (!picture) return toast('Kodi është i gjatë ose me shkronja si “ë” · te Redakto fshije dhe shtyp Gjenero');
  $('#label-name').textContent = product.name;
  $('#label-bars').innerHTML = picture;
  $('#label-dialog').showModal();
}
/* Fotoja e barcode-it te formulari, sapo kodi gjenerohet ose skanohet. */
function renderSkuPreview() {
  const picture = barcodeSvg($('#sku').value.trim());
  $('#sku-preview').hidden = !picture;
  $('#sku-preview-bars').innerHTML = picture;
}
$('#sku').oninput = renderSkuPreview;
/* Etiketa printohet vetëm pasi produkti u ruajt vërtet: një etiketë e ngjitur
   për një produkt që mungon nuk do të gjendej në arkë. */
let labelAfterSave = false;
$('#sku-print').onclick = () => { labelAfterSave = true; try { $('#product-form').requestSubmit(); } finally { labelAfterSave = false; } };
$('#sku-generate').onclick = () => {
  const field = $('#sku');
  if (field.value.trim()) { toast('Fusha ka tashmë një kod. Fshije nëse do një barcode të ri.'); field.focus(); field.select(); return; }
  const code = nextInternalBarcode();
  if (!code) return toast('Numrat e barcode-it të brendshëm mbaruan');
  field.value = code;
  toast('Barcode i ri: ' + code);
  renderSkuPreview();
  ($('#name').value.trim() ? $('#category') : $('#name')).focus();
};
/* Etiketa ka faqen e vet 40×30mm; fatura e radhës kthehet vetë në 80mm. Kur etiketa është
   hapur, pos.css lë në letër vetëm atë: gjendja merret nga [open], jo nga një
   klasë që mund të ngecte dhe t'i fshihte faturat e radhës. */
$('#label-print').onclick = () => printReceipt(false, true);
document.querySelectorAll('.close-label').forEach(b => b.onclick = () => $('#label-dialog').close());
$('#label-dialog').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

document.querySelectorAll('.stock-type').forEach(b => b.onclick = () => { stockMode = b.dataset.type; document.querySelectorAll('.stock-type').forEach(x => x.classList.toggle('active', x === b)); });
$('#stock-form').addEventListener('submit', e => {
  e.preventDefault(); const p = products.find(x => x.id === $('#stock-id').value), amount = Number($('#stock-amount').value);
  if (stockMode === 'remove' && amount > p.quantity) return toast('Sasia është më e madhe se stoku');
  p.quantity += stockMode === 'add' ? amount : -amount;
  recordMovement(p, amount, stockMode === 'add' ? 'in' : 'out', stockMode === 'add' ? 'Hyrje manuale' : 'Dalje manuale');
  save('Stoku u përditësua'); $('#stock-dialog').close(); renderInventory();
});

function renderSaleProducts() {
  const query = $('#sale-search').value.trim().toLowerCase();
  const list = products.filter(p => hasStock(p) && matchesQuery(p, query));
  $('#sale-product-list').innerHTML = list.map(p => `<button class="sale-product" data-id="${p.id}" type="button"><span><strong>${esc(p.name)}</strong><small>${specText(p) ? esc(specText(p)) + ' · ' : ''}${esc(p.sku)} · ${isService(p) ? 'shërbim' : p.quantity + ' në stok'}</small></span><b>${money(p.salePrice)}</b><i>＋</i></button>`).join('') || '<p class="no-results">Nuk u gjet asnjë produkt në stok.</p>';
}
function addToCart(product) {
  if (!product || !hasStock(product)) return toast('Produkti nuk ka stok');
  const item = cart.find(x => x.id === product.id);
  if (item && !hasStock(product, item.qty + 1)) return toast('Nuk ka më njësi në stok');
  if (item) item.qty++; else cart.push({ id: product.id, qty: 1, salePrice: product.salePrice });
  renderCart(); toast(product.name + ' u shtua');
}
function scanBarcode() {
  const code = $('#barcode-input').value.trim();
  if (!code) return;
  const product = products.find(p => p.sku.toLowerCase() === code.toLowerCase());
  if (!product && rejectQr($('#barcode-input'))) return;
  $('#barcode-input').value = '';
  if (!product) return toast('Barcode nuk u gjet');
  addToCart(product); $('#barcode-input').focus();
}
function cartItemPrice(item, product) {
  const price = Number(item.salePrice);
  return Number.isFinite(price) && price >= 0 ? price : Number(product?.salePrice) || 0;
}
function cartTotal() { return cart.reduce((sum, item) => { const p = products.find(x => x.id === item.id); return sum + (p ? cartItemPrice(item, p) * item.qty : 0); }, 0); }
function renderCart() {
  cart = cart.filter(item => products.some(p => p.id === item.id));
  $('#cart-items').innerHTML = cart.map(item => { const p = products.find(x => x.id === item.id), price = cartItemPrice(item, p); return `<div class="cart-item"><div class="cart-product"><strong>${esc(p.name)}</strong><small>${money(price)} × ${item.qty}</small></div><div class="qty-controls"><button data-cart="minus" data-id="${p.id}">−</button><span>${item.qty}</span><button data-cart="plus" data-id="${p.id}">＋</button></div><label class="cart-price-label"><input class="cart-price-input" data-cart-price="${p.id}" type="number" min="0" step="0.01" value="${price}" aria-label="Çmimi i shitjes për ${esc(p.name)}"><span>Lek</span></label><button class="remove-cart" data-cart="remove" data-id="${p.id}">×</button></div>`; }).join('');
  const count = cart.reduce((s,x) => s + x.qty, 0), total = cartTotal();
  $('#cart-empty').hidden = cart.length > 0; $('#cart-count').textContent = count; $('#cart-total').textContent = money(total);
  const emptyCart = cart.length === 0;
  $('#complete-sale-fiscal').disabled = emptyCart; $('#complete-sale-plain').disabled = emptyCart; updateChange();
}
function updateChange() { const total = cartTotal(), payment = Number($('#payment').value) || 0; $('#change').textContent = money(Math.max(0, payment - total)); }

function renderAlerts() {
  const low = products.filter(isLowStock).sort((a,b) => a.quantity - b.quantity);
  $('#alert-count').textContent = low.length;
  $('#stock-alert').classList.toggle('has-alerts', low.length > 0);
  $('#low-stock-list').innerHTML = low.length ? low.map(p => `<div class="low-stock-item"><span><strong>${esc(p.name)}</strong><small>${esc(p.sku)}</small></span><b class="${p.quantity === 0 ? 'out-text' : ''}">${p.quantity} / ${p.minimum}</b></div>`).join('') : '<p class="no-results">Asnjë produkt me stok të ulët.</p>';
}

function renderSellers() {
  const activeSales = sales.filter(sale => sale.status !== 'cancelled');
  const sellerSales = username => activeSales.filter(sale => sale.sellerUsername === username);
  $('#stat-sellers').textContent = users.filter(user => user.active !== false).length;
  $('#stat-sales-total').textContent = money(activeSales.reduce((sum, sale) => sum + sale.total, 0));
  $('#stat-transactions').textContent = activeSales.length;
  $('#seller-list').innerHTML = users.map(user => {
    const records = sellerSales(user.username);
    const amount = records.reduce((sum, sale) => sum + sale.total, 0);
    const units = records.reduce((sum, sale) => sum + sale.items.reduce((n, item) => n + item.qty, 0), 0);
    const last = records.length ? new Date(records.at(-1).date).toLocaleString('sq-AL') : '—';
    const active = user.active !== false;
    const created = new Date(user.createdAt).toLocaleDateString('sq-AL');
    return `<tr class="${active ? '' : 'inactive-row'}"><td><strong>${esc(user.name)}</strong><div class="sku">Krijuar më ${created}</div></td><td>${esc(user.username)} <span class="account-status ${active ? 'active' : 'inactive'}">${active ? 'Aktiv' : 'Çaktivizuar'}</span></td><td>${records.length}</td><td>${units}</td><td><strong>${money(amount)}</strong></td><td>${last}</td><td><div class="actions account-actions"><button class="icon-btn" data-password-seller="${esc(user.username)}">Password</button><button class="icon-btn" data-toggle-seller="${esc(user.username)}">${active ? 'Çaktivizo' : 'Aktivizo'}</button><button class="icon-btn danger" data-delete-seller="${esc(user.username)}">Fshi</button></div></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="no-results">Nuk është krijuar ende asnjë shitës.</td></tr>';
}

function filteredSales() {
  const query = $('#history-search').value.trim().toLowerCase();
  const date = $('#history-date').value;
  const allowedSales = isAdmin() ? sales : sales.filter(sale => sale.sellerUsername === currentUser.username);
  return [...allowedSales].reverse().filter(sale => {
    const sellerText = (sale.sellerName || sale.sellerUsername || '').toLowerCase();
    const matchesText = !query || sale.id.toLowerCase().includes(query) || sellerText.includes(query);
    const matchesDate = !date || localDateKey(sale.date) === date;
    return matchesText && matchesDate;
  });
}

function localDateKey(value) {
  const date = new Date(value);
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function renderHistory() {
  const records = filteredSales();
  const active = records.filter(sale => sale.status !== 'cancelled');
  const units = active.reduce((sum, sale) => sum + sale.items.reduce((n, item) => n + item.qty, 0), 0);
  $('#history-count').textContent = records.length;
  $('#history-total').textContent = money(active.reduce((sum, sale) => sum + sale.total, 0));
  $('#history-units').textContent = units;
  $('#history-result').textContent = records.length + (records.length === 1 ? ' faturë' : ' fatura');
  $('#history-list').innerHTML = records.map(sale => {
    const count = sale.items.reduce((sum, item) => sum + item.qty, 0);
    const cancelled = sale.status === 'cancelled';
    const canCancel = !cancelled && (isAdmin() || (sale.sellerUsername === currentUser.username && localDateKey(sale.date) === localDateKey(new Date())));
    const canFiscalize = !cancelled && sale.fiscal === true && sale.fiscalStatus !== 'sent' && isAdmin();
    const fiscalizeLabel = sale.fiscalStatus === 'offline' ? 'Kontrollo' : 'Fiskalizo';
    return `<tr class="${cancelled ? 'cancelled-row' : ''}"><td><strong>${esc(sale.id)}</strong>${cancelled ? '<span class="cancelled-badge">E anuluar</span>' : ''}${fiscalBadge(sale)}</td><td>${new Date(sale.date).toLocaleString('sq-AL')}</td><td>${esc(sale.sellerName || sale.sellerUsername || '—')}</td><td>${count}</td><td><strong>${money(sale.total)}</strong></td><td>${money(sale.payment ?? sale.total)}</td><td><div class="actions"><button class="icon-btn sale-action" data-sale-id="${sale.id}">Shiko / Printo</button>${canFiscalize ? `<button class="icon-btn" data-fiscalize-sale="${sale.id}">${fiscalizeLabel}</button>` : ''}${canCancel ? `<button class="icon-btn danger" data-cancel-sale="${sale.id}">Anulo</button>` : ''}</div></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="no-results">Nuk u gjet asnjë faturë.</td></tr>';
}

/* I njejti titull me dhe pa fiskalizim: ndryshimi i vetem ne leter janë kodet
   NSLF/NIVF, qe dalin vetem kur fatura eshte vertet fiskalizuar. */
function receiptTypeLabel(sale) {
  return sale.status === 'cancelled' ? 'FATURË SHITJE · ANULUAR' : 'FATURË SHITJE';
}

/* Numri i fatures ne trajten e programit fiskal: 559/2026/<TCR>. Pa TCR mbetet
   numri yne i brendshem, qe fatura te jete gjithmone e identifikueshme. */
function invoiceLabel(sale, tcr) {
  const match = /(\d+)$/.exec(sale.id || "");
  const ordinal = match ? String(Number(match[1])) : sale.id;
  const year = new Date(sale.date).getFullYear();
  return tcr ? ordinal + "/" + year + "/" + tcr : sale.id;
}

/* Data si e shtyp programi fiskal: 04-12-26 16:47 (ora vendore, jo UTC). */
function receiptDate(iso) {
  const d = new Date(iso), p = n => String(n).padStart(2, "0");
  return p(d.getDate()) + "-" + p(d.getMonth() + 1) + "-" + String(d.getFullYear()).slice(-2)
    + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

/* Kodi QR i linkut te verifikimit, si SVG qe del i mprehte edhe ne printerin
   termik. Pa bibliotekën qrcode.js ose me tekst te pakodueshem kthen bosh. */
function qrSvg(text) {
  if (!text || typeof window.qrcode !== "function") return "";
  try {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), q = 2, size = n + q * 2;
    let path = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += "M" + (c + q) + " " + (r + q) + "h1v1h-1z";
    return "<svg class=\"receipt-qr\" viewBox=\"0 0 " + size + " " + size + "\" shape-rendering=\"crispEdges\" role=\"img\" aria-label=\"Kodi QR i faturës\">"
      + "<rect width=\"" + size + "\" height=\"" + size + "\" fill=\"#fff\"/><path d=\"" + path + "\" fill=\"#000\"/></svg>";
  } catch { return ""; }
}

function fillReceipt(sale) {
  /* Nese programi i fiskalizimit kthen faturen e gatshme, shtypet ajo e paprekur. */
  const fromApi = sale.fiscal === true && sale.fiscalData && sale.fiscalData.receipt;
  const raw = $("#receipt-raw"), local = $("#receipt-local");
  if (raw && local) {
    raw.textContent = fromApi ? sale.fiscalData.receipt : "";
    raw.hidden = !fromApi; local.hidden = Boolean(fromApi);
  }
  if (fromApi) return;

  const config = window.Fiscal ? window.Fiscal.getConfig() : {};
  const issued = sale.fiscal === true && (sale.fiscalStatus === "sent" || sale.fiscalStatus === "offline");
  const data = issued ? (sale.fiscalData || {}) : {};
  const hasCodes = Boolean(data.nivf || data.nslf);
  const tcr = data.tcr || config.tcr || "";
  const vat = vatSubject();

  $("#rc-name").textContent = BUSINESS.name;
  $("#rc-nipt").textContent = BUSINESS.nipt;
  $("#rc-addr").textContent = BUSINESS.address;
  $("#receipt-type").textContent = receiptTypeLabel(sale);
  /* Numri dhe ora e faturës fiskale janë ato që ktheu pos.al (p.sh.
     27/2024/bc501vm698): numëratori i tyre s'është numri ynë FT-…. */
  $("#receipt-number").textContent = data.invNum || invoiceLabel(sale, hasCodes ? tcr : "");
  $("#receipt-date").textContent = receiptDate(data.issued || sale.date);
  $("#rc-currency").textContent = BUSINESS.currency;
  $("#rc-vat").textContent = vat ? "Po" : "Jo";

  /* Kolonat e artikullit si ne faturen fiskale: sasia, cmimi, vlera pa TVSH,
     TVSH dhe totali. Kur biznesi nuk eshte subjekt i TVSH-se, TVSH-ja eshte 0
     dhe vlera pa TVSH barazohet me totalin — pikerisht si e shtyp programi. */
  $("#receipt-items").innerHTML = sale.items.map(item => {
    const line = item.qty * item.price;
    const tax = vat ? line - line / (1 + BUSINESS.vatRate) : 0;
    const net = line - tax;
    return "<div class=\"rc-item\"><div class=\"rc-item-name\"><em>" + esc(item.name)
      + "</em><span>Copë</span></div><div class=\"rc-item-nums\"><span>" + item.qty
      + "</span><span>" + amount(item.price) + "</span><span>" + amount(net)
      + "</span><span>" + amount(tax) + "</span><span>" + amount(line) + "</span></div></div>";
  }).join("");
  $("#receipt-total").textContent = amount(sale.total) + " " + BUSINESS.currency;

  const kind = PAYMENT_KINDS[sale.paymentMethod] || PAYMENT_KINDS.cash;
  $("#rc-invoice-kind").textContent = kind.invoice;
  $("#rc-payment-kind").textContent = kind.payment;

  /* NSLF dhe NIVF: vetem kur fatura eshte vertet fiskalizuar. Mungesa e tyre
     eshte i vetmi ndryshim midis fatures me dhe asaj pa fiskalizim. */
  const fiscalBox = $("#receipt-fiscal");
  if (fiscalBox) {
    const rows = [];
    if (data.nslf) rows.push("<div class=\"rc-code\"><span>NSLF</span><b>" + esc(data.nslf) + "</b></div>");
    if (data.nivf) rows.push("<div class=\"rc-code\"><span>NIVF</span><b>" + esc(data.nivf) + "</b></div>");
    fiscalBox.innerHTML = rows.join("");
    fiscalBox.hidden = rows.length === 0;
  }

  /* Poshte majtas kodet e arkes, etiketa mbi vlere; djathtas QR-ja e linkut te
     verifikimit — si te pos.al. Te dyja dalin vetem per fature te fiskalizuar. */
  const codes = $("#rc-codes"), qrBox = $("#rc-qr");
  const link = hasCodes ? String(data.qr || "") : "";
  if (codes) {
    const rows = [];
    if (hasCodes) {
      if (tcr) rows.push("<b>TCR:</b><span>" + esc(tcr) + "</span>");
      const operator = data.operatorCode || config.operatorCode, unit = data.businessUnit || config.businessUnit;
      if (operator) rows.push("<b>Kodi i operatorit:</b><span>" + esc(operator) + "</span>");
      if (unit) rows.push("<b>Njësi biznesi:</b><span>" + esc(unit) + "</span>");
    }
    codes.innerHTML = rows.join("");
  }
  if (qrBox) {
    /* Fatura pa fiskalizim ka edhe ajo QR, qe te dale e plote si ajo fiskale.
       Poshte saj nuk shkruhet asgje (keshtu e deshi pronari), por QR-ja mban
       tekst te vertete (dyqani, "Fature pa fiskalizim", numri, data, totali),
       jo linkun e tatimeve: kush e skanon e kupton qe s'eshte fiskale. */
    /* Vetem shkronja ASCII: cdo telefon e lexon njesoj, pa probleme me "ë". */
    const plain = sale.fiscal !== true;
    const text = plain ? [
      BUSINESS.name + (BUSINESS.nipt ? " - NIPT " + BUSINESS.nipt : ""),
      "Fature pa fiskalizim " + sale.id,
      receiptDate(sale.date) + " - " + amount(sale.total) + " " + BUSINESS.currency
    ].join("\n") : "";
    const picture = plain ? qrSvg(text)
      : !link ? ""
      : /^data:image|\.(png|jpe?g|gif|svg)$/i.test(link)
        ? "<img class=\"receipt-qr\" src=\"" + esc(link) + "\" alt=\"Kodi QR i faturës\">"
        : qrSvg(link);
    qrBox.innerHTML = !picture ? "" : plain ? picture : picture + "<small>Detajet e faturës</small>";
    qrBox.dataset.link = link;
    qrBox.dataset.text = text;
  }
  if ($("#rc-foot")) $("#rc-foot").hidden = !(codes && codes.innerHTML) && !(qrBox && qrBox.innerHTML);
  if ($("#receipt-verify")) $("#receipt-verify").hidden = !/^https?:\/\//i.test(link);

  const notes = [];
  if (sale.plate) notes.push("Targa: " + sale.plate + (sale.km ? " · " + kmText(sale.km) : ""));
  if (sale.comment) notes.push("Shënim: " + sale.comment);
  if (sale.status === "cancelled") notes.push("KJO FATURË ËSHTË ANULUAR.");
  if (sale.fiscal === true && sale.fiscalStatus === "offline") notes.push("Fatura u lëshua offline: NIVF-ja shtohet kur pos.al ta fiskalizojë (e riprovon vetë çdo 30 minuta).");
  else if (sale.fiscal === true && sale.fiscalStatus !== "sent") notes.push("KUJDES: kjo kopje nuk është fiskalizuar. Rishtypja e faturës duhet bërë pas lidhjes me programin e fiskalizimit.");
  $("#receipt-comment").textContent = notes.join("\n");
  $("#receipt-comment").hidden = notes.length === 0;
}

/* Fatura shfaqet gjithmone ne ekran perpara se te shkoje te printeri. Keshtu
   arketari e sheh ate qe shiti edhe kur printeri nuk pergjigjet, dhe printimi
   mbetet nje buton larg — si te programi i fiskalizimit. */
function showReceipt(sale) {
  fillReceipt(sale);
  const dialog = $("#receipt-dialog");
  if (!dialog || typeof dialog.showModal !== "function") { window.print(); return; }
  const offline = sale.fiscal === true && sale.fiscalStatus === "offline";
  const failed = sale.fiscal === true && sale.fiscalStatus !== "sent" && !offline;
  const head = $("#receipt-pop-head"), title = $("#receipt-pop-title");
  if (head) head.className = "rc-pop-head" + (failed ? " warn" : "");
  if (title) title.textContent = failed ? "Fatura u ruajt — pa fiskalizim" : offline ? "Sukses — offline" : "Sukses";
  if (!dialog.open) dialog.showModal();
}

function printSavedSale(sale) {
  if (!sale) return;
  const dialog = $("#sale-detail-dialog");
  if (dialog && dialog.open) dialog.close();
  showReceipt(sale);
}

function openSaleDetail(sale) {
  selectedSale = sale;
  $('#detail-number').textContent = sale.id;
  $('#detail-meta').textContent = new Date(sale.date).toLocaleString('sq-AL') + ' · ' + sale.sellerName;
  $('#detail-items').innerHTML = sale.items.map(item => `<div class="detail-item"><span><strong>${esc(item.name)}</strong><small>${item.qty} × ${money(item.price)}</small></span><b>${money(item.qty * item.price)}</b></div>`).join('');
  $('#detail-comment').textContent = [sale.plate && 'Targa: ' + sale.plate + (sale.km ? ' · ' + kmText(sale.km) : ''), sale.comment && 'Koment: ' + sale.comment].filter(Boolean).join('\n');
  $('#detail-comment').hidden = !sale.comment && !sale.plate;
  $('#detail-total').textContent = money(sale.total);
  $('#sale-detail-dialog').showModal();
}

function cancelSale(sale) {
  if (sale.status === 'cancelled') return;
  if (!isAdmin()) {
    const ownSale = sale.sellerUsername === currentUser.username;
    const sameDay = localDateKey(sale.date) === localDateKey(new Date());
    if (!ownSale || !sameDay) return toast('Mund të anulosh vetëm shitjet e tua të ditës');
    pendingCancellation = sale;
    $('#admin-auth-form').reset(); $('#admin-auth-error').textContent = '';
    $('#admin-auth-dialog').showModal(); setTimeout(() => $('#admin-auth-password').focus(), 50);
    return;
  }
  finishCancellation(sale);
}

async function finishCancellation(sale) {
  /* Anulimi këtu nuk arrin te programi fiskal: arkëtari duhet ta dijë. Edhe një
     faturë e dërguar pa përgjigje mund të jetë lëshuar atje. */
  const issued = sale.fiscal === true && (['sent', 'offline'].includes(sale.fiscalStatus) || sale.fiscalSentAt);
  const warning = !issued ? '' : '\n\nKUJDES: anulohet vetëm në këtë program. '
    + (['sent', 'offline'].includes(sale.fiscalStatus) ? 'Te programi i fiskalizimit (pos.al) fatura mbetet e vlefshme: anuloje edhe atje.'
      : 'Fatura mund të jetë lëshuar te programi i fiskalizimit (pos.al): kontrolloje dhe anuloje edhe atje.');
  if (!await ask('Produktet do të rikthehen në stok.' + warning, { title: `Ta anulojmë faturën ${sale.id}?`, yes: 'Anuloje', danger: true })) return;
  if (sale.status === 'cancelled') return;
  sale.items.forEach(item => {
    const product = products.find(p => p.id === item.productId);
    if (!product || item.service) return;
    product.quantity += item.qty;
    recordMovement(product, item.qty, 'return', 'Anulim ' + sale.id);
  });
  sale.status = 'cancelled';
  sale.cancelledAt = new Date().toISOString();
  sale.cancelledBy = currentUser.username;
  saveSales(); save('Fatura u anulua dhe stoku u rikthye');
  notifyTelegram(`❌ Faturë e anuluar · ${sale.id}\nAnuloi: ${currentUser.name}\nShitësi: ${sale.sellerName || ''}\nTotali: ${money(sale.total)}`);
  renderHistory(); renderInventory(); renderSellers();
}

function filteredMovements() {
  const query = $('#movement-search').value.trim().toLowerCase();
  const type = $('#movement-type').value;
  const date = $('#movement-date').value;
  return [...movements].reverse().filter(item => {
    const text = `${item.productName} ${item.sku} ${item.userName} ${item.username} ${item.reference}`.toLowerCase();
    return (!query || text.includes(query)) && (!type || item.type === type) && (!date || item.date.slice(0, 10) === date);
  });
}

function renderMovements() {
  const records = filteredMovements();
  const incoming = records.filter(item => item.type === 'in').reduce((sum, item) => sum + item.quantity, 0);
  const outgoing = records.filter(item => item.type === 'out' || item.type === 'sale').reduce((sum, item) => sum + item.quantity, 0);
  $('#movement-count').textContent = records.length;
  $('#movement-in').textContent = incoming.toLocaleString('sq-AL');
  $('#movement-out').textContent = outgoing.toLocaleString('sq-AL');
  $('#movement-result').textContent = records.length + (records.length === 1 ? ' lëvizje' : ' lëvizje');
  const labels = { in: ['Hyrje', 'movement-in'], out: ['Dalje', 'movement-out'], sale: ['Shitje', 'movement-sale'], return: ['Rikthim', 'movement-return'] };
  $('#movement-list').innerHTML = records.map(item => {
    const [label, cls] = labels[item.type] || ['Ndryshim', ''];
    const sign = item.type === 'in' || item.type === 'return' ? '+' : '−';
    return `<tr><td>${new Date(item.date).toLocaleString('sq-AL')}</td><td><strong>${esc(item.productName)}</strong><div class="sku">${esc(item.sku)}</div></td><td><span class="movement-pill ${cls}">${label}</span></td><td><strong class="${cls}">${sign}${item.quantity}</strong></td><td>${item.stockAfter}</td><td>${esc(item.userName || item.username)}</td><td>${esc(item.reference || '—')}</td></tr>`;
  }).join('') || '<tr><td colspan="7" class="no-results">Nuk u gjet asnjë lëvizje stoku.</td></tr>';
}

function reportRange() {
  const now = new Date(), period = $('#report-period').value;
  if (period === 'custom') return { from: $('#report-from').value || '0000-01-01', to: $('#report-to').value || '9999-12-31' };
  if (period === 'today') { const today = localDateKey(now); return { from: today, to: today }; }
  if (period === 'month' || period === 'last-month') {
    const shift = period === 'month' ? 0 : 1;
    return { from: localDateKey(new Date(now.getFullYear(), now.getMonth() - shift, 1)), to: localDateKey(new Date(now.getFullYear(), now.getMonth() - shift + 1, 0)) };
  }
  return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
}

function itemCost(item) {
  if (Number.isFinite(Number(item.cost))) return Number(item.cost);
  return Number(products.find(product => product.id === item.productId)?.price || 0);
}

function renderReports() {
  const range = reportRange();
  const records = sales.filter(sale => sale.status !== 'cancelled' && localDateKey(sale.date) >= range.from && localDateKey(sale.date) <= range.to);
  const revenue = records.reduce((sum, sale) => sum + sale.total, 0);
  const items = records.flatMap(sale => sale.items);
  const units = items.reduce((sum, item) => sum + item.qty, 0);
  const profit = items.reduce((sum, item) => sum + (item.price - itemCost(item)) * item.qty, 0);
  $('#report-revenue').textContent = money(revenue);
  $('#report-profit').textContent = money(profit);
  $('#report-transactions').textContent = records.length;
  $('#report-items').textContent = units;

  const productMap = new Map();
  items.forEach(item => {
    const key = item.productId || item.name;
    const row = productMap.get(key) || { name: item.name, qty: 0, revenue: 0, profit: 0 };
    row.qty += item.qty; row.revenue += item.price * item.qty; row.profit += (item.price - itemCost(item)) * item.qty;
    productMap.set(key, row);
  });
  const top = [...productMap.values()].sort((a,b) => b.qty - a.qty);
  $('#top-products-list').innerHTML = top.map(row => `<tr><td><strong>${esc(row.name)}</strong></td><td>${row.qty}</td><td>${money(row.revenue)}</td><td><strong class="${row.profit < 0 ? 'negative' : 'positive'}">${money(row.profit)}</strong></td></tr>`).join('') || '<tr><td colspan="4" class="no-results">Nuk ka shitje për këtë periudhë.</td></tr>';

  const dayMap = new Map();
  records.forEach(sale => {
    const day = localDateKey(sale.date);
    const row = dayMap.get(day) || { transactions: 0, items: 0, revenue: 0 };
    row.transactions++; row.items += sale.items.reduce((sum, item) => sum + item.qty, 0); row.revenue += sale.total;
    dayMap.set(day, row);
  });
  const days = [...dayMap.entries()].sort((a,b) => b[0].localeCompare(a[0]));
  $('#daily-sales-list').innerHTML = days.map(([day, row]) => `<tr><td><strong>${new Date(day + 'T12:00:00').toLocaleDateString('sq-AL')}</strong></td><td>${row.transactions}</td><td>${row.items}</td><td><strong>${money(row.revenue)}</strong></td></tr>`).join('') || '<tr><td colspan="4" class="no-results">Nuk ka të dhëna ditore.</td></tr>';
}

$('#sale-product-list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) addToCart(products.find(p => p.id === b.dataset.id)); };
$('#cart-items').onclick = e => {
  const b = e.target.closest('[data-cart]'); if (!b) return; const item = cart.find(x => x.id === b.dataset.id), p = products.find(x => x.id === b.dataset.id);
  if (b.dataset.cart === 'plus') { if (!hasStock(p, item.qty + 1)) return toast('Nuk ka më njësi në stok'); item.qty++; }
  if (b.dataset.cart === 'minus') { item.qty--; if (item.qty < 1) cart = cart.filter(x => x !== item); }
  if (b.dataset.cart === 'remove') cart = cart.filter(x => x !== item); renderCart();
};
$('#cart-items').oninput = e => {
  const input = e.target.closest('[data-cart-price]'); if (!input) return;
  const item = cart.find(x => x.id === input.dataset.cartPrice), price = Number(input.value);
  if (!item || !Number.isFinite(price) || price < 0) return;
  item.salePrice = price;
  const row = input.closest('.cart-item'), detail = row?.querySelector('.cart-product small');
  if (detail) detail.textContent = `${money(price)} × ${item.qty}`;
  $('#cart-total').textContent = money(cartTotal()); updateChange();
};
$('#barcode-input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); scanBarcode(); } };
$('#barcode-add').onclick = scanBarcode; $('#sale-search').oninput = renderSaleProducts; $('#payment').oninput = updateChange;
$('#clear-cart').onclick = async () => { if (cart.length && await ask('', { title: 'Ta pastrojmë shportën?', yes: 'Pastroje', danger: true })) { cart = []; $('#sale-comment').value = ''; clearSaleVehicle(); renderCart(); } };

/* Konfirmimi para shitjes: asgjë nuk regjistrohet dhe asgjë nuk printohet
   derisa arkëtari ta pranojë faturën në këtë dritare. */
let confirmSaleDone = null;
let salePayKind = 'cash';
/* Pauze e shkurter qe hapi i fundit te shfaqet ne ekran. Nuk mbeshtetet vetem
   te requestAnimationFrame: ne dritare te minimizuar ai nuk thirret fare dhe
   shitja do ngelte ne mes. Timer-i e garanton vazhdimin. */
const nextFrame = () => new Promise(resolve => {
  let settled = false;
  const finish = () => { if (!settled) { settled = true; resolve(); } };
  setTimeout(finish, 80);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(finish, 0));
});

function settleSaleConfirm(value) {
  const done = confirmSaleDone;
  confirmSaleDone = null;
  if (done) done(value);
}

function askSaleConfirmation(fiscal, total, payment, comment) {
  const dialog = $('#confirm-sale-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return Promise.resolve(true);
  $('#confirm-sale-kind').textContent = fiscal ? 'FATURË ME FISKALIZIM' : 'FATURË PA FISKALIZIM';
  $('#confirm-sale-items').innerHTML = cart.map(item => {
    const p = products.find(x => x.id === item.id), price = cartItemPrice(item, p);
    return `<div class="confirm-item"><span>${esc(p.name)}<small>${item.qty} × ${money(price)}</small></span><strong>${money(item.qty * price)}</strong></div>`;
  }).join('');
  $('#confirm-sale-total').textContent = money(total);
  $('#confirm-sale-payment').textContent = money(payment);
  $('#confirm-sale-change').textContent = money(Math.max(0, payment - total));
  $('#confirm-sale-comment').textContent = comment;
  $('#confirm-sale-comment').hidden = !comment;
  $('#confirm-sale-note').textContent = fiscal
    ? 'Pas konfirmimit: shitja regjistrohet, stoku zbritet, formati i faturës kërkohet te programi i fiskalizimit dhe pastaj shkon te printeri termik.'
    : 'Pas konfirmimit: shitja regjistrohet, stoku zbritet dhe fatura shkon te printeri termik.';
  const steps = $('#confirm-sale-steps');
  steps.innerHTML = ''; steps.hidden = true;
  const okButton = $('#confirm-sale-ok');
  okButton.className = 'primary-btn confirm-ok ' + (fiscal ? 'fiscal' : 'plain');
  salePayKind = 'cash';
  document.querySelectorAll('#confirm-pay-kind .pay-opt').forEach(button =>
    button.classList.toggle('active', button.dataset.pay === 'cash'));
  $('#confirm-sale-actions').hidden = false;
  dialog.showModal();
  $('#confirm-sale-seller').textContent = currentUser.name;
  return new Promise(resolve => { confirmSaleDone = resolve; });
}

function saleStep(text) {
  const list = $('#confirm-sale-steps');
  if (!list) return null;
  list.hidden = false;
  const item = document.createElement('li');
  item.className = 'step';
  item.textContent = text;
  list.appendChild(item);
  return item;
}
function saleStepDone(item, state, text) {
  if (!item) return;
  item.className = 'step ' + (state || 'ok');
  if (text) item.textContent = text;
}

$('#confirm-sale-ok').onclick = () => settleSaleConfirm(true);
document.querySelectorAll('#confirm-pay-kind .pay-opt').forEach(button => {
  button.onclick = () => {
    salePayKind = button.dataset.pay;
    document.querySelectorAll('#confirm-pay-kind .pay-opt').forEach(other =>
      other.classList.toggle('active', other === button));
  };
});
/* Printimi: 80mm per printerin termik; A4 nga "Më shumë", e njejta fature. */
function printReceipt(a4, label) {
  let page = document.getElementById('receipt-page-size');
  if (!page) { page = document.createElement('style'); page.id = 'receipt-page-size'; document.head.appendChild(page); }
  page.textContent = label ? '@media print{@page{size:40mm 30mm;margin:0}}' : a4 ? '@media print{@page{size:A4;margin:14mm}}' : '';
  document.body.classList.toggle('print-a4', Boolean(a4));
  window.print();
}
function closeReceiptMenu() {
  if ($('#receipt-menu')) $('#receipt-menu').hidden = true;
  if ($('#receipt-more')) $('#receipt-more').setAttribute('aria-expanded', 'false');
}
if ($('#receipt-print')) $('#receipt-print').onclick = () => printReceipt(false);
if ($('#receipt-close')) $('#receipt-close').onclick = () => $('#receipt-dialog').close();
if ($('#receipt-more')) $('#receipt-more').onclick = event => {
  event.stopPropagation();
  const menu = $('#receipt-menu');
  menu.hidden = !menu.hidden;
  $('#receipt-more').setAttribute('aria-expanded', String(!menu.hidden));
};
if ($('#receipt-print-a4')) $('#receipt-print-a4').onclick = () => { closeReceiptMenu(); printReceipt(true); };
if ($('#receipt-verify')) $('#receipt-verify').onclick = () => {
  closeReceiptMenu();
  const link = $('#rc-qr') ? $('#rc-qr').dataset.link : '';
  if (/^https?:\/\//i.test(link || '')) window.open(link, '_blank', 'noopener');
};
if ($('#receipt-dialog')) {
  $('#receipt-dialog').addEventListener('click', event => { if (!event.target.closest('.rc-more')) closeReceiptMenu(); });
  $('#receipt-dialog').addEventListener('close', closeReceiptMenu);
}
document.querySelectorAll('.close-confirm-sale').forEach(b => b.onclick = () => $('#confirm-sale-dialog').close());
/* Ngjarja 'close' mberrin nje cast pas thirrjes se close(). Kur dialogun e
   mbyll vete programi pasi shitja perfundoi, ajo ngjarje e vonuar nuk duhet ta
   anulloje konfirmimin e fatures tjeter qe mund te jete hapur nderkohe. Prandaj
   mbyllja jone shenohet, dhe ngjarja perkatese thjesht e heq shenjen. */
function closeConfirmDialog() {
  const dialog = $('#confirm-sale-dialog');
  if (!dialog || !dialog.open) return;
  dialog.dataset.settled = '1';
  dialog.close();
}
$('#confirm-sale-dialog').addEventListener('close', () => {
  const dialog = $('#confirm-sale-dialog');
  if (dialog.dataset.settled === '1') { delete dialog.dataset.settled; return; }
  settleSaleConfirm(false);
});

/* Një shitje = një faturë e një lloji të vetëm (fiskale ose jo-fiskale).
   Lëvizja e inventarit dhe regjistrimi i shitjes ndodhin NË TË DYJA RASTET
   dhe përpara çdo komunikimi me API-n: shitja nuk varet nga fiskalizimi. */
async function completeSale(fiscal) {
  const buttons = [$('#complete-sale-fiscal'), $('#complete-sale-plain')].filter(Boolean);
  if (buttons.some(button => button.dataset.busy === '1')) return;
  if (!cart.length) return toast('Shporta është bosh');
  const total = cartTotal(), payment = Number($('#payment').value) || total, comment = $('#sale-comment').value.trim();
  if (payment < total) return toast('Pagesa është më e vogël se totali');
  const plate = cleanPlate($('#sale-plate').value), km = kmValue($('#sale-km').value);
  if (plate && !validPlate(plate)) { $('#sale-plate').focus(); return toast('Targa nuk është e saktë'); }
  if (!plate && km) { $('#sale-plate').focus(); return toast('Shkruaj targën për kilometrat'); }
  for (const item of cart) { const p = products.find(x => x.id === item.id); if (!p || !hasStock(p, item.qty)) return toast('Stoku ndryshoi; kontrollo shportën'); }

  /* 1. Konfirmimi i arkëtarit. */
  buttons.forEach(button => { button.dataset.busy = '1'; });
  const confirmed = await askSaleConfirmation(fiscal, total, payment, [plate && 'Targa: ' + plate, comment].filter(Boolean).join(' · '));
  if (!confirmed) {
    buttons.forEach(button => { delete button.dataset.busy; });
    return toast('Shitja nuk u konfirmua');
  }
  $('#confirm-sale-actions').hidden = true;

  /* 2. Shitja dhe stoku. */
  const stepSale = saleStep('Po regjistrohet shitja…');
  await nextFrame();
  const now = new Date(), number = nextInvoiceNumber(fiscal);
  const sale = {
    id: number, date: now.toISOString(), status: 'active',
    sellerUsername: currentUser.username, sellerName: currentUser.name,
    total, payment, comment, paymentMethod: salePayKind,
    fiscal: Boolean(fiscal), fiscalStatus: fiscal ? 'pending' : 'none',
    items: cart.map(item => {
      const p = products.find(x => x.id === item.id);
      return { productId: p.id, name: p.name, sku: p.sku, qty: item.qty, price: cartItemPrice(item, p), cost: p.price, ...(isService(p) ? { service: true } : {}) };
    })
  };
  /* Targa ruhet te shitja: puna del vetë në historikun e mjetit. Nuk i dërgohet pos.al. */
  if (plate) {
    let vehicle = findPlate(plate);
    if (!vehicle) { vehicle = newVehicle({ plate }); vehicles.push(vehicle); saveVehicles(); }
    Object.assign(sale, { vehicleId: vehicle.id, plate: vehicle.plate, ...(km ? { km } : {}) });
  }
  sales.push(sale); saveSales();
  notifyTelegram(saleMessage(sale));
  saleStepDone(stepSale, 'ok', 'Shitja u regjistrua · ' + number);

  const stepStock = saleStep('Po përditësohet stoku…');
  await nextFrame();
  let units = 0;
  cart.forEach(item => {
    const product = products.find(p => p.id === item.id);
    if (isService(product)) return;
    units += item.qty;
    product.quantity -= item.qty;
    recordMovement(product, item.qty, 'sale', number);
  });
  save();
  saleStepDone(stepStock, 'ok', units ? 'Stoku u zbrit · ' + units + ' copë' : 'Shërbim · stoku nuk ndryshon');

  cart = []; $('#payment').value = ''; $('#sale-comment').value = ''; clearSaleVehicle();
  renderCart(); renderInventory(); renderSaleProducts();

  /* 3. Formati i printimit. Për faturat fiskale e jep API-ja e programit të
     fiskalizimit; ky program nuk e trillon vetë pamjen e faturës fiskale. */
  if (fiscal) {
    const stepApi = saleStep('Po kërkohet formati i faturës te programi i fiskalizimit…');
    await nextFrame();
    const result = await applyFiscalization(sale);
    if (result.ok && result.status === 'offline') saleStepDone(stepApi, 'warn', 'Fatura u lëshua offline — pos.al e fiskalizon vetë sapo lidhet me tatimet');
    else if (result.ok) saleStepDone(stepApi, 'ok', 'Fatura u fiskalizua' + (result.nivf ? ' · NIVF ' + result.nivf : ''));
    else if (result.status === 'not-configured') saleStepDone(stepApi, 'warn', 'Programi i fiskalizimit nuk është konfiguruar — printohet formati vendor');
    else saleStepDone(stepApi, 'err', 'Fiskalizimi dështoi: ' + result.message);
  }

  /* 4. Printeri termik. Dialogu i konfirmimit mbyllet para se te hapet
     popup-i i printimit: dy dritare mbi njera-tjetren nuk kane kuptim. */
  await nextFrame();
  buttons.forEach(button => { delete button.dataset.busy; });
  closeConfirmDialog();
  showReceipt(sale);
  toast('Shitja u mbyll · ' + number);
}

/* Dërgon faturën te programi i fiskalizimit dhe ruan përgjigjen e tij. */
async function applyFiscalization(sale) {
  const wasOffline = sale.fiscalStatus === 'offline';
  const result = window.Fiscal
    ? await window.Fiscal.fiscalize(sale, {
        vatSubject: BUSINESS.vatSubject, vatRate: BUSINESS.vatRate, currency: BUSINESS.currency,
        /* Ruhet PARA se fatura te dale: nese pergjigjja s'vjen (rrjet, afat,
           mbyllje), riprovimi pyet pos.al me pare dhe s'e leshon dy here. */
        onSend: () => { sale.fiscalSentAt = new Date().toISOString(); saveSales(); }
      })
    : { ok: false, status: 'error', message: 'fiscal.js nuk u ngarkua.' };
  if (result.ok) {
    sale.fiscalStatus = result.status === 'offline' ? 'offline' : 'sent';
    delete sale.fiscalError;
    sale.fiscalData = {
      receipt: result.receipt || '', nivf: result.nivf || '', nslf: result.nslf || '', qr: result.qr || '',
      tcr: result.tcr || '', invNum: result.invNum || '', operatorCode: result.operatorCode || '',
      businessUnit: result.businessUnit || '', issued: result.issued || '', at: new Date().toISOString()
    };
    toast(sale.fiscalStatus !== 'offline' ? 'Fatura u fiskalizua · ' + sale.id
      : wasOffline ? 'Ende offline te pos.al · ' + sale.id
      : 'Fatura u lëshua offline · pos.al e fiskalizon vetë · ' + sale.id);
  } else if (wasOffline) {
    /* Fatura offline mbetet e leshuar: vetem kontrolli i statusit deshtoi. */
    toast('Statusi te pos.al nuk u kontrollua: ' + result.message);
  } else {
    sale.fiscalStatus = result.status === 'not-configured' ? 'not-configured' : 'error';
    sale.fiscalError = result.message;
    toast(result.status === 'not-configured' ? 'Shitja u ruajt · fiskalizimi mbetet në pritje' : 'Fiskalizimi dështoi: ' + result.message);
  }
  saveSales();
  if (!$('#history-view').hidden) renderHistory();
  return result;
}

$('#complete-sale-fiscal').onclick = () => completeSale(true);
$('#complete-sale-plain').onclick = () => completeSale(false);

function downloadFile(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function toCsv(rows) {
  return '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g,'""')}"`).join(',')).join('\n');
}
const today = () => new Date().toISOString().slice(0,10);

function exportCsv() {
  if (!isAdmin()) return toast('Vetëm administratori mund të eksportojë inventarin');
  const rows = [['Produkti','Barcode/SKU','Kategoria','Sasia','Pragu','Blerje (Lek)','Shitje (Lek)',...SPEC_KEYS.map(k => SPECS[k].label)], ...products.map(p => [p.name,p.sku,p.category,p.quantity,p.minimum,p.price,p.salePrice,...SPEC_KEYS.map(k => p[k])])];
  downloadFile(`inventari-${today()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  toast('CSV u shkarkua');
}

/* Eksportet që mungonin: historiku i shitjeve dhe lëvizjet e stokut. */
function exportSalesCsv() {
  if (!isAdmin()) return toast('Vetëm administratori mund të eksportojë shitjet');
  const rows = [['Fatura','Data','Lloji','Statusi fiskal','Statusi','Shitesi','Produkti','Barcode','Sasia','Cmimi','Kosto','Vlera','Totali i fatures','Pagesa','Koment','Targa','Km']];
  sales.forEach(sale => sale.items.forEach(item => rows.push([
    sale.id, new Date(sale.date).toLocaleString('sq-AL'),
    sale.fiscal === true ? 'Fiskale' : sale.fiscal === false ? 'Jo-fiskale' : '—',
    sale.fiscal === true ? (sale.fiscalStatus || 'pending') : '—',
    sale.status === 'cancelled' ? 'E anuluar' : 'Aktive',
    sale.sellerName || sale.sellerUsername || '', item.name, item.sku || '', item.qty, item.price,
    item.cost ?? '', item.qty * item.price, sale.total, sale.payment ?? '', sale.comment || '', sale.plate || '', sale.km || ''
  ])));
  downloadFile(`shitjet-${today()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  toast('Shitjet u eksportuan');
}
function exportMovementsCsv() {
  if (!isAdmin()) return toast('Vetëm administratori mund të eksportojë lëvizjet');
  const names = { in: 'Hyrje', out: 'Dalje', sale: 'Shitje', return: 'Rikthim' };
  const rows = [['Data','Produkti','Barcode','Lloji','Sasia','Stoku pas','Perdoruesi','Referenca'],
    ...movements.map(m => [new Date(m.date).toLocaleString('sq-AL'), m.productName, m.sku, names[m.type] || m.type, m.quantity, m.stockAfter, m.userName || m.username, m.reference || ''])];
  downloadFile(`levizjet-stokut-${today()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  toast('Lëvizjet u eksportuan');
}

/* ---------------- Klientët & Mjetet ----------------
   Një rresht për mjet: targa (e detyrueshme), klienti, telefoni, modeli dhe shasia
   (opsionale). Historiku bashkon shitjet me këtë targë dhe punët e shtuara me dorë.
   Punëtori shton dhe ndryshon; fshin vetëm administratori. */
function saveVehicles() { return safeSet(VEHICLES_KEY, vehicles); }
const cleanPlate = value => String(value || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim();
const plateKey = value => cleanPlate(value).replace(/[ -]/g, '');
const validPlate = value => /^[A-Z0-9]{3,12}$/.test(plateKey(value)) && /\d/.test(value);
const cleanVin = value => String(value || '').toUpperCase().replace(/[\s-]/g, '');
const kmValue = value => Math.max(0, Math.round(Number(value) || 0));
const kmText = km => Number(km).toLocaleString('sq-AL') + ' km';
const findPlate = plate => vehicles.find(v => plateKey(v.plate) === plateKey(plate));
const newVehicle = data => ({ id: crypto.randomUUID(), plate: '', client: '', phone: '', model: '', vin: '', createdAt: new Date().toISOString(), entries: [], ...data });
/* Shitja lidhet me id; sipas targës vetëm kur mjeti i saj është fshirë. */
function salesOf(vehicle) {
  return sales.filter(sale => sale.vehicleId === vehicle.id || (sale.plate && plateKey(sale.plate) === plateKey(vehicle.plate) && !vehicles.some(v => v.id === sale.vehicleId)));
}
function vehicleHistory(vehicle) {
  return [
    ...salesOf(vehicle).map(sale => ({ sale, date: sale.date, day: localDateKey(sale.date), km: sale.km, cancelled: sale.status === 'cancelled', user: sale.sellerName || sale.sellerUsername,
      work: sale.items.map(item => (item.qty > 1 ? item.qty + ' × ' : '') + item.name).join(', '), note: sale.comment })),
    ...vehicle.entries.map(entry => ({ entry, date: entry.day + 'T' + (entry.createdAt || '').slice(11), day: entry.day, km: entry.km, work: entry.work, user: entry.user }))
  ].sort((x, y) => y.day.localeCompare(x.day) || y.date.localeCompare(x.date));
}
const lastKm = history => Math.max(0, ...history.filter(row => !row.cancelled).map(row => Number(row.km) || 0));
const dayText = day => day.split('-').reverse().join('/');
let openVehicleId = null;
const openVehicle = () => vehicles.find(v => v.id === openVehicleId);
function renderVehicles() {
  const vehicle = openVehicle();
  $('#vehicle-home').hidden = Boolean(vehicle); $('#vehicle-page').hidden = !vehicle;
  if (vehicle) return renderVehicle(vehicle);
  const query = $('#vehicle-search').value.trim().toLowerCase(), key = plateKey(query);
  const list = vehicles.filter(v => !query || [v.client, v.phone, v.model, v.vin].some(x => String(x || '').toLowerCase().includes(query)) || (key && plateKey(v.plate).includes(key)))
    .map(v => ({ v, history: vehicleHistory(v) }))
    .sort((x, y) => (y.history[0]?.day || localDateKey(y.v.createdAt)).localeCompare(x.history[0]?.day || localDateKey(x.v.createdAt)));
  $('#vehicle-count').textContent = `${list.length} ${list.length === 1 ? 'mjet' : 'mjete'}`;
  $('#vehicle-list').innerHTML = list.map(({ v, history }) => {
    const last = history.find(row => !row.cancelled);
    return `<tr><td><button class="plate" type="button" data-vehicle="${esc(v.id)}">${esc(v.plate)}</button></td><td><strong>${esc(v.client || '—')}</strong>${v.phone ? `<div class="sku">${esc(v.phone)}</div>` : ''}</td><td>${esc(v.model || '—')}${v.vin ? `<div class="sku">Shasia ${esc(v.vin)}</div>` : ''}</td><td>${last ? `${dayText(last.day)}<div class="sku work-line">${esc(last.work)}</div>` : '—'}</td><td>${history.filter(row => !row.cancelled).length}</td><td><div class="actions"><button class="icon-btn" type="button" data-vehicle="${esc(v.id)}">Hap</button></div></td></tr>`;
  }).join('') || `<tr><td colspan="6" class="no-results">${vehicles.length ? 'Nuk u gjet asnjë mjet.' : 'Nuk ka ende mjete. Shtyp “Shto klient / mjet”.'}</td></tr>`;
}
function renderVehicle(vehicle) {
  const history = vehicleHistory(vehicle), km = lastKm(history);
  $('#vehicle-plate').textContent = vehicle.plate;
  $('#vehicle-client').textContent = vehicle.client || '—'; $('#vehicle-phone').textContent = vehicle.phone || '—';
  $('#vehicle-model').textContent = vehicle.model || '—'; $('#vehicle-vin').textContent = vehicle.vin || '—';
  $('#vehicle-km').textContent = km ? kmText(km) : '—';
  $('#vehicle-delete').hidden = !isAdmin();
  $('#vehicle-history').innerHTML = history.map(row => {
    const mine = row.sale && (isAdmin() || row.sale.sellerUsername === currentUser?.username);
    const actions = row.entry && isAdmin() ? `<button class="icon-btn" type="button" data-work="edit" data-id="${esc(row.entry.id)}">Edito</button><button class="icon-btn danger" type="button" data-work="delete" data-id="${esc(row.entry.id)}">Fshi</button>`
      : mine ? `<button class="icon-btn" type="button" data-work="sale" data-id="${esc(row.sale.id)}">Fatura</button>` : '';
    return `<tr class="${row.cancelled ? 'work-cancelled' : ''}"><td>${dayText(row.day)}</td><td><div class="debt-note">${esc(row.work)}</div>${row.note ? `<div class="sku">${esc(row.note)}</div>` : ''}${row.cancelled ? '<div class="sku">faturë e anuluar</div>' : ''}</td><td>${row.km ? kmText(row.km) : '—'}</td><td>${esc(row.user || '—')}</td><td>${mine ? money(row.sale.total) : '—'}</td><td><div class="actions">${actions}</div></td></tr>`;
  }).join('') || '<tr><td colspan="6" class="no-results">Ende pa punë. Bëj një shitje me këtë targë ose shtyp “Shto punë me dorë”.</td></tr>';
}
function showVehicle(id) { openVehicleId = id; showView('vehicles'); scrollTo(0, 0); }

/* Arka: targa e njohur tregon klientin, e reja ruhet bashkë me shitjen. */
function renderPlates() {
  $('#plate-list').innerHTML = vehicles.map(v => `<option value="${esc(v.plate)}">${esc([v.client, v.model].filter(Boolean).join(' · '))}</option>`).join('');
  const plate = cleanPlate($('#sale-plate').value), vehicle = plate && findPlate(plate);
  $('#sale-vehicle').textContent = !plate ? '' : vehicle ? [vehicle.client || 'Pa emër klienti', vehicle.model].filter(Boolean).join(' · ') : validPlate(plate) ? 'Mjet i ri: ruhet me shitjen' : '';
}
function clearSaleVehicle() { $('#sale-plate').value = ''; $('#sale-km').value = ''; renderPlates(); }
$('#sale-plate').oninput = renderPlates;

let editingVehicle = null;
function openVehicleForm(vehicle) {
  editingVehicle = vehicle || null;
  $('#vehicle-form').reset();
  $('#vehicle-title').textContent = vehicle ? 'Edito mjetin' : 'Klient / mjet i ri';
  ['plate', 'client', 'phone', 'model', 'vin'].forEach(k => { $('#vf-' + k).value = vehicle?.[k] || ''; });
  $('#vehicle-clients').innerHTML = [...new Set(vehicles.map(v => v.client).filter(Boolean))].map(name => `<option value="${esc(name)}">`).join('');
  $('#vehicle-dialog').showModal(); $('#vf-plate').focus();
}
/* Klienti me disa mjete: telefoni plotësohet vetë. */
$('#vf-client').onchange = () => {
  const known = vehicles.find(v => v.phone && sameCategory(v.client, $('#vf-client').value));
  if (known && !$('#vf-phone').value.trim()) $('#vf-phone').value = known.phone;
};
$('#vehicle-form').onsubmit = e => {
  e.preventDefault();
  if (!currentUser) return;
  const text = id => $('#vf-' + id).value.trim().replace(/\s+/g, ' ');
  const data = { plate: cleanPlate($('#vf-plate').value), client: text('client'), phone: text('phone'), model: text('model'), vin: cleanVin($('#vf-vin').value) };
  if (!validPlate(data.plate)) return toast('Targa nuk është e saktë');
  if (data.vin && !/^[A-Z0-9]{5,17}$/.test(data.vin)) return toast('Shasia ka vetëm shkronja dhe numra, deri në 17');
  const other = vehicles.filter(v => v !== editingVehicle);
  if (other.some(v => plateKey(v.plate) === plateKey(data.plate))) return toast('Kjo targë është tashmë në listë');
  const sameVin = data.vin && other.find(v => v.vin === data.vin);
  if (sameVin) return toast('Kjo shasi është te targa ' + sameVin.plate);
  let vehicle = editingVehicle;
  if (vehicle) Object.assign(vehicle, data); else vehicles.push(vehicle = newVehicle(data));
  const ok = saveVehicles();
  $('#vehicle-dialog').close(); showVehicle(vehicle.id);
  if (ok) toast('Mjeti u ruajt');
};
let editingWork = null;
function openWork(entry) {
  editingWork = entry || null;
  $('#work-form').reset();
  $('#work-title').textContent = entry ? 'Edito punën' : 'Shto punë';
  $('#work-plate').textContent = openVehicle().plate;
  $('#work-day').max = localDateKey(new Date()); $('#work-day').value = entry?.day || localDateKey(new Date());
  $('#work-km').value = entry?.km || ''; $('#work-text').value = entry?.work || '';
  $('#work-dialog').showModal(); $('#work-text').focus();
}
$('#work-form').onsubmit = e => {
  e.preventDefault();
  const vehicle = openVehicle(), work = $('#work-text').value.trim(), day = $('#work-day').value;
  if (!vehicle || !currentUser || !work || !day || (editingWork && !isAdmin())) return;
  const data = { day, km: kmValue($('#work-km').value), work };
  if (editingWork) Object.assign(editingWork, data);
  else vehicle.entries.push({ id: crypto.randomUUID(), ...data, user: currentUser.name || currentUser.username, createdAt: new Date().toISOString() });
  const ok = saveVehicles();
  $('#work-dialog').close(); renderVehicles();
  if (ok) toast('Puna u ruajt');
};
$('#nav-vehicles').onclick = $('#vehicle-back').onclick = () => { openVehicleId = null; showView('vehicles'); };
$('#vehicle-search').oninput = renderVehicles;
$('#vehicle-list').onclick = e => { const button = e.target.closest('[data-vehicle]'); if (button) showVehicle(button.dataset.vehicle); };
$('#add-vehicle').onclick = () => openVehicleForm();
$('#vehicle-edit').onclick = () => openVehicleForm(openVehicle());
$('#work-add').onclick = () => openWork();
$('#vehicle-sell').onclick = () => { $('#sale-plate').value = openVehicle().plate; showView('sale'); };
$('#vehicle-delete').onclick = async () => {
  const vehicle = openVehicle();
  if (!vehicle || !isAdmin()) return;
  if (!await ask('Fshihen të dhënat e klientit dhe punët e shtuara me dorë. Faturat mbeten te Historiku.', { title: `Ta fshijmë mjetin ${vehicle.plate}?`, yes: 'Fshije', danger: true })) return;
  vehicles = vehicles.filter(v => v !== vehicle); openVehicleId = null;
  if (saveVehicles()) toast('Mjeti u fshi');
  renderVehicles();
};
$('#vehicle-history').onclick = async e => {
  const button = e.target.closest('[data-work]'), vehicle = openVehicle(); if (!button || !vehicle) return;
  if (button.dataset.work === 'sale') { const sale = salesOf(vehicle).find(s => s.id === button.dataset.id); if (sale) openSaleDetail(sale); return; }
  const entry = vehicle.entries.find(x => x.id === button.dataset.id); if (!entry || !isAdmin()) return;
  if (button.dataset.work === 'edit') return openWork(entry);
  if (!await ask(entry.work, { title: 'Ta fshijmë këtë punë?', yes: 'Fshije', danger: true })) return;
  vehicle.entries = vehicle.entries.filter(x => x !== entry);
  if (saveVehicles()) toast('Puna u fshi');
  renderVehicles();
};
document.querySelectorAll('.close-vehicle').forEach(b => b.onclick = () => $('#vehicle-dialog').close());
document.querySelectorAll('.close-work').forEach(b => b.onclick = () => $('#work-dialog').close());

/* ---------------- Backup i plotë dhe rikthim ---------------- */
const BACKUP_KEY = 'autoservis-last-backup-v1';
const BACKUP_VERSION = 1;

function buildBackup() {
  return {
    app: 'Premium Tyres Center', backupVersion: BACKUP_VERSION, createdAt: new Date().toISOString(),
    data: {
      products, users, sales, movements, counters, categories, vehicles, debtClients, debtsPin: debtsPin(), telegram: telegramConfig(),
      admin: credentialOf(ADMIN) ? { credential: ADMIN.credential } : { password: ADMIN.password },
      fiscalConfig: window.Fiscal ? window.Fiscal.getConfig() : null
    }
  };
}
function downloadBackup() {
  if (!isAdmin()) return toast('Vetëm administratori mund të marrë backup');
  const stamp = new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');
  downloadFile(`premium-tyres-backup-${stamp}.json`, JSON.stringify(buildBackup(), null, 2), 'application/json');
  safeSet(BACKUP_KEY, new Date().toISOString());
  renderBackupInfo();
  toast('Backup-i u shkarkua');
}
function restoreBackup(file) {
  if (!isAdmin()) return toast('Vetëm administratori mund të rikthejë të dhënat');
  const reader = new FileReader();
  reader.onerror = () => toast('Skedari nuk mund të lexohej');
  reader.onload = async () => {
    let backup = null;
    try { backup = JSON.parse(String(reader.result)); } catch { return toast('Skedari nuk është backup i vlefshëm (JSON i gabuar)'); }
    const data = backup && backup.data;
    if (!data || !Array.isArray(data.products) || !Array.isArray(data.sales)) return toast('Skedari nuk është backup i këtij programi');
    const stamp = backup.createdAt ? new Date(backup.createdAt).toLocaleString('sq-AL') : 'pa datë';
    if (!await ask(`Backup-i i ${stamp}: ${data.products.length} produkte, ${data.sales.length} fatura, ${(data.users||[]).length} shitës.\n\nTË GJITHA të dhënat aktuale zëvendësohen. Të vazhdohet?`,
      { title: 'Rikthim nga backup-i', yes: 'Rikthe', danger: true })) return;

    products = data.products.map(p => ({ ...p, salePrice: Number(p.salePrice ?? p.price), quantity: Number(p.quantity), price: Number(p.price) }));
    users = (data.users || []).map(user => ({ ...user, active: user.active !== false, createdAt: user.createdAt || new Date().toISOString() }));
    sales = data.sales || [];
    movements = data.movements || [];
    counters = data.counters || {};
    /* Backup-i i 2.1.0 mban vetëm emrat e shtuar; më të vjetrit asgjë. */
    categories = (data.categories || []).some(c => typeof c === 'object') ? readCategories(data.categories) : readCategories(null, data.categories);
    safeSet(CATEGORIES_KEY, categories);
    /* Backup-et para 2.4.0 nuk i kanë: shënimet dhe Telegrami i tanishëm mbeten. */
    if (Array.isArray(data.debtClients)) { debtClients = data.debtClients; saveDebts(); }
    else if (Array.isArray(data.debts)) { debtClients = groupOldDebts(data.debts); saveDebts(); }
    if (Array.isArray(data.vehicles)) { vehicles = data.vehicles; saveVehicles(); }
    if (data.debtsPin && data.debtsPin.hash) safeSet(DEBTS_PIN_KEY, data.debtsPin);
    if (data.telegram) safeSet(TELEGRAM_KEY, data.telegram);
    if (data.admin && data.admin.credential && data.admin.credential.hash) { ADMIN.credential = data.admin.credential; delete ADMIN.password; saveAdmin(); }
    else if (data.admin && data.admin.password) { ADMIN.credential = null; delete ADMIN.credential; ADMIN.password = data.admin.password; saveAdmin(); }
    if (data.fiscalConfig && window.Fiscal) window.Fiscal.setConfig(data.fiscalConfig);
    saveUsers(); saveSales(); saveMovements(); saveCounters(); save();
    toast('Të dhënat u rikthyen · programi po rifreskohet');
    setTimeout(() => location.reload(), 900);
  };
  reader.readAsText(file);
}
function lastBackupDate() {
  try { return JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); } catch { return null; }
}
function renderBackupInfo() {
  const el = $('#backup-info'); if (!el) return;
  const last = lastBackupDate();
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  const state = last === null ? 'warn' : days > 7 ? 'warn' : 'ok';
  el.className = 'backup-info ' + state;
  el.innerHTML = `<div><strong>${products.length}</strong><small>produkte</small></div>
    <div><strong>${sales.length}</strong><small>fatura</small></div>
    <div><strong>${movements.length}</strong><small>lëvizje stoku</small></div>
    <div class="backup-last"><strong>${last ? new Date(last).toLocaleDateString('sq-AL') : 'Asnjëherë'}</strong><small>${last ? (days === 0 ? 'backup-i i fundit: sot' : `backup-i i fundit: ${days} ditë më parë`) : 'nuk është marrë backup'}</small></div>`;
}
function openBackup() {
  if (!isAdmin()) return toast('Vetëm administratori mund të marrë backup');
  renderBackupInfo();
  if ($('#backup-file')) $('#backup-file').value = '';
  $('#backup-dialog').showModal();
}
/* Fillim nga e para pas provave. Numrat e faturave vazhdojnë dhe faturat që mund
   të jenë lëshuar te pos.al nuk fshihen kurrë: një numër i ripërdorur do të
   përplasej me faturën e vjetër atje. Shitësit dhe konfigurimi nuk preken. */
async function clearTestData() {
  if (!isAdmin()) return toast('Vetëm administratori mund t\'i fshijë produktet');
  const withSales = $('#clear-sales').checked;
  const keep = sales.filter(sale => sale.fiscal === true && (['sent', 'offline'].includes(sale.fiscalStatus) || sale.fiscalSentAt));
  if (!products.length && !(withSales && (sales.length > keep.length || movements.length))) return toast('Nuk ka asgjë për të fshirë');
  downloadBackup();
  const text = `Fshihen ${products.length} produkte` + (withSales
    ? `, ${sales.length - keep.length} fatura dhe ${movements.length} lëvizje stoku.` + (keep.length ? ` ${keep.length} fatura të dërguara te pos.al mbeten.` : '')
    : '. Shitjet mbeten.')
    + '\n\nRuaje më parë backup-in që sapo u hap: vetëm me të mund t\'i kthesh.';
  if (!await ask(text, { title: 'T\'i fshijmë të gjitha produktet?', yes: 'Fshiji', danger: true })) return;
  products = []; cart = [];
  if (withSales) {
    sales = keep; movements = []; saveSales(); saveMovements();
    /* Seria jo-fiskale nis nga 1; FT-ja jo, sepse pos.al i mban mend numrat. */
    Object.keys(counters).filter(key => key.startsWith('KP-')).forEach(key => { delete counters[key]; });
    saveCounters();
  }
  save('Produktet u fshinë · shto të parin');
  $('#clear-sales').checked = false; $('#backup-dialog').close();
  renderCart(); renderSaleProducts(); showView('products'); renderInventory();
}
if ($('#clear-products')) $('#clear-products').onclick = clearTestData;

/* Versioni përfundimtar: te .exe administratori pyetet një herë të vetme nëse
   do t'i fshijë provat. Asgjë nuk fshihet pa përgjigjen e tij, dhe një program
   që nis bosh nuk pyetet as më vonë, kur të ketë produkte të vërteta. */
const FRESH_KEY = 'autoservis-fresh-start-v2';
async function offerFreshStart() {
  if (!isAdmin() || localStorage.getItem(FRESH_KEY)) return;
  if (!products.length && !sales.length && !movements.length) return void safeSet(FRESH_KEY, true);
  const yes = await ask(`Ky është versioni përfundimtar. Tani ke ${products.length} produkte dhe ${sales.length} fatura. Nëse janë prova, i fshijmë; shitësit, fjalëkalimet dhe fiskalizimi mbeten.\n\nNëse ke shtuar tashmë produkte të vërteta, shtyp “Jo, mbaji”.`,
    { title: 'Ta nisim nga zero?', yes: 'Po, fshi provat', no: 'Jo, mbaji', danger: true, eyebrow: 'VERSIONI PËRFUNDIMTAR' });
  safeSet(FRESH_KEY, true);
  if (!yes) return toast('Të dhënat mbetën · fshirja është te “Backup & Rikthim”');
  $('#clear-sales').checked = true;
  await clearTestData();
  $('#clear-sales').checked = false;
}

function backupReminder() {
  if (!isAdmin()) return;
  const last = lastBackupDate();
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  if (last === null && sales.length > 0) return toast('Nuk është marrë kurrë backup — hap “Backup & Rikthim”');
  if (days !== null && days > 7) toast(`Backup-i i fundit ${days} ditë më parë — merr një të ri`);
}

$('#add-product').onclick = () => openProduct(null, $('#manage-filter').value); $('#empty-add').onclick = () => { showView('products'); openProduct(); };
$('#nav-products').onclick = () => openCategoryProducts(''); $('#back-categories').onclick = () => showView('categories'); $('#manage-search').oninput = renderManage; $('#manage-filter').onchange = renderManage;
$('#nav-sale').onclick = () => showView('sale'); $('#nav-inventory').onclick = () => showView('inventory'); $('#nav-sellers').onclick = () => showView('sellers'); if ($('#nav-history')) $('#nav-history').onclick = () => showView('history'); $('#back-inventory').onclick = () => showView('inventory');
if ($('#nav-stock-history')) $('#nav-stock-history').onclick = () => showView('stock-history');
if ($('#nav-reports')) $('#nav-reports').onclick = () => showView('reports');
$('#nav-export').onclick = exportCsv;
if ($('#nav-backup')) $('#nav-backup').onclick = openBackup;

/* ---- Shënimet: detyrimet e klientëve, vetëm për administratorin ----
   Nuk lidhen me stokun dhe as me shitjet. */
/* Kodi i Shënimeve: ruhet i kriptuar si fjalëkalimet. Kërkohet sa herë hapet
   paneli; kyçet vetë kur del prej tij ose pas 5 minutash pa punë. */
const DEBTS_IDLE_MS = 5 * 60000;
let debtsUnlocked = false, debtsTouched = 0, pinMode = 'open', pinWrong = 0, pinWaitUntil = 0;
function debtsPin() { try { return JSON.parse(localStorage.getItem(DEBTS_PIN_KEY) || 'null'); } catch { return null; } }
function openPin(mode) {
  if (!isAdmin()) return;
  pinMode = mode;
  $('#pin-form').reset(); $('#pin-error').textContent = '';
  $('#pin-title').textContent = { open: 'Shkruaj kodin', create: 'Vendos një kod', reset: 'Kod i ri' }[mode];
  $('#pin-note').textContent = { open: 'Shënimet hapen vetëm me kodin tënd.', create: 'Me këtë kod do t\'i hapësh Shënimet. Të paktën 4 shifra ose shkronja.', reset: 'Për të ndërruar kodin duhet fjalëkalimi i administratorit.' }[mode];
  $('#pin-label').textContent = mode === 'open' ? 'Kodi' : 'Kodi i ri';
  for (const [id, on] of [['#pin-admin', mode === 'reset'], ['#pin-confirm', mode !== 'open']]) { $(id).disabled = !on; $(id).closest('label').hidden = !on; }
  $('#pin-forgot').hidden = mode !== 'open';
  if (!$('#pin-dialog').open) $('#pin-dialog').showModal();
  $(mode === 'reset' ? '#pin-admin' : '#pin-code').focus();
}
$('#pin-forgot').onclick = $('#change-pin').onclick = () => openPin('reset');
document.querySelectorAll('.close-pin').forEach(b => b.onclick = () => $('#pin-dialog').close());
$('#pin-form').onsubmit = async e => {
  e.preventDefault();
  const button = $('#pin-form').querySelector('button[type=submit]'), fail = text => { $('#pin-error').textContent = text; };
  const mode = pinMode, code = $('#pin-code').value;
  if (!isAdmin() || button.disabled) return;
  if (Date.now() < pinWaitUntil) return fail(`Shumë prova të gabuara. Prit ${Math.ceil((pinWaitUntil - Date.now()) / 1000)} sekonda.`);
  if (mode !== 'open' && code.trim().length < 4) return fail('Kodi duhet të ketë të paktën 4 shifra ose shkronja.');
  if (mode !== 'open' && code !== $('#pin-confirm').value) return fail('Kodet nuk përputhen.');
  button.disabled = true; fail('');
  try {
    if (mode !== 'create' && !await checkPassword(mode === 'open' ? code : $('#pin-admin').value, mode === 'open' ? debtsPin() : ADMIN)) {
      if (++pinWrong >= 5) { pinWrong = 0; pinWaitUntil = Date.now() + 30000; }
      if (mode === 'open') { $('#pin-code').value = ''; $('#pin-code').focus(); }
      return fail(mode === 'open' ? 'Kodi është i gabuar.' : 'Fjalëkalimi i administratorit është i gabuar.');
    }
    const credential = mode === 'open' ? null : await makeCredential(code);
    /* U mbyll ose u ndërrua përdoruesi ndërsa po kontrollohej. */
    if (!$('#pin-dialog').open || !isAdmin() || pinMode !== mode) return;
    if (credential && !safeSet(DEBTS_PIN_KEY, credential)) return;
    pinWrong = 0; debtsUnlocked = true; debtsTouched = Date.now();
    $('#pin-form').reset(); $('#pin-dialog').close(); showView('debts');
    if (credential) toast('Kodi i Shënimeve u ruajt');
  } finally { button.disabled = false; }
};
['pointerdown', 'keydown'].forEach(name => document.addEventListener(name, () => { debtsTouched = Date.now(); }, true));
function lockIdleDebts() {
  if (!debtsUnlocked || Date.now() - debtsTouched < DEBTS_IDLE_MS || $('#ask-dialog').open) return;
  ['client', 'entry'].forEach(name => { if ($(`#${name}-dialog`).open) $(`#${name}-dialog`).close(); $(`#${name}-form`).reset(); }); showView('sale'); toast('Shënimet u kyçën');
}
setInterval(lockIdleDebts, 15000);
function saveDebts() { return safeSet(DEBT_CLIENTS_KEY, debtClients); }
/* Çdo klient ka listën e vet: "add" e shton detyrimin, "sub" e zbret. Gjendja
   nuk ruhet, llogaritet gjithmonë nga lista. Euro dhe Lek nuk mblidhen bashkë:
   nuk ka kurs që programi ta dijë. */
const debtMoney = (value, currency) => currency === 'EUR' ? money(value).replace(/Lek$/, '€') : money(value);
const cents = value => Math.round((Number(value) || 0) * 100);
const bothMoney = sum => [sum.ALL || !sum.EUR ? debtMoney(sum.ALL / 100) : '', sum.EUR ? debtMoney(sum.EUR / 100, 'EUR') : ''].filter(Boolean).join(' + ');
const dueText = key => key ? key.split('-').reverse().join('/') : '';
/* Shënimet para 2.7.0 ishin një rresht për detyrim, me emrin e shkruar çdo herë.
   Bashkohen sipas emrit, përveç kur telefonat janë të ndryshëm. */
function sameClient(client, name, phone) {
  return client.name.trim().toLowerCase() === name.trim().toLowerCase() && (!phone || !client.phone || client.phone.replace(/\s/g, '') === phone.replace(/\s/g, ''));
}
function groupOldDebts(old) {
  const clients = [];
  old.forEach(debt => {
    const name = String(debt.client || '—').trim(), phone = String(debt.phone || '').trim(), currency = debt.currency === 'EUR' ? 'EUR' : 'ALL';
    let client = clients.find(item => sameClient(item, name, phone));
    if (!client) clients.push(client = { id: debt.id, name, phone, createdAt: debt.createdAt, entries: [] });
    client.phone = client.phone || phone;
    const amount = Number(debt.amount) || 0;
    client.entries.push({ id: debt.id, type: 'add', amount, currency, item: [debt.item, debt.note].filter(Boolean).join('\n'), due: debt.paidAt && !amount ? '' : debt.due || '', date: debt.createdAt });
    if (debt.paidAt && amount) client.entries.push({ id: debt.id + '-p', type: 'sub', pays: debt.id, amount, currency, item: '', due: '', date: debt.paidAt });
  });
  return clients;
}
/* Pagesat mbulojnë së pari detyrimin me datën më të afërt; "pays" e kanë vetëm
   pagesat e vjetra, që dihej se cilin shënim mbyllnin. */
function clientState(client) {
  const balance = { ALL: 0, EUR: 0 }, pool = { ALL: 0, EUR: 0 }, left = new Map();
  const adds = client.entries.filter(entry => entry.type === 'add');
  adds.forEach(entry => { left.set(entry, cents(entry.amount)); balance[entry.currency] += cents(entry.amount); });
  client.entries.filter(entry => entry.type === 'sub').forEach(entry => {
    const target = entry.pays && adds.find(item => item.id === entry.pays && item.currency === entry.currency);
    const used = target ? Math.min(left.get(target), cents(entry.amount)) : 0;
    if (target) left.set(target, left.get(target) - used);
    pool[entry.currency] += cents(entry.amount) - used; balance[entry.currency] -= cents(entry.amount);
  });
  [...adds].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.date.localeCompare(b.date)).forEach(entry => {
    const used = Math.min(left.get(entry), pool[entry.currency]);
    left.set(entry, left.get(entry) - used); pool[entry.currency] -= used;
  });
  const due = adds.filter(entry => entry.due && (left.get(entry) > 0 || !cents(entry.amount))).map(entry => entry.due).sort()[0] || '';
  const today = localDateKey(new Date());
  return { balance, due, owes: balance.ALL > 0 || balance.EUR > 0, isDue: Boolean(due) && due <= today, late: Boolean(due) && due < today,
    last: client.entries.reduce((last, entry) => entry.date > last ? entry.date : last, client.createdAt) };
}
const dueLabel = state => state.late ? '<span class="debt-state late">Vonuar</span>' : state.isDue ? '<span class="debt-state today">Sot</span>' : '';
function filteredClients() {
  const query = $('#debt-search').value.trim().toLowerCase(), status = $('#debt-filter').value;
  return debtClients.map(client => ({ client, state: clientState(client) }))
    .filter(({ client, state }) => (status === 'all' || (status === 'due' ? state.isDue : status === 'open' ? state.owes : !state.owes))
      && (!query || [client.name, client.phone, ...client.entries.map(entry => entry.item)].join(' ').toLowerCase().includes(query)))
    .sort((a, b) => (a.state.due || '9999').localeCompare(b.state.due || '9999') || b.state.owes - a.state.owes || b.state.last.localeCompare(a.state.last));
}
function clientTotal(client, type) {
  const sum = { ALL: 0, EUR: 0 };
  client.entries.filter(entry => entry.type === type).forEach(entry => { sum[entry.currency] += cents(entry.amount); });
  return bothMoney(sum);
}
function allDebts(states) {
  const total = { ALL: 0, EUR: 0 };
  states.forEach(state => ['ALL', 'EUR'].forEach(key => { total[key] += Math.max(0, state.balance[key]); }));
  return bothMoney(total);
}
const openClient = () => debtClients.find(client => client.id === openClientId);
function renderDebts() {
  if (!isAdmin() || !debtsUnlocked) {
    /* I kyçur ose punëtor: asnjë emër e shumë, as në faqen e fshehur. */
    openClientId = null;
    $('#debt-list').innerHTML = $('#entry-list').innerHTML = '';
    ['#debt-total', '#debt-open', '#debt-overdue', '#client-name', '#client-phone', '#client-balance', '#client-due', '#client-added', '#client-paid', '#debt-slip', '#entry-client'].forEach(id => { $(id).textContent = ''; });
  }
  if (!isAdmin()) { $('#debt-badge').hidden = true; return; }
  const states = debtClients.map(clientState), due = states.filter(state => state.isDue).length;
  $('#debt-badge').textContent = due; $('#debt-badge').hidden = !due;
  const client = openClient();
  $('#debt-home').hidden = Boolean(client); $('#debt-client').hidden = !client;
  if (!debtsUnlocked) return;
  if (client) return renderClient(client);
  $('#debt-total').textContent = allDebts(states);
  $('#debt-open').textContent = states.filter(state => state.owes).length;
  $('#debt-overdue').textContent = due;
  $('#debt-list').innerHTML = filteredClients().map(({ client, state }) => {
    const id = esc(client.id);
    return `<tr class="debt-row${state.owes ? '' : ' debt-paid'}" data-id="${id}"><td><strong>${esc(client.name)}</strong>${client.phone ? `<div class="sku">${esc(client.phone)}</div>` : ''}</td><td><strong>${bothMoney(state.balance)}</strong></td><td>${dueText(state.due) || '—'} ${dueLabel(state)}</td><td>${dueText(localDateKey(state.last))}</td><td><div class="actions account-actions"><button class="icon-btn" type="button" data-debt="open">Hap</button><button class="icon-btn" type="button" data-debt="add">＋ Shto</button><button class="icon-btn debt-pay" type="button" data-debt="sub">− Zbrit</button></div></td></tr>`;
  }).join('') || `<tr><td colspan="5" class="no-results">${debtClients.length ? 'Nuk ka klientë këtu.' : 'Nuk ka klientë ende. Shtyp “Shto klient”.'}</td></tr>`;
}
function renderClient(client) {
  const state = clientState(client), running = { ALL: 0, EUR: 0 };
  $('#client-name').textContent = client.name;
  $('#client-phone').textContent = client.phone || 'Pa telefon';
  $('#client-added').textContent = clientTotal(client, 'add');
  $('#client-paid').textContent = clientTotal(client, 'sub');
  $('#client-balance').textContent = bothMoney(state.balance);
  $('#client-due').innerHTML = state.due ? `${dueText(state.due)} ${dueLabel(state)}` : '—';
  $('#entry-list').innerHTML = [...client.entries].sort((a, b) => a.date.localeCompare(b.date)).map(entry => {
    const add = entry.type === 'add', id = esc(entry.id), amount = debtMoney(entry.amount, entry.currency);
    running[entry.currency] += (add ? 1 : -1) * cents(entry.amount);
    return `<tr><td>${dueText(localDateKey(entry.date))}</td><td><div class="debt-note">${esc(entry.item || (add ? 'Detyrim' : 'Pagesë'))}</div>${entry.due ? `<div class="sku">paguan më ${dueText(entry.due)}</div>` : ''}</td><td class="debt-plus">${add && entry.amount ? '+ ' + amount : ''}</td><td class="debt-minus">${add ? '' : '− ' + amount}</td><td><strong>${debtMoney(running[entry.currency] / 100, entry.currency)}</strong></td><td><div class="actions account-actions"><button class="icon-btn" type="button" data-entry="edit" data-id="${id}">Edito</button><button class="icon-btn danger" type="button" data-entry="delete" data-id="${id}">Fshi</button></div></td></tr>`;
  }).reverse().join('') || '<tr><td colspan="6" class="no-results">Lista është bosh. Shtyp “Shto detyrim”.</td></tr>';
}
function showClient(id) { openClientId = id; renderDebts(); scrollTo(0, 0); }

/* Fleta 80mm për printerin termik. Mbushet vetëm për printim dhe boshatiset
   pastaj, që emrat të mos mbeten në faqe kur paneli kyçet. */
function printDebtSlip(title, info, rows, totals) {
  $('#debt-slip').innerHTML = `<div class="slip-shop">${esc(BUSINESS.name)}</div><h2>${esc(title)}</h2>${info.map(line => `<div>${esc(line)}</div>`).join('')}<div>Data: ${esc(new Date().toLocaleString('sq-AL'))}</div>
    <div class="slip-rows">${rows.map(([name, note, amount]) => `<div class="slip-row"><span>${esc(name)}${note ? `<small>${esc(note)}</small>` : ''}</span><b>${esc(amount)}</b></div>`).join('')}</div>
    ${totals.map(([name, amount], i) => `<div class="slip-row${i === totals.length - 1 ? ' slip-total' : ''}"><span>${esc(name)}</span><b>${esc(amount)}</b></div>`).join('')}<div class="slip-foot">Nuk është faturë tatimore</div>`;
  document.body.classList.add('print-debt');
  printReceipt(false);
}
window.addEventListener('afterprint', () => { document.body.classList.remove('print-debt'); $('#debt-slip').innerHTML = ''; });
$('#client-print').onclick = () => {
  const client = openClient();
  if (!client || !isAdmin() || !debtsUnlocked) return;
  const state = clientState(client);
  printDebtSlip('DETYRIMET', ['Klienti: ' + client.name, ...(client.phone ? ['Tel: ' + client.phone] : [])],
    [...client.entries].sort((a, b) => a.date.localeCompare(b.date)).map(entry => [entry.item || (entry.type === 'add' ? 'Detyrim' : 'Pagesë'),
      dueText(localDateKey(entry.date)) + (entry.due ? ' · paguan më ' + dueText(entry.due) : ''), entry.amount ? (entry.type === 'add' ? '+ ' : '− ') + debtMoney(entry.amount, entry.currency) : '']),
    [['Shtuar gjithsej', clientTotal(client, 'add')], ['Zbritur gjithsej', clientTotal(client, 'sub')], ['TOTALI', bothMoney(state.balance)]]);
};
$('#debts-print').onclick = () => {
  if (!isAdmin() || !debtsUnlocked) return;
  const list = debtClients.map(client => ({ client, state: clientState(client) })).filter(({ state }) => state.owes).sort((a, b) => a.client.name.localeCompare(b.client.name, 'sq'));
  if (!list.length) return toast('Asnjë klient nuk ka detyrim');
  printDebtSlip('DETYRIMET E KLIENTËVE', [], list.map(({ client, state }) => [client.name, [client.phone, state.due && 'paguan më ' + dueText(state.due)].filter(Boolean).join(' · '), bothMoney({ ALL: Math.max(0, state.balance.ALL), EUR: Math.max(0, state.balance.EUR) })]),
    [['Klientë me detyrim', String(list.length)], ['TOTALI', allDebts(list.map(({ state }) => state))]]);
};

let editingClient = null;
function openClientForm(client) {
  if (!isAdmin() || !debtsUnlocked) return;
  editingClient = client || null;
  $('#client-form').reset();
  $('#client-title').textContent = client ? 'Edito klientin' : 'Klient i ri';
  if (client) { $('#client-form-name').value = client.name; $('#client-form-phone').value = client.phone || ''; }
  $('#client-dialog').showModal(); $('#client-form-name').focus();
}
$('#client-form').onsubmit = e => {
  e.preventDefault();
  if (!isAdmin() || !debtsUnlocked) return;
  const name = $('#client-form-name').value.trim(), phone = $('#client-form-phone').value.trim();
  if (!name) return toast('Shkruaj emrin e klientit');
  if (debtClients.some(client => client !== editingClient && sameClient(client, name, phone))) return toast('Ky klient është në listë. Për një tjetër me të njëjtin emër, shkruaje pak ndryshe.');
  let client = editingClient;
  if (client) Object.assign(client, { name, phone });
  else debtClients.push(client = { id: crypto.randomUUID(), name, phone, createdAt: new Date().toISOString(), entries: [] });
  const ok = saveDebts();
  $('#client-dialog').close(); showClient(client.id);
  if (ok) toast('Klienti u ruajt');
};

let entryClient = null, entryType = 'add', editingEntry = null, entryMore = false;
/* Sa mund të zbritet: gjendja, pa llogaritur vetë rreshtin që po editohet. */
function entryLimit(currency) {
  return clientState({ ...entryClient, entries: entryClient.entries.filter(entry => entry !== editingEntry) }).balance[currency];
}
function renderEntryLimit() {
  const limit = entryLimit($('#entry-currency').value);
  $('#entry-all').hidden = entryType === 'add' || limit <= 0;
  $('#entry-all').textContent = 'Gjithë detyrimi: ' + debtMoney(limit / 100, $('#entry-currency').value);
}
function openEntry(client, type, entry) {
  if (!isAdmin() || !debtsUnlocked) return;
  entryClient = client; entryType = type; editingEntry = entry || null; entryMore = false;
  const add = type === 'add', balance = clientState(client).balance;
  if (!add && !entry && balance.ALL <= 0 && balance.EUR <= 0) return toast('Ky klient nuk ka detyrim për të zbritur');
  $('#entry-form').reset();
  $('#entry-client').textContent = client.name;
  $('#entry-title').textContent = entry ? (add ? 'Edito detyrimin' : 'Edito zbritjen') : add ? 'Shto detyrim' : 'Zbrit detyrim';
  $('#entry-item-label').textContent = add ? 'Çfarë ka marrë' : 'Shënim (opsional)';
  $('#entry-item').placeholder = add ? 'p.sh. iPhone 16 Pro Max' : 'p.sh. pagoi me kesh';
  $('#entry-due').disabled = !add; $('#entry-due').closest('label').hidden = !add;
  $('#entry-more').hidden = !add || Boolean(entry);
  $('#entry-currency').value = entry ? entry.currency : !add && balance.ALL <= 0 ? 'EUR' : 'ALL';
  if (entry) { $('#entry-amount').value = entry.amount || ''; $('#entry-item').value = entry.item || ''; $('#entry-due').value = entry.due || ''; }
  renderEntryLimit();
  if (!$('#entry-dialog').open) $('#entry-dialog').showModal();
  $('#entry-amount').focus();
}
$('#entry-currency').onchange = renderEntryLimit;
$('#entry-all').onclick = () => { $('#entry-amount').value = entryLimit($('#entry-currency').value) / 100; };
$('#entry-more').onclick = () => { entryMore = true; $('#entry-form').requestSubmit(); entryMore = false; };
$('#entry-form').onsubmit = e => {
  e.preventDefault();
  if (!isAdmin() || !debtsUnlocked || !entryClient) return;
  const add = entryType === 'add', more = entryMore, client = entryClient;
  const fields = { amount: Math.max(0, cents($('#entry-amount').value) / 100), currency: $('#entry-currency').value, item: $('#entry-item').value.trim(), due: add ? $('#entry-due').value : '' };
  if (!fields.amount && (!add || !fields.item)) return toast('Shkruaj shumën');
  if (!add && cents(fields.amount) > entryLimit(fields.currency)) return toast('Detyrimi është vetëm ' + debtMoney(Math.max(0, entryLimit(fields.currency)) / 100, fields.currency));
  if (editingEntry) Object.assign(editingEntry, fields);
  else client.entries.push({ id: crypto.randomUUID(), type: entryType, date: new Date().toISOString(), ...fields });
  const ok = saveDebts();
  if (more) openEntry(client, 'add'); else $('#entry-dialog').close();
  renderDebts();
  if (ok) toast(add ? 'Detyrimi u ruajt' : 'U zbrit · mbetet ' + bothMoney(clientState(client).balance));
};

$('#nav-debts').onclick = () => { openClientId = null; showView('debts'); };
$('#add-client').onclick = () => openClientForm();
$('#debt-search').oninput = $('#debt-filter').onchange = renderDebts;
document.querySelectorAll('.close-client').forEach(b => b.onclick = () => $('#client-dialog').close());
document.querySelectorAll('.close-entry').forEach(b => b.onclick = () => $('#entry-dialog').close());
$('#client-back').onclick = () => showClient(null);
$('#client-edit').onclick = () => openClient() && openClientForm(openClient());
$('#entry-add').onclick = () => openClient() && openEntry(openClient(), 'add');
$('#entry-sub').onclick = () => openClient() && openEntry(openClient(), 'sub');
$('#debt-list').onclick = e => {
  const row = e.target.closest('[data-id]'), client = row && debtClients.find(item => item.id === row.dataset.id);
  if (!client || !isAdmin()) return;
  const action = e.target.closest('[data-debt]')?.dataset.debt || 'open';
  if (action === 'open') showClient(client.id); else openEntry(client, action);
};
$('#client-delete').onclick = async () => {
  const client = openClient();
  if (!client || !isAdmin()) return;
  const state = clientState(client);
  if (!await ask(`Fshihet bashkë me ${client.entries.length} rreshta të listës.${state.owes ? '\nEnde i papaguar: ' + bothMoney(state.balance) : ''}`, { title: `Ta fshijmë klientin ${client.name}?`, yes: 'Fshije', danger: true })) return;
  debtClients = debtClients.filter(item => item !== client);
  const ok = saveDebts(); showClient(null);
  if (ok) toast('Klienti u fshi');
};
$('#entry-list').onclick = async e => {
  const button = e.target.closest('[data-entry]'), client = openClient();
  const entry = button && client?.entries.find(item => item.id === button.dataset.id);
  if (!entry || !isAdmin()) return;
  if (button.dataset.entry === 'edit') return openEntry(client, entry.type, entry);
  if (!await ask([entry.item, debtMoney(entry.amount, entry.currency)].filter(Boolean).join('\n'), { title: entry.type === 'add' ? 'Ta fshijmë këtë detyrim?' : 'Ta fshijmë këtë zbritje?', yes: 'Fshije', danger: true })) return;
  client.entries = client.entries.filter(item => item !== entry);
  const ok = saveDebts(); renderDebts();
  if (ok) toast('U fshi nga lista');
};

/* ---- Telegram: njoftim për çdo shitje, kushdo që e bën ----
   Mesazhi futet në radhë në memorie dhe dërgohet në sfond: shitja nuk pret
   kurrë internetin, dhe pa internet njoftimi niset sapo të kthehet lidhja. */
function telegramConfig() { try { return JSON.parse(localStorage.getItem(TELEGRAM_KEY) || 'null') || {}; } catch { return {}; } }
function telegramReady(config = telegramConfig()) { return Boolean(config.enabled && config.token && config.chatId); }
let telegramQueue = JSON.parse(localStorage.getItem(TELEGRAM_QUEUE_KEY) || 'null') || [];
let telegramBusy = false, telegramError = '';
/* Token-i është pjesë e adresës, prandaj adresa nuk shfaqet në asnjë gabim. */
async function telegramCall(token, method, params) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: new URLSearchParams(params || {}), signal: controller.signal });
    const data = await response.json();
    if (data.ok) return { ok: true, result: data.result };
    const text = String(data.description || '');
    return { ok: false, moved: data.parameters?.migrate_to_chat_id, message: [401, 404].includes(response.status) ? 'Token-i nuk njihet nga Telegrami: kopjoje përsëri nga BotFather.'
      : /chat not found/i.test(text) ? 'Biseda nuk u gjet: hap botin në Telegram, shtyp Start dhe pastaj “Gjej bisedën”.'
      : /blocked|kicked/i.test(text) ? 'Boti është bllokuar ose hequr nga biseda në Telegram.' : 'Telegrami nuk e pranoi: ' + (text || response.status) };
  } catch { return { ok: false, message: 'Telegrami nuk u arrit. Kontrollo internetin.' }; }
  finally { clearTimeout(timer); }
}
function saleMessage(sale) {
  return [`🛒 Shitje e re · ${sale.id}`, `Shiti: ${sale.sellerName}`, '',
    ...sale.items.map(item => `• ${item.name} × ${item.qty} — ${money(item.price * item.qty)}`), '',
    `Totali: ${money(sale.total)}`, `Pagesa: ${sale.paymentMethod === 'card' ? 'Kartë' : 'Para në dorë'}`,
    ...(sale.comment ? ['Shënim: ' + sale.comment] : []), new Date(sale.date).toLocaleString('sq-AL')].join('\n');
}
function notifyTelegram(text) {
  if (!telegramReady()) return;
  telegramQueue = [...telegramQueue, { id: crypto.randomUUID(), text: text.length > 4000 ? text.slice(0, 4000) + '…' : text }].slice(-300);
  safeSet(TELEGRAM_QUEUE_KEY, telegramQueue);
  flushTelegram();
}
async function flushTelegram() {
  if (telegramBusy) return;
  telegramBusy = true;
  try {
    while (telegramQueue.length && telegramReady()) {
      const { id, text } = telegramQueue[0], config = telegramConfig();
      const sent = await telegramCall(config.token, 'sendMessage', { chat_id: config.chatId, text });
      if (!sent.ok && sent.moved) { safeSet(TELEGRAM_KEY, { ...telegramConfig(), chatId: String(sent.moved) }); continue; }
      telegramError = sent.ok ? '' : sent.message;
      if (!sent.ok) break;
      telegramQueue = telegramQueue.filter(item => item.id !== id);
      safeSet(TELEGRAM_QUEUE_KEY, telegramQueue);
    }
  } finally { telegramBusy = false; }
}
window.addEventListener('online', flushTelegram);
setInterval(flushTelegram, 60000);
flushTelegram();

function telegramResult(text, state) {
  const el = $('#telegram-result');
  el.hidden = !text; el.className = 'fiscal-test ' + (state || ''); el.textContent = text || '';
}
function telegramForm() { return { enabled: $('#telegram-enabled').checked, token: $('#telegram-token').value.trim(), chatId: $('#telegram-chat').value.trim() }; }
$('#nav-telegram').onclick = () => {
  if (!isAdmin()) return;
  const config = telegramConfig();
  $('#telegram-enabled').checked = config.enabled !== false; $('#telegram-token').value = config.token || ''; $('#telegram-chat').value = config.chatId || '';
  telegramResult(telegramQueue.length ? `${telegramQueue.length} njoftime presin të dërgohen. ${telegramError}` : '', telegramError ? 'err' : '');
  $('#telegram-dialog').showModal();
};
document.querySelectorAll('.close-telegram').forEach(b => b.onclick = () => $('#telegram-dialog').close());
/* Biseda merret nga mesazhi i fundit që i është shkruar botit. */
$('#telegram-find').onclick = async () => {
  const { token } = telegramForm(), button = $('#telegram-find');
  if (!token) return telegramResult('Ngjit fillimisht token-in nga BotFather.', 'err');
  button.disabled = true; telegramResult('Po kërkohet…');
  const found = await telegramCall(token, 'getUpdates');
  button.disabled = false;
  if (!found.ok) return telegramResult(found.message, 'err');
  const chat = found.result.map(update => (update.message || update.my_chat_member || update.channel_post)?.chat).filter(Boolean).at(-1);
  if (!chat) return telegramResult('Asnjë mesazh ende. Hap botin në Telegram, shtyp Start, shkruaji diçka dhe provo përsëri.', 'err');
  $('#telegram-chat').value = chat.id;
  telegramResult(`U gjet: ${chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.id}. Nëse je ti, shtyp “Dërgo provë”.`, 'ok');
};
$('#telegram-test').onclick = async () => {
  const { token, chatId } = telegramForm(), button = $('#telegram-test');
  if (!token || !chatId) return telegramResult('Duhen token-i dhe biseda.', 'err');
  button.disabled = true; telegramResult('Po dërgohet…');
  const sent = await telegramCall(token, 'sendMessage', { chat_id: chatId, text: '✅ Premium Tyres Center u lidh. Këtu do të vijnë njoftimet e shitjeve.' });
  button.disabled = false;
  telegramResult(sent.ok ? 'Prova u dërgua. Shiko Telegramin dhe shtyp “Ruaj”.' : sent.message, sent.ok ? 'ok' : 'err');
};
$('#telegram-form').onsubmit = e => {
  e.preventDefault();
  if (!isAdmin()) return;
  const form = telegramForm();
  if (form.enabled && !(form.token && form.chatId)) return telegramResult('Duhen token-i dhe biseda. Pa to, hiq shenjën “aktivizuar”.', 'err');
  if (!safeSet(TELEGRAM_KEY, form)) return;
  /* I fikur: njoftimet e vjetra nuk dërgohen kur ndizet përsëri. */
  if (!form.enabled) { telegramQueue = []; telegramError = ''; safeSet(TELEGRAM_QUEUE_KEY, telegramQueue); }
  $('#telegram-dialog').close(); flushTelegram();
  toast(form.enabled ? 'Njoftimet në Telegram u aktivizuan' : 'Njoftimet në Telegram janë të fikura');
};

/* Konfigurimi i programit fiskal nga vete programi: pa konsole zhvilluesi. */
function openFiscalSettings() {
  if (!isAdmin() || !window.Fiscal) return;
  const config = window.Fiscal.getConfig();
  $('#fiscal-enabled').checked = Boolean(config.enabled);
  $('#fiscal-url').value = config.url || '';
  $('#fiscal-token').value = config.token || '';
  $('#fiscal-bu').value = config.businessUnit || '';
  $('#fiscal-op').value = config.operatorCode || '';
  $('#fiscal-tcr').value = config.tcr || '';
  $('#fiscal-shop').value = config.shopId || '';
  $('#fiscal-timeout').value = Math.round((Number(config.timeoutMs) || 15000) / 1000);
  $('#fiscal-field').value = config.receiptField || '';
  const result = $('#fiscal-test-result');
  result.hidden = true; result.textContent = ''; result.className = 'fiscal-test';
  /* Nje fjale e thate te adresa (p.sh. "auto-servis") eshte ID e dyqanit, jo
     adrese: kalohet te fusha e vet dhe administratori e sheh para se te ruaje. */
  const notes = [];
  if (config.url && !window.Fiscal.isValidUrl(config.url) && !config.shopId && !/[\s/:]/.test(config.url)) {
    $('#fiscal-shop').value = config.url;
    $('#fiscal-url').value = '';
    notes.push('"' + config.url + '" nuk është adresë, por ID e dyqanit: u kalua te fusha "ID e dyqanit".');
  }
  /* Adresa bosh ose faqja e pos.al (https://pos.al, …/api) → adresa e API-së
     sipas dokumentacionit te tyre. */
  const typed = $('#fiscal-url').value;
  if (!typed || (/^https?:\/\/(www\.)?pos\.al(\/|$)/i.test(typed) && typed !== window.Fiscal.POSAL_ENDPOINT)) {
    $('#fiscal-url').value = window.Fiscal.POSAL_ENDPOINT;
    notes.push('Adresa e API-së u plotësua sipas dokumentacionit të pos.al. Kontrollo token-in (API key) dhe shtyp Ruaj.');
  }
  if (notes.length) {
    result.hidden = false; result.className = 'fiscal-test err';
    result.textContent = notes.join(' ');
  }
  $('#fiscal-dialog').showModal();
}
function readFiscalForm() {
  const seconds = Number($('#fiscal-timeout').value);
  return {
    enabled: $('#fiscal-enabled').checked,
    url: $('#fiscal-url').value.trim(),
    token: $('#fiscal-token').value.trim(),
    businessUnit: $('#fiscal-bu').value.trim(),
    operatorCode: $('#fiscal-op').value.trim(),
    tcr: $('#fiscal-tcr').value.trim(),
    shopId: $('#fiscal-shop').value.trim(),
    timeoutMs: Math.min(60, Math.max(3, Number.isFinite(seconds) ? seconds : 15)) * 1000,
    receiptField: $('#fiscal-field').value.trim()
  };
}
/* ====================== IMPORT I PRODUKTEVE ==============================
   Merr listën e produkteve nga një program tjetër (pos.al e të tjerë) dhe e
   hedh në këtë inventar. Pranon CSV, TSV dhe JSON; ndarësin dhe kolonat i
   gjen vetë, por fjalën e fundit e ka administratori te hapi 2. ===== */

const IMPORT_FIELDS = [
  { key: 'name',      label: 'Emri i produktit',   required: true,  hints: ['emri', 'emer', 'emër', 'produkt', 'artikull', 'pershkrim', 'përshkrim', 'name', 'description', 'title'] },
  { key: 'sku',       label: 'Barcode / SKU',      required: true,  hints: ['barcode', 'bar code', 'sku', 'kodi', 'kod', 'ean', 'upc', 'code'] },
  { key: 'category',  label: 'Kategoria',          hints: ['kategori', 'category', 'grup', 'group'] },
  { key: 'quantity',  label: 'Sasia',              hints: ['sasi', 'stok', 'gjendje', 'quantity', 'qty', 'stock'] },
  { key: 'price',     label: 'Çmimi i blerjes',    hints: ['blerje', 'kosto', 'cost', 'purchase', 'furnizim'] },
  { key: 'salePrice', label: 'Çmimi i shitjes',    hints: ['shitje', 'cmim', 'çmim', 'price', 'sale', 'retail'] },
  { key: 'minimum',   label: 'Pragu i ulët',       hints: ['prag', 'minimum', 'alarm'] },
  ...SPEC_KEYS.map(key => ({ key, label: SPECS[key].label, hints: SPECS[key].hints })),
];

let importTable = { headers: [], rows: [] };
let importRaw = '';

const importNormalize = value => String(value || '')
  .toLowerCase()
  .replace(/[çc]/g, 'c').replace(/[ëe]/g, 'e')
  .replace(/[^a-z0-9 ]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/* Ndan një rresht CSV duke respektuar thonjëzat dhe thonjëzat e dyfishuara. */
function splitRow(line, delimiter) {
  const cells = [];
  let current = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch !== '"') { current += ch; continue; }
      if (line[i + 1] === '"') { current += '"'; i++; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { cells.push(current); current = ''; }
    else current += ch;
  }
  cells.push(current);
  return cells.map(cell => cell.trim());
}

function detectDelimiter(line) {
  let best = ',', bestCount = 1;
  for (const candidate of [';', ',', String.fromCharCode(9), '|']) {
    const count = splitRow(line, candidate).length;
    if (count > bestCount) { bestCount = count; best = candidate; }
  }
  return best;
}

/* Numrat vijnë në shumë trajta: 1.234,56 · 1,234.56 · 3.500 · "1 500 Lek".
   Kur ka dy ndarës, i fundit është dhjetori. Kur ka vetëm një, tre shifra pas
   tij do të thotë mijëshe (3.500 = tre mijë e pesëqind), sepse çmimet në Lek
   nuk kanë presje dhjetore. */
function importNumber(value) {
  let text = String(value == null ? '' : value).replace(/[^0-9.,-]/g, '').trim();
  if (!text) return 0;
  const dots = (text.match(/\./g) || []).length;
  const commas = (text.match(/,/g) || []).length;
  if (dots && commas) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.')
      ? text.replace(/\./g, '').replace(',', '.')
      : text.replace(/,/g, '');
  } else if (dots || commas) {
    const parts = text.split(dots ? '.' : ',');
    const tail = parts[parts.length - 1];
    const thousands = parts.length > 2 || (parts.length === 2 && tail.length === 3);
    text = thousands ? parts.join('') : parts.join('.');
  }
  const number = Number(text);
  return Number.isFinite(number) ? number : 0;
}

function parseImportText(text, hasHeader) {
  const clean = text.replace(/^﻿/, '').trim();
  if (clean.startsWith('[') || clean.startsWith('{')) {
    let data = JSON.parse(clean);
    if (!Array.isArray(data)) data = data.products || data.items || data.data || data.rows || [];
    if (!Array.isArray(data)) throw new Error('JSON-i nuk përmban një listë produktesh.');
    const headers = [];
    data.forEach(row => Object.keys(row || {}).forEach(key => { if (!headers.includes(key)) headers.push(key); }));
    return { headers, rows: data.map(row => headers.map(key => (row && row[key] != null) ? String(row[key]) : '')) };
  }
  const lines = clean.split(/\r?\n/).filter(line => line.trim() !== '');
  if (!lines.length) throw new Error('Nuk ka asnjë rresht për të lexuar.');
  const delimiter = detectDelimiter(lines[0]);
  const body = lines.map(line => splitRow(line, delimiter));
  if (hasHeader === false) {
    const width = body.reduce((most, row) => Math.max(most, row.length), 0);
    return { headers: Array.from({ length: width }, (unused, i) => 'Kolona ' + (i + 1)), rows: body };
  }
  return { headers: body[0], rows: body.slice(1) };
}

/* Secila fushë merr kolonën e parë të palënë që i përgjigjet. */
function guessMapping(headers) {
  const normalized = headers.map(importNormalize);
  const taken = new Set();
  const mapping = {};
  IMPORT_FIELDS.forEach(field => {
    for (const hint of field.hints) {
      const wanted = importNormalize(hint);
      const index = normalized.findIndex((header, i) => !taken.has(i) && header.includes(wanted));
      if (index !== -1) { mapping[field.key] = index; taken.add(index); return; }
    }
    mapping[field.key] = -1;
  });
  return mapping;
}

function renderImportMapping(mapping) {
  const options = index => importTable.headers
    .map((header, i) => '<option value="' + i + '"' + (i === index ? ' selected' : '') + '>' + esc(header) + '</option>').join('');
  $('#import-map').innerHTML = IMPORT_FIELDS.map(field =>
    '<label class="import-field"><span>' + esc(field.label) + (field.required ? ' *' : '') + '</span>'
    + '<select data-import-field="' + field.key + '"><option value="-1">— nuk ka —</option>'
    + options(mapping[field.key]) + '</select></label>').join('');
  $('#import-map').querySelectorAll('select').forEach(select => { select.onchange = renderImportPreview; });
}

function readImportMapping() {
  const mapping = {};
  $('#import-map').querySelectorAll('[data-import-field]').forEach(select => {
    mapping[select.dataset.importField] = Number(select.value);
  });
  return mapping;
}

function importValue(row, mapping, key) {
  const index = mapping[key];
  return index >= 0 && row[index] != null ? String(row[index]).trim() : '';
}

function renderImportPreview() {
  const mapping = readImportMapping();
  const shown = importTable.rows.slice(0, 3);
  $('#import-preview').innerHTML = shown.map(row => {
    const name = importValue(row, mapping, 'name') || '(pa emër)';
    const sku = importValue(row, mapping, 'sku') || '(pa barcode)';
    const quantity = Math.max(0, Math.round(importNumber(importValue(row, mapping, 'quantity'))));
    const salePrice = importNumber(importValue(row, mapping, 'salePrice'));
    const known = key => importValue(row, mapping, key) !== '';
    return '<div class="import-row"><strong>' + esc(name) + '</strong><small>' + esc(sku)
      + (known('quantity') ? ' · ' + quantity + ' copë' : '') + (known('salePrice') ? ' · ' + esc(money(salePrice)) : '') + '</small></div>';
  }).join('') || '<div class="import-row"><small>Asnjë rresht për të treguar.</small></div>';
  const ready = mapping.name >= 0 && mapping.sku >= 0 && importTable.rows.length > 0;
  $('#import-run').disabled = !ready;
  $('#import-found').textContent = importTable.rows.length + ' rreshta · ' + importTable.headers.length + ' kolona'
    + (ready ? '' : ' · zgjidh kolonën e emrit dhe të barcode-it');
}

function openImport() {
  if (!isAdmin()) return toast('Vetëm administratori mund të importojë');
  importTable = { headers: [], rows: [] };
  importRaw = '';
  $('#import-file').value = '';
  $('#import-paste').value = '';
  $('#import-header').checked = true;
  $('#import-step2').hidden = true;
  $('#import-report').hidden = true;
  $('#import-run').disabled = true;
  $('#import-dialog').showModal();
}

/* Burimi i të dhënave: skedar ose tekst i ngjitur — të dyja kalojnë këtej. */
function applyImportText(text) {
  importRaw = String(text || '');
  try {
    importTable = parseImportText(importRaw, $('#import-header').checked);
  } catch (error) {
    importTable = { headers: [], rows: [] };
    $('#import-step2').hidden = true;
    $('#import-run').disabled = true;
    const report = $('#import-report');
    report.hidden = false; report.className = 'fiscal-test err';
    report.textContent = 'Nuk u lexua: ' + error.message;
    return;
  }
  $('#import-report').hidden = true;
  $('#import-step2').hidden = false;
  renderImportMapping(guessMapping(importTable.headers));
  renderImportPreview();
}

function loadImportFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => applyImportText(String(reader.result || ''));
  reader.onerror = () => toast('Skedari nuk u lexua');
  reader.readAsText(file, 'utf-8');
}

function runImport() {
  if (!isAdmin()) return toast('Vetëm administratori mund të importojë');
  const mapping = readImportMapping();
  if (mapping.name < 0 || mapping.sku < 0) return toast('Zgjidh kolonën e emrit dhe të barcode-it');
  const updateExisting = $('#import-update').checked;
  let added = 0, updated = 0, skipped = 0, unchanged = 0;

  importTable.rows.forEach(row => {
    const name = importValue(row, mapping, 'name');
    const sku = importValue(row, mapping, 'sku');
    if (!name || !sku) { skipped++; return; }
    const quantity = Math.max(0, Math.round(importNumber(importValue(row, mapping, 'quantity'))));
    const fields = {
      name,
      sku,
      category: importValue(row, mapping, 'category') || (categories.find(c => c.kind === 'normal') || { name: 'Pjesë këmbimi' }).name,
      quantity,
      minimum: Math.max(0, Math.round(importNumber(importValue(row, mapping, 'minimum')))),
      price: importNumber(importValue(row, mapping, 'price')),
      salePrice: importNumber(importValue(row, mapping, 'salePrice')),
      ...Object.fromEntries(SPEC_KEYS.map(key => [key, importValue(row, mapping, key)])),
    };
    const existing = products.find(product => String(product.sku).toLowerCase() === sku.toLowerCase());
    if (existing) {
      if (!updateExisting) { unchanged++; return; }
      const before = Number(existing.quantity) || 0;
      /* Ndryshohen vetëm fushat që skedari i ka vërtet: një kolonë që mungon ose
         një qelizë bosh nuk e bën 0 stokun apo çmimin që ekziston. */
      Object.keys(fields).forEach(key => { if (importValue(row, mapping, key) !== '') existing[key] = fields[key]; });
      if (isService(existing)) existing.quantity = before;
      const change = existing.quantity - before;
      if (change !== 0) recordMovement(existing, change, change > 0 ? 'in' : 'out', 'Import');
      updated++;
    } else {
      const product = { id: crypto.randomUUID(), ...fields };
      if (isService(product)) product.quantity = 0;
      products.push(product);
      if (product.quantity > 0) recordMovement(product, product.quantity, 'in', 'Import');
      added++;
    }
  });

  save();
  renderInventory();
  renderSaleProducts();
  renderAlerts();
  const report = $('#import-report');
  report.hidden = false;
  report.className = 'fiscal-test ' + (added + updated > 0 ? 'ok' : 'err');
  report.textContent = added + ' produkte të reja · ' + updated + ' të përditësuara · '
    + unchanged + ' të palëvizura · ' + skipped + ' rreshta pa emër ose pa barcode';
  toast('Importi përfundoi · ' + (added + updated) + ' produkte');
}

if ($('#nav-import')) $('#nav-import').onclick = openImport;
document.querySelectorAll('.close-import').forEach(b => b.onclick = () => $('#import-dialog').close());
if ($('#import-file')) $('#import-file').onchange = event => loadImportFile(event.target.files[0]);
if ($('#import-run')) $('#import-run').onclick = runImport;
if ($('#import-paste-read')) $('#import-paste-read').onclick = () => {
  const text = $('#import-paste').value.trim();
  if (!text) return toast('Ngjit fillimisht tabelën e kopjuar');
  applyImportText(text);
};
if ($('#import-header')) $('#import-header').onchange = () => { if (importRaw) applyImportText(importRaw); };

if ($('#nav-fiscal')) $('#nav-fiscal').onclick = openFiscalSettings;
document.querySelectorAll('.close-fiscal').forEach(b => b.onclick = () => $('#fiscal-dialog').close());
if ($('#fiscal-form')) $('#fiscal-form').onsubmit = event => {
  event.preventDefault();
  const form = readFiscalForm();
  /* Me fiskalizim te aktivizuar nuk ruhet nje adrese qe s'eshte adrese, as
     pos.al pa ID dyqani ose pa token. */
  const problem = form.enabled ? window.Fiscal.configProblem(form) : '';
  if (problem) {
    const result = $('#fiscal-test-result');
    result.hidden = false; result.className = 'fiscal-test err';
    result.textContent = problem;
    return;
  }
  const saved = window.Fiscal.setConfig(form);
  if (!saved.ok) return toast(saved.message);
  updateFiscalStatusLine();
  $('#fiscal-dialog').close();
  toast('Konfigurimi i fiskalizimit u ruajt');
};
if ($('#fiscal-test')) $('#fiscal-test').onclick = async () => {
  const button = $('#fiscal-test'), result = $('#fiscal-test-result');
  window.Fiscal.setConfig(readFiscalForm());
  updateFiscalStatusLine();
  button.disabled = true; button.textContent = 'Po provohet…';
  result.hidden = false; result.className = 'fiscal-test'; result.textContent = 'Po pritet përgjigjja…';
  const outcome = await window.Fiscal.ping();
  /* Dyqani i gabuar te pos.al do te leshonte fatura me NIPT-in e dikujt tjeter. */
  const tin = outcome.subject && outcome.subject.tin ? String(outcome.subject.tin) : '';
  const otherTin = tin && BUSINESS.nipt && tin.toUpperCase() !== BUSINESS.nipt.toUpperCase();
  result.className = 'fiscal-test ' + (outcome.ok && !otherTin ? 'ok' : 'err');
  result.textContent = outcome.message + (otherTin
    ? ' KUJDES: NIPT-i te pos.al (' + tin + ') nuk është ai i faturës (' + BUSINESS.nipt + ') — kontrollo ID-në e dyqanit.' : '');
  updateFiscalStatusLine();
  button.disabled = false; button.textContent = 'Testo lidhjen';
};
if ($('#backup-download')) $('#backup-download').onclick = downloadBackup;
if ($('#export-sales')) $('#export-sales').onclick = exportSalesCsv;
if ($('#export-movements')) $('#export-movements').onclick = exportMovementsCsv;
if ($('#backup-file')) $('#backup-file').onchange = e => { const file = e.target.files[0]; if (file) restoreBackup(file); }; $('#search').oninput = renderInventory; $('#category-filter').onchange = renderInventory; $('#category').onchange = toggleSpecFields;
$('#stock-alert').onclick = () => { renderAlerts(); $('#alert-dialog').showModal(); };
$('#add-seller').onclick = () => { $('#seller-form').reset(); $('#seller-dialog').showModal(); setTimeout(() => $('#seller-name').focus(), 50); };
if ($('#change-admin-password')) $('#change-admin-password').onclick = () => {
  $('#admin-password-form').reset(); $('#admin-password-error').textContent = '';
  $('#admin-password-dialog').showModal(); setTimeout(() => $('#current-admin-password').focus(), 50);
};
if ($('#admin-password-form')) $('#admin-password-form').onsubmit = async e => {
  e.preventDefault();
  const current = $('#current-admin-password').value, next = $('#new-admin-password').value, confirmation = $('#confirm-admin-password').value;
  const button = $('#admin-password-form').querySelector('button[type=submit]');
  button.disabled = true;
  try {
    if (!await checkPassword(current, ADMIN)) { $('#admin-password-error').textContent = 'Fjalëkalimi aktual është i gabuar.'; return; }
    if (next.length < 8) { $('#admin-password-error').textContent = 'Fjalëkalimi i ri duhet të ketë së paku 8 karaktere.'; return; }
    if (next !== confirmation) { $('#admin-password-error').textContent = 'Fjalëkalimet e reja nuk përputhen.'; return; }
    ADMIN.credential = await makeCredential(next);
    delete ADMIN.password;
    saveAdmin(); $('#admin-password-dialog').close(); toast('Fjalëkalimi i administratorit u ndryshua');
  } finally { button.disabled = false; }
};
if ($('#seller-password-form')) $('#seller-password-form').onsubmit = async e => {
  e.preventDefault();
  const user = users.find(item => item.username === $('#password-seller-username').value);
  if (!user) return;
  const next = $('#new-seller-password').value;
  if (next.length < 6) return toast('Fjalëkalimi duhet të ketë së paku 6 karaktere');
  const button = $('#seller-password-form').querySelector('button[type=submit]');
  button.disabled = true;
  try {
    user.credential = await makeCredential(next);
    delete user.password;
    saveUsers(); $('#seller-password-dialog').close(); toast('Fjalëkalimi i shitësit u ndryshua');
  } finally { button.disabled = false; }
};
$('#seller-form').onsubmit = async e => {
  e.preventDefault();
  const username = $('#seller-username').value.trim().toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(username)) return toast('Përdoruesi lejon vetëm shkronja pa hapësira dhe numra');
  if (findUser(username)) return toast('Ky përdorues ekziston tashmë');
  const button = $('#seller-form').querySelector('button[type=submit]');
  button.disabled = true;
  try {
    const credential = await makeCredential($('#seller-password').value);
    users.push({ username, credential, role: 'seller', name: $('#seller-name').value.trim(), active: true, createdAt: new Date().toISOString() });
    saveUsers(); $('#seller-dialog').close(); renderSellers(); toast('Llogaria e shitësit u krijua');
  } finally { button.disabled = false; }
};
$('#seller-list').onclick = e => {
  const deleteButton = e.target.closest('[data-delete-seller]');
  const toggleButton = e.target.closest('[data-toggle-seller]');
  const passwordButton = e.target.closest('[data-password-seller]');
  if (deleteButton) {
    const user = users.find(item => item.username === deleteButton.dataset.deleteSeller);
    if (user) ask('Historiku i shitjeve do të ruhet.', { title: `Ta fshijmë llogarinë e ${user.name}?`, yes: 'Fshije', danger: true }).then(ok => {
      if (ok) { users = users.filter(item => item.username !== user.username); saveUsers(); renderSellers(); toast('Llogaria u fshi'); }
    });
  }
  if (toggleButton) {
    const user = users.find(item => item.username === toggleButton.dataset.toggleSeller);
    if (user) { user.active = user.active === false; saveUsers(); renderSellers(); toast(user.active ? 'Llogaria u aktivizua' : 'Llogaria u çaktivizua'); }
  }
  if (passwordButton) {
    const user = users.find(item => item.username === passwordButton.dataset.passwordSeller);
    if (user) {
      $('#seller-password-form').reset(); $('#password-seller-username').value = user.username;
      $('#seller-password-title').textContent = 'Fjalëkalimi · ' + user.name; $('#seller-password-dialog').showModal();
      setTimeout(() => $('#new-seller-password').focus(), 50);
    }
  }
};
if ($('#history-search')) $('#history-search').oninput = renderHistory;
if ($('#history-date')) $('#history-date').onchange = renderHistory;
if ($('#clear-history-filters')) $('#clear-history-filters').onclick = () => { $('#history-search').value = ''; $('#history-date').value = ''; renderHistory(); };
if ($('#history-list')) $('#history-list').onclick = e => {
  const viewButton = e.target.closest('[data-sale-id]');
  const cancelButton = e.target.closest('[data-cancel-sale]');
  const fiscalizeButton = e.target.closest('[data-fiscalize-sale]');
  if (fiscalizeButton) {
    const sale = sales.find(record => record.id === fiscalizeButton.dataset.fiscalizeSale);
    if (sale) {
      fiscalizeButton.disabled = true;
      fiscalizeButton.textContent = sale.fiscalStatus === 'offline' ? 'Po kontrollohet…' : 'Po dërgohet…';
      applyFiscalization(sale).then(() => renderHistory());
    }
    return;
  }
  if (viewButton) {
    const sale = sales.find(record => record.id === viewButton.dataset.saleId);
    if (sale) openSaleDetail(sale);
  }
  if (cancelButton) {
    const sale = sales.find(record => record.id === cancelButton.dataset.cancelSale);
    if (sale) cancelSale(sale);
  }
};
if ($('#detail-print')) $('#detail-print').onclick = () => printSavedSale(selectedSale);
if ($('#admin-auth-form')) $('#admin-auth-form').onsubmit = async e => {
  e.preventDefault();
  const button = $('#admin-auth-form').querySelector('button[type=submit]');
  button.disabled = true;
  try {
    if (!await checkPassword($('#admin-auth-password').value, ADMIN)) {
      $('#admin-auth-error').textContent = 'Fjalëkalimi i administratorit është i gabuar.';
      return;
    }
  } finally { button.disabled = false; }
  const sale = pendingCancellation;
  pendingCancellation = null; $('#admin-auth-dialog').close();
  if (sale) finishCancellation(sale);
};
if ($('#movement-search')) $('#movement-search').oninput = renderMovements;
if ($('#movement-type')) $('#movement-type').onchange = renderMovements;
if ($('#movement-type') && !$('#movement-type').querySelector('[value="return"]')) $('#movement-type').insertAdjacentHTML('beforeend', '<option value="return">Rikthime / anulime</option>');
if ($('#movement-date')) $('#movement-date').onchange = renderMovements;
if ($('#clear-movement-filters')) $('#clear-movement-filters').onclick = () => {
  $('#movement-search').value = ''; $('#movement-type').value = ''; $('#movement-date').value = ''; renderMovements();
};
if ($('#report-period')) $('#report-period').onchange = () => {
  const custom = $('#report-period').value === 'custom';
  $('#report-from').hidden = !custom; $('#report-to').hidden = !custom;
  renderReports();
};
if ($('#report-from')) $('#report-from').onchange = renderReports;
if ($('#report-to')) $('#report-to').onchange = renderReports;
$('#logout').onclick = logout;
$('#seller-switch-list').onclick = e => { const button = e.target.closest('[data-switch-seller]'); if (button) switchSeller(button.dataset.switchSeller); };
$('#switch-admin-form').onsubmit = async e => {
  e.preventDefault();
  const button = $('#switch-admin-form').querySelector('button[type=submit]');
  button.disabled = true; $('#switch-admin-error').textContent = '';
  try {
    if (!await checkPassword($('#switch-admin-password').value, ADMIN)) { $('#switch-admin-error').textContent = 'Fjalëkalimi i administratorit është i gabuar.'; return; }
    /* U mbyll me Anulo ndërsa po kontrollohej: nuk ndërrohet. */
    if (!$('#switch-admin-dialog').open) return;
    const password = $('#switch-admin-password').value;
    $('#switch-admin-form').reset(); $('#switch-admin-dialog').close();
    if (await login(ADMIN.username, password)) showView('sale');
  } finally { button.disabled = false; }
};
document.querySelectorAll('.close-switch-admin').forEach(b => b.onclick = () => $('#switch-admin-dialog').close());
$('#login-form').onsubmit = async e => {
  e.preventDefault();
  const button = $('#login-form').querySelector('button[type=submit]');
  button.disabled = true; $('#login-error').textContent = '';
  try {
    const ok = await login($('#login-username').value, $('#login-password').value);
    $('#login-error').textContent = ok ? '' : 'Përdoruesi ose fjalëkalimi është i gabuar.';
  } finally { button.disabled = false; }
};
$('#setup-form').onsubmit = async e => {
  e.preventDefault();
  const next = $('#setup-password').value, confirmation = $('#setup-confirm').value;
  if (next.length < 8) return void ($('#setup-error').textContent = 'Fjalëkalimi duhet të ketë së paku 8 karaktere.');
  if (next !== confirmation) return void ($('#setup-error').textContent = 'Fjalëkalimet nuk përputhen.');
  const button = $('#setup-form').querySelector('button[type=submit]');
  button.disabled = true; button.textContent = 'Po ruhet…';
  try {
    ADMIN.credential = await makeCredential(next);
    delete ADMIN.password;
    if (!saveAdmin()) { $('#setup-error').textContent = 'Fjalëkalimi nuk u ruajt. Kontrollo memorien e programit.'; return; }
    $('#setup-form').reset();
    await login('admin', next);
    toast('Fjalëkalimi u vendos · mirë se erdhe');
  } finally { button.disabled = false; button.textContent = 'Ruaj dhe hyr në sistem'; }
};
/* Kur mbyllet një dritare, Chromium ia kthen fokusin fushës, por pa kursor: duket
   e zgjedhur dhe skanimi nuk shkruan asgjë. Fokusi i rivendoset nga e para. */
function restoreCaret() {
  const field = document.activeElement;
  if (field?.matches('input,textarea') && !field.closest('dialog')) { field.blur(); field.focus(); }
}
const nativeClose = HTMLDialogElement.prototype.close;
HTMLDialogElement.prototype.close = function (...args) { nativeClose.apply(this, args); restoreCaret(); };
document.addEventListener('close', restoreCaret, true); /* Esc */
document.querySelectorAll('.close-modal').forEach(b => b.onclick = () => $('#product-dialog').close());
document.querySelectorAll('.close-stock').forEach(b => b.onclick = () => $('#stock-dialog').close());
document.querySelectorAll('.close-seller').forEach(b => b.onclick = () => $('#seller-dialog').close());
document.querySelectorAll('.close-alert').forEach(b => b.onclick = () => $('#alert-dialog').close());
document.querySelectorAll('.close-detail').forEach(b => b.onclick = () => $('#sale-detail-dialog').close());
document.querySelectorAll('.close-auth').forEach(b => b.onclick = () => { pendingCancellation = null; $('#admin-auth-dialog').close(); });
document.querySelectorAll('.close-seller-password').forEach(b => b.onclick = () => $('#seller-password-dialog').close());
document.querySelectorAll('.close-admin-password').forEach(b => b.onclick = () => $('#admin-password-dialog').close());
document.querySelectorAll('.close-backup').forEach(b => b.onclick = () => $('#backup-dialog').close());
/* Klikimi jashtë mbyll vetëm dritaret që lexohen. Formularët mbyllen me × ose
   Anulo: një klik gabim nuk duhet të humbë atë që është shkruar. */
[$('#alert-dialog'), $('#sale-detail-dialog'), $('#backup-dialog')].filter(Boolean).forEach(d => d.onclick = e => { if (e.target === d) d.close(); });
save(); renderInventory(); renderCart();
try {
  if (!adminHasPassword()) {
    /* Nisja e parë: nuk ka fjalëkalim as në kod as në kompjuter. */
    logout(); showSetup(true); setTimeout(() => $('#setup-password').focus(), 50);
  } else {
    const session = JSON.parse(sessionStorage.getItem('autoservis-session') || 'null');
    const sessionAccount = session ? findUser(session.username) : null;
    if (session && sessionAccount?.role === session.role && sessionAccount.active !== false) {
      currentUser = session; $('#login-screen').hidden = true; $('#app-shell').hidden = false; applyRole();
    } else {
      logout();
    }
  }
} catch { logout(); }

let installPrompt = null;
const updateConnectionStatus = () => {
  $('#connection-status').textContent = navigator.onLine ? '● Online · Offline gati' : '● Duke punuar offline';
};
window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);
updateConnectionStatus();
updateFiscalStatusLine();

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault(); installPrompt = event; $('#install-app').hidden = false;
});
$('#install-app').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt(); await installPrompt.userChoice;
  installPrompt = null; $('#install-app').hidden = true;
};
window.addEventListener('appinstalled', () => toast('Programi u instalua'));

/* Përditësimi automatik, vetëm te .exe (preload.js jep window.autoservisUpdate).
   Versioni i ri shkarkohet në sfond; butoni te menuja e instalon tani, ndryshe
   instalohet vetë kur mbyllet programi. Në shfletues nuk shfaqet asgjë. */
const updateBridge = window.autoservisUpdate;
let releasesUrl = '';
function showUpdateReady(version) {
  if (!version) return;
  const btn = $('#update-app');
  if (btn.hidden) toast(`Versioni ${version} u shkarkua`);
  btn.dataset.version = version;
  btn.textContent = `Përditëso në versionin ${version}`;
  btn.title = btn.textContent;
  btn.hidden = false;
}
if (updateBridge) {
  $('#check-update').hidden = false;
  updateBridge.status().then(info => {
    releasesUrl = info?.releases || '';
    if (info && info.current) { $('#app-version').textContent = `Versioni ${info.current}`; $('#app-version').hidden = false; }
    if (info && info.ready) showUpdateReady(info.ready);
  }).catch(() => {});
  updateBridge.onReady(info => {
    showUpdateReady(info && info.version);
    if (updateWanted) { stopUpdateWait(); askUpdate(); }
  });
  updateBridge.onProgress(info => { if (updateWanted) $('#check-update').textContent = `Po shkarkohet ${updateWanted}… ${info.percent}%`; });
  updateBridge.onError(async () => {
    if (!updateWanted) return;
    const version = updateWanted;
    stopUpdateWait();
    if (!releasesUrl) return toast(`Versioni ${version} nuk u shkarkua · provo më vonë`);
    if (await ask('Provo përsëri më vonë, ose shkarkoje nga shfletuesi: mbyll programin dhe hap skedarin e shkarkuar. Të dhënat nuk preken.', { title: `Versioni ${version} nuk u shkarkua`, yes: 'Shkarko nga shfletuesi', no: 'Mbyll', eyebrow: 'VERSION I RI' }))
      window.open(`${releasesUrl}/download/v${version}/Premium-Tyres-Center-Setup-${version}.exe`, '_blank', 'noopener');
  });
}
/* Kush shtyp “Kontrollo” e do përditësimin: sapo shkarkohet, pyetja hapet vetë. */
let updateWanted = false;
function stopUpdateWait() { updateWanted = false; const btn = $('#check-update'); btn.disabled = false; btn.textContent = 'Kontrollo për përditësim'; }
$('#check-update').onclick = async () => {
  if (!updateBridge) return;
  const btn = $('#check-update');
  btn.disabled = true; btn.textContent = 'Po kontrollohet…';
  let info = null;
  try { info = await updateBridge.check(); } catch { /* trajtohet poshtë si gabim */ }
  if (info && info.state === 'downloading') {
    /* Shkarkimi mund të ketë mbaruar ndërkohë: atëherë butoni është tashmë aty. */
    if (!$('#update-app').hidden) { stopUpdateWait(); return askUpdate(); }
    updateWanted = info.version; btn.textContent = `Po shkarkohet ${info.version}…`;
    return toast(`U gjet versioni ${info.version} · po shkarkohet`);
  }
  stopUpdateWait();
  if (info && info.state === 'ready') { showUpdateReady(info.version); return askUpdate(); }
  if (info && info.state === 'off') return toast('Përditësimet punojnë te programi i instaluar (.exe)');
  toast(info && info.state === 'latest' ? 'Ke versionin më të ri'
    : 'Kontrolli dështoi · shiko internetin dhe provo përsëri');
};
async function askUpdate() {
  if (!updateBridge) return;
  const version = $('#update-app').dataset.version;
  const lost = cart.length ? ' Shporta që ke hapur tani do të fshihet.' : '';
  const yes = await ask(`Programi mbyllet për pak sekonda dhe hapet vetë me versionin ${version}. Produktet, faturat dhe shitësit nuk preken.${lost}`,
    { title: 'Ta përditësojmë tani?', yes: 'Përditëso', no: 'Më vonë', eyebrow: 'VERSION I RI' });
  if (!yes) return toast('Instalohet vetë kur të mbyllësh programin');
  if (!await updateBridge.install()) toast('Përditësimi nuk është gati ende');
}
$('#update-app').onclick = askUpdate;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {
    $('#connection-status').textContent = 'Offline nuk u aktivizua';
  }));
}
