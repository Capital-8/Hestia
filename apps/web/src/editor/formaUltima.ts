import { safeGet, safeSet } from './storage.ts';

/**
 * Última forma usada em cada ferramenta de escada/rampa (reta, L, U, livre...). Fica no navegador, como a faixa recolhida:
 * quem prefere a reta não precisa trocar a cada vez. Sem escolha guardada (ou valor inválido), vale o padrão do pacote.
 */
export type FerramentaForma = 'stairRun' | 'ramp';

const CHAVE: Record<FerramentaForma, string> = {
  stairRun: 'hestia.stairRun.shape',
  ramp: 'hestia.ramp.shape',
};

/** Forma guardada da ferramenta, se for uma das válidas; senão, o padrão. */
export function lerFormaUltima<T extends string>(ferramenta: FerramentaForma, validas: readonly T[], padrao: T): T {
  const raw = safeGet(CHAVE[ferramenta]);
  return raw !== null && (validas as readonly string[]).includes(raw) ? (raw as T) : padrao;
}

/** Guarda a forma escolhida na barra ou no painel de propriedades. */
export function gravarFormaUltima(ferramenta: FerramentaForma, forma: string): void {
  safeSet(CHAVE[ferramenta], forma);
}
