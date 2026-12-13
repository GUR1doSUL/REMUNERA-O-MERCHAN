import { useEffect, useState } from 'preact/hooks';
import { FORMATO_PAINEL, type Painel } from '../../../shared/tipos.ts';
import { carregarAdmin, publicar, type DadosAdmin, type Publicacao } from '../../admin.ts';
import { ErroApi } from '../../util.ts';
import { aviso, Carregando } from '../../comp.tsx';
import { Aprovacoes } from './Aprovacoes.tsx';
import { Bases } from './Bases.tsx';
import { Centrais } from './Centrais.tsx';
import { Industrias } from './Industrias.tsx';
import { Usuarios } from './Usuarios.tsx';
import { PendenciasTela } from './Pendencias.tsx';

export type TelaAdmin = 'aprovacoes' | 'bases' | 'centrais' | 'industrias' | 'usuarios' | 'pendencias';

export type Ctx = {
  dados: DadosAdmin;
  painel: Painel | null;
  /** Recalcula e publica; devolve true se deu certo. */
  pub: (p: Publicacao, msg: string) => Promise<boolean>;
  recarregar: () => Promise<void>;
};

let cache: DadosAdmin | null = null;
let atualizandoFormato = false;

/**
 * Painéis montados por uma versão antiga do site (FORMATO_PAINEL menor): o navegador do admin
 * monta de novo com os mesmos dados. Nenhum número muda; só entram as informações novas.
 */
export async function atualizarFormatoSePreciso(painel: Painel | null, publicou: () => void) {
  if (!painel || atualizandoFormato || (painel.v || 0) >= FORMATO_PAINEL) return;
  atualizandoFormato = true;
  try {
    const d = cache || await carregarAdmin();
    if (!d.pares.length) return;
    cache = await publicar(d, {});
    publicou();
    aviso('Painéis atualizados para a versão nova do site (mesmos dados).');
  } catch (e) {
    console.error(e);
    atualizandoFormato = false;
  }
}

export function AdminArea({ tela, painel, publicou }: { tela: TelaAdmin; painel: Painel | null; publicou: () => void }) {
  const [dados, setDados] = useState<DadosAdmin | null>(cache);
  const [erro, setErro] = useState('');

  const recarregar = async () => {
    try { cache = await carregarAdmin(); setDados(cache); setErro(''); }
    catch (e) { console.error(e); setErro(e instanceof ErroApi ? e.message : 'Não consegui carregar os dados do administrador. ' + (e instanceof Error ? e.message : '')); }
  };
  useEffect(() => { if (!cache) recarregar(); }, []);


  if (erro) return <div class="erro">{erro} <button type="button" class="mini-btn" onClick={recarregar}>Tentar de novo</button></div>;
  if (!dados) return <Carregando texto="Carregando as bases…" />;

  const pub = async (p: Publicacao, msg: string) => {
    try {
      cache = await publicar(dados, p);
      setDados(cache);
      publicou();
      aviso(msg);
      return true;
    } catch (e) {
      aviso(e instanceof ErroApi ? e.message : 'Não consegui publicar. Tente de novo.');
      if (e instanceof ErroApi && e.status === 409) await recarregar();
      return false;
    }
  };
  const ctx: Ctx = { dados, painel, pub, recarregar };
  if (tela === 'aprovacoes') return <Aprovacoes ctx={ctx} />;
  if (tela === 'bases') return <Bases ctx={ctx} />;
  if (tela === 'centrais') return <Centrais ctx={ctx} />;
  if (tela === 'industrias') return <Industrias ctx={ctx} />;
  if (tela === 'usuarios') return <Usuarios ctx={ctx} />;
  return <PendenciasTela ctx={ctx} />;
}
