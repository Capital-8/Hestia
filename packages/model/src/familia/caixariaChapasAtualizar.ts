import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { Familia, Peca } from './tipos.ts';

/**
 * Chame depois de trocar o valor de um parâmetro (padrão ou de um tipo): se ele é o material de alguma peça gerada da
 * caixaria, compila de novo, porque a chapa de produção depende de o material ser de chapa (porta que vira vidro sai do
 * plano). Outro parâmetro, ou família sem caixaria, não muda nada.
 */
export function atualizarChapasDoMaterial(f: Familia, parametroId: string): void {
  if (f.caixaria === undefined || f.parametros.find((p) => p.id === parametroId)?.tipo !== 'material') return;
  const desvinculadas = f.caixaria.pecasDesvinculadas ?? [];
  const usa = (p: Peca): boolean => p.id.startsWith('cx_') && !desvinculadas.includes(p.id) && (p.aparencia ?? p.material) === parametroId;
  if (f.pecas.some(usa)) sincronizarCaixaria(f);
}
