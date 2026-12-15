// Testes das regras de cálculo e da carteira (só dados fictícios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcular, configPadrao, efetivas, montarPaineis, totalO, totalR } from '../src/shared/calc.ts';
import { aplicarPedido, comparar, docValido, mesclar, substituir, validarPedido } from '../src/shared/carteira.ts';
import { data, marcas, numero } from '../src/shared/leitor/bases.ts';
import type { BaseValores, Config, Par } from '../src/shared/tipos.ts';

const par = (rv: string, cod: string, mar: string[] | null, extra: Partial<Par> = {}): Par => ({
  rv, prom: `PROM ${rv}`, sup: 'S1', supNome: 'SUP 1', ger: 'G', cod, cnpj: `9${cod}`, nome: `LOJA ${cod}`, cid: 'X', ativ: '', mar, ...extra,
});
const base = (tipo: 'vendas' | 'objetivo', v: BaseValores['v']): BaseValores => ({ tipo, mes: '2026-11', arquivo: 'f', enviadoEm: '', linhasLidas: 0, nomes: {}, v });
const cfg = (cods: string[], centrais: Config['centrais'] = []): Config => ({ industrias: cods.map((c) => ({ cod: c, nome: `IND ${c}`, ativa: true })), centrais });

test('sem marcas = todas menos as de outro promotor na mesma loja', () => {
  const ps = [par('1', '10', null), par('2', '10', ['B'])];
  assert.deepEqual(efetivas(ps, ['A', 'B', 'C']), [['A', 'C'], ['B']]);
});

test('códigos fora da lista de indústrias ativas são ignorados', () => {
  const ps = [par('1', '10', ['A', 'Z'])];
  assert.deepEqual(efetivas(ps, ['A', 'B']), [['A']]);
});

test('objetivo e realizado somam só as indústrias atendidas', () => {
  const ps = [par('1', '10', ['A'])];
  const r = calcular(ps, cfg(['A', 'B']), base('vendas', { '910': { A: 50, B: 70 } }), base('objetivo', { '910': { A: 100, B: 200 } }));
  assert.equal(totalO(r.pares[0]), 100);
  assert.equal(totalR(r.pares[0]), 50);
});

test('central fica com zero e divide por indústria entre as lojas que atendem', () => {
  const central = { cod: '1', cnpj: '91', nome: 'CENTRAL', rede: 'R', lojas: ['10', '11', '12'] };
  const ps = [par('1', '10', ['A']), par('2', '11', ['A', 'B']), par('3', '12', ['B']), par('4', '1', ['A'])];
  const obj = base('objetivo', { '91': { A: 300, B: 100 } });
  const r = calcular(ps, cfg(['A', 'B'], [central]), base('vendas', {}), obj);
  const t = (rv: string) => totalO(r.pares.find((p) => p.rv === rv)!);
  // A (300) vai para 10, 11 e a própria central (visitada): 100 cada; B (100) vai para 11 e 12: 50 cada
  assert.equal(t('1'), 100);
  assert.equal(t('2'), 150);
  assert.equal(t('3'), 50);
  assert.equal(t('4'), 100);
  assert.equal(r.pend.naoDistribuido.length, 0);
  assert.equal(r.centrais[0].oDistr, 400);
  const loja = r.pares.find((p) => p.rv === '2')!;
  assert.equal(loja.centralCod, '1', 'a loja sabe de qual central vem o rateio');
  assert.equal(loja.central, 'CENTRAL');
});

test('valor de central sem loja elegível vira pendência', () => {
  const central = { cod: '1', cnpj: '91', nome: 'CENTRAL', rede: 'R', lojas: ['10'] };
  const r = calcular([par('1', '10', ['A'])], cfg(['A', 'B'], [central]), null, base('objetivo', { '91': { B: 80 } }));
  assert.equal(r.pend.naoDistribuido.length, 1);
  assert.equal(r.pend.naoDistribuido[0].o, 80);
  assert.equal(totalO(r.pares[0]), 0);
});

test('sobreposição de indústria é apontada e conta para os dois', () => {
  const ps = [par('1', '10', ['A']), par('2', '10', ['A'])];
  const r = calcular(ps, cfg(['A']), null, base('objetivo', { '910': { A: 10 } }));
  assert.equal(r.pend.sobreposicoes.length, 1);
  assert.equal(totalO(r.pares[0]) + totalO(r.pares[1]), 20);
});

test('mesclar troca só as lojas do arquivo e atualiza os dados do promotor', () => {
  const atual = [par('1', '10', ['A']), par('1', '11', ['A']), par('2', '12', ['B'])];
  const arquivo = [par('2', '11', ['A'], { prom: 'NOVO NOME 2' })];
  const m = mesclar(atual, arquivo);
  assert.deepEqual(m.map((p) => `${p.rv}|${p.cod}`).sort(), ['1|10', '2|11', '2|12']);
  assert.equal(m.find((p) => p.cod === '12')!.prom, 'NOVO NOME 2');
  const d = comparar(atual, m);
  assert.equal(d.trocam.length, 1);
  assert.deepEqual(substituir(atual, arquivo).length, 1);
});

