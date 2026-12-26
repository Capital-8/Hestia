import type { Vec2 } from '@hestia/geom';
import type { Id } from './types.ts';

// Vegetação e paisagismo (0.3.0). Só tipos e constantes, no molde de briseTypes.ts. Metros em todo o modelo.
// O pacote model não conhece o catálogo de espécies do render: o elemento guarda o id da espécie e as medidas.

/** Onde a planta está apoiada: no terreno, numa laje ou piso, ou num vaso. */
export type HospedeiroPlanta = 'terreno' | 'laje' | 'vaso';

/** Planta isolada, inserida clicando. É um elemento do projeto, com nível. */
export interface Planta {
  id: Id;
  kind: 'planta';
  levelId: Id;
  /** Id da espécie no catálogo de vegetação. */
  especieId: string;
  at: Vec2;
  /** Altura total (m). */
  altura: number;
  /** Diâmetro da copa (m): é o diâmetro do símbolo em planta. */
  copa: number;
  /** Giro em torno do eixo vertical (rad). */
  giro: number;
  /** Semente de variação: duas plantas da mesma espécie com sementes diferentes ficam diferentes. */
  semente: number;
  hospedeiro: HospedeiroPlanta;
  /** Laje/piso/vaso que apoia a planta; ausente com `hospedeiro: 'terreno'`. */
  hospedeiroId?: Id;
  /** Deslocamento vertical (m) sobre a superfície do hospedeiro. */
  cotaBase: number;
  /** Altura do vaso (m), quando `hospedeiro === 'vaso'`. */
  vasoAltura?: number;
  /** A copa esconde o que está atrás dela (planta, corte e elevação). Ausente = sim; só `false` é gravado. */
  ocultaAtras?: boolean;
  mark: string;
  comments: string;
  order: number;
}

/** Como o espalhamento foi pintado. */
export type FormaEspalhamento = 'pincelada' | 'regiao' | 'cerca';

/** Uma espécie na mistura do pincel, com o peso relativo e as medidas base. */
export interface ItemMisturaVegetacao {
  especieId: string;
  /** Peso relativo (> 0). */
  peso: number;
  /** Altura base (m) e diâmetro da copa base (m) da espécie, gravados na hora de pintar. */
  altura: number;
  copa: number;
}

/** Borracha: círculo onde as plantas geradas são suprimidas. É a "exceção" do espalhamento. */
export interface BorrachaEspalhamento {
  at: Vec2;
  raio: number;
}

/**
 * Espalhamento de plantas (pincel, preenchimento de região e cerca viva). Guarda a regra, a semente e as exceções,
 * nunca cada planta: as posições saem de `plantasDoEspalhamento` (engine), de forma determinística.
 */
export interface Espalhamento {
  id: Id;
  kind: 'espalhamento';
  levelId: Id;
  forma: FormaEspalhamento;
  /** Pincelada: centro da trilha do pincel. Região: contorno fechado. Cerca: eixo da cerca. */
  tracado: Vec2[];
  /** Raio do pincel (m) na pincelada; metade da largura da cerca. Sem efeito na região. */
  raio: number;
  /** Plantas por m² (pincelada e região) ou plantas por metro de cerca. */ // units-ok: comentário do código, não é texto de interface
  densidade: number;
  mistura: ItemMisturaVegetacao[];
  /** Variação de escala sorteada em ±fração (0 a 0,6). */
  variacaoEscala: number;
  /** Variação de giro: 1 = giro livre, 0 = sem giro. */
  variacaoGiro: number;
  /** Distância mínima entre centros de plantas (m). */
  distanciaMinima: number;
  semente: number;
  /** Permite plantar sobre construção, piscina e piso. Padrão: não. */
  permitirSobreConstrucao: boolean;
  borrachas: BorrachaEspalhamento[];
  /** As plantas do espalhamento escondem o que está atrás delas. Ausente = sim; só `false` é gravado. */
  ocultaAtras?: boolean;
  /** Id de uma laje/piso, quando o espalhamento é sobre laje (jardim em cobertura). Ausente = terreno. */
  hospedeiroId?: Id;
  mark: string;
  comments: string;
  order: number;
}

