/*
 * Tipos e constantes do interior configurável do quadro de distribuição (fichas elet-quadro-trilhos e
 * elet-quadro-trilhos2): trilhos livres, posições de módulos, barramentos pente, barramentos de neutro/terra/fases/
 * ponte/outro e ligações internas. Tudo é dado aditivo da instância (`Component`), opcional: quadros antigos
 * continuam válidos e recebem os padrões distribuídos na leitura.
 * Medidas em milímetros, valores típicos de mercado (conferir), sem marcas nem nomes de normas.
 */
import { passoMinimoEntreFileiras } from './quadroCapacidade.ts';

/** Tipos de trilho: perfil DIN 35 mm padrão, DIN alto e barra de montagem lisa. */
export const TIPOS_TRILHO_QUADRO = ['din35', 'din35alto', 'barraLisa'] as const;
export type TipoTrilhoQuadro = (typeof TIPOS_TRILHO_QUADRO)[number];

/** Altura frontal de cada perfil de trilho, em mm (CONFERIR: valor típico de mercado). */
export const ALTURA_TRILHO_POR_TIPO_MM: Readonly<Record<TipoTrilhoQuadro, number>> = {
  din35: 35,
  din35alto: 55,
  barraLisa: 16,
};

/** Trilho configurável da instância do quadro. `z` é a altura do eixo a partir da base do espelho, em mm. */
export interface TrilhoQuadro {
  id: string;
  /** Altura (mm a partir da base do espelho) do eixo do trilho. */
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

/**
 * Tipos de barramento: neutro (N), terra (PE), fases R/S/T (com a variante legada `fase`), ponte/equipotencial e
 * genérico `outro` (nome e cor editáveis). A ordem mantém os três valores antigos no começo.
 */
export const FUNCOES_BARRAMENTO_QUADRO = ['neutro', 'terra', 'fase', 'faseR', 'faseS', 'faseT', 'ponte', 'equipotencial', 'outro'] as const;
export type FuncaoBarramentoQuadro = (typeof FUNCOES_BARRAMENTO_QUADRO)[number];
/** Tipos oferecidos no painel: neutro, terra, fases R/S/T, ponte/equipotencial e genérico 'outro'. */
export const TIPOS_BARRAMENTO_QUADRO = ['neutro', 'terra', 'faseR', 'faseS', 'faseT', 'ponte', 'outro'] as const;
export type TipoBarramentoQuadro = (typeof TIPOS_BARRAMENTO_QUADRO)[number];

export const MONTAGENS_BARRAMENTO_QUADRO = ['trilho', 'fundo', 'lateral'] as const;
export type MontagemBarramentoQuadro = (typeof MONTAGENS_BARRAMENTO_QUADRO)[number];

/** Posição do barramento por lado da caixa: topo/base (horizontal), laterais (vertical) ou livre (x/z em mm). */
export const LADOS_BARRAMENTO_QUADRO = ['topo', 'base', 'esquerda', 'direita', 'livre'] as const;
export type LadoBarramentoQuadro = (typeof LADOS_BARRAMENTO_QUADRO)[number];

export const TERMINAIS_BARRAMENTO_MIN = 4;
export const TERMINAIS_BARRAMENTO_MAX = 36;
/** Passo entre terminais do barramento, em mm (CONFERIR: valor típico de mercado entre 10 e 12 mm). */
export const PASSO_TERMINAL_BARRAMENTO_MM = 12;
/** Altura e profundidade padrão da barra, em mm (CONFERIR: valores típicos de mercado). */
export const ALTURA_BARRAMENTO_PADRAO_MM = 14;
/** Rótulo gravado nas barras de fase que a janela cria sozinha. */
export const ROTULO_DISTRIBUICAO = 'Distribuição';
export const PROFUNDIDADE_BARRAMENTO_PADRAO_MM = 10;
/** Orientação da barra; nas laterais/topo/base é automática pelo lado. */
export const ORIENTACOES_BARRAMENTO_QUADRO = ['horizontal', 'vertical'] as const;
export type OrientacaoBarramentoQuadro = (typeof ORIENTACOES_BARRAMENTO_QUADRO)[number];
/** Distância padrão da borda/espeho para o barramento fixo por lado, em mm (CONFERIR). */
export const DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM = 12;
/** Distância padrão dos barramentos novos à base do espelho, em mm (CONFERIR). */
export const DISTANCIA_BASE_BARRAMENTO_QUADRO_MM = 20;
/** Margem padrão à borda da caixa para barramento posicionado por lado, em mm (CONFERIR). */
export const MARGEM_PADRAO_BARRAMENTO_MM = 8;
/** Distância padrão do espelho/fundo ao barramento, em mm (CONFERIR). */
export const DISTANCIA_ESPELHO_BARRAMENTO_PADRAO_MM = 8;
/** Cor de barramento genérico (`outro`) escolhida no catálogo único (chave ou id do material). */
export const CORES_BARRAMENTO_QUADRO = ['latao', 'cobre', 'azulClaro', 'verde', 'amarelo', 'verdeAmarelo', 'vermelho', 'branco', 'preto', 'marrom', 'azul', 'cinza'] as const;
export type CorBarramentoQuadro = (typeof CORES_BARRAMENTO_QUADRO)[number];

/** Barramento de neutro, terra, fase, ponte/equipotencial ou genérico, objeto próprio da instância do quadro. */
export interface BarramentoQuadro {
  id: string;
  funcao: FuncaoBarramentoQuadro;
  /** Número de terminais de derivação (4 a 36). */
  terminais: number;
  montagem: MontagemBarramentoQuadro;
  /** Montagem clipada no trilho: número do trilho (1-based) e slot inicial (0-based, em módulos). */
  trilho?: number;
  slot?: number;
  /** Posição por lado (topo, base, esquerda, direita, livre) e eixo de orientação automático pelo lado. */
  lado?: LadoBarramentoQuadro | 'lateralEsquerda' | 'lateralDireita';
  /** Alias aditivo aceito para `lado`. */
  posicaoLado?: LadoBarramentoQuadro;
  /** Posição livre/ao longo do lado: centro x e centro z em mm (sistema local da família). */
  xMm?: number;
  zMm?: number;
  /** Rotação 0/90 (posição livre: 0 = horizontal, 90 = vertical). */
  rotacao?: 0 | 90;
  /** Orientação explícita opcional (ausente = automática pelo lado). */
  orientacao?: 'horizontal' | 'vertical';
  /** Para montagem fixa na lateral: lado da caixa e cota vertical z em mm (compatível com `lado`). */
  ladoAntigo?: 'esquerda' | 'direita';
  /** Margem editável até a borda correspondente do lado (mm). */
  margemMm?: number;
  /** Distância editável à borda do lado (mm); alias de `margemMm` no posicionamento por lado. */
  distanciaMm?: number;
  /** Distância editável ao espelho/fundo da caixa (mm). */
  distanciaEspelhoMm?: number;
  /** Altura e profundidade da barra, em mm; ausentes = padrões. */
  alturaMm?: number;
  profundidadeMm?: number;
  /** Para barramentos de neutro a jusante de um DR: id do módulo DR que alimenta o barramento. */
  origemDrId?: string;
  rotulo?: string;
  /** Alias aditivo de `rotulo` (nome editável, usado pelo tipo genérico `outro`). */
  nome?: string;
  /** Cor do tipo genérico `outro` (chave do catálogo único ou id do material). */
  cor?: CorBarramentoQuadro | string;
  /** Id de material do catálogo único escolhido para a barra. */
  corMaterial?: string;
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
  /** Seção do condutor, em mm². */ // units-ok: comentário do código, não é texto de interface
  secaoMm2: number;
  /**
   * Presente num dente de barramento pente: não é um fio, e sim a união que a peça faz entre os bornes. Os elos com o
   * mesmo id são a mesma peça; a alimentação dela é um fio comum num dos dentes.
   */
  pente?: string;
  /** Fio posto pelo "ligar o que falta": só este o programa pode passar para uma barra quando a fonte enche. */
  automatico?: boolean;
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
/** Distância mínima entre eixos de trilhos, em mm: altura do módulo + canal de fio acima e abaixo (83 + 30 + 30). */
export const ESPACAMENTO_MIN_TRILHOS_QUADRO_MM = passoMinimoEntreFileiras();
/** Distância típica máxima de referência entre eixos, em mm (informativa). */
export const ESPACAMENTO_TIPICO_TRILHOS_QUADRO_MM = 150;
/** Limite de condutores por terminal antes do aviso, em unidades. */
export const LIMITE_CONDUTORES_TERMINAL = 2;
/** Raio mínimo da curva do condutor, em mm (CONFERIR). */
export const RAIO_MIN_CURVA_CONDUTOR_MM = 4;
