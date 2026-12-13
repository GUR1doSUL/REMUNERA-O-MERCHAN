// Regras de cálculo da remuneração do Merchan.
// São as mesmas da planilha "MENSAL - BASE ROTEIRO - NOVEMBRO 2026" (conferida com o Bruno):
// 1. Cada par promotor × loja é uma linha.
// 2. Indústrias atendidas = as do roteiro; "sem marcas" = todas as ativas, menos as que outro promotor
//    atende (com lista explícita) na mesma loja.
// 3. Objetivo/realizado da loja = soma por CNPJ só das indústrias atendidas.
// 4. Central de compras fica com zero; o valor dela é dividido, indústria por indústria, em partes iguais
//    entre as lojas vinculadas que têm promotor atendendo aquela indústria. A central visitada por
//    promotor entra como mais uma loja. Se mais de um promotor atende a indústria na mesma loja
//    (sobreposição), cada um recebe a parte da loja.
// 5. Valor de central sem loja elegível não vai para ninguém (pendência).

import type { BaseValores, Config, Industria, Painel, Par, ParCalc, Pendencias } from './tipos.ts';
import { FORMATO_PAINEL } from './tipos.ts';

export const INDUSTRIAS_PADRAO: [string, string][] = [
  ['502', 'NISSIN FOODS'], ['507', 'GSK'], ['518', 'DURACELL'], ['523', 'LINDT'], ['524', 'CAMIL'],
  ['525', 'MEAD JOHNSON'], ['529', 'MONDELEZ'], ['530', 'P&G'], ['531', 'SC JOHNSON'], ['540', 'MARS PET'],
  ['544', 'DUCOCO ALIMENTOS'], ['546', 'GENERAL MILLS'], ['555', 'HAVAIANAS'], ['556', 'DANONE NUTRICIA'],
  ['557', 'WENOVA'], ['558', 'SINTER'], ['560', 'CHICCO'], ['561', 'ESSITY'], ['562', 'DANONE REFRIGERADOS'],
  ['563', 'GLOBALBEV ACE'], ['565', 'EMS'], ['566', 'ALIBRA'], ['567', 'TIROLEZ'], ['568', 'WELLA'], ['595', 'HARIBO'],
];

export function configPadrao(): Config {
  return { industrias: INDUSTRIAS_PADRAO.map(([cod, nome]) => ({ cod, nome, ativa: true })), centrais: [] };
}

/** CNPJ só com dígitos e sem zeros à esquerda (a planilha antiga comparava como número). */
export function normCnpj(v: unknown): string {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return d;
}

export function normCod(v: unknown): string {
  const s = String(v ?? '').trim();
  if (/^\d+(\.0+)?$/.test(s)) return String(parseInt(s, 10));
  return s;
}

export const chavePar = (p: { rv: string; cod: string }) => `${p.rv}|${p.cod}`;

export function ativas(config: Config): Industria[] {
  return config.industrias.filter((i) => i.ativa);
}

/** Indústrias efetivas de cada par (regra 2). */
export function efetivas(pares: Par[], codsAtivos: string[]): string[][] {
  const ativosSet = new Set(codsAtivos);
  const porLoja = new Map<string, number[]>();
  pares.forEach((p, i) => {
    const l = porLoja.get(p.cod);
    if (l) l.push(i); else porLoja.set(p.cod, [i]);
  });
  return pares.map((p, i) => {
    if (p.mar && p.mar.length) return p.mar.filter((c) => ativosSet.has(c));
    const outros = (porLoja.get(p.cod) || []).filter((j) => j !== i);
    const excl = new Set<string>();
    for (const j of outros) for (const c of pares[j].mar || []) excl.add(c);
    return codsAtivos.filter((c) => !excl.has(c));
  });
}

export type ResumoCentral = {
  cod: string; nome: string; rede: string; naCarteira: boolean;
  lojas: string[]; lojasFora: string[];
  o: number; r: number; oDistr: number; rDistr: number;
};

export type Resultado = {
  pares: ParCalc[];
  pend: Pendencias;
  centrais: ResumoCentral[];
};

const soma = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

