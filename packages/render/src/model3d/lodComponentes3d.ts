import type { Familia } from '@hestia/model';

/*
 * LOD das famílias MEP (elétricas, hidrossanitárias, HVAC, preventivo e quadros): cada família com mais de ~400 triângulos
 * por instância ganha uma versão simples (caixa/cilindro com a mesma caixa envolvente e a cor principal), usada quando há
 * mais de N instâncias iguais visíveis ou quando a peça ocupa poucos pixels. No zoom (peça grande na tela), na seleção e
 * no render a malha detalhada continua valendo; arquitetura, marcenaria e mobiliário ficam fora do LOD simples.
 */

/** Acima deste número de triângulos por instância a família participa do LOD simples. */
export const TRIANGULOS_MINIMOS_LOD = 400;
/** Acima deste número de instâncias iguais visíveis a versão simples substitui a detalhada. */
export const INSTANCIAS_LIMITE_LOD = 16;
/** Até esta projeção (maior lado da caixa em px) a peça é pequena demais para o detalhe aparecer. */
export const PIXELS_PEQUENOS_LOD = 24;
/** A partir desta projeção (px) a peça está em zoom: volta sempre a malha detalhada. */
export const PIXELS_DETALHE_LOD = 96;

const CATEGORIAS_MEP = new Set([
  'dispositivo_eletrico',
  'luminaria',
  'eletroduto',
  'loucas',
  'reservatorio',
  'conexao_tubo',
  'terminal_ar',
  'equipamento',
]);
const DISCIPLINAS_MEP = new Set(['eletrico', 'hidrossanitario', 'hvac', 'preventivo']);

/**
 * Família MEP (elétrica, hidrossanitária, HVAC, preventivo ou quadro) ou com fonte de luz (`familia.luz`, cuja versão simples
 * preserva o difusor); arquitetura/marcenaria/mobiliário retornam false. Curvas e joelhos de eletroduto/eletrocalha
 * nunca viram caixa no LOD: o proxy de caixa destruiria a forma curva.
 */
export function familiaElegivelLod(familia: Pick<Familia, 'categoria' | 'disciplina' | 'nome' | 'luz'> | undefined, familyId: string): boolean {
  if (familyId.startsWith('fam_inc_') || familyId.startsWith('fam_quadro')) return true;
  if (/curva|joelho/i.test(familyId) || (familia?.nome !== undefined && /curva|joelho/i.test(familia.nome))) return false;
  if (!familia) return false;
  if (familia.luz !== undefined) return true;
  return (familia.disciplina !== undefined && DISCIPLINAS_MEP.has(familia.disciplina)) || CATEGORIAS_MEP.has(familia.categoria);
}

/** Maior lado da caixa (m) projetado em pixels na tela, pela distância à câmera e pelo campo de visão vertical. */
export function pixelsDoTamanho(tamanhoM: number, distanciaM: number, fovGraus: number, alturaTelaPx: number): number {
  if (!(tamanhoM > 0) || !(distanciaM > 0) || !(alturaTelaPx > 0)) return 0;
  const meioFov = (Math.max(1, Math.min(179, fovGraus)) * Math.PI) / 360;
  return (tamanhoM / (2 * distanciaM * Math.tan(meioFov))) * alturaTelaPx;
}

export interface DecisaoLod {
  /** Triângulos da malha detalhada por instância. */
  triangulos: number;
  /** Instâncias iguais visíveis no nível. */
  instanciasVisiveis: number;
  /** Projeção do maior lado da caixa, em pixels. */
  pixels: number;
  /** A instância está selecionada (ou destacada): detalhe sempre. */
  selecionada?: boolean;
  /** Detalhe forçado pela cena (render final, exportação de prancha, zoom). */
  forcarDetalhe?: boolean;
  elegivel?: boolean;
}

/** Decide se a instância sai na versão simples. Zoom (>= 96 px) e seleção pedem sempre a detalhada. */
export function usarLodSimples(d: DecisaoLod): boolean {
  if (d.forcarDetalhe || d.selecionada) return false;
  if (d.elegivel === false) return false;
  if (!(d.triangulos > TRIANGULOS_MINIMOS_LOD)) return false;
  if (d.pixels >= PIXELS_DETALHE_LOD) return false;
  return d.pixels <= PIXELS_PEQUENOS_LOD || d.instanciasVisiveis > INSTANCIAS_LIMITE_LOD;
}

/** Assinatura curta e determinística de um conjunto de ids simples (para a chave do cache de malhas do nível). */
export function assinaturaLod(simples: ReadonlySet<string>): string {
  if (simples.size === 0) return '0';
  const ids = [...simples].sort();
  let h = 0x811c9dc5;
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${ids.length}:${h.toString(36)}`;
}
