// Lê as bases fictícias geradas por scripts/gerar-ficticios.ts (xlsx de verdade) e confere o fluxo completo.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { openAsBlob, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerCentraisBaseAntiga, lerObjetivo, lerRoteiro, lerVendas } from '../src/shared/leitor/bases.ts';
import { calcular, configPadrao, totalO } from '../src/shared/calc.ts';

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
  const cfg = configPadrao(); cfg.centrais = centrais;
  const r = calcular(pares, cfg, v.base, o.base);
  const central = r.pares.filter((p) => p.cod === centrais[0].cod);
  assert.ok(central.every((p) => p.ro >= 0));
  const soma = r.pares.reduce((a, p) => a + totalO(p), 0);
  assert.ok(soma > 0);
});
