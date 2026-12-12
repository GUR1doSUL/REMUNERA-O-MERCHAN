// Dados e publicação do administrador. Todo cálculo roda aqui, no navegador do Bruno.
import type { BaseValores, Config, ItemCatalogo, Par, Pendencias } from '../shared/tipos.ts';
import { calcular, configPadrao, montarPaineis, totalO, totalR, type Resultado } from '../shared/calc.ts';
import { api, ErroApi, gzipJson, pct } from './util.ts';

export type AvisosRoteiro = {
  cnpjInvalidos: { cod: string; nome: string; original: string }[];
  rvsAjustados: { rv: string; prom: string; sups: string[]; escolhido: string }[];
};
export type ConfigCompleta = Config & { avisosRoteiro?: AvisosRoteiro };

export type DadosAdmin = {
  rev: number;
  carteiraId: number | null;
  pares: Par[];
  config: ConfigCompleta;
  vendas: BaseValores | null;
  objetivo: BaseValores | null;
  catalogo: ItemCatalogo[];
  objetos: { chave: string; versao: string; tamanho: number; atualizado_em: string }[];
  meses: string[];
};

async function obj<T>(chave: string): Promise<T | null> {
  try { return await api<T>(`/admin/obj/${chave}`); } catch (e) {
    if (e instanceof ErroApi && e.status === 404) return null;
    throw e;
  }
}

export async function carregarAdmin(): Promise<DadosAdmin> {
  const est = await api<{ carteiraAtiva: number | null; rev: number; objetos: DadosAdmin['objetos']; meses: string[] }>('/admin/estado');
  const [config, vendas, objetivo, catalogo, pares] = await Promise.all([
    obj<ConfigCompleta>('config'), obj<BaseValores>('vendas'), obj<BaseValores>('objetivo'), obj<ItemCatalogo[]>('catalogo'),
    est.carteiraAtiva ? api<Par[]>(`/admin/carteiras/${est.carteiraAtiva}`) : Promise.resolve([] as Par[]),
  ]);
  return {
    rev: est.rev, carteiraId: est.carteiraAtiva, pares, config: config || configPadrao(), vendas, objetivo,
    catalogo: catalogo || [], objetos: est.objetos, meses: est.meses,
  };
}

export function recalcular(d: Pick<DadosAdmin, 'pares' | 'config' | 'vendas' | 'objetivo'>): Resultado {
  return calcular(d.pares, d.config, d.vendas, d.objetivo);
}

/** % por promotor, por supervisor e total — para comparar antes × depois. */
export function porcentagens(res: Resultado) {
  const rv = new Map<string, { o: number; r: number }>(), sup = new Map<string, { o: number; r: number; nome: string }>();
  let o = 0, r = 0;
  for (const p of res.pares) {
    const po = totalO(p), pr = totalR(p);
    o += po; r += pr;
    const a = rv.get(p.rv) || rv.set(p.rv, { o: 0, r: 0 }).get(p.rv)!;
    a.o += po; a.r += pr;
    const s = sup.get(p.sup) || sup.set(p.sup, { o: 0, r: 0, nome: p.supNome }).get(p.sup)!;
    s.o += po; s.r += pr;
  }
  return {
    rv: new Map([...rv].map(([k, v]) => [k, pct(v.r, v.o)])),
    sup: new Map([...sup].map(([k, v]) => [k, { p: pct(v.r, v.o), nome: v.nome, o: v.o, r: v.r }])),
    total: pct(r, o), o, r,
  };
}

export type Publicacao = {
  pares?: Par[]; // nova versão da carteira
  origem?: string;
  descricao?: string;
  ativar?: number; // restaurar versão existente
  paresAtivar?: Par[]; // os pares dessa versão (para recalcular)
  config?: ConfigCompleta;
  vendas?: BaseValores | null;
  objetivo?: BaseValores | null;
  catalogo?: ItemCatalogo[];
  pedidoId?: number;
};

/** Recalcula tudo e publica numa única gravação. Devolve os dados atualizados. */
export async function publicar(atual: DadosAdmin, pub: Publicacao): Promise<DadosAdmin> {
  const novo: DadosAdmin = {
    ...atual,
    pares: pub.pares ?? pub.paresAtivar ?? atual.pares,
    config: pub.config ?? atual.config,
    vendas: pub.vendas !== undefined ? pub.vendas : atual.vendas,
    objetivo: pub.objetivo !== undefined ? pub.objetivo : atual.objetivo,
    catalogo: pub.catalogo ?? atual.catalogo,
  };
  const res = recalcular(novo);
  const agora = new Date().toISOString();
  const { geral, porSup } = montarPaineis(res, novo.config, novo.vendas, novo.objetivo, agora);
  const pend: Pendencias & { geradoEm: string; centrais: Resultado['centrais'] } = {
    ...res.pend,
    cnpjInvalidos: novo.config.avisosRoteiro?.cnpjInvalidos || [],
    geradoEm: agora,
    centrais: res.centrais,
  };
  const fd = new FormData();
  const objetos: string[] = [];
  const add = async (k: string, v: unknown) => { fd.append(k, await gzipJson(v), k); objetos.push(k); };
  await add('painel:geral', geral);
  for (const [s, p] of Object.entries(porSup)) await add(`painel:sup:${s}`, p);
  await add('pendencias', pend);
  if (pub.config) await add('config', novo.config);
  if (pub.vendas) await add('vendas', novo.vendas);
  if (pub.objetivo) await add('objetivo', novo.objetivo);
  if (pub.catalogo) await add('catalogo', novo.catalogo);
  const remover = atual.objetos.map((o) => o.chave).filter((k) => k.startsWith('painel:sup:') && !objetos.includes(k));
  const manifesto: Record<string, unknown> = { rev: atual.rev, objetos, remover };
  if (pub.pares) {
    manifesto.carteira = { origem: pub.origem || 'ajuste', descricao: pub.descricao || '', pares: pub.pares.length };
    fd.append('carteira', await gzipJson(pub.pares), 'carteira');
  } else if (pub.ativar) manifesto.ativar = pub.ativar;
  if (pub.pedidoId) manifesto.pedido = { id: pub.pedidoId };
  fd.append('manifesto', JSON.stringify(manifesto));
  const r = await api<{ rev: number; carteiraAtiva: number | null }>('/admin/publicar', { method: 'POST', body: fd });
  const est = await api<{ objetos: DadosAdmin['objetos'] }>('/admin/estado');
  return { ...novo, rev: r.rev, carteiraId: r.carteiraAtiva, objetos: est.objetos };
}

/** CNPJs a guardar ao ler vendas/objetivo: carteira + centrais + lojas de pedidos de inclusão aguardando. */
export function cnpjsParaGuardar(d: DadosAdmin, extras: string[] = []) {
  return new Set([...d.pares.map((p) => p.cnpj), ...d.config.centrais.map((c) => c.cnpj), ...extras].filter(Boolean));
}
