// Operações sobre a carteira (lista de pares promotor × loja).
import type { DadosPedido, Par } from './tipos.ts';
import { chavePar, normCnpj } from './calc.ts';

/** Substituir: a carteira passa a ser exatamente a do arquivo. */
export function substituir(_atual: Par[], novo: Par[]): Par[] {
  return ordenar(novo.map((p) => ({ ...p })));
}

/**
 * Mesclar: lojas presentes no arquivo têm seus pares trocados pelos do arquivo;
 * lojas ausentes continuam com quem estavam. Os dados do promotor (nome, supervisor, gerente)
 * de cada RV do arquivo são atualizados em toda a carteira.
 */
export function mesclar(atual: Par[], novo: Par[]): Par[] {
  const lojasNovas = new Set(novo.map((p) => p.cod));
  const metaRv = new Map<string, Pick<Par, 'prom' | 'promCod' | 'sup' | 'supNome' | 'ger'>>();
  for (const p of novo) if (!metaRv.has(p.rv)) metaRv.set(p.rv, { prom: p.prom, ...(p.promCod ? { promCod: p.promCod } : {}), sup: p.sup, supNome: p.supNome, ger: p.ger });
  const mantidos = atual.filter((p) => !lojasNovas.has(p.cod)).map((p) => ({ ...p, ...(metaRv.get(p.rv) || {}) }));
  return ordenar([...mantidos, ...novo.map((p) => ({ ...p }))]);
}

export function ordenar(pares: Par[]): Par[] {
  return pares.sort((a, b) => a.supNome.localeCompare(b.supNome) || a.prom.localeCompare(b.prom) || a.nome.localeCompare(b.nome) || a.cod.localeCompare(b.cod));
}

export type Diferenca = {
  entram: Par[]; saem: Par[];
  trocam: { de: Par; para: Par }[]; // mesma loja, outro promotor
  industrias: { antes: Par; depois: Par }[];
  promotoresNovos: string[]; promotoresSaem: string[];
};

const igualMarcas = (a: string[] | null, b: string[] | null) =>
  (a === null && b === null) || (!!a && !!b && a.length === b.length && [...a].sort().join() === [...b].sort().join());

export function comparar(antes: Par[], depois: Par[]): Diferenca {
  const A = new Map(antes.map((p) => [chavePar(p), p]));
  const D = new Map(depois.map((p) => [chavePar(p), p]));
  const entram0 = depois.filter((p) => !A.has(chavePar(p)));
  const saem0 = antes.filter((p) => !D.has(chavePar(p)));
  const trocam: Diferenca['trocam'] = [];
  const usados = new Set<Par>();
  for (const s of saem0) {
    const e = entram0.find((x) => x.cod === s.cod && !usados.has(x));
    if (e) { usados.add(e); usados.add(s); trocam.push({ de: s, para: e }); }
  }
  const industrias: Diferenca['industrias'] = [];
  for (const [k, d] of D) {
    const a = A.get(k);
    if (a && !igualMarcas(a.mar, d.mar)) industrias.push({ antes: a, depois: d });
  }
  const rvsA = new Set(antes.map((p) => p.rv)), rvsD = new Set(depois.map((p) => p.rv));
  return {
    entram: entram0.filter((p) => !usados.has(p)),
    saem: saem0.filter((p) => !usados.has(p)),
    trocam, industrias,
    promotoresNovos: [...rvsD].filter((r) => !rvsA.has(r)),
    promotoresSaem: [...rvsA].filter((r) => !rvsD.has(r)),
  };
}

/** Confere se um pedido pode ser aplicado; devolve a mensagem de erro ou null. */
export function validarPedido(pares: Par[], d: DadosPedido): string | null {
  const doRv = pares.filter((p) => p.rv === d.rv);
  if (!doRv.length) return 'Promotor não encontrado na carteira atual.';
  const par = pares.find((p) => p.rv === d.rv && p.cod === d.cod);
  const outros = pares.filter((p) => p.cod === d.cod && p.rv !== d.rv);
  const conflito = (mar: string[] | null, ignorarRv?: string) => {
    if (!mar) return null;
    for (const o of outros) {
      if (o.rv === ignorarRv) continue;
      const rep = mar.filter((c) => (o.mar || []).includes(c));
      if (rep.length) return `Outro promotor (${o.prom}) já atende ${rep.join(', ')} nesta loja.`;
    }
    return null;
  };
  switch (d.tipo) {
    case 'incluir': {
      if (par) return 'Esta loja já está na carteira deste promotor.';
      if (d.loja.manual) {
        if (!/^\d{1,12}$/.test(d.cod)) return 'Informe o código do cliente no Ephesus (só números).';
        if (!docValido(d.loja.cnpj)) return 'CNPJ ou CPF inválido: confira os dígitos.';
        if (d.loja.nome.trim().length < 3) return 'Informe o nome da loja.';
        if (!d.loja.cid.trim()) return 'Informe a cidade da loja.';
        const mesmoCod = pares.find((p) => p.cod === d.cod);
        if (mesmoCod && normCnpj(mesmoCod.cnpj) !== normCnpj(d.loja.cnpj)) return `O código ${d.cod} já é da loja ${mesmoCod.nome}, com outro CNPJ. Confira o código.`;
      }
      return conflito(d.mar);
    }
    case 'retirar':
      if (!par) return 'Esta loja não está mais na carteira deste promotor.';
      if (!d.motivo?.trim()) return 'Informe o motivo da retirada.';
      return null;
    case 'transferir': {
      if (!par) return 'Esta loja não está mais na carteira deste promotor.';
      if (d.para === d.rv) return 'Escolha outro promotor.';
      if (!pares.some((p) => p.rv === d.para)) return 'Promotor de destino não encontrado.';
      if (pares.some((p) => p.rv === d.para && p.cod === d.cod)) return 'O promotor de destino já atende esta loja.';
      return null;
    }
    case 'industrias':
      if (!par) return 'Esta loja não está mais na carteira deste promotor.';
      return conflito(d.mar);
  }
}