export function calcular(pares: Par[], config: Config, vendas: BaseValores | null, objetivo: BaseValores | null): Resultado {
  const inds = ativas(config);
  const cods = inds.map((i) => i.cod);
  const nomeInd = Object.fromEntries(config.industrias.map((i) => [i.cod, i.nome]));
  const V = vendas?.v || {};
  const O = objetivo?.v || {};
  const eff = efetivas(pares, cods);
  const centraisPorCod = new Map(config.centrais.map((c) => [c.cod, c]));
  const redePorLoja = new Map<string, string>();
  for (const c of config.centrais) {
    redePorLoja.set(c.cod, c.rede);
    for (const l of c.lojas) redePorLoja.set(l, c.rede);
  }

  const out: ParCalc[] = pares.map((p, i) => {
    const o: Record<string, number> = {};
    const r: Record<string, number> = {};
    const ehCentral = centraisPorCod.has(p.cod);
    for (const c of eff[i]) {
      o[c] = ehCentral ? 0 : O[p.cnpj]?.[c] || 0;
      r[c] = ehCentral ? 0 : V[p.cnpj]?.[c] || 0;
    }
    return { ...p, eff: eff[i], o, r, ro: 0, rr: 0, rede: redePorLoja.get(p.cod) || '' };
  });

  // índice: loja → pares
  const paresDaLoja = new Map<string, number[]>();
  out.forEach((p, i) => {
    const l = paresDaLoja.get(p.cod);
    if (l) l.push(i); else paresDaLoja.set(p.cod, [i]);
  });

  const pend: Pendencias = {
    sobreposicoes: [], naoDistribuido: [], codigosSemNome: [], rvVariosSup: [], rvVariosNomes: [],
    lojasSemValores: [], cnpjInvalidos: [],
  };
  const centrais: ResumoCentral[] = [];

  for (const c of config.centrais) {
    const naCarteira = paresDaLoja.has(c.cod);
    const lojas = [...new Set(c.lojas)].filter((l) => l !== c.cod && paresDaLoja.has(l)).sort((a, b) => Number(a) - Number(b));
    if (naCarteira) lojas.push(c.cod);
    lojas.sort((a, b) => Number(a) - Number(b));
    const lojasFora = c.lojas.filter((l) => !paresDaLoja.has(l));
    let to = 0, tr = 0, dO = 0, dR = 0;
    for (const ind of cods) {
      const ob = O[c.cnpj]?.[ind] || 0;
      const rv = V[c.cnpj]?.[ind] || 0;
      to += ob; tr += rv;
      if (!ob && !rv) continue;
      const rec: number[][] = [];
      for (const l of lojas) {
        const idx = (paresDaLoja.get(l) || []).filter((j) => out[j].eff.includes(ind));
        if (idx.length) rec.push(idx);
      }
      if (!rec.length) {
        pend.naoDistribuido.push({
          central: c.nome, cod: c.cod, ind: `${ind} ${nomeInd[ind] || ''}`.trim(), o: ob, r: rv,
          motivo: lojas.length ? 'Nenhuma loja vinculada atende esta indústria' : 'Nenhuma loja da rede está na carteira',
        });
        continue;
      }
      const po = ob / rec.length, pr = rv / rec.length;
      for (const idx of rec) for (const j of idx) {
        const p = out[j];
        p.o[ind] = (p.o[ind] || 0) + po;
        p.r[ind] = (p.r[ind] || 0) + pr;
        p.ro += po; p.rr += pr;
        p.central = c.nome;
        p.centralCod = c.cod;
      }
      dO += ob; dR += rv;
    }
    centrais.push({ cod: c.cod, nome: c.nome, rede: c.rede, naCarteira, lojas, lojasFora, o: to, r: tr, oDistr: dO, rDistr: dR });
  }

  // pendências
  for (const [cod, idx] of paresDaLoja) {
    for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) {
      const x = out[idx[a]], y = out[idx[b]];
      const rep = x.eff.filter((c) => y.eff.includes(c));
      if (rep.length) pend.sobreposicoes.push({ cod, nome: x.nome, rv1: x.rv, rv2: y.rv, inds: rep });
    }
  }
  const semNome = new Map<string, number>();
  const ativosSet = new Set(cods);
  for (const p of pares) for (const c of p.mar || []) if (!ativosSet.has(c)) semNome.set(c, (semNome.get(c) || 0) + 1);
  pend.codigosSemNome = [...semNome].map(([cod, n]) => ({ cod, pares: n })).sort((a, b) => a.cod.localeCompare(b.cod));
  const supsRv = new Map<string, Set<string>>(), nomesRv = new Map<string, Set<string>>();
  for (const p of pares) {
    (supsRv.get(p.rv) || supsRv.set(p.rv, new Set()).get(p.rv)!).add(p.supNome);
    (nomesRv.get(p.rv) || nomesRv.set(p.rv, new Set()).get(p.rv)!).add(p.prom);
  }
  for (const [rv, s] of supsRv) if (s.size > 1) pend.rvVariosSup.push({ rv, prom: [...nomesRv.get(rv)!][0], sups: [...s] });
  for (const [rv, s] of nomesRv) if (s.size > 1) pend.rvVariosNomes.push({ rv, nomes: [...s] });
  if (vendas || objetivo) {
    const vistos = new Set<string>();
    for (const p of pares) {
      if (vistos.has(p.cod) || centraisPorCod.has(p.cod)) continue;
      vistos.add(p.cod);
      if (!V[p.cnpj] && !O[p.cnpj]) pend.lojasSemValores.push({ cod: p.cod, nome: p.nome, rv: p.rv });
    }
  }
  return { pares: out, pend, centrais };
}

