// EAN-Strichcode + minimaler XLSX-Schreiber mit Bildern (ohne Bibliotheken)
const X = (() => {
  // ---------- EAN ----------
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map(s => s.replace(/./g, c => c === '0' ? '1' : '0'));
  const G = R.map(s => s.split('').reverse().join(''));
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  function eanCheck(s) { // Prüfziffer für alle Ziffern außer der letzten
    const d = s.slice(0, -1).split('').reverse().map(Number);
    const sum = d.reduce((a, v, i) => a + v * (i % 2 === 0 ? 3 : 1), 0);
    return (10 - sum % 10) % 10;
  }
  function eanValid(s) { return /^(\d{8}|\d{13})$/.test(s) && eanCheck(s) === +s[s.length - 1]; }
  // Module als String '1'/'0' plus Liste, welche Module lange Schutzbalken sind
  function eanModules(s) {
    let m = '101', guard = [0, 1, 2];
    const push = (str, g) => { if (g) for (let i = 0; i < str.length; i++) guard.push(m.length + i); m += str; };
    if (s.length === 13) {
      const p = PAR[+s[0]];
      for (let i = 0; i < 6; i++) push((p[i] === 'L' ? L : G)[+s[i + 1]]);
      push('01010', 1);
      for (let i = 7; i < 13; i++) push(R[+s[i]]);
    } else {
      for (let i = 0; i < 4; i++) push(L[+s[i]]);
      push('01010', 1);
      for (let i = 4; i < 8; i++) push(R[+s[i]]);
    }
    push('101', 1);
    return { m, guard: new Set(guard) };
  }

  // ---------- ZIP (ohne Kompression) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const enc = s => new TextEncoder().encode(s);
  function zip(files) { // [{name, data:Uint8Array}]
    const parts = [], cen = []; let off = 0;
    for (const f of files) {
      const nm = enc(f.name), c = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, c, true); h.setUint32(18, n, true); h.setUint32(22, n, true);
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const d = new DataView(new ArrayBuffer(46));
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x0800, true); d.setUint16(10, 0, true);
      d.setUint16(12, 0, true); d.setUint16(14, 0x21, true); d.setUint32(16, c, true); d.setUint32(20, n, true); d.setUint32(24, n, true);
      d.setUint16(28, nm.length, true); d.setUint32(42, off, true);
      cen.push(new Uint8Array(d.buffer), nm);
      off += 30 + nm.length + n;
    }
    const cs = cen.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cs, true); e.setUint32(16, off, true);
    const all = [...parts, ...cen, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  // ---------- XLSX ----------
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  const colName = i => String.fromCharCode(65 + i);
  const EMU_MM = 36000;
  // cols: [{h:'Überschrift', type:'img'|'text', w?:Zeichenbreite}]
  // rows: [[Zellwert je Spalte]] – Bildzelle: {data,ext,wmm,hmm} oder null, Textzelle: String/Zahl
  // opt.head = {title, sub, logo:{data,ext,wmm,hmm}} -> Firmenkopf über der Tabelle; opt.footer = Text links in der Fußzeile
  function build(rows, cols, opt) {
    opt = opt || {};
    const H = opt.head && (opt.head.title || opt.head.logo) ? opt.head : null, off = H ? 2 : 0;
    const files = [], media = [];
    const wChars = mm => Math.min(255, Math.ceil((mm * 96 / 25.4 + 14) / 7));
    const widths = cols.map((c, j) => {
      if (c.type === 'img') { let m = 20; for (const r of rows) if (r[j]) m = Math.max(m, r[j].wmm); return wChars(m); }
      return c.w || 16;
    });
    let sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
    sheet += `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${off + 1}" topLeftCell="A${off + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
    sheet += '<sheetFormatPr defaultRowHeight="15"/><cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>';
    const hr = off + 1;
    sheet += `<row r="${hr}" ht="20" customHeight="1">` + cols.map((c, i) => `<c r="${colName(i)}${hr}" t="inlineStr" s="1"><is><t>${esc(c.h)}</t></is></c>`).join('') + '</row>';
    let drawing = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
    let pid = 1;
    const pad = 2 * EMU_MM; // 2 mm Abstand zur Zellkante
    const NOTE_MM = 5; // Platz für den Hinweis über einem Bild (z. B. „nicht maßstäblich“)
    const anchor = (col, row, im) => {
      media.push(im); const rid = 'rId' + media.length;
      drawing += `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${pad}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${pad + (im.note ? NOTE_MM * EMU_MM : 0)}</xdr:rowOff></xdr:from>` +
        `<xdr:ext cx="${Math.round(im.wmm * EMU_MM)}" cy="${Math.round(im.hmm * EMU_MM)}"/>` +
        `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${++pid}" name="Bild ${pid}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
        `<xdr:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
        `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(im.wmm * EMU_MM)}" cy="${Math.round(im.hmm * EMU_MM)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
    };
    if (H) {
      // Firmenkopf: Zeile 1 Name (+ Logo rechts), Zeile 2 Untertitel
      const lh = H.logo ? H.logo.hmm : 0, ht1 = Math.min(409, Math.max(26, (lh + 4) * 72 / 25.4));
      const head = `<row r="1" ht="${ht1.toFixed(2)}" customHeight="1"><c r="A1" t="inlineStr" s="3"><is><t>${esc(H.title || '')}</t></is></c></row>` +
        `<row r="2" ht="18" customHeight="1"><c r="A2" t="inlineStr" s="4"><is><t>${esc(H.sub || '')}</t></is></c></row>`;
      sheet = sheet.replace('<sheetData>', '<sheetData>' + head);
      if (H.logo) anchor(Math.max(cols.length - 1, 1), 0, H.logo);
    }
    rows.forEach((r, i) => {
      const rn = i + 2 + off;
      let hmm = 6; cols.forEach((c, j) => { if (c.type === 'img' && r[j]) hmm = Math.max(hmm, r[j].hmm + (r[j].note ? NOTE_MM : 0)); });
      const ht = Math.min(409, Math.max(20, (hmm + 4) * 72 / 25.4));
      sheet += `<row r="${rn}" ht="${ht.toFixed(2)}" customHeight="1">`;
      cols.forEach((c, j) => {
        const ref = colName(j) + rn, v = r[j];
        if (c.type === 'img') { sheet += v && v.note ? `<c r="${ref}" t="inlineStr" s="5"><is><t>${esc(v.note)}</t></is></c>` : `<c r="${ref}" s="2"/>`; if (v) anchor(j, i + 1 + off, v); }
        else if (typeof v === 'number') sheet += `<c r="${ref}" s="2"><v>${v}</v></c>`;
        else sheet += `<c r="${ref}" t="inlineStr" s="2"><is><t>${esc(v)}</t></is></c>`;
      });
      sheet += '</row>';
    });
    sheet += '</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" scale="100" orientation="portrait"/>' +
      `<headerFooter><oddFooter>&amp;L${esc(opt.footer || '')}&amp;RSeite &amp;P von &amp;N</oddFooter></headerFooter>`;
    if (media.length) sheet += '<drawing r:id="rId1"/>';
    sheet += '</worksheet>';
    drawing += '</xdr:wsDr>';
    const add = (name, s) => files.push({ name, data: typeof s === 'string' ? enc(s) : s });
    add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      (media.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : '') + '</Types>');
    add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    add('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Artikel" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Artikel!$${off + 1}:$${off + 1}</definedName></definedNames></workbook>`);
    add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    add('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8ECF4"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
      '<cellXfs count="6"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf><xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="2" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf><xf fontId="3" applyFont="1"/><xf fontId="3" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs></styleSheet>');
    add('xl/worksheets/sheet1.xml', sheet);
    if (media.length) {
      add('xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
      add('xl/drawings/drawing1.xml', drawing);
      add('xl/drawings/_rels/drawing1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        media.map((m, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.${m.ext}"/>`).join('') + '</Relationships>');
      media.forEach((m, i) => add(`xl/media/image${i + 1}.${m.ext}`, m.data));
    }
    return zip(files);
  }
  return { eanValid, eanCheck, eanModules, build, crc32 };
})();
if (typeof module !== 'undefined') module.exports = X;
