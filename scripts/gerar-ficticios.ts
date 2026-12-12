// Gera bases FICTÍCIAS no formato das extrações do Ephesus, para testes.
// Uso: node --experimental-strip-types scripts/gerar-ficticios.ts <pasta> [semente]
import { mkdirSync, writeFileSync } from 'node:fs';
import { gerarXlsx } from '../src/web/xlsx.ts';

const pasta = process.argv[2] || 'ficticios';
let semente = Number(process.argv[3] || 7);
const rnd = () => { semente = (semente * 16807) % 2147483647; return (semente - 1) / 2147483646; };
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

const IND: [string, string][] = [['502', 'NISSIN FOODS'], ['507', 'GSK'], ['529', 'MONDELEZ'], ['530', 'P&G'], ['531', 'SC JOHNSON'], ['540', 'MARS PET'], ['555', 'HAVAIANAS'], ['558', 'SINTER'], ['523', 'LINDT'], ['565', 'EMS']];
const CID = ['PORTO ALEGRE', 'CANOAS', 'NOVO HAMBURGO', 'CAXIAS DO SUL', 'PELOTAS', 'SANTA MARIA'];
const NOMES = ['MARINA LOPES', 'DIEGO ALVES', 'PATRICIA NUNES', 'LUCAS FONTANA', 'BIANCA ROCHA', 'THIAGO MOURA', 'CAMILA TEIXEIRA', 'RODRIGO PIRES', 'FERNANDA LIMA', 'GUSTAVO REIS', 'ALINE BATISTA', 'EDUARDO BRUM'];
const SUPS = [['900001', 'ANA PAULA RIBEIRO', 'LEONARDO'], ['900002', 'CARLOS MENEZES', 'LEONARDO'], ['900003', 'JULIANA PRADO', 'FERNANDO']];
const L1 = ['MERCADO', 'SUPERMERCADO', 'COMERCIAL', 'ATACADO'];
const L2 = ['BOM PRECO', 'VITORIA', 'SOL NASCENTE', 'PRIMAVERA', 'BELA VISTA', 'SANTA CLARA', 'FAMILIA', 'ESTRELA', 'PROGRESSO', 'UNIAO'];

type Loja = { cod: number; cnpj: string; nome: string; cid: string };
const lojas: Loja[] = [];
for (let i = 0; i < 90; i++) lojas.push({ cod: 300000 + i * 37, cnpj: String(11222333000100 + i * 1013).padStart(14, '0'), nome: `${pick(L1)} ${pick(L2)} ${i + 1} LTDA`, cid: pick(CID) });
// rede fictícia com central (a central é a loja 0; lojas 1..4 da mesma rede)
const central = lojas[0];

const prom = NOMES.map((n, i) => ({ rv: String(1101 + i), nome: n, sup: SUPS[i % 3] }));
const visitas: (string | number)[][] = [];
const cab = ['cd_regiao_venda_superior', 'nm_regiao_venda_superior', 'cd_pessoa_regiao_venda_superior', 'nm_pessoa_regiao_venda_superior', 'cd_regiao_venda', 'nm_regiao_venda', 'cd_pessoa_regiao_venda', 'nm_pessoa_regiao_venda', 'dt_visita', 'cd_pessoa', 'nm_pessoa', 'nm_fantasia', 'nr_documento', 'nm_atividade', 'nm_cidade', 'marcas'];
const porGerente: Record<string, (string | number)[][]> = { LEONARDO: [cab], FERNANDO: [cab] };
lojas.forEach((l, i) => {
  const p = prom[i % prom.length];
  const todas = rnd() < 0.25;
  const marcas = todas ? '' : '[' + IND.filter(() => rnd() < 0.35).map((x) => x[0]).slice(0, 4).join(',') + ']';
  const m = marcas === '[]' ? '[502]' : marcas;
  for (let v = 0; v < 3; v++) {
    porGerente[p.sup[2]].push([1000 + Number(p.sup[0].slice(-1)), `SC PROMOTORES ${p.sup[2]}`, Number(p.sup[0]), p.sup[1], Number(p.rv), `PROMOTOR ${p.rv}`, 400000 + Number(p.rv), p.nome, `2026-11-0${v + 2}`, l.cod, l.nome, l.nome.replace(' LTDA', ''), l.cnpj, 'SM DE 05 A 09 CHECK-OUTS', l.cid, m]);
  }
  if (i % 11 === 3) { // segundo promotor só com MONDELEZ
    const q = prom[(i + 5) % prom.length];
    porGerente[q.sup[2]].push([1000, 'SC PROMOTORES', Number(q.sup[0]), q.sup[1], Number(q.rv), `PROMOTOR ${q.rv}`, 400000 + Number(q.rv), q.nome, '2026-11-03', l.cod, l.nome, l.nome, l.cnpj, 'SM', l.cid, '[529]']);
  }
});

