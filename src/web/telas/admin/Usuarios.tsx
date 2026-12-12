import { useEffect, useState } from 'preact/hooks';
import { api, dataBr, ErroApi, titulo } from '../../util.ts';
import { aviso, Dialogo, Tabela } from '../../comp.tsx';
import type { Ctx } from './AdminArea.tsx';

type U = { id: number; nome: string; papel: string; sup: string | null; ativo: number; criado_em: string; ultimo_acesso: string | null; senha: string | null };
const PAPEL: Record<string, string> = { supervisor: 'Supervisor', gerente: 'Gerente', admin: 'Administrador' };

export function Usuarios({ ctx }: { ctx: Ctx }) {
  const [lista, setLista] = useState<U[]>([]);
  const [novo, setNovo] = useState(false);
  const [senha, setSenha] = useState<{ nome: string; senha: string } | null>(null);
  const [minha, setMinha] = useState(false);
  const [verSenhas, setVerSenhas] = useState(false);
  const carregar = () => api<{ usuarios: U[] }>('/admin/usuarios').then((r) => setLista(r.usuarios));
  useEffect(() => { carregar(); }, []);
  const sups = ctx.painel?.sups || [];
  const supNome = new Map(sups.map((s) => [s.cod, s.nome]));

  const gerar = async (u: U) => {
    try { const r = await api<{ senha: string }>(`/admin/usuarios/${u.id}/senha`, { method: 'POST' }); setSenha({ nome: u.nome, senha: r.senha }); }
    catch (e) { aviso(e instanceof ErroApi ? e.message : 'Não consegui gerar a senha.'); }
  };
  const ativo = async (u: U) => {
    try { await api(`/admin/usuarios/${u.id}/ativo`, { corpo: { ativo: !u.ativo } }); carregar(); }
    catch (e) { aviso(e instanceof ErroApi ? e.message : 'Não consegui alterar.'); }
  };
  const semLogin = sups.filter((s) => !lista.some((u) => u.sup === s.cod));

  return (
    <>
      <div class="linha-titulo">
        <div><h1>Usuários</h1><p class="sub">Supervisores e gerência entram escolhendo o nome na lista e digitando a senha. A senha é gerada pelo site e fica guardada criptografada: use "Mostrar senhas" para consultar e passar de novo a quem esquecer.</p></div>
        <div class="acoes" style={{ margin: 0 }}><button type="button" class="btn" onClick={() => setNovo(true)}>+ Novo usuário</button><button type="button" class="btn sec" onClick={() => setVerSenhas(!verSenhas)}>{verSenhas ? 'Esconder senhas' : 'Mostrar senhas'}</button><button type="button" class="btn sec" onClick={() => setMinha(true)}>Trocar minha senha</button></div>
      </div>
      {semLogin.length > 0 && <div class="aviso">Supervisores da carteira ainda sem login: {semLogin.map((s) => titulo(s.nome)).join(', ')}.</div>}
      <Tabela cab={['Nome', 'Perfil', 'Senha', 'Último acesso', '']}>
        {lista.map((u) => (
          <tr style={u.ativo ? undefined : { opacity: .5 }}>
            <td><b>{u.nome}</b>{u.sup && supNome.get(u.sup) && titulo(supNome.get(u.sup)!) !== u.nome ? <><br /><span class="muted">equipe de {titulo(supNome.get(u.sup)!)}</span></> : null}</td>
            <td>{PAPEL[u.papel]}{u.ativo ? '' : ' · desativado'}</td>
            <td>{u.papel === 'admin' ? <span class="muted">só você sabe</span> : u.senha ? (verSenhas
              ? <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}><code style={{ fontSize: '15px', fontWeight: 700 }}>{u.senha}</code><button type="button" class="lnk" onClick={() => navigator.clipboard?.writeText(u.senha!).then(() => aviso('Senha copiada.')).catch(() => aviso('Não consegui copiar.'))}>Copiar</button></span>
              : <span class="muted">••••••••</span>) : <span class="muted">gere uma nova para ver aqui</span>}</td>
            <td>{u.ultimo_acesso ? dataBr(u.ultimo_acesso) : 'nunca entrou'}</td>
            <td>{u.papel !== 'admin' && <><button type="button" class="lnk" onClick={() => gerar(u)}>Gerar nova senha</button><button type="button" class="lnk ver" onClick={() => ativo(u)}>{u.ativo ? 'Desativar' : 'Reativar'}</button></>}</td>
          </tr>
        ))}
      </Tabela>
      <Dialogo aberto={novo} fechar={() => setNovo(false)}>
        {novo && <NovoUsuario sups={semLogin.length ? semLogin : sups} criado={(nome, s) => { setNovo(false); setSenha({ nome, senha: s }); carregar(); }} fechar={() => setNovo(false)} />}
      </Dialogo>
      <Dialogo aberto={!!senha} fechar={() => setSenha(null)}>
        {senha && <>
          <h2>Senha de {senha.nome}</h2>
          <p style={{ margin: 0 }}>Passe para a pessoa por um canal seguro. Você pode consultar de novo depois em "Mostrar senhas".</p>
          <div class="senha">{senha.senha}</div>
          <div class="fim">
            <button type="button" class="btn sec" onClick={() => navigator.clipboard?.writeText(senha.senha).then(() => aviso('Senha copiada.')).catch(() => aviso('Não consegui copiar; anote a senha.'))}>Copiar</button>
            <button type="button" class="btn" onClick={() => setSenha(null)}>Pronto</button>
          </div>
        </>}
      </Dialogo>
      <Dialogo aberto={minha} fechar={() => setMinha(false)}>{minha && <MinhaSenha fechar={() => setMinha(false)} />}</Dialogo>
    </>
  );
}

