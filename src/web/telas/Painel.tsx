import { useMemo, useState } from 'preact/hooks';
import type { Eu, Painel as TPainel, ParCalc } from '../../shared/tipos.ts';
import { agrupar, filtrar, FILTROS_VAZIOS, somaPar, totais, type Filtros } from '../dados.ts';
import { baixar, brl, brlCurto, corPct, dataBr, iniciais, nomeMes, pct, pf, titulo } from '../util.ts';
import { Carregando, Icone, Mini, Paginacao, Pill, Tabela, TagCentral, usePaginas } from '../comp.tsx';
import { gerarXlsx } from '../xlsx.ts';

type Aba = 'prom' | 'loja' | 'rede' | 'ind';

/** Dias úteis (seg–sex) que faltam no mês depois da data das vendas. */
function diasUteisRestantes(ate: string) {
  if (!ate) return 0;
  const d = new Date(ate + 'T12:00:00');
  const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
  let n = 0;
  for (let x = new Date(d.getTime() + 86400000); x <= fim; x = new Date(x.getTime() + 86400000)) if (x.getDay() !== 0 && x.getDay() !== 6) n++;
  return n;
}

export function Painel({ eu, painel, erro, fechado }: { eu: Eu; painel: TPainel | null; erro: string; fechado: boolean }) {
  if (erro) return <div class="vazio">{erro}{eu.papel === 'admin' ? ' Comece pela aba Bases: anexe o roteiro, as vendas e o objetivo.' : ''}</div>;
  if (!painel) return <Carregando />;
  return <Conteudo eu={eu} painel={painel} fechado={fechado} />;
}

