// Lê as bases fictícias geradas por scripts/gerar-ficticios.ts (xlsx de verdade) e confere o fluxo completo.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { openAsBlob, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerCentraisBaseAntiga, lerObjetivo, lerRoteiro, lerVendas } from '../src/shared/leitor/bases.ts';
import { calcular, configPadrao, totalO } from '../src/shared/calc.ts';
import { juntarCatalogo } from '../src/shared/tipos.ts';

let pasta = '';
const arq = async (n: string) => { const b = await openAsBlob(join(pasta, n)); Object.defineProperty(b, 'name', { value: n }); return b; };

before(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ficticios-'));
  execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', 'scripts/gerar-ficticios.ts', pasta, '7']);
});

test('lê roteiro, vendas, objetivo e centrais fictícios e calcula', async () => {
  const leo = await lerRoteiro(await arq('ROTEIRO_LEONARDO.xlsx'), 'LEONARDO');
  const fer = await lerRoteiro(await arq('ROTEIRO_FERNANDO.xlsx'), 'FERNANDO');
  const pares = [...leo.pares, ...fer.pares];
  assert.ok(pares.length >= 90);
  assert.ok(pares.every((p) => p.ger === 'LEONARDO' || p.ger === 'FERNANDO'));
  assert.ok(pares.every((p) => p.promCod && /^\d+$/.test(p.promCod)), 'guarda o código de pessoa do promotor');
  const centrais = await lerCentraisBaseAntiga(await arq('BASE_ANTIGA.xlsx'));
  assert.equal(centrais.length, 1);
  assert.equal(centrais[0].lojas.length, 4);
  const manter = new Set([...pares.map((p) => p.cnpj), centrais[0].cnpj]);
  const v = await lerVendas(await arq('VENDAS_NOVEMBRO.xlsx'), manter);
  assert.equal(v.base.mes, '2026-11');
  assert.equal(v.catalogo.length, 120); // 90 lojas + 30 sem promotor
  assert.ok(Object.keys(v.base.v).every((c) => manter.has(c)), 'só guarda clientes da carteira');
  const o = await lerObjetivo(await arq('OBJETIVO.xlsx'), manter, v.base.mes);
  assert.equal(o.base.coluna, 'vl_objetivo_novembro');
  assert.ok(o.catalogo.length > 0, 'o objetivo também traz clientes para a busca');
  assert.ok(o.catalogo.every((c) => c.cod && c.nome && !/^5\d\d$/.test(c.cod)), 'usa o código do cliente, não o da indústria');
  const cfg = configPadrao(); cfg.centrais = centrais;
  const r = calcular(pares, cfg, v.base, o.base);
  const central = r.pares.filter((p) => p.cod === centrais[0].cod);
  assert.ok(central.every((p) => p.ro >= 0));
  const soma = r.pares.reduce((a, p) => a + totalO(p), 0);
  assert.ok(soma > 0);
});

test('cadastro de clientes: vendas e objetivo se somam sem apagar um ao outro', () => {
  const v1 = [{ cod: '1', cnpj: '11', nome: 'A', cid: 'X' }, { cod: '2', cnpj: '22', nome: 'B', cid: 'X' }];
  const o1 = [{ cod: '2', cnpj: '22', nome: 'B obj', cid: 'X' }, { cod: '3', cnpj: '33', nome: 'C', cid: 'Y' }];
  let c = juntarCatalogo([], v1, 'vendas');
  c = juntarCatalogo(c, o1, 'objetivo');
  assert.deepEqual(c.map((x) => x.cod).sort(), ['1', '2', '3']);
  assert.equal(c.find((x) => x.cod === '2')!.nome, 'B', 'em código repetido vale o da venda');
  assert.equal(c.find((x) => x.cod === '3')!.f, 'o');
  // nova base de vendas: troca os clientes de venda e mantém os só do objetivo
  c = juntarCatalogo(c, [{ cod: '4', cnpj: '44', nome: 'D', cid: 'Z' }], 'vendas');
  assert.deepEqual(c.map((x) => x.cod).sort(), ['3', '4']);
  // nova base de objetivo: troca os do objetivo
  c = juntarCatalogo(c, [{ cod: '5', cnpj: '55', nome: 'E', cid: 'Z' }], 'objetivo');
  assert.deepEqual(c.map((x) => x.cod).sort(), ['4', '5']);
});
