import { useCallback, useEffect, useState } from 'preact/hooks';
import type { Eu, Painel as TPainel, Pedido } from '../shared/tipos.ts';
import { api, apiCache, ErroApi, iniciais, limparCache, MESES, nomeMes, titulo } from './util.ts';
import { Barras, Carregando, Toast } from './comp.tsx';
import { Login, type Inicio } from './telas/Login.tsx';
import { Painel } from './telas/Painel.tsx';
import { Carteira } from './telas/Carteira.tsx';
import { Pedidos } from './telas/Pedidos.tsx';
import { AdminArea, atualizarFormatoSePreciso, type TelaAdmin } from './telas/admin/AdminArea.tsx';

type Tela = 'painel' | 'carteira' | 'pedidos' | TelaAdmin;
const TELAS_ADMIN: [TelaAdmin, string][] = [['aprovacoes', 'Aprovações'], ['bases', 'Bases'], ['centrais', 'Centrais'], ['industrias', 'Indústrias'], ['usuarios', 'Usuários'], ['pendencias', 'Pendências']];

// Pedidos respondidos desde a última vez que a pessoa abriu "Pedidos" (guardado só neste aparelho).
const chaveVisto = (id: number) => `merchan:pedidos-vistos:${id}`;
const lerVisto = (id: number) => { try { return localStorage.getItem(chaveVisto(id)); } catch { return null; } };
const marcarVisto = (id: number) => { try { localStorage.setItem(chaveVisto(id), new Date().toISOString()); } catch { /* sem armazenamento: só não lembra */ } };

const telaDoEndereco = (): Tela => (location.hash.replace('#', '') || 'painel') as Tela;

