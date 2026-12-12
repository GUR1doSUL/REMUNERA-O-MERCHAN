// Lê as planilhas fora da tela principal, para o site não travar com arquivos grandes.
import { lerCentraisBaseAntiga, lerObjetivo, lerRoteiro, lerVendas } from '../shared/leitor/bases.ts';

type Msg =
  | { tipo: 'roteiro'; arquivo: File; gerente: string }
  | { tipo: 'vendas'; arquivo: File; manter: string[] }
  | { tipo: 'objetivo'; arquivo: File; manter: string[]; mes: string }
  | { tipo: 'centrais'; arquivo: File };

self.onmessage = async (ev: MessageEvent<Msg>) => {
  const m = ev.data;
  const prog = (lidos: number) => (self as unknown as Worker).postMessage({ progresso: lidos });
  try {
    let r: unknown;
    if (m.tipo === 'roteiro') r = await lerRoteiro(m.arquivo, m.gerente, prog);
    else if (m.tipo === 'vendas') r = await lerVendas(m.arquivo, new Set(m.manter), prog);
    else if (m.tipo === 'objetivo') r = await lerObjetivo(m.arquivo, new Set(m.manter), m.mes, prog);
    else r = await lerCentraisBaseAntiga(m.arquivo, prog);
    (self as unknown as Worker).postMessage({ ok: r });
  } catch (e) {
    (self as unknown as Worker).postMessage({ erro: e instanceof Error ? e.message : String(e) });
  }
};
