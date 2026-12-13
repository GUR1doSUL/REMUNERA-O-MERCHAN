import { useEffect, useMemo, useState } from 'preact/hooks';
import type { BaseValores, ItemCatalogo, Par, Pendencias } from '../../../shared/tipos.ts';
import { juntarCatalogo } from '../../../shared/tipos.ts';
import type { RoteiroLido } from '../../../shared/leitor/bases.ts';
import { comparar, mesclar, substituir } from '../../../shared/carteira.ts';
import { cnpjsParaGuardar, porcentagens, recalcular, type ConfigCompleta } from '../../admin.ts';
import { lerNoWorker } from '../../leitor.ts';
import { api, brl, dataBr, ErroApi, nomeMes, pf, titulo } from '../../util.ts';
import { aviso, Pill, Tabela, Arquivo, Paginado } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

const gerenteDoNome = (n: string) => {
  const m = n.replace(/\.[^.]+$/, '').match(/roteiro[\s_-]*(.+)$/i);
  return (m ? m[1] : n.replace(/\.[^.]+$/, '')).replace(/[_-]+/g, ' ').trim().toUpperCase();
};

function addIndustriasNovas(config: ConfigCompleta, nomes: Record<string, string>): ConfigCompleta {
  const tem = new Set(config.industrias.map((i) => i.cod));
  const novas = Object.entries(nomes).filter(([c]) => !tem.has(c)).map(([cod, nome]) => ({ cod, nome, ativa: false }));
  return novas.length ? { ...config, industrias: [...config.industrias, ...novas].sort((a, b) => Number(a.cod) - Number(b.cod)) } : config;
}

export function Bases({ ctx }: { ctx: Ctx }) {
  const { dados } = ctx;
  const rvs = new Set(dados.pares.map((p) => p.rv)).size;
  const lojas = new Set(dados.pares.map((p) => p.cod)).size;
  return (
    <>
      <div class="linha-titulo"><div><h1>Bases</h1><p class="sub">Os arquivos são lidos aqui no seu computador. Das vendas e do objetivo, só vão para o banco os totais dos clientes que estão na carteira (e das centrais).</p></div></div>
      <div class="cards" style={{ marginBottom: '16px' }}>
        <div class="card"><div class="hd"><span>Carteira ativa</span></div><b>{dados.pares.length} pares</b><small>{rvs} promotores · {lojas} lojas{dados.carteiraId ? ` · versão #${dados.carteiraId}` : ''}</small></div>
        <div class="card"><div class="hd"><span>Vendas</span></div><b>{dados.vendas ? titulo(nomeMes(dados.vendas.mes)) : '—'}</b><small>{dados.vendas ? <>até {dataBr(dados.vendas.ate)} · enviada em {dataBr(dados.vendas.enviadoEm)} · {Object.keys(dados.vendas.v).length} clientes guardados</> : 'ainda não enviada'}</small></div>
        <div class="card"><div class="hd"><span>Objetivo</span></div><b>{dados.objetivo ? titulo(nomeMes(dados.objetivo.mes)) : '—'}</b><small>{dados.objetivo ? <>{dados.objetivo.coluna} · enviado em {dataBr(dados.objetivo.enviadoEm)} · {Object.keys(dados.objetivo.v).length} clientes guardados</> : 'ainda não enviado'}</small></div>
        <div class="card"><div class="hd"><span>Centrais</span></div><b>{dados.config.centrais.length}</b><small>{dados.config.centrais.reduce((a, c) => a + c.lojas.length, 0)} lojas vinculadas · editar na aba Centrais</small></div>
      </div>
      <AvisoPendencias rev={dados.rev} />
      {dados.vendas && dados.objetivo && dados.vendas.mes !== dados.objetivo.mes && <div class="aviso">Atenção: as vendas são de {nomeMes(dados.vendas.mes)} e o objetivo é de {nomeMes(dados.objetivo.mes)}. Suba as duas bases do mesmo mês.</div>}
      <div class="up">
        <CartaoRoteiro ctx={ctx} />
        <CartaoValores ctx={ctx} tipo="vendas" />
        <CartaoValores ctx={ctx} tipo="objetivo" />
      </div>
      <Versoes ctx={ctx} />
    </>
  );
}

