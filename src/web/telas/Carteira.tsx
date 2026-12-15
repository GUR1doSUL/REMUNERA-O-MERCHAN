import { useEffect, useMemo, useState } from 'preact/hooks';
import type { DadosPedido, Eu, ItemCatalogo, Painel, ParCalc } from '../../shared/tipos.ts';
import { resumoPedido, validarPedido } from '../../shared/carteira.ts';
import { agrupar, estimarPedido, somaPar } from '../dados.ts';
import { api, apiCache, ErroApi, pf, titulo } from '../util.ts';
import { aviso, Carregando, Dialogo, Paginacao, Pill, Tabela, TagCentral, usePaginas, Vazio, EscolhaSupervisores } from '../comp.tsx';

type Acao = { tipo: 'incluir' } | { tipo: 'retirar' | 'transferir' | 'industrias'; par: ParCalc } | null;

export function Carteira({ eu, painel, erro }: { eu: Eu; painel: Painel | null; erro: string }) {
  if (erro) return <div class="vazio">{erro}</div>;
  if (!painel) return <Carregando />;
  return <Conteudo eu={eu} painel={painel} />;
}

function Conteudo({ eu, painel }: { eu: Eu; painel: Painel }) {
  const [sup, setSup] = useState<string[]>([]);
  const [rv, setRv] = useState('');
  const [q, setQ] = useState('');
  const [qp, setQp] = useState('');
  const [acao, setAcao] = useState<Acao>(null);
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const nomeInd = useMemo(() => Object.fromEntries(painel.ind), [painel]);

  useEffect(() => {
    api<{ pedidos: { status: string; dados: { cod: string } }[] }>('/pedidos').then((r) =>
      setAbertos(new Set(r.pedidos.filter((p) => p.status === 'aguardando').map((p) => String(p.dados.cod))))).catch(() => {});
  }, [acao]);

  const proms = useMemo(() => agrupar(painel.pares.filter((p) => !sup.length || sup.includes(p.sup)), (p) => p.rv, (p) => p.prom).sort((a, b) => a.nome.localeCompare(b.nome)), [painel, sup]);
  const atual = proms.find((g) => g.k === rv) || proms[0];
  const qpn = qp.trim().toLowerCase();
  const promsVis = qpn ? proms.filter((g) => g.nome.toLowerCase().includes(qpn) || g.k.includes(qpn)) : proms;
  const pgProms = usePaginas(promsVis, sup.join(',') + '|' + qpn);
  const lojas = atual ? atual.pares.filter((p) => !q || p.nome.toLowerCase().includes(q.toLowerCase()) || p.cod.includes(q)).sort((a, b) => a.nome.localeCompare(b.nome)) : [];
  const pgLojas = usePaginas(lojas, (atual?.k || '') + '|' + q);
  if (!atual) return <Vazio titulo="Nenhum promotor na carteira ainda">A carteira aparece aqui depois que o roteiro for publicado.</Vazio>;

  return (
    <>
      <div class="linha-titulo">
        <div><h1>Carteira de lojas</h1><p class="sub">Escolha o promotor, veja as lojas dele e peça mudanças. Toda mudança passa pela aprovação do Bruno.</p></div>
      </div>
      {eu.papel !== 'supervisor' && (
        <div class="filtros" style={{ marginTop: 0 }}>
          <EscolhaSupervisores sups={painel.sups} valor={sup} mudar={(v) => { setSup(v); setRv(''); }} />
        </div>
      )}
      <div class="grid2">
        <div class="plist">
          {proms.length > 10 && <input type="search" aria-label="Buscar promotor" placeholder="Buscar promotor ou RV" value={qp} onInput={(e) => setQp((e.target as HTMLInputElement).value)} />}
          {pgProms.itens.map((g) => (
            <button type="button" class="pbtn" aria-pressed={g.k === atual.k} onClick={() => setRv(g.k)}>
              <b>{titulo(g.nome)}</b><Pill p={g.p} />
              <small>RV {g.k} · {new Set(g.pares.map((p) => p.cod)).size} lojas{eu.papel !== 'supervisor' ? ' · ' + titulo(g.pares[0].supNome) : ''}</small>
            </button>
          ))}
          {!promsVis.length && <p class="muted">Nenhum promotor com esse nome.</p>}
          <Paginacao pg={pgProms} nome="promotores" />
        </div>
        <section class="bloco" style={{ margin: 0 }}>
          <h2>{titulo(atual.nome)}<small>RV {atual.k} · {atual.pares.length} lojas · {pf(atual.p)}</small></h2>
          <div class="acoes">
            <button type="button" class="btn" onClick={() => setAcao({ tipo: 'incluir' })}>+ Incluir loja</button>
            <input type="search" placeholder="Buscar loja deste promotor" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} style={{ maxWidth: '320px' }} />
          </div>
          <Tabela cab={['Loja', 'Indústrias', { t: 'Atingimento', n: true }, 'Pedir mudança']}>
            {pgLojas.itens.map((p) => {
              const v = somaPar(p);
              const aberto = abertos.has(p.cod);
              return (
                <tr>
                  <td><b>{p.nome}</b><br /><span class="muted">{p.cod} · {p.cid}</span>{p.ro || p.rr ? <><br /><TagCentral p={p} /></> : null}</td>
                  <td>{p.mar && p.mar.length ? p.mar.map((c) => <span class="tag">{nomeInd[c] || c}</span>) : <span class="tag or">Todas</span>}</td>
                  <td class="n"><Pill p={v.o ? (v.r / v.o) * 100 : 0} /></td>
                  <td>{aberto ? <span class="st aguardando">pedido aguardando</span> : <>
                    <span class="acoes-linha">
                      <button type="button" class="mini-btn" onClick={() => setAcao({ tipo: 'industrias', par: p })}>Indústrias</button>
                      <button type="button" class="mini-btn" onClick={() => setAcao({ tipo: 'transferir', par: p })}>Passar</button>
                      <button type="button" class="mini-btn perigo" onClick={() => setAcao({ tipo: 'retirar', par: p })}>Retirar</button>
                    </span>
                  </>}</td>
                </tr>
              );
            })}
          </Tabela>
          <Paginacao pg={pgLojas} nome="lojas" />
        </section>
      </div>
      <Dialogo aberto={!!acao} fechar={() => setAcao(null)}>
        {acao && <FormPedido eu={eu} painel={painel} rv={atual.k} acao={acao} fechar={() => setAcao(null)} abertos={abertos} />}
      </Dialogo>
    </>
  );
}

