// Componentes pequenos reaproveitados nas telas.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { corPct, pf } from './util.ts';

export const Pill = ({ p }: { p: number }) => (
  <span class="pill" style={{ background: `color-mix(in srgb,${corPct(p)} 14%,transparent)`, color: corPct(p) }}>{pf(p)}</span>
);
export const Mini = ({ p }: { p: number }) => (
  <span class="mini"><i style={{ width: `${Math.min(p, 120) / 1.2}%`, background: corPct(p) }} /></span>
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

export const Carregando = ({ texto = 'Carregando…' }: { texto?: string }) => (
  <div class="carregando"><div style={{ width: 'min(320px,80vw)' }}><p style={{ textAlign: 'center' }}>{texto}</p><div class="progresso"><i /></div></div></div>
);
