import { useState } from 'preact/hooks';
import type { Industria } from '../../../shared/tipos.ts';
import { Tabela } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

export function Industrias({ ctx }: { ctx: Ctx }) {
  const [lista, setLista] = useState<Industria[]>(ctx.dados.config.industrias);
  const [mudou, setMudou] = useState(false);
  const [cod, setCod] = useState('');
  const [nome, setNome] = useState('');
  const [publicando, setPublicando] = useState(false);
  const usoRoteiro = new Map<string, number>();
  for (const p of ctx.dados.pares) for (const c of p.mar || []) usoRoteiro.set(c, (usoRoteiro.get(c) || 0) + 1);
  const semCadastro = [...usoRoteiro.keys()].filter((c) => !lista.some((i) => i.cod === c));
  const alterar = (l: Industria[]) => { setLista(l); setMudou(true); };
  const salvar = async () => {
    setPublicando(true);
    if (await ctx.pub({ config: { ...ctx.dados.config, industrias: lista } }, 'Indústrias salvas e painéis recalculados.')) setMudou(false);
    setPublicando(false);
  };
  return (
    <>
      <div class="linha-titulo"><div><h1>Indústrias</h1><p class="sub">Só as indústrias ativas entram no cálculo e em "todas as indústrias". Código sem cadastro fica fora até você cadastrar o nome.</p></div>
        {mudou && <button type="button" class="btn ok" disabled={publicando} onClick={salvar}>{publicando ? 'Publicando…' : 'Salvar e recalcular'}</button>}
      </div>
      {semCadastro.length > 0 && <div class="aviso">Códigos que aparecem no roteiro e não estão cadastrados: {semCadastro.map((c) => `${c} (${usoRoteiro.get(c)} lojas)`).join(', ')}.</div>}
      <section class="bloco">
        <h2>Cadastrar indústria</h2>
        <div class="filtros" style={{ margin: 0 }}>
          <label>Código<input type="text" inputMode="numeric" value={cod} onInput={(e) => setCod((e.target as HTMLInputElement).value.replace(/\D/g, ''))} /></label>
          <label>Nome<input type="text" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
          <button type="button" class="btn" disabled={!cod || !nome.trim() || lista.some((i) => i.cod === cod)} onClick={() => { alterar([...lista, { cod, nome: nome.trim().toUpperCase(), ativa: true }].sort((a, b) => Number(a.cod) - Number(b.cod))); setCod(''); setNome(''); }}>Adicionar</button>
        </div>
      </section>
      <Tabela cab={['Código', 'Nome', 'Lojas no roteiro com a indústria marcada', 'Entra no cálculo']}>
        {lista.map((i) => (
          <tr>
            <td>{i.cod}</td>
            <td><input type="text" value={i.nome} onInput={(e) => alterar(lista.map((x) => (x.cod === i.cod ? { ...x, nome: (e.target as HTMLInputElement).value.toUpperCase() } : x)))} /></td>
            <td>{usoRoteiro.get(i.cod) || 0}</td>
            <td><label class="lembrar"><input type="checkbox" style={{ width: '20px', height: '20px', accentColor: 'var(--or2)' }} checked={i.ativa} onChange={(e) => alterar(lista.map((x) => (x.cod === i.cod ? { ...x, ativa: (e.target as HTMLInputElement).checked } : x)))} />{i.ativa ? 'Sim' : 'Não'}</label></td>
          </tr>
        ))}
      </Tabela>
    </>
  );
}
