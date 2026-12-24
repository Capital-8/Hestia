import { type ArmaduraBarra, type ElementoEstrutural, type PosicaoBarra, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import type { PerfilCor } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';
/**
 * Base comum dos detalhamentos de pilar, sapata, bloco, estaca e laje: lê as barras que o gerador do app já produziu,
 * leva cada ponto para o quadro local do elemento (u, v em planta e z acima da referência) e agrupa as barras idênticas
 * por posição (N) da tabela de ferros. Não calcula armadura.
 */
export interface PontoLocal {
    u: number;
    v: number;
    z: number;
}
export interface BarraLocal {
    barra: ArmaduraBarra;
    pts: PontoLocal[];
}
export interface GrupoBarras {
    posicao: PosicaoBarra;
    barras: BarraLocal[];
    /** A barra representativa da posição na tabela: dá a cor dela em todos os desenhos. */
    representante?: ArmaduraBarra;
}
export interface BaseElemento {
    marca: string;
    /** Marca do título dos desenhos (com as peças iguais). */
    tituloMarca: string;
    barras: BarraLocal[];
    grupos: GrupoBarras[];
    lang: Lang;
    perfil: PerfilCor;
    avisos: string[];
}
/** Quadro local de um elemento em planta: origem em `at` (mais a excentricidade), eixos girados pela rotação. */
export declare function quadroPlanta(at: Vec2, rotacao: number, z0: number, excentricidade?: Vec2): (p: readonly [number, number, number]) => PontoLocal;
export declare function montarBase(project: Project, elemento: ElementoEstrutural, marca: string, proj: (p: readonly [number, number, number]) => PontoLocal, opcoes: OpcoesDetalhe): BaseElemento;
/** Altura média (z) de uma barra local. */
export declare const zMedio: (b: BarraLocal) => number;
/** Extensão de uma barra local num eixo. */
export declare function extensao(b: BarraLocal, eixo: 'u' | 'v' | 'z'): {
    min: number;
    max: number;
};
