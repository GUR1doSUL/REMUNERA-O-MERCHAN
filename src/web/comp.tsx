// Componentes pequenos reaproveitados nas telas.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { corBarra, corPct, pf, titulo } from './util.ts';
import type { ParCalc } from '../shared/tipos.ts';

export const Pill = ({ p }: { p: number }) => (
  <span class="pill" style={{ background: `color-mix(in srgb,${corBarra(p)} 18%,transparent)`, color: corPct(p) }}>{pf(p)}</span>
);
export const Mini = ({ p }: { p: number }) => (
  <span class="mini"><i style={{ width: `${Math.min(p, 120) / 1.2}%`, background: corBarra(p) }} /></span>
);

const svg = (d: ComponentChildren) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#e2611f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>
);
export const Icone = {
  alvo: () => svg(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>),
  pessoas: () => svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" /><path d="M18 14.8c1.9.7 3.1 2.5 3.5 5.2" /></>),
  loja: () => svg(<><path d="M3 9l1.5-5h15L21 9" /><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" /><path d="M5 13.5V20h14v-6.5" /><path d="M10 20v-4h4v4" /></>),
  trofeu: () => svg(<><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M16 5h3v2a3 3 0 0 1-3 3" /><path d="M8 5H5v2a3 3 0 0 0 3 3" /><path d="M12 13v4" /><path d="M8 20h8" /><path d="M9.5 17h5" /></>),
};

/** Diálogo modal nativo. */
export function Dialogo({ aberto, fechar, children, largura }: { aberto: boolean; fechar: () => void; children: ComponentChildren; largura?: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);
  return (
    <dialog ref={ref} onClose={fechar} onCancel={(e) => { e.preventDefault(); fechar(); }} style={largura ? { maxWidth: `min(${largura}px,94vw)` } : undefined}>
      {aberto && <div class="dlg">{children}</div>}
    </dialog>
  );
}

export function aviso(msg: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: msg }));
}
export function Toast() {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let t: number | undefined;
    const f = (e: Event) => { setMsg((e as CustomEvent).detail); clearTimeout(t); t = window.setTimeout(() => setMsg(''), 3200); };
    window.addEventListener('toast', f);
    return () => window.removeEventListener('toast', f);
  }, []);
  return msg ? <div class="toast" role="status">{msg}</div> : null;
}

