import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { api, ErroApi, limparCache } from '../util.ts';

export type Inicio = { precisaInstalar: boolean; usuarios: { id: number; nome: string; papel: string }[] };

const GRUPO: Record<string, string> = { supervisor: 'Supervisores', gerente: 'Gerência', admin: 'Administrador' };

// Mosaico da tela de entrada: só laranja e grafite. Cada peça gira devagar (CSS), com atrasos diferentes.
const O = '#f36f32', E = '#e2611f', G = '#1f1d1c', L = '#2a2726', W = 'rgba(255,255,255,.14)';
const FORMA: Record<string, string> = { qtl: 'qtl', qbr: 'qbr', qbl: 'qbl', cir: 'cir', meia: 'meia', nada: 'nada' };
const PECAS: [string, string, keyof typeof FORMA][] = [
  [G, G, 'nada'], [G, L, 'qbr'], [G, G, 'nada'], [L, O, 'cir'],
  [G, W, 'qbr'], [O, E, 'meia'], [L, G, 'qtl'], [O, G, 'qbl'],
  [L, W, 'cir'], [E, O, 'qtl'], [G, O, 'meia'], [O, E, 'cir'],
];

/** Moldura da entrada: painel grafite com o mosaico Oniz + o formulário. */
function Entrada({ titulo, sub, children }: { titulo: string; sub: string; children: ComponentChildren }) {
  return (
    <div class="entrada">
      <div class="entrada-cartao">
        <div class="entrada-marca">
          <div class="mosaico" aria-hidden="true">
            {PECAS.map(([bg, fg, f], i) => (
              <span class="peca" style={{ background: bg }}>
                <span class="extra"><span class="giro" style={{ animationDelay: `${-((i * 7) % 12) * 1.5}s` }}><i class={'f-' + FORMA[f]} style={{ background: fg }} /></span></span>
              </span>
            ))}
          </div>
          <div class="entrada-txt">
            <span class="entrada-logo"><img src="/oniz-logo.webp" alt="Oniz Distribuidora" /></span>
            <div><strong>Merchan</strong><p>Acompanhamento de promotores e da carteira de lojas</p></div>
          </div>
        </div>
        <div class="entrada-form">
          <h1>{titulo}</h1>
          <p class="sub">{sub}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Login({ inicio, entrou, recarregar }: { inicio: Inicio; entrou: () => void; recarregar: () => void }) {
  const lembrado = (() => { try { return localStorage.getItem('ultimo-usuario') || ''; } catch { return ''; } })();
  const [id, setId] = useState(inicio.usuarios.some((u) => String(u.id) === lembrado) ? lembrado : '');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  if (inicio.precisaInstalar) return <Instalar pronto={recarregar} />;

  const grupos = ['supervisor', 'gerente', 'admin'].map((p) => [p, inicio.usuarios.filter((u) => u.papel === p)] as const).filter(([, l]) => l.length);

  const enviar = async (e: Event) => {
    e.preventDefault();
    if (!id) { setErro('Escolha o seu nome na lista.'); return; }
    setEnviando(true); setErro('');
    try {
      await api('/entrar', { corpo: { id: Number(id), senha } });
      limparCache();
      try { localStorage.setItem('ultimo-usuario', id); } catch { /* */ }
      entrou();
    } catch (er) {
      setErro(er instanceof ErroApi ? er.message : 'Não consegui entrar. Tente de novo.');
    } finally { setEnviando(false); }
  };

  return (
    <Entrada titulo="Entrar" sub="Escolha seu nome e digite a senha que o Bruno passou.">
      <form onSubmit={enviar}>
        <label class="fld">Seu nome
          <select id="usuario" value={id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}>
            <option value="">Escolha na lista…</option>
            {grupos.map(([p, l]) => <optgroup label={GRUPO[p]}>{l.map((u) => <option value={String(u.id)}>{u.nome}</option>)}</optgroup>)}
          </select>
        </label>
        <label class="fld">Senha
          <input id="senha" type="password" autoComplete="current-password" value={senha} onInput={(e) => setSenha((e.target as HTMLInputElement).value)} />
        </label>
        {erro && <div class="erro" role="alert" style={{ margin: 0 }}>{erro}</div>}
        <button class="btn" type="submit" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <p class="nota" style={{ margin: 0, textAlign: 'center' }}>Você fica conectado por 30 dias neste aparelho.<br />Esqueceu a senha? Fale com o Bruno.</p>
      </form>
    </Entrada>
  );
}

function Instalar({ pronto }: { pronto: () => void }) {
  const [chave, setChave] = useState('');
  const [nome, setNome] = useState('Bruno');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const enviar = async (e: Event) => {
    e.preventDefault();
    setErro('');
    try {
      await api('/instalar', { corpo: { chave, nome, senha } });
      pronto();
    } catch (er) { setErro(er instanceof ErroApi ? er.message : 'Não consegui criar o administrador.'); }
  };
  return (
    <Entrada titulo="Primeiro acesso" sub="Crie o login do administrador. Isso só aparece uma vez.">
      <form onSubmit={enviar}>
        <label class="fld">Chave de instalação<input type="password" value={chave} onInput={(e) => setChave((e.target as HTMLInputElement).value)} /></label>
        <label class="fld">Seu nome<input type="text" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
        <label class="fld">Senha (mínimo 8 caracteres)<input type="password" autoComplete="new-password" value={senha} onInput={(e) => setSenha((e.target as HTMLInputElement).value)} /></label>
        {erro && <div class="erro" style={{ margin: 0 }}>{erro}</div>}
        <button class="btn" type="submit">Criar administrador</button>
      </form>
    </Entrada>
  );
}
