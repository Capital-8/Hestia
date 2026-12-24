import * as THREE from 'three';
import type { GraphicsCategory, Id, Material } from '@hestia/model';
import type { EntradaNivel } from '../model3d/cacheMalhas3d.ts';
import { OrcamentoVram } from './orcamento.ts';
/**
 * Gestor de recursos da cena 3D (Fase 2.1/2.2). Junta os lotes de todos os níveis numa malha por categoria e material,
 * instancia as caixas por categoria e material e mantém uma linha só para as arestas. Os dados de cada nível ficam em
 * segmentos no mesmo buffer: incluir um nível só acrescenta; mudar um nível com a mesma contagem reenvia só a faixa
 * dele; mudar a contagem/remover compacta o grupo afetado. Nenhuma geometria é criada por quadro.
 *
 * O `CacheMalhas` continua sendo a residência por nível (LRU em bytes); aqui só se contabiliza o que está na GPU.
 */
/** O que a cena recebe para anexar ao modelo ou à camada de picking. */
export interface ResultadoGestor {
    solidas: THREE.Mesh[];
    instanciadas: THREE.InstancedMesh[];
    arestas: THREE.LineSegments | null;
    bytes: number;
}
export interface OpcoesGestor {
    caixaUnitaria: THREE.BufferGeometry;
    material: (categoria: GraphicsCategory, materialId: Id, extras?: Material) => THREE.Material;
    materialArestas: () => THREE.Material;
    orcamento?: OrcamentoVram;
    tetoBytes?: number;
}
export interface OpcoesAtualizacao {
    /** Caixas instanciadas (falso no wireframe: só as arestas e o picking). */
    instanciar: boolean;
    /** Arestas visíveis/calculadas nesta atualização. */
    arestas: boolean;
    sombras: boolean;
}
export declare class GestorRecursosGpu {
    private readonly op;
    readonly orcamento: OrcamentoVram;
    private lotes;
    private instancias;
    private linhas;
    /** Entrada já aplicada por nível (identidade): a atualização repetida não reenvia nada. */
    private aplicados;
    /** Chaves de lote e de instância que cada nível ocupa hoje. */
    private chavesLote;
    private chavesInstancia;
    /** Identidade estável de um material externo ao projeto (beirais), para não juntar materiais diferentes com o mesmo id. */
    private idsExtras;
    private seqExtras;
    /** A montagem já foi fechada (ordem canônica e capacidade exata); edições depois disso não reconsolidam. */
    private consolidado;
    constructor(op: OpcoesGestor);
    /** Bytes de GPU contabilizados (arrays de capacidade dos lotes, instâncias e arestas). */
    get bytes(): number;
    get gruposGeometria(): number;
    get gruposInstanciados(): number;
    /**
     * Sincroniza os grupos com os níveis dados. Devolve as malhas para a cena anexar (o gestor é o dono delas).
     * Níveis ausentes são removidos do buffer; níveis com a mesma entrada já aplicada não são reenviados.
     */
    atualizar(niveis: readonly EntradaNivel[], op: OpcoesAtualizacao, fecharMontagem?: boolean): ResultadoGestor;
    /** Remove um nível de todos os grupos (ele saiu da cena). */
    removerNivel(levelId: Id): void;
    dispose(): void;
    private aplicarNivel;
    /** Chave do grupo: categoria + material; material externo (beiral) entra pela identidade do objeto. */
    private chaveDoGrupo;
    /** Descarta grupos sem nível e devolve as malhas na ordem de criação (estável entre atualizações). */
    private soltarVazios;
    private resultado;
}
