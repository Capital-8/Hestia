import type { SectionResult } from '@hestia/engine';
import type { Id, Project, SectionView } from '@hestia/model';
import { type CaixaVista, type EstiloDetalhamentoConfig, type MapaCoresPapelArmadura, type ModoVista, type PrimitivaArmadura } from '../armaduras/index.ts';
import type { FillOp, StrokeOp } from '../plan/types.ts';
/**
 * Integração das armaduras paramétricas (`gerarArmaduraEstrutural`) nas vistas 2D de corte e elevação.
 *
 * O módulo puro de projeção (`../armaduras/`) devolve primitivas em metros `(u, v)` = `(t, z)` da vista; aqui elas
 * viram operações do `PlanDrawList` (dots como polígonos preenchidos, barras como `StrokeOp` com peso de papel e
 * tracejado quando ocultas). O modo vem do store `armadurasVisiveis` do app: `off` não chama nada, `sobrepor` mantém o
 * desenho normal e acrescenta as barras, `isolar` limpa o desenho normal e deixa só um contorno tênue + as barras.
 */
export type ModoArmaduras2D = 'off' | 'sobrepor' | 'isolar';
/**
 * Piso de legibilidade em pixels para o dot quando o zoom está distante (o diâmetro real `bitolaMm/1000` m some
 * abaixo disso). De perto o dot usa o diâmetro real da bitola; o piso só entra quando o círculo real ficaria menor
 * que `DIAMETRO_MIN_PX_ARMADURA` px na tela.
 */
export declare const DIAMETRO_MIN_PX_ARMADURA = 2;
/** Piso legado em mm de papel (só usado se `diametroMinMm` for passado explicitamente; ausente = sem piso fixo). */
export declare const DIAMETRO_MIN_ARMADURA_MM = 1;
/** Fallback de largura em mm de papel (estilo de detalhamento) para bitola inválida/ausente. */
export declare const LARGURA_MIN_ARMADURA_MM: 0.6;
/** Espessuras de papel do estilo de detalhamento (fonte única `ESTILO_DETALHAMENTO`). */
export declare const LARGURA_ESTRIBO_ARMADURA_MM: 0.35;
export declare const LARGURA_BARRA_ARMADURA_MM: 0.6;
export declare const LARGURA_COTA_EIXO_ARMADURA_MM: 0.13;
/** Número de lados do polígono que representa o círculo do dot. */
export declare const LADOS_DOT_ARMADURA = 16;
/** Transparência das primitivas ocultas (`mostrarOcultas`). */
export declare const ALPHA_ARMADURA_OCULTA = 0.6;
/** Traço/vão (px de tela) do tracejado das barras ocultas. */
export declare const DASH_ARMADURA_OCULTA: readonly [5, 3];
/** Transparência do contorno tênue da vista quando `isolar` esconde o desenho normal. */
export declare const ALPHA_CONTORNO_ISOLADO = 0.25;
/** Piso de legibilidade (px) dos pontos da armadura de pele, que são finos e numerosos no corte. */
export declare const DIAMETRO_MIN_PX_PELE = 3;
/** Margem (mm de papel) do halo claro em volta de barras e pontos de armadura. */
export declare const HALO_ARMADURA_MARGEM_MM = 0.12;
/** Transparência do halo claro (levemente translúcido para não apagar o contorno do concreto). */
export declare const HALO_ARMADURA_ALPHA = 0.85;
/** Comprimento mínimo (mm de papel) do trecho reto (ponta) do gancho de estribo de 135° no corte. */
export declare const COMPRIMENTO_MIN_PONTA_GANCHO_MM = 1.5;
export interface SectionArmadurasOptions {
    /** Modo global das armaduras (o mesmo do 3D). `off` não desenha nada. */
    modo: ModoArmaduras2D;
    /** Mostra também as barras ocultas (padrão `false`), como tracejado/mais claras. */
    mostrarOcultas?: boolean;
    /** Recorte em `(t, z)` da vista; ausente = caixa padrão da seção (`sectionBox`). */
    janela?: CaixaVista;
    /** Overrides de cor por papel; ausente = paleta `CORES_PAPEL_ARMADURA`. */
    cores?: MapaCoresPapelArmadura;
    /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o da vista e, sem ele, o padrão de detalhamento. */
    estiloDetalhamento?: EstiloDetalhamentoConfig;
    /** Elementos ocultos já resolvidos pela vista (Hide in View/categorias) — anexados ao `hidden` do pipeline. */
    hidden?: ReadonlySet<Id>;
    /** Piso de legibilidade do dot em pixels no zoom distante (padrão `DIAMETRO_MIN_PX_ARMADURA`). */
    diametroMinPx?: number;
    /** Piso opcional em mm de papel para o diâmetro do dot (legado; padrão = só piso em px no zoom distante). */
    diametroMinMm?: number;
    /** Piso opcional em mm de papel para a largura do traço (padrão = espessura real `bitolaMm / escala`). */
    larguraMinMm?: number;
    /** Sobrescreve o número de lados do dot. */
    ladosDot?: number;
    /** Força o modo da vista quando não há `SectionView` (padrão: `corte`). */
    modoVista?: ModoVista;
    /** Cor do halo claro atrás das barras/pontos (padrão `#ffffff`; a vista passa a cor do papel). */
    haloColor?: string;
    /** Halo claro atrás de barras e pontos; padrão `true`. */
    halo?: boolean;
}
export interface ProjecaoArmadurasSecao {
    primitivas: PrimitivaArmadura[];
    caixa: CaixaVista;
    modo: ModoVista;
    avisos: string[];
    truncado: boolean;
}
export interface ArmadurasSecaoOps extends ProjecaoArmadurasSecao {
    fills: FillOp[];
    strokes: StrokeOp[];
}
/** Caixa padrão da projeção: a mesma folga de `sectionBox(section)` em `(t, z)`. */
export declare function janelaPadraoDaSecao(section: Pick<SectionResult, 'length' | 'zMin' | 'zMax'>): CaixaVista;
/** Projeta as barras do projeto para a vista de corte/elevação dada (reta ou segmentada). */
export declare function projetarArmadurasDaSecao(project: Project, section: SectionResult, view: SectionView | undefined, opts: SectionArmadurasOptions): ProjecaoArmadurasSecao;
export declare function opsDeArmadurasDaSecao(input: {
    project: Project;
    section: SectionResult;
    view?: SectionView;
    opts: SectionArmadurasOptions;
    scale: number;
    zoom: number;
}): ArmadurasSecaoOps;
