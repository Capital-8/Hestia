/*
 * Tipos e constantes do interior configurável do quadro de distribuição (ficha elet-quadro-trilhos): trilhos livres,
 * posições de módulos, barramentos pente, barramentos de neutro/terra/fase e ligações internas. Tudo é dado aditivo da
 * instância (`Component`), opcional: quadros antigos continuam válidos e recebem os trilhos padrão na leitura.
 * Medidas em milímetros, valores típicos de mercado (conferir), sem marcas nem nomes de normas.
 */

/** Tipos de trilho: perfil DIN 35 mm padrão, DIN alto e barra de montagem lisa. */
export const TIPOS_TRILHO_QUADRO = ['din35', 'din35alto', 'barraLisa'] as const;
export type TipoTrilhoQuadro = (typeof TIPOS_TRILHO_QUADRO)[number];

/** Altura frontal de cada perfil de trilho, em mm (CONFERIR: valor típico de mercado). */
export const ALTURA_TRILHO_POR_TIPO_MM: Readonly<Record<TipoTrilhoQuadro, number>> = {
  din35: 35,
  din35alto: 55,
  barraLisa: 16,
};

/** Trilho configurável da instância do quadro. `z` é a cota do eixo a partir do fundo da caixa. */
export interface TrilhoQuadro {
  id: string;
  /** Posição vertical do eixo do trilho a partir do fundo da caixa, em mm. */
  z: number;
  /** Recuo da borda interna esquerda da caixa até o início do trecho útil, em mm. */
  recuoEsquerdo: number;
  /** Recuo da borda interna direita da caixa até o fim do trecho útil, em mm. */
  recuoDireito: number;
  /** Comprimento útil em módulos DIN (1 a 54); cada módulo tem 18 mm. */
  comprimentoModulos: number;
  tipo: TipoTrilhoQuadro;
  rotulo: string;
}

/** Barramento pente de um trilho: início (0-based, em módulos) e comprimento em módulos. */
export interface PenteQuadro {
  trilho: number;
  inicio: number;
  comprimento: number;
}

export const FUNCOES_BARRAMENTO_QUADRO = ['neutro', 'terra', 'fase'] as const;
export type FuncaoBarramentoQuadro = (typeof FUNCOES_BARRAMENTO_QUADRO)[number];

export const MONTAGENS_BARRAMENTO_QUADRO = ['trilho', 'fundo', 'lateral'] as const;
export type MontagemBarramentoQuadro = (typeof MONTAGENS_BARRAMENTO_QUADRO)[number];

export const TERMINAIS_BARRAMENTO_MIN = 4;
export const TERMINAIS_BARRAMENTO_MAX = 24;
/** Passo entre terminais do barramento, em mm (CONFERIR: valor típico de mercado entre 10 e 12 mm). */
export const PASSO_TERMINAL_BARRAMENTO_MM = 12;
/** Altura e profundidade padrão da barra, em mm (CONFERIR: valores típicos de mercado). */
export const ALTURA_BARRAMENTO_PADRAO_MM = 14;
export const PROFUNDIDADE_BARRAMENTO_PADRAO_MM = 10;

/** Barramento de neutro, terra ou fase, objeto próprio da instância do quadro. */
export interface BarramentoQuadro {
  id: string;
  funcao: FuncaoBarramentoQuadro;
  /** Número de terminais de derivação (4 a 24). */
  terminais: number;
  montagem: MontagemBarramentoQuadro;
  /** Montagem clipada no trilho: número do trilho (1-based) e slot inicial (0-based, em módulos). */
  trilho?: number;
  slot?: number;
  /** Montagem fixa no fundo: posição x/z em mm (canto/centro da barra conforme rotação) e rotação 0/90. */
  xMm?: number;
  zMm?: number;
  rotacao?: 0 | 90;
  /** Montagem fixa na lateral: lado da caixa e cota vertical z em mm. */
  lado?: 'esquerda' | 'direita';
  /** Altura e profundidade da barra, em mm; ausentes = padrões. */
  alturaMm?: number;
  profundidadeMm?: number;
  /** Para barramentos de neutro a jusante de um DR: id do módulo DR que alimenta o barramento. */
  origemDrId?: string;
  rotulo?: string;
}

export const TIPOS_CONDUTOR_QUADRO = ['fase', 'neutro', 'terra'] as const;
export type TipoCondutorQuadro = (typeof TIPOS_CONDUTOR_QUADRO)[number];

/** Ligação interna (fiação do quadro) entre dois pontos nomeados. */
export interface LigacaoInternaQuadro {
  id: string;
  /** Id de ponto nomeado de origem (borne de módulo, terminal de barramento, entrada etc.). */
  origem: string;
  /** Id de ponto nomeado de destino. */
  destino: string;
  /** Função do condutor: fase, neutro ou terra. */
  tipo: TipoCondutorQuadro;
  /** Seção do condutor, em mm². */
  secaoMm2: number;
}

/** Cores configuráveis dos condutores por função (chaves do catálogo de cores do quadro). */
export const CORES_CONDUTOR_QUADRO = ['vermelho', 'azul', 'verde', 'amarelo', 'verdeAmarelo', 'preto', 'branco', 'marrom', 'cinza'] as const;
export type CorCondutorQuadro = (typeof CORES_CONDUTOR_QUADRO)[number];

export interface CoresLigacoesQuadro {
  fase?: CorCondutorQuadro;
  neutro?: CorCondutorQuadro;
  terra?: CorCondutorQuadro;
}

/** Espessura da margem interna considerada para caber trilhos/barramentos na caixa, em mm (CONFERIR). */
export const MARGEM_CAIXA_QUADRO_MM = 4;
/** Distância mínima entre eixos de trilhos, em mm (CONFERIR: referência típica 100 a 150 mm). */
export const ESPACAMENTO_MIN_TRILHOS_QUADRO_MM = 100;
/** Distância típica máxima de referência entre eixos, em mm (informativa). */
export const ESPACAMENTO_TIPICO_TRILHOS_QUADRO_MM = 150;
/** Limite de condutores por terminal antes do aviso, em unidades. */
export const LIMITE_CONDUTORES_TERMINAL = 2;
/** Raio mínimo da curva do condutor, em mm (CONFERIR). */
export const RAIO_MIN_CURVA_CONDUTOR_MM = 4;
