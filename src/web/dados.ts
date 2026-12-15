// Contas do painel feitas no navegador a partir do painel baixado.
import type { DadosPedido, Painel, ParCalc } from '../shared/tipos.ts';
import { pct } from './util.ts';

/** sup: códigos dos supervisores escolhidos (vazio = todos). */
export type Filtros = { sup: string[]; rv: string; ind: string; cid: string; q: string };
export const FILTROS_VAZIOS: Filtros = { sup: [], rv: '', ind: '', cid: '', q: '' };

export const somaPar = (p: ParCalc, ind?: string) => {
  if (ind) return { o: p.o[ind] || 0, r: p.r[ind] || 0 };
  let o = 0, r = 0;
  for (const k in p.o) o += p.o[k];
  for (const k in p.r) r += p.r[k];
  return { o, r };
};

const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filtrar(pares: ParCalc[], f: Filtros) {
  const q = sem(f.q.trim());
  return pares.filter((p) => {
    if (f.sup.length && !f.sup.includes(p.sup)) return false;
    if (f.rv && p.rv !== f.rv) return false;
    if (f.cid && p.cid !== f.cid) return false;
    if (f.ind && !p.eff.includes(f.ind)) return false;
    if (q && !(sem(p.nome).includes(q) || p.cod.includes(q) || p.cnpj.includes(q) || sem(p.prom).includes(q))) return false;
    return true;
  });
}

export type Grupo = { k: string; nome: string; pares: ParCalc[]; o: number; r: number; p: number };
export function agrupar(pares: ParCalc[], chave: (p: ParCalc) => string, nome: (p: ParCalc) => string, ind?: string): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const p of pares) {
    const k = chave(p);
    let g = m.get(k);
    if (!g) m.set(k, (g = { k, nome: nome(p), pares: [], o: 0, r: 0, p: 0 }));
    g.pares.push(p);
    const v = somaPar(p, ind);
    g.o += v.o; g.r += v.r;
  }
  for (const g of m.values()) g.p = pct(g.r, g.o);
  return [...m.values()];
}

export function totais(pares: ParCalc[], ind?: string) {
  let o = 0, r = 0;
  for (const p of pares) { const v = somaPar(p, ind); o += v.o; r += v.r; }
  return { o, r, p: pct(r, o) };
}

/** Valores próprios (sem rateio) de uma loja para um conjunto de indústrias. */
function proprios(painel: Painel, cod: string, inds: string[]) {
  const l = painel.lojas[cod];
  let o = 0, r = 0;
  if (!l || painel.centraisLojas.includes(cod)) return { o, r, achou: !!l };
  for (const i of inds) { const v = l.b[i]; if (v) { o += v[0]; r += v[1]; } }
  return { o, r, achou: true };
}

function efetivasNovas(painel: Painel, cod: string, rv: string, mar: string[] | null) {
  const todas = painel.ind.map((i) => i[0]);
  if (mar && mar.length) return mar;
  const excl = new Set(painel.pares.filter((p) => p.cod === cod && p.rv !== rv).flatMap((p) => p.mar || []));
  return todas.filter((c) => !excl.has(c));
}

/**
 * Estimativa do efeito de um pedido no % do promotor e da equipe (o número final sai na aprovação,
 * com o rateio de centrais recalculado).
 */
export function estimarPedido(painel: Painel, d: DadosPedido, sup: string) {
  const doRv = (rv: string) => painel.pares.filter((p) => p.rv === rv);
  const equipe = painel.pares.filter((p) => p.sup === sup);
  const tP = totais(doRv(d.rv)), tE = totais(equipe);
  let dO = 0, dR = 0, semValores = false;
  const par = painel.pares.find((p) => p.rv === d.rv && p.cod === d.cod);
  if (d.tipo === 'incluir') {
    const v = proprios(painel, d.cod, efetivasNovas(painel, d.cod, d.rv, d.mar));
    semValores = !v.achou;
    dO = v.o; dR = v.r;
  } else if (d.tipo === 'retirar' || d.tipo === 'transferir') {
    if (par) { const v = somaPar(par); dO = -v.o; dR = -v.r; }
  } else if (d.tipo === 'industrias' && par) {
    const novas = efetivasNovas(painel, d.cod, d.rv, d.mar);
    const v = proprios(painel, d.cod, novas);
    let rO = 0, rR = 0; // mantém o rateio das indústrias que continuam
    for (const i of novas) {
      const own = painel.lojas[d.cod]?.b[i] || [0, 0];
      if (par.o[i] !== undefined) { rO += (par.o[i] || 0) - (painel.centraisLojas.includes(d.cod) ? 0 : own[0]); rR += (par.r[i] || 0) - (painel.centraisLojas.includes(d.cod) ? 0 : own[1]); }
    }
    const atual = somaPar(par);
    dO = v.o + rO - atual.o; dR = v.r + rR - atual.r;
  }
  const antes = tP.p, depois = pct(tP.r + dR, tP.o + dO);
  let eO = tE.o, eR = tE.r;
  if (d.tipo === 'transferir') {
    const destinoNaEquipe = equipe.some((p) => p.rv === d.para);
    if (!destinoNaEquipe) { eO += dO; eR += dR; }
  } else { eO += dO; eR += dR; }
  return { antes, depois, equipeAntes: tE.p, equipeDepois: pct(eR, eO), semValores };
}
