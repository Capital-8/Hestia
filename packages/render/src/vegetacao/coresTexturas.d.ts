import type { EspecieVegetacao } from './catalogoTipos.ts';
import type { SlotVegetacao } from './geradorBase.ts';
/**
 * Cor média dos mapas de cor das texturas de vegetação empacotadas no app (`/texturas-vegetacao/`). Serve de cor de
 * reserva enquanto o mapa não carrega (vista 3D de trabalho) e de fator de cor no contrato de cena enquanto a textura
 * não é materializada; com o mapa carregado, a imagem é que dá a cor (o fator fica branco).
 */
export declare const CORES_DAS_TEXTURAS_VEGETACAO: Readonly<Record<string, string>>;
/** Cor de reserva de uma textura de vegetação; sem textura conhecida, usa a cor dada. */
export declare function corDaTextura(uri: string | undefined, fallback: string): string;
/** Textura de cor de um slot da espécie (fruto, vaso e substrato são cores lisas). */
export declare function texturaDoSlot(sp: EspecieVegetacao, slot: SlotVegetacao): string | undefined;
/** Cor de reserva de cada parte da planta, alinhada à textura correspondente. */
export declare function corDoSlot(sp: EspecieVegetacao, slot: SlotVegetacao): string;
