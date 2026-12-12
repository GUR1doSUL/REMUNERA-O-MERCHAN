import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Pedido } from '../../../shared/tipos.ts';
import { aplicarPedido, validarPedido } from '../../../shared/carteira.ts';
import { porcentagens, recalcular } from '../../admin.ts';
import { api, dataBr, ErroApi, pf, titulo } from '../../util.ts';
import { aviso, Carregando, Dialogo, Paginado } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

const NOME_TIPO = { incluir: 'Incluir loja', retirar: 'Retirar loja', transferir: 'Passar loja', industrias: 'Mudar indústrias' };

export function Aprovacoes({ ctx }: { ctx: Ctx }) {
  const { dados } = ctx;
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [recusar, setRecusar] = useState<Pedido | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(0);
  const carregar = () => api<{ pedidos: Pedido[] }>('/pedidos').then((r) => setLista(r.pedidos.filter((p) => p.status === 'aguardando')));
  useEffect(() => { carregar(); }, []);

  const base = useMemo(() => porcentagens(recalcular(dados)), [dados]);
  const impactos = useMemo(() => {
    const m = new Map<number, { erro?: string; rv?: [number, number]; sup?: [number, number]; total?: [number, number]; semValores?: boolean; destino?: [number, number] }>();
    for (const p of lista || []) {
      const erro = validarPedido(dados.pares, p.dados);
      if (erro) { m.set(p.id, { erro }); continue; }
      const novo = porcentagens(recalcular({ ...dados, pares: aplicarPedido(dados.pares, p.dados) }));
      const supCod = dados.pares.find((x) => x.rv === p.dados.rv)?.sup || p.sup;
      const semValores = p.dados.tipo === 'incluir' && !dados.vendas?.v[p.dados.loja.cnpj] && !dados.objetivo?.v[p.dados.loja.cnpj];
      m.set(p.id, {
        rv: [base.rv.get(p.dados.rv) || 0, novo.rv.get(p.dados.rv) || 0],
        sup: [base.sup.get(supCod)?.p || 0, novo.sup.get(supCod)?.p || 0],
        total: [base.total, novo.total],
        destino: p.dados.tipo === 'transferir' ? [base.rv.get(p.dados.para) || 0, novo.rv.get(p.dados.para) || 0] : undefined,
        semValores,
      });
    }
    return m;
  }, [lista, dados, base]);

  if (!lista) return <Carregando />;
  const prom = (rv: string) => titulo(dados.pares.find((p) => p.rv === rv)?.prom || `RV ${rv}`);

  const aprovar = async (p: Pedido) => {
    setOcupado(p.id);
    try {
      const pares = aplicarPedido(dados.pares, p.dados);
      if (await ctx.pub({ pares, origem: 'pedido', descricao: `Pedido #${p.id} aprovado: ${p.resumo}`, pedidoId: p.id }, `Pedido #${p.id} aprovado. Carteira e painéis atualizados.`)) await carregar();
    } catch (e) { aviso(e instanceof Error ? e.message : 'Não consegui aprovar.'); }
    finally { setOcupado(0); }
  };
  const confirmarRecusa = async (e: Event) => {
    e.preventDefault();
    if (!recusar) return;
    try {
      await api(`/admin/pedidos/${recusar.id}/recusar`, { corpo: { motivo } });
      aviso('Pedido recusado.'); setRecusar(null); setMotivo(''); carregar();
    } catch (er) { aviso(er instanceof ErroApi ? er.message : 'Não consegui recusar.'); }
  };

  return (
    <>
      <div class="linha-titulo"><div><h1>Aprovações</h1><p class="sub">{lista.length ? `${lista.length} pedido(s) aguardando. O impacto é calculado agora, com as bases mais recentes e o rateio de centrais.` : 'Nada para aprovar agora.'}</p></div></div>
      {!dados.pares.length && <div class="aviso">Ainda não há carteira publicada. Anexe o roteiro na aba Bases.</div>}
      <Paginado lista={lista} nome="pedidos" render={(itens) => itens.map((p) => {
        const im = impactos.get(p.id);
        return (
          <div class="req">
            <div>
              <h3>{NOME_TIPO[p.tipo]} · {titulo(p.autorNome)}</h3>
              <p style={{ margin: '6px 0 0' }}>{p.resumo}</p>
              {im?.erro && <div class="erro" style={{ margin: '8px 0 0' }}>Não dá para aplicar: {im.erro}</div>}
              {im && !im.erro && <div class="imp">
                <span>{prom(p.dados.rv)} {pf(im.rv![0])} → <b>{pf(im.rv![1])}</b></span>
                {im.destino && <span>{prom((p.dados as { para: string }).para)} {pf(im.destino[0])} → <b>{pf(im.destino[1])}</b></span>}
                <span>Equipe {pf(im.sup![0])} → <b>{pf(im.sup![1])}</b></span>
                <span>Total geral {pf(im.total![0])} → <b>{pf(im.total![1])}</b></span>
              </div>}
              {im?.semValores && <p class="nota" style={{ margin: '8px 0 0' }}>Esta loja não tem vendas nem objetivo nas bases guardadas: os valores entram na próxima carga de vendas e objetivo.</p>}
              <p class="nota" style={{ margin: '6px 0 0' }}>#{p.id} · {dataBr(p.criadoEm)}</p>
            </div>
            <div class="fim" style={{ alignItems: 'start' }}>
              <button type="button" class="btn perigo" onClick={() => setRecusar(p)}>Recusar</button>
              <button type="button" class="btn ok" disabled={!!im?.erro || !!ocupado} onClick={() => aprovar(p)}>{ocupado === p.id ? 'Publicando…' : 'Aprovar'}</button>
            </div>
          </div>
        );
      })} />
      <Dialogo aberto={!!recusar} fechar={() => setRecusar(null)}>
        {recusar && <form onSubmit={confirmarRecusa} style={{ display: 'contents' }}>
          <h2>Recusar pedido #{recusar.id}</h2>
          <p style={{ margin: 0 }}>{recusar.resumo}</p>
          <label class="fld">Motivo (quem pediu vai ver)<textarea rows={3} value={motivo} onInput={(e) => setMotivo((e.target as HTMLTextAreaElement).value)} /></label>
          <div class="fim"><button type="button" class="btn sec" onClick={() => setRecusar(null)}>Voltar</button><button type="submit" class="btn" disabled={!motivo.trim()}>Recusar</button></div>
        </form>}
      </Dialogo>
    </>
  );
}