export function aplicarPedido(pares: Par[], d: DadosPedido): Par[] {
  const erro = validarPedido(pares, d);
  if (erro) throw new Error(erro);
  const meta = (rv: string) => {
    const p = pares.find((x) => x.rv === rv)!;
    return { rv: p.rv, prom: p.prom, ...(p.promCod ? { promCod: p.promCod } : {}), sup: p.sup, supNome: p.supNome, ger: p.ger };
  };
  switch (d.tipo) {
    case 'incluir':
      return ordenar([...pares.map((p) => ({ ...p })), {
        ...meta(d.rv), cod: d.cod, cnpj: d.loja.cnpj, nome: d.loja.nome, cid: d.loja.cid, ativ: d.loja.ativ || '', mar: d.mar,
      }]);
    case 'retirar':
      return pares.filter((p) => !(p.rv === d.rv && p.cod === d.cod)).map((p) => ({ ...p }));
    case 'transferir':
      return ordenar(pares.map((p) => (p.rv === d.rv && p.cod === d.cod ? { ...p, ...meta(d.para) } : { ...p })));
    case 'industrias':
      return pares.map((p) => (p.rv === d.rv && p.cod === d.cod ? { ...p, mar: d.mar } : { ...p }));
  }
}

export function resumoPedido(pares: Par[], d: DadosPedido, nomeInd: Record<string, string>): string {
  const prom = (rv: string) => pares.find((p) => p.rv === rv)?.prom || `RV ${rv}`;
  const loja = d.tipo === 'incluir' ? d.loja.nome : pares.find((p) => p.cod === d.cod)?.nome || `cliente ${d.cod}`;
  const inds = (m: string[] | null) => (m && m.length ? m.map((c) => nomeInd[c] || c).join(', ') : 'todas as indústrias');
  switch (d.tipo) {
    case 'incluir': return `Incluir ${loja} (${d.cod}${d.loja.manual ? ` · CNPJ ${d.loja.cnpj} · ${d.loja.cid} · loja nova cadastrada à mão` : ''}) para ${prom(d.rv)} · ${inds(d.mar)}`;
    case 'retirar': return `Retirar ${loja} (${d.cod}) de ${prom(d.rv)} · motivo: ${d.motivo}`;
    case 'transferir': return `${loja} (${d.cod}): de ${prom(d.rv)} para ${prom(d.para)}`;
    case 'industrias': return `${loja} (${d.cod}) com ${prom(d.rv)}: passa a atender ${inds(d.mar)}`;
  }
}

/** CNPJ (14) ou CPF (11) com dígitos verificadores certos; aceita sem os zeros à esquerda. */
export function docValido(v: string): boolean {
  const d = String(v || '').replace(/\D/g, '');
  if (!d || d.length > 14) return false;
  const dv = (base: string, pesos: number[]) => { const s = pesos.reduce((a, p, i) => a + p * Number(base[i]), 0) % 11; return s < 2 ? 0 : 11 - s; };
  const cnpj = d.padStart(14, '0');
  if (!/^(\d)\1{13}$/.test(cnpj)) {
    const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], p2 = [6, ...p1];
    if (dv(cnpj, p1) === Number(cnpj[12]) && dv(cnpj, p2) === Number(cnpj[13])) return true;
  }
  if (d.length <= 11) {
    const cpf = d.padStart(11, '0');
    if (/^(\d)\1{10}$/.test(cpf)) return false;
    const q = [10, 9, 8, 7, 6, 5, 4, 3, 2];
    return dv(cpf, q) === Number(cpf[9]) && dv(cpf, [11, ...q]) === Number(cpf[10]);
  }
  return false;
}