test('pedidos: validação e aplicação', () => {
  const ps = [par('1', '10', ['A']), par('2', '11', null), par('2', '10', ['B'])];
  assert.match(validarPedido(ps, { tipo: 'industrias', rv: '1', cod: '10', mar: ['B'] })!, /já atende B/);
  assert.equal(validarPedido(ps, { tipo: 'retirar', rv: '1', cod: '10', motivo: '' }), 'Informe o motivo da retirada.');
  const t = aplicarPedido(ps, { tipo: 'transferir', rv: '2', cod: '11', para: '1' });
  assert.equal(t.find((p) => p.cod === '11')!.rv, '1');
  const inc = aplicarPedido(ps, { tipo: 'incluir', rv: '1', cod: '99', mar: null, loja: { cnpj: '999', nome: 'NOVA', cid: 'Y' } });
  assert.equal(inc.length, 4);
  assert.throws(() => aplicarPedido(ps, { tipo: 'incluir', rv: '1', cod: '10', mar: null, loja: { cnpj: '1', nome: '', cid: '' } }));
});

test('painel por supervisor só leva os pares dele', () => {
  const ps = [par('1', '10', ['A']), par('2', '11', ['A'], { sup: 'S2', supNome: 'SUP 2' })];
  const r = calcular(ps, cfg(['A']), null, base('objetivo', { '910': { A: 5 }, '911': { A: 7 } }));
  const { geral, porSup } = montarPaineis(r, cfg(['A']), null, base('objetivo', {}), 'agora');
  assert.equal(geral.pares.length, 2);
  assert.equal(porSup.S1.pares.length, 1);
  assert.equal(porSup.S2.pares[0].rv, '2');
});

test('painéis levam as centrais: o geral todas, o do supervisor só as que mandam rateio para a equipe', () => {
  const c1 = { cod: '1', cnpj: '91', nome: 'CENTRAL UM', rede: 'R1', lojas: ['10'] };
  const c2 = { cod: '2', cnpj: '92', nome: 'CENTRAL DOIS', rede: 'R2', lojas: ['99'] };
  const ps = [par('1', '10', ['A']), par('2', '11', ['A'], { sup: 'S2', supNome: 'SUP 2' })];
  const config = cfg(['A'], [c1, c2]);
  const obj = base('objetivo', { '91': { A: 40 }, '92': { A: 7 } });
  const r = calcular(ps, config, null, obj);
  const { geral, porSup } = montarPaineis(r, config, null, obj, 'agora');
  assert.deepEqual(geral.centrais!.map((c) => c.cod), ['1', '2']);
  assert.equal(geral.centrais![1].o, 7, 'central sem loja na carteira aparece com o próprio valor');
  assert.equal(geral.centrais![0].cnpj, '91');
  assert.deepEqual(porSup.S1.centrais!.map((c) => c.cod), ['1']);
  assert.deepEqual(porSup.S2.centrais, []);
});

test('leitura de números, datas e marcas', () => {
  assert.equal(numero('1.234,56'), 1234.56);
  assert.equal(numero('-17.600000000000001'), -17.6);
  assert.equal(data('46327'), '2026-11-01');
  assert.equal(data('05/11/2026'), '2026-11-05');
  assert.deepEqual(marcas('[507, 523]'), ['507', '523']);
  assert.equal(marcas(''), null);
  assert.equal(configPadrao().industrias.length, 25);
});

test('ano do objetivo pelo nome do mês fica perto de hoje (virada do ano)', async () => {
  const { anoDoMes } = await import('../src/shared/leitor/bases.ts');
  assert.equal(anoDoMes(11, '', new Date(2026, 11, 12)), 2026); // dezembro subido em dezembro
  assert.equal(anoDoMes(0, '', new Date(2026, 11, 20)), 2027);  // janeiro subido em dezembro
  assert.equal(anoDoMes(11, '', new Date(2027, 0, 3)), 2026);   // dezembro subido em janeiro
  assert.equal(anoDoMes(10, '', new Date(2026, 11, 12)), 2026); // novembro subido em dezembro
});

test('loja nova cadastrada à mão: confere código, CNPJ/CPF, nome e cidade', () => {
  assert.ok(docValido('11222333000181'), 'CNPJ válido');
  assert.ok(docValido('04252011000110'), 'CNPJ válido com zero à esquerda');
  assert.ok(docValido('4252011000110'), 'mesmo CNPJ sem o zero (como a base guarda)');
  assert.ok(docValido('52998224725'), 'CPF válido');
  assert.equal(docValido('11222333000180'), false);
  assert.equal(docValido('11111111111'), false);
  const ps = [par('1', '10', ['A'])];
  const nova = (o: Partial<{ cod: string; cnpj: string; nome: string; cid: string }>) => ({ tipo: 'incluir' as const, rv: '1', cod: o.cod ?? '999', mar: null,
    loja: { cnpj: o.cnpj ?? '11222333000181', nome: o.nome ?? 'MERCADO NOVO', cid: o.cid ?? 'CANOAS', manual: true as const } });
  assert.equal(validarPedido(ps, nova({})), null);
  assert.match(validarPedido(ps, nova({ cod: 'abc' }))!, /código do cliente/);
  assert.match(validarPedido(ps, nova({ cnpj: '123' }))!, /CNPJ ou CPF inválido/);
  assert.match(validarPedido(ps, nova({ nome: '' }))!, /nome da loja/);
  assert.match(validarPedido(ps, nova({ cid: ' ' }))!, /cidade/);
  assert.match(validarPedido(ps, nova({ cod: '10' }))!, /já está na carteira|já é da loja/);
  const depois = aplicarPedido(ps, nova({}));
  assert.equal(depois.length, 2);
  assert.equal(depois.find((p) => p.cod === '999')!.cnpj, '11222333000181');
});