/** Trepadeira ou jardim vertical numa face de parede ou muro. */
export interface Trepadeira {
  id: Id;
  kind: 'trepadeira';
  levelId: Id;
  /** Parede ou muro que recebe a vegetação. */
  hostId: Id;
  /** Face da parede: 'a' é a esquerda do traçado a→b, 'b' a direita. */
  face: 'a' | 'b';
  especieId: string;
  /** Fração da face coberta, de 0 a 1. */
  cobertura: number;
  /** Espessura da camada de folhas (m). */
  espessura: number;
  /** Altura máxima da cobertura a partir da base da parede (m). */
  altura: number;
  semente: number;
  /** Faixa do comprimento da parede coberta, em fração (0 a 1). */
  de: number;
  ate: number;
  /** Folga ao redor de portas e janelas (m). */
  folgaAberturas: number;
  mark: string;
  comments: string;
  order: number;
}

/** Vento da cena: velocidade e direção. A direção também pode seguir o norte/sol. */
export interface VentoCena {
  ativo: boolean;
  velocidadeKmh: number;
  /** Direção para onde o vento sopra, em graus a partir do leste, anti-horário. */
  direcaoGraus: number;
  seguirSol: boolean;
  /** Intensidade das rajadas (0 a 1). Padrão: 0,3. */
  rajadas?: number;
  /** Anima a vegetação na captura e no vídeo. Padrão: false. */
  animarNaCaptura?: boolean;
  /** Período do vídeo em laço, em segundos; 0 = sem laço. Padrão: 0. */
  periodoLacoSegundos?: number;
  /** Desfoque de movimento na captura e no vídeo. Padrão: true. */
  desfoqueDeMovimento?: boolean;
  /** Animação ao vivo na vista 3D. Padrão: false. */
  previaAoVivo?: boolean;
}

export const VENTO_PADRAO: Required<VentoCena> = {
  ativo: true,
  velocidadeKmh: 12,
  direcaoGraus: 20,
  seguirSol: false,
  rajadas: 0.3,
  animarNaCaptura: false,
  periodoLacoSegundos: 0,
  desfoqueDeMovimento: true,
  previaAoVivo: false,
};

export const LIMITES_VEGETACAO = {
  alturaMin: 0.05,
  alturaMax: 60,
  copaMin: 0.05,
  copaMax: 40,
  densidadeMax: 400,
  raioMax: 30,
  distanciaMinimaMin: 0.02,
  /** Teto de plantas geradas por espalhamento: protege contra densidade e área exageradas. */
  plantasMaxPorEspalhamento: 20000,
  coberturaMin: 0.05,
  espessuraMax: 1.5,
  ventoMaxKmh: 120,
  ventoRajadasMin: 0,
  ventoRajadasMax: 1,
  ventoPeriodoLacoMin: 0,
} as const;

/** Porte pela altura: pequeno (forração e arbusto baixo), médio, grande (árvore e palmeira). */
export type PortePlanta = 'pequeno' | 'medio' | 'grande';

/** Altura total e diâmetro da copa (m) com que uma espécie entra no projeto. */
export interface MedidaEspecie {
  altura: number;
  copa: number;
}

/** Medida inicial da espécie: a do projeto ("Editar tipo") ou, sem ela, a do catálogo. Valor inválido no arquivo é ignorado. */
export function medidaDaEspecie(p: { settings: { medidasVegetacao?: Readonly<Record<string, MedidaEspecie>> } }, especieId: string, catalogo: MedidaEspecie): MedidaEspecie {
  const m = p.settings.medidasVegetacao?.[especieId];
  const valida = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
  const L = LIMITES_VEGETACAO;
  return m && valida(m.altura, L.alturaMin, L.alturaMax) && valida(m.copa, L.copaMin, L.copaMax) ? { altura: m.altura, copa: m.copa } : catalogo;
}
