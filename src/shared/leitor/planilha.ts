// Leitura de .xlsx e .csv em fluxo (sem carregar o arquivo inteiro na memória).
// Funciona no navegador e no Node 22 (Blob + DecompressionStream nativos).

type Entrada = { nome: string; metodo: number; tamComp: number; offset: number };

async function bytes(b: Blob, ini: number, fim: number) {
  return new Uint8Array(await b.slice(ini, fim).arrayBuffer());
}

async function entradasZip(b: Blob): Promise<Map<string, Entrada>> {
  const tam = b.size;
  const fimBuf = await bytes(b, Math.max(0, tam - 65557), tam);
  const dv = new DataView(fimBuf.buffer, fimBuf.byteOffset, fimBuf.byteLength);
  let eocd = -1;
  for (let i = fimBuf.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('O arquivo não parece ser um .xlsx válido.');
  let n = dv.getUint16(eocd + 10, true);
  let cdTam = dv.getUint32(eocd + 12, true);
  let cdOff = dv.getUint32(eocd + 16, true);
  if (cdOff === 0xffffffff || n === 0xffff) {
    // ZIP64
    const loc = eocd - 20;
    if (loc < 0 || dv.getUint32(loc, true) !== 0x07064b50) throw new Error('Arquivo ZIP64 não suportado.');
    const z64off = Number(dv.getBigUint64(loc + 8, true));
    const z = await bytes(b, z64off, z64off + 56);
    const zd = new DataView(z.buffer);
    n = Number(zd.getBigUint64(32, true));
    cdTam = Number(zd.getBigUint64(40, true));
    cdOff = Number(zd.getBigUint64(48, true));
  }
  const cd = await bytes(b, cdOff, cdOff + cdTam);
  const cv = new DataView(cd.buffer);
  const dec = new TextDecoder();
  const m = new Map<string, Entrada>();
  let p = 0;
  for (let i = 0; i < n && p + 46 <= cd.length; i++) {
    if (cv.getUint32(p, true) !== 0x02014b50) break;
    const metodo = cv.getUint16(p + 10, true);
    let tamComp = cv.getUint32(p + 20, true);
    const ln = cv.getUint16(p + 28, true), le = cv.getUint16(p + 30, true), lc = cv.getUint16(p + 32, true);
    let offset = cv.getUint32(p + 42, true);
    const nome = dec.decode(cd.subarray(p + 46, p + 46 + ln));
    if (tamComp === 0xffffffff || offset === 0xffffffff) {
      let e = p + 46 + ln;
      const fimE = e + le;
      while (e + 4 <= fimE) {
        const id = cv.getUint16(e, true), sz = cv.getUint16(e + 2, true);
        if (id === 1) {
          let q = e + 4;
          if (cv.getUint32(p + 24, true) === 0xffffffff) q += 8;
          if (tamComp === 0xffffffff) { tamComp = Number(cv.getBigUint64(q, true)); q += 8; }
          if (offset === 0xffffffff) offset = Number(cv.getBigUint64(q, true));
        }
        e += 4 + sz;
      }
    }
    m.set(nome.replace(/^\//, ''), { nome, metodo, tamComp, offset });
    p += 46 + ln + le + lc;
  }
  return m;
}

async function fluxoEntrada(b: Blob, e: Entrada): Promise<ReadableStream<Uint8Array>> {
  const h = await bytes(b, e.offset, e.offset + 30);
  const hv = new DataView(h.buffer);
  if (hv.getUint32(0, true) !== 0x04034b50) throw new Error('Arquivo .xlsx corrompido.');
  const ini = e.offset + 30 + hv.getUint16(26, true) + hv.getUint16(28, true);
  const s = b.slice(ini, ini + e.tamComp).stream() as ReadableStream<Uint8Array>;
  if (e.metodo === 0) return s;
  if (e.metodo === 8) return s.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  throw new Error('Compressão do .xlsx não suportada.');
}

/** Lê o texto de uma entrada em pedaços; onPedaco devolve false para parar. */
async function lerTexto(b: Blob, e: Entrada, onPedaco: (s: string) => boolean | void) {
  const r = (await fluxoEntrada(b, e)).getReader();
  const dec = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) { onPedaco(dec.decode()); break; }
      if (onPedaco(dec.decode(value, { stream: true })) === false) break;
    }
  } finally {
    r.cancel().catch(() => {});
  }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function desescapar(s: string) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, g: string) =>
    g[0] === '#' ? String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : ENT[g]);
}

