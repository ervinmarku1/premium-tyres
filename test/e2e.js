const { app, BrowserWindow } = require('electron');
const path = require('path');
const http = require('http');
const APP = require('path').join(__dirname, '..', 'index.html');

/* PART=A|B|C nis vetem nje te trete te testeve, me memorien e vet te perkohshme,
   qe te tria te ecin njekohesisht (test/run.js). Pa PART niset gjithcka radhazi. */
const PART = process.env.PART || '';
const part = name => !PART || PART === name;
if (PART) app.setPath('userData', process.env.TEST_DATA);

let fails = 0;
const PW = 'TestAdmin123!';      // vendoset ne konfigurimin fillestar
const PW2 = 'Durres2027!';       // pas ndryshimit
const wait = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, extra) {
  if (ok) console.log('  PASS  ' + name);
  else { fails++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900,
    webPreferences: { contextIsolation: true, sandbox: false } });
  const run = js => win.webContents.executeJavaScript(js, true);

  const load = async () => {
    await win.loadFile(APP);
    await run(`window.__printed = 0; window.__dialogAtPrint = [];
               window.print = () => { window.__printed++;
                 window.__dialogAtPrint.push(!!document.querySelector('#confirm-sale-dialog').open); };
               /* confirm()/alert() native e prishin shkrimin ne .exe: numerohen, duhet te mbeten 0 */
               window.__native = window.__native || [];
               window.confirm = m => { window.__native.push(String(m)); return true; };
               window.alert = m => { window.__native.push(String(m)); }; 'ok'`);
    await run(require('./mostra.js'));
    await run(`BUSINESS.nipt = 'L00000001T'; 'ok'`);
  };

  if (part('A')) {
  console.log('\n== 0. Perditesimi automatik: preload.js dhe butoni ==');
  {
    /* E njejta ure si te .exe: preload.js i vertete, ne sandbox. Pergjigjet e
       procesit kryesor jane te rreme, qe testi te mos shkarkoje asgje. */
    const { ipcMain } = require('electron');
    let installs = 0, checkState = { state: 'latest' };
    ipcMain.handle('update-check', () => checkState);
    ipcMain.handle('update-status', () => ({ current: '1.2.0', ready: null, releases: 'https://example.test/releases' }));
    ipcMain.handle('update-install', () => { installs++; return true; });
    const uwin = new BrowserWindow({ show: false, width: 1440, height: 900,
      webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, '..', 'preload.js') } });
    const urun = js => uwin.webContents.executeJavaScript(js, true);
    await uwin.loadFile(APP);
    await urun(`window.__nativeU = 0; window.confirm = () => { window.__nativeU++; return true; };
                window.alert = () => { window.__nativeU++; }; 'ok'`);
    await wait(300);
    check('faqja sheh vetem uren e perditesimit, jo Node', await urun(
      `typeof window.autoservisUpdate === 'object' && typeof require === 'undefined' && typeof process === 'undefined'`));
    check('versioni i programit shfaqet te menuja', await urun(`!$('#app-version').hidden && $('#app-version').textContent`) === 'Versioni 1.2.0');
    await urun(`$('#login-screen').hidden = true; $('#app-shell').hidden = false; 'ok'`);
    const manual = async state => { checkState = state; await urun(`$('#check-update').click(); 'ok'`); await wait(150); return urun(`$('#toast').textContent`); };
    check('"Kontrollo per perditesim" duket', await urun(`!$('#check-update').hidden`));
    check('kontrolli me dore: versioni me i ri', (await manual({ state: 'latest' })) === 'Ke versionin më të ri');
    check('para .exe-se butoni e thote qarte', (await manual({ state: 'off' })).includes('(.exe)') && await urun(`!$('#check-update').hidden && !$('#check-update').disabled`));
    check('kontrolli me dore: po shkarkohet', (await manual({ state: 'downloading', version: '1.2.1' })).includes('U gjet versioni 1.2.1') && await urun(`$('#check-update').disabled && $('#check-update').textContent.includes('Po shkarkohet 1.2.1')`));
    uwin.webContents.send('update-progress', { percent: 42 }); await wait(100);
    check('perqindja e shkarkimit duket', await urun(`$('#check-update').textContent.includes('1.2.1… 42%')`));
    await urun(`window.__opened = []; window.open = url => { window.__opened.push(url); }; 'ok'`);
    uwin.webContents.send('update-error'); await wait(150);
    check('shkarkimi i deshtuar e liron butonin', await urun(`!$('#check-update').disabled && $('#ask-dialog').open && $('#ask-title').textContent.includes('1.2.1 nuk u shkarkua')`));
    await urun(`$('#ask-yes').click(); 'ok'`); await wait(100);
    check('shkarkimi nga shfletuesi hap instaluesin e sakte', await urun(`__opened.length === 1 && __opened[0].endsWith('example.test/releases/download/v1.2.1/Premium-Tyres-Center-Setup-1.2.1.exe') && !$('#ask-dialog').open`));
    check('kontrolli me dore: pa internet', (await manual({ state: 'error' })).includes('Kontrolli dështoi') && await urun(`!$('#check-update').disabled`));
    check('pa version te ri butoni nuk duket', await urun(`$('#update-app').hidden`) === true);
    uwin.webContents.send('update-ready', { version: '1.2.1' });
    await wait(200);
    const ub = await urun(`({ hidden: $('#update-app').hidden, text: $('#update-app').textContent, toast: $('#toast').textContent })`);
    check('kur shkarkohet versioni i ri del butoni me numrin e tij', !ub.hidden && ub.text === 'Përditëso në versionin 1.2.1', ub);
    check('dhe njoftimi i shkurter', ub.toast === 'Versioni 1.2.1 u shkarkua', ub);
    check('shkarkimi ne sfond nuk hap pyetje vete', await urun(`!$('#ask-dialog').open`));
    await manual({ state: 'ready', version: '1.2.1' });
    const readyAsk = await urun(`$('#ask-dialog').open && $('#ask-text').textContent`);
    await urun(`$('#ask-no').click(); $('#update-app').hidden = true; 'ok'`); await wait(100);
    await manual({ state: 'downloading', version: '1.2.1' });
    uwin.webContents.send('update-ready', { version: '1.2.1' }); await wait(200);
    check('pas "Kontrollo" pyetja hapet vete sapo shkarkohet, pa instaluar pa leje', installs === 0
      && await urun(`$('#ask-dialog').open && $('#ask-text').textContent.includes('1.2.1') && !$('#check-update').disabled`));
    await urun(`$('#ask-no').click(); 'ok'`); await wait(100);
    check('"Kontrollo" rri edhe kur versioni eshte gati dhe hap pyetjen', String(readyAsk).includes('1.2.1')
      && await urun(`$('#check-update').offsetParent !== null && $('#update-app').offsetParent !== null`), readyAsk);
    uwin.setSize(920, 800); await wait(300);
    check('"Kontrollo" duket edhe ne dritare te ngushte', await urun(`(() => { $('#login-screen').hidden = true; $('#app-shell').hidden = false;
      const b = $('#check-update').getBoundingClientRect(); return innerWidth < 1050 && b.width > 20 && b.height > 15 && b.top > 0 && b.bottom < 300; })()`));
    if (process.env.SHOT) { uwin.showInactive(); await wait(400); require('fs').writeFileSync(process.env.SHOT + '.menu.png', (await uwin.webContents.capturePage()).toPNG()); }
    uwin.setSize(1440, 900); await wait(300);
    if (process.env.SHOT) require('fs').writeFileSync(process.env.SHOT + '.wide.png', (await uwin.webContents.capturePage()).toPNG());
    await urun(`$('#update-app').click(); 'ok'`);
    await wait(150);
    const ua = await urun(`({ open: $('#ask-dialog').open, focus: document.activeElement && document.activeElement.id,
                              yes: $('#ask-yes').textContent, no: $('#ask-no').textContent, text: $('#ask-text').textContent })`);
    check('butoni pyet me dialogun e programit, "Më vonë" i paracaktuar', ua.open && ua.focus === 'ask-no'
      && ua.yes === 'Përditëso' && ua.no === 'Më vonë' && ua.text.includes('1.2.1'), ua);
    await urun(`$('#ask-no').click(); 'ok'`);
    await wait(150);
    check('"Më vonë" nuk instalon', installs === 0, installs);
    await urun(`$('#update-app').click(); 'ok'`);
    await wait(150);
    await urun(`$('#ask-yes').click(); 'ok'`);
    await wait(300);
    check('"Përditëso" e nis instalimin nje here', installs === 1, installs);
    check('asnje confirm()/alert() native te perditesimi', await urun(`window.__nativeU`) === 0);
    uwin.destroy();
    ipcMain.removeHandler('update-check'); ipcMain.removeHandler('update-status'); ipcMain.removeHandler('update-install');
    await load();
    check('ne shfletues (pa .exe) nuk ka buton as version', await run(
      `$('#update-app').hidden && $('#check-update').hidden && $('#app-version').hidden && typeof window.autoservisUpdate === 'undefined'`));
  }

  await load();
  // nisje e paster
  await run(`localStorage.clear(); sessionStorage.clear(); 'ok'`);
  await load();

  console.log('\n== 1. Nisja e pare: konfigurimi i fjalekalimit ==');
  check('faqja ngarkohet pa gabime', await run(`typeof crypto.randomUUID === 'function'`));
  check('fiscal.js u ngarkua', await run(`typeof window.Fiscal === 'object'`));
  check('crypto.subtle i disponueshem', await run(`!!(window.crypto && crypto.subtle)`));
  check('ekrani i konfigurimit shfaqet, hyrja fshehur', await run(
    `$('#setup-card').hidden === false && $('#login-card').hidden === true`));
  check('nuk ka fjalekalim admini te ruajtur', await run(`localStorage.getItem('autoservis-admin-v1') === null`));
  // hyrja me fjalekalimin e vjeter te kodit duhet te deshtoje
  check('fjalekalimi i vjeter nga kodi NUK punon me', await run(`login('admin','Tirane2026!')`) === false);

  await run(`$('#setup-password').value=${JSON.stringify(PW)}; $('#setup-confirm').value=${JSON.stringify(PW)};
             $('#setup-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1500);
  check('pas konfigurimit hyn direkt si admin', await run(`!$('#app-shell').hidden && $('#login-screen').hidden`));
  const adminRecord = await run(`JSON.parse(localStorage.getItem('autoservis-admin-v1'))`);
  check('ruhet hash PBKDF2, pa tekst te hapur', !!(adminRecord && adminRecord.credential
    && adminRecord.credential.algo === 'PBKDF2-SHA256' && adminRecord.credential.hash.length === 64
    && adminRecord.credential.salt.length === 32 && adminRecord.credential.iterations >= 200000
    && adminRecord.credential.password === undefined && adminRecord.password === undefined), adminRecord);
  check('fjalekalimi nuk shfaqet asgjekund ne localStorage', await run(
    `!JSON.stringify(localStorage).includes(${JSON.stringify(PW)})`));

  console.log('\n== 2. Rregullimi 1: dialogjet qe ishin te vdekur ==');
  check('#detail-print ka handler', await run(`typeof $('#detail-print').onclick === 'function'`));
  check('#admin-password-form ka handler', await run(`typeof $('#admin-password-form').onsubmit === 'function'`));
  check('#seller-password-form ka handler', await run(`typeof $('#seller-password-form').onsubmit === 'function'`));
  check('#admin-auth-form ka handler', await run(`typeof $('#admin-auth-form').onsubmit === 'function'`));
  check('butonat .close-detail/.close-auth te lidhur', await run(
    `[...document.querySelectorAll('.close-detail,.close-auth,.close-admin-password,.close-seller-password')]
       .every(b => typeof b.onclick === 'function')`));
  // ndryshimi real i password-it te adminit
  const hashBefore = await run(`JSON.parse(localStorage.getItem('autoservis-admin-v1')).credential.hash`);
  await run(`$('#change-admin-password').click();
             $('#current-admin-password').value=${JSON.stringify(PW)};
             $('#new-admin-password').value=${JSON.stringify(PW2)};
             $('#confirm-admin-password').value=${JSON.stringify(PW2)};
             $('#admin-password-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1500);
  check('password-i i adminit ndryshoi vertet', await run(
    `JSON.parse(localStorage.getItem('autoservis-admin-v1')).credential.hash`) !== hashBefore);
  check('faqja NUK u rifreskua (dialogu u mbyll)', await run(`!$('#admin-password-dialog').open`));
  check('fjalekalimi i vjeter nuk punon me', await run(`login('admin', ${JSON.stringify(PW)})`) === false);
  check('fjalekalimi i ri punon', await run(`login('admin', ${JSON.stringify(PW2)})`) === true);
  await run(`$('#change-admin-password').click();
             $('#current-admin-password').value='gabim';
             $('#new-admin-password').value='Something123';
             $('#confirm-admin-password').value='Something123';
             $('#admin-password-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1200);
  check('password i gabuar refuzohet me mesazh', await run(
    `$('#admin-password-error').textContent.includes('gabuar') && $('#admin-password-dialog').open`),
    await run(`$('#admin-password-error').textContent`));
  await run(`$('#admin-password-dialog').close(); 'ok'`);

  console.log('\n== 3. Shitje PA fiskalizim ==');
  const stockBefore = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  await run(`showView('sale'); $('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  check('produkti u shtua ne shporte', await run(`$('#cart-count').textContent !== '0'`));
  check('dy butonat jane aktiv', await run(
    `!$('#complete-sale-fiscal').disabled && !$('#complete-sale-plain').disabled`));
  const colors = await run(`(() => { const f = getComputedStyle($('#complete-sale-fiscal')), p = getComputedStyle($('#complete-sale-plain'));
    return { fiscal: f.backgroundColor, plain: p.backgroundColor,
             fiscalText: $('#complete-sale-fiscal').textContent.trim(), plainText: $('#complete-sale-plain').textContent.trim(),
             fiscalLabel: $('#complete-sale-fiscal').getAttribute('aria-label'),
             plainLabel: $('#complete-sale-plain').getAttribute('aria-label') }; })()`);
  check('butoni ME fiskalizim eshte blu', colors.fiscal === 'rgb(21, 87, 214)', colors.fiscal);
  check('butoni PA fiskalizim eshte jeshil i mbyllur', colors.plain === 'rgb(15, 92, 63)', colors.plain);
  check('butonat nuk kane pershkrim te shkruar', colors.fiscalText === '' && colors.plainText === '', colors);
  check('lloji mbetet i lexueshem per lexuesit e ekranit', /ME fiskalizim/.test(colors.fiscalLabel)
    && /PA fiskalizim/.test(colors.plainLabel), colors);
  await run(`$('#complete-sale-plain').click(); 'ok'`);
  await wait(250);
  check('dialogu i konfirmimit u hap para shitjes', await run(`$('#confirm-sale-dialog').open`));
  check('asnje shitje nuk u regjistrua para konfirmimit', await run(
    `JSON.parse(localStorage.getItem('autoservis-sales-v1') || '[]').length === 0`),
    await run(`localStorage.getItem('autoservis-sales-v1')`));
  check('dialogu thote PA FISKALIZIM', await run(
    `$('#confirm-sale-kind').textContent.includes('PA FISKALIZIM')`), await run(`$('#confirm-sale-kind').textContent`));
  check('totali/pagesa/kusuri jane ne dialog', await run(
    `$('#confirm-sale-total').textContent.includes('Lek') && $('#confirm-sale-items').children.length === 1`));
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(700);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  const plain = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('numri i fatures = KP-' + new Date().getFullYear() + '-00001',
    plain.id === 'KP-' + new Date().getFullYear() + '-00001', plain.id);
  check('shitja shenohet fiscal:false', plain.fiscal === false, plain.fiscal);
  const stockAfter = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  check('inventari zbriti (' + stockBefore + ' -> ' + stockAfter + ')', stockAfter === stockBefore - 1);
  check('u regjistrua levizje stoku tipi sale', await run(
    `JSON.parse(localStorage.getItem('autoservis-stock-movements-v1')).at(-1).type === 'sale'`));
  check('fatura u shtyp', await run(`window.__printed`) === 1, await run(`window.__printed`));
  check('fatura u shfaq ne ekran para printimit', await run(`window.__receiptShown`));
  check('titulli i fatures = FATURE SHITJE', await run(`$('#receipt-type').textContent`) === 'FATURË SHITJE',
    await run(`$('#receipt-type').textContent`));
  check('koka mban emrin dhe NIPT-in e biznesit', await run(
    `$('#rc-name').textContent.length > 0 && $('#rc-nipt').textContent === 'L00000001T'`),
    await run(`$('#rc-name').textContent + ' / ' + $('#rc-nipt').textContent`));
  check('menyra e pageses shkruhet si te programi fiskal', await run(
    `$('#rc-invoice-kind').textContent === 'Me para në dorë'
       && $('#rc-payment-kind').textContent === 'Kartëmonedha dhe monedha'`),
    await run(`$('#rc-invoice-kind').textContent + ' | ' + $('#rc-payment-kind').textContent`));
  check('kolonat e TVSH-se dalin ne fature', await run(
    `$('#receipt-items').textContent.includes('Copë') && $('.rc-cols').textContent.includes('Vlera pa TVSH')`),
    await run(`$('#receipt-items').textContent`));
  check('totali shkruhet me monedhen ALL', await run(`$('#receipt-total').textContent.endsWith(' ALL')`),
    await run(`$('#receipt-total').textContent`));
  check('pa fiskalizim nuk ka TCR as kod operatori', await run(`$('#rc-codes').textContent.trim() === ''`),
    await run(`$('#rc-codes').textContent`));
  check('blloku i API-se fshehur, trupi vendor i dukshem', await run(
    `$('#receipt-raw').hidden === true && $('#receipt-local').hidden === false`));
  const plainQr = await run(`({ svg: !!$('#rc-qr svg.receipt-qr path'), caption: $('#rc-qr small') ? $('#rc-qr small').textContent : '',
    text: $('#rc-qr').dataset.text, link: $('#rc-qr').dataset.link, foot: !$('#rc-foot').hidden, verify: $('#receipt-verify').hidden })`);
  check('fatura pa fiskalizim ka QR, pa asnje shkrim poshte', plainQr.svg && plainQr.foot
    && plainQr.caption === '', plainQr);
  check('QR-ja pa fiskalizim mban numrin KP, jo linkun e tatimeve', plainQr.text.includes(plain.id)
    && plainQr.text.includes('pa fiskalizim') && !plainQr.text.includes('tatime') && plainQr.link === ''
    && plainQr.verify === true, plainQr);

  console.log('\n== 4. Shitje ME fiskalizim, pa program te lidhur ==');
  await run(`$('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(250);
  check('dialogu thote ME FISKALIZIM', await run(
    `$('#confirm-sale-dialog').open && $('#confirm-sale-kind').textContent.includes('ME FISKALIZIM')`));
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(1000);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  check('hapi i fiskalizimit u shenua si paralajmerim', await run(
    `[...document.querySelectorAll('#confirm-sale-steps .step')].some(s => s.className.includes('warn'))`), await run(`[...document.querySelectorAll('#confirm-sale-steps .step')].map(s=>s.className+'|'+s.textContent).join(' // ')`));
  check('dialogu u mbyll pas printimit', await run(`!$('#confirm-sale-dialog').open`));
  const pend = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('seri e ndare: FT-' + new Date().getFullYear() + '-00001',
    pend.id === 'FT-' + new Date().getFullYear() + '-00001', pend.id);
  check('statusi = not-configured', pend.fiscalStatus === 'not-configured', pend.fiscalStatus);
  const stock2 = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  check('inventari zbriti PERSERI edhe pa fiskalizim (' + stockAfter + ' -> ' + stock2 + ')', stock2 === stockAfter - 1);
  check('fatura u shtyp si kopje ne pritje', await run(`window.__printed`) === 2, await run(`window.__printed`));
  check('shenim per fiskalizim ne pritje ne fature', await run(
    `$('#receipt-comment').textContent.includes('nuk është fiskalizuar')`));
  check('butonat u ri-aktivizuan', await run(
    `!$('#complete-sale-fiscal').dataset.busy && $('#complete-sale-fiscal').getAttribute('aria-label').includes('fiskalizim')`));

  console.log('\n== 5. Shitje ME fiskalizim, me API qe kthen faturen ==');
  await run(`window.Fiscal.setConfig({ enabled:true, url:'http://127.0.0.1:9/api', businessUnit:'bu01', operatorCode:'op01' });
             window.__sent = null;
             window.fetch = async (url, init) => { window.__sent = JSON.parse(init.body);
               return { ok:true, status:200, text: async () => JSON.stringify({
                 receipt: 'FATURE TATIMORE\\nAuto Servis\\nNIVF: abc-123\\nTOTALI 1500',
                 nivf:'abc-123', nslf:'xyz-789' }) }; };
             'ok'`);
  check('statusi nen butona tregon lidhjen', await run(
    `(updateFiscalStatusLine(), $('#fiscal-status').textContent.includes('lidhur'))`));
  await run(`$('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(250);
  check('hapat nuk nisin para konfirmimit', await run(`$('#confirm-sale-steps').hidden`));
  check('API-ja NUK u thirr para konfirmimit', await run(`window.__sent === null`));
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(1100);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  check('hapi i fiskalizimit perfundoi OK me NIVF-ne', await run(
    `[...document.querySelectorAll('#confirm-sale-steps .step')].some(s => s.className.includes('ok') && s.textContent.includes('Fatura u fiskalizua · NIVF'))`),
    await run(`[...document.querySelectorAll('#confirm-sale-steps .step')].map(s=>s.className+'|'+s.textContent).join(' // ')`));
  check('dialogu u mbyll perpara popup-it te printimit', await run(
    `window.__dialogAtPrint.length > 0 && window.__dialogAtPrint.every(open => open === false)`),
    await run(`JSON.stringify(window.__dialogAtPrint)`));
  check('nuk ka hap te panevojshem per printerin', await run(
    `![...document.querySelectorAll('#confirm-sale-steps .step')].some(s => s.textContent.includes('printeri'))`),
    await run(`[...document.querySelectorAll('#confirm-sale-steps .step')].map(s=>s.textContent).join(' // ')`));
  const sent = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('statusi = sent', sent.fiscalStatus === 'sent', sent.fiscalStatus);
  check('NIVF u ruajt', sent.fiscalData && sent.fiscalData.nivf === 'abc-123', sent.fiscalData);
  check('API mori numrin e fatures + artikujt', await run(
    `window.__sent.invoice.startsWith('FT-') && window.__sent.items.length === 1 && window.__sent.businessUnit === 'bu01'`),
    await run(`JSON.stringify(window.__sent)`));
  check('u shtyp fatura E API-se (teksti i tij)', await run(
    `$('#receipt-raw').hidden === false && $('#receipt-local').hidden === true && $('#receipt-raw').textContent.includes('NIVF: abc-123')`));
  const stock3 = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  check('inventari zbriti (' + stock2 + ' -> ' + stock3 + ')', stock3 === stock2 - 1);

  console.log('\n== 5c. API qe kthen vetem kodet fiskale, pa tekst fature ==');
  await run(`window.fetch = async () => ({ ok:true, status:200, text: async () => JSON.stringify({
               status: 0, nivf: 'kode-vetem-1', nslf: 'iic-vetem-1', link: 'https://efiskalizimi-app.tatime.gov.al/invoice-check/#/verify?x=1' }) }); 'ok'`);
  await run(`$('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(250);
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(1100);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  const codesOnly = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('pergjigja pa tekst fature NUK quhet gabim', codesOnly.fiscalStatus === 'sent', codesOnly.fiscalStatus);
  check('NIVF dhe NSLF u ruajten', codesOnly.fiscalData.nivf === 'kode-vetem-1'
    && codesOnly.fiscalData.nslf === 'iic-vetem-1', codesOnly.fiscalData);
  check('fatura perdor formen vendore, jo bllokun e API-se', await run(
    `$('#receipt-raw').hidden === true && $('#receipt-local').hidden === false`));
  check('kodet fiskale dalen ne letren e printuar', await run(
    `!$('#receipt-fiscal').hidden && $('#receipt-fiscal').textContent.includes('kode-vetem-1')
       && $('#receipt-fiscal').textContent.includes('iic-vetem-1')`),
    await run(`$('#receipt-fiscal').textContent`));
  check('linku i verifikimit shkon ne fature', await run(
    `$('#rc-qr').dataset.link.includes('tatime.gov.al')`), await run(`$('#rc-qr').dataset.link`));
  check('QR-ja vizatohet si kod i vertete, jo si tekst', await run(
    `!!$('#rc-qr svg.receipt-qr') && $('#rc-qr svg path').getAttribute('d').length > 200
       && !$('#rc-qr').textContent.includes('tatime.gov.al')`));
  check('nen QR shkruhet "Detajet e faturës"', await run(
    `$('#rc-qr').textContent.includes('Detajet e faturës')`));
  check('kodet e arkes dhe QR-ja dalin ne fund te fatures', await run(`$('#rc-foot').hidden === false`));
  check('"Më shumë" hap menune me A4 dhe verifikimin, dhe e mbyll', await run(
    `(() => { $('#receipt-more').click(); const open = !$('#receipt-menu').hidden && !$('#receipt-verify').hidden
                && $('#receipt-more').getAttribute('aria-expanded') === 'true';
              $('#receipt-more').click(); return open && $('#receipt-menu').hidden; })()`));
  check('Printo në A4 shtyp te njejten fature ne A4, 80mm kthehet pas', await run(
    `(() => { const n = window.__printed; $('#receipt-print-a4').click();
              const a4 = document.body.classList.contains('print-a4') && $('#receipt-page-size').textContent.includes('A4');
              $('#receipt-print').click();
              return a4 && window.__printed === n + 2 && !document.body.classList.contains('print-a4')
                && $('#receipt-page-size').textContent === ''; })()`));
  check('fatura pa fiskalizim nuk mban kode fiskale', await run(
    `(() => { const s = JSON.parse(localStorage.getItem('autoservis-sales-v1')).find(x => x.fiscal === false);
              fillReceipt(s); return $('#receipt-fiscal').hidden === true; })()`));

  console.log('\n== 5b. Anulimi i konfirmimit nuk shet asgje ==');
  const salesBeforeCancel = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).length`);
  const stockBeforeCancel = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  const printedBeforeCancel = await run(`window.__printed`);
  await run(`showView('sale'); $('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-plain').click(); 'ok'`);
  await wait(250);
  check('dialogu u hap', await run(`$('#confirm-sale-dialog').open`));
  await run(`$('#confirm-sale-dialog').close(); 'ok'`);
  await wait(800);
  check('asnje shitje e re pas anulimit', await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).length`) === salesBeforeCancel);
  check('stoku NUK ndryshoi pas anulimit', await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`) === stockBeforeCancel);
  check('nuk u printua asgje pas anulimit', await run(`window.__printed`) === printedBeforeCancel);
  check('shporta mbeti e paprekur', await run(`$('#cart-count').textContent !== '0'`), await run(`$('#cart-count').textContent`));
  check('butonat lirohen pas anulimit', await run(
    `!$('#complete-sale-fiscal').dataset.busy && !$('#complete-sale-plain').dataset.busy`));
  await run(`cart.length = 0; renderCart(); 'ok'`);

  console.log('\n== 6. Historiku: etiketa + ri-fiskalizim ==');
  await run(`showView('history'); 'ok'`);
  check('etiketa Fiskalizuar / Jo-fiskale / Pritet shfaqen', await run(
    `['Fiskalizuar','Jo-fiskale','Pritet fiskalizimi'].every(t => $('#history-list').innerHTML.includes(t))`),
    await run(`$('#history-list').textContent.slice(0,300)`));
  check('butoni Fiskalizo shfaqet per faturen ne pritje', await run(
    `$('#history-list').querySelectorAll('[data-fiscalize-sale]').length === 1`));
  await run(`$('#history-list').querySelector('[data-fiscalize-sale]').click(); 'ok'`);
  await new Promise(r => setTimeout(r, 800));
  check('fatura ne pritje u fiskalizua me pas', await run(
    `JSON.parse(localStorage.getItem('autoservis-sales-v1')).filter(s => s.fiscalStatus === 'sent').length === 3`),
    await run(`JSON.stringify(JSON.parse(localStorage.getItem('autoservis-sales-v1')).map(s=>[s.id,s.fiscalStatus]))`));
  check('ri-fiskalizimi NUK prodhoi shitje te re', await run(
    `JSON.parse(localStorage.getItem('autoservis-sales-v1')).length === 4`));

  console.log('\n== 7. Numrat sekuencial (rregullimi 2) ==');
  const ids = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).map(s => s.id)`);
  check('numrat unike dhe sekuencial: ' + ids.join(', '), new Set(ids).size === ids.length);
  check('numeratori u ruajt', await run(`JSON.stringify(JSON.parse(localStorage.getItem('autoservis-counters-v1')))`) !== '{}',
    await run(`localStorage.getItem('autoservis-counters-v1')`));
  // ri-printim nga historiku
  await run(`$('#history-list').querySelector('[data-sale-id]').click(); 'ok'`);
  check('detajet e fatures hapen', await run(`$('#sale-detail-dialog').open`));
  const before = await run(`window.__printed`);
  await run(`$('#detail-print').click(); 'ok'`);
  await new Promise(r => setTimeout(r, 500));
  check('ri-printimi e rihap faturen ne ekran', await run(`$('#receipt-dialog').open`));
  await run(`$('#receipt-print').click(); 'ok'`);
  check('Printo perseri punon tani', await run(`window.__printed`) > before,
    { before, after: await run(`window.__printed`) });
  await run(`$('#receipt-dialog').close(); 'ok'`);

  console.log('\n== 8. Eksportet e reja (shitjet / levizjet) ==');
  await run(`window.__csv = []; window.downloadFile = (name, content) => window.__csv.push([name, content]); 'ok'`);
  await run(`exportSalesCsv(); exportMovementsCsv(); exportCsv(); 'ok'`);
  const csv = await run(`window.__csv.map(c => c[0])`);
  check('tre skedare CSV u prodhuan: ' + csv.join(', '), csv.length === 3);
  check('CSV i shitjeve permban faturat dhe statusin fiskal', await run(
    `window.__csv[0][1].includes('FT-') && window.__csv[0][1].includes('Fiskale') && window.__csv[0][1].includes('Jo-fiskale')`),
    await run(`window.__csv[0][1].slice(0,200)`));
  check('CSV i levizjeve permban shitjet', await run(`window.__csv[1][1].includes('Shitje')`));

  console.log('\n== 9. Memoria e mbushur (QuotaExceededError) ==');
  await run(`window.__realSet = Storage.prototype.setItem;
             Storage.prototype.setItem = function () { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };
             'ok'`);
  const saved = await run(`safeSet('test-key', {a:1})`);
  check('safeSet kthen false ne vend qe te hedhe gabim', saved === false, saved);
  const fullWarn = await run(`({ open: $('#ask-dialog').open, title: $('#ask-title').textContent, text: $('#ask-text').textContent,
    noHidden: $('#ask-no').hidden, focus: document.activeElement.id, native: window.__native.length })`);
  check('perdoruesi lajmerohet me dialogun e programit, jo me alert()', fullWarn.open && fullWarn.text.includes('NUK U RUAJTEN')
    && fullWarn.noHidden && fullWarn.focus === 'ask-yes' && fullWarn.native === 0, fullWarn);
  await run(`$('#ask-yes').click(); 'ok'`);
  await wait(100);
  check('paralajmerimi mbyllet me "E kuptova"', await run(`$('#ask-dialog').open === false`));
  await run(`save(); 'ok'`);
  check('treguesi tregon NUK U RUAJT dhe DUKET', await run(
    `$('#last-saved').textContent.includes('NUK U RUAJT') && $('#last-saved').classList.contains('not-saved')
     && !$('#last-saved').hidden && getComputedStyle($('#last-saved')).display !== 'none'`),
    await run(`$('#last-saved').textContent + ' | hidden=' + $('#last-saved').hidden`));
  await run(`Storage.prototype.setItem = window.__realSet; 'ok'`);
  check('ruajtja funksionon serish pas rikthimit', await run(`safeSet('test-key', {a:1})`) === true);
  await run(`localStorage.removeItem('test-key'); 'ok'`);

  console.log('\n== 10. Backup i plote dhe rikthim ==');
  await run(`showView('inventory'); openBackup(); 'ok'`);
  check('dialogu i backup-it hapet', await run(`$('#backup-dialog').open`));
  check('info tregon numrat dhe se nuk ka backup', await run(
    `$('#backup-info').textContent.includes('fatura') && $('#backup-info').className.includes('warn')`),
    await run(`$('#backup-info').textContent`));
  await run(`$('#backup-download').click(); 'ok'`);
  check('backup-i u shkarkua me emer me datë', await run(`window.__csv.at(-1)[0].startsWith('premium-tyres-backup-')`),
    await run(`window.__csv.at(-1)[0]`));
  check('data e backup-it u ruajt', await run(`lastBackupDate() !== null`));
  check('info u bë jeshile pas backup-it', await run(`!$('#backup-info').className.includes('warn')`));

  const snapshot = await run(`JSON.stringify(buildBackup())`);
  const counts = await run(`({ p: products.length, s: sales.length, m: movements.length })`);
  check('backup-i permban produkte, fatura, levizje, numerator, admin', await run(
    `(() => { const b = buildBackup().data; return b.products.length > 0 && b.sales.length === 4 && b.movements.length > 0
       && Object.keys(b.counters).length === 2 && !!b.fiscalConfig
       && !!(b.admin.credential && b.admin.credential.hash) && b.admin.password === undefined; })()`),
    await run(`JSON.stringify(buildBackup().data.admin)`));

  // shkaterrim i qellimshem i te dhenave
  await run(`products = []; sales = []; movements = []; counters = {}; users = [];
             save(); saveSales(); saveMovements(); saveCounters(); saveUsers(); renderInventory(); 'ok'`);
  check('te dhenat u fshine plotesisht', await run(
    `JSON.parse(localStorage.getItem('autoservis-products-v2')).length === 0 && JSON.parse(localStorage.getItem('autoservis-sales-v1')).length === 0`));

  const restoreFile = `new File([${JSON.stringify(snapshot)}], 'backup.json', { type: 'application/json' })`;
  await run(`restoreBackup(${restoreFile}); 'ok'`);
  await wait(300);
  const restoreAsk = await run(`({ open: $('#ask-dialog').open, title: $('#ask-title').textContent, text: $('#ask-text').textContent,
    yes: $('#ask-yes').textContent, danger: $('#ask-yes').classList.contains('danger'), focus: document.activeElement.id })`);
  check('rikthimi pyet me dialogun e programit (jo confirm native)', restoreAsk.open && restoreAsk.title === 'Rikthim nga backup-i'
    && restoreAsk.text.includes(counts.p + ' produkte') && restoreAsk.text.includes('TË GJITHA') && restoreAsk.danger, restoreAsk);
  check('butoni i paracaktuar eshte "Jo" (Enter-i i barkodit nuk rikthen gabimisht)', restoreAsk.focus === 'ask-no', restoreAsk.focus);
  await run(`$('#ask-no').click(); 'ok'`);
  await wait(300);
  check('"Jo" nuk prek asgje', await run(`JSON.parse(localStorage.getItem('autoservis-products-v2')).length === 0`));
  await run(`restoreBackup(${restoreFile}); 'ok'`);
  await wait(300);
  await run(`$('#ask-yes').click(); 'ok'`);
  await new Promise(r => setTimeout(r, 300));
  check('asnje confirm()/alert() native deri ketu', await run(`window.__native.length === 0`), await run(`window.__native`));
  check(`produktet u rikthyen (${counts.p})`, await run(`JSON.parse(localStorage.getItem('autoservis-products-v2')).length`) === counts.p);
  check(`faturat u rikthyen (${counts.s})`, await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).length`) === counts.s);
  check(`levizjet u rikthyen (${counts.m})`, await run(`JSON.parse(localStorage.getItem('autoservis-stock-movements-v1')).length`) === counts.m);
  check('numeratori i faturave u rikthye', await run(
    `Object.keys(JSON.parse(localStorage.getItem('autoservis-counters-v1'))).length === 2`),
    await run(`localStorage.getItem('autoservis-counters-v1')`));
  check('fatura e fiskalizuar ruan NIVF-in pas rikthimit', await run(
    `JSON.parse(localStorage.getItem('autoservis-sales-v1')).some(s => s.fiscalData && s.fiscalData.nivf === 'abc-123')`));
  check('hyrja me fjalekalimin aktual punon pas rikthimit', await run(`login('admin', ${JSON.stringify('Durres2027!')})`) === true);

  await new Promise(r => setTimeout(r, 900));  // programi rifreskohet vete pas rikthimit
  check('backup i pavlefshem refuzohet pa prishur te dhenat', await (async () => {
    await run(`window.print = () => {}; window.__native = [];
               window.confirm = m => { window.__native.push(String(m)); return true; };
               window.alert = m => { window.__native.push(String(m)); }; 'ok'`);
    await run(`(() => { const file = new File(['{"hello":1}'], 'x.json', {type:'application/json'}); restoreBackup(file); return 'ok'; })()`);
    await new Promise(r => setTimeout(r, 400));
    return await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).length === ${counts.s}`);
  })());

  console.log('\n== 11. Siguria e llogarive (rregullimi 4) ==');
  await load();
  await run(`$('#login-username').value='admin'; $('#login-password').value=${JSON.stringify(PW2)};
             $('#login-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1200);
  check('hyrje si admin pas rifreskimit', await run(`!$('#app-shell').hidden`));
  // krijim shitesi: fjalekalimi duhet te ruhet si hash
  await run(`showView('sellers'); $('#add-seller').click();
             $('#seller-name').value='Ardit Hoxha'; $('#seller-username').value='ardit';
             $('#seller-password').value='Shites12345';
             $('#seller-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1500);
  const seller = await run(`JSON.parse(localStorage.getItem('autoservis-users-v1'))[0]`);
  check('shitesi ruhet me hash, pa tekst te hapur',
    !!(seller && seller.credential && seller.credential.hash && seller.password === undefined), seller);
  check('fjalekalimi i shitesit nuk gjendet ne localStorage', await run(
    `!JSON.stringify(localStorage).includes('Shites12345')`));
  check('shitesi mund te hyje', await run(`login('ardit','Shites12345')`) === true);
  check('fjalekalim i gabuar refuzohet', await run(`login('ardit','gabim123')`) === false);
  check('shitesi nuk ka akses ne inventar', await run(
    `(showView('inventory'), $('#inventory-view').hidden === true && $('#sale-view').hidden === false)`));
  // ndryshim fjalekalimi te shitesit nga admini
  await run(`login('admin', ${JSON.stringify(PW2)}); 'ok'`);
  await wait(900);
  const sellerHashBefore = await run(`JSON.parse(localStorage.getItem('autoservis-users-v1'))[0].credential.hash`);
  await run(`showView('sellers'); $('#seller-list').querySelector('[data-password-seller]').click();
             $('#new-seller-password').value='Ndryshuar999';
             $('#seller-password-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1500);
  check('admini ndryshon fjalekalimin e shitesit', await run(
    `JSON.parse(localStorage.getItem('autoservis-users-v1'))[0].credential.hash`) !== sellerHashBefore);
  check('shitesi hyn me fjalekalimin e re', await run(`login('ardit','Ndryshuar999')`) === true);

  console.log('\n== 12. Kalimi automatik i fjalekalimeve te vjetra ne hash ==');
  await run(`localStorage.setItem('autoservis-admin-v1', JSON.stringify({ password: 'Legacy12345' }));
             localStorage.setItem('autoservis-users-v1', JSON.stringify([{ username:'vjeter', password:'VjeterPass1', role:'seller', name:'Llogari e vjeter', active:true, createdAt:new Date().toISOString() }]));
             'ok'`);
  await load();
  check('nuk kerkohet konfigurim kur ka fjalekalim te vjeter', await run(`$('#setup-card').hidden === true`));
  await run(`$('#login-username').value='admin'; $('#login-password').value='Legacy12345';
             $('#login-form').dispatchEvent(new Event('submit',{cancelable:true})); 'ok'`);
  await wait(1500);
  check('hyrja me fjalekalimin e vjeter (tekst i hapur) punon', await run(`!$('#app-shell').hidden`));
  const migrated = await run(`JSON.parse(localStorage.getItem('autoservis-admin-v1'))`);
  check('fjalekalimi i adminit u kthye vete ne hash', !!(migrated && migrated.credential && migrated.credential.hash
    && migrated.password === undefined), migrated);
  check('teksti i hapur u fshi nga memoria', await run(`!JSON.stringify(localStorage).includes('Legacy12345')`));
  await run(`login('vjeter','VjeterPass1'); 'ok'`);
  await wait(1200);
  const migratedSeller = await run(`JSON.parse(localStorage.getItem('autoservis-users-v1'))[0]`);
  check('edhe shitesi i vjeter u kthye ne hash',
    !!(migratedSeller && migratedSeller.credential && migratedSeller.password === undefined), migratedSeller);

  console.log('\n== 13. Butoni i daljes ne cdo gjeresi dritareje ==');
  await run(`$('#last-saved').classList.add('not-saved'); 'ok'`);
  for (const w of [1440, 1024, 980, 900]) {
    win.setSize(w, 800);
    await wait(300);
    const r = await run(`(() => { const el = $('#logout'), b = el.getBoundingClientRect(), s = $('#last-saved');
      return { px: innerWidth, dil: el.offsetParent !== null && b.height > 0,
               warn: s.offsetParent !== null && s.getBoundingClientRect().height > 0 }; })()`);
    check(`${r.px}px: butoni 'Dil' i dukshem`, r.dil === true, r);
    check(`${r.px}px: paralajmerimi i ruajtjes i dukshem`, r.warn === true, r);
  }
  win.setSize(1440, 900);

  }

  if (part('B')) {
  if (PART) {   // pjesa niset vete: program i paster me adminin te hyre
    await load();
    await run(`localStorage.clear(); sessionStorage.clear(); 'ok'`);
    await load();
    await run(`(async () => { ADMIN.credential = await makeCredential(${JSON.stringify(PW2)}); saveAdmin(); return login('admin', ${JSON.stringify(PW2)}); })()`);
  }
  console.log('\n== 14. Konfigurimi i fiskalizimit nga vete programi ==');
  // Server lokal qe imiton programin fiskal si .exe ne te njejtin kompjuter.
  let fiscalHits = 0, lastBody = null, lastHeaders = null;
  /* pos.al i imituar sipas dokumentacionit te tyre (Postman, Integration API):
     config, invoice dhe check/order. mode: ok | offline | lost | reject. */
  const posal = { mode: 'ok', posts: 0, body: null, headers: null, configHeaders: null, store: {}, resolve: false, seq: 40 };
  const fiscOf = (orderId, total, offline) => {
    posal.seq++;
    const f = { iic: 'IIC' + posal.seq, url: 'https://efiskalizimi-app-test.tatime.gov.al/invoice-check/#/verify?iic=IIC' + posal.seq,
      shopId: 'auto-servis', orderId, operatorCode: 'op-posal', issueDateTime: '2026-12-04T10:15:00+01:00',
      tcrCode: 'tcr-posal', invNum: posal.seq + '/2026/tcr-posal', businessUnitCode: 'bu-posal', totPrice: total };
    if (offline) f.isOffline = true; else f.fic = 'fic-' + posal.seq;
    return f;
  };
  function posalRoute(req, res, body, path) {
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'GET' && path.startsWith('/integrations/config/')) {
      posal.configHeaders = req.headers;
      const own = decodeURIComponent(path.split('/').pop()) === 'auto-servis';
      return json(200, { status: 'SUCCESS', code: 'EXT_FISCAL_CONFIG_SUCCESS', message: 'Success getting einvoice.', data: { subject: {
        shopId: 'auto-servis', isVat: false, company: own ? 'Firma Prove' : 'Dyqan Tjeter', tin: own ? 'L00000001T' : 'K00000000A',
        title: 'Production', expire: '2027-09-17' } }, requestId: '' });
    }
    if (req.method === 'GET' && path.startsWith('/integrations/invoice/check/order/')) {
      const found = posal.store[decodeURIComponent(path.split('/').pop())];
      if (!found) return json(404, { status: 'ERROR', code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
      if (posal.resolve && found.fisc.isOffline) { delete found.fisc.isOffline; found.fisc.fic = 'fic-late'; }
      return json(200, found);
    }
    if (req.method === 'POST' && path === '/integrations/invoice') {
      posal.posts++; posal.headers = req.headers;
      try { posal.body = JSON.parse(body); } catch { posal.body = null; }
      const b = posal.body || {};
      if (posal.mode === 'reject') return json(400, { status: 'ERROR', code: 'EXT_FISCAL_INVOICE_CREATE_FAILED', message: 'Invalid unit code.' });
      const total = ((b.order && b.order.items) || []).reduce((sum, item) => sum + item.totalWithTax, 0);
      const record = { order: b.order, seller: { company: 'Firma Prove', tin: 'L00000001T' }, fisc: fiscOf(b.orderId, total, posal.mode === 'offline') };
      posal.store[b.orderId] = record;
      if (posal.mode === 'lost') return req.socket.destroy();   // fatura u leshua, pergjigjja humbi
      return json(201, record);
    }
    return json(404, { status: 'ERROR', code: 'NOT_FOUND', message: 'Not found.' });
  }
  const local = http.createServer((req, res) => {
    fiscalHits++;
    const path = req.url.split('?')[0];
    if (req.method === 'POST' && !path.startsWith('/integrations/')) lastHeaders = req.headers;
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      if (path.startsWith('/integrations/')) return posalRoute(req, res, body, path);
      /* /posal sillet si https://pos.al/api: GET kthen faqe web "Welcome to
         Express", POST pa dyqan kthen 400 me gabimin MISSING_SHOP_ID. */
      if (req.url === '/posal') {
        if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' }); return res.end('<html><title>Express</title><p>Welcome to Express</p></html>'); }
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ status: 'ERROR', code: 'MISSING_SHOP_ID', message: 'Shop ID is required.', data: {}, requestId: '' }));
      }
      if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('gati'); }
      try { lastBody = JSON.parse(body); } catch { lastBody = null; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ receipt: 'FATURE TATIMORE\nOFFLINE\nNIVF: loc-77', nivf: 'loc-77', nslf: 'iic-77' }));
    });
  });
  await new Promise(r => local.listen(8137, '127.0.0.1', r));

  // seksioni 12 la te kycur nje shites; fiskalizimi eshte vetem per adminin
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; applyRole();
             localStorage.removeItem('autoservis-fiscal-config-v1'); 'ok'`);
  await run(`showView('inventory'); $('#nav-fiscal').click(); 'ok'`);
  check('dritarja e fiskalizimit hapet nga menuja', await run(`$('#fiscal-dialog').open`));
  check('shitesi nuk e sheh menune e fiskalizimit', await run(
    `(() => { const u = currentUser; currentUser = { username:'x', role:'seller', name:'X' }; applyRole();
              const hidden = $('#nav-fiscal').hidden; currentUser = u; applyRole(); return hidden; })()`));

  await run(`$('#nav-fiscal').click();
             $('#fiscal-enabled').checked = true;
             $('#fiscal-url').value = 'http://127.0.0.1:8137/invoice';
             $('#fiscal-bu').value = 'bu-77'; $('#fiscal-op').value = 'op-77';
             $('#fiscal-shop').value = 'auto-servis';
             $('#fiscal-timeout').value = '9'; 'ok'`);
  fiscalHits = 0;
  await run(`$('#fiscal-test').click(); 'ok'`);
  await wait(1200);
  check('Testo lidhjen arriti programin lokal', fiscalHits > 0, fiscalHits);
  check('rezultati i testit u shfaq si i suksesshem', await run(
    `!$('#fiscal-test-result').hidden && $('#fiscal-test-result').className.includes('ok')`),
    await run(`$('#fiscal-test-result').textContent`));

  await run(`$('#fiscal-form').dispatchEvent(new Event('submit', { cancelable: true })); 'ok'`);
  await wait(300);
  check('dritarja u mbyll pas ruajtjes', await run(`!$('#fiscal-dialog').open`));
  const savedConfig = await run(`window.Fiscal.getConfig()`);
  check('konfigurimi u ruajt ne localStorage', savedConfig.enabled === true
    && savedConfig.url === 'http://127.0.0.1:8137/invoice' && savedConfig.businessUnit === 'bu-77', savedConfig);
  check('afati u ruajt ne milisekonda', savedConfig.timeoutMs === 9000, savedConfig.timeoutMs);

  // Adresa e nje faqeje (si https://pos.al/api) pergjigjet, por nuk eshte API fiskalizimi.
  const posalLike = await run(`(async () => {
    const saved = window.Fiscal.getConfig();
    window.Fiscal.setConfig({ url: 'http://127.0.0.1:8137/posal' });
    const ping = await window.Fiscal.ping();
    const sent = await window.Fiscal.fiscalize({ id: 'FT-X', date: new Date().toISOString(), total: 1, payment: 1, items: [] });
    window.Fiscal.setConfig(saved);
    return { ping, sent };
  })()`);
  check('Testo lidhjen nuk e quan API nje faqe web (si pos.al/api)',
    posalLike.ping.ok === false && posalLike.ping.message.includes('faqe web'), posalLike.ping);
  check('gabimi i API-se tregohet me fjalet e saj (MISSING_SHOP_ID)',
    posalLike.sent.ok === false && posalLike.sent.message.includes('MISSING_SHOP_ID')
    && posalLike.sent.message.includes('Shop ID is required'), posalLike.sent);
  check('konfigurimi u rikthye pas proves', (await run(`window.Fiscal.getConfig().url`)) === 'http://127.0.0.1:8137/invoice');

  // Shitje e vertete kundrejt programit lokal, pa internet fare.
  fiscalHits = 0;
  await run(`showView('sale'); $('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(300);
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(1500);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  const localSale = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('fatura u mor nga programi lokal (pa internet)',
    localSale.fiscalStatus === 'sent' && localSale.fiscalData.nivf === 'loc-77', localSale.fiscalStatus);
  check('u shtyp teksti i programit lokal', await run(
    `$('#receipt-raw').hidden === false && $('#receipt-raw').textContent.includes('loc-77')`));
  check('programi lokal mori njesine dhe operatorin', !!lastBody
    && lastBody.businessUnit === 'bu-77' && lastBody.operatorCode === 'op-77', lastBody);
  check('ID e dyqanit shkon si header x-shop-id dhe si fushe shopId', !!lastHeaders
    && lastHeaders['x-shop-id'] === 'auto-servis' && lastBody.shopId === 'auto-servis',
    { header: lastHeaders && lastHeaders['x-shop-id'], body: lastBody && lastBody.shopId });

  // Rasti i vertete i 4 dhjetorit: ID e dyqanit u shkrua te fusha e adreses.
  const wordUrl = await run(`(async () => {
    const saved = window.Fiscal.getConfig();
    window.Fiscal.setConfig({ url: 'auto-servis', shopId: '' });
    let calls = 0; const realFetch = window.fetch; window.fetch = async () => { calls++; throw new Error('s duhej thirrur'); };
    const sent = await window.Fiscal.fiscalize({ id: 'FT-Y', date: new Date().toISOString(), total: 1, payment: 1, items: [] });
    const ping = await window.Fiscal.ping();
    const configured = window.Fiscal.isConfigured();
    window.fetch = realFetch;
    openFiscalSettings();
    const form = { url: $('#fiscal-url').value, shop: $('#fiscal-shop').value, note: $('#fiscal-test-result').textContent };
    $('#fiscal-url').value = 'auto-servis'; $('#fiscal-shop').value = '';
    $('#fiscal-form').dispatchEvent(new Event('submit', { cancelable: true }));
    const blocked = $('#fiscal-dialog').open && window.Fiscal.getConfig().url === 'auto-servis'
      && $('#fiscal-test-result').textContent.includes('https://');
    $('#fiscal-dialog').close();
    window.Fiscal.setConfig(saved);
    return { sent, ping, configured, calls, form, blocked };
  })()`);
  check('adresa "auto-servis" nuk dergohet fare (s\'del te serveri lokal)', wordUrl.calls === 0, wordUrl.calls);
  check('fiskalizimi thote qarte qe adresa duhet te filloje me https://',
    wordUrl.sent.ok === false && wordUrl.sent.message.includes('https://') && wordUrl.sent.message.includes('ID e dyqanit'), wordUrl.sent);
  check('Testo lidhjen jep te njejtin shpjegim', wordUrl.ping.ok === false && wordUrl.ping.message.includes('https://'), wordUrl.ping);
  check('statusi nuk thote "i lidhur" me adrese te pavlefshme', wordUrl.configured === false);
  check('dritarja e kalon "auto-servis" te ID e dyqanit',
    wordUrl.form.url === 'https://pos-al.ew.r.appspot.com/integrations/invoice' && wordUrl.form.shop === 'auto-servis'
    && wordUrl.form.note.includes('ID e dyqanit') && wordUrl.form.note.includes('dokumentacionit'), wordUrl.form);
  check('Ruaj nuk pranon adrese pa https://', wordUrl.blocked === true);

  console.log('\n== 14b. pos.al sipas dokumentacionit (Integration API) ==');
  const savedGeneric = await run(`JSON.stringify(window.Fiscal.getConfig())`);
  await run(`$('#nav-fiscal').click();
             $('#fiscal-enabled').checked = true;
             $('#fiscal-url').value = 'http://127.0.0.1:8137/integrations/invoice';
             $('#fiscal-token').value = 'Bearer key-123';
             $('#fiscal-shop').value = 'auto-servis'; 'ok'`);
  await run(`$('#fiscal-test').click(); 'ok'`);
  await wait(1200);
  const posalPing = await run(`({ cls: $('#fiscal-test-result').className, text: $('#fiscal-test-result').textContent,
                                  isVat: window.Fiscal.getConfig().isVat })`);
  check('Testo lidhjen lexon certifikaten te pos.al (pa leshuar fature)', posalPing.cls.includes('ok')
    && posalPing.text.includes('Firma Prove') && posalPing.text.includes('L00000001T') && posal.posts === 0, posalPing);
  const ch = posal.configHeaders || {};
  check('celesi shkon te x-api-key pa "Bearer", me x-auth-type dhe x-shop-id', ch['x-api-key'] === 'key-123'
    && ch['x-auth-type'] === 'API_KEY' && ch['x-shop-id'] === 'auto-servis' && !ch.authorization,
    { key: ch['x-api-key'] === 'key-123', type: ch['x-auth-type'], shop: ch['x-shop-id'], auth: !!ch.authorization });
  check('TVSH-ja sipas pos.al u ruajt (jo subjekt TVSH-je)', posalPing.isVat === false, posalPing.isVat);
  await run(`$('#fiscal-shop').value = 'tjeter'; $('#fiscal-test').click(); 'ok'`);
  await wait(1200);
  const otherShop = await run(`({ cls: $('#fiscal-test-result').className, text: $('#fiscal-test-result').textContent })`);
  check('dyqan me NIPT tjeter paralajmerohet', otherShop.cls.includes('err') && otherShop.text.includes('KUJDES'), otherShop);
  await run(`$('#fiscal-shop').value = 'auto-servis'; $('#fiscal-form').dispatchEvent(new Event('submit', { cancelable: true })); 'ok'`);
  await wait(300);
  check('konfigurimi i pos.al u ruajt', await run(`!$('#fiscal-dialog').open && window.Fiscal.isPosal(window.Fiscal.getConfig())
    && window.Fiscal.getConfig().shopId === 'auto-servis' && window.Fiscal.isConfigured()`));
  const noToken = await run(`(() => { openFiscalSettings(); $('#fiscal-token').value = '';
    $('#fiscal-form').dispatchEvent(new Event('submit', { cancelable: true }));
    const r = { open: $('#fiscal-dialog').open, note: $('#fiscal-test-result').textContent, kept: window.Fiscal.getConfig().token === 'Bearer key-123' };
    $('#fiscal-dialog').close(); return r; })()`);
  check('Ruaj nuk pranon pos.al pa token', noToken.open && noToken.note.includes('token') && noToken.kept, noToken);

  // Shitje e vertete nga arka, kundrejt pos.al te imituar.
  await run(`showView('sale'); $('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(300);
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(1500);
  const rc = await run(`(() => { const d = $('#receipt-dialog');
    const r = { open: !!(d && d.open), title: $('#receipt-pop-title').textContent, number: $('#receipt-number').textContent,
      fiscal: $('#receipt-fiscal').textContent, codes: $('#rc-codes').textContent, link: $('#rc-qr').dataset.link,
      svg: !!$('#rc-qr svg path') };
    if (d && d.open) d.close(); return r; })()`);
  const posalSale = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  const pb = posal.body || {}, pi = (pb.order && pb.order.items && pb.order.items[0]) || {};
  const soldItem = posalSale.items[0];
  check('shitja shkoi te /integrations/invoice nje here', posal.posts === 1, posal.posts);
  check('trupi: shopId, orderId = numri i shitjes, ALL me kurs 1', pb.shopId === 'auto-servis' && pb.orderId === posalSale.id
    && pb.order.currency === 'ALL' && pb.order.exchangeRate === 1, { shopId: pb.shopId, orderId: pb.orderId });
  check('opsionet: CASH, BANKNOTE, jo e-fature', pb.order.options.invoiceType === 'CASH'
    && pb.order.options.paymentMethod === 'BANKNOTE' && pb.order.options.isEinvoice === false, pb.order.options);
  check('artikulli pa TVSH: tax false, 0%, TAX_FREE, njesia XPP, totali i sakte', pi.tax === false && pi.taxRate === 0
    && pi.taxType === 'TAX_FREE' && pi.unit === 'XPP' && pi.quantity === soldItem.qty && pi.priceWithoutTax === soldItem.price
    && pi.totalWithTax === soldItem.qty * soldItem.price && pi.name === soldItem.name, pi);
  check('header-at e fatures: x-api-key, x-shop-id, x-timeout, JSON', !!posal.headers && posal.headers['x-api-key'] === 'key-123'
    && posal.headers['x-shop-id'] === 'auto-servis' && Number(posal.headers['x-timeout']) >= 3000
    && /json/.test(posal.headers['content-type']));
  check('shitja u fiskalizua me kodet e pos.al', posalSale.fiscalStatus === 'sent' && /^fic-/.test(posalSale.fiscalData.nivf)
    && /^IIC/.test(posalSale.fiscalData.nslf) && /\/2026\/tcr-posal$/.test(posalSale.fiscalData.invNum) && !!posalSale.fiscalSentAt,
    posalSale.fiscalData);
  check('fatura ne ekran: "Sukses", numri i pos.al, NSLF dhe NIVF', rc.open && rc.title === 'Sukses'
    && rc.number === posalSale.fiscalData.invNum && rc.fiscal.includes(posalSale.fiscalData.nslf)
    && rc.fiscal.includes(posalSale.fiscalData.nivf), rc);
  check('kodet e arkes vijne nga pos.al dhe QR-ja eshte linku i tatimeve', rc.codes.includes('tcr-posal')
    && rc.codes.includes('op-posal') && rc.codes.includes('bu-posal') && rc.svg
    && rc.link.startsWith('https://efiskalizimi-app-test.tatime.gov.al/'), rc);

  const vatCard = await run(`(async () => {
    window.Fiscal.setConfig({ isVat: true });
    const r = await window.Fiscal.fiscalize({ id: 'FT-T-CARD', date: new Date().toISOString(), total: 1200, payment: 1200,
      paymentMethod: 'card', items: [{ name: 'Kufje', sku: '777', qty: 1, price: 1200 }] }, { vatRate: 0.2 });
    window.Fiscal.setConfig({ isVat: false }); return r; })()`);
  const vo = posal.body.order, vi = vo.items[0];
  check('karta: invoiceType CASH me paymentMethod CARD', vatCard.ok && vo.options.invoiceType === 'CASH'
    && vo.options.paymentMethod === 'CARD', vo.options);
  check('subjekt TVSH-je: 1200 -> 1000 pa TVSH, 20%, kodi i artikullit', vi.tax === true && vi.taxRate === 20
    && vi.taxType === '20' && Math.abs(vi.priceWithoutTax - 1000) < 1e-6 && vi.totalWithTax === 1200 && vi.code === '777', vi);

  // Fatura offline: pos.al e riprovon vete; "Kontrollo" pyet statusin, s'e ridergon.
  const testSale = (id, total) => `({ id: '${id}', date: new Date().toISOString(), status: 'active', total: ${total},
    payment: ${total}, paymentMethod: 'cash', fiscal: true, fiscalStatus: 'pending', sellerUsername: 'admin',
    items: [{ name: 'Artikull ${id}', sku: '1', qty: 1, price: ${total} }] })`;
  posal.mode = 'offline';
  const off = await run(`(async () => { const s = ${testSale('FT-T-OFF', 500)}; sales.push(s); saveSales();
    await applyFiscalization(s);
    showView('history');
    const row = [...$('#history-list').querySelectorAll('tr')].find(tr => tr.textContent.includes('FT-T-OFF'));
    fillReceipt(s);
    return { status: s.fiscalStatus, nslf: s.fiscalData && s.fiscalData.nslf, nivf: s.fiscalData && s.fiscalData.nivf,
      row: row ? row.textContent : '', note: $('#receipt-comment').textContent }; })()`);
  check('fatura offline ruhet "offline", me NSLF dhe pa NIVF', off.status === 'offline' && !!off.nslf && !off.nivf, off);
  check('Historiku tregon "Offline" dhe butonin "Kontrollo"', off.row.includes('Offline') && off.row.includes('Kontrollo'), off.row);
  check('fatura offline shpjegon qe pos.al e riprovon vete', off.note.includes('offline') && off.note.includes('30 minuta'), off.note);
  let postsBefore = posal.posts; posal.mode = 'ok'; posal.resolve = true;
  const offRetry = await run(`(async () => { const s = sales.find(x => x.id === 'FT-T-OFF'); await applyFiscalization(s);
    return { status: s.fiscalStatus, nivf: s.fiscalData.nivf }; })()`);
  check('"Kontrollo" merr NIVF-ne pa e derguar faturen dy here', posal.posts === postsBefore
    && offRetry.status === 'sent' && offRetry.nivf === 'fic-late', { extraPosts: posal.posts - postsBefore, offRetry });

  // Pergjigjja humbet pasi pos.al e leshoi faturen: riprovimi s'e leshon dy here.
  posal.mode = 'lost'; posal.resolve = false;
  const lost = await run(`(async () => { const s = ${testSale('FT-T-LOST', 300)}; sales.push(s); saveSales();
    await applyFiscalization(s);
    const stored = JSON.parse(localStorage.getItem('autoservis-sales-v1')).find(x => x.id === 'FT-T-LOST');
    return { status: s.fiscalStatus, sentAt: !!(stored && stored.fiscalSentAt) }; })()`);
  check('pergjigjja humbi: gabim, por shitja shenon qe fatura u nis', lost.status === 'error' && lost.sentAt, lost);
  postsBefore = posal.posts; posal.mode = 'ok';
  const lostRetry = await run(`(async () => { const s = sales.find(x => x.id === 'FT-T-LOST'); await applyFiscalization(s);
    return { status: s.fiscalStatus, nivf: s.fiscalData && s.fiscalData.nivf }; })()`);
  check('riprovimi e gjen faturen te pos.al dhe s\'e leshon dy here', posal.posts === postsBefore
    && lostRetry.status === 'sent' && !!lostRetry.nivf, { extraPosts: posal.posts - postsBefore, lostRetry });

  postsBefore = posal.posts;
  const dup = await run(`window.Fiscal.fiscalize({ id: 'FT-T-OFF', date: new Date().toISOString(), total: 999, payment: 999,
    fiscalSentAt: 'x', items: [{ name: 'Tjeter', qty: 1, price: 999 }] }, {})`);
  check('numer i njejte me total tjeter: s\'merr kodet e fatures tjeter', dup.ok === false
    && dup.message.includes('total tjetër') && posal.posts === postsBefore, dup);

  posal.mode = 'reject';
  const rej = await run(`(async () => { const s = ${testSale('FT-T-REJ', 200)}; sales.push(s); saveSales();
    await applyFiscalization(s); return { status: s.fiscalStatus, error: s.fiscalError }; })()`);
  check('refuzimi i pos.al tregohet me fjalet e tyre', rej.status === 'error' && rej.error.includes('Invalid unit code')
    && rej.error.includes('EXT_FISCAL_INVOICE_CREATE_FAILED'), rej);
  posal.mode = 'ok';

  await run(`(() => { for (let i = sales.length - 1; i >= 0; i--) if (String(sales[i].id).startsWith('FT-T-')) sales.splice(i, 1);
    saveSales(); window.Fiscal.setConfig({ ...${savedGeneric}, isVat: undefined }); return 'ok'; })()`);
  check('konfigurimi lokal u rikthye pas provave te pos.al', (await run(`window.Fiscal.getConfig().url`)) === 'http://127.0.0.1:8137/invoice');

  // Programi fiskal i fikur: shitja nuk duhet te humbase.
  if (typeof local.closeAllConnections === 'function') local.closeAllConnections();
  await new Promise(r => local.close(r));
  await run(`window.Fiscal.setConfig({ timeoutMs: 3000 })`);
  const before14 = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  await run(`$('#sale-product-list').querySelectorAll('[data-id]')[1].click(); 'ok'`);
  await run(`$('#complete-sale-fiscal').click(); 'ok'`);
  await wait(300);
  await run(`$('#confirm-sale-ok').click(); 'ok'`);
  await wait(4500);
  await run(`(() => { const d = $('#receipt-dialog'); window.__receiptShown = !!(d && d.open); if (d && d.open) { $('#receipt-print').click(); d.close(); } return 'ok'; })()`);
  const offSale = await run(`JSON.parse(localStorage.getItem('autoservis-sales-v1')).at(-1)`);
  check('me programin fiskal te fikur shitja prape regjistrohet', offSale.fiscal === true
    && offSale.fiscalStatus === 'error', offSale.fiscalStatus);
  const after14 = await run(`JSON.parse(localStorage.getItem('autoservis-products-v2'))[1].quantity`);
  check('stoku zbriti edhe me programin e fikur (' + before14 + ' -> ' + after14 + ')', after14 === before14 - 1);
  check('fatura mbetet e ri-fiskalizueshme me vone', await run(
    `(showView('history'), $('#history-list').querySelectorAll('[data-fiscalize-sale]').length > 0)`));

  }

  if (part('C')) {
  if (PART) {   // pjesa niset vete: program i paster me adminin te hyre
    await load();
    await run(`localStorage.clear(); sessionStorage.clear(); 'ok'`);
    await load();
    await run(`(async () => { ADMIN.credential = await makeCredential(${JSON.stringify(PW2)}); saveAdmin(); return login('admin', ${JSON.stringify(PW2)}); })()`);
  }
  console.log('\n== 15. Importi i produkteve nga nje program tjeter ==');
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; applyRole(); 'ok'`);
  check('menuja e importit shfaqet per adminin', await run(`!$('#nav-import').hidden`));
  check('shitesi nuk e sheh importin', await run(
    `(() => { const u = currentUser; currentUser = { username:'x', role:'seller', name:'X' }; applyRole();
              const hidden = $('#nav-import').hidden; currentUser = u; applyRole(); return hidden; })()`));
  await run(`$('#nav-import').click(); 'ok'`);
  check('dritarja e importit hapet', await run(`$('#import-dialog').open`));
  check('butoni Importo nis i mbyllur', await run(`$('#import-run').disabled === true`));

  // CSV si ato qe nxjerrin programet shqiptare: ndares ';' dhe numra me presje
  const CSV = [
    'Kodi;Pershkrimi i artikullit;Grupi;Gjendje;Cmimi i blerjes;Cmimi i shitjes',
    '8694000111;Qelq mbrojtes 9H iPhone 14;Aksesore;25;120,50;400',
    '8694000222;Kabell USB-C 1m;Aksesore;40;1.250,00;2.500,00',
    '194253940231;iPhone 15 Pro 256GB;Celulare;7;95.000,00;115.000,00',
    ';Rresht pa barcode;Aksesore;5;10;20',
    '8694000333;;Aksesore;5;10;20'
  ].join('\n');

  const productsBefore = await run(`products.length`);
  const movementsBefore = await run(`movements.length`);
  await run(`loadImportFile(new File([${JSON.stringify(CSV)}], 'produktet.csv', { type: 'text/csv' })); 'ok'`);
  await wait(600);
  check('skedari u lexua dhe hapi 2 u hap', await run(`!$('#import-step2').hidden`));
  check('u gjeten 5 rreshta dhe 6 kolona', (await run(`$('#import-found').textContent`)).startsWith('5 rreshta · 6 kolona'),
    await run(`$('#import-found').textContent`));
  const guessed = await run(`JSON.stringify(readImportMapping())`);
  const g = JSON.parse(guessed);
  check('kolonat u lidhen vete: emri=1 barcode=0 kategoria=2 sasia=3 blerja=4 shitja=5',
    g.name === 1 && g.sku === 0 && g.category === 2 && g.quantity === 3 && g.price === 4 && g.salePrice === 5, g);
  check('fushat qe mungojne mbeten te palidhura', g.minimum === -1 && g.size === -1, g);
  check('pamja paraprake tregon rreshtin e pare', await run(
    `$('#import-preview').textContent.includes('Qelq mbrojtes 9H iPhone 14')`),
    await run(`$('#import-preview').textContent.slice(0, 120)`));
  check('butoni Importo u aktivizua', await run(`$('#import-run').disabled === false`));

  await run(`$('#import-run').click(); 'ok'`);
  await wait(500);
  const afterImport = await run(`products.length`);
  // nje nga rreshtat ka barcode qe ekziston tashme: ai perditesohet, nuk shtohet
  check('u shtuan 2 produkte te reja (' + productsBefore + ' -> ' + afterImport + ')',
    afterImport === productsBefore + 2, { productsBefore, afterImport });
  check('barcode-i qe ekzistonte u perditesua, jo u shtua', await run(
    `products.filter(p => p.sku === '194253940231').length === 1 && products.find(p => p.sku === '194253940231').quantity === 7`),
    await run(`JSON.stringify(products.filter(p => p.sku === '194253940231').map(p => [p.name, p.quantity]))`));
  check('rreshtat pa emer ose pa barcode u anashkaluan', await run(
    `$('#import-report').textContent.includes('2 rreshta pa emër ose pa barcode')`),
    await run(`$('#import-report').textContent`));
  const imported = await run(`JSON.stringify(products.find(p => p.sku === '8694000222'))`);
  const item = JSON.parse(imported);
  check('numrat me presje u lexuan sakte (1.250,00 -> 1250)', item.price === 1250 && item.salePrice === 2500, item);
  check('emri, kategoria dhe sasia erdhen sakte',
    item.name === 'Kabell USB-C 1m' && item.category === 'Aksesore' && item.quantity === 40, item);
  check('u shenuan levizje stoku si hyrje', await run(
    `movements.filter(m => m.reference === 'Import' && m.type === 'in').length === 3`),
    await run(`JSON.stringify(movements.filter(m => m.reference === 'Import').map(m => [m.sku, m.type, m.quantity]))`));
  check('produktet e importuara dalin ne inventar', await run(
    `$('#product-list').textContent.includes('Kabell USB-C 1m')`));

  // Import i dyte i te njejtit skedar: perditesim, pa dublikate
  await run(`$('#nav-import').click(); 'ok'`);
  await run(`loadImportFile(new File([${JSON.stringify(CSV.replace(';40;', ';55;'))}], 'produktet.csv', { type: 'text/csv' })); 'ok'`);
  await wait(600);
  await run(`$('#import-update').checked = true; $('#import-run').click(); 'ok'`);
  await wait(500);
  check('importi i dyte nuk krijoi dublikate', await run(`products.length`) === afterImport,
    { pritej: afterImport, u_be: await run(`products.length`) });
  check('sasia u perditesua (40 -> 55)', await run(`products.find(p => p.sku === '8694000222').quantity`) === 55,
    await run(`products.find(p => p.sku === '8694000222').quantity`));
  check('produkti qe ekzistonte me pare u perditesua, jo u dyfishua', await run(
    `products.filter(p => p.sku === '194253940231').length === 1`));

  // Me "perditeso" te fikur, produktet ekzistuese nuk preken
  await run(`$('#nav-import').click(); 'ok'`);
  await run(`loadImportFile(new File([${JSON.stringify(CSV.replace(';40;', ';99;'))}], 'produktet.csv', { type: 'text/csv' })); 'ok'`);
  await wait(600);
  await run(`$('#import-update').checked = false; $('#import-run').click(); 'ok'`);
  await wait(500);
  check('pa "perditeso", sasia nuk ndryshoi', await run(`products.find(p => p.sku === '8694000222').quantity`) === 55,
    await run(`products.find(p => p.sku === '8694000222').quantity`));
  check('raporti i thote te palevizurat', await run(
    `$('#import-report').textContent.includes('3 të palëvizura')`), await run(`$('#import-report').textContent`));

  // JSON
  await run(`$('#nav-import').click(); 'ok'`);
  const JSON_FEED = JSON.stringify({ products: [
    { barcode: 'JSON-001', emri: 'Bateri Hoco iPhone 13', kategoria: 'Pjese kembimi', sasia: 12, 'cmimi i blerjes': 900, 'cmimi i shitjes': 2200 }
  ] });
  await run(`loadImportFile(new File([${JSON.stringify(JSON_FEED)}], 'produktet.json', { type: 'application/json' })); 'ok'`);
  await wait(600);
  check('JSON-i u lexua dhe kolonat u lidhen', await run(
    `(() => { const m = readImportMapping(); return m.name >= 0 && m.sku >= 0 && m.quantity >= 0; })()`),
    await run(`JSON.stringify(readImportMapping())`));
  await run(`$('#import-run').click(); 'ok'`);
  await wait(500);
  check('produkti nga JSON-i hyri ne inventar', await run(
    `!!products.find(p => p.sku === 'JSON-001' && p.name === 'Bateri Hoco iPhone 13' && p.salePrice === 2200)`),
    await run(`JSON.stringify(products.find(p => p.sku === 'JSON-001'))`));

  // Skedar i prishur
  await run(`$('#nav-import').click(); 'ok'`);
  await run(`loadImportFile(new File(['{ kjo nuk eshte JSON i vlefshem'], 'keq.json', { type: 'application/json' })); 'ok'`);
  await wait(600);
  check('skedari i prishur refuzohet me mesazh', await run(
    `!$('#import-report').hidden && $('#import-report').className.includes('err') && $('#import-step2').hidden`),
    await run(`$('#import-report').textContent`));
  await run(`$('#import-dialog').close(); 'ok'`);

  // Rrethi i plote: CSV-ja jone duhet te rihyje pa humbur asgje
  await run(`$('#nav-import').click(); 'ok'`);
  await run(`loadImportFile(new File([toCsv([
      ['Produkti','Barcode/SKU','Kategoria','Sasia','Pragu','Blerje (Lek)','Shitje (Lek)'],
      ...products.slice(0, 2).map(p => [p.name, p.sku, p.category, p.quantity, p.minimum, p.price, p.salePrice])
    ])], 'yne.csv')); 'ok'`);
  await wait(600);
  const own = JSON.parse(await run(`JSON.stringify(readImportMapping())`));
  check('CSV-ja e vete programit lidhet vete sakte',
    own.name === 0 && own.sku === 1 && own.category === 2 && own.quantity === 3 && own.minimum === 4
    && own.price === 5 && own.salePrice === 6, own);
  await run(`$('#import-dialog').close(); 'ok'`);

// Ngjitje nga Chrome: tabela e kopjuar vjen e ndare me tab
  const TAB = String.fromCharCode(9), NL = String.fromCharCode(10);
  const PASTED = [
    ['Barkodi', 'Artikulli', 'Sasia', 'Cmimi i shitjes'].join(TAB),
    ['5201234567890', 'Mbajtese telefoni per makine', '14', '1.200'].join(TAB),
    ['5209876543210', 'Powerbank 10000mAh', '6', '3.500'].join(TAB)
  ].join(NL);

  await run(`$('#nav-import').click(); 'ok'`);
  check('kutia e ngjitjes eshte aty', await run(`!!$('#import-paste') && !!$('#import-paste-read')`));
  const beforePaste = await run(`products.length`);
  await run(`$('#import-paste').value = ${JSON.stringify(PASTED)}; $('#import-paste-read').click(); 'ok'`);
  await wait(500);
  check('teksti i ngjitur u lexua si tabele', await run(`!$('#import-step2').hidden`));
  check('ndaresi tab u njoh: 4 kolona, 2 rreshta', (await run(`$('#import-found').textContent`)).startsWith('2 rreshta · 4 kolona'),
    await run(`$('#import-found').textContent`));
  const pastedMap = JSON.parse(await run(`JSON.stringify(readImportMapping())`));
  check('kolonat e ngjitura u lidhen vete', pastedMap.sku === 0 && pastedMap.name === 1
    && pastedMap.quantity === 2 && pastedMap.salePrice === 3, pastedMap);
  await run(`$('#import-run').click(); 'ok'`);
  await wait(400);
  check('produktet e ngjitura hyne ne inventar', await run(`products.length`) === beforePaste + 2,
    { para: beforePaste, pas: await run(`products.length`) });
  check('cmimi 3.500 u lexua si 3500', await run(
    `products.find(p => p.sku === '5209876543210').salePrice === 3500`),
    await run(`JSON.stringify(products.find(p => p.sku === '5209876543210'))`));

  const numbers = JSON.parse(await run(`JSON.stringify(['120,50','1.250,00','3.500','1.200','95.000,00','1,234.56','12.50','1.234.567','1 500 Lek'].map(importNumber))`));
  check('numrat lexohen ne te gjitha trajtat', JSON.stringify(numbers) ===
    JSON.stringify([120.5, 1250, 3500, 1200, 95000, 1234.56, 12.5, 1234567, 1500]), numbers);

  // Ngjitje pa rresht koke
  await run(`$('#nav-import').click(); 'ok'`);
  const NO_HEADER = [
    ['5200000001', 'Kufje me tel', '9', '900'].join(TAB),
    ['5200000002', 'Karikues makine', '11', '1500'].join(TAB)
  ].join(NL);
  await run(`$('#import-paste').value = ${JSON.stringify(NO_HEADER)}; $('#import-paste-read').click(); 'ok'`);
  await wait(400);
  check('me koke te supozuar humbet nje rresht', await run(`importTable.rows.length === 1`),
    await run(`importTable.rows.length`));
  await run(`$('#import-header').checked = false; $('#import-header').onchange(); 'ok'`);
  await wait(400);
  check('pa rresht koke ruhen te dy rreshtat', await run(`importTable.rows.length === 2`),
    await run(`importTable.rows.length`));
  check('kolonat marrin emra te pergjithshem', await run(
    `importTable.headers[0] === 'Kolona 1' && importTable.headers[3] === 'Kolona 4'`),
    await run(`JSON.stringify(importTable.headers)`));
  check('pa koke, kolonat nuk lidhen vete dhe Importo rri i mbyllur', await run(
    `$('#import-run').disabled === true`));
  await run(`$('#import-map').querySelector('[data-import-field="sku"]').value = '0';
             $('#import-map').querySelector('[data-import-field="name"]').value = '1';
             $('#import-map').querySelector('[data-import-field="quantity"]').value = '2';
             $('#import-map').querySelector('[data-import-field="salePrice"]').value = '3';
             renderImportPreview(); 'ok'`);
  check('pas lidhjes me dore, Importo hapet', await run(`$('#import-run').disabled === false`));
  const beforeManual = await run(`products.length`);
  await run(`$('#import-run').click(); 'ok'`);
  await wait(400);
  check('te dy rreshtat pa koke hyne', await run(`products.length`) === beforeManual + 2,
    { para: beforeManual, pas: await run(`products.length`) });

  await run(`$('#nav-import').click(); 'ok'`);
  check('dritarja hapet e paster per heren tjeter', await run(
    `$('#import-paste').value === '' && $('#import-header').checked === true
     && $('#import-step2').hidden === true && $('#import-run').disabled === true`));
  await run(`$('#import-dialog').close(); 'ok'`);

  console.log('\n== 19. Pyetjet me dialogun e programit (confirm/alert prishin shkrimin ne .exe) ==');
  await run(`showView('sale'); cart = []; addToCart(products.find(p => p.quantity > 0)); renderCart(); 'ok'`);
  await run(`$('#clear-cart').click(); 'ok'`);
  await wait(100);
  const cartAsk = await run(`({ open: $('#ask-dialog').open, title: $('#ask-title').textContent, focus: document.activeElement.id,
    yes: $('#ask-yes').textContent, textHidden: $('#ask-text').hidden })`);
  check('"Pastro" pyet me dialogun e programit, fokusi te "Jo"', cartAsk.open && cartAsk.title === 'Ta pastrojmë shportën?'
    && cartAsk.focus === 'ask-no' && cartAsk.yes === 'Pastroje' && cartAsk.textHidden, cartAsk);
  await run(`$('#ask-no').click(); 'ok'`);
  await wait(100);
  check('"Jo" e le shporten si ishte', await run(`cart.length === 1`));
  await run(`$('#clear-cart').click(); 'ok'`);
  await wait(100);
  await run(`$('#ask-yes').click(); 'ok'`);
  await wait(100);
  check('"Pastroje" e pastron shporten', await run(`cart.length === 0`));

  await run(`showView('products'); 'ok'`);
  const beforeDelete = await run(`products.length`);
  await run(`$('#manage-list [data-action="delete"]').click(); 'ok'`);
  await wait(100);
  const delAsk = await run(`({ open: $('#ask-dialog').open, title: $('#ask-title').textContent, danger: $('#ask-yes').classList.contains('danger') })`);
  check('fshirja e produktit pyet me dialogun e programit', delAsk.open && delAsk.title.startsWith('Ta fshijmë') && delAsk.danger, delAsk);
  await run(`$('#ask-dialog').dispatchEvent(new Event('cancel', { cancelable: true })); 'ok'`);  // si Esc
  await wait(100);
  check('Esc e mbyll dialogun', await run(`$('#ask-dialog').open === false`));
  check('Esc nuk fshin asgje', await run(`products.length`) === beforeDelete);
  await run(`$('#manage-list [data-action="delete"]').click(); 'ok'`);
  await wait(100);
  await run(`$('#ask-yes').click(); 'ok'`);
  await wait(100);
  check('"Fshije" e fshin produktin', await run(`products.length`) === beforeDelete - 1);

  await run(`window.__answers = []; ask('e para').then(v => __answers.push(['a', v])); ask('e dyta').then(v => __answers.push(['b', v])); 'ok'`);
  await wait(100);
  check('dy pyetje njekohesisht: del e para', await run(`$('#ask-text').textContent === 'e para'`));
  await run(`$('#ask-yes').click(); 'ok'`);
  await wait(100);
  check('pastaj del e dyta, ne radhe', await run(`$('#ask-dialog').open && $('#ask-text').textContent === 'e dyta'`));
  await run(`$('#ask-no').click(); 'ok'`);
  await wait(100);
  check('secila merr pergjigjen e vet', await run(`JSON.stringify(__answers)`) === '[["a",true],["b",false]]', await run(`JSON.stringify(__answers)`));
  check('asnje confirm()/alert() native ne gjithe programin', await run(`window.__native.length === 0`), await run(`window.__native`));

  console.log('\n== 20. Barcode i gjeneruar (EAN-13, 200...) dhe etiketa 40x30mm ==');
  // Shifra e kontrollit llogaritet ketu, ne test, jo me funksionin e programit.
  const eanCheck = s12 => String((10 - [...s12].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0) % 10) % 10);
  const ean = n => { const body = '200' + String(n).padStart(9, '0'); return body + eanCheck(body); };
  const eanCounter = async () => run(`JSON.parse(localStorage.getItem('autoservis-counters-v1') || '{}')['EAN-200']`);
  await run(`showView('inventory'); openProduct(); 'ok'`);
  check('butoni Gjenero rri prane fushes Barcode / SKU', await run(
    `$('#product-dialog').open && $('#sku').closest('label').contains($('#sku-generate'))
       && $('#sku-generate').type === 'button' && $('#sku').value === ''`));
  await run(`$('#sku-generate').click(); 'ok'`);
  const gen1 = await run(`$('#sku').value`);
  check('kodi i gjeneruar ka 13 shifra dhe fillon me 2', /^2\d{12}$/.test(gen1), gen1);
  check('prefiksi 200 dhe shifra e kontrollit e sakte', gen1.startsWith('200') && eanCheck(gen1.slice(0, 12)) === gen1[12], gen1);
  check('kodi i pare = 2000000000015, numeratori EAN-200 = 1', gen1 === '2000000000015' && await eanCounter() === 1,
    { gen1, counters: await run(`localStorage.getItem('autoservis-counters-v1')`) });

  await run(`$('#sku').value = 'KABLL-01'; $('#sku-generate').click(); 'ok'`);
  const kept = await run(`({ sku: $('#sku').value, toast: $('#toast').textContent, ask: $('#ask-dialog').open })`);
  check('Gjenero nuk e mbishkruan kodin qe ka fusha', kept.sku === 'KABLL-01' && kept.toast.includes('Fshije')
    && !kept.ask && await eanCounter() === 1, kept);

  await run(`$('#sku').value = ''; $('#sku-generate').click(); 'ok'`);
  check('numeratori ecen: kodi i dyte = ' + ean(2), await run(`$('#sku').value`) === ean(2) && await eanCounter() === 2);

  // Produkte te importuara qe kane zene numrat 3 dhe 4
  await run(`products.push(
      { id:'ean-imp-3', name:'Import 3', sku:'${ean(3)}', category:'Aksesorë', quantity:1, minimum:0, price:0, salePrice:100 },
      { id:'ean-imp-4', name:'Import 4', sku:'${ean(4)}', category:'Aksesorë', quantity:1, minimum:0, price:0, salePrice:100 });
    save(); $('#sku').value = ''; $('#sku-generate').click(); 'ok'`);
  const gen5 = await run(`$('#sku').value`);
  check('kapercen kodet e zena nga importi: ' + ean(5), gen5 === ean(5) && await eanCounter() === 5, gen5);
  check('i ndryshem nga cdo barcode ekzistues', await run(`!products.some(p => p.sku === '${gen5}')`));
  await run(`$('#name').value = 'Kabell USB-C 1m pa barcode'; $('#category').value = 'Aksesorë'; $('#quantity').value = 3; $('#salePrice').value = 600;
             $('#product-form').dispatchEvent(new Event('submit', { cancelable: true })); 'ok'`);
  check('produkti u ruajt me kodin e gjeneruar', await run(
    `products.some(p => p.sku === '${gen5}' && p.name === 'Kabell USB-C 1m pa barcode') && !$('#product-dialog').open`));
  check('numeratori i barcode-it hyn ne backup', await run(`buildBackup().data.counters['EAN-200'] === 5`));
  check('asnje confirm()/alert() native para rifreskimit', await run(`window.__native.length === 0`), await run(`window.__native`));

  await load();
  await run(`currentUser = { username:'admin', role:'admin', name:'Administrator' }; applyRole(); 'ok'`);
  check('numeratori mbijeton rifreskimin (5)', await run(`counters['EAN-200']`) === 5, await run(`JSON.stringify(counters)`));
  await run(`showView('sale'); cart = []; $('#barcode-input').value = '${gen5}';
             $('#barcode-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); 'ok'`);
  check('arka e gjen produktin kur skanohet kodi i gjeneruar', await run(
    `cart.length === 1 && products.find(p => p.id === cart[0].id).sku === '${gen5}'`));
  await run(`cart = []; renderCart(); showView('inventory'); openProduct(); $('#sku-generate').click(); 'ok'`);
  check('pas rifreskimit vazhdon: ' + ean(6), await run(`$('#sku').value`) === ean(6) && await eanCounter() === 6);
  // Backup me numerator me te vjeter: 3, 4 dhe 5 jane te zena, 6 eshte i lire
  await run(`counters['EAN-200'] = 2; saveCounters(); $('#sku').value = ''; $('#sku-generate').click(); 'ok'`);
  check('me numerator te vjeter (rikthim backup-i) nuk perserit kod', await run(`$('#sku').value`) === ean(6)
    && await eanCounter() === 6, await run(`$('#sku').value`));
  await run(`$('#product-dialog').close(); 'ok'`);

  const VECTOR = '4006381333931';
  await run(`products.unshift(
      { id:'ean-vector', name:'Bateri test etikete', sku:'${VECTOR}', category:'Aksesorë', quantity:2, minimum:0, price:500, salePrice:1500 },
      { id:'ean-bad', name:'Shifer kontrolli e gabuar', sku:'4006381333932', category:'Aksesorë', quantity:1, minimum:0, price:0, salePrice:10 });
    save(); $('#search').value = ''; $('#category-filter').value = ''; renderInventory(); 'ok'`);
  check('4006381333931 eshte EAN-13 i vlefshem, ...932 dhe kodet tekst jo', eanCheck('400638133393') === '1'
    && await run(`isEan13('${VECTOR}') && !isEan13('4006381333932') && !isEan13('CHG-USB-C-20W') && !isEan13('400638133393')`));
  const rows = await run(`(() => { const has = id => !!$('#product-list [data-action="label"][data-id="' + id + '"]');
    return { vector: has('ean-vector'), generated: has(products.find(p => p.sku === '${gen5}').id), bad: has('ean-bad'),
             text: products.filter(p => !isEan13(p.sku)).length > 0 && products.filter(p => !isEan13(p.sku)).every(p => !has(p.id)) }; })()`);
  check('butoni i etiketes del te rreshti per EAN-13 (i prodhuesit dhe i gjeneruari)', rows.vector && rows.generated, rows);
  check('butoni i etiketes del edhe per kodet tekst dhe te tjerat', rows.bad && !rows.text, rows);

  const printedBeforeLabel = await run(`window.__printed`);
  await run(`$('#product-list [data-action="label"][data-id="ean-vector"]').click(); 'ok'`);
  const lbl = await run(`(() => { const svg = $('#label-bars svg'), bars = [...svg.querySelectorAll('rect')], bits = Array(95).fill('0');
    let minX = 999, maxX = 0;
    bars.forEach(r => { const x = Number(r.getAttribute('x')) - 11, w = Number(r.getAttribute('width'));
      minX = Math.min(minX, x); maxX = Math.max(maxX, x + w); for (let i = 0; i < w; i++) bits[x + i] = '1'; });
    const texts = [...svg.querySelectorAll('text')];
    return { open: $('#label-dialog').open, name: $('#label-name').textContent, text: $('#label').textContent, price: money(1500),
      bits: bits.join(''), minX, maxX, viewBox: svg.getAttribute('viewBox'), digits: texts.map(t => t.textContent).join(''),
      groups: [texts[0].textContent, texts.slice(1, 7).map(t => t.textContent).join(''), texts.slice(7).map(t => t.textContent).join('')],
      firstX: Number(texts[0].getAttribute('x')), guardTaller: Number(bars[0].getAttribute('height')) > Number(bars[2].getAttribute('height')),
      printed: window.__printed }; })()`);
  // Modulet e pritura, nga tabelat e standardit: 4 -> LGLLGG per 0 0 6 3 8 1, pastaj R per 3 3 3 9 3 1
  const EXPECT = '101' + '0001101' + '0100111' + '0101111' + '0111101' + '0001001' + '0110011'
    + '01010' + '1000010' + '1000010' + '1000010' + '1110100' + '1000010' + '1100110' + '101';
  check('etiketa hapet me emrin, pa cmim', lbl.open && lbl.name === 'Bateri test etikete'
    && !lbl.text.includes('Lek') && !lbl.text.includes(lbl.price), lbl);
  check('shiritat e 4006381333931 jane modul per modul EAN-13', lbl.bits === EXPECT, { got: lbl.bits, want: EXPECT });
  check('zona e qete: 11 module majtas, 7 djathtas', lbl.minX === 0 && lbl.maxX === 95 && lbl.viewBox === '0 0 113 64', lbl);
  check('shifrat poshte shiritave: 4 006381 333931', lbl.digits === VECTOR && lbl.firstX < 11
    && lbl.groups.join(' ') === '4 006381 333931', lbl.groups);
  check('shiritat mbrojtes zbresin me poshte', lbl.guardTaller);
  check('etiketa nuk shkon te printeri pa shtypur butonin', lbl.printed === printedBeforeLabel, lbl.printed);

  // Si pas nje fature te printuar ne A4: etiketa duhet te kaloje ne 40x30mm
  await run(`(() => { let s = document.getElementById('receipt-page-size');
    if (!s) { s = document.createElement('style'); s.id = 'receipt-page-size'; document.head.appendChild(s); }
    s.textContent = '@media print{@page{size:A4;margin:14mm}}'; document.body.classList.add('print-a4');
    $('#label-print').click(); return 'ok'; })()`);
  const lp = await run(`({ printed: window.__printed, open: $('#label-dialog').open,
    a4: document.body.classList.contains('print-a4'), page: $('#receipt-page-size').textContent })`);
  check('Printo etiketën shtyp nje here, ne 40x30mm (jo A4)', lp.printed === printedBeforeLabel + 1 && lp.open && !lp.a4 && lp.page.includes('size:40mm 30mm'), lp);

  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  await run(`$('#receipt-dialog').showModal(); 'ok'`);   // edhe me faturen hapur, ne leter del vetem etiketa
  await dbg.sendCommand('Emulation.setEmulatedMedia', { media: 'print' });
  const pm = await run(`({ label: getComputedStyle($('#label-dialog')).display, head: getComputedStyle($('#label-dialog .modal-head')).display,
    actions: getComputedStyle($('#label-dialog .modal-actions')).display, receipt: getComputedStyle($('#receipt-dialog')).display,
    shell: getComputedStyle($('#app-shell')).display, width: $('#label').getBoundingClientRect().width,
    bars: $('#label-bars svg').getBoundingClientRect().width, border: getComputedStyle($('#label')).borderTopStyle })`);
  check('ne leter del vetem etiketa: pa koke, pa butona, pa faturen', pm.label === 'block' && pm.head === 'none'
    && pm.actions === 'none' && pm.receipt === 'none' && pm.shell === 'none', pm);
  check('etiketa 40mm, barkodi 28,25mm (moduli 0,25mm)', Math.abs(pm.width - 40 * 96 / 25.4) < 1
    && Math.abs(pm.bars - 28.25 * 96 / 25.4) < 1 && pm.border === 'none', pm);
  await run(`$('#receipt-dialog').close(); $('.close-label').click(); 'ok'`);
  const back = await run(`({ closed: !$('#label-dialog').open,
    receipt: ($('#receipt-dialog').showModal(), getComputedStyle($('#receipt-dialog')).display),
    label: getComputedStyle($('#label-dialog')).display })`);
  await dbg.sendCommand('Emulation.setEmulatedMedia', { media: '' });
  dbg.detach();
  await run(`$('#receipt-dialog').close(); 'ok'`);
  check('pas mbylljes se etiketes, fatura printohet perseri vete', back.closed && back.receipt === 'block' && back.label === 'none', back);
  check('asnje confirm()/alert() native te barcode-i dhe etiketa', await run(`window.__native.length === 0`), await run(`window.__native`));

  }

  console.log(fails === 0 ? '\n==== TE GJITHA TESTET KALUAN ====' : `\n==== ${fails} TESTE DESHTUAN ====`);
  app.exit(fails === 0 ? 0 : 1);
}).catch(err => { console.error('GABIM NE TEST:', err); app.exit(2); });
