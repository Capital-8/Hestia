import { type ResolvedUnits } from '../units.ts';
import type { UsoAmbiente } from './tipos.ts';

/*
 * Entrada e saída da nota arquitetônica (`notaArquitetonica.ts`). Geometria: cada ambiente é uma união de retângulos
 * ortogonais medidos pelo EIXO das paredes.
 */

export interface RetNota {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface AmbienteNota {
  readonly id: string;
  readonly nome: string;
  readonly uso: UsoAmbiente;
  readonly pavimento: number;
  readonly rets: readonly RetNota[];
  readonly suite?: boolean;
}

export interface LigacaoNota {
  readonly a: string;
  /** Id do outro ambiente, ou `exterior`. */
  readonly b: string;
  readonly tipo: 'porta' | 'vao' | 'aberta' | 'escada';
}

export interface JanelaNota {
  readonly ambienteId: string;
  /** Área do vão que ilumina (m²). */ // units-ok: comentário do código, não é texto de interface
  readonly area: number;
}

/** O que o cliente pediu; ausente = não se cobra. */
export interface PedidoNota {
  readonly quartos?: number;
  readonly suites?: number;
  readonly banheiros?: number;
  readonly garagem?: number;
  readonly varanda?: boolean;
  readonly closet?: boolean;
  readonly escritorio?: boolean;
  readonly lavabo?: boolean;
  readonly lavanderia?: boolean;
}

export interface ModeloNota {
  /** Unidades dos textos dos achados; ausente = padrão do programa. */
  unidades?: ResolvedUnits;
  readonly ambientes: readonly AmbienteNota[];
  readonly ligacoes: readonly LigacaoNota[];
  readonly janelas: readonly JanelaNota[];
  /** Área ocupada por escadas em cada pavimento (não conta como corredor). */
  readonly escadas?: readonly { readonly pavimento: number; readonly ret: RetNota }[];
  readonly pedido?: PedidoNota;
  /** Pilares de cada pavimento, para apontar os que ficam soltos no meio de um ambiente. */
  readonly pilares?: readonly { readonly pavimento: number; readonly x: number; readonly y: number }[];
  /** `true` quando os retângulos já são as medidas úteis (face interna), sem descontar paredes. */
  readonly medidasUteis?: boolean;
}

export type ItemNota = 'proporcao' | 'circulacao' | 'setorizacao' | 'mobiliario' | 'luz' | 'implantacao' | 'programa';

export interface AchadoNota {
  readonly item: ItemNota | 'eliminatorio';
  readonly texto: string;
  readonly ambienteIds: readonly string[];
}

export interface NotaArquitetonica {
  /** 0 a 10. Defeito eliminatório limita a 4; defeito que reprova, a `TETO_REPROVADO`; sem construção é 0. */
  readonly nota: number;
  /** A mesma média sem o teto de reprovação: o gerador compara com ela plantas que reprovam no mesmo ponto. */
  readonly semTeto?: number;
  /** Há um defeito que reprova, mesmo quando a média já fica abaixo do teto. */
  readonly reprovado?: boolean;
  readonly itens: Readonly<Record<ItemNota, number>>;
  readonly medidas: {
    readonly ambientes: number;
    readonly areaInterna: number;
    readonly areaCirculacao: number;
    readonly percentualCirculacao: number;
    readonly maiorCorredor: number;
    readonly piorProporcao: number;
    readonly ambientesAlongados: number;
    readonly moveisNaoCabem: number;
    readonly semJanela: number;
  };
  readonly achados: readonly AchadoNota[];
}
