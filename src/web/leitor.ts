// Chama o leitor de planilhas num Web Worker.
export function lerNoWorker<T>(msg: Record<string, unknown>, onProgresso?: (linhas: number) => void): Promise<T> {
  return new Promise((ok, falha) => {
    const w = new Worker(new URL('./leitor.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev) => {
      const d = ev.data;
      if ('progresso' in d) { onProgresso?.(d.progresso); return; }
      w.terminate();
      if ('erro' in d) falha(new Error(d.erro)); else ok(d.ok as T);
    };
    w.onerror = (e) => { w.terminate(); falha(new Error(e.message || 'Não consegui ler o arquivo.')); };
    w.postMessage(msg);
  });
}