function FormPedido({ eu, painel, rv, acao, fechar, abertos }: { eu: Eu; painel: Painel; rv: string; acao: NonNullable<Acao>; fechar: () => void; abertos: Set<string> }) {
  const promNome = painel.pares.find((p) => p.rv === rv)?.prom || rv;
  const sup = painel.pares.find((p) => p.rv === rv)?.sup || '';
  const par = acao.tipo === 'incluir' ? null : acao.par;
  const [mar, setMar] = useState<string[]>(par?.mar || []);
  const [motivo, setMotivo] = useState('Loja fechou');
  const [outro, setOutro] = useState('');
  const [para, setPara] = useState('');
  const [busca, setBusca] = useState('');
  const [catalogo, setCatalogo] = useState<ItemCatalogo[] | null>(null);
  const [loja, setLoja] = useState<ItemCatalogo | null>(null);
  const [nova, setNova] = useState(false);
  const [nv, setNv] = useState({ cod: '', cnpj: '', nome: '', cid: '' });
  const campoNova = (k: keyof typeof nv) => (e: Event) => setNv((x) => ({ ...x, [k]: (e.target as HTMLInputElement).value }));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (acao.tipo !== 'incluir') return;
    apiCache<ItemCatalogo[]>('/catalogo').then(setCatalogo).catch(() => setCatalogo([]));
  }, []);

  const outrosNaLoja = (cod: string) => painel.pares.filter((p) => p.cod === cod && p.rv !== rv);
  const lojaNova: ItemCatalogo | null = nova && (nv.cod || nv.cnpj || nv.nome)
    ? { cod: nv.cod.replace(/\D/g, '').replace(/^0+(?=\d)/, ''), cnpj: nv.cnpj.replace(/\D/g, '').replace(/^0+/, ''), nome: nv.nome.trim().toUpperCase(), cid: nv.cid.trim().toUpperCase() } : null;
  const escolhida = nova ? lojaNova : loja;
  const codLoja = par?.cod || escolhida?.cod || '';
  const bloqueadas = new Set(outrosNaLoja(codLoja).flatMap((p) => p.mar || []));
  const destinos = useMemo(() => agrupar(painel.pares.filter((p) => p.sup === sup && p.rv !== rv), (p) => p.rv, (p) => p.prom).sort((a, b) => a.nome.localeCompare(b.nome)), [painel, sup, rv]);

  const resultados = useMemo(() => {
    if (acao.tipo !== 'incluir' || busca.trim().length < 2) return [];
    const q = busca.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const dig = q.replace(/\D/g, '');
    const fonte = new Map<string, ItemCatalogo>();
    for (const p of painel.pares) if (!fonte.has(p.cod)) fonte.set(p.cod, { cod: p.cod, cnpj: p.cnpj, nome: p.nome, cid: p.cid });
    for (const c of catalogo || []) if (!fonte.has(c.cod)) fonte.set(c.cod, c);
    const out: ItemCatalogo[] = [];
    for (const c of fonte.values()) {
      const n = c.nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (n.includes(q) || (dig.length >= 3 && (c.cod.includes(dig) || c.cnpj.includes(dig.replace(/^0+/, ''))))) out.push(c);
      if (out.length >= 30) break;
    }
    return out;
  }, [busca, catalogo]);

  const marFinal = mar.length ? mar : null;
  const dados: DadosPedido | null = acao.tipo === 'incluir'
    ? (escolhida ? { tipo: 'incluir', rv, cod: escolhida.cod, mar: marFinal, loja: { cnpj: escolhida.cnpj, nome: escolhida.nome, cid: escolhida.cid, ...(nova ? { manual: true as const } : {}) } } : null)
    : acao.tipo === 'retirar' ? { tipo: 'retirar', rv, cod: par!.cod, motivo: motivo === 'Outro' ? outro.trim() : motivo }
    : acao.tipo === 'transferir' ? (para ? { tipo: 'transferir', rv, cod: par!.cod, para } : null)
    : { tipo: 'industrias', rv, cod: par!.cod, mar: marFinal };

  // loja nova: o código não pode ser de um cliente que já está na busca (aí é só escolher na lista)
  const jaExiste = nova && lojaNova?.cod ? (catalogo || []).find((c) => c.cod === lojaNova.cod) || painel.pares.find((p) => p.cod === lojaNova.cod) : null;
  const problema = dados ? (jaExiste ? `O código ${lojaNova!.cod} já existe: ${jaExiste.nome}. Use a busca acima para escolher essa loja.` : null) || validarPedido(painel.pares, dados) || (abertos.has(dados.cod) ? 'Já existe um pedido aguardando para esta loja.' : null) : null;
  const est = dados && !problema ? estimarPedido(painel, dados, sup) : null;

  const enviar = async (e: Event) => {
    e.preventDefault();
    if (!dados || problema) return;
    setEnviando(true); setErro('');
    try {
      await api('/pedidos', { corpo: { sup, tipo: dados.tipo, dados, resumo: resumoPedido(painel.pares, dados, Object.fromEntries(painel.ind)), impacto: est && { antes: est.antes, depois: est.depois, equipeAntes: est.equipeAntes, equipeDepois: est.equipeDepois } } });
      aviso(eu.papel === 'admin' ? 'Pedido criado. Aprove na aba Aprovações.' : 'Pedido enviado para aprovação do Bruno.');
      fechar();
    } catch (er) { setErro(er instanceof ErroApi ? er.message : 'Não consegui enviar.'); } finally { setEnviando(false); }
  };

  const seletorInds = (
    <div class="fld">Indústrias que {titulo(promNome)} vai atender <span style={{ fontWeight: 400 }}>(nenhuma marcada = todas, menos as de outro promotor na loja)</span>
      <div class="inds">{painel.ind.map(([c, n]) => {
        const off = bloqueadas.has(c);
        return <label class={off ? 'off' : ''} title={off ? 'Outro promotor já atende esta indústria nesta loja' : undefined}>
          <input type="checkbox" disabled={off} checked={mar.includes(c)} onChange={(e) => setMar((m) => ((e.target as HTMLInputElement).checked ? [...m, c] : m.filter((x) => x !== c)))} />{n}
        </label>;
      })}</div>
      {bloqueadas.size > 0 && <span style={{ fontWeight: 400 }}>As apagadas já são atendidas por outro promotor nesta loja.</span>}
    </div>
  );

  return (
    <form onSubmit={enviar} style={{ display: 'contents' }}>
      {acao.tipo === 'incluir' && <>
        <h2>Incluir loja para {titulo(promNome)}</h2>
        {!nova && <>
          <label class="fld">Buscar loja<input type="search" autoFocus placeholder="Nome, código do cliente ou CNPJ" value={busca} onInput={(e) => { setBusca((e.target as HTMLInputElement).value); setLoja(null); }} /></label>
          {busca.trim().length >= 2 && (
            <div class="res">
              {catalogo === null && <p class="nota" style={{ padding: '10px' }}>Carregando lista de clientes…</p>}
              {resultados.map((c) => <button type="button" aria-pressed={loja?.cod === c.cod} onClick={() => setLoja(c)}>{c.nome} <span class="muted">· {c.cod} · {c.cid}</span></button>)}
              {catalogo !== null && !resultados.length && <p class="nota" style={{ padding: '10px' }}>Nenhuma loja encontrada.</p>}
            </div>
          )}
          <p class="nota" style={{ margin: 0 }}>A loja não aparece porque ainda não tem venda, objetivo nem roteiro? <button type="button" class="mini-btn" onClick={() => { setNova(true); setLoja(null); }}>Cadastrar loja nova</button></p>
        </>}
        {nova && <>
          <div class="aviso" style={{ margin: 0 }}>Loja nova, cadastrada à mão. Os números dela entram quando ela aparecer nas bases de vendas e objetivo (pelo CNPJ). <button type="button" class="mini-btn" onClick={() => { setNova(false); setNv({ cod: '', cnpj: '', nome: '', cid: '' }); }}>Voltar para a busca</button></div>
          <div class="nova-loja">
            <label class="fld">Código do cliente no Ephesus<input type="text" inputMode="numeric" autoFocus placeholder="ex.: 412345" value={nv.cod} onInput={campoNova('cod')} /></label>
            <label class="fld">CNPJ ou CPF<input type="text" inputMode="numeric" placeholder="só números" value={nv.cnpj} onInput={campoNova('cnpj')} /></label>
            <label class="fld">Nome da loja<input type="text" placeholder="Razão social ou nome fantasia" value={nv.nome} onInput={campoNova('nome')} /></label>
            <label class="fld">Cidade<input type="text" placeholder="ex.: Canoas" value={nv.cid} onInput={campoNova('cid')} /></label>
          </div>
        </>}
        {escolhida && seletorInds}
      </>}
      {acao.tipo === 'retirar' && <>
        <h2>Retirar loja</h2>
        <p style={{ margin: 0 }}><b>{par!.nome}</b> sai da carteira de {titulo(promNome)}.</p>
        <label class="fld">Motivo<select value={motivo} onChange={(e) => setMotivo((e.target as HTMLSelectElement).value)}>
          {['Loja fechou', 'Promotor não atende mais', 'Passou para outra equipe', 'Outro'].map((m) => <option>{m}</option>)}
        </select></label>
        {motivo === 'Outro' && <label class="fld">Explique<input type="text" value={outro} onInput={(e) => setOutro((e.target as HTMLInputElement).value)} /></label>}
      </>}
      {acao.tipo === 'transferir' && <>
        <h2>Passar loja para outro promotor</h2>
        <p style={{ margin: 0 }}><b>{par!.nome}</b> · hoje com {titulo(promNome)}</p>
        <label class="fld">Novo promotor<select value={para} onChange={(e) => setPara((e.target as HTMLSelectElement).value)}>
          <option value="">Escolha…</option>{destinos.map((g) => <option value={g.k}>{titulo(g.nome)}</option>)}
        </select></label>
      </>}
      {acao.tipo === 'industrias' && <>
        <h2>Mudar indústrias</h2>
        <p style={{ margin: 0 }}><b>{par!.nome}</b> · {titulo(promNome)}</p>
        {seletorInds}
      </>}
      {problema && <div class="erro" style={{ margin: 0 }}>{problema}</div>}
      {est && <div class="prev">
        {titulo(promNome)}: {pf(est.antes)} → <b>{pf(est.depois)}</b> · equipe {pf(est.equipeAntes)} → {pf(est.equipeDepois)}
        <br /><span class="nota">{est.semValores ? 'Esta loja ainda não tem valores na base; os números entram quando o Bruno atualizar as bases.' : 'Estimativa; o número final sai na aprovação.'}</span>
      </div>}
      {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
      <div class="fim">
        <button type="button" class="btn sec" onClick={fechar}>Voltar</button>
        <button type="submit" class="btn" disabled={!dados || !!problema || enviando}>{enviando ? 'Enviando…' : 'Enviar pedido'}</button>
      </div>
    </form>
  );
}
