import { type FurnitureAsset, type FurnitureMeshDef, type FurnitureMeshGroup } from '@hestia/model';
/**
 * Versão leve (simplificada) dos móveis importados, só da vista 3D. A malha completa fica no asset (render final); aqui a
 * versão leve de cada definição é gerada sob demanda, em fatias (uma definição por tarefa do navegador, para a interface
 * não travar) e guardada por objeto de definição e meta. Enquanto não fica pronta, a vista desenha a caixa da definição.
 */
/** Meta de triângulos DESENHADOS por bloco na versão leve (somando as peças do bloco). */
export declare const META_TRIANGULOS_LEVE = 30000;
/** Definições com no máximo este número de triângulos não são simplificadas na versão leve. */
export declare const PISO_SEM_SIMPLIFICAR = 600;
/** Malha pronta para a GPU: arrays tipados (compartilhados entre todas as instâncias) e grupos de material. */
export interface MalhaDeDefinicao {
    positions: Float32Array;
    normals: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    groups: FurnitureMeshGroup[];
    triangles: number;
}
/** Quantos triângulos tem a definição completa. */
export declare const triangulosDaDefinicao: (d: FurnitureMeshDef) => number;
/**
 * Meta de triângulos de cada definição na versão leve. O bloco desenha cada definição uma vez por peça que a usa; a meta do
 * bloco vale para o total desenhado, então a parte de cada definição é proporcional ao tamanho dela (a razão é a mesma para
 * todas). Bloco que já cabe na meta fica completo (meta = triângulos da definição).
 */
export declare function metasLeves(asset: FurnitureAsset, meta?: number): Map<string, number>;
/** Malha completa da definição (arrays decodificados uma vez, em cache no modelo). */
export declare function malhaCompleta(d: FurnitureMeshDef): MalhaDeDefinicao;
/** Versão leve já pronta (ou a própria completa quando a meta não reduz nada); undefined se ainda não foi gerada. */
export declare function malhaLevePronta(d: FurnitureMeshDef, meta: number): MalhaDeDefinicao | undefined;
/** Gera a versão leve agora (síncrono, custa tempo). Guarda no cache. */
export declare function gerarMalhaLeve(d: FurnitureMeshDef, meta: number): MalhaDeDefinicao;
/** A versão leve de todas as definições do asset está pronta? */
export declare function leveProntaDoAsset(asset: FurnitureAsset, meta?: number): boolean;
/**
 * Fila das versões leves: uma definição por tarefa (setTimeout 0), para a página respirar entre elas. `aoConcluir` é chamado
 * quando a fila esvazia (ou a cada ~400 ms de trabalho, para o primeiro bloco aparecer sem esperar o último).
 */
export declare class FilaDeVersoesLeves {
    private fila;
    private pedidas;
    private agendada;
    private ouvintes;
    private esperando;
    private desdeAviso;
    /** Quantas definições esta fila já simplificou (diagnóstico e testes). */
    gerados: number;
    /** Tempo total (ms) gasto simplificando. */
    msTotal: number;
    /** Pede as versões leves do asset que faltam. Devolve true se já está tudo pronto. */
    pedir(asset: FurnitureAsset, meta?: number): boolean;
    /** Chamado quando há versões novas prontas. Devolve a função que cancela. */
    aoConcluir(f: () => void): () => void;
    /** Resolve quando a fila esvazia (testes e medições). */
    esvaziar(): Promise<void>;
    /** Tarefas ainda na fila. */
    get pendentes(): number;
    /** Ouvintes registrados atualmente (diagnóstico e testes de retenção). */
    get quantidadeOuvintes(): number;
    private agendar;
    private passo;
    private avisar;
}
/** Fila única da vista 3D. */
export declare const filaDeVersoesLeves: FilaDeVersoesLeves;