function CartaoRoteiro({ ctx }: { ctx: Ctx }) {
  const { dados } = ctx;
  const [arquivos, setArquivos] = useState<{ f: File; ger: string }[]>([]);
  const [modo, setModo] = useState<'mesclar' | 'substituir'>('mesclar');
  const [lendo, setLendo] = useState('');
  const [erro, setErro] = useState('');
  const [lido, setLido] = useState<{ pares: Par[]; avisos: Pick<RoteiroLido, 'cnpjInvalidos' | 'rvsAjustados'>; linhas: number } | null>(null);
  const [publicando, setPublicando] = useState(false);

  const ler = async () => {
    setErro(''); setLido(null);
    try {
      const pares: Par[] = []; const cnpjInvalidos: RoteiroLido['cnpjInvalidos'] = []; const rvsAjustados: RoteiroLido['rvsAjustados'] = [];
      let linhas = 0;
      for (const a of arquivos) {
        setLendo(`Lendo ${a.f.name}…`);
        const r = await lerNoWorker<RoteiroLido>({ tipo: 'roteiro', arquivo: a.f, gerente: a.ger.trim().toUpperCase() }, (n) => setLendo(`Lendo ${a.f.name}: ${n.toLocaleString('pt-BR')} linhas`));
        pares.push(...r.pares); cnpjInvalidos.push(...r.cnpjInvalidos); rvsAjustados.push(...r.rvsAjustados); linhas += r.linhas;
      }
      if (!pares.length) throw new Error('Nenhuma visita encontrada nos arquivos.');
      setLido({ pares, avisos: { cnpjInvalidos, rvsAjustados }, linhas });
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setLendo(''); }
  };

  const modoEf = dados.pares.length ? modo : 'substituir';
  const nova = useMemo(() => (lido ? (modoEf === 'mesclar' ? mesclar(dados.pares, lido.pares) : substituir(dados.pares, lido.pares)) : null), [lido, modoEf, dados.pares]);

  const confirmar = async () => {
    if (!nova || !lido) return;
    setPublicando(true);
    const ok = await ctx.pub({
      pares: nova, origem: modoEf === 'mesclar' ? 'roteiro-mesclar' : 'roteiro-substituir',
      descricao: `Roteiro ${modoEf === 'mesclar' ? 'mesclado' : 'substituído'}: ${arquivos.map((a) => a.f.name).join(', ')}`,
      config: { ...dados.config, avisosRoteiro: lido.avisos },
    }, 'Roteiro publicado. Carteira e painéis atualizados.');
    setPublicando(false);
    if (ok) { setLido(null); setArquivos([]); }
  };

  return (
    <div class="drop">
      <h3>Roteiro</h3>
      <span class="nota">Uma extração por gerente; pode escolher as duas juntas.</span>
      {dados.pares.length > 0 && <div class="seg">
        <button type="button" aria-pressed={modo === 'mesclar'} onClick={() => setModo('mesclar')}>Mesclar</button>
        <button type="button" aria-pressed={modo === 'substituir'} onClick={() => setModo('substituir')}>Substituir</button>
      </div>}
      <span class="nota">{modoEf === 'mesclar' ? 'Mesclar: atualiza as lojas que vêm no arquivo; as outras continuam com quem estão.' : 'Substituir: a carteira passa a ser só a do arquivo (as centrais não mudam).'}</span>
      <Arquivo aceita=".xlsx,.csv" multiplo texto="Escolher arquivos" nomes={arquivos.map((a) => a.f.name)} escolher={(fs) => { setArquivos(fs.map((f) => ({ f, ger: gerenteDoNome(f.name) }))); setLido(null); }} />
      {arquivos.map((a, i) => (
        <label class="fld">Gerente de {a.f.name}<input type="text" value={a.ger} onInput={(e) => setArquivos((l) => l.map((x, j) => (j === i ? { ...x, ger: (e.target as HTMLInputElement).value } : x)))} /></label>
      ))}
      {arquivos.length > 0 && !lido && <button type="button" class="btn" disabled={!!lendo} onClick={ler}>{lendo || 'Ler e ver a prévia'}</button>}
      {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
      {lido && nova && <PreviaRoteiro ctx={ctx} nova={nova} lido={lido} publicando={publicando} confirmar={confirmar} descartar={() => setLido(null)} />}
    </div>
  );
}

function PreviaRoteiro({ ctx, nova, lido, publicando, confirmar, descartar }: { ctx: Ctx; nova: Par[]; lido: { pares: Par[]; avisos: Pick<RoteiroLido, 'cnpjInvalidos' | 'rvsAjustados'>; linhas: number }; publicando: boolean; confirmar: () => void; descartar: () => void }) {
  const { dados } = ctx;
  const dif = useMemo(() => comparar(dados.pares, nova), [dados.pares, nova]);
  const antes = useMemo(() => porcentagens(recalcular(dados)), [dados]);
  const depois = useMemo(() => porcentagens(recalcular({ ...dados, pares: nova })), [dados, nova]);
  const semValores = (dados.vendas || dados.objetivo) ? dif.entram.filter((p) => !dados.vendas?.v[p.cnpj] && !dados.objetivo?.v[p.cnpj]).length : 0;
  const sups = [...new Set([...antes.sup.keys(), ...depois.sup.keys()])].map((k) => ({ k, nome: depois.sup.get(k)?.nome || antes.sup.get(k)?.nome || k, a: antes.sup.get(k), d: depois.sup.get(k) })).sort((a, b) => a.nome.localeCompare(b.nome));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <p class="nota" style={{ margin: 0 }}>{lido.linhas.toLocaleString('pt-BR')} visitas lidas → {lido.pares.length} pares no arquivo; a carteira fica com <b>{nova.length}</b> pares.</p>
      <div class="imp" style={{ marginTop: 0 }}>
        <span><b>{dif.entram.length}</b> entram</span><span><b>{dif.saem.length}</b> saem</span><span><b>{dif.trocam.length}</b> trocam de promotor</span>
        <span><b>{dif.industrias.length}</b> mudam indústrias</span><span><b>{dif.promotoresNovos.length}</b> promotores novos</span><span><b>{dif.promotoresSaem.length}</b> promotores saem</span>
      </div>
      {semValores > 0 && <div class="aviso" style={{ margin: 0 }}>{semValores} loja(s) nova(s) ainda sem vendas/objetivo guardados: anexe vendas e objetivo de novo depois deste roteiro.</div>}
      {lido.avisos.rvsAjustados.length > 0 && <div class="aviso" style={{ margin: 0 }}>Promotores com mais de um supervisor no roteiro (ficou o mais frequente): {lido.avisos.rvsAjustados.map((r) => `RV ${r.rv} → ${titulo(r.escolhido)}`).join('; ')}.</div>}
      <Tabela cab={['Supervisor', { t: 'Hoje', n: true }, { t: 'Com a base nova', n: true }]}>
        {sups.map((s) => <tr><td>{titulo(s.nome)}</td><td class="n">{s.a ? <Pill p={s.a.p} /> : '—'}</td><td class="n">{s.d ? <Pill p={s.d.p} /> : 'sai'}</td></tr>)}
        <tr><td><b>Total</b></td><td class="n"><b>{pf(antes.total)}</b></td><td class="n"><b>{pf(depois.total)}</b></td></tr>
      </Tabela>
      <details><summary class="nota" style={{ cursor: 'pointer' }}>Ver as mudanças loja por loja</summary>
        <div class="scroll" style={{ maxHeight: '320px', overflow: 'auto', fontSize: '13px' }}>
          {dif.entram.slice(0, 300).map((p) => <div>+ {p.nome} ({p.cod}) → {titulo(p.prom)}</div>)}
          {dif.saem.slice(0, 300).map((p) => <div style={{ color: 'var(--bad)' }}>− {p.nome} ({p.cod}) sai de {titulo(p.prom)}</div>)}
          {dif.trocam.slice(0, 300).map((t) => <div>⇄ {t.de.nome} ({t.de.cod}): {titulo(t.de.prom)} → {titulo(t.para.prom)}</div>)}
        </div>
      </details>
      <div class="fim"><button type="button" class="btn sec" onClick={descartar}>Descartar</button><button type="button" class="btn" disabled={publicando} onClick={confirmar}>{publicando ? 'Publicando…' : 'Confirmar e publicar'}</button></div>
    </div>
  );
}

