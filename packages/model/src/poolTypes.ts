import type { Vec2 } from '@hestia/geom';
import type { Id } from './types.ts';

/**
 * Piscina (decisão do dono, 13/12): elemento de arquitetura com tipos duplicáveis.
 *
 * A forma pronta é paramétrica (`shape` + `params`); o contorno livre guarda o polígono já amostrado em `boundary`,
 * como o perímetro de laje. Todos os campos novos são opcionais nos arquivos antigos e nenhum deles muda
 * `SCHEMA_VERSION`: um projeto sem piscina abre e desenha exatamente como antes.
 */

/** Forma pronta da piscina. `free` usa o contorno de linhas e arcos gravado em `boundary`. */
export type PoolShape = 'rect' | 'lshape' | 'oval' | 'circle' | 'free';

/** Elemento interno acrescentável (degraus, prainha, banco submerso e fundo inclinado). */
export type PoolInternalKind = 'steps' | 'beach' | 'bench' | 'slope';

/** Ponto de ligação MEP opcional da piscina (skimmer, retorno, dreno de fundo e iluminação). */
export type PoolMepKind = 'skimmer' | 'return' | 'drain' | 'light';

export interface PoolType {
  id: Id;
  name: string;
  code: string;
  description: string;
  /** Profundidade padrão da água, do nível d'água ao fundo (m). */
  depth: number;
  /** Espessura da caixa (paredes e fundo), m. */
  boxThickness: number;
  /** Revestimento do fundo (material do projeto). */
  floorMaterialId: Id;
  /** Revestimento das paredes (material do projeto). */
  wallMaterialId: Id;
  /** Material da borda. */
  edgeMaterialId: Id;
  /** Largura da borda (m). */
  edgeWidth: number;
  /** Altura da água abaixo da borda (m). */
  waterDrop: number;
  /** Material padrão da superfície da água (ausente = `mat_agua`). */
  waterMaterialId?: Id;
  /** Largura e comprimento sugeridos pela ferramenta (m). */
  defaultWidth: number;
  defaultLength: number;
  /** Elementos internos que nascem com uma piscina nova deste tipo. */
  defaultInternals?: PoolInternal[];
  /** Custo informativo na moeda do projeto. */
  cost: number;
}

/** Parâmetros de desenho da forma pronta. Ausentes valem o padrão do tipo e a largura/comprimento da própria piscina. */
export interface PoolShapeParams {
  /** Largura no eixo x local (m). */
  width: number;
  /** Comprimento no eixo y local (m). */
  length: number;
  /** Espessura dos braços do L (m). Nos outros formatos é ignorada. */
  legWidth: number;
  /** Raio do círculo (m). */
  radius: number;
  /** Raios da oval (m). */
  rx: number;
  ry: number;
  /** Rotação anti-horária em torno do centro (rad). */
  rotation: number;
  /** Centro da forma pronta, em coordenadas de mundo. */
  center: Vec2;
}

export interface PoolInternal {
  id: Id;
  kind: PoolInternalKind;
  /** Largura ao longo da borda (m); padrão do tipo quando ausente. */
  width?: number;
  /** Comprimento para dentro da piscina (m); degraus usam como profundidade do piso e prainha como avanço. */
  length?: number;
  /** Altura do degrau/banco (m) ou profundidade do lado raso do fundo inclinado (m). */
  depth?: number;
  /** Fundo inclinado: profundidade do lado fundo (m). */
  deepDepth?: number;
  /** Quantidade de degraus (só `steps`). */
  steps?: number;
  /** Lado da piscina em que o elemento encosta (só informativo no desenho). */
  side?: 'left' | 'right' | 'near' | 'far';
}

export interface PoolMepPoint {
  id: string;
  kind: PoolMepKind;
  /** Posição no plano, em coordenadas de mundo (m). */
  at: Vec2;
  /** Cota absoluta do ponto (m). */
  z: number;
  /** Sistema MEP do projeto a que o ponto pertence; ausente = hidráulico padrão. */
  sistemaId?: Id;
}

export interface Pool {
  id: Id;
  kind: 'pool';
  levelId: Id;
  typeId: Id;
  shape: PoolShape;
  /** Parâmetros da forma pronta; ausentes valem o padrão do tipo. Ignorados em `free`. */
  params?: Partial<PoolShapeParams>;
  /** Contorno livre (linhas e arcos já amostrados), no sentido anti-horário. Ausente nas formas prontas. */
  boundary?: Vec2[];
  /** Furos no contorno livre (ilhas internas). Ausente = nenhum. */
  holes?: Vec2[][];
  /** Elementos internos acrescentados pelo usuário. Ausente = os do tipo (a ferramenta grava os padrões). */
  internals?: PoolInternal[];
  /** Pontos de ligação MEP; ausente = os pontos padrão derivados da forma. */
  mepPoints?: PoolMepPoint[];
  /** Recortar o terreno/laje sob a piscina. Ausente = sim. */
  cutHost?: boolean;
  mark: string;
  comments: string;
  order: number;
}

/** Limites de sanidade dos campos da piscina (m). */
export const POOL_LIMITS = {
  minDim: 0.3,
  maxDim: 50,
  minDepth: 0.2,
  maxDepth: 5,
  maxInternals: 32,
} as const;