export const totalO = (p: ParCalc) => soma(p.o);
export const totalR = (p: ParCalc) => soma(p.r);

/** Monta o painel geral e um painel por supervisor. */
export function montarPaineis(res: Resultado, config: Config, vendas: BaseValores | null, objetivo: BaseValores | null, agora: string) {
  const inds = ativas(config);
  const V = vendas?.v || {};
  const O = objetivo?.v || {};
  const centraisCods = config.centrais.map((c) => c.cod);
  const supMap = new Map<string, { cod: string; nome: string; ger: string }>();
  for (const p of res.pares) if (!supMap.has(p.sup)) supMap.set(p.sup, { cod: p.sup, nome: p.supNome, ger: p.ger });
  const sups = [...supMap.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const arred = (o: Record<string, number>) => {
    const x: Record<string, number> = {};
    for (const k in o) if (o[k]) x[k] = Math.round(o[k] * 100) / 100;
    return x;
  };
  const cnpjCentral = new Map(config.centrais.map((c) => [c.cod, c.cnpj]));
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const resumoCentrais = (pares: ParCalc[] | null) => {
    const da = pares ? new Set(pares.flatMap((p) => [p.centralCod || '', p.cod])) : null;
    return res.centrais.filter((c) => !da || da.has(c.cod)).map((c) => ({
      cod: c.cod, nome: c.nome, cnpj: cnpjCentral.get(c.cod) || '', rede: c.rede, naCarteira: c.naCarteira, lojas: c.lojas.length,
      o: r2(c.o), r: r2(c.r), oDistr: r2(c.oDistr), rDistr: r2(c.rDistr),
    }));
  };
  const montar = (pares: ParCalc[], todas: boolean): Painel => {
    const lojas: Painel['lojas'] = {};
    for (const p of pares) {
      if (lojas[p.cod]) continue;
      const b: Record<string, [number, number]> = {};
      for (const i of inds) {
        const o = O[p.cnpj]?.[i.cod] || 0, r = V[p.cnpj]?.[i.cod] || 0;
        if (o || r) b[i.cod] = [Math.round(o * 100) / 100, Math.round(r * 100) / 100];
      }
      lojas[p.cod] = { cnpj: p.cnpj, b };
    }
    return {
      v: FORMATO_PAINEL,
      geradoEm: agora,
      mes: vendas?.mes || objetivo?.mes || '',
      vendasAte: vendas?.ate || '',
      ind: inds.map((i) => [i.cod, i.nome]),
      sups,
      pares: pares.map((p) => ({ ...p, o: arred(p.o), r: arred(p.r), ro: Math.round(p.ro * 100) / 100, rr: Math.round(p.rr * 100) / 100 })),
      lojas,
      centraisLojas: centraisCods,
      centrais: resumoCentrais(todas ? null : pares),
    };
  };
  const geral = montar(res.pares, true);
  const porSup: Record<string, Painel> = {};
  for (const s of sups) porSup[s.cod] = montar(res.pares.filter((p) => p.sup === s.cod), false);
  return { geral, porSup };
}
