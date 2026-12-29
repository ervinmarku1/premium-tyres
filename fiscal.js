/* ============================================================================
   fiscal.js — pika e lidhjes me programin e fiskalizimit
   ----------------------------------------------------------------------------
   Këtu rregullohet vetëm KOMUNIKIMI me programin e fiskalizimit. Njihen dy
   mënyra, sipas adresës së konfiguruar:

   1. pos.al (Integration API) — kur adresa është e pos.al-it, p.sh.
        https://pos-al.ew.r.appspot.com/integrations/invoice
      Dokumentacioni: https://documenter.getpostman.com/view/24433887/2sAXxWZ99H
      Header-at:  x-auth-type: API_KEY · x-api-key: <token> · x-shop-id: <dyqani>
      Kërkesa:    { shopId, orderId, order: { items, currency, exchangeRate, options } }
      Përgjigja:  { order, seller, fisc: { iic, fic, url, invNum, tcrCode, ... } }
      Fatura offline (fisc.isOffline) NUK dërgohet dy herë: pos.al e riprovon vetë
      çdo 30 minuta; statusi pyetet me orderId.

   2. Program tjetër (p.sh. një .exe lokal) — kontrata e thjeshtë e mëparshme:
      Kërkesa  (POST, JSON):  { invoice, date, total, payment, comment, seller,
                                businessUnit, operatorCode, items: [...] }
      Përgjigja (JSON):       { receipt: "<teksti i faturës>", nivf, nslf, qr }
      Emrat alternativë të fushave kapen automatikisht. Tekst i thatë
      (text/plain) merret i tërë si faturë.

   Konfigurimi ruhet në localStorage (dritarja Fiskalizimi):
     Fiscal.setConfig({ enabled: true, url: '...', token: '...', shopId: '...' })
   ========================================================================== */
