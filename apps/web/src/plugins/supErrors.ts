/** Aviso global de falha de suplemento (toast do kit) com o motivo completo; a barra de estado fica com a frase curta. */
export interface SupErrorNotice {
  id: number;
  pluginName: string;
  detail: string;
}

let atual: SupErrorNotice | null = null;
let seq = 0;
const ouvintes = new Set<() => void>();

function notificar(): void {
  for (const cb of [...ouvintes]) {
    try { cb(); } catch { /* um assinante com defeito não derruba os demais */ }
  }
}

export function mostrarErroSuplemento(pluginName: string, detail: string): void {
  atual = { id: ++seq, pluginName, detail };
  notificar();
}

export function fecharErroSuplemento(id?: number): void {
  if (!atual) return;
  if (id !== undefined && atual.id !== id) return;
  atual = null;
  notificar();
}

export function subscribeErroSuplemento(cb: () => void): () => void {
  ouvintes.add(cb);
  return () => { ouvintes.delete(cb); };
}

export function erroSuplementoAtual(): SupErrorNotice | null {
  return atual;
}
