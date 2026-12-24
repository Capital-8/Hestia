import { type DetailLevel, type Discipline, type HatchKind, type Id, type Material, type Project, type TamanhoPeca } from '@hestia/model';
import type { PlanPaint } from './style.ts';
import type { HachuraPapel } from './types.ts';
/**
 * Decisão ÚNICA da cor de preenchimento (plano de fundo) e do padrão+cor+tamanho (primeiro plano) de um material em
 * planta e corte (decisão 0056). Precedência: no CORTE, o que o TIPO do elemento define (`hachuraTipo`) ganha do
 * material; na SUPERFÍCIE VISTA o tipo nunca define hachura. Depois vem `material.graficos.{corte|superficie}` e,
 * por fim, `color`/`hatch` do material no corte e o padrão de superfície do material (`superficiePadraoDoMaterial`) na
 * superfície. Paredes e elementos cortados usam `graficos.corte`; superfícies visíveis (piso, forro, cobertura, laje
 * vista em planta) usam `graficos.superficie`. A saída leva o `tamanho` real (m) quando há peça/trama.
 */
export interface CtxPlanoMaterial {
    dark: boolean;
    detail: DetailLevel;
    /** Substituição de cor da vista (`PlanPaint.color`): vale para o fundo e para a mistura padrão do padrão. */
    paint?: Pick<PlanPaint, 'color'>;
    /** Hachura definida pelo tipo do elemento (ex.: tipo de forro): vence no CORTE; ignorada na superfície. */
    hachuraTipo?: HatchKind;
    /** Cor de fundo quando não há material (ou ele não tem cor). Padrão: cinza `#999999`. */
    fundoReserva?: string;
    /** Fração de preto/branco na mistura padrão do padrão. Padrão 0.45. */
    misturaPadrao?: number;
    /** Cor base da mistura padrão, quando difere da cor do material (ex.: telhado, que usa a cor já misturada das águas). */
    baseMisturaPadrao?: string;
    /** Giro da textura da camada (graus), quando a camada tem ajuste próprio; vence a textura do material. */
    rotacaoCamada?: number;
}
export interface CorPadraoPlano {
    /** Cor do material para o fundo (antes da mistura com o papel e da substituição da vista). */
    fundo: string;
    /** Padrão, cor, giro e tamanho real (m) do primeiro plano; indefinido = sem padrão (`none`, material ausente ou grosseiro). */
    padrao: {
        kind: HatchKind;
        color: string;
        tamanho?: TamanhoPeca;
        angulo?: number;
    } | undefined;
}
/** Giro (graus, normalizado em [0, 360)) de um ajuste de textura de camada; `undefined` se ausente/inválido/zero. */
export declare function rotacaoDaTexturaCamada(textura: {
    rotacao?: number;
} | null | undefined): number | undefined;
/** Elemento cortado (parede em planta, qualquer corte em seção). Usa `graficos.corte`; `hachuraTipo` vale aqui. */
export declare function corPadraoCorte(m: Material | undefined, ctx: CtxPlanoMaterial): CorPadraoPlano;
/** Superfície visível (piso, forro, cobertura, laje vista em planta). Usa `graficos.superficie`; `hachuraTipo` é ignorada. */
export declare function corPadraoSuperficie(m: Material | undefined, ctx: CtxPlanoMaterial): CorPadraoPlano;
/**
 * Camada que dá a superfície vista de um piso ou laje na planta: o acabamento (topo não membrana) só na Arquitetura;
 * nas demais disciplinas (estrutura, instalações, preventivo) o piso é fundo e vale a camada estrutural (sem o padrão
 * do acabamento, para não competir com os símbolos da vista). Sem tipo/camada estrutural, cai no topo como antes.
 */
export declare function camadaDaSuperficie<T extends {
    layerIndex: number;
    membrane: boolean;
}>(camadas: readonly T[], tipoCamadas: readonly {
    function?: string;
}[] | undefined, disciplina?: Discipline): T | undefined;
/** Padrão da camada de topo não membrana de um piso ou laje (com a rotação da textura dessa camada). */
export declare function padraoSuperficieDaCamada(p: Pick<Project, 'materials'>, tipoCamadas: readonly {
    textura?: {
        rotacao?: number;
    };
}[] | undefined, layer: {
    materialId: Id;
    layerIndex: number;
} | undefined, detail?: DetailLevel): CorPadraoPlano['padrao'];
/**
 * Zoom mínimo em que o padrão ainda é legível na tela: o passo entre linhas precisa de pelo menos
 * `HATCH_MIN_PITCH_PX` pixels; abaixo disso ele viraria mancha e é omitido. Em prancha/PDF/DXF o padrão não depende do zoom.
 */
export declare function zoomMinDaHachura(padrao: {
    kind: HatchKind;
    tamanho?: TamanhoPeca;
}, papel?: HachuraPapel): number | undefined;
/**
 * Hachura em mm de papel (passo de 1,5 mm e linha de 0,13/0,09 mm na escala da vista) em linha oculta com o estilo de
 * prancha; nos demais casos, `undefined` (o passo de tela de sempre).
 */
export declare function papelDaHachura(pt: Pick<PlanPaint, 'visual' | 'prancha' | 'escala' | 'pen'> | undefined): HachuraPapel | undefined;
/**
 * Cor da hachura em prancha: cinza escuro neutro derivado da tinta do tema (`mix(ink, paper, 0.2)`), em linha oculta com
 * o estilo de prancha ligado. Fora desse caso, mantém a cor do material.
 */
export declare function corDaHachuraPrancha(color: string, pt: Pick<PlanPaint, 'visual' | 'prancha'> | undefined, ink: string, paper: string): string;
export { divisasDeCamada } from './penas.ts';