const vendas: (string | number)[][] = [['nr_nota_fiscal', 'dt_emissao', 'cd_pessoa', 'nm_pessoa', 'nr_cnpj_cpf', 'nm_cidade', 'cd_grupo', 'nm_grupo', 'nm_produto', 'vl_financeiro']];
const objetivo: (string | number)[][] = [['gc', 'ngc', 'codigo', 'cnpj', 'cliente', 'cidade', 'uf', 'codigo', 'grupo', 'vl_objetivo_novembro']];
let nf = 1;
for (const l of [...lojas, ...Array.from({ length: 30 }, (_, i) => ({ cod: 500000 + i, cnpj: String(55666777000100 + i * 7).padStart(14, '0'), nome: `CLIENTE SEM PROMOTOR ${i + 1}`, cid: pick(CID) }))]) {
  for (const [c, n] of IND) {
    if (rnd() < 0.3) continue;
    const base = Math.round((800 + rnd() * 9000) * (l === central ? 6 : 1));
    objetivo.push([1, 'X', l.cod, l.cnpj, l.nome, l.cid, 'RS', Number(c), n, base]);
    const real = base * (0.55 + rnd() * 0.85);
    const notas = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < notas; k++) vendas.push([nf++, 46327 + Math.floor(rnd() * 25), l.cod, l.nome, l.cnpj, l.cid, Number(c), n, 'PRODUTO TESTE', Math.round((real / notas) * 100) / 100]);
  }
}
const baseAntiga: (string | number)[][] = [['', '', '', '', '', '', '', '', '', '', '', ''], ['FILIAL', 'SUPERVISOR', 'RV', 'NOME', 'CIDADE', 'ATIVIDADE', 'CNPJ', 'CNPJ RAIZ', 'CÓDIGO REDE', 'COMPRA CENTRALIZADA', 'CODIGO CLIENTE', 'CLIENTE']];
baseAntiga.push(['', '', '', '', central.cid, '', central.cnpj, '', 'R900', 'sim - central', central.cod, central.nome]);
for (const l of lojas.slice(1, 5)) baseAntiga.push(['', '', '', '', l.cid, '', l.cnpj, '', 'R900', 'sim', l.cod, l.nome]);

mkdirSync(pasta, { recursive: true });
const salvar = async (n: string, l: (string | number)[][], aba = 'Planilha1') => writeFileSync(`${pasta}/${n}`, new Uint8Array(await (await gerarXlsx([{ nome: aba, linhas: l }])).arrayBuffer()));
await salvar('ROTEIRO_LEONARDO.xlsx', porGerente.LEONARDO);
await salvar('ROTEIRO_FERNANDO.xlsx', porGerente.FERNANDO);
await salvar('VENDAS_NOVEMBRO.xlsx', vendas, 'Base de dados');
await salvar('OBJETIVO.xlsx', objetivo, 'Objetivo anual');
await salvar('BASE_ANTIGA.xlsx', baseAntiga, 'Base de clientes');
console.log(`Bases fictícias em ${pasta}: ${lojas.length} lojas, ${vendas.length - 1} linhas de venda, ${objetivo.length - 1} de objetivo.`);
