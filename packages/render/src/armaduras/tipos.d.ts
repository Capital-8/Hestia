import type { ArmaduraBarra, ArmaduraFace, ArmaduraPapel, Id } from '@hestia/model';
import { type MapaCoresPapelArmadura, type TipoElementoArmadura } from './paleta.ts';
/**
 * Tipos e constantes da projeção 2D das armaduras paramétricas (`gerarArmaduraEstrutural`) nas vistas de corte e
 * elevação. Tudo em metros de mundo/vista: nada de pixels, THREE ou DOM.
 */
export * from './paleta.ts';
/** Tolerância padrão (m) para plano, paralelismo, segmento degenerado e pertencimento à janela. */
export declare const EPS_PROJECAO_ARMADURA = 0.0001;
/** Teto padrão de barras processadas numa projeção (proteção contra modelos patológicos). */
export declare const MAX_BARRAS_PROJECAO_ARMADURA = 20000;
/** Cor sugerida para uma primitiva (o módulo devolve papel/face/bitolaMm; a cor é só conveniência). */
export declare function corDaPrimitivaArmadura(primitiva: Pick<PrimitivaArmadura, 'papel'> & {
    elementoKind?: TipoElementoArmadura;
}, mapa?: MapaCoresPapelArmadura): string;
/** Retângulo de recorte em coordenadas de vista (m): u ao longo da linha/largura, v na altura. */
export interface CaixaVista {
    uMin: number;
    uMax: number;
    vMin: number;
    vMax: number;
}
/** `corte` detecta o plano de corte (dots); `elevacao` projeta tudo que está à frente do observador como visível. */
export type ModoVista = 'corte' | 'elevacao';
/**
 * Descritor neutro de um plano de vista (corte/elevação ou plano horizontal de seção):
 *  - `origem`: ponto de mundo (m) que vira (u=0, v=0);
 *  - `direcao`: eixo u no plano (ao longo da largura/linha de corte); normalizado internamente;
 *  - `normal`: normal do plano apontando para o lado visto (profundidade positiva = além do plano; 0 = no plano de
 *    corte). É também a direção de visão. Ortogonalizada em relação a `direcao`;
 *  - `v = direcao × normal` (quadro ortonormal destro). Para uma vista vertical de seção, `direcao = d = (b-a)/|b-a|`
 *    em planta, `normal = n = (-d.y, d.x)` e `v = (0, 0, 1)`: v é a cota absoluta do mundo.
 *  - `janela`: retângulo de recorte em metros no plano da vista;
 *  - `modo`: `'corte'` (padrão) ou `'elevacao'`;
 *  - `profundidadeMax`: limite opcional de profundidade (m) além do plano; segmentos inteiramente além somem.
 */