function Conteudo({ eu, painel, fechado }: { eu: Eu; painel: TPainel; fechado: boolean }) {
  const [f, setF] = useState<Filtros>(FILTROS_VAZIOS);
  const [aba, setAba] = useState<Aba>('prom');
  const [ord, setOrd] = useState<'p' | 'o' | 'r'>('p');
  const ordenarL = <T extends { o: number; r: number; p: number }>(l: T[]) => [...l].sort((a, b) => (ord === 'p' ? b.p - a.p : ord === 'o' ? b.o - a.o : b.r - a.r));

  const ind = f.ind || undefined;
  const nomeInd = useMemo(() => Object.fromEntries(painel.ind), [painel]);
  const cs = useMemo(() => filtrar(painel.pares, f), [painel, f]);
  const t = totais(cs, ind);
  const porProm = useMemo(() => agrupar(cs, (p) => p.rv, (p) => p.prom, ind).sort((a, b) => b.p - a.p), [cs, ind]);
  const lojas = new Set(cs.map((p) => p.cod)).size;
  const falta = Math.max(0, t.o - t.r);
  const dias = fechado ? 0 : diasUteisRestantes(painel.vendasAte);
  const maxP = Math.max(130, ...porProm.map((g) => g.p));
  const cidades = useMemo(() => [...new Set(painel.pares.map((p) => p.cid).filter(Boolean))].sort(), [painel]);
  const promOpts = useMemo(() => agrupar(painel.pares.filter((p) => !f.sup || p.sup === f.sup), (p) => p.rv, (p) => p.prom).sort((a, b) => a.nome.localeCompare(b.nome)), [painel, f.sup]);
  const supSel = painel.sups.find((s) => s.cod === f.sup);
  const pgBarras = usePaginas(porProm, JSON.stringify(f));
  const linhasAba: { k: string; o: number; r: number; p: number; el: () => preact.JSX.Element }[] = useMemo(() => {
    if (aba === 'prom') return porProm.map((g) => ({ k: g.k, o: g.o, r: g.r, p: g.p, el: () => (
      <tr class="clic" onClick={() => { set('rv', g.k); setAba('loja'); }}>
        <td><b>{titulo(g.nome)}</b><br /><span class="muted">RV {g.k}</span></td>
        <td>{titulo(g.pares[0].supNome)} · {new Set(g.pares.map((p) => p.cod)).size} lojas</td>{celulas(g)}
      </tr>) }));
    if (aba === 'loja') return cs.map((x) => { const v = somaPar(x, ind); const p = pct(v.r, v.o); return { k: x.rv + '|' + x.cod, o: v.o, r: v.r, p, el: () => (
      <tr>
        <td><b>{x.nome}</b><br /><span class="muted">{x.cod} · {x.cid}</span>{x.ro ? <><br /><TagCentral p={x} /></> : null}</td>
        <td>{titulo(x.prom)}<br />{tags(x)}</td>{celulas({ o: v.o, r: v.r, p })}
      </tr>) }; });
    if (aba === 'rede') return agrupar(cs, (p) => p.rede || 'Sem rede', (p) => p.rede || 'Sem rede', ind).map((g) => ({ k: g.k, o: g.o, r: g.r, p: g.p, el: () => (
      <tr><td><b>{g.nome}</b></td><td>{new Set(g.pares.map((p) => p.cod)).size} lojas{g.k !== 'Sem rede' ? ' · com central de compras' : ''}</td>{celulas(g)}</tr>) }));
    return painel.ind.map(([c, n]) => {
      let o = 0, r = 0, k = 0;
      for (const p of cs) if (p.eff.includes(c)) { o += p.o[c] || 0; r += p.r[c] || 0; k++; }
      return { c, n, o, r, k, p: pct(r, o) };
    }).filter((x) => x.k).map((x) => ({ k: x.c, o: x.o, r: x.r, p: x.p, el: () => (
      <tr class="clic" onClick={() => set('ind', x.c)}><td><b>{x.n}</b></td><td>{x.k} lojas atendidas</td>{celulas(x)}</tr>) }));
  }, [aba, cs, porProm, ind, painel]);
  const pgTabela = usePaginas(ordenarL(linhasAba), `${aba}|${ord}|${JSON.stringify(f)}`);
  const tituloTela = eu.papel === 'supervisor' ? 'Sua equipe' : supSel ? `Equipe de ${titulo(supSel.nome)}` : 'Todas as equipes';
  const set = (k: keyof Filtros, v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'sup' ? { rv: '' } : {}) }));
  const cab = (a: string, b: string) => [a, b, { t: 'Objetivo', n: true, ord: () => setOrd('o'), ativo: ord === 'o' }, { t: 'Realizado', n: true, ord: () => setOrd('r'), ativo: ord === 'r' }, { t: 'Atingimento', n: true, ord: () => setOrd('p'), ativo: ord === 'p' }];
  const celulas = (g: { o: number; r: number; p: number }) => <><td class="n">{brl(g.o)}</td><td class="n">{brl(g.r)}</td><td class="n"><Mini p={g.p} /><Pill p={g.p} /></td></>;
  const tags = (p: ParCalc) => (p.mar && p.mar.length ? p.mar.map((c) => <span class="tag">{nomeInd[c] || c}</span>) : <span class="tag or">Todas</span>);

  const exportar = async () => {
    const inds = painel.ind;
    const linhas: (string | number)[][] = [[
      'SUPERVISOR', 'GERENTE', 'RV', 'PROMOTOR', 'CODIGO CLIENTE', 'CLIENTE', 'CNPJ', 'CIDADE', 'REDE', 'INDUSTRIAS', 'Objetivo TOTAL', 'Realizado TOTAL', '% Atingimento', 'Central do rateio', 'Rateio central (objetivo)', 'Rateio central (realizado)',
      ...inds.flatMap(([, n]) => [`Objetivo ${n}`, `Realizado ${n}`]),
    ]];
    for (const p of cs) {
      const v = somaPar(p);
      linhas.push([p.supNome, p.ger, Number(p.rv) || p.rv, p.prom, Number(p.cod) || p.cod, p.nome, p.cnpj.padStart(14, '0'), p.cid, p.rede, p.mar ? p.mar.map((c) => nomeInd[c] || c).join(', ') : 'Todas', round(v.o), round(v.r), round(pct(v.r, v.o)) / 100, p.ro || p.rr ? `${p.centralCod || ''} ${p.central || ''}`.trim() : '', round(p.ro), round(p.rr),
        ...inds.flatMap(([c]) => [round(p.o[c] || 0), round(p.r[c] || 0)])]);
    }
    baixar(`Merchan ${nomeMes(painel.mes)}.xlsx`, await gerarXlsx([{ nome: 'Base de clientes', linhas, larguras: [28, 12, 8, 28, 12, 36, 16, 18, 14, 30, 14, 14, 10, 28, 14, 14] }]));
  };

  return (
    <>
      <div class="linha-titulo">
        <div>
          <h1>{tituloTela} em {nomeMes(painel.mes) || 'andamento'}</h1>
          <p class="sub">{fechado ? 'Mês fechado · ' : ''}Atualizado em {dataBr(painel.geradoEm)}{painel.vendasAte ? ` · vendas até ${dataBr(painel.vendasAte)}` : ''}</p>
        </div>
        <button type="button" class="btn sec" onClick={exportar}>Baixar Excel</button>
      </div>

      <div class="hero">
        <div class="big">
          <span class="lbl">Atingimento{ind ? ` · ${nomeInd[ind]}` : ''}</span>
          <span class="pct">{pf(t.p)}</span>
          <div class="bar" role="img" aria-label={`${pf(t.p)} do objetivo`}><span style={{ width: `${Math.min(t.p, 100)}%` }} /></div>
          <div class="row"><span>Realizado <b>{brlCurto(t.r)}</b></span><span>Objetivo <b>{brlCurto(t.o)}</b></span></div>
        </div>
        <div class="cards">
          <div class="card">
            <div class="hd"><span class="ic"><Icone.alvo /></span><span>Gap</span></div>
            <b>{falta ? brlCurto(falta) : 'Bateu!'}</b>
            <div class="ln"><i style={{ width: `${Math.min(t.p, 100)}%` }} /></div>
            <small>{falta ? (dias ? <>cerca de <b>{brlCurto(falta / dias)} por dia útil</b> até o fim do mês</> : 'para chegar a 100%') : 'objetivo alcançado'}</small>
          </div>
          <div class="card">
            <div class="hd"><span class="ic"><Icone.pessoas /></span><span>Promotores</span></div>
            <b>{porProm.length}</b>
            <small><b style={{ color: 'var(--ok)' }}>{porProm.filter((g) => g.p >= 100).length} de {porProm.length}</b> já passou de 100%</small>
          </div>
          <div class="card">
            <div class="hd"><span class="ic"><Icone.loja /></span><span>Lojas atendidas</span></div>
            <b>{lojas}</b>
            <small>média de <b>{porProm.length ? Math.round(lojas / porProm.length) : 0} lojas</b> por promotor</small>
          </div>
          <div class="card">
            <div class="hd"><span class="ic"><Icone.trofeu /></span><span>Melhor promotor</span></div>
            {porProm[0] ? <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span class="av">{iniciais(porProm[0].nome)}</span><b style={{ fontSize: '16px', lineHeight: 1.2 }}>{titulo(porProm[0].nome)}</b></div>
              <Pill p={porProm[0].p} />
            </> : <small>—</small>}
          </div>
        </div>
      </div>

      <div class="filtros">
        {eu.papel !== 'supervisor' && (
          <label>Supervisor<select value={f.sup} onChange={(e) => set('sup', (e.target as HTMLSelectElement).value)}>
            <option value="">Todos</option>{painel.sups.map((s) => <option value={s.cod}>{titulo(s.nome)}</option>)}
          </select></label>
        )}
        <label>Promotor<select value={f.rv} onChange={(e) => set('rv', (e.target as HTMLSelectElement).value)}>
          <option value="">Todos</option>{promOpts.map((g) => <option value={g.k}>{titulo(g.nome)}</option>)}
        </select></label>
        <label>Indústria<select value={f.ind} onChange={(e) => set('ind', (e.target as HTMLSelectElement).value)}>
          <option value="">Todas</option>{painel.ind.map(([c, n]) => <option value={c}>{n}</option>)}
        </select></label>
        <label>Cidade<select value={f.cid} onChange={(e) => set('cid', (e.target as HTMLSelectElement).value)}>
          <option value="">Todas</option>{cidades.map((c) => <option>{c}</option>)}
        </select></label>
        <label>Buscar<input type="search" placeholder="Loja, código, CNPJ ou promotor" value={f.q} onInput={(e) => set('q', (e.target as HTMLInputElement).value)} /></label>
        {(f.sup || f.rv || f.ind || f.cid || f.q) && <button type="button" class="limpar" onClick={() => setF(FILTROS_VAZIOS)}>Limpar filtros</button>}
      </div>

      <section class="bloco">
        <h2>Atingimento por promotor<small>toque no nome para ver as lojas dele</small></h2>
        <div class="barras">
          {pgBarras.itens.map((g) => (
            <button type="button" class="br" aria-pressed={f.rv === g.k} onClick={() => { set('rv', f.rv === g.k ? '' : g.k); setAba('loja'); }}>
              <span class="nm" title={g.nome}>{titulo(g.nome)}</span>
              <span class="tr"><i style={{ width: `${(g.p / maxP) * 100}%`, background: corPct(g.p) }} /><em style={{ left: `${(100 / maxP) * 100}%` }} /></span>
              <span class="v" style={{ color: corPct(g.p) }}>{pf(g.p)}</span>
            </button>
          ))}
          {!porProm.length && <p class="muted">Nenhum promotor neste filtro.</p>}
        </div>
        <Paginacao pg={pgBarras} nome="promotores" />
        <div class="leg"><span><i style={{ background: 'var(--ok)' }} />100% ou mais</span><span><i style={{ background: 'var(--mid)' }} />85% a 99,9%</span><span><i style={{ background: 'var(--bad)' }} />abaixo de 85%</span><span>tracejado = 100%</span></div>
      </section>

      <section class="bloco">
        <div class="seg">{([['prom', 'Promotores'], ['loja', 'Lojas'], ['rede', 'Redes'], ['ind', 'Indústrias']] as [Aba, string][]).map(([a, n]) =>
          <button type="button" aria-pressed={aba === a} onClick={() => setAba(a)}>{n}</button>)}</div>

        <Tabela cab={cab(...({ prom: ['Promotor', 'Supervisor · lojas'], loja: ['Loja', 'Promotor · indústrias'], rede: ['Rede', 'Lojas'], ind: ['Indústria', 'Atendimentos'] } as Record<Aba, [string, string]>)[aba])}>
          {pgTabela.itens.map((l) => l.el())}
        </Tabela>
        <Paginacao pg={pgTabela} nome={{ prom: 'promotores', loja: 'lojas', rede: 'redes', ind: 'indústrias' }[aba]} />
      </section>
    </>
  );
}

const round = (v: number) => Math.round(v * 100) / 100;
