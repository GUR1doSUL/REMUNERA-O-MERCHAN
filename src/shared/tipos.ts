// Tipos compartilhados entre o site (navegador) e o servidor (Worker).

/** Um par promotor × loja da carteira. */
export type Par = {
  rv: string; // código da região de venda do promotor (RV)
  prom: string; // nome do promotor
  promCod?: string; // código de pessoa do promotor no Ephesus (cd_pessoa_regiao_venda)
  sup: string; // código do supervisor (cd_pessoa_regiao_venda_superior)
  supNome: string;
  ger: string; // gerente (nome curto, ex.: LEONARDO)
  cod: string; // código do cliente (cd_pessoa)
  cnpj: string; // só dígitos, sem zeros à esquerda
  nome: string;
  cid: string;
  ativ: string;
  /** Indústrias do roteiro. null = "sem marcas" (todas, menos as de outro promotor na mesma loja). */
  mar: string[] | null;
};

/** Totais por CNPJ e por código de indústria. */
export type Valores = Record<string, Record<string, number>>;

export type BaseValores = {
  tipo: 'vendas' | 'objetivo';
  mes: string; // AAAA-MM
  arquivo: string;
  enviadoEm: string;
  linhasLidas: number;
  /** vendas: última data de emissão encontrada (AAAA-MM-DD). */
  ate?: string;
  /** objetivo: coluna usada (ex.: vl_objetivo_novembro). */
  coluna?: string;
  nomes: Record<string, string>; // código da indústria → nome visto no arquivo
  v: Valores;
};

export type Central = {
  cod: string; // código do cliente da central
  cnpj: string;
  nome: string;
  rede: string;
  lojas: string[]; // códigos dos clientes que recebem o rateio
};

export type Industria = { cod: string; nome: string; ativa: boolean };

export type Config = {
  industrias: Industria[];
  centrais: Central[];
};

/** Cliente para a busca do "Incluir loja". f: 'o' = veio só da base de objetivo (sem venda no período). */
export type ItemCatalogo = { cod: string; cnpj: string; nome: string; cid: string; f?: 'o' };

/**
 * Junta o cadastro de clientes de uma base nova com o que já existe: a base nova substitui só os clientes
 * da mesma origem (vendas ou objetivo); em código repetido, vale o da base de vendas.
 */
export function juntarCatalogo(atual: ItemCatalogo[], novo: ItemCatalogo[], origem: 'vendas' | 'objetivo'): ItemCatalogo[] {
  if (origem === 'vendas') {
    const cods = new Set(novo.map((c) => c.cod));
    return [...novo.map(({ f: _f, ...c }) => c), ...atual.filter((c) => c.f === 'o' && !cods.has(c.cod))];
  }
  const daVenda = atual.filter((c) => c.f !== 'o');
  const cods = new Set(daVenda.map((c) => c.cod));
  return [...daVenda, ...novo.filter((c) => !cods.has(c.cod)).map((c) => ({ ...c, f: 'o' as const }))];
}

/** Resultado de um par depois do cálculo. o/r já incluem o rateio de central. */
export type ParCalc = Par & {
  eff: string[];
  o: Record<string, number>;
  r: Record<string, number>;
  ro: number; // parte do objetivo vinda de rateio
  rr: number;
  rede: string;
  central?: string; // nome da central de origem do rateio
  centralCod?: string; // código de cliente da central de origem do rateio
};

export type Pendencias = {
  sobreposicoes: { cod: string; nome: string; rv1: string; rv2: string; inds: string[] }[];
  naoDistribuido: { central: string; cod: string; ind: string; o: number; r: number; motivo: string }[];
  codigosSemNome: { cod: string; pares: number }[];
  rvVariosSup: { rv: string; prom: string; sups: string[] }[];
  rvVariosNomes: { rv: string; nomes: string[] }[];
  lojasSemValores: { cod: string; nome: string; rv: string }[];
  cnpjInvalidos: { cod: string; nome: string; original: string }[];
};

/** O que cada pessoa baixa para ver o painel. */
export type Painel = {
  v: number;
  geradoEm: string;
  mes: string;
  vendasAte: string;
  ind: [string, string][];
  sups: { cod: string; nome: string; ger: string }[];
  pares: ParCalc[];
  /** valores próprios por loja e indústria (sem rateio), para a prévia dos pedidos */
  lojas: Record<string, { cnpj: string; b: Record<string, [number, number]> }>;
  centraisLojas: string[]; // códigos de lojas que são centrais (ficam com zero)
  /** Centrais cadastradas (geral: todas; supervisor: as que mandam rateio para a equipe). Valores da própria central. */
  centrais?: { cod: string; nome: string; cnpj: string; rede: string; naCarteira: boolean; lojas: number; o: number; r: number; oDistr: number; rDistr: number }[];
};

export type TipoPedido = 'incluir' | 'retirar' | 'transferir' | 'industrias';

export type DadosPedido =
  | { tipo: 'incluir'; rv: string; cod: string; mar: string[] | null; loja: { cnpj: string; nome: string; cid: string; ativ?: string; manual?: true } }
  | { tipo: 'retirar'; rv: string; cod: string; motivo: string }
  | { tipo: 'transferir'; rv: string; cod: string; para: string }
  | { tipo: 'industrias'; rv: string; cod: string; mar: string[] | null };

export type Pedido = {
  id: number;
  criadoEm: string;
  autorId: number;
  autorNome: string;
  sup: string;
  tipo: TipoPedido;
  dados: DadosPedido;
  resumo: string;
  impacto: { antes: number; depois: number; equipeAntes: number; equipeDepois: number } | null;
  status: 'aguardando' | 'aprovado' | 'recusado' | 'cancelado';
  decididoEm: string | null;
  decididoPor: string | null;
  motivo: string | null;
};

export type Papel = 'admin' | 'gerente' | 'supervisor';
export type Eu = { id: number; nome: string; papel: Papel; sup: string | null };

export const FORMATO_PAINEL = 3;
