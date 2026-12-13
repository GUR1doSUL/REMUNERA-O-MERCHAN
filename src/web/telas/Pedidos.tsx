import { useEffect, useState } from 'preact/hooks';
import type { Eu, Painel, Pedido } from '../../shared/tipos.ts';
import { api, dataBr, ErroApi, pf, titulo } from '../util.ts';
import { aviso, Carregando, Paginado, Vazio } from '../comp.tsx';

const NOME_STATUS = { aguardando: 'Aguardando', aprovado: 'Aprovado', recusado: 'Recusado', cancelado: 'Cancelado' };
const NOME_TIPO = { incluir: 'Incluir loja', retirar: 'Retirar loja', transferir: 'Passar loja', industrias: 'Mudar indústrias' };

export function Pedidos({ eu, painel, mudou }: { eu: Eu; painel: Painel | null; mudou: () => void }) {
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [filtro, setFiltro] = useState<'todos' | 'aguardando'>('todos');
  const carregar = () => api<{ pedidos: Pedido[] }>('/pedidos').then((r) => setLista(r.pedidos)).catch(() => setLista([]));
  useEffect(() => { carregar(); }, []);
  if (!lista) return <Carregando />;
  const sups = new Map((painel?.sups || []).map((s) => [s.cod, s.nome]));
  const mostrar = lista.filter((p) => filtro === 'todos' || p.status === 'aguardando');

  const cancelar = async (id: number) => {
    try { await api(`/pedidos/${id}/cancelar`, { method: 'POST' }); aviso('Pedido cancelado.'); carregar(); mudou(); }
    catch (e) { aviso(e instanceof ErroApi ? e.message : 'Não consegui cancelar.'); }
  };

  return (
    <>
      <div class="linha-titulo">
        <div><h1>{eu.papel === 'supervisor' ? 'Meus pedidos' : 'Pedidos'}</h1><p class="sub">Pedidos aguardando podem ser cancelados por quem pediu.{eu.papel === 'admin' ? ' Para aprovar, use a aba Aprovações.' : ''}</p></div>
        <div class="seg">
          <button type="button" aria-pressed={filtro === 'todos'} onClick={() => setFiltro('todos')}>Todos</button>
          <button type="button" aria-pressed={filtro === 'aguardando'} onClick={() => setFiltro('aguardando')}>Aguardando ({lista.filter((p) => p.status === 'aguardando').length})</button>
        </div>
      </div>
      {!mostrar.length && <Vazio titulo={`Nenhum pedido${filtro === 'aguardando' ? ' aguardando' : ' ainda'}`}>Quando você pedir para incluir, retirar ou passar uma loja na aba Carteira, o pedido aparece aqui.</Vazio>}
      <Paginado lista={mostrar} chave={filtro} nome="pedidos" render={(itens) => itens.map((p) => (
        <div class="req">
          <div>
            <h3>{NOME_TIPO[p.tipo]} <span class={'st ' + p.status}>{NOME_STATUS[p.status]}</span></h3>
            <p style={{ margin: '6px 0 0' }}>{p.resumo}</p>
            {p.impacto && <div class="imp"><span>Promotor {pf(p.impacto.antes)} → <b>{pf(p.impacto.depois)}</b></span><span>Equipe {pf(p.impacto.equipeAntes)} → <b>{pf(p.impacto.equipeDepois)}</b></span><span class="nota" style={{ background: 'none', padding: '6px 0' }}>estimativa no dia do pedido</span></div>}
            {p.motivo && <p class="nota" style={{ margin: '8px 0 0', color: 'var(--bad)' }}>Motivo da recusa: {p.motivo}</p>}
            <p class="nota" style={{ margin: '6px 0 0' }}>#{p.id} · {titulo(p.autorNome)}{eu.papel !== 'supervisor' && sups.get(p.sup) ? ` · equipe ${titulo(sups.get(p.sup)!)}` : ''} · {dataBr(p.criadoEm)}{p.decididoEm ? ` · ${p.status} em ${dataBr(p.decididoEm)}` : ''}</p>
          </div>
          <div>{p.status === 'aguardando' && (p.autorId === eu.id || eu.papel === 'admin') && <button type="button" class="btn sec" onClick={() => cancelar(p.id)}>Cancelar pedido</button>}</div>
        </div>
      ))} />
    </>
  );
}
