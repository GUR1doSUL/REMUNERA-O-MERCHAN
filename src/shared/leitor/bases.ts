// Interpretação das bases do Ephesus.
import type { BaseValores, Central, ItemCatalogo, Par } from '../tipos.ts';
import { normCnpj, normCod } from '../calc.ts';
import { lerTabela, normTitulo } from './planilha.ts';

type Prog = (lidos: number, total: number) => void;
type Arquivo = Blob & { name?: string };

const idx = (norm: string[], ...nomes: string[]) => {
  for (const n of nomes) {
    const i = norm.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
};

/** Número pt-BR ou en: "1.234,56", "1234.56", "-17.600000000000001". */
export function numero(s: string): number {
  if (!s) return 0;
  let t = s.trim();
  if (t.includes(',') && (!t.includes('.') || t.lastIndexOf(',') > t.lastIndexOf('.'))) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

/** Data do Excel (número de série) ou texto (AAAA-MM-DD, DD/MM/AAAA) → AAAA-MM-DD. */
export function data(s: string): string {
  if (!s) return '';
  if (/^\d+(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((Number(s) - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

export function marcas(s: string): string[] | null {
  const t = (s || '').replace(/[\[\]\s]/g, '');
  if (!t) return null;
  const l = [...new Set(t.split(/[,;]/).map((x) => normCod(x)).filter(Boolean))];
  return l.length ? l : null;
}

export type RoteiroLido = {
  pares: Par[];
  linhas: number;
  cnpjInvalidos: { cod: string; nome: string; original: string }[];
  rvsAjustados: { rv: string; prom: string; sups: string[]; escolhido: string }[];
};

const COLS_ROTEIRO = ['cd_regiao_venda', 'cd_pessoa_regiao_venda_superior', 'nm_pessoa_regiao_venda_superior', 'nm_pessoa_regiao_venda', 'cd_pessoa', 'nm_pessoa', 'nr_documento', 'marcas'];

/** Lê uma extração de roteiro (uma linha por visita) e junta em pares promotor × loja. */
export async function lerRoteiro(arquivo: Arquivo, gerente: string, onProg?: Prog): Promise<RoteiroLido> {
  let I: Record<string, number> = {};
  const pares = new Map<string, Par>();
  const supsDoRv = new Map<string, Map<string, number>>();
  const supNome = new Map<string, string>();
  const cnpjInvalidos: RoteiroLido['cnpjInvalidos'] = [];
  const r = await lerTabela(arquivo, {
    ehCabecalho: (n) => COLS_ROTEIRO.every((c) => n.includes(c)),
    onCabecalho: (_t, n) => {
      I = Object.fromEntries([...COLS_ROTEIRO, 'nm_fantasia', 'nm_cidade', 'nm_atividade', 'cd_pessoa_regiao_venda'].map((c) => [c, n.indexOf(c)]));
    },
    onLinha: (v) => {
      const rv = normCod(v[I.cd_regiao_venda]);
      const cod = normCod(v[I.cd_pessoa]);
      if (!rv || !cod) return;
      const sup = normCod(v[I.cd_pessoa_regiao_venda_superior]);
      const sn = (v[I.nm_pessoa_regiao_venda_superior] || '').trim();
      supNome.set(sup, sn);
      const m = supsDoRv.get(rv) || supsDoRv.set(rv, new Map()).get(rv)!;
      m.set(sup, (m.get(sup) || 0) + 1);
      const k = `${rv}|${cod}`;
      if (pares.has(k)) return;
      const orig = (v[I.nr_documento] || '').trim();
      const cnpj = normCnpj(orig);
      if (orig && /[^\d./\-\s]/.test(orig)) cnpjInvalidos.push({ cod, nome: v[I.nm_pessoa] || '', original: orig });
      pares.set(k, {
        rv, prom: (v[I.nm_pessoa_regiao_venda] || '').trim(), ...(I.cd_pessoa_regiao_venda >= 0 && normCod(v[I.cd_pessoa_regiao_venda]) ? { promCod: normCod(v[I.cd_pessoa_regiao_venda]) } : {}), sup, supNome: sn, ger: gerente,
        cod, cnpj, nome: (v[I.nm_pessoa] || '').trim(), cid: (I.nm_cidade >= 0 ? v[I.nm_cidade] : '') || '',
        ativ: (I.nm_atividade >= 0 ? v[I.nm_atividade] : '') || '', mar: marcas(v[I.marcas]),
      });
    },
    onProgresso: onProg,
  });
  // um promotor tem um único supervisor: fica o mais frequente
  const rvsAjustados: RoteiroLido['rvsAjustados'] = [];
  const escolhido = new Map<string, string>();
  for (const [rv, m] of supsDoRv) {
    const ord = [...m].sort((a, b) => b[1] - a[1]);
    escolhido.set(rv, ord[0][0]);
    if (ord.length > 1) {
      const prom = [...pares.values()].find((p) => p.rv === rv)?.prom || '';
      rvsAjustados.push({ rv, prom, sups: ord.map(([s]) => supNome.get(s) || s), escolhido: supNome.get(ord[0][0]) || ord[0][0] });
    }
  }
  const lista = [...pares.values()].map((p) => {
    const s = escolhido.get(p.rv)!;
    return { ...p, sup: s, supNome: supNome.get(s) || p.supNome };
  });
  return { pares: lista, linhas: r.linhas, cnpjInvalidos, rvsAjustados };
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Vendas: soma vl_financeiro por CNPJ e indústria (cd_grupo). Guarda só os CNPJs de `manter`. */
export async function lerVendas(arquivo: Arquivo, manter: Set<string>, onProg?: Prog) {
  let I: Record<string, number> = {};
  const v: BaseValores['v'] = {};
  const nomes: Record<string, string> = {};
  const meses = new Map<string, number>();
  let ate = '';
  const catalogo = new Map<string, ItemCatalogo>();
  const req = ['nr_cnpj_cpf', 'cd_grupo', 'vl_financeiro', 'cd_pessoa'];
  const r = await lerTabela(arquivo, {
    ehCabecalho: (n) => req.every((c) => n.includes(c)),
    onCabecalho: (_t, n) => {
      I = Object.fromEntries([...req, 'nm_grupo', 'nm_pessoa', 'nm_cidade', 'dt_emissao'].map((c) => [c, n.indexOf(c)]));
    },
    onLinha: (x) => {
      const cnpj = normCnpj(x[I.nr_cnpj_cpf]);
      const ind = normCod(x[I.cd_grupo]);
      if (!cnpj || !ind) return;
      if (I.nm_grupo >= 0 && !nomes[ind] && x[I.nm_grupo]) nomes[ind] = x[I.nm_grupo].trim();
      if (I.dt_emissao >= 0) {
        const d = data(x[I.dt_emissao]);
        if (d) { const m = d.slice(0, 7); meses.set(m, (meses.get(m) || 0) + 1); if (d > ate) ate = d; }
      }
      const cod = normCod(x[I.cd_pessoa]);
      if (cod && !catalogo.has(cod)) catalogo.set(cod, { cod, cnpj, nome: (x[I.nm_pessoa] || '').trim(), cid: (x[I.nm_cidade] || '').trim() });
      if (!manter.has(cnpj)) return;
      const val = numero(x[I.vl_financeiro]);
      const o = v[cnpj] || (v[cnpj] = {});
      o[ind] = (o[ind] || 0) + val;
    },
    onProgresso: onProg,
  });
  const mes = [...meses].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const base: BaseValores = {
    tipo: 'vendas', mes, arquivo: arquivo.name || '', enviadoEm: new Date().toISOString(), linhasLidas: r.linhas, ate, nomes, v,
  };
  return { base, catalogo: [...catalogo.values()] };
}

/**
 * Ano de um mês que só vem pelo nome (vl_objetivo_janeiro): o mais perto de hoje.
 * Assim o objetivo de janeiro subido em dezembro, ou o de dezembro subido em janeiro, fica com o ano certo.
 */
export function anoDoMes(mi: number, _ref = '', hoje = new Date()): number {
  let ano = hoje.getFullYear();
  const dif = mi - hoje.getMonth();
  if (dif > 6) ano--;
  if (dif < -6) ano++;
  return ano;
}

/** Objetivo: usa a coluna vl_objetivo_<mês>. Se houver várias, prefere a do mês informado. */
export async function lerObjetivo(arquivo: Arquivo, manter: Set<string>, mesPreferido: string, onProg?: Prog) {
  let iCnpj = -1, iInd = -1, iNome = -1, iVal = -1, iCli = -1, iNomeCli = -1, iCid = -1, coluna = '';
  const catalogo = new Map<string, ItemCatalogo>();
  const v: BaseValores['v'] = {};
  const nomes: Record<string, string> = {};
  const r = await lerTabela(arquivo, {
    ehCabecalho: (n) => n.includes('cnpj') && n.includes('grupo') && n.some((c) => c.startsWith('vl_objetivo')),
    onCabecalho: (_t, n) => {
      iCnpj = n.indexOf('cnpj');
      iNome = n.indexOf('grupo');
      iInd = iNome - 1; // a coluna "codigo" logo antes de "grupo" é o código da indústria
      iCli = n.indexOf('codigo'); // a primeira "codigo" é o código do cliente
      if (iCli === iInd) iCli = -1;
      iNomeCli = n.indexOf('cliente');
      iCid = n.indexOf('cidade');
      const cols = n.map((c, i) => [c, i] as const).filter(([c]) => c.startsWith('vl_objetivo'));
      const nomeMes = mesPreferido ? MESES[Number(mesPreferido.slice(5, 7)) - 1] : '';
      const pref = cols.find(([c]) => nomeMes && c.includes(nomeMes)) || cols[0];
      coluna = pref[0]; iVal = pref[1];
    },
    onLinha: (x) => {
      const cnpj = normCnpj(x[iCnpj]);
      const ind = normCod(x[iInd]);
      if (!cnpj || !ind) return;
      if (!nomes[ind] && x[iNome]) nomes[ind] = x[iNome].trim();
      if (iCli >= 0) {
        const cod = normCod(x[iCli]);
        if (cod && !catalogo.has(cod)) catalogo.set(cod, { cod, cnpj, nome: iNomeCli >= 0 ? (x[iNomeCli] || '').trim() : '', cid: iCid >= 0 ? (x[iCid] || '').trim() : '' });
      }
      if (!manter.has(cnpj)) return;
      const o = v[cnpj] || (v[cnpj] = {});
      o[ind] = (o[ind] || 0) + numero(x[iVal]);
    },
    onProgresso: onProg,
  });
  const nomeMes = coluna.replace('vl_objetivo_', '');
  const mi = MESES.indexOf(normTitulo(nomeMes));
  const ano = String(anoDoMes(mi, mesPreferido));
  const base: BaseValores = {
    tipo: 'objetivo', mes: mi >= 0 ? `${ano}-${String(mi + 1).padStart(2, '0')}` : mesPreferido, arquivo: arquivo.name || '',
    enviadoEm: new Date().toISOString(), linhasLidas: r.linhas, coluna, nomes, v,
  };
  return { base, catalogo: [...catalogo.values()].filter((c) => c.nome) };
}

/** Importa as centrais da aba "Base de clientes" da planilha antiga (COMPRA CENTRALIZADA = "sim - central"/"sim"). */
export async function lerCentraisBaseAntiga(arquivo: Arquivo, onProg?: Prog): Promise<Central[]> {
  let I: Record<string, number> = {};
  const linhas: { cod: string; cnpj: string; nome: string; rede: string; cc: string }[] = [];
  await lerTabela(arquivo, {
    ehCabecalho: (n) => n.includes('compra centralizada') && n.includes('codigo cliente') && (n.includes('codigo rede') || n.includes('cod rede')),
    onCabecalho: (_t, n) => {
      I = { cnpj: n.indexOf('cnpj'), rede: idx(n, 'codigo rede', 'cod rede'), cc: n.indexOf('compra centralizada'), cod: n.indexOf('codigo cliente'), nome: n.indexOf('cliente') };
    },
    onLinha: (v) => {
      const cc = normTitulo(v[I.cc] || '');
      const cod = normCod(v[I.cod]);
      if (!cod || !cc.startsWith('sim')) return;
      linhas.push({ cod, cnpj: normCnpj(v[I.cnpj]), nome: (v[I.nome] || '').trim(), rede: (v[I.rede] || '').trim(), cc });
    },
    onProgresso: onProg,
  });
  const centrais = new Map<string, Central>();
  for (const l of linhas) if (l.cc.includes('central') && !centrais.has(l.cod)) centrais.set(l.cod, { cod: l.cod, cnpj: l.cnpj, nome: l.nome, rede: l.rede, lojas: [] });
  for (const c of centrais.values()) {
    c.lojas = [...new Set(linhas.filter((l) => l.rede === c.rede && !l.cc.includes('central')).map((l) => l.cod))];
  }
  return [...centrais.values()];
}
