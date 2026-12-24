import * as THREE from 'three';
import { type ArmaduraBarra, type ArmaduraPapel, type Project } from '@hestia/model';
import { CATEGORIAS_COR_ARMADURA, COR_LONGITUDINAL_PILAR, CORES_PAPEL_ARMADURA, PAPEIS_ARMADURA, categoriaCorArmadura, corDaBarraArmadura, corDaCategoriaArmadura, corDoPapelArmadura, elementoKindDaCategoriaCor, papelDaCategoriaCor, type CategoriaCorArmadura, type MapaCoresPapelArmadura, type TipoElementoArmadura } from '../armaduras/paleta.ts';
export { CATEGORIAS_COR_ARMADURA, COR_LONGITUDINAL_PILAR, CORES_PAPEL_ARMADURA, PAPEIS_ARMADURA, categoriaCorArmadura, corDaBarraArmadura, corDaCategoriaArmadura, corDoPapelArmadura, elementoKindDaCategoriaCor, papelDaCategoriaCor, type CategoriaCorArmadura, type MapaCoresPapelArmadura, };
/**
 * Visualização nativa das armaduras paramétricas (`gerarArmaduraEstrutural`) no viewport 3D.
 *
 * A camada fica num `THREE.Group` próprio, irmão do grupo do modelo e da camada de plugins, marcada com
 * `userData.semPick = true` (e `userData.armaduraOverlay = true`): não entra no modelo, no picking, no enquadramento,
 * no `bounds()` nem no `exportarVetores()`. As polilinhas das barras (já densificadas com dobras/ganchos pelo modelo)
 * viram **tubos sólidos contínuos** (uma `BufferGeometry` por papel, varrida ao longo do eixo com seção circular de
 * raio real `bitolaMm / 2000` m, tampas planas nas pontas e sem esferas nos vértices). O tubo contínuo elimina as
 * "bolinhas" nas curvas e dá aspecto de vergalhão dobrado; o material é `MeshStandardMaterial` iluminado, opaco, cor
 * por papel. A profundidade é sempre testada/escrita (`depthTest: true`, `depthWrite: true`) para as barras se
 * ocultarem corretamente entre si (estribo atrás do longitudinal não aparece através dele).
 *
 * Modos:
 * - `sobrepor`: o `ModelScene` deixa o preenchimento do modelo translúcido (mantendo o estilo/arestas padrão) e as
 *   barras são desenhadas com profundidade normal; o concreto translúcido dá o efeito raio-X sem perder a oclusão
 *   entre barras;
 * - `isolar`: o modelo é ocultado durante o quadro e as barras ficam com oclusão sólida normal.
 */
/** Opacidade dos preenchimentos do modelo no modo `sobrepor` (mantém estilo/arestas e deixa ver as barras dentro). */
export declare const OPACIDADE_MODELO_ARMADURAS = 0.14;
/** Ordem de desenho: depois do modelo, dos realces e do datum (24/25). */
export declare const ORDEM_ARMADURAS = 26;
/** Teto de barras coletadas no projeto inteiro (proteção contra modelos enormes). */
export declare const MAX_BARRAS_ARMADURA = 20000;
/** Teto de segmentos convertidos (cada barra pode ter vários segmentos). */
export declare const MAX_SEGMENTOS_ARMADURA = 200000;
/** Teto de segmentos sólidos instanciados na camada 3D (cilindros; os testes podem baixar por opção). */
export declare const MAX_SEGMENTOS_SOLIDOS = 50000;
/** Teto de esferas de junta (um vértice por ponto de barra; proteção extra de memória/tempo). */
export declare const MAX_JUNTAS_ARMADURA = 70000;
/** Lados radiais do cilindro da barra (6–8 deixa o tubo redondo o bastante e barato em GPU). */
export declare const SEGMENTOS_RADIAIS_CILINDRO = 8;
/** Segmentos radiais/altura da esfera de junta (fecha dobras/ganchos e pontas com pouco custo). */
export declare const SEGMENTOS_RADIAIS_JUNTA = 6;
export declare const ALTURA_SEGMENTOS_JUNTA = 4;
/** Bitola de fallback (mm) apenas para dados inválidos/ausentes; bitolas válidas usam o valor real. */
export declare const BITOLA_FALLBACK_ARMADURA_MM = 10;
export type ModoArmaduras = 'off' | 'sobrepor' | 'isolar';
/** Raio real do vergalhão em metros: `bitolaMm / 2000` (diâmetro em mm → raio em m). */
export declare function raioArmaduraM(bitolaMm: number): number;
export interface ResumoPapelArmadura {
    barras: number;
    metros: number;
    pesoKg: number;
}
export interface ResumoBitolaArmadura {
    barras: number;
    metros: number;
    pesoKg: number;
}
/** Barra coletada com o tipo do elemento dono (aditivo: barras manuais podem omitir `elementoKind`). */
export type BarraArmaduraComElemento = ArmaduraBarra & {
    elementoKind?: TipoElementoArmadura;
};
/** Resumo de um grupo de cor (papel + categoria de elemento, ex.: longitudinal de pilar azul vs viga vermelha). */
export interface ResumoGrupoCorArmadura {
    categoria: CategoriaCorArmadura;
    papel: ArmaduraPapel;
    /** Cor hex da categoria (pilar azul `#2563eb`, viga/outros vermelho `#e11d48`). */
    cor: string;
    barras: number;
    metros: number;
    pesoKg: number;
}
export interface DadosArmadurasProjeto {
    barras: BarraArmaduraComElemento[];
    totalBarras: number;
    totalPesoKg: number;
    porPapel: Partial<Record<ArmaduraPapel, ResumoPapelArmadura>>;
    porBitola: Record<string, ResumoBitolaArmadura>;
    /** Resumo por categoria de cor, para a legenda distinguir longitudinal de pilar (azul) e de viga (vermelho). */
    porGrupoCor?: Partial<Record<CategoriaCorArmadura, ResumoGrupoCorArmadura>>;
    truncado: boolean;
}
/**
 * Coleta as barras de todos os elementos estruturais do projeto (pilar, viga, sapata, parede/piso/laje estruturais com
 * armadura no tipo). Ordenado por id para ser determinístico; respeita `maxBarras` e marca `truncado`.
 */
