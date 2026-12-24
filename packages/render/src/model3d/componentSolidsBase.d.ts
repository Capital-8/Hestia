import { type Malha, type ResolucaoFamilia } from '@hestia/engine';
import { type Component, type FacePeca, type Familia, type Id, type Material, type Project } from '@hestia/model';
import type { BaseDeArestasLote, SolidBatch } from './solids.ts';
export declare const MATERIAIS_DE_COMPONENTE: Readonly<Record<Id, Material>>;
/** Teto padrão do cache de componentes, em bytes (registros e malhas base/layouts). */
export declare const TETO_CACHE_COMPONENTES_BYTES: number;
/** Custo estimado de um registro por componente (matriz Float64Array(16) + metadados). */
export declare const CUSTO_REGISTRO_COMPONENTE_BYTES = 256;
type VetorPreciso = Float32Array | Float64Array;
export interface MalhasBase {
    pecaPos: VetorPreciso;
    pecaNor: VetorPreciso;
    pecaUv?: VetorPreciso;
    pecaIdx: Uint32Array;
    pecaPeca: Uint32Array;
    pecaFace: Uint8Array;
    pecaTemUv: boolean;
    corpoPos?: VetorPreciso;
    corpoNor?: VetorPreciso;
    corpoIdx?: Uint32Array;
    corpoPeca?: Uint32Array;
    layouts: WeakMap<Project['materials'], Map<string, Layout>>;
    bytesBase: number;
    bytesLayouts: number;
    ordem: number;
}
export interface GrupoLayout {
    materialId: Id;
    pieceTris: Uint32Array;
    bodyTris: Uint32Array;
    /** Base de arestas locais (posições compactas + índices do material), criada sob demanda e compartilhada por instância. */
    arestaBase?: BaseDeArestasLote;
}
interface LodDoLayout {
    triangulos: number;
    min: [number, number, number];
    max: [number, number, number];
    materialPrincipal: Id | null;
}
export interface Layout {
    grupos: GrupoLayout[];
    bytes: number;
    lod?: LodDoLayout;
    dados?: {
        familia: Familia | undefined;
        dados: DadosLocaisDoComponente;
    };
}
export interface RegistroComponente {
    componente: Component;
    res: ResolucaoFamilia;
    cota: number;
    materiais: Project['materials'];
    familias: unknown;
    disciplinas: unknown;
    cat: string;
    base: MalhasBase;
    layout: Layout;
    matriz: Float64Array;
    inverte: boolean;
    ordem: number;
}
/** Executa a montagem com as bases que ela toca fixas contra o descarte do cache. */
export declare function executarComBasesFixadas<T>(fn: () => T): T;
/** Malha dos corpos da instância no mundo (`matrizDoComponente` + elevação do nível), ou `null` sem corpos sólidos. */
export declare function malhaDeCorposNoMundo(p: Project, c: Component, res: ResolucaoFamilia): Malha | null;
/** Material visual de uma face/peça e de um corpo, com o mesmo critério do 3D de sempre (aparência explícita, depois padrão do papel). */
export declare function resolvedorDeMateriais(p: Project, c: Component, res: ResolucaoFamilia): {
    ocultarPecas: boolean;
    materialDaFace: (indicePeca: number, face: FacePeca | undefined) => Id;
    materialDoCorpoDoIndice: (indiceCorpo: number) => Id | null;
};
export declare function obterRegistro(p: Project, c: Component, res: ResolucaoFamilia, cat: string): RegistroComponente;
export declare function primeiroTemUv(base: MalhasBase, grupo: GrupoLayout): boolean;
/**
 * Base de arestas do grupo material (uma por tipo/resolução/layout, compartilhada entre as instâncias): os índices saem
 * dos triângulos do layout e as posições continuam nos arrays compactos da malha base. Sob demanda: nada é copiado até
 * `arestasDosLotes` pedir as arestas.
 */
export declare function baseDeArestasDoGrupo(base: MalhasBase, grupo: GrupoLayout): BaseDeArestasLote;
/** Malha base local de um componente, por material, já referenciada ao cache compacto (uma cópia por tipo/resolução, não por instância). */
export interface GrupoBaseLocal {
    materialId: Id;
    base: BaseDeArestasLote;
}
export interface DadosLocaisDoComponente {
    grupos: GrupoBaseLocal[];
    triangulos: number;
    min: [number, number, number];
    max: [number, number, number];
    materialPrincipal: Id | null;
    formaProxy: 'caixa' | 'cilindro';
    proxy?: {
        positions: number[];
        normals: number[];
        base: BaseDeArestasLote;
    };
}
export declare function dadosLocais(p: Project, c: Component, res: ResolucaoFamilia): DadosLocaisDoComponente;
/** Caixa ou cilindro simples no lugar da peça detalhada (mesma caixa envolvente e cor principal), para a versão de LOD. */
export declare function proxyLocal(dados: DadosLocaisDoComponente): {
    positions: number[];
    normals: number[];
    base: BaseDeArestasLote;
} | null;
export declare function empilharLocalTransformado(batch: SolidBatch, posicoes: ArrayLike<number>, normais: ArrayLike<number>, matriz: ArrayLike<number>): void;
/** Diagnóstico do cache (testes e medição). Bytes incluem geometria base, layouts e registros. */
export declare function estatisticasCacheComponentes(): {
    bytes: number;
    tetoBytes: number;
    bases: number;
    registros: number;
    bytesBases: number;
    bytesRegistros: number;
    layouts: number;
};
/** Limpa todo o cache de componentes (útil em testes; a cena o refaz sob demanda). */
export declare function limparCacheComponentes(): void;
/** Ajusta o teto em bytes do cache (diagnóstico/testes); descarta o menos usado na hora. */
export declare function definirTetoCacheComponentes(bytes: number): void;
export {};
