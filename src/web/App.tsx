import { useCallback, useEffect, useState } from 'preact/hooks';
import type { Eu, Painel as TPainel } from '../shared/tipos.ts';
import { api, apiCache, ErroApi, limparCache, nomeMes, titulo } from './util.ts';
import { Carregando, Toast } from './comp.tsx';
import { Login, type Inicio } from './telas/Login.tsx';
import { Painel } from './telas/Painel.tsx';
import { Carteira } from './telas/Carteira.tsx';
import { Pedidos } from './telas/Pedidos.tsx';
import { AdminArea, type TelaAdmin } from './telas/admin/AdminArea.tsx';

type Tela = 'painel' | 'carteira' | 'pedidos' | TelaAdmin;
const TELAS_ADMIN: [TelaAdmin, string][] = [['aprovacoes', 'Aprovações'], ['bases', 'Bases'], ['centrais', 'Centrais'], ['industrias', 'Indústrias'], ['usuarios', 'Usuários'], ['pendencias', 'Pendências']];

const telaDoEndereco = (): Tela => (location.hash.replace('#', '') || 'painel') as Tela;

export function App() {
  const [inicio, setInicio] = useState<Inicio | null>(null);
  const [eu, setEu] = useState<Eu | null | undefined>(undefined);
  const [painel, setPainel] = useState<TPainel | null>(null);
  const [erroPainel, setErroPainel] = useState('');
  const [mes, setMes] = useState('');
  const [meses, setMeses] = useState<string[]>([]);
  const [tela, setTela] = useState<Tela>(telaDoEndereco());
  const [aguardando, setAguardando] = useState(0);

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
      setPainel(await apiCache<TPainel>('/painel' + (mes ? `?mes=${mes}` : '')));
    } catch (e) {
      setPainel(null);
      setErroPainel(e instanceof ErroApi ? e.message : 'Não consegui carregar o painel.');
    }
  }, [mes]);

  const carregarPendentes = useCallback(async () => {
    if (!eu || eu.papel === 'supervisor') return;
    try {
      const r = await api<{ pedidos: { status: string }[] }>('/pedidos');
      setAguardando(r.pedidos.filter((p) => p.status === 'aguardando').length);
    } catch { /* */ }
  }, [eu]);

  useEffect(() => {
    if (!eu) return;
    carregarPainel();
    api<{ meses: string[] }>('/meses').then((r) => setMeses(r.meses)).catch(() => {});
  }, [eu, mes]);
  useEffect(() => { carregarPendentes(); }, [eu, tela]);

  // atualiza o painel ao voltar para a aba (barato: 304 quando nada mudou)
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && eu) carregarPainel(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [eu, carregarPainel]);

  const ir = (t: Tela) => { location.hash = t === 'painel' ? '' : t; setTela(t); window.scrollTo(0, 0); };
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
        <div class="logo"><img src="/oniz-logo.webp" alt="Oniz Distribuidora" width="72" height="44" /><span>Merchan<small>Acompanhamento de promotores</small></span></div>
        <label class="mes">Mês
          <select value={mes} onChange={(e) => setMes((e.target as HTMLSelectElement).value)}>
            <option value="">{painel?.mes && !mes ? titulo(nomeMes(painel.mes)) + ' (atual)' : 'Mês atual'}</option>
            {meses.map((m) => <option value={m}>{titulo(nomeMes(m))} (fechado)</option>)}
          </select>
        </label>
        <div class="quem"><span>{eu.nome === papelNome ? '' : papelNome + ' '}<b>{eu.nome}</b></span><button type="button" class="sair" onClick={sair}>Sair</button></div>
      </header>
      <nav class="abas" aria-label="Seções">
        {abas.map(([t, n]) => (
          <button type="button" aria-current={telaValida === t ? 'page' : undefined} onClick={() => ir(t)}>
            {n}{(t === 'aprovacoes' || (t === 'pedidos' && eu.papel === 'gerente')) && aguardando ? <span class="badge">{aguardando}</span> : null}
          </button>
        ))}
      </nav>
      <main>
        {telaValida === 'painel' && <Painel eu={eu} painel={painel} erro={erroPainel} fechado={!!mes} />}
        {telaValida === 'carteira' && <Carteira eu={eu} painel={painel} erro={erroPainel} />}
        {telaValida === 'pedidos' && <Pedidos eu={eu} painel={painel} mudou={carregarPendentes} />}
        {admin && TELAS_ADMIN.some(([t]) => t === telaValida) && (
          <AdminArea tela={telaValida as TelaAdmin} painel={painel} publicou={() => { carregarPainel(); carregarPendentes(); api<{ meses: string[] }>('/meses').then((r) => setMeses(r.meses)).catch(() => {}); }} />
        )}
      </main>
      <Toast />
    </>
  );
}
