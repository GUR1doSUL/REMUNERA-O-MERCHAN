import { useMemo, useState } from 'preact/hooks';
import type { Central } from '../../../shared/tipos.ts';
import { recalcular } from '../../admin.ts';
import { lerNoWorker } from '../../leitor.ts';
import { brl } from '../../util.ts';
import { aviso, Dialogo } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

type Loja = { cod: string; cnpj: string; nome: string; cid: string };

export function Centrais({ ctx }: { ctx: Ctx }) {
  const { dados } = ctx;
  const [lista, setLista] = useState<Central[]>(dados.config.centrais);
  const [mudou, setMudou] = useState(false);
  const [busca, setBusca] = useState('');
  const [nova, setNova] = useState(false);
  const [addLoja, setAddLoja] = useState<string | null>(null);
  const [importando, setImportando] = useState('');
  const [publicando, setPublicando] = useState(false);

  const lojas = useMemo(() => {
    const m = new Map<string, Loja>();
    for (const p of dados.pares) if (!m.has(p.cod)) m.set(p.cod, { cod: p.cod, cnpj: p.cnpj, nome: p.nome, cid: p.cid });
    return m;
  }, [dados.pares]);
  const catalogo = useMemo(() => {
    const m = new Map<string, Loja>(lojas);
    for (const c of dados.catalogo) if (!m.has(c.cod)) m.set(c.cod, c);
    return m;
  }, [lojas, dados.catalogo]);
  const resumo = useMemo(() => new Map(recalcular({ ...dados, config: { ...dados.config, centrais: lista } }).centrais.map((c) => [c.cod, c])), [dados, lista]);
  const alterar = (l: Central[]) => { setLista(l); setMudou(true); };

  const salvar = async () => {
    setPublicando(true);
    if (await ctx.pub({ config: { ...dados.config, centrais: lista } }, 'Centrais salvas e painéis recalculados.')) setMudou(false);
    setPublicando(false);
  };
  const importar = async (f: File) => {
    setImportando('Lendo…');
    try {
      const c = await lerNoWorker<Central[]>({ tipo: 'centrais', arquivo: f }, (n) => setImportando(`Lendo: ${n.toLocaleString('pt-BR')} linhas`));
      if (!c.length) throw new Error('Nenhuma central ("sim - central") encontrada na aba Base de clientes.');
      alterar(c);
      aviso(`${c.length} centrais importadas. Confira e clique em Salvar.`);
    } catch (e) { aviso(e instanceof Error ? e.message : 'Não consegui importar.'); } finally { setImportando(''); }
  };

  const q = busca.toLowerCase();
  const mostrar = lista.filter((c) => !q || c.nome.toLowerCase().includes(q) || c.rede.toLowerCase().includes(q) || c.cod.includes(q));

  return (
    <>
      <div class="linha-titulo">
        <div><h1>Centrais de compra</h1><p class="sub">A central fica com zero e o valor dela é dividido, indústria por indústria, entre as lojas marcadas que atendem aquela indústria. O upload de roteiro nunca muda esta lista.</p></div>
      </div>
      <div class="acoes">
        <button type="button" class="btn" onClick={() => setNova(true)}>+ Cadastrar central</button>
        <label class="btn sec" style={{ display: 'inline-flex', alignItems: 'center' }}>{importando || 'Importar da Base de clientes antiga'}
          <input type="file" accept=".xlsx" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) importar(f); }} />
        </label>
        <input type="search" placeholder="Buscar central ou rede" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} style={{ maxWidth: '300px' }} />
        {mudou && <button type="button" class="btn ok" disabled={publicando} onClick={salvar}>{publicando ? 'Publicando…' : 'Salvar e recalcular'}</button>}
      </div>
      {mudou && <div class="aviso">Há mudanças não salvas nas centrais.</div>}
      {!lista.length && <div class="vazio">Nenhuma central cadastrada. Importe da Base de clientes antiga ou cadastre uma.</div>}
      {mostrar.map((c) => {
        const r = resumo.get(c.cod);
        return (
          <div class="req">
            <div>
              <h3>{c.nome} <span class="muted" style={{ fontWeight: 400 }}>· cód. {c.cod} · rede {c.rede}</span></h3>
              <p class="nota" style={{ margin: '4px 0 8px' }}>
                {r ? <>Objetivo da central {brl(r.o)} · distribuído {brl(r.oDistr)}{r.o - r.oDistr > 1 ? <b style={{ color: 'var(--bad)' }}> · sem distribuir {brl(r.o - r.oDistr)}</b> : ''} · {r.naCarteira ? 'central visitada por promotor (entra no rateio)' : 'central sem promotor'}</> : ''}
              </p>
              <div>{c.lojas.map((l) => {
                const na = lojas.has(l);
                return <span class="tag" style={na ? undefined : { opacity: .55 }} title={na ? 'Na carteira' : 'Fora da carteira: não recebe enquanto não tiver promotor'}>
                  {catalogo.get(l)?.nome || l} <button type="button" class="lnk" style={{ minHeight: 0, padding: '0 2px' }} aria-label={`Tirar ${l}`} onClick={() => alterar(lista.map((x) => (x.cod === c.cod ? { ...x, lojas: x.lojas.filter((y) => y !== l) } : x)))}>✕</button>
                </span>;
              })}</div>
            </div>
            <div class="fim" style={{ alignItems: 'start' }}>
              <button type="button" class="btn sec pq" onClick={() => setAddLoja(c.cod)}>+ Loja</button>
              <button type="button" class="btn nao pq" onClick={() => alterar(lista.filter((x) => x.cod !== c.cod))}>Excluir</button>
            </div>
          </div>
        );
      })}
      <Dialogo aberto={nova || !!addLoja} fechar={() => { setNova(false); setAddLoja(null); }}>
        {(nova || addLoja) && <BuscaLoja
          titulo={nova ? 'Cadastrar central' : 'Incluir loja no rateio'}
          fonte={nova ? catalogo : lojas}
          pedirRede={nova}
          escolher={(l, rede) => {
            if (nova) {
              if (lista.some((c) => c.cod === l.cod)) { aviso('Esta loja já é uma central.'); return; }
              alterar([...lista, { cod: l.cod, cnpj: l.cnpj, nome: l.nome, rede: rede || l.nome, lojas: [] }]);
            } else alterar(lista.map((c) => (c.cod === addLoja && !c.lojas.includes(l.cod) ? { ...c, lojas: [...c.lojas, l.cod] } : c)));
            setNova(false); setAddLoja(null);
          }}
          fechar={() => { setNova(false); setAddLoja(null); }}
        />}
      </Dialogo>
    </>
  );
}