export declare function coletarArmadurasDoProjeto(project: Project, opts?: {
    maxBarras?: number;
}): DadosArmadurasProjeto;
export interface GrupoSegmentosArmadura {
    papel: ArmaduraPapel;
    /** Categoria de cor (longitudinal de pilar/viga separados; demais = papel). */
    categoria: CategoriaCorArmadura;
    cor: string;
    /** Pares [a, b] achatados (x,y,z por ponto), prontos para `Float32BufferAttribute`/instâncias. */
    posicoes: number[];
    /** Bitola (mm) de cada segmento, paralela a `posicoes` (um valor por segmento). */
    bitolas: number[];
    /** Vértices (x,y,z por ponto) para as esferas de junta/fechamento das barras deste papel. */
    juntas: number[];
    /** Bitola (mm) de cada junta, paralela a `juntas` (um valor por vértice). */
    bitolasJuntas: number[];
    segmentos: number;
}
export interface SegmentosArmadura {
    grupos: GrupoSegmentosArmadura[];
    totalSegmentos: number;
    totalJuntas: number;
    truncado: boolean;
}
/**
 * Converte as polilinhas das barras em segmentos (com bitola por segmento) e vértices de junta, agrupados por
 * papel/categoria de cor (longitudinal de pilar azul vs viga vermelha; barras sem tipo mantêm o vermelho padrão).
 * Limita o total de segmentos e de juntas (proteção de memória/tempo) e marca `truncado` quando corta.
 * Nunca lança: entradas inválidas são ignoradas.
 */
export declare function converterBarrasEmSegmentos(barras: readonly BarraArmaduraComElemento[], maxSegmentos?: number, maxJuntas?: number): SegmentosArmadura;
export interface OpcoesAtualizarArmaduras {
    /** Modo global (`sobrepor` ou `isolar`; `off` limpa). */
    modo?: ModoArmaduras;
    /** Override de teto de segmentos sólidos (testes/diagnóstico). */
    maxSegmentos?: number;
    /** Mantido por compatibilidade (a geometria agora é um tubo contínuo, sem esferas de junta). */
    maxJuntas?: number;
}
/** Camada 3D nativa das armaduras (fora do modelo, do picking e do enquadramento). */
export declare class CamadaArmaduras {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    /** Número de malhas de tubos na camada (uma por papel presente). */
    quantidadeObjetos: number;
    totalBarras: number;
    totalSegmentos: number;
    /** Mantido em 0: a geometria contínua não usa esferas de junta. */
    totalJuntas: number;
    /** Segmentos não degenerados efetivamente desenhados nos tubos. */
    segmentosInstanciados: number;
    /** Mantido em 0: não há esferas de junta. */
    juntasInstanciadas: number;
    truncado: boolean;
    papeisPresentes: ArmaduraPapel[];
    /** Grupos de cor presentes na camada (malhas/materiais separados por categoria, inclusive pilar × viga). */
    gruposCor: Array<{
        categoria: CategoriaCorArmadura;
        papel: ArmaduraPapel;
        cor: string;
        barras: number;
        segmentos: number;
    }>;
    modo: ModoArmaduras;
    constructor();
    /** Refaz a camada a partir dos dados coletados; `null`, `off` ou vazio limpa. */
    atualizar(dados: DadosArmadurasProjeto | null | undefined, opcoes?: OpcoesAtualizarArmaduras): void;
    /** Remove e libera todos os objetos/geometrias/materiais (o grupo vazio continua no pai). */
    limpar(): void;
    /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
    dispose(): void;
}
