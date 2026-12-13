// Utilidades do site: chamadas à API, compressão e formatação.

export class ErroApi extends Error {
  constructor(msg: string, public status: number) { super(msg); }
}

export async function api<T = any>(caminho: string, op: RequestInit & { corpo?: unknown } = {}): Promise<T> {
  const init: RequestInit = { ...op, credentials: 'same-origin' };
  if (op.corpo !== undefined) {
    init.method = init.method || 'POST';
    init.headers = { 'content-type': 'application/json', ...(op.headers || {}) };
    init.body = JSON.stringify(op.corpo);
  }
  const r = await fetch('/api' + caminho, init);
  if (!r.ok) {
    let msg = 'Algo deu errado. Tente de novo.';
    try { msg = ((await r.json()) as { erro?: string }).erro || msg; } catch { /* sem corpo */ }
    if (r.status === 401 && caminho !== '/entrar') window.dispatchEvent(new Event('sessao-expirada'));
    throw new ErroApi(msg, r.status);
  }
  return r.json();
}

/** Busca um JSON com ETag guardado em memória (economiza transferência quando nada mudou). */
const cacheEtag = new Map<string, { etag: string; dados: unknown }>();
/** Esquece os painéis guardados (ao entrar ou sair: outro usuário vê outros dados). */
export const limparCache = () => cacheEtag.clear();
export async function apiCache<T>(caminho: string): Promise<T> {
  const c = cacheEtag.get(caminho);
  const r = await fetch('/api' + caminho, { credentials: 'same-origin', cache: 'no-store', headers: c ? { 'if-none-match': c.etag } : {} });
  if (r.status === 304 && c) return c.dados as T;
  if (!r.ok) {
    let msg = 'Algo deu errado. Tente de novo.';
    try { msg = ((await r.json()) as { erro?: string }).erro || msg; } catch { /* */ }
    if (r.status === 401) window.dispatchEvent(new Event('sessao-expirada'));
    throw new ErroApi(msg, r.status);
  }
  const dados = await r.json();
  const etag = r.headers.get('etag');
  if (etag) cacheEtag.set(caminho, { etag, dados });
  return dados as T;
}

export async function gzipJson(v: unknown): Promise<Blob> {
  const s = new Blob([JSON.stringify(v)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(s).blob();
}

// ---------- formatação ----------
export const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
export const brlCurto = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6) return 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi';
  if (a >= 1e4) return 'R$ ' + (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
  return brl(v);
};
export const pct = (r: number, o: number) => (o ? (r / o) * 100 : 0);
export const pf = (p: number) => p.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
/** Cor do texto do atingimento (com contraste para ler). */
export const corPct = (p: number) => (p >= 100 ? 'var(--ok)' : p >= 85 ? 'var(--mid)' : 'var(--bad)');
/** Cor de preenchimento das barras: verde, amarelo e vermelho mais limpos, sem competir com o laranja da marca. */
export const corBarra = (p: number) => (p >= 100 ? 'var(--ok-b)' : p >= 85 ? 'var(--mid-b)' : 'var(--bad-b)');
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (m: string) => (m ? `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '');
export const dataBr = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + (iso.length > 10 ? ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
};
export const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());

export function baixar(nome: string, blob: Blob) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
