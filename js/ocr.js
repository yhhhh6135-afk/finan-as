/* Finanças — ler despesas a partir de fotos (OCR no próprio telemóvel, com Tesseract).
   Os ficheiros de leitura (cerca de 5 MB) só se descarregam na primeira utilização
   e ficam guardados pelo service worker para funcionar sem internet.
   A imagem nunca sai do telemóvel. */
(function () {
  const base = new URL('ocr/', location.href).href;
  let workerP = null, prog = null;

  const simd = () => { try { return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11])); } catch { return false; } };
  const blobURL = async u => { const r = await fetch(u); if (!r.ok) throw new Error('download ' + r.status); return URL.createObjectURL(new Blob([await r.blob()], { type: 'text/javascript' })) + '#' + u.split('/').pop(); };
  const loadScript = u => new Promise((res, rej) => { if (self.Tesseract) return res(); const s = document.createElement('script'); s.src = u; s.onload = res; s.onerror = () => rej(new Error('script')); document.head.append(s); });

  function getWorker() {
    if (!workerP) workerP = (async () => {
      prog && prog({ status: 'a preparar', progress: 0 });
      await loadScript(base + 'tesseract.min.js');
      const core = simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
      const [w, c] = await Promise.all([blobURL(base + 'worker.min.js'), blobURL(base + core)]);
      return Tesseract.createWorker('por', 1, {
        workerPath: w, corePath: c, workerBlobURL: false,
        langPath: base.replace(/\/$/, ''), logger: m => prog && prog(m)
      });
    })().catch(e => { workerP = null; throw e; });
    return workerP;
  }

  // Prepara a foto: roda segundo o EXIF, ajusta o tamanho, passa a cinzento e
  // inverte as cores quando o fundo é escuro (prints de apps em modo escuro).
  async function prep(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const W = bmp.width, H = bmp.height, k = Math.min(1, 2200 / Math.max(W, H)) * (Math.max(W, H) < 1000 ? 2 : 1);
    const cv = document.createElement('canvas'); cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const im = g.getImageData(0, 0, cv.width, cv.height), d = im.data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; d[i] = d[i + 1] = d[i + 2] = y; sum += y; }
    if (sum / (d.length / 4) < 110) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
    g.putImageData(im, 0, 0);
    return cv;
  }

  async function read(file, onProgress) {
    prog = onProgress;
    const [w, cv] = await Promise.all([getWorker(), prep(file)]);
    const { data } = await w.recognize(cv);
    prog = null;
    return data.text || '';
  }

  // ---------- interpretar o texto ----------
  const MESES = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
  const p2 = n => String(n).padStart(2, '0');
  const ds = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const AMT = /([+\-−–]?)\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)[,.](\d{2})(?!\d)\s*€?/g;
  const toNum = (i, c) => +(i.replace(/[.\s]/g, '') + '.' + c);
  const amounts = l => [...l.matchAll(AMT)].map(m => ({ v: toNum(m[2], m[3]), sign: m[1] ? (m[1] === '+' ? 1 : -1) : 0, i: m.index }));

  const CATS = [
    [/uber\s*eats|glovo|bolt\s*food|mcdonald|burger|kfc|pizza|telepizza|continente|pingo\s*doce|lidl|aldi|meu\s*super|mercadona|intermarch|minipre|supermerc|sá\s*super|padaria|pastelaria|caf[eé]\b|restaurante|snack|talho/i, 'Alimentação'],
    [/\buber\b|\bbolt\b|repsol|galp|\bbp\b|cepsa|prio\b|combust|gasolin|gas[oó]leo|t[aá]xi|horários|autocarro|estacionamento|parque|via\s*verde|portagem/i, 'Transporte'],
    [/farm[aá]cia|cl[ií]nica|hospital|dentist|[oó]ptica|sa[uú]de/i, 'Saúde'],
    [/netflix|spotify|disney|hbo|cinema|nos\s*cinemas|steam|playstation|bar\b|discoteca/i, 'Lazer'],
    [/\bmeo\b|\bnos\b|vodafone|digi\b|nowo/i, 'Comunicações'],
    [/zara|primark|h\s*&\s*m|pull\s*&?\s*bear|bershka|decathlon|sport\s*zone|cal[cç]ado/i, 'Vestuário'],
    [/seguro|fidelidade|tranquilidade|allianz|generali/i, 'Seguros'],
    [/escola|universidade|livraria|fnac|bertrand|propina/i, 'Educação']
  ];
  const guessCat = n => (CATS.find(([r]) => r.test(n)) || [0, 'Outros'])[1];
  const RECEIPT = /\b(total|nif|n\.?\s*i\.?\s*f|iva|fatura|factura|tal[aã]o|atcud|contribuinte|numer[aá]rio|troco|multibanco|qtd|pre[cç]o)\b/gi;
  const clean = s => s.replace(/[|_*#~=<>«»“”"]+/g, ' ').replace(/\s+/g, ' ').trim();
  const nice = s => s.length > 2 && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : s;

  function parse(text, today) {
    const T = today ? new Date(today + 'T12:00') : new Date();
    const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
    const score = (text.match(RECEIPT) || []).length;
    const hdr = /^(hoje|ontem|anteontem|(\d{1,2})\s+de\s+([a-zç]{3})[a-zç]*(?:\s+de\s+(\d{4}))?)\b/i;
    const nHdr = lines.filter(l => hdr.test(l)).length;
    if (score >= 2 && nHdr === 0) return parseReceipt(lines, T);
    return parseList(lines, T, hdr);
  }

  function parseList(lines, T, hdr) {
    const out = []; let cur = null, pend = '';
    for (const l of lines) {
      const h = l.match(hdr);
      if (h) {
        const k = h[1].toLowerCase(), d = new Date(T);
        if (k === 'ontem') d.setDate(d.getDate() - 1);
        else if (k === 'anteontem') d.setDate(d.getDate() - 2);
        else if (h[2]) {
          const m = MESES[h[3].toLowerCase().slice(0, 3)];
          if (m == null) continue;
          d.setFullYear(+(h[4] || T.getFullYear()), m, +h[2]);
          if (!h[4] && d > T) d.setFullYear(d.getFullYear() - 1);
        }
        cur = ds(d); pend = ''; continue;
      }
      if (/saldo|pesquisar|dispon[ií]vel/i.test(l)) { pend = ''; continue; }
      if (/^\d{1,2}[:h]\d{2}$/.test(l)) continue;
      const a = amounts(l);
      if (!a.length) { if (/[a-zà-ú]{2}/i.test(l)) pend = l; continue; }
      if (!cur && !a[0].sign) continue; // valor solto antes de qualquer data (ex.: saldo)
      const x = a[a.length - 1];
      let name = clean(l.slice(0, x.i).replace(/\d{1,2}:\d{2}/g, '').replace(/^[^A-Za-zÀ-ú0-9]+/, ''));
      name = name.replace(/^(\S{1,2}\s+)+(?=\S{3})/, ''); // restos de logótipos (ex.: "Mm McDonald's")
      if (!/[a-zà-ú]{2}/i.test(name)) name = pend;
      pend = '';
      if (!name || !(x.v > 0)) continue;
      out.push({ name: nice(name), value: x.v, date: cur || ds(T), kind: x.sign > 0 ? 'in' : 'out', cat: guessCat(name) });
    }
    return { type: 'lista', items: out };
  }

  function parseReceipt(lines, T) {
    let total = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!/total|a\s*pagar/i.test(l) || /sub\s*-?total|iva|artigos|qtd|base/i.test(l)) continue;
      const a = amounts(l).length ? amounts(l) : amounts(lines[i + 1] || '');
      if (a.length) total = a[a.length - 1].v;
    }
    if (total == null) { const all = lines.flatMap(amounts).map(a => a.v).filter(v => v < 100000); if (all.length) total = Math.max(...all); }
    let date = null;
    for (const l of lines) {
      let m = l.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/);
      if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3], d = new Date(y, +m[2] - 1, +m[1]); if (d.getMonth() === +m[2] - 1 && d <= T) { date = ds(d); break; } }
      m = l.match(/\b(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/);
      if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3]); if (d <= T) { date = ds(d); break; } }
    }
    const name = lines.slice(0, 6).find(l => /[a-zà-ú]{3}/i.test(l) && !/nif|contribuinte|rua|av\.|avenida|tel|fatura|factura|tal[aã]o|www|@|\d{4}-\d{3}/i.test(l)) || 'Compra';
    const nm = nice(clean(name.split(/\s[-–]\s|,\s*s\.?\s*a\.?$|\blda\b/i)[0].replace(/[^A-Za-zÀ-ú0-9&'.\s-]/g, ' '))).slice(0, 40);
    return { type: 'fatura', items: total ? [{ name: nm, value: total, date: date || ds(T), kind: 'out', cat: guessCat(lines.slice(0, 8).join(' ')) }] : [] };
  }

  self.GFOCR = { read, parse, guessCat };
})();
