/** Conferência do móvel contra a foto e contra a própria geometria: o que se olha e o que sai. */

import type { V3 } from '../linear.ts';
import type { Triangulos } from '../malha3d.ts';

/** Um corpo já resolvido, em mm no quadro do móvel. */
export interface CorpoVisto {
  id: string;
  malha: Triangulos;
  material: string | null;
  /** Cor do catálogo, quando se sabe. */
  cor?: [number, number, number];
  /** Vidro reflete o entorno: a cor dele na foto não se compara. */
  vidro?: boolean;
  /** 'malha' = gerado pelos contornos; 'varredura' = friso, vivo, tubo. */
  forma: string;
  /** Friso: caminho em mm e diâmetro. */
  friso?: { pontos: V3[]; diametro: number; fechado: boolean };
}

export interface Defeito {
  tipo: string;
  /** 0 a 1: ordena a lista. */
  gravidade: number;
  corpo?: string;
  onde: string;
  /** O erro medido, com unidade. */
  medida: string;
  sugestao: string;
  /** Só no defeito de cor: a foto é mais clara que o modelo. */
  maisClara?: boolean;
}

export const caixaDe = (pontos: readonly V3[]): { min: V3; max: V3 } => ({
  min: [0, 1, 2].map((d) => pontos.reduce((m, p) => Math.min(m, p[d]!), Infinity)) as V3,
  max: [0, 1, 2].map((d) => pontos.reduce((m, p) => Math.max(m, p[d]!), -Infinity)) as V3,
});