function BuscaLoja({ titulo, fonte, pedirRede, escolher, fechar }: { titulo: string; fonte: Map<string, Loja>; pedirRede: boolean; escolher: (l: Loja, rede: string) => void; fechar: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Loja | null>(null);
  const [rede, setRede] = useState('');
  const res = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const out: Loja[] = [];
    for (const l of fonte.values()) {
      if (l.nome.toLowerCase().includes(t) || l.cod.includes(t) || l.cnpj.includes(t.replace(/\D/g, '') || '§')) out.push(l);
      if (out.length >= 30) break;
    }
    return out;
  }, [q, fonte]);
  return (
    <>
      <h2>{titulo}</h2>
      <label class="fld">Buscar loja<input type="search" autoFocus placeholder="Nome, código ou CNPJ" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
      <div class="res">{res.map((l) => <button type="button" aria-pressed={sel?.cod === l.cod} onClick={() => setSel(l)}>{l.nome} <span class="muted">· {l.cod} · {l.cid}</span></button>)}</div>
      {pedirRede && <label class="fld">Nome ou código da rede<input type="text" value={rede} onInput={(e) => setRede((e.target as HTMLInputElement).value)} /></label>}
      <div class="fim"><button type="button" class="btn sec" onClick={fechar}>Voltar</button><button type="button" class="btn" disabled={!sel} onClick={() => sel && escolher(sel, rede.trim())}>Confirmar</button></div>
    </>
  );
}
