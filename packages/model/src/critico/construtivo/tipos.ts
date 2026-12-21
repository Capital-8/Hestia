import type { Id } from '../../types.ts';

/** Resultado de uma checagem construtiva (mesmo formato do script da vitrine). */
export interface ChecagemConstrutiva {
  checagem: string;
  ok: boolean;
  evidencia: string;
}

/** Gravidade usada pelas regras construtivas: as estruturais são graves; as demais ficam como observação. */
export type NivelConstrutivo = 'grave' | 'observacao';

/** Achado construtivo estruturado, levado pela planta analisável até as regras do crítico. */
export interface AchadoConstrutivo {
  regraId: string;
  nivel: NivelConstrutivo;
  pavimentoNome?: string;
  evidencia: string;
  elementoIds?: Id[];
}

/** Resultado das checagens construtivas de um projeto. */
export interface ResultadoConstrutivo {
  checagens: ChecagemConstrutiva[];
  areas: Record<string, number>;
  /** Achados estruturados (só as checagens que falharam), quando o produtor os classifica. */
  achados?: AchadoConstrutivo[];
}
