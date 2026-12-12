import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Pendencias } from '../../../shared/tipos.ts';
import type { ResumoCentral } from '../../../shared/calc.ts';
import { api as chamar, brl, dataBr, titulo } from '../../util.ts';
import { Carregando, Tabela } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

type P = Pendencias & { geradoEm: string; centrais: ResumoCentral[] };

export function PendenciasTela({ ctx }: { ctx: Ctx }) {
  const [p, setP] = useState<P | null | undefined>(undefined);
  useEffect(() => { chamar<P>('/admin/obj/pendencias').then(setP).catch(() => setP(null)); }, [ctx.dados.rev]);
  if (p === undefined) return <Carregando />;
  if (!p) return <div class="vazio">Ainda não há cálculo publicado.</div>;
  const prom = (rv: string) => titulo(ctx.dados.pares.find((x) => x.rv === rv)?.prom || `RV ${rv}`);
  const nomeInd = Object.fromEntries(ctx.dados.config.industrias.map((i) => [i.cod, i.nome]));
  const totalND = p.naoDistribuido.reduce((a, x) => a + x.o, 0);
  const avisos = ctx.dados.config.avisosRoteiro;
  return (
    <>
      <div class="linha-titulo"><div><h1>Pendências</h1><p class="sub">Nada aqui bloqueia o cálculo; são avisos para corrigir na origem. Calculado em {dataBr(p.geradoEm)}.</p></div></div>
      <Secao titulo="Mesma indústria com dois promotores na mesma loja" n={p.sobreposicoes.length} texto="A indústria conta para os dois até ser corrigida no roteiro (ou por um pedido de mudança de indústrias).">
        <Tabela cab={['Loja', 'Promotor 1', 'Promotor 2', 'Indústrias repetidas']}>
          {p.sobreposicoes.map((s) => <tr><td>{s.nome}<br /><span class="muted">{s.cod}</span></td><td>{prom(s.rv1)}</td><td>{prom(s.rv2)}</td><td>{s.inds.map((c) => <span class="tag">{nomeInd[c] || c}</span>)}</td></tr>)}
        </Tabela>
      </Secao>
      <Secao titulo="Valor de central que não foi para nenhuma loja" n={p.naoDistribuido.length} texto={`Total de objetivo sem distribuir: ${brl(totalND)}.`}>
        <Tabela cab={['Central', 'Indústria', { t: 'Objetivo', n: true }, { t: 'Realizado', n: true }, 'Motivo']}>
          {p.naoDistribuido.map((x) => <tr><td>{x.central}</td><td>{x.ind}</td><td class="n">{brl(x.o)}</td><td class="n">{brl(x.r)}</td><td>{x.motivo}</td></tr>)}
        </Tabela>
      </Secao>
      <Secao titulo="Lojas da carteira sem vendas nem objetivo guardados" n={p.lojasSemValores.length} texto="Lojas novas entram nos números na próxima carga de vendas e objetivo. Se continuar aqui, a loja não teve venda nem objetivo no mês.">
        <Tabela cab={['Loja', 'Código', 'Promotor']}>{p.lojasSemValores.map((x) => <tr><td>{x.nome}</td><td>{x.cod}</td><td>{prom(x.rv)}</td></tr>)}</Tabela>
      </Secao>
      <Secao titulo="Códigos de indústria do roteiro sem cadastro" n={p.codigosSemNome.length} texto="Ficam fora do cálculo até serem cadastrados na aba Indústrias.">
        <p>{p.codigosSemNome.map((c) => `${c.cod} (${c.pares} lojas)`).join(', ')}</p>
      </Secao>
      <Secao titulo="Promotor com mais de um supervisor no roteiro" n={(avisos?.rvsAjustados || []).length} texto="O site usa o supervisor mais frequente.">
        <p>{(avisos?.rvsAjustados || []).map((r) => `RV ${r.rv} ${titulo(r.prom)}: ${r.sups.map(titulo).join(' / ')} → ficou ${titulo(r.escolhido)}`).join('; ')}</p>
      </Secao>
      <Secao titulo="CNPJ com caractere estranho no roteiro" n={(avisos?.cnpjInvalidos || []).length} texto="O site usa só os números do CNPJ.">
        <p>{(avisos?.cnpjInvalidos || []).map((c) => `${c.nome} (${c.cod})`).join('; ')}</p>
      </Secao>
    </>
  );
}

function Secao({ titulo: t, n, texto, children }: { titulo: string; n: number; texto: string; children: ComponentChildren }) {
  return (
    <details class="bloco" open={n > 0 && n <= 30}>
      <summary style={{ cursor: 'pointer', listStyle: 'none', display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
        <span><h2 style={{ margin: 0, display: 'inline' }}>{t}</h2><br /><span class="nota">{texto}</span></span>
        <span class="pill" style={{ background: n ? '#fbf3df' : '#e7f4ee', color: n ? 'var(--mid)' : 'var(--ok)', fontSize: '16px' }}>{n}</span>
      </summary>
      {n > 0 && <div style={{ marginTop: '12px' }}>{children}</div>}
    </details>
  );
}