function textosT(xml: string): string {
  // junta o conteúdo de todos os <t ...>…</t> (ignora <rPh>, a fonética)
  let out = '', i = 0;
  for (;;) {
    const a = xml.indexOf('<t', i);
    if (a < 0) break;
    const c = xml.charCodeAt(a + 2);
    if (c !== 62 && c !== 32) { i = a + 2; continue; } // <t> ou <t xml:space=…>
    const gt = xml.indexOf('>', a);
    if (xml.charCodeAt(gt - 1) === 47) { i = gt + 1; continue; } // <t/>
    const f = xml.indexOf('</t>', gt);
    out += xml.slice(gt + 1, f);
    i = f + 4;
  }
  return desescapar(out);
}

async function lerCompartilhadas(b: Blob, e: Entrada | undefined): Promise<string[]> {
  const out: string[] = [];
  if (!e) return out;
  let buf = '';
  await lerTexto(b, e, (s) => {
    buf += s;
    let i = 0;
    for (;;) {
      const a = buf.indexOf('<si', i);
      if (a < 0) { buf = buf.slice(i); return; }
      const f = buf.indexOf('</si>', a);
      if (f < 0) { buf = buf.slice(a); return; }
      out.push(textosT(buf.slice(a, f)));
      i = f + 5;
    }
  });
  return out;
}

function colunaDe(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64); else break;
  }
  return n - 1;
}

function attr(tag: string, nome: string): string | null {
  const k = tag.indexOf(' ' + nome + '="');
  if (k < 0) return null;
  const a = k + nome.length + 3;
  return tag.slice(a, tag.indexOf('"', a));
}

function lerLinha(xml: string, sst: string[]): string[] {
  const vals: string[] = [];
  let i = 0, seq = 0;
  for (;;) {
    const a = xml.indexOf('<c', i);
    if (a < 0) break;
    const ch = xml.charCodeAt(a + 2);
    if (ch !== 32 && ch !== 62 && ch !== 47) { i = a + 2; continue; }
    const gt = xml.indexOf('>', a);
    const tag = xml.slice(a, gt);
    const r = attr(tag, 'r');
    const col = r ? colunaDe(r) : seq;
    seq = col + 1;
    if (xml.charCodeAt(gt - 1) === 47) { i = gt + 1; continue; } // <c …/>
    const f = xml.indexOf('</c>', gt);
    const corpo = xml.slice(gt + 1, f);
    i = f + 4;
    const t = attr(tag, 't');
    let v = '';
    if (t === 'inlineStr') v = textosT(corpo);
    else {
      const va = corpo.indexOf('<v>');
      if (va >= 0) v = corpo.slice(va + 3, corpo.indexOf('</v>', va));
      if (t === 's') v = sst[parseInt(v, 10)] ?? '';
      else if (t === 'str' || t === 'e') v = desescapar(v);
      else if (t === 'b') v = v === '1' ? 'VERDADEIRO' : 'FALSO';
    }
    while (vals.length < col) vals.push('');
    vals[col] = v;
  }
  return vals;
}

async function lerAbaXlsx(b: Blob, e: Entrada, sst: string[], onLinha: (v: string[]) => boolean | void) {
  let buf = '';
  let parar = false;
  await lerTexto(b, e, (s) => {
    buf += s;
    let i = 0;
    for (;;) {
      const a = buf.indexOf('<row', i);
      if (a < 0) { buf = buf.slice(i); return !parar; }
      const gt = buf.indexOf('>', a);
      if (gt < 0) { buf = buf.slice(a); return !parar; }
      if (buf.charCodeAt(gt - 1) === 47) { // linha vazia <row …/>
        i = gt + 1;
        if (onLinha([]) === false) { parar = true; return false; }
        continue;
      }
      const f = buf.indexOf('</row>', gt);
      if (f < 0) { buf = buf.slice(a); return !parar; }
      const linha = lerLinha(buf.slice(gt + 1, f), sst);
      i = f + 6;
      if (onLinha(linha) === false) { parar = true; return false; }
    }
  });
}

export type Aba = { nome: string; caminho: string };

async function abasXlsx(b: Blob, ents: Map<string, Entrada>): Promise<Aba[]> {
  const ler = async (n: string) => {
    const e = ents.get(n);
    if (!e) return '';
    let t = '';
    await lerTexto(b, e, (s) => { t += s; });
    return t;
  };
  const wb = await ler('xl/workbook.xml');
  const rels = await ler('xl/_rels/workbook.xml.rels');
  const alvo = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id'), t = attr(m[0], 'Target');
    if (id && t) alvo.set(id, t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''));
  }
  const abas: Aba[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const nome = desescapar(attr(m[0], 'name') || '');
    const rid = attr(m[0], 'r:id');
    const c = rid ? alvo.get(rid) : undefined;
    if (c) abas.push({ nome, caminho: c });
  }
  return abas;
}