/** Tabela que vira lista empilhada no celular (rótulos vêm do cabeçalho). */
export function Tabela({ cab, children, classe = '' }: { cab: (string | { t: string; n?: boolean; ord?: () => void; ativo?: boolean })[]; children: ComponentChildren; classe?: string }) {
  const ref = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    const rot = cab.map((c) => (typeof c === 'string' ? c : c.t));
    t.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => (td as HTMLElement).setAttribute('data-l', rot[i] || ''));
    });
  });
  return (
    <div class="scroll">
      <table ref={ref} class={'pilha ' + classe}>
        <thead><tr>{cab.map((c) => typeof c === 'string'
          ? <th>{c}</th>
          : <th class={(c.n ? 'n ' : '') + (c.ord ? 'ord' : '')} onClick={c.ord} aria-sort={c.ativo ? 'descending' : undefined}>{c.t}{c.ativo ? ' ▾' : ''}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Blocos cinza no formato da tela enquanto os dados chegam (o texto fica para leitores de tela). */
export const Carregando = ({ texto = 'Carregando…' }: { texto?: string }) => (
  <div class="esqueleto" role="status" aria-label={texto}>
    <span class="sk sk-titulo" /><span class="sk sk-linha" />
    <div class="sk-hero"><span class="sk sk-big" /><div class="sk-cards"><span class="sk" /><span class="sk" /><span class="sk" /><span class="sk" /></div></div>
    <span class="sk sk-bloco" />
  </div>
);

/**
 * Barras com a linha de 100%: o elemento em movimento da identidade (entrada, topo, telas vazias).
 * Cada barra sobe e desce devagar (CSS, .barra-mov); as que passam da meta usam `cor`, as outras `cor2`.
 */
const ALTURAS = [0.42, 0.7, 0.55, 0.88, 0.64, 0.95, 0.5, 0.78, 1, 0.6, 0.83, 0.47];
export function Barras({ n, w, h, cor = '#f36f32', cor2 = 'rgba(255,255,255,.22)', linha = 'rgba(255,255,255,.55)', meta = 0.62, rotulo = false, classe = '' }:
  { n: number; w: number; h: number; cor?: string; cor2?: string; linha?: string; meta?: number; rotulo?: boolean; classe?: string }) {
  const larg = w / (n * 1.6), gap = n > 1 ? (w - n * larg) / (n - 1) : 0, ym = h * (1 - meta);
  return (
    <svg class={'barras-mov ' + classe} aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMax meet">
      {Array.from({ length: n }, (_, i) => {
        const a = ALTURAS[i % ALTURAS.length], b = Math.max(0.25, Math.min(1, a + (i % 2 ? 0.22 : -0.2)));
        return <rect class="barra-mov" x={(i * (larg + gap)).toFixed(1)} y="0" width={larg.toFixed(1)} height={h} rx={Math.min(6, larg / 2).toFixed(1)}
          fill={Math.max(a, b) >= meta ? cor : cor2} style={{ '--a': a, '--b': b, animationDelay: `${-i * 0.7}s` } as unknown as string} />;
      })}
      <line x1="0" x2={w} y1={ym.toFixed(0)} y2={ym.toFixed(0)} stroke={linha} stroke-width="2" stroke-dasharray="6 6" />
      {rotulo && <text x={w} y={(ym - 8).toFixed(0)} text-anchor="end" font-size="12" font-weight="700" fill={linha}>100%</text>}
    </svg>
  );
}

/** Tela vazia: barras + título + texto. */
export const Vazio = ({ titulo: t, children }: { titulo: string; children?: ComponentChildren }) => (
  <div class="vazio vazio-ilu"><Barras n={7} w={140} h={70} cor="#f36f32" cor2="#f3d2c1" linha="#6d6f71" /><b>{t}</b>{children ? <span>{children}</span> : null}</div>
);

/** Itens por página em todas as listas longas. */
export const POR_PAGINA = 10;

export type Paginas<T> = { itens: T[]; pag: number; total: number; n: number; por: number; ir: (p: number) => void };

/** Divide uma lista em páginas; volta à primeira quando a lista ou a `chave` muda. */
export function usePaginas<T>(lista: T[], chave: unknown = '', por = POR_PAGINA): Paginas<T> {
  const sinal = `${lista.length}|${String(chave)}`;
  const [st, setSt] = useState({ pag: 0, sinal });
  const total = Math.max(1, Math.ceil(lista.length / por));
  const atual = st.sinal === sinal ? Math.min(st.pag, total - 1) : 0;
  return { itens: lista.slice(atual * por, atual * por + por), pag: atual, total, n: lista.length, por, ir: (p: number) => setSt({ pag: Math.max(0, Math.min(total - 1, p)), sinal }) };
}

/** "Mostrando 11–20 de 141" + ‹ 1 2 3 … 15 ›. Some quando cabe tudo numa página. */
export function Paginacao<T>({ pg, nome = 'itens' }: { pg: Paginas<T>; nome?: string }) {
  if (pg.n <= pg.por) return null;
  const nums: number[] = [];
  for (let k = 0; k < pg.total; k++) if (k === 0 || k === pg.total - 1 || Math.abs(k - pg.pag) <= 1) nums.push(k);
  const de = pg.pag * pg.por + 1, ate = Math.min(pg.n, de + pg.por - 1);
  return (
    <div class="paginacao">
      <span>Mostrando {de}–{ate} de {pg.n.toLocaleString('pt-BR')} {nome}</span>
      <nav aria-label={`Páginas de ${nome}`}>
        <button type="button" aria-label="Página anterior" disabled={pg.pag === 0} onClick={() => pg.ir(pg.pag - 1)}>‹</button>
        {nums.map((k, j) => <>
          {j > 0 && k - nums[j - 1] > 1 && <span class="reti" aria-hidden="true">…</span>}
          <button type="button" aria-current={k === pg.pag ? 'page' : undefined} aria-label={`Página ${k + 1}`} onClick={() => pg.ir(k)}>{k + 1}</button>
        </>)}
        <button type="button" aria-label="Próxima página" disabled={pg.pag === pg.total - 1} onClick={() => pg.ir(pg.pag + 1)}>›</button>
      </nav>
    </div>
  );
}

/** Seletor de arquivo em português, com o mesmo botão do resto do site. */
export function Arquivo({ aceita, multiplo, nomes, escolher, texto = 'Escolher arquivo' }: { aceita: string; multiplo?: boolean; nomes: string[]; escolher: (f: File[]) => void; texto?: string }) {
  return (
    <div class="arquivo">
      <label class="btn sec pq">{texto}
        <input type="file" accept={aceita} multiple={multiplo} onChange={(e) => { const l = [...((e.target as HTMLInputElement).files || [])]; (e.target as HTMLInputElement).value = ''; if (l.length) escolher(l); }} />
      </label>
      <span>{nomes.length ? nomes.join(', ') : 'nenhum arquivo escolhido'}</span>
    </div>
  );
}

/** Lista longa já paginada: `render` recebe só os itens da página. */
export function Paginado<T>({ lista, chave = '', nome, render }: { lista: T[]; chave?: unknown; nome: string; render: (itens: T[]) => ComponentChildren }) {
  const pg = usePaginas(lista, chave);
  return <>{render(pg.itens)}<Paginacao pg={pg} nome={nome} /></>;
}

/** "recebe rateio da central 14355 · Cooperativa" (o nome inteiro aparece ao passar o mouse). */
export function TagCentral({ p }: { p: ParCalc }) {
  if (!p.ro && !p.rr) return null;
  const primeiro = titulo((p.central || '').trim().split(/\s+/)[0] || '');
  return <span class="tag or" title={p.central ? `Central ${p.centralCod || ''} ${p.central}`.trim() : undefined}>recebe rateio da central {p.centralCod ? `${p.centralCod} · ` : ''}{primeiro}</span>;
}

/**
 * Escolha de vários supervisores (gerência e admin): atalho por gerente + caixas por supervisor.
 * Vazio = todos.
 */
export function EscolhaSupervisores({ sups, valor, mudar }: { sups: { cod: string; nome: string; ger: string }[]; valor: string[]; mudar: (v: string[]) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const fora = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('click', fora);
    return () => document.removeEventListener('click', fora);
  }, []);
  const gerentes = [...new Set(sups.map((s) => s.ger).filter(Boolean))].sort();
  const sel = new Set(valor);
  const daEquipe = (g: string) => sups.filter((s) => s.ger === g).map((s) => s.cod);
  const ehEquipe = (g: string) => { const c = daEquipe(g); return c.length > 0 && c.length === sel.size && c.every((x) => sel.has(x)); };
  const resumo = !valor.length ? 'Todos'
    : gerentes.find(ehEquipe) ? `Equipe ${titulo(gerentes.find(ehEquipe)!)}`
    : valor.length === 1 ? titulo(sups.find((s) => s.cod === valor[0])?.nome || valor[0])
    : `${valor.length} supervisores`;
  const alternar = (cod: string) => mudar(sel.has(cod) ? valor.filter((x) => x !== cod) : [...valor, cod]);
  return (
    <div class="fld-multi">
      <span>Supervisores</span>
      <details class="multi" ref={ref}>
        <summary aria-label={`Supervisores: ${resumo}`}>{resumo}</summary>
        <div class="multi-menu">
          <div class="multi-atalhos">
            <button type="button" class="mini-btn" aria-pressed={!valor.length} onClick={() => mudar([])}>Todos</button>
            {gerentes.map((g) => <button type="button" class="mini-btn" aria-pressed={ehEquipe(g)} onClick={() => mudar(daEquipe(g))}>Equipe {titulo(g)}</button>)}
          </div>
          {gerentes.concat(sups.some((s) => !s.ger) ? [''] : []).map((g) => (
            <div class="multi-grupo">
              {gerentes.length > 1 && <small>{g ? `Gerente ${titulo(g)}` : 'Sem gerente'}</small>}
              {sups.filter((s) => s.ger === g).sort((a, b) => a.nome.localeCompare(b.nome)).map((s) => (
                <label><input type="checkbox" checked={sel.has(s.cod)} onChange={() => alternar(s.cod)} />{titulo(s.nome)}</label>
              ))}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