export function App() {
  const [inicio, setInicio] = useState<Inicio | null>(null);
  const [eu, setEu] = useState<Eu | null | undefined>(undefined);
  const [painel, setPainel] = useState<TPainel | null>(null);
  const [erroPainel, setErroPainel] = useState('');
  const [tela, setTela] = useState<Tela>(telaDoEndereco());
  const [aguardando, setAguardando] = useState(0);
  const [respondidos, setRespondidos] = useState<Pedido[]>([]);

  const carregarInicio = useCallback(async () => {
    setInicio(await api<Inicio>('/inicio'));
  }, []);

  useEffect(() => {
    api<Eu>('/eu').then(setEu).catch(() => { setEu(null); carregarInicio(); });
    const exp = () => { setEu(null); setPainel(null); carregarInicio(); };
    window.addEventListener('sessao-expirada', exp);
    const hc = () => setTela(telaDoEndereco());
    window.addEventListener('hashchange', hc);
    return () => { window.removeEventListener('sessao-expirada', exp); window.removeEventListener('hashchange', hc); };
  }, []);

  const carregarPainel = useCallback(async () => {
    setErroPainel('');
    try {
      setPainel(await apiCache<TPainel>('/painel'));
    } catch (e) {
      setPainel(null);
      setErroPainel(e instanceof ErroApi ? e.message : 'Não consegui carregar o painel.');
    }
  }, []);

  const carregarPendentes = useCallback(async () => {
    if (!eu) return;
    try {
      const r = await api<{ pedidos: Pedido[] }>('/pedidos');
      if (eu.papel !== 'supervisor') setAguardando(r.pedidos.filter((p) => p.status === 'aguardando').length);
      if (eu.papel !== 'admin') {
        const visto = lerVisto(eu.id);
        if (!visto) { marcarVisto(eu.id); setRespondidos([]); return; } // primeiro acesso: não avisa do passado
        setRespondidos(r.pedidos.filter((p) => p.autorId === eu.id && (p.status === 'aprovado' || p.status === 'recusado') && (p.decididoEm || '') > visto));
      }
    } catch { /* */ }
  }, [eu]);

  useEffect(() => {
    if (!eu) return;
    carregarPainel();
  }, [eu]);
  useEffect(() => { carregarPendentes(); }, [eu, tela]);
  useEffect(() => { if (eu?.papel === 'admin') atualizarFormatoSePreciso(painel, carregarPainel); }, [eu, painel]);

  // atualiza o painel ao voltar para a aba (barato: 304 quando nada mudou)
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && eu) carregarPainel(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [eu, carregarPainel]);

  const ir = (t: Tela) => { location.hash = t === 'painel' ? '' : t; setTela(t); window.scrollTo(0, 0); };
  useEffect(() => { if (eu && tela === 'pedidos' && eu.papel !== 'admin') { marcarVisto(eu.id); setRespondidos([]); } }, [eu, tela]);
  const sair = async () => { await api('/sair', { method: 'POST' }).catch(() => {}); limparCache(); setEu(null); setPainel(null); carregarInicio(); };

  if (eu === undefined) return <Carregando />;
  if (!eu) return inicio ? <Login inicio={inicio} entrou={async () => { setEu(await api<Eu>('/eu')); }} recarregar={carregarInicio} /> : <Carregando />;

  const admin = eu.papel === 'admin';
  const abas: [Tela, string][] = [['painel', 'Painel'], ['carteira', 'Carteira'], ['pedidos', eu.papel === 'supervisor' ? 'Meus pedidos' : 'Pedidos']];
  if (admin) abas.push(...TELAS_ADMIN);
  const telaValida = abas.some(([t]) => t === tela) ? tela : 'painel';
  const papelNome = eu.papel === 'supervisor' ? 'Supervisor(a)' : eu.papel === 'gerente' ? 'Gerência' : 'Administrador';

  return (
    <>
      <header class="topo">
        <div class="logo"><img src="/oniz-logo.webp" alt="Oniz Distribuidora" width="72" height="44" /><span>Merchan<small>Acompanhamento de promotores</small></span><Barras n={8} w={96} h={32} cor="#ffffff" cor2="rgba(255,255,255,.45)" linha="rgba(31,29,28,.55)" classe="barras-topo" /></div>
        {painel?.mes && <span class="mes"><span class="mes-longo">Apuração <b>{titulo(nomeMes(painel.mes))}</b></span><b class="mes-curto">{titulo(MESES[Number(painel.mes.slice(5, 7)) - 1].slice(0, 3))}/{painel.mes.slice(2, 4)}</b></span>}
        <div class="quem"><span>{eu.nome === papelNome ? '' : papelNome + ' '}<b>{eu.nome}</b></span><button type="button" class="sair" onClick={sair}>Sair</button></div>
        <details class="conta">
          <summary aria-label={`Conta de ${eu.nome}`}>{iniciais(eu.nome)}</summary>
          <div class="conta-menu"><span class="muted">{papelNome}</span><b>{eu.nome}</b><button type="button" class="btn sec pq" onClick={sair}>Sair</button></div>
        </details>
      </header>
      <nav class="abas" aria-label="Seções">
        {abas.map(([t, n]) => (
          <button type="button" aria-current={telaValida === t ? 'page' : undefined} onClick={() => ir(t)}>
            {n}{(t === 'aprovacoes' || (t === 'pedidos' && eu.papel === 'gerente')) && aguardando ? <span class="badge">{aguardando}</span> : null}
            {t === 'pedidos' && respondidos.length ? <span class="badge ok" title="Pedidos seus respondidos">{respondidos.length}</span> : null}
          </button>
        ))}
      </nav>
      <main>
        {respondidos.length > 0 && telaValida !== 'pedidos' && (() => {
          const ap = respondidos.filter((p) => p.status === 'aprovado').length, rc = respondidos.length - ap;
          return <div class="aviso-pedidos" role="status">
            <span><b>{respondidos.length === 1 ? 'Um pedido seu foi respondido' : `${respondidos.length} pedidos seus foram respondidos`}</b>: {[ap ? `${ap} aprovado${ap > 1 ? 's' : ''}` : '', rc ? `${rc} recusado${rc > 1 ? 's' : ''}` : ''].filter(Boolean).join(' e ')}.</span>
            <span class="acoes-linha"><button type="button" class="mini-btn" onClick={() => ir('pedidos')}>Ver pedidos</button><button type="button" class="mini-btn" aria-label="Dispensar aviso" onClick={() => { marcarVisto(eu.id); setRespondidos([]); }}>✕</button></span>
          </div>;
        })()}
        {telaValida === 'painel' && <Painel eu={eu} painel={painel} erro={erroPainel} fechado={false} />}
        {telaValida === 'carteira' && <Carteira eu={eu} painel={painel} erro={erroPainel} />}
        {telaValida === 'pedidos' && <Pedidos eu={eu} painel={painel} mudou={carregarPendentes} />}
        {admin && TELAS_ADMIN.some(([t]) => t === telaValida) && (
          <AdminArea tela={telaValida as TelaAdmin} painel={painel} publicou={() => { carregarPainel(); carregarPendentes(); }} />
        )}
      </main>
      <Toast />
    </>
  );
}