export const normTitulo = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

export type LeituraOpcoes = {
  /** Escolhe a aba/linha de cabeçalho: recebe os títulos normalizados; devolve true se é a tabela certa. */
  ehCabecalho: (titulos: string[]) => boolean;
  /** Recebe os títulos (originais e normalizados) uma vez. */
  onCabecalho: (titulos: string[], normalizados: string[]) => void;
  /** Cada linha de dados; devolva false para parar. */
  onLinha: (v: string[]) => boolean | void;
  onProgresso?: (lidos: number, total: number) => void;
};

/** Lê a primeira aba (ou o CSV) cujo cabeçalho, nas 5 primeiras linhas, satisfaz ehCabecalho. */
export async function lerTabela(arquivo: Blob & { name?: string }, op: LeituraOpcoes): Promise<{ aba: string; linhas: number }> {
  const nome = (arquivo.name || '').toLowerCase();
  if (nome.endsWith('.csv') || nome.endsWith('.txt')) return lerCsv(arquivo, op);
  const ents = await entradasZip(arquivo);
  const abas = await abasXlsx(arquivo, ents);
  const sst = await lerCompartilhadas(arquivo, ents.get('xl/sharedStrings.xml'));
  for (const aba of abas) {
    const e = ents.get(aba.caminho);
    if (!e) continue;
    let achou = false, n = 0;
    await lerAbaXlsx(arquivo, e, sst, (v) => {
      n++;
      const norm = v.map((x) => normTitulo(x));
      if (norm.length && op.ehCabecalho(norm)) { achou = true; return false; }
      return n < 5;
    });
    if (!achou) continue;
    let linhas = 0, cab = false;
    const total = e.tamComp;
    let ultimo = 0;
    await lerAbaXlsx(arquivo, e, sst, (v) => {
      if (!cab) {
        const norm = v.map((x) => normTitulo(x));
        if (norm.length && op.ehCabecalho(norm)) { cab = true; op.onCabecalho(v, norm); }
        return;
      }
      linhas++;
      if (op.onProgresso && linhas - ultimo >= 20000) { ultimo = linhas; op.onProgresso(linhas, total); }
      return op.onLinha(v);
    });
    return { aba: aba.nome, linhas };
  }
  throw new Error('Não encontrei a tabela esperada neste arquivo. Confira se é o arquivo certo.');
}

function dividirCsv(l: string, sep: string): string[] {
  if (l.indexOf('"') < 0) return l.split(sep);
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) {
      if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

async function lerCsv(arquivo: Blob, op: LeituraOpcoes) {
  const r = (arquivo.stream() as ReadableStream<Uint8Array>).getReader();
  let dec = new TextDecoder('utf-8', { fatal: true });
  let buf = '', sep = '', cab = false, linhas = 0, n = 0, parar = false, lidos = 0, ultimo = 0, latin = false;
  const proc = (l: string) => {
    if (l.endsWith('\r')) l = l.slice(0, -1);
    if (!sep) sep = (l.split(';').length >= l.split(',').length) ? ';' : ',';
    const v = dividirCsv(l, sep);
    if (!cab) {
      n++;
      const norm = v.map((x) => normTitulo(x));
      if (op.ehCabecalho(norm)) { cab = true; op.onCabecalho(v, norm); }
      else if (n >= 5) throw new Error('Não encontrei a tabela esperada neste arquivo. Confira se é o arquivo certo.');
      return;
    }
    linhas++;
    if (op.onLinha(v) === false) parar = true;
  };
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    lidos += value.length;
    let s: string;
    try { s = dec.decode(value, { stream: true }); } catch {
      if (latin) throw new Error('Não consegui ler o CSV.');
      latin = true; dec = new TextDecoder('latin1') as TextDecoder; s = dec.decode(value, { stream: true });
    }
    buf += s;
    let i = 0;
    for (;;) {
      const f = buf.indexOf('\n', i);
      if (f < 0) break;
      const l = buf.slice(i, f);
      i = f + 1;
      if (l.trim()) proc(l);
      if (parar) break;
    }
    buf = buf.slice(i);
    if (parar) { r.cancel().catch(() => {}); break; }
    if (op.onProgresso && lidos - ultimo > 4e6) { ultimo = lidos; op.onProgresso(linhas, arquivo.size); }
  }
  if (!parar && buf.trim()) proc(buf);
  return { aba: 'CSV', linhas };
}