function NovoUsuario({ sups, criado, fechar }: { sups: { cod: string; nome: string }[]; criado: (nome: string, senha: string) => void; fechar: () => void }) {
  const [papel, setPapel] = useState<'supervisor' | 'gerente' | 'admin'>('supervisor');
  const [sup, setSup] = useState('');
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');
  const enviar = async (e: Event) => {
    e.preventDefault(); setErro('');
    try { const r = await api<{ senha: string }>('/admin/usuarios', { corpo: { nome: nome.trim(), papel, sup } }); criado(nome.trim(), r.senha); }
    catch (er) { setErro(er instanceof ErroApi ? er.message : 'Não consegui criar.'); }
  };
  return (
    <form onSubmit={enviar} style={{ display: 'contents' }}>
      <h2>Novo usuário</h2>
      <label class="fld">Perfil<select value={papel} onChange={(e) => setPapel((e.target as HTMLSelectElement).value as typeof papel)}>
        <option value="supervisor">Supervisor (vê só a própria equipe)</option><option value="gerente">Gerência (vê todas as equipes)</option><option value="admin">Administrador</option>
      </select></label>
      {papel === 'supervisor' && <label class="fld">Equipe do roteiro<select value={sup} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; setSup(v); const s = sups.find((x) => x.cod === v); if (s && !nome) setNome(titulo(s.nome)); }}>
        <option value="">Escolha o supervisor…</option>{sups.map((s) => <option value={s.cod}>{titulo(s.nome)}</option>)}
      </select></label>}
      <label class="fld">Nome que aparece na lista do login<input type="text" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
      {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
      <div class="fim"><button type="button" class="btn sec" onClick={fechar}>Voltar</button><button type="submit" class="btn" disabled={!nome.trim() || (papel === 'supervisor' && !sup)}>Criar e gerar senha</button></div>
    </form>
  );
}

function MinhaSenha({ fechar }: { fechar: () => void }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState('');
  const enviar = async (e: Event) => {
    e.preventDefault(); setErro('');
    try { await api('/admin/minha-senha', { corpo: { atual, nova } }); aviso('Senha trocada.'); fechar(); }
    catch (er) { setErro(er instanceof ErroApi ? er.message : 'Não consegui trocar.'); }
  };
  return (
    <form onSubmit={enviar} style={{ display: 'contents' }}>
      <h2>Trocar minha senha</h2>
      <label class="fld">Senha atual<input type="password" autoComplete="current-password" value={atual} onInput={(e) => setAtual((e.target as HTMLInputElement).value)} /></label>
      <label class="fld">Nova senha (mínimo 8 caracteres)<input type="password" autoComplete="new-password" value={nova} onInput={(e) => setNova((e.target as HTMLInputElement).value)} /></label>
      {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
      <div class="fim"><button type="button" class="btn sec" onClick={fechar}>Voltar</button><button type="submit" class="btn">Trocar</button></div>
    </form>
  );
}
