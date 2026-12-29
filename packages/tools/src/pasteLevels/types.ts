import type { Command, Id } from '@hestia/model';
import type { MintId } from '../clipboard.ts';

/** Opções do colar alinhado a vários níveis. `link` guarda o vínculo de andar-tipo (padrão: falso). */
export interface PasteLevelsOptions {
  link?: boolean;
  mint?: MintId;
  /** Pula a contagem de avisos (sobreposição/ambiente aberto); usado no pré-cálculo da prévia, onde só a geometria importa. */
  semAvisos?: boolean;
  /** Não cola componentes de família nem móveis (o colar de um nível os trata à parte, em `pasteAlignedCommand`). */
  semComponentes?: boolean;
}

/** Ids criados em um nível de destino, por categoria. */
export interface PasteIds {
  walls: Id[];
  openings: Id[];
  floors: Id[];
  slabs: Id[];
  ceilings: Id[];
  roofs: Id[];
  stairs: Id[];
  ramps: Id[];
  rooms: Id[];
  generics: Id[];
  cad: Id[];
  columns: Id[];
  beams: Id[];
  footings: Id[];
  piles: Id[];
  /** Guarda-corpos colados (fora do vínculo de andar-tipo, decisão 0055 §11). */
  railings: Id[];
  /** Brises colados. */
  brises: Id[];
  /** Massas coladas (também fora do vínculo de andar-tipo: cada uma é um volume próprio). */
  masses: Id[];
  /** Instâncias de componente coladas neste nível (fora do vínculo de andar-tipo: cada uma é uma cópia própria). */
  components: Id[];
  /**
   * Terreno, regiões e lotes colados. Ficam FORA da ordem canônica e do vínculo de andar-tipo: o terreno tem cotas
   * absolutas e é um só para todos os níveis, então só o colar de UM nível o leva; o lote é 2D e vai a qualquer nível.
   */
  terrains: Id[];
  terrainRegions: Id[];
  lots: Id[];
  /** Vegetação colada (0.3.0). */
  plantas: Id[];
  espalhamentos: Id[];
  trepadeiras: Id[];
}

/**
 * Aviso do colar, agregado por nível. `roof-unlinked` é a extensão do W1 para a parede que tinha o topo
 * anexado a um telhado fora do buffer: o vínculo é limpo e o telhado não vem junto.
 */
export type PasteWarningKind =
  | 'overlap'
  | 'opening-dropped'
  | 'too-tall'
  | 'top-overflow'
  | 'room-open'
  | 'ceiling-unlinked'
  | 'roof-unlinked';

export interface PasteWarning {
  levelId: Id;
  kind: PasteWarningKind;
  count: number;
}

/** Resultado do colar: um único batch e os ids por nível. */
export interface PasteLevelsResult {
  command: Command;
  byLevel: Record<Id, PasteIds>;
  warnings: PasteWarning[];
  /** Instâncias de família coladas, por nível de destino (só quando o buffer as traz). */
  componentIds?: Record<Id, Id[]>;
  /** Móveis importados colados, por nível de destino. */
  furnitureIds?: Record<Id, Id[]>;
}
