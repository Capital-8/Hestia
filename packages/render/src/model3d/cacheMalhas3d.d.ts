import type { BufferGeometry, Group, Object3D } from 'three';
import type { GraphicsCategory, Id, Material } from '@hestia/model';
import type { ColecaoCaixas } from './caixasDoNivel3d.ts';
import type { ElementRange, LoteSolido } from './solids.ts';
/**
 * Teto padrão do cache de malhas por nível, em bytes estimados (vértices, normais, índices e arestas). 128 MB: cabe no
 * navegador junto com o resto da página; um projeto de 20 pavimentos ocupa uma fração disso (ver o relatório da frente).
 */
export declare const TETO_MALHAS_BYTES: number;
/** Peça só de picking do wireframe: a geometria, o objeto dono (para a transformação) e o que o picking lê. */
export interface PickSource {
    geo: BufferGeometry;
    owner: Object3D;
    kind: GraphicsCategory;
    ranges: ElementRange[];
    /** Só para o raio (caixa de picking de uma cortina): não entra no realce de seleção/cursor, que segue a geometria real. */
    semRealce?: boolean;
    /** Material do grupo (exportação de cena: um grupo por material também no wireframe). */
    materialId?: Id;
}
/**
 * Malhas de um nível montadas: o grupo com as peças (paredes, pisos, lajes, telhados, escadas, aberturas, arestas), as peças
 * de picking do wireframe, os materiais que o nível usou e a chave do conteúdo com que foi montado.
 */
export interface EntradaNivel {
    readonly levelId: Id;
    /** Chave do conteúdo (ver `chaveNivel3d.ts`): igual = malha reaproveitável. */
    readonly chave: string;
    readonly grupo: Group;
    readonly picks: PickSource[];
    /** Chaves de material que o nível usou (marcadas de novo quando o nível é reaproveitado). */
    readonly mats: string[];
    /** Bytes estimados das geometrias do nível (o que o cache conta contra o teto). */
    readonly bytes: number;
    /** Caixas instanciadas do nível (paredes retas e esquadrias): as matrizes que a cena junta com as dos outros níveis. */
    readonly instancias?: readonly ColecaoCaixas[];
    /** Arestas das caixas do nível (pares de pontos); a cena junta as de todos os níveis numa linha só. */
    readonly arestasCaixas?: Float32Array;
    /** Arestas das caixas por parede (as mesmas de `arestasCaixas`, para trocar só as de uma parede). */
    readonly arestasParedes?: ReadonlyMap<Id, readonly number[]>;
    /** Sólidos do nível fora das caixas (pisos, lajes, telhados, beirais, escadas e paredes não retangulares). */
    lotes?: readonly LoteSolido[];
    /** Arestas dos sólidos do nível (pares de pontos), quando a vista as pede. */
    arestasSolidas?: Float32Array;
    /** Arestas de sólidos e caixas do nível já juntas (o que o gestor de GPU envia). */
    arestas?: Float32Array;
    /** Materiais que não estão no projeto (acabamentos de beiral): a cena os usa na cor da peça. */
    readonly materiais?: Readonly<Record<Id, Material>>;
}
/** Bytes estimados de um nível: as geometrias (grupo e peças de picking, sem contar duas vezes a mesma), as matrizes das
 * caixas, as arrays dos sólidos e as arestas que a GPU envia. */
export declare function bytesDeNivel(grupo: Group, picks: PickSource[], instancias?: readonly ColecaoCaixas[], arestasCaixas?: Float32Array, lotes?: readonly LoteSolido[], arestasSolidas?: Float32Array): number;
/** Libera as geometrias de um nível (grupo e picking). Os materiais são do pool de materiais, não do nível. */
export declare function disposeNivel(e: EntradaNivel): void;
/**
 * Cache LRU de malhas por nível, com teto em bytes. Guarda entradas só para reuso: uma entrada expulsa pode continuar na
 * cena (quem a tem na cena a descarta quando ela sai). A ordem do mapa é a de uso: a primeira é a menos recente.
 */
export declare class CacheMalhas {
    readonly teto: number;
    private entradas;
    constructor(teto?: number);
    /** Bytes estimados guardados agora. */
    get total(): number;
    get tamanho(): number;
    /** Entrada do nível, se a chave for a mesma; torna-a a mais recente. Senão, undefined. */
    buscar(levelId: Id, chave: string): EntradaNivel | undefined;
    /** Guarda a entrada como a mais recente. Devolve a que ela substitui (mesmo nível, outra chave), se houver. */
    guardar(e: EntradaNivel): EntradaNivel | undefined;
    /** Se a entrada ainda é a guardada para o nível. */
    contem(e: EntradaNivel): boolean;
    /** Expulsa as menos recentes até o total caber no teto. Devolve as expulsas (quem as tem na cena decide). */
    enforcar(): EntradaNivel[];
    /** Tira todas as entradas e devolve-as (para liberar). */
    limpar(): EntradaNivel[];
}