function CartaoValores({ ctx, tipo }: { ctx: Ctx; tipo: 'vendas' | 'objetivo' }) {
  const { dados } = ctx;
  const [arq, setArq] = useState<File | null>(null);
  const [lendo, setLendo] = useState('');
  const [erro, setErro] = useState('');
  const [lido, setLido] = useState<{ base: BaseValores; catalogo?: ItemCatalogo[] } | null>(null);
  const [publicando, setPublicando] = useState(false);

  const ler = async () => {
    if (!arq) return;
    setErro(''); setLido(null); setLendo('Lendo…');
    try {
      const pend = await api<{ pedidos: { status: string; dados: { tipo: string; loja?: { cnpj: string } } }[] }>('/pedidos');
      const extras = pend.pedidos.filter((p) => p.status === 'aguardando' && p.dados.loja).map((p) => p.dados.loja!.cnpj);
      const manter = [...cnpjsParaGuardar(dados, extras)];
      const prog = (n: number) => setLendo(`Lendo: ${n.toLocaleString('pt-BR')} linhas`);
      const r = tipo === 'vendas'
        ? await lerNoWorker<{ base: BaseValores; catalogo: ItemCatalogo[] }>({ tipo, arquivo: arq, manter }, prog)
        : await lerNoWorker<{ base: BaseValores; catalogo: ItemCatalogo[] }>({ tipo, arquivo: arq, manter, mes: dados.vendas?.mes || '' }, prog);
      setLido(r);
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setLendo(''); }
  };
  const total = lido ? Object.values(lido.base.v).reduce((a, o) => a + Object.values(o).reduce((x, y) => x + y, 0), 0) : 0;
  const confirmar = async () => {
    if (!lido) return;
    setPublicando(true);
    const config = addIndustriasNovas(dados.config, lido.base.nomes);
    const ok = await ctx.pub({ [tipo]: lido.base, ...(lido.catalogo ? { catalogo: juntarCatalogo(dados.catalogo, lido.catalogo, tipo) } : {}), ...(config !== dados.config ? { config } : {}) }, tipo === 'vendas' ? 'Vendas publicadas.' : 'Objetivo publicado.');
    setPublicando(false);
    if (ok) { setLido(null); setArq(null); }
  };
  const semCarteira = !dados.pares.length;
  return (
    <div class="drop">
      <h3>{tipo === 'vendas' ? 'Vendas do mês' : 'Objetivo'}</h3>
      <span class="nota">{tipo === 'vendas' ? 'Extração de vendas do Ephesus (.xlsx ou .csv), com nr_cnpj_cpf, cd_grupo e vl_financeiro.' : 'Base de objetivo (cnpj, código e grupo da indústria e a coluna vl_objetivo do mês).'}</span>
      {semCarteira ? <div class="aviso" style={{ margin: 0 }}>Anexe o roteiro primeiro: só são guardados os clientes da carteira.</div> : <>
        <Arquivo aceita=".xlsx,.csv" nomes={arq ? [arq.name] : []} escolher={(fs) => { setArq(fs[0]); setLido(null); }} />
        {arq && !lido && <button type="button" class="btn" disabled={!!lendo} onClick={ler}>{lendo || 'Ler e ver a prévia'}</button>}
      </>}
      {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
      {lido && <>
        {(() => {
          const outro = tipo === 'vendas' ? dados.objetivo : dados.vendas;
          return outro && lido.base.mes && outro.mes !== lido.base.mes
            ? <div class="aviso" style={{ margin: 0 }}>{tipo === 'vendas' ? 'O objetivo guardado' : 'As vendas guardadas'} {tipo === 'vendas' ? 'é' : 'são'} de {nomeMes(outro.mes)}. Suba também {tipo === 'vendas' ? 'o objetivo' : 'as vendas'} de {nomeMes(lido.base.mes)} para o painel ficar todo no mesmo mês.</div>
            : null;
        })()}
        <div class="imp" style={{ marginTop: 0 }}>
          <span>Mês <b>{nomeMes(lido.base.mes) || '?'}</b></span>
          {lido.base.ate && <span>até <b>{dataBr(lido.base.ate)}</b></span>}
          {lido.base.coluna && <span>coluna <b>{lido.base.coluna}</b></span>}
          <span><b>{lido.base.linhasLidas.toLocaleString('pt-BR')}</b> linhas lidas</span>
          <span><b>{Object.keys(lido.base.v).length}</b> clientes guardados</span>
          <span>total guardado <b>{brl(total)}</b></span>
        </div>
        <div class="fim"><button type="button" class="btn sec" onClick={() => setLido(null)}>Descartar</button><button type="button" class="btn" disabled={publicando} onClick={confirmar}>{publicando ? 'Publicando…' : 'Confirmar e publicar'}</button></div>
      </>}
    </div>
  );
}

function Versoes({ ctx }: { ctx: Ctx }) {
  const [lista, setLista] = useState<{ id: number; criado_em: string; autor: string; origem: string; descricao: string; pares: number }[]>([]);
  const [restaurando, setRestaurando] = useState(0);
  useEffect(() => { api<{ carteiras: typeof lista }>('/admin/carteiras').then((r) => setLista(r.carteiras)).catch(() => {}); }, [ctx.dados.carteiraId]);
  const restaurar = async (id: number) => {
    setRestaurando(id);
    try {
      const pares = await api<Par[]>(`/admin/carteiras/${id}`);
      await ctx.pub({ ativar: id, paresAtivar: pares }, `Versão #${id} restaurada.`);
    } catch (e) { aviso(e instanceof ErroApi ? e.message : 'Não consegui restaurar.'); } finally { setRestaurando(0); }
  };
  if (!lista.length) return null;
  return (
    <section class="bloco">
      <h2>Versões da carteira<small>cada carga de roteiro e cada pedido aprovado vira uma versão; dá para voltar a qualquer uma</small></h2>
      <Paginado lista={lista} nome="versões" render={(itens) => <Tabela cab={['Quando', 'O que foi', { t: 'Pares', n: true }, '']}>
        {itens.map((v) => (
          <tr>
            <td>{dataBr(v.criado_em)}<br /><span class="muted">#{v.id} · {v.autor}</span></td>
            <td>{v.descricao}{v.id === ctx.dados.carteiraId && <span class="st aprovado">ativa</span>}</td>
            <td class="n">{v.pares}</td>
            <td>{v.id !== ctx.dados.carteiraId && <button type="button" class="mini-btn" disabled={!!restaurando} onClick={() => restaurar(v.id)}>{restaurando === v.id ? 'Restaurando…' : 'Restaurar'}</button>}</td>
          </tr>
        ))}
      </Tabela>} />
    </section>
  );
}

/** Resumo das pendências do último cálculo, para não precisar abrir a aba Pendências. */
function AvisoPendencias({ rev }: { rev: number }) {
  const [p, setP] = useState<Pendencias | null>(null);
  useEffect(() => { api<Pendencias>('/admin/obj/pendencias').then(setP).catch(() => setP(null)); }, [rev]);
  if (!p) return null;
  const itens: [number, string, string][] = [
    [p.sobreposicoes.length, 'sobreposição', 'sobreposições'],
    [p.naoDistribuido.length, 'valor de central sem loja', 'valores de central sem loja'],
    [p.lojasSemValores.length, 'loja sem valores', 'lojas sem valores'],
    [p.rvVariosSup.length + p.rvVariosNomes.length, 'promotor com dados divergentes', 'promotores com dados divergentes'],
    [p.codigosSemNome.length, 'código de indústria sem nome', 'códigos de indústria sem nome'],
    [(p.cnpjInvalidos || []).length, 'CNPJ inválido', 'CNPJs inválidos'],
  ];
  const lista = itens.filter(([n]) => n > 0).map(([n, um, varios]) => `${n} ${n === 1 ? um : varios}`);
  if (!lista.length) return <div class="sucesso">Nenhuma pendência no último cálculo.</div>;
  return <div class="aviso aviso-linha"><span><b>Pendências do último cálculo:</b> {lista.join(' · ')}.</span><a class="mini-btn" href="#pendencias">Ver pendências</a></div>;
}