(function () {
  'use strict';

  const CONFIG_KEY = 'autoservis-fiscal-config-v1';
  const POSAL_BASE = 'https://pos-al.ew.r.appspot.com';
  const POSAL_ENDPOINT = POSAL_BASE + '/integrations/invoice';
  const DEFAULTS = {
    enabled: false,
    url: '',
    token: '',
    shopId: '',         // ID e dyqanit te ofruesi (pos.al e kerkon: MISSING_SHOP_ID)
    method: 'POST',
    businessUnit: '',   // kodi i vendit të ushtrimit të aktivitetit
    operatorCode: '',   // kodi i operatorit
    tcr: '',            // kodi i arkes, shtypet ne fature
    timeoutMs: 15000,
    receiptField: ''
  };

  function getConfig() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null'); } catch { saved = null; }
    return { ...DEFAULTS, ...(saved || {}) };
  }

  function setConfig(patch) {
    const next = { ...getConfig(), ...(patch || {}) };
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)); }
    catch (error) { return { ok: false, message: 'Konfigurimi nuk u ruajt: ' + error.message }; }
    return { ok: true, config: next };
  }

  /* Adresa duhet te jete e plote. Nje fjale e thate si "auto-servis" shfletuesi
     e lexon si rruge te vete faqes (http://127.0.0.1:8000/auto-servis), pra
     kerkesa nuk del fare te ofruesi. */
  function isValidUrl(url) {
    return /^https?:\/\/[^\s/?#]+/i.test(String(url || '').trim());
  }
  function urlProblem(config) {
    if (!config.url) return 'Mungon adresa e API-së.';
    if (isValidUrl(config.url)) return '';
    return 'Adresa e API-së "' + config.url + '" nuk është adresë: duhet të fillojë me https:// '
      + '(p.sh. ' + POSAL_ENDPOINT + '). Nëse është ID e dyqanit, vendose te fusha "ID e dyqanit".';
  }

  /* Baza e pos.al-it nga adresa e konfiguruar. Faqja https://pos.al (ose
     https://pos.al/api) nuk fiskalizon: per to perdoret adresa e dokumentuar. */
  function posalBase(config) {
    const url = String(config.url || '').trim();
    const own = /^(https?:\/\/[^\s?#]+?)\/integrations\/invoice\/?$/i.exec(url);
    if (own) return own[1];
    if (/^https?:\/\/(www\.)?pos\.al(\/|$)/i.test(url) || /^https?:\/\/pos-al\.ew\.r\.appspot\.com(\/|$)/i.test(url)) return POSAL_BASE;
    return '';
  }
  function isPosal(config) { return Boolean(posalBase(config)); }

  /* Gjithcka qe pengon dergimin, me fjale qe arketari i kupton. */
  function configProblem(config) {
    const problem = urlProblem(config);
    if (problem) return problem;
    if (isPosal(config)) {
      if (!config.shopId) return 'Mungon ID e dyqanit: pos.al e kërkon (emri i dyqanit te pos.al).';
      if (!config.token) return 'Mungon token-i (API key) që jep pos.al.';
    }
    return '';
  }

  /* ID-ja e dyqanit shkon si header x-shop-id dhe si fushe shopId: pos.al e
     njeh ne te dyja menyrat (u provua me 4 dhjetor 2026). */
  function authHeaders(config) {
    const headers = {};
    if (config.token) headers.Authorization = config.token;
    if (config.shopId) headers['x-shop-id'] = config.shopId;
    return headers;
  }
  /* pos.al: celesi shkon te x-api-key, i thate (pa "Bearer"). */
  function posalHeaders(config) {
    const headers = { 'x-auth-type': 'API_KEY' };
    const key = String(config.token || '').replace(/^Bearer\s+/i, '').trim();
    if (key) headers['x-api-key'] = key;
    if (config.shopId) headers['x-shop-id'] = config.shopId;
    return headers;
  }

  /* Nje thirrje me afat. Kthen { response, text, data } ose hedh gabim. */
  async function request(url, init, limit) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limit);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      const text = await response.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { response, text, data };
    } finally { clearTimeout(timer); }
  }

  /* Gabimi tregohet me fjalet e vete API-se, p.sh. pos.al:
     {"status":"ERROR","code":"MISSING_SHOP_ID","message":"Shop ID is required."} */
  function apiErrorOf(data) {
    if (!data || typeof data !== 'object') return '';
    if (String(data.status).toUpperCase() !== 'ERROR' && !data.error) return '';
    const message = typeof data.message === 'string' ? data.message
      : typeof data.error === 'string' ? data.error
      : data.error && data.error.message ? data.error.message : '';
    /* Provuar te serveri: keshtu pergjigjet pos.al kur ID-ja e dyqanit s'ekziston. */
    if (data.code === 'INSTANCE_NAME_REQUIRED') return 'ID e dyqanit nuk njihet nga pos.al: kontrollo fushën "ID e dyqanit" · INSTANCE_NAME_REQUIRED';
    return [message, data.code].filter(Boolean).map(String).join(' · ') || 'gabim pa përshkrim';
  }
  function failure(response, text, data) {
    const detail = apiErrorOf(data) || String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    return `API ktheu ${response.status}${detail ? ': ' + detail : ''}`;
  }
  function networkMessage(error, seconds) {
    return error.name === 'AbortError'
      ? 'Programi i fiskalizimit nuk u përgjigj brenda ' + seconds + ' sekondash.'
      : 'Lidhja dështoi: ' + error.message;
  }

  /* ---------------------------------------------------------------- ping --- */

  /* Prove e thjeshte: nuk leshon fature. Te pos.al lexon konfigurimin e
     certifikates (kompania, NIPT-i, TVSH-ja, Test/Prodhim, skadenca). */
  async function ping() {
    const config = getConfig();
    const problem = configProblem(config);
    if (problem) return { ok: false, message: problem };
    const limit = Math.min(Number(config.timeoutMs) || 15000, 8000);
    const seconds = Math.round(limit / 1000);

    if (isPosal(config)) {
      try {
        const { response, text, data } = await request(
          posalBase(config) + '/integrations/config/' + encodeURIComponent(config.shopId),
          { method: 'GET', headers: posalHeaders(config) }, limit);
        if (!response.ok || apiErrorOf(data)) return { ok: false, httpStatus: response.status, message: failure(response, text, data) };
        const subject = data && data.data && data.data.subject;
        if (!subject || typeof subject !== 'object') {
          return { ok: false, httpStatus: response.status, message: 'pos.al u përgjigj, por pa të dhënat e certifikatës.' };
        }
        /* TVSH-ja e regjistruar te pos.al vendos si dergohen artikujt. */
        if (typeof subject.isVat === 'boolean') setConfig({ isVat: subject.isVat });
        const test = /test/i.test(String(subject.title || ''));
        const expire = String(subject.expire || '');
        const expired = expire && expire < new Date().toISOString().slice(0, 10);
        const parts = [
          (subject.company || 'Dyqani') + (subject.tin ? ' · NIPT ' + subject.tin : ''),
          test ? 'certifikatë TEST (faturat shkojnë te mjedisi provë i tatimeve, jo të vërteta)' : 'certifikatë prodhimi',
          expire ? (expired ? 'SKADOI më ' + expire : 'skadon më ' + expire) : '',
          typeof subject.isVat === 'boolean' ? 'subjekt i TVSH-së: ' + (subject.isVat ? 'Po' : 'Jo') : ''
        ].filter(Boolean);
        if (expired) {
          return { ok: false, httpStatus: response.status, subject,
            message: 'Certifikata fiskale te pos.al ka skaduar: nuk fiskalizohet dot. ' + parts.join(' · ') };
        }
        return { ok: true, httpStatus: response.status, subject, message: 'Lidhja me pos.al u arrit: ' + parts.join(' · ') + '.' };
      } catch (error) {
        return { ok: false, message: error.name === 'AbortError'
          ? 'pos.al nuk u përgjigj brenda ' + seconds + ' sekondash.' : 'Lidhja nuk u arrit: ' + error.message };
      }
    }

    try {
      const { response } = await request(config.url, { method: 'GET', headers: authHeaders(config) }, limit);
      /* Nje faqe web (HTML) do te thote qe adresa eshte e nje faqeje, jo e
         API-se se fiskalizimit. Ajo pergjigjet, por nuk fiskalizon dot asgje. */
      const type = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
      if (/text\/html/i.test(type)) {
        return { ok: false, httpStatus: response.status,
          message: 'Adresa përgjigjet (HTTP ' + response.status + '), por kthen një faqe web, jo API fiskalizimi. '
            + 'Duhet adresa e saktë e endpoint-it dhe formati i kërkesës nga ofruesi i programit.' };
      }
      /* Nje 404 ose 405 eshte gjithashtu pergjigje — programi eshte aty. */
      return { ok: true, httpStatus: response.status,
        message: 'Programi i fiskalizimit përgjigjet (HTTP ' + response.status + ').' };
    } catch (error) {
      return { ok: false, message: error.name === 'AbortError'
        ? 'Nuk u përgjigj brenda ' + seconds + ' sekondash.'
        : 'Lidhja nuk u arrit: ' + error.message };
    }
  }

  function isConfigured() {
    const config = getConfig();
    return Boolean(config.enabled && !configProblem(config));
  }

  /* --------------------------------------------------------------- pos.al --- */

  const round = (value, digits) => Number((Number(value) || 0).toFixed(digits));

  /* Fatura ne formatin e pos.al ("Cash Invoice"). Cmimi ne program eshte cmimi
     perfundimtar; per subjekt TVSH-je ndahet ne cmim pa TVSH + TVSH. Karta eshte
     pagese "me para ne dore" (invoiceType CASH, paymentMethod CARD). */
  function posalPayload(sale, config, options) {
    const vat = typeof config.isVat === 'boolean' ? config.isVat : Boolean(options.vatSubject);
    const rate = vat ? Math.round((Number(options.vatRate) || 0.2) * 100) : 0;
    const order = {
      items: (sale.items || []).map(item => {
        const qty = Number(item.qty) || 0, price = Number(item.price) || 0;
        const row = {
          quantity: qty,
          priceWithoutTax: vat ? round(price / (1 + rate / 100), 7) : round(price, 2),
          tax: vat,
          taxRate: rate,
          taxType: vat ? String(rate) : 'TAX_FREE',
          totalWithTax: round(qty * price, 2),
          name: String(item.name || ''),
          unit: 'XPP',               // cope (kodet e njesive te tatimeve)
          discount: 0
        };
        if (item.sku) row.code = String(item.sku);
        return row;
      }),
      currency: options.currency || 'ALL',
      exchangeRate: 1,
      options: {
        isEinvoice: false,
        invoiceType: 'CASH',
        paymentMethod: sale.paymentMethod === 'card' ? 'CARD' : 'BANKNOTE',
        invoiceOption: 'NONE'
      }
    };
    if (sale.comment) order.notes = String(sale.comment);
    return { shopId: config.shopId, orderId: String(sale.id), order };
  }

  /* Kodet nga pergjigjja: fisc.iic = NSLF, fisc.fic = NIVF, fisc.url = QR.
     Fatura eshte e fiskalizuar kur ka fic dhe s'ka isOffline. */
  function readPosal(data) {
    const fisc = data && typeof data === 'object' && (data.fisc || (data.data && data.data.fisc));
    if (!fisc || typeof fisc !== 'object') return null;
    const offline = Boolean(fisc.isOffline) || !fisc.fic;
    return {
      ok: true, status: offline ? 'offline' : 'sent', receipt: '',
      nslf: String(fisc.iic || ''), nivf: String(fisc.fic || ''), qr: String(fisc.url || ''),
      tcr: String(fisc.tcrCode || ''), invNum: String(fisc.invNum || ''),
      operatorCode: String(fisc.operatorCode || ''), businessUnit: String(fisc.businessUnitCode || ''),
      issued: String(fisc.issueDateTime || ''), total: Number(fisc.totPrice)
    };
  }
  function sameTotal(found, sale) {
    return !Number.isFinite(found.total) || Math.abs(found.total - (Number(sale.total) || 0)) < 0.01;
  }

  async function posalFiscalize(sale, config, options) {
    const base = posalBase(config);
    const headers = posalHeaders(config);
    const limit = Number(config.timeoutMs) || 15000;
    const seconds = Math.round(limit / 1000);

    /* Riprovim: kerkesa e meparshme mund te kete arritur te pos.al edhe pa
       pergjigje (afati, rrjeti) ose fatura eshte offline. pos.al thote: mos e
       dergo dy here — pyet me orderId. Nje fature dy here te tatimet eshte me
       keq se nje fature qe pret. */
    if (sale.fiscalSentAt) {
      let check;
      try {
        check = await request(base + '/integrations/invoice/check/order/' + encodeURIComponent(config.shopId)
          + '/' + encodeURIComponent(String(sale.id)), { method: 'GET', headers }, limit);
      } catch (error) {
        return { ok: false, status: 'error',
          message: 'Statusi i faturës te pos.al nuk u kontrollua (' + networkMessage(error, seconds)
            + '). Nuk u ridërgua, që të mos lëshohet dy herë.' };
      }
      const found = check.response.ok ? readPosal(check.data) : null;
      if (found) {
        if (!sameTotal(found, sale)) {
          return { ok: false, status: 'error', raw: check.text,
            message: 'Te pos.al ekziston tashmë një faturë me numrin ' + sale.id + ', por me total tjetër ('
              + found.total + '). Nuk u ridërgua.' };
        }
        return { ...found, raw: check.text };
      }
      if (check.response.status >= 500 || [401, 403, 408, 429].includes(check.response.status)
        || (check.data && check.data.code === 'INSTANCE_NAME_REQUIRED')) {
        return { ok: false, status: 'error', raw: check.text,
          message: 'Statusi i faturës nuk u kontrollua: ' + failure(check.response, check.text, check.data) + '. Nuk u ridërgua.' };
      }
      /* Nuk u gjet: fatura s'ka arritur kurre te pos.al, dergohet tani. */
    }

    const timeoutHeader = String(Math.max(3000, Math.min(10000, limit - 4000)));
    if (typeof options.onSend === 'function') options.onSend();
    try {
      const { response, text, data } = await request(base + '/integrations/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers, 'x-timeout': timeoutHeader },
        body: JSON.stringify(posalPayload(sale, config, options))
      }, limit);
      if (!response.ok || apiErrorOf(data)) return { ok: false, status: 'error', message: failure(response, text, data), raw: text };
      const found = readPosal(data);
      if (!found) {
        return { ok: false, status: 'error', raw: text,
          message: 'pos.al u përgjigj pa kodet fiskale (fisc). Fushat e kthyera: '
            + (data && typeof data === 'object' ? Object.keys(data).join(', ') : 'asnjë') };
      }
      return { ...found, raw: text };
    } catch (error) {
      return { ok: false, status: 'error', message: networkMessage(error, seconds) };
    }
  }

  /* ------------------------------------------------------ program tjeter --- */

  /* Kërkon një vlerë nëpër emra alternativë, edhe një nivel brenda (data/result). */
  function pick(payload, names) {
    if (!payload || typeof payload !== 'object') return '';
    for (const name of names) {
      if (payload[name] !== undefined && payload[name] !== null && payload[name] !== '') return payload[name];
    }
    for (const nested of ['fisc', 'data', 'result', 'invoice', 'response']) {
      const inner = payload[nested];
      if (inner && typeof inner === 'object') {
        for (const name of names) {
          if (inner[name] !== undefined && inner[name] !== null && inner[name] !== '') return inner[name];
        }
      }
    }
    return '';
  }

  function buildPayload(sale, config) {
    return {
      invoice: sale.id,
      date: sale.date,
      total: sale.total,
      payment: sale.payment,
      comment: sale.comment || '',
      seller: sale.sellerName || sale.sellerUsername || '',
      sellerUsername: sale.sellerUsername || '',
      shopId: config.shopId || '',
      businessUnit: config.businessUnit || '',
      operatorCode: config.operatorCode || '',
      tcr: config.tcr || '',
      /* Menyra e pageses: karta eshte pagese "me para ne dore" (CASH). */
      paymentMethod: sale.paymentMethod === 'card' ? 'card' : 'cash',
      invoiceType: 'CASH',
      items: (sale.items || []).map(item => ({
        name: item.name,
        sku: item.sku || '',
        qty: item.qty,
        price: item.price,
        total: Number((item.qty * item.price).toFixed(2))
      }))
    };
  }

  async function genericFiscalize(sale, config) {
    const limit = Number(config.timeoutMs) || 15000;
    try {
      // Token-i dergohet ashtu si shkruhet: disa programe duan "Bearer xyz",
      // te tjere vetem celesin e thate. Kete e vendos ai qe e konfiguron.
      const { response, text, data } = await request(config.url, {
        method: config.method || 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain', ...authHeaders(config) },
        body: JSON.stringify(buildPayload(sale, config))
      }, limit);
      if (!response.ok || apiErrorOf(data)) return { ok: false, status: 'error', message: failure(response, text, data), raw: text };

      // Tekst i thatë → e gjithë përgjigja është fatura.
      if (data === null) {
        const receipt = text.trim();
        if (!receipt) return { ok: false, status: 'error', message: 'API ktheu përgjigje bosh.' };
        return { ok: true, status: 'sent', receipt, nivf: '', nslf: '', qr: '', raw: text };
      }

      const fields = config.receiptField
        ? [config.receiptField, 'receipt', 'receiptText', 'print', 'body', 'text', 'content']
        : ['receipt', 'receiptText', 'printText', 'print', 'body', 'text', 'content', 'escpos'];
      const receipt = String(pick(data, fields) || '').trim();
      const nivf = String(pick(data, ['nivf', 'NIVF', 'fic', 'FIC']) || '');
      const nslf = String(pick(data, ['nslf', 'NSLF', 'iic', 'IIC']) || '');
      const qr = String(pick(data, ['qr', 'qrCode', 'qrUrl', 'qr_url', 'link', 'url']) || '');
      /* TCR-ja e kthyer nga programi ka perparesi ndaj asaj te konfiguruar. */
      const tcr = String(pick(data, ['tcr', 'TCR', 'tcrCode', 'cashRegister']) || '');
      const invNum = String(pick(data, ['invNum', 'invoiceNumber']) || '');

      /* Shume programe fiskalizimi nuk kthejne fare tekst fature: kthejne vetem
         kodet (NIVF/NSLF) dhe linkun e verifikimit. Ajo eshte pergjigje e sakte,
         jo gabim — faturen e shtyp atehere ky program, me kodet brenda. */
      if (!receipt && !nivf && !nslf) {
        return {
          ok: false, status: 'error',
          message: 'Përgjigja nuk përmbante as faturën as kodet fiskale. Fushat e kthyera: ' + Object.keys(data).join(', '),
          raw: text
        };
      }
      return { ok: true, status: 'sent', receipt, nivf, nslf, qr, tcr, invNum, raw: text };
    } catch (error) {
      return { ok: false, status: 'error', message: networkMessage(error, Math.round(limit / 1000)) };
    }
  }

  /* Dërgon faturën për fiskalizim. NUK hedh gabim: kthen gjithmonë një objekt,
     që shitja e regjistruar të mos bllokohet kurrë nga rrjeti apo API-ja.
     options: { vatSubject, vatRate, currency, onSend } — onSend thirret pak para
     se fatura te dale nga kompjuteri (qe nje riprovim te pyese me pare). */
  async function fiscalize(sale, options) {
    const config = getConfig();
    if (!config.enabled || !config.url) {
      return { ok: false, status: 'not-configured', message: 'Programi i fiskalizimit nuk është konfiguruar.' };
    }
    const problem = configProblem(config);
    if (problem) return { ok: false, status: 'error', message: problem };
    return isPosal(config)
      ? posalFiscalize(sale, config, options || {})
      : genericFiscalize(sale, config);
  }

  window.Fiscal = {
    getConfig, setConfig, isConfigured, isValidUrl, urlProblem, configProblem, isPosal,
    ping, fiscalize, CONFIG_KEY, POSAL_ENDPOINT
  };
})();