export interface PlanoDeVista {
    origem: readonly [number, number, number];
    direcao: readonly [number, number, number];
    normal: readonly [number, number, number];
    janela: CaixaVista;
    modo?: ModoVista;
    profundidadeMax?: number;
}
/** Ponto 2D em metros no plano da vista. */
export interface PontoVista {
    u: number;
    v: number;
}
/** Estado de desenho: `oculta` deve ser tracejada pela UI; `visivel` é contínua. */
export type EstadoPrimitiva = 'visivel' | 'oculta';
/** `corte`: barra cortada/contida no plano de corte; `projecao`: vista projetada (além do plano ou ponta). */
export type MotivoPrimitiva = 'corte' | 'projecao';
/** Metadados de um segmento que faz parte de um gancho/dobra (ponta reta ou arco). Aditivo. */
export interface GanchoPrimitivaArmadura {
    /** Ângulo do gancho em graus (90, 135 ou 180). */
    anguloGraus: number;
    /** Trecho reto do gancho no modelo (m). */
    comprimentoRetoM: number;
    /** Verdadeiro no trecho reto da ponta (a UI pode garantir legibilidade mínima em papel). */
    ponta: boolean;
    /** Extremidade livre da ponta reta, quando `ponta` é verdadeiro. */
    pontaEm?: 'a' | 'b';
}
/** Campos comuns de dots e linhas. */
export interface PrimitivaArmaduraBase {
    /** Id determinístico da primitiva: `${barra.id}:s${segmento}:${tipo}`. */
    id: string;
    barraId: string;
    elementoId: Id;
    elementoKind?: TipoElementoArmadura;
    papel: ArmaduraPapel;
    face?: ArmaduraFace;
    bitolaMm: number;
    material: string;
    estado: EstadoPrimitiva;
    /** Atalho para `estado === 'oculta'` (a UI desenha tracejado). */
    tracejada: boolean;
    motivo: MotivoPrimitiva;
    /** Profundidade (m) do ponto/segmento em relação ao plano (0 no plano de corte). */
    profundidadeM: number;
    /** Gancho/dobra a que o segmento pertence, quando há (aditivo). */
    gancho?: GanchoPrimitivaArmadura;
}
/** Barra vista de frente/ponta ou cortada pelo plano: círculo de diâmetro igual à bitola. */
export interface PrimitivaDot extends PrimitivaArmaduraBase {
    tipo: 'dot';
    u: number;
    v: number;
    /** Diâmetro visual em metros na escala real: `bitolaMm / 1000`. */
    diametroM: number;
}
/** Trecho de barra visto no plano: segmento 2D já recortado pela janela. */
export interface PrimitivaLinha extends PrimitivaArmaduraBase {
    tipo: 'line';
    a: PontoVista;
    b: PontoVista;
    /** Espessura em metros na escala real: `bitolaMm / 1000` (a UI pode impor mínimo de papel). */
    espessuraM: number;
}
export type PrimitivaArmadura = PrimitivaDot | PrimitivaLinha;
/** Barra associada ao elemento que a originou. */
export interface BarraComElemento {
    elementoId: Id;
    elementoKind?: TipoElementoArmadura;
    barra: ArmaduraBarra;
}
/** Opções da coleta de barras do projeto. */
export interface OpcoesColetaArmaduras {
    /** Elementos ocultos nesta vista (Hide in View / categorias ocultas já resolvidas pelo chamador). */
    hidden?: ReadonlySet<Id>;
    /** Restringe a estes níveis (ausente = todos). */
    levelIds?: ReadonlySet<Id> | readonly Id[];
    /** Restringe a estes elementos (ausente = todos os estruturais com armadura). */
    elementos?: readonly Id[];
    /** Teto de barras coletadas; padrão `MAX_BARRAS_PROJECAO_ARMADURA`. */
    maxBarras?: number;
}
/** Resultado da coleta: barras com dono, avisos do gerador e flag de truncamento. */
export interface ColetaArmaduras {
    barras: BarraComElemento[];
    avisos: string[];
    truncado: boolean;
}
/** Opções de projeção. */
export interface OpcoesProjecaoArmadura {
    /** Mostra barras ocultas (atrás do plano no corte; atrás do observador na elevação), padrão `false`. */
    mostrarOcultas?: boolean;
    /** Filtro adicional de elementos ocultos (aplicado também na coleta de alto nível). */
    hidden?: ReadonlySet<Id>;
    /** Tolerância (m) de plano/paralelismo; padrão `EPS_PROJECAO_ARMADURA`. */
    eps?: number;
    /** Teto de barras processadas; padrão `MAX_BARRAS_PROJECAO_ARMADURA`. */
    maxBarras?: number;
    /** Metadados de coleta (elementos/ nível) repassados à coleta de alto nível. */
    levelIds?: ReadonlySet<Id> | readonly Id[];
    elementos?: readonly Id[];
    /** Prefixo dos ids das barras gereadas (`gerarArmaduraEstrutural`); ausente = padrão do modelo. */
    prefixoId?: string;
}
/** Resumo por papel (barras contadas uma única vez: visível vence oculta). */
export interface ResumoPapelArmadura {
    barrasVisiveis: number;
    barrasOcultas: number;
    pesoVisivelKg: number;
    pesoOcultoKg: number;
}
/** Totais da projeção: primitivas e barras visíveis/ocultas com peso. */
export interface ResumoProjecaoArmaduras {
    barrasProcessadas: number;
    barrasComPrimitiva: number;
    barrasVisiveis: number;
    barrasOcultas: number;
    pesoVisivelKg: number;
    pesoOcultoKg: number;
    pesoTotalKg: number;
    primitivas: number;
    dots: number;
    linhas: number;
    primitivasVisiveis: number;
    primitivasOcultas: number;
    porPapel: Partial<Record<ArmaduraPapel, ResumoPapelArmadura>>;
}
/** Resultado completo de uma projeção de armaduras. */
export interface ResultadoProjecaoArmaduras {
    primitivas: PrimitivaArmadura[];
    dots: PrimitivaDot[];
    linhas: PrimitivaLinha[];
    /** Cópia da janela de recorte usada (m). */
    caixa: CaixaVista;
    /** Modo efetivo (`corte` ou `elevacao`). */
    modo: ModoVista;
    resumo: ResumoProjecaoArmaduras;
    avisos: string[];
    truncado: boolean;
}
/** Opções de picking (detalhe/zoom). */
export interface OpcoesPickingArmadura {
    /** Folga de toque em metros de modelo; padrão 0.02 m (2 cm). */
    toleranciaM?: number;
    /** Inclui primitivas ocultas no picking; padrão `true` (a UI decide pelo estado). */
    incluirOcultas?: boolean;
}
