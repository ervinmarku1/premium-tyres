/* Teste te pavarura nga e2e.js: barcode, goma, kategorite, servis, import i pjesshem dhe
   anulimi i fatures fiskale. Perdor memorien e vet te perkohshme, prandaj mund
   te niset ne te njejten kohe me e2e.js. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autoservis-test-'));
app.setPath('userData', dataDir);
app.disableHardwareAcceleration();

let fails = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, extra) {
  if (ok) console.log('  PASS  ' + name);
  else { fails++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true } });
  const run = js => win.webContents.executeJavaScript(js, true);
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  check('programi i ri nis bosh, pa produkte shembull', await run(`products.length === 0 && sales.length === 0`));
  check('fatura nuk mban NIPT ose adrese te dikujt tjeter', await run(`BUSINESS.name === 'Premium Tyres Center' && !BUSINESS.nipt && !BUSINESS.address`));
  await run(require('./mostra.js'));
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' };
    $('#login-screen').hidden = true; $('#app-shell').hidden = false; applyRole();
    window.bySku = sku => products.find(p => p.sku === sku);
    window.submitProduct = () => $('#product-form').requestSubmit(); 'ok'`);

  console.log('\n== A. Barcode: gjenero dhe skano ==');
  await run(`$('#nav-products').click(); $('#add-product').click(); $('#sku-generate').click(); 'ok'`);
  const code = await run(`$('#sku').value`);
  check('Gjenero jep EAN-13 te vlefshem', /^\d{13}$/.test(code) && await run(`isEan13('${code}')`), code);
  await run(`$('#name').value = 'Kabell pa kod'; $('#category').value = 'Aksesorë'; $('#category').onchange();
    $('#quantity').value = 3; $('#salePrice').value = 500; submitProduct(); 'ok'`);
  check('produkti ruhet me kodin e gjeneruar', await run(`bySku('${code}')?.quantity`) === 3);
  await run(`showView('sale'); $('#barcode-input').value = '${code}'; scanBarcode(); 'ok'`);
  check('kodi i gjeneruar skanohet ne arke', await run(`cart.length === 1 && cart[0].id === bySku('${code}').id`));

  await run(`cart = []; $('#nav-products').click(); $('#add-product').click(); 'ok'`);
  await wait(100);
  const beforeScan = await run(`products.length`);
  await run(`$('#name').value = 'Me emer'; $('#category').value = 'Aksesorë'; $('#sku').focus(); 'ok'`);
  for (const ch of '5901234123457') win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
  await wait(300);
  check('lexuesi (kodi + Enter) mbush fushen, pa e ruajtur produktin', await run(
    `$('#sku').value === '5901234123457' && $('#product-dialog').open && products.length === ${beforeScan}`), await run(`$('#sku').value`));
  await run(`$('#product-dialog').close(); 'ok'`);

  console.log('\n== A2. Fotoja e barcode-it dhe printimi te formulari ==');
  await run(`window.__printed = 0; window.print = () => { window.__printed++; window.__at = { label: $('#label-dialog').open, form: $('#product-dialog').open, name: $('#label-name').textContent }; };
    openProduct(); 'ok'`);
  check('pa kod nuk ka foto', await run(`$('#sku-preview').hidden`));
  await run(`$('#sku-generate').click(); 'ok'`);
  check('pas Gjenero del fotoja e barcode-it', await run(`!$('#sku-preview').hidden && $('#sku-preview-bars svg').getBoundingClientRect().width > 150
    && $('#sku-preview-bars svg').getAttribute('aria-label').includes($('#sku').value)`));
  await run(`$('#sku-print').click(); 'ok'`);
  await wait(250);
  check('produkti i paplotesuar as nuk ruhet as nuk printohet', await run(`window.__printed === 0 && $('#product-dialog').open && !$('#label-dialog').open`));
  await run(`$('#name').value = 'Me etikete'; $('#category').value = 'Aksesorë'; $('#quantity').value = 1; $('#salePrice').value = 900; $('#sku-print').click(); 'ok'`);
  await wait(300);
  check('Ruaj dhe printo: ruhet dhe printohet nje here, vetem etiketa', await run(`window.__printed === 1 && window.__at.label && !window.__at.form
    && window.__at.name === 'Me etikete' && products.some(p => p.name === 'Me etikete')`), await run(`window.__at`));
  /* Letra e vertete: PDF me madhesine qe kerkon CSS-ja. */
  const pdf = async () => (await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));
  const pages = buffer => [...buffer.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map(m => [m[1], m[2]].map(v => Math.round(v / 72 * 25.4)));
  await run(`$('#label-name').textContent = 'Xham mbrojtes 9H me kornize te zeze per iPhone 15 Pro Max dhe Plus'; 'ok'`);
  const labelPdf = await pdf();
  check('etiketa del ne nje flete te vetme 40x30mm', JSON.stringify(pages(labelPdf)) === '[[40,30]]', pages(labelPdf));
  check('emri i gjate dhe barcode-i nuk priten', await run(`(() => { const box = $('#label').getBoundingClientRect(), last = $('#label-bars svg').getBoundingClientRect();
    return $('#label').scrollHeight <= $('#label').clientHeight + 1 && last.bottom <= box.bottom && last.width <= box.width; })()`));
  if (process.env.SHOT) { fs.writeFileSync(process.env.SHOT + '.pdf', labelPdf); win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.label.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`$('#label-dialog').close(); showReceipt({ id: 'KP-T', date: new Date().toISOString(), status: 'active', total: 100, fiscal: false, items: [{ name: 'A', qty: 1, price: 100 }] }); printReceipt(false); 'ok'`);
  const receiptPages = pages(await pdf());
  check('fatura pas etiketes merr perseri letren e printerit, 72mm e gjere', receiptPages.length > 0 && receiptPages[0][0] !== 40
    && await run(`$('#receipt-page-size').textContent === ''`), receiptPages);
  await run(`$('#receipt-dialog').close(); window.__printed = 1; 'ok'`);
  await run(`openProduct(products.find(p => p.name === 'Me etikete')); submitProduct(); 'ok'`);
  await wait(250);
  check('ruajtja e zakonshme nuk printon', await run(`window.__printed === 1 && !$('#label-dialog').open`));
  check('tabela Code 128: 107 simbole te ndryshme me gjeresi te sakte', await run(`CODE128.length === 107 && new Set(CODE128).size === 107
    && CODE128.every((p, i) => [...p].reduce((a, b) => a + Number(b), 0) === (i === 106 ? 13 : 11))`));
  for (const other of ['194253940231', 'CHG-USB-C-20W', 'KABLL-01', '12345']) {
    await run(`openProduct(); $('#sku').value = '${other}'; $('#sku').oninput(); 'ok'`);
    check('fotoja del edhe per ' + other, await run(`!$('#sku-preview').hidden && $('#sku-preview-bars').textContent === '${other}'`));
    if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '.' + other + '.svg', await run(`$('#sku-preview-bars').innerHTML`));
  }
  await run(`$('#sku').value = 'KOD-SHUME-I-GJATE-PER-ETIKETE-40MM'; $('#sku').oninput(); 'ok'`);
  check('kodi teper i gjate nuk nxjerr foto te palexueshme', await run(`$('#sku-preview').hidden`));
  await run(`$('#name').value = 'Mos humb'; 'ok'`);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: 30, y: 400, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x: 30, y: 400, button: 'left', clickCount: 1 });
  await wait(250);
  check('klikimi jashte nuk e mbyll formularin', await run(`$('#product-dialog').open && $('#name').value === 'Mos humb'`));
  await run(`$('#product-dialog').close(); 'ok'`);

  console.log('\n== B. Te dhenat e gomes, vajit dhe filtrit ==');
  const specs = () => run(`SPEC_KEYS.filter(k => $('#spec-' + k).offsetParent !== null).join()`);
  const pickCat = name => run(`$('#category').value = '${name}'; $('#category').onchange(); 'ok'`);
  await run(`openProduct(); 'ok'`);
  await pickCat('Goma'); check('goma: permasa, sezoni, DOT, marka', await specs() === 'size,season,dot,brand', await specs());
  await pickCat('Vajra'); check('vaji: viskoziteti, litrat, marka, makinat', await specs() === 'viscosity,liters,brand,fits', await specs());
  await pickCat('Filtra'); check('filtri: lloji, marka, makinat', await specs() === 'filterType,brand,fits', await specs());
  await pickCat('Gomisteri'); check('sherbimi: asnje fushe teknike', await specs() === '', await specs());
  await pickCat('Goma');
  await run(`$('#name').value = 'Primacy 4'; $('#sku').value = 'GOM-1'; $('#quantity').value = 4; $('#salePrice').value = 9500; $('#spec-size').value = '205/55 R16'; $('#spec-season').value = 'Verore'; $('#spec-brand').value = 'Michelin'; submitProduct(); openProduct(bySku('GOM-1')); submitProduct(); 'ok'`);
  check('ruhen dhe mbeten pas ridaktimit', await run(`(() => { const p = bySku('GOM-1'); return p.size === '205/55 R16' && p.season === 'Verore' && p.brand === 'Michelin'; })()`), await run(`bySku('GOM-1')`));
  check('permasa gjendet si 2055516, 20555r16 dhe 205/55', await run(`['2055516','20555r16','205/55','michelin'].every(q => { $('#sale-search').value = q; renderSaleProducts(); return $('#sale-product-list').textContent.includes('Primacy 4'); })`));
  check('kerkimi tjeter nuk e nxjerr', await run(`(() => { $('#sale-search').value = '1956515'; renderSaleProducts(); const ok = !$('#sale-product-list').textContent.includes('Primacy 4'); $('#sale-search').value = ''; renderSaleProducts(); return ok; })()`));

  console.log('\n== B2. Kategorite jane faqja e pare ==');
  await run(`applyRole(); 'ok'`);
  check('pas hyrjes duken vetem kategorite', await run(`!$('#categories-view').hidden && $('#products-view').hidden && $('#inventory-view').hidden && $('#category-list').children.length === categories.length`));
  const openCat = name => run(`$('#category-list [data-open-category="' + categories.findIndex(c => c.name === '${name}') + '"]').click(); 'ok'`);
  await openCat('Goma');
  check('Goma hap vetem gomat', await run(`!$('#products-view').hidden && $('#manage-title').textContent === 'Goma' && $('#manage-list').rows.length === 1 && $('#manage-list').textContent.includes('Primacy 4')`));
  await run(`$('#back-categories').click(); 'ok'`); await openCat('Filtra');
  check('kategoria bosh hapet bosh, jo me te gjitha', await run(`$('#manage-title').textContent === 'Filtra' && $('#manage-list').querySelectorAll('[data-action]').length === 0`));
  await run(`$('#add-product').click(); 'ok'`);
  check('Shto produkt e ka kategorine te zgjedhur', await run(`$('#category').value === 'Filtra' && !$('#spec-fields').hidden`));
  await run(`$('#name').value = 'Filter prove'; $('#sku').value = 'FLT-1'; $('#quantity').value = 1; submitProduct(); 'ok'`);
  check('produkti i ri del menjehere aty', await run(`$('#manage-title').textContent === 'Filtra' && $('#manage-list').textContent.includes('Filter prove')`));
  await run(`products = products.filter(p => p.sku !== 'FLT-1'); save(); renderInventory(); $('#back-categories').click(); $('#add-category').click(); $('#category-name').value = 'Larje'; $('#category-service').checked = true; $('#category-form').requestSubmit(); 'ok'`);
  check('kategoria e re si sherbim eshte pa stok', await run(`kindOf('Larje') === 'service'`));
  await run(`categories = categories.filter(c => c.name !== 'Larje'); saveCategories(); openProduct(); 'ok'`);

  console.log('\n== C. Servis pa stok ==');
  await run(`$('#category').value = 'Servis'; $('#category').onchange(); 'ok'`);
  check('sasia dhe pragu fshihen per servisin', await run(`$('#quantity').offsetParent === null && $('#minimum').offsetParent === null`));
  await run(`$('#name').value = 'Nderrim ekrani'; $('#sku').value = 'SRV-1'; $('#salePrice').value = 2000; submitProduct(); 'ok'`);
  check('servisi ruhet me sasi 0', await run(`bySku('SRV-1')?.quantity`) === 0);
  check('nuk numerohet si stok i ulet', await run(`!$('#low-stock-list').textContent.includes('Nderrim ekrani')`));
  await run(`openProduct(); $('#category').value = 'Aksesorë'; $('#category').onchange(); 'ok'`);
  check('per produktet e tjera sasia kerkohet si me pare', await run(`$('#quantity').offsetParent !== null && !$('#quantity').disabled`));
  await run(`$('#product-dialog').close(); showView('sale'); 'ok'`);
  check('servisi del ne arke', await run(`$('#sale-product-list').textContent.includes('Nderrim ekrani')`));
  const moves = await run(`movements.length`);
  const sell = async fiscal => {
    await run(`completeSale(${fiscal}); 'ok'`);
    await wait(200);
    await run(`$('#confirm-sale-ok').click(); 'ok'`);
    await wait(900);
    await run(`$('#receipt-dialog').close(); 'ok'`);
  };
  await run(`addToCart(bySku('SRV-1')); addToCart(bySku('SRV-1')); addToCart(bySku('${code}')); 'ok'`);
  await sell(false);
  const sold = await run(`sales.at(-1)`);
  check('shitja e perzier: 2 servise dhe 1 produkt', !!sold && sold.total === 4500, sold);
  check('zbritet vetem produkti', await run(`bySku('SRV-1').quantity === 0 && bySku('${code}').quantity === 2 && movements.length === ${moves + 1}`));
  await run(`finishCancellation(sales.at(-1)); 'ok'`);
  await wait(100);
  check('fatura jo-fiskale anulohet pa paralajmerim', await run(`$('#ask-dialog').open && !$('#ask-text').textContent.includes('KUJDES')`));
  await run(`$('#ask-yes').click(); 'ok'`);
  await wait(100);
  check('anulimi kthen vetem produktin', await run(`bySku('SRV-1').quantity === 0 && bySku('${code}').quantity === 3`));

  console.log('\n== D. Paralajmerimi te anulimi i fatures fiskale ==');
  const warningFor = async extra => {
    await run(`finishCancellation({ id: 'FT-X', status: 'active', items: [], fiscal: true, ...${JSON.stringify(extra)} }); 'ok'`);
    await wait(100);
    const text = await run(`$('#ask-text').textContent`);
    await run(`$('#ask-no').click(); 'ok'`);
    await wait(50);
    return text;
  };
  check('e fiskalizuar: mbetet e vlefshme te pos.al', (await warningFor({ fiscalStatus: 'sent' })).includes('mbetet e vlefshme'));
  check('offline: i njejti paralajmerim', (await warningFor({ fiscalStatus: 'offline' })).includes('mbetet e vlefshme'));
  check('e derguar pa pergjigje: mund te jete leshuar', (await warningFor({ fiscalStatus: 'error', fiscalSentAt: 'x' })).includes('mund të jetë lëshuar'));
  check('e paderguar: pa paralajmerim', !(await warningFor({ fiscalStatus: 'not-configured' })).includes('KUJDES'));

  console.log('\n== E. Importi ndryshon vetem cfare ka skedari ==');
  const importCsv = async text => {
    await run(`openImport(); applyImportText(${JSON.stringify(text)}); $('#import-update').checked = true; $('#import-run').click(); $('#import-dialog').close(); 'ok'`);
  };
  await run(`products.push({ id: 'imp', name: 'I vjeter', sku: 'IMP-1', category: 'Karikues', quantity: 9, minimum: 4, price: 300, salePrice: 700, brand: 'S1' }); 'ok'`);
  await importCsv('Emri;Barcode;Cmimi i shitjes\nI ri;IMP-1;800');
  const partial = await run(`bySku('IMP-1')`);
  check('pa kolonat perkatese stoku, blerja, pragu dhe kategoria mbeten', partial.name === 'I ri' && partial.salePrice === 800
    && partial.quantity === 9 && partial.price === 300 && partial.minimum === 4 && partial.category === 'Karikues' && partial.brand === 'S1', partial);
  await importCsv('Emri;Barcode;Sasia;Cmimi i shitjes\nI ri;IMP-1;;850');
  check('qeliza bosh nuk e zeron stokun', await run(`bySku('IMP-1').quantity === 9 && bySku('IMP-1').salePrice === 850`));
  await importCsv('Emri;Barcode;Sasia\nI ri;IMP-1;5');
  check('ulja e stokut shenohet Dalje', await run(`movements.at(-1).type === 'out' && movements.at(-1).quantity === 4`), await run(`movements.at(-1)`));
  await importCsv('Emri;Barcode;Sasia\nI ri;IMP-1;0');
  check('0 i shkruar e zeron vertet', await run(`bySku('IMP-1').quantity`) === 0);

  console.log('\n== F. Pa perqindje, pa favorite, pa ngjyra; raportet ==');
  await run(`cart = []; showView('inventory'); 'ok'`);
  const add = async (name, sku, price) => run(`if ($('#product-dialog').open) $('#product-dialog').close(); openProduct(); $('#name').value = '${name}'; $('#sku').value = '${sku}'; $('#category').value = 'Aksesorë'; $('#category').onchange(); $('#quantity').value = 10; $('#salePrice').value = ${price}; submitProduct(); 'ok'`);
  await add('Kellef P', 'P-10', 1000); await add('Xham P', 'P-12', 500); await add('Pa perqindje', 'P-0', 700);
  check('formulari dhe listat nuk kane perqindje, yll as ngjyra', await run(`!document.querySelector('#commission,#favorite,#mark-colors,#commission-list,[data-action="favorite"],[class*="mark-"]') && !/[★☆]|përqindja/i.test(document.querySelector('main').textContent)`));
  check('produkti dhe eksporti nuk i mbajne me', await run(`!['commission','favorite','mark'].some(k => k in bySku('P-10')) && !IMPORT_FIELDS.some(f => f.key === 'commission')`));
  await run(`$('#product-dialog').close(); currentUser = { username:'ardit', role:'seller', name:'Ardit' }; addToCart(bySku('P-10')); addToCart(bySku('P-10')); addToCart(bySku('P-12')); addToCart(bySku('P-0')); 'ok'`);
  await sell(false);
  const paid = await run(`sales.at(-1)`);
  check('klienti paguan cmimin e plote', paid.total === 3200, paid.total);
  await run(`showView('history'); 'ok'`);
  check('shitja nuk mban perqindje', paid.items.every(i => !('commission' in i)), paid.items);
  await run(`showView('reports'); 'ok'`);
  check('punetori nuk i hap Raportet', await run(`$('#reports-view').hidden && $('#nav-reports') !== null`));
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; 'ok'`);
  await run(`currentUser = { username:'blerta', role:'seller', name:'Blerta' }; addToCart(bySku('P-12')); 'ok'`);
  await sell(false);
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; $('#report-period').value = 'today'; showView('reports'); 'ok'`);
  const reported = await run(`Number($('#report-transactions').textContent)`);
  check('raporti numeron shitjet e sotme', reported >= 2, reported);
  if (process.env.SHOT) { win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.raporti.png', (await win.webContents.capturePage()).toPNG()); }
  check('Muaji i kaluar numeron vetem ate muaj', await run(`(() => { const s = sales.at(-1), kept = s.date, n = new Date();
    s.date = new Date(n.getFullYear(), n.getMonth(), 0, 12).toISOString(); $('#report-period').value = 'last-month'; renderReports();
    const r = reportRange(), ok = $('#report-transactions').textContent === '1' && $('#report-revenue').textContent === money(500) && r.from.endsWith('-01') && r.from.slice(0, 7) === localDateKey(s.date).slice(0, 7) && r.to === localDateKey(s.date);
    s.date = kept; $('#report-period').value = 'today'; renderReports(); return ok; })()`));
  await run(`finishCancellation(sales.at(-1)); 'ok'`); await wait(100);
  await run(`$('#ask-yes').click(); 'ok'`); await wait(100);
  check('fatura e anuluar nuk i numerohet', await run(`(renderReports(), Number($('#report-transactions').textContent) === ${reported - 1})`));

  console.log('\n== I. Inventari vetem shikohet, ndryshimet te Produkte ==');
  await run(`$('#nav-inventory').click(); 'ok'`);
  check('Inventari nuk ka asnje buton ndryshimi', await run(`$('#product-list').rows.length === products.length && !$('#inventory-view').querySelector('[data-action="edit"],[data-action="stock"],[data-action="delete"],#add-product')`));
  if (process.env.SHOT) { win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.inventari.png', (await win.webContents.capturePage()).toPNG()); }
  check('"Dil nga llogaria" duket pa levizur faqen', await run(`$('#logout').getBoundingClientRect().bottom <= innerHeight`), await run(`[$('#logout').getBoundingClientRect().bottom, innerHeight]`));
  await run(`$('#nav-products').click(); 'ok'`);
  check('Produkte hapet me te gjitha produktet', await run(`!$('#products-view').hidden && $('#inventory-view').hidden && $('#manage-list').rows.length === products.length`));
  if (process.env.SHOT) { await wait(400); fs.writeFileSync(process.env.SHOT + '.produkte.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`$('#manage-search').value = 'P-12'; $('#manage-search').oninput(); 'ok'`);
  check('kerkimi te Produkte', await run(`$('#manage-list').rows.length === 1 && $('#product-list').rows.length === products.length`));
  await run(`$('#manage-list [data-action="edit"]').click(); $('#salePrice').value = 555; submitProduct(); 'ok'`);
  check('ndryshimi del edhe te Inventari', await run(`bySku('P-12').salePrice === 555 && $('#product-list').textContent.includes(money(555))`));
  await run(`window.__q = bySku('P-12').quantity; $('#manage-list [data-action="stock"]').click(); $('#stock-amount').value = 3; $('#stock-form').requestSubmit(); $('#manage-search').value = ''; renderManage(); 'ok'`);
  check('stoku ndryshohet te Produkte', await run(`bySku('P-12').quantity === window.__q + 3`));
  check('nje hyrje e vetme ne menu; Shto produkt eshte brenda', await run(`!document.getElementById('nav-add') && $('#products-view').contains($('#add-product')) && $('#add-product').textContent.includes('Shto produkt')`));
  await run(`currentUser = { username:'ardit', role:'seller', name:'Ardit' }; showView('products'); 'ok'`);
  check('punetori nuk e hap panelin Produkte', await run(`$('#products-view').hidden && !$('#sale-view').hidden`));
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; 'ok'`);

  console.log('\n== M. Ndërrimi i punëtorit te arka ==');
  await run(`window.__users = users; window.__admin = ADMIN.credential; cart = []; $('#ask-dialog').open && $('#ask-dialog').close(); users = []; showView('sale'); 'ok'`);
  check('pa shites nuk del rreshti "Kush shet"', await run(`$('#seller-switch').hidden`));
  await run(`(async () => { ADMIN.credential = await makeCredential('Prova12345', null, 1000);
    users = [{ username:'ardit', name:'Ardit', role:'seller', active:true }, { username:'blerta', name:'Blerta <b>', role:'seller', active:true }, { username:'ikur', name:'Ikur', role:'seller', active:false }];
    showView('sale'); return 'ok'; })()`);
  const pick = name => run(`$('[data-switch-seller="${name}"]').click(); 'ok'`);
  check('dalin vetem aktivet dhe administratori', JSON.stringify(await run(`[...document.querySelectorAll('.seller-opt')].map(b => b.textContent)`)) === JSON.stringify(['Ardit', 'Blerta <b>', 'Administrator']));
  await pick('ardit');
  check('kalon te punetori 1, pa te drejta administratori', await run(`currentUser.username === 'ardit' && !isAdmin() && $('#nav-products').hidden && $('#current-user').textContent.includes('Ardit')`));
  await run(`bySku('P-12').quantity = 9; addToCart(bySku('P-12')); 'ok'`);
  if (process.env.SHOT) { win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.kush-shet.png', (await win.webContents.capturePage()).toPNG()); }
  await pick('blerta'); await wait(100);
  check('punetori 2 me nje klik, shporta mbetet, kursori te barcode', await run(`currentUser.username === 'blerta' && cart.length === 1 && $('.seller-opt.active').textContent === 'Blerta <b>' && document.activeElement.id === 'barcode-input'`));
  check('hyrja ruhet per punetorin e ri', await run(`JSON.parse(sessionStorage.getItem('autoservis-session')).username === 'blerta'`));
  await run(`$('#complete-sale-plain').click(); 'ok'`); await wait(100);
  check('konfirmimi tregon kush shet', await run(`$('#confirm-sale-seller').textContent === 'Blerta <b>'`));
  await run(`switchSeller('ardit'); 'ok'`);
  check('gjate mbylljes se shitjes nuk nderrohet', await run(`currentUser.username === 'blerta'`));
  await run(`$('#confirm-sale-ok').click(); 'ok'`); await wait(500);
  check('shitja i shkon punetorit te zgjedhur', await run(`sales.at(-1).sellerUsername === 'blerta' && sales.at(-1).items[0].sku === 'P-12' && movements.some(m => m.reference === sales.at(-1).id && m.username === 'blerta')`));
  await run(`$('#receipt-dialog').close(); 'ok'`);
  await pick('ardit');
  check('pas shitjes nderrohet serish', await run(`currentUser.username === 'ardit'`));
  const askAdmin = async pw => { await run(`$('#switch-admin-password').value = '${pw}'; $('#switch-admin-form').requestSubmit(); 'ok'`); await wait(300); };
  await pick('admin');
  check('administratori kerkon fjalekalim', await run(`$('#switch-admin-dialog').open && currentUser.username === 'ardit'`));
  await askAdmin('gabim123');
  check('fjalekalimi i gabuar nuk kalon', await run(`$('#switch-admin-dialog').open && currentUser.username === 'ardit' && $('#switch-admin-error').textContent !== ''`));
  await askAdmin('Prova12345');
  check('fjalekalimi i sakte kalon dhe rri te arka', await run(`isAdmin() && !$('#switch-admin-dialog').open && !$('#sale-view').hidden && !$('#nav-products').hidden && $('#switch-admin-password').value === ''`));
  await run(`users = window.__users; ADMIN.credential = window.__admin; sessionStorage.removeItem('autoservis-session'); cart = []; 'ok'`);

  console.log('\n== L. Kodi QR nuk pranohet ==');
  check('njeh linqet, jo barcode-et', await run(`['https://apple.com/x','HTTPS://A.B','httpsÇ--apple.com-x','www.hoco.com','hoco.com/p?id=1','WIFI:S:x;;','x'.repeat(61)].every(isQrText)
    && !['194253940231','CHG-USB-C-20W','KABLL-01','4006381333931','A.B-1/2','356938035643809',''].some(isQrText)`));
  const typeInto = async text => {
    for (const ch of text) win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await wait(400);
  };
  await run(`cart = []; openProduct(); 'ok'`); await wait(100);
  await run(`$('#sku').focus(); 'ok'`);
  await typeInto('https://hoco.com/x');
  check('te produkti: QR pastrohet dhe fusha pret barcode-in', await run(`$('#sku').value === '' && document.activeElement.id === 'sku' && $('#toast').textContent.includes('QR') && $('#product-dialog').open`), await run(`$('#sku').value`));
  await typeInto('6931474700001');
  check('skanimi i radhes i barcode-it pranohet', await run(`$('#sku').value`) === '6931474700001');
  await run(`$('#name').value = 'QR'; $('#category').value = 'Aksesorë'; $('#sku').value = 'http://a.b'; submitProduct(); 'ok'`);
  check('linku nuk ruhet si kod', await run(`!products.some(p => p.sku.startsWith('http')) && $('#product-dialog').open`));
  await run(`$('#product-dialog').close(); showView('sale'); 'ok'`); await wait(150);
  await run(`$('#barcode-input').focus(); 'ok'`);
  await typeInto('https://hoco.com/x'); await typeInto('P-12');
  check('ne arke: QR nuk shton gje, barcode-i pas tij po', await run(`cart.length === 1 && cart[0].id === bySku('P-12').id && $('#barcode-input').value === ''`), await run(`cart`));
  const handType = async text => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await wait(90); } await wait(200); };
  await run(`$('.cart-price-input').focus(); $('.cart-price-input').select(); 'ok'`);
  await handType('450');
  check('cmimi me dore ne arke shkruhet normalisht', await run(`cartTotal()`) === 450, await run(`cart`));
  await typeInto('6931474700001');
  check('barcode-i te cmimi i arkes nuk e ndryshon', await run(`cartTotal() === 450 && $('.cart-price-input').value === '450' && $('#toast').textContent.includes('nuk u mor')`), await run(`$('.cart-price-input').value`));
  for (const [name, open, close] of [['e produktit', 'openProduct()', "$('#product-dialog').close()"], ['e pyetjes', "ask('x'), 0", "$('#ask-no').click()"]]) {
    await run(`cart = []; renderCart(); showView('sale'); 'ok'`); await wait(120);
    await run(`${open}; 'ok'`); await wait(120);
    await run(`${close}; 'ok'`); await wait(120);
    await typeInto('P-12');
    check('pas mbylljes se dritares ' + name + ' skanimi punon pa klikuar', await run(`cart.length === 1`));
  }
  await run(`openProduct(bySku('P-12')); $('#salePrice').focus(); $('#salePrice').select(); 'ok'`); await wait(120);
  await run(`$('#salePrice').focus(); $('#salePrice').select(); 'ok'`);
  await handType('125000');
  check('cmimi 125000 me dore pranohet', await run(`$('#salePrice').value`) === '125000');
  await typeInto('6931474700001');
  check('barcode-i te formulari nuk prek cmimin dhe Enter-i nuk e ruan', await run(`$('#salePrice').value === '125000' && $('#product-dialog').open`), await run(`$('#salePrice').value`));
  await run(`$('#salePrice').focus(); $('#salePrice').select(); 'ok'`);
  for (const ch of '693147470') { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await wait(70); }
  await wait(250);
  check('edhe lexuesi i ngadalshem kapet nga gjatesia', await run(`Number($('#salePrice').value) < 1e7`), await run(`$('#salePrice').value`));
  await run(`$('#name').focus(); $('#name').select(); 'ok'`); await handType('Xham i ri'); await typeInto('6931474700001');
  check('te emri mbetet emri', await run(`$('#name').value`) === 'Xham i ri', await run(`$('#name').value`));
  await run(`$('#product-dialog').close(); cart = []; renderCart(); 'ok'`);

  console.log('\n== K. Kategorite dhe menuja ==');
  check('Kategorite jane te parat ne menu', await run(`document.querySelector('nav .nav-item').id === 'nav-categories'`));
  await run(`applyRole(); 'ok'`);
  check('grupi i menuse nis i mbyllur dhe hapet me klikim', await run(`(() => { const ids = ['nav-stock-history','nav-reports','nav-history','nav-import','nav-export'], shown = () => ids.filter(id => $('#' + id).offsetParent !== null).length;
    const before = shown(); $('#nav-data').click(); const after = shown(); $('#nav-data').click(); return before === 0 && after === 5 && shown() === 0; })()`));
  await run(`showView('reports'); 'ok'`);
  check('kur hapet nje raport, grupi hapet vete', await run(`$('#nav-reports').offsetParent !== null && $('#nav-reports').classList.contains('active')`));
  if (process.env.SHOT) { win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.grupi.png', (await win.webContents.capturePage()).toPNG()); }
  const click = (what, name) => run(`(() => { const i = categories.findIndex(c => c.name === ${JSON.stringify(name)}); $('#category-list [data-' + '${what}' + '-category="' + i + '"]').click(); return i; })()`);
  const writeName = name => run(`$('#category-name').value = ${JSON.stringify(name)}; $('#category-form').requestSubmit(); $('#toast').textContent`);
  const names = () => run(`categories.map(c => c.name).join('|')`);
  await run(`$('#nav-categories').click(); 'ok'`);
  check('Kategorite listohen te gjitha, edhe ato te importit', await run(`!$('#categories-view').hidden && $('#category-list').children.length === categories.length && $('#category-list').textContent.includes('Karikues') && $('#category-list').textContent.includes('Servis')`));
  await run(`$('#add-category').click(); 'ok'`); await writeName('  Ora <b>x</b> ');
  await run(`$('#add-category').click(); 'ok'`);
  check('e njejta kategori nuk shtohet dy here', (await writeName('AKSESORË')).includes('ekziston'));
  await run(`$('.close-category').click(); 'ok'`);
  await click('edit', 'Ora <b>x</b>'); await writeName('Ora');
  check('shtohet, editohet dhe ruhet', (await names()).endsWith('Ora') && await run(`JSON.parse(localStorage.getItem(CATEGORIES_KEY)).length === categories.length && !$('#category-list b')`), await names());
  if (process.env.SHOT) { await wait(400); fs.writeFileSync(process.env.SHOT + '.kategori.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`openProduct(); $('#name').value = 'Ore smart'; $('#sku').value = 'ORA-1'; $('#category').value = 'Ora'; $('#category').onchange(); $('#quantity').value = 2; $('#salePrice').value = 3000; submitProduct(); showView('categories'); 'ok'`);
  check('kategoria e re perdoret te produkti', await run(`bySku('ORA-1').category`) === 'Ora');
  await click('edit', 'Servis'); await writeName('Riparime'); await click('edit', 'Goma'); await writeName('Pneumatikë');
  check('emri i ri kalon te produktet dhe servisi mbetet pa stok', await run(`bySku('SRV-1').category === 'Riparime' && isService(bySku('SRV-1')) && hasStock(bySku('SRV-1'))`));
  await run(`openProduct(); $('#category').value = 'Pneumatikë'; $('#category').onchange(); 'ok'`);
  check('gomat e riemertuara mbajne permasen', await run(`$('#spec-size').offsetParent !== null && bySku('GOM-1').category === 'Pneumatikë'`));
  await run(`$('#product-dialog').close(); 'ok'`);
  const before = await run(`products.length`), moving = await run(`products.filter(p => p.category === 'Karikues').length`);
  await click('delete', 'Karikues'); await wait(100);
  check('kategoria me produkte pyet ku te kalojne, jo te sherbimet', moving > 0 && await run(`$('#category-move-dialog').open && ![...$('#category-move-to').options].some(o => ['Riparime','Gomisteri','Karikues'].includes(o.value))`));
  await run(`$('#category-move-form').requestSubmit(); 'ok'`);
  check('pa zgjedhur nuk fshihet', (await names()).includes('Karikues'));
  await run(`$('#category-move-to').value = 'Aksesorë'; $('#category-move-form').requestSubmit(); 'ok'`);
  check('produktet kalojne, asnje nuk humbet', !(await names()).includes('Karikues') && await run(`products.length === ${before} && !products.some(p => p.category === 'Karikues')`));
  await click('delete', 'Filtra'); await wait(100); await run(`$('#ask-yes').click(); 'ok'`); await wait(100);
  check('kategoria bosh e programit fshihet dhe nuk kthehet', !(await names()).includes('Filtra') && await run(`(renderInventory(), !readCategories(JSON.parse(localStorage.getItem(CATEGORIES_KEY))).some(c => c.name.includes('Filtra')))`));
  check('backup-i mban emrin dhe llojin', await run(`buildBackup().data.categories.some(c => c.name === 'Riparime' && c.kind === 'service')`));
  check('kategorite e versionit 2.1.0 merren', await run(`readCategories(null, ['Kufje']).length === 7`));
  await run(`currentUser = { username:'ardit', role:'seller', name:'Ardit' }; applyRole(); addToCart(bySku('ORA-1')); 'ok'`);
  check('punetori: pa Kategorite, me Historikun direkt, cmim dhe koment', await run(`$('#nav-categories').hidden && $('.cart-price-input').offsetParent !== null && !$('.cart-price-input').disabled && $('#nav-data').hidden && $('#nav-history').offsetParent !== null && $('#nav-reports').offsetParent === null && $('#sale-comment').offsetParent !== null`));
  await run(`cart = []; currentUser = { username:'admin', role:'admin', name:'Administrator' }; applyRole(); 'ok'`);

  console.log('\n== H. Fillimi nga e para ==');
  await run(`window.__files = []; downloadFile = (n, c) => window.__files.push([n, c]); currentUser = { username:'ardit', role:'seller', name:'Ardit' }; 'ok'`);
  const total = await run(`products.length`);
  await run(`clearTestData(); 'ok'`); await wait(100);
  check('punetori nuk i fshin dot', await run(`products.length === ${total} && !$('#ask-dialog').open`));
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; openBackup(); $('#clear-products').click(); 'ok'`); await wait(150);
  check('backup-i merret para pyetjes', await run(`window.__files.length === 1 && JSON.parse(window.__files[0][1]).data.products.length === ${total} && $('#ask-dialog').open`));
  if (process.env.SHOT) { win.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.pyetja.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`$('#ask-no').click(); 'ok'`); await wait(100);
  check('Jo nuk fshin asgje', await run(`products.length`) === total);
  if (process.env.SHOT) { await wait(300); fs.writeFileSync(process.env.SHOT + '.fshirja.png', (await win.webContents.capturePage()).toPNG()); }
  const bills = await run(`sales.length`);
  await run(`$('#clear-products').click(); 'ok'`); await wait(150); await run(`$('#ask-yes').click(); 'ok'`); await wait(150);
  check('produktet fshihen, shitjet mbeten, edhe pas rihapjes', await run(`products.length === 0 && loadProducts().length === 0 && sales.length === ${bills} && !$('#empty-state').hidden`));
  await run(`counters['FT-' + new Date().getFullYear()] = 7; 'ok'`);
  const series = await run(`JSON.stringify(counters)`);
  await run(`sales.push({ id: 'FT-9', date: new Date().toISOString(), status: 'active', fiscal: true, fiscalStatus: 'sent', total: 1, items: [] }); openBackup(); $('#clear-sales').checked = true; $('#clear-products').click(); 'ok'`); await wait(150);
  await run(`$('#ask-yes').click(); 'ok'`); await wait(150);
  check('me kutine fshihen shitjet, por jo fatura e pos.al as numerimi', await run(`sales.length === 1 && sales[0].id === 'FT-9' && movements.length === 0`));
  check('KP nis nga 1, FT vazhdon', await run(`(() => { const y = new Date().getFullYear(), old = JSON.parse(${JSON.stringify(series)}); return !counters['KP-' + y] && !!old['KP-' + y] && counters['FT-' + y] === 7; })()`), await run(`counters`));
  await add('I pari', 'NEW-1', 900);
  check('pas fshirjes shtohet produkti i pare', await run(`products.length === 1 && bySku('NEW-1').quantity === 10`));

  console.log('\n== J. Pyetja e versionit perfundimtar (.exe) ==');
  {
    const exe = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, sandbox: true, partition: 'fresh', preload: path.join(__dirname, '..', 'preload.js') } });
    const xrun = js => exe.webContents.executeJavaScript(js, true);
    const open = async () => { await exe.loadFile(path.join(__dirname, '..', 'index.html')); await xrun(`downloadFile = () => { window.__saved = (window.__saved || 0) + 1; }; 'ok'`); };
    const enter = async () => { await xrun(`(async () => { ADMIN.credential = await makeCredential('Prova12345', null, 1000); saveAdmin(); return login('admin', 'Prova12345'); })()`); await wait(200); };
    const fits = () => xrun(`$('#logout').getBoundingClientRect().bottom <= innerHeight && !$('#check-update').hidden`);
    const title = () => xrun(`$('#ask-dialog').open && $('#ask-title').textContent`);
    await open(); await enter();
    await xrun(require('./mostra.js')); await xrun(`logout(); 'ok'`); await enter();
    check('te .exe menuja e plote dhe "Dil" duken pa levizur', await fits());
    check('nisja bosh nuk pyet as me vone', await title() === false);
    await xrun(`localStorage.removeItem(FRESH_KEY); users = [{ username: 'ardit', name: 'Ardit', role: 'seller', active: true }]; saveUsers(); sales = [{ id: 'KP-1', date: new Date().toISOString(), status: 'active', fiscal: false, total: 1, items: [] }]; saveSales(); logout(); 'ok'`);
    await enter();
    check('administratori pyetet pas perditesimit, asgje e fshire', await title() === 'Ta nisim nga zero?' && await xrun(`products.length`) === 4);
    if (process.env.SHOT) { exe.showInactive(); await wait(400); fs.writeFileSync(process.env.SHOT + '.zero.png', (await exe.webContents.capturePage()).toPNG()); }
    await xrun(`$('#ask-no').click(); 'ok'`); await wait(100);
    await xrun(`logout(); 'ok'`); await enter();
    check('"Jo" i mban dhe nuk pyet me', await title() === false && await xrun(`products.length`) === 4);
    await xrun(`localStorage.removeItem(FRESH_KEY); logout(); 'ok'`); await enter();
    await xrun(`$('#ask-yes').click(); 'ok'`); await wait(200);
    const second = await title();
    await xrun(`$('#ask-yes').click(); 'ok'`); await wait(200);
    check('"Po" merr backup, konfirmon dhe e nis nga zero; shitesit mbeten', second === 'T\'i fshijmë të gjitha produktet?' && await xrun(`window.__saved === 1 && !products.length && !sales.length && !movements.length && users.length === 1 && adminHasPassword()`), second);
    exe.destroy();
  }

  console.log('\n== G. pos.al: pa rrezik fature te dyfishte ==');
  const fisc = await run(`(async () => {
    const real = window.fetch, saved = Fiscal.getConfig(); let calls = [], reply;
    window.fetch = async (url, init) => { calls.push({ method: init.method, body: init.body }); return new Response(JSON.stringify(reply[1]), { status: reply[0] }); };
    Fiscal.setConfig({ enabled: true, url: Fiscal.POSAL_ENDPOINT, token: 't', shopId: 's' });
    const sale = { id: 'FT-1', total: 1000, fiscalSentAt: 'x', items: [{ name: 'Kellef', qty: 1, price: 1000, commission: 10 }] };
    const out = {};
    for (const [key, r] of [['limit', [429, { status: 'ERROR' }]], ['shop', [400, { status: 'ERROR', code: 'INSTANCE_NAME_REQUIRED', message: 'x' }]]]) {
      reply = r; calls = []; const res = await Fiscal.fiscalize(sale, {}); out[key] = { posts: calls.filter(c => c.method === 'POST').length, message: res.message };
    }
    reply = [201, { fisc: { iic: 'a', fic: 'b', totPrice: 1000 } }]; calls = [];
    const res = await Fiscal.fiscalize({ ...sale, fiscalSentAt: undefined }, {}); out.sent = { ok: res.ok, body: calls[0].body };
    window.fetch = real; Fiscal.setConfig(saved); return out; })()`);
  check('kontrolli i kufizuar (429) nuk e ridergon faturen', fisc.limit.posts === 0, fisc.limit);
  check('ID e panjohur: mesazh i qarte, pa ridergim', fisc.shop.posts === 0 && fisc.shop.message.includes('ID e dyqanit nuk njihet'), fisc.shop);
  check('perqindja nuk dergohet te pos.al dhe cmimi mbetet i plote', fisc.sent.ok && !fisc.sent.body.includes('commission') && fisc.sent.body.includes('"totalWithTax":1000'), fisc.sent);

  if (process.env.SHOT) {
    await run(`showView('inventory'); $('#nav-products').click(); $('#add-product').click(); $('#sku-generate').click(); 'ok'`);
    win.showInactive(); await wait(500);
    fs.writeFileSync(process.env.SHOT, (await win.webContents.capturePage()).toPNG());
  }
  console.log(fails === 0 ? '\n==== TE GJITHA TESTET KALUAN ====' : `\n==== ${fails} TESTE DESHTUAN ====`);
  app.exit(fails === 0 ? 0 : 1);
}).catch(err => { console.error('GABIM NE TEST:', err); app.exit(2); });

process.on('exit', () => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows e mban ende hapur */ } });
