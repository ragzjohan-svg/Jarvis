/* IVA commission contract: PDF helpers shared by Jarvis (index.html) and the signing page (sign.html).
   Public file: it holds no secrets and no personal data. It only writes text and pictures onto the attorney's PDF
   and never changes the attorney's wording. Needs pdf-lib (loaded from cdnjs when first used). */
(function (root) {
  'use strict';
  var PDFLIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
  var INK = null;

  function loadLib() {
    if (root.PDFLib) return Promise.resolve(root.PDFLib);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = PDFLIB_URL;
      s.onload = function () { root.PDFLib ? resolve(root.PDFLib) : reject(new Error('pdf-lib did not start')); };
      s.onerror = function () { reject(new Error('pdf-lib could not be loaded (check the internet connection)')); };
      document.head.appendChild(s);
    });
  }

  function money(n) {   // 12000 -> "12 000.00"
    var f = Number(n).toFixed(2).split('.');
    return f[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + '.' + f[1];
  }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function b64ToBytes(b64) {
    var bin = atob(String(b64).replace(/\s+/g, '')), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function sha256Hex(bytes) {
    return crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }

  // Text the standard PDF font can print: anything else becomes "?"
  function safe(font, s) {
    s = String(s == null ? '' : s).replace(/[\u0000-\u001f]+/g, ' ');
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      try { font.widthOfTextAtSize(ch, 10); out += ch; } catch (e) { out += '?'; }
    }
    return out;
  }
  function fit(font, text, size, maxW) {   // shrink the size until it fits the blank, down to 6.5
    while (size > 6.5 && font.widthOfTextAtSize(text, size) > maxW) size -= 0.5;
    return size;
  }
  function wrapTo(font, text, size, widths) {   // [line1 width, line2 width ...] -> lines (last line is cut if it still does not fit)
    var words = String(text).split(/\s+/), lines = [], cur = '', li = 0;
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (font.widthOfTextAtSize(t, size) <= widths[Math.min(li, widths.length - 1)] || !cur) cur = t;
      else { lines.push(cur); li++; cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  // top coordinates are the "bottom" of the blank's text line as measured on the attorney's PDF (pdfplumber), in points from the top
  var POS = {
    clientName: { p: 0, x: 236, bottom: 604.1, w: 200 },
    clientId:   { p: 0, x: 332, bottom: 620.1, w: 114 },
    prop1:      { p: 1, x: 106, bottom: 113.2, w: 452 },
    prop2:      { p: 1, x: 106, bottom: 127.0, w: 236 },
    payAmount:  { p: 1, x: 106, bottom: 306.5, w: 130 },
    clause1:    { p: 1, x: 342, bottom: 485.5, w: 64 },
    clause4:    { p: 1, x: 271, bottom: 748.0, w: 86 },
    agentAddr:  { p: 1, x: 211, bottom: 554.7, w: 284 },
    agentTel:   { p: 1, x: 187, bottom: 568.4, w: 306 },
    agentMail:  { p: 1, x: 199, bottom: 582.3, w: 292 },
    clientAddr: { p: 1, x: 211, bottom: 623.6, w: 284 },
    clientTel:  { p: 1, x: 187, bottom: 637.3, w: 306 },
    clientMail: { p: 1, x: 199, bottom: 651.2, w: 292 }
  };
  // page 3, one block per side: place, day, month + year, signature box
  var SIGN = {
    agent:  { place: { x: 225, bottom: 416.9, w: 104 }, day: { x: 372, bottom: 416.9 }, my: { x: 424, bottom: 417.0, w: 98 }, sig: { x: 92, top: 418, w: 72, h: 26 } },
    client: { place: { x: 225, bottom: 527.1, w: 104 }, day: { x: 372, bottom: 527.1 }, my: { x: 424, bottom: 527.1, w: 98 }, sig: { x: 92, top: 528, w: 72, h: 26 } }
  };

  function drawAt(page, font, rgb, spot, text, size) {
    var H = page.getHeight();
    text = safe(font, text); if (!text) return;
    var sz = fit(font, text, size || 10, spot.w || 400);
    page.drawText(text, { x: spot.x, y: H - spot.bottom + 4, size: sz, font: font, color: rgb });
  }

  // d = { clientName, clientId, property, amount, agent:{address,tel,email}, client:{address,tel,email} } -> Uint8Array
  function fillPrepared(templateBytes, d) {
    return loadLib().then(function (L) {
      return L.PDFDocument.load(templateBytes).then(function (doc) {
        return doc.embedFont(L.StandardFonts.Helvetica).then(function (font) {
          var pages = doc.getPages(), ink = L.rgb(0.05, 0.12, 0.5);
          function put(k, text, size) { drawAt(pages[POS[k].p], font, ink, { x: POS[k].x, bottom: POS[k].bottom, w: POS[k].w }, text, size); }
          put('clientName', d.clientName, 11);
          put('clientId', d.clientId, 10);
          var prop = safe(font, d.property), lines = wrapTo(font, prop, 9, [POS.prop1.w, POS.prop2.w]);
          put('prop1', lines[0] || '', 9);
          if (lines.length > 1) put('prop2', lines.slice(1).join(' '), 9);
          var amt = money(d.amount);
          put('payAmount', 'R ' + amt, 10); put('clause1', amt, 10); put('clause4', amt, 10);
          put('agentAddr', d.agent.address, 9.5); put('agentTel', d.agent.tel, 9.5); put('agentMail', d.agent.email, 9.5);
          put('clientAddr', d.client.address, 9.5); put('clientTel', d.client.tel, 9.5); put('clientMail', d.client.email, 9.5);
          return doc.save();
        });
      });
    });
  }

  // who = 'client' | 'agent'; sigPng = Uint8Array of a PNG (transparent); date = Date; returns Uint8Array
  function applySignature(pdfBytes, o) {
    return loadLib().then(function (L) {
      return L.PDFDocument.load(pdfBytes).then(function (doc) {
        return doc.embedFont(L.StandardFonts.Helvetica).then(function (font) {
          var page = doc.getPages()[2], H = page.getHeight(), S = SIGN[o.who], ink = L.rgb(0.05, 0.12, 0.5);
          drawAt(page, font, ink, S.place, o.place, 10);
          var d = o.date || new Date();
          drawAt(page, font, ink, S.day, String(d.getDate()), 10);
          drawAt(page, font, ink, S.my, MONTHS[d.getMonth()] + ' ' + d.getFullYear(), 10);
          var p = o.sigPng ? doc.embedPng(o.sigPng) : Promise.resolve(null);
          return p.then(function (img) {
            if (img) {
              var sc = Math.min(S.sig.w / img.width, S.sig.h / img.height);
              var w = img.width * sc, h = img.height * sc;
              page.drawImage(img, { x: S.sig.x, y: H - S.sig.top - S.sig.h + (S.sig.h - h) / 2, width: w, height: h });
            }
            return doc.save();
          });
        });
      });
    });
  }

  // lines = [{h:true,t:'Heading'} | {t:'text'}] -> a signing record page added at the end
  function appendAudit(pdfBytes, lines) {
    return loadLib().then(function (L) {
      return L.PDFDocument.load(pdfBytes).then(function (doc) {
        return Promise.all([doc.embedFont(L.StandardFonts.Helvetica), doc.embedFont(L.StandardFonts.HelveticaBold)]).then(function (f) {
          var font = f[0], bold = f[1], page = doc.addPage([595.44, 841.92]), y = 800, M = 56, W = 595 - 2 * M;
          function np() { page = doc.addPage([595.44, 841.92]); y = 800; }
          lines.forEach(function (ln) {
            var fnt = ln.h ? bold : font, sz = ln.h ? 12 : 9;
            var words = safe(fnt, ln.t).split(' '), cur = '', out = [];
            words.forEach(function (w) {
              var t = cur ? cur + ' ' + w : w;
              if (fnt.widthOfTextAtSize(t, sz) <= W) cur = t; else { out.push(cur); cur = w; }
            });
            out.push(cur);
            if (ln.h) y -= 8;
            out.forEach(function (o) {
              if (y < 60) np();
              page.drawText(o, { x: M, y: y, size: sz, font: fnt, color: L.rgb(0.1, 0.1, 0.1) });
              y -= ln.h ? 18 : 13;
            });
          });
          return doc.save();
        });
      });
    });
  }

  // a drawn / typed signature canvas -> PNG bytes cropped to the ink (null when the canvas is empty)
  function canvasToPng(cv) {
    var ctx = cv.getContext('2d'), w = cv.width, h = cv.height, data = ctx.getImageData(0, 0, w, h).data;
    var x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || (x1 - x0) < 6) return null;
    var pad = 6; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    var c2 = document.createElement('canvas'); c2.width = x1 - x0 + 1; c2.height = y1 - y0 + 1;
    c2.getContext('2d').drawImage(cv, x0, y0, c2.width, c2.height, 0, 0, c2.width, c2.height);
    var url = c2.toDataURL('image/png');
    return b64ToBytes(url.substring(url.indexOf(',') + 1));
  }

  root.IVAContract = { loadLib: loadLib, money: money, b64ToBytes: b64ToBytes, bytesToB64: bytesToB64, sha256Hex: sha256Hex,
                       fillPrepared: fillPrepared, applySignature: applySignature, appendAudit: appendAudit, canvasToPng: canvasToPng, MONTHS: MONTHS };
})(typeof window !== 'undefined' ? window : globalThis);
