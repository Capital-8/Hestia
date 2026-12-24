import * as THREE from 'three';
import type { GraphicsCategory } from '@hestia/model';
import type { ElementRange, LoteSolido } from '../model3d/solids.ts';
import type { OrcamentoVram } from './orcamento.ts';
/**
 * Lote de geometria na GPU por categoria e material (Fase 2.1/2.2). O lote guarda um segmento por nível num buffer
 * contíguo; quando um nível muda sem mudar a contagem de vértices/índices, só a faixa dele é reenviada
 * (`BufferAttribute.addUpdateRange` → `bufferSubData`). Incluir um nível apenas acrescenta no fim; trocar o tamanho de
 * um nível ou removê-lo compacta o lote. Nada é alocado por quadro: a geometria e o mesh são reaproveitados.
 *
 * As faixas de elemento (`ElementRange`) são globais no lote (deslocadas pelo índice do segmento), então o picking, o
 * realce e a caixa da seleção continuam funcionando sem saber que os níveis foram juntados.
 */
/** Caixa alinhada aos eixos: [xmin, ymin, zmin, xmax, ymax, zmax]. */
export type Caixa = readonly [number, number, number, number, number, number];
/** Dados de um nível para o lote (porções já no mundo, como o `SolidBatch`). */
export interface DadosLote {
    positions: ArrayLike<number>;
    /** Sem normais: lote de sombreamento chapado por derivadas no shader (sem atributo `normal`). */
    normals?: ArrayLike<number>;
    indices: ArrayLike<number>;
    ids: readonly ElementRange[];
}
/** Caixa de uma lista de posições (x, y, z intercalados). */
export declare function caixaDePosicoes(pos: ArrayLike<number>): Caixa | null;
/** Une duas caixas. */
export declare function unirCaixas(a: Caixa | null, b: Caixa | null): Caixa | null;
/** Junta lotes de mesma categoria e material num só (índices e faixas deslocados). Não altera as entradas. */
export declare function mesclarLotes(lotes: readonly LoteSolido[]): DadosLote;
/** Geometria de um lote global (categoria e material), com segmentos por nível e atualização parcial. */
export declare class LoteGeometriaGpu {
    readonly chave: string;
    readonly categoria: GraphicsCategory;
    readonly materialId: string;
    private readonly orcamento;
    readonly malha: THREE.Mesh;
    private segmentos;
    private posicoes;
    private normais;
    /** Categoria de sombreamento chapado por derivadas (genéricos): sem atributo `normal`, sem array de normais. */
    private readonly chapado;
    private indices;
    private capV;
    private capI;
    private nV;
    private nI;
    private geometria;
    private sujo;
    /** O lote foi remontado (compactado/crescido): o próximo envio é o array inteiro, sem faixas. */
    private completo;
    private versao;
    private chaveOrcamento;
    constructor(chave: string, categoria: GraphicsCategory, materialId: string, material: THREE.Material, orcamento: OrcamentoVram);
    /** Nível já aplicado neste lote. */
    get(levelId: string): boolean;
    get vazio(): boolean;
    /** Índices desenhados (também é o `drawRange`). */
    get totalIndices(): number;
    /** Bytes das arrays de capacidade (o que conta no orçamento de GPU). */
    get bytes(): number;
    /**
     * Aplica os dados de um nível. Mesma contagem de vértices e índices: escreve só na faixa do nível. Tamanho diferente:
     * compacta o lote (o nível sai e entra no fim) para não deixar buraco no `drawRange`.
     */
    definir(levelId: string, dados: DadosLote): void;
    /** Tira o nível do lote; compacta o que sobrou. */
    remover(levelId: string): boolean;
    /**
     * Fecha a montagem: põe os segmentos na ordem canônica (a ordem dos níveis no projeto) e corta a capacidade para o
     * tamanho exato usado. Sem isso, a ordem de chegada da montagem progressiva mudaria o layout dos buffers (e as arrays
     * teriam folga de capacidade), embora a geometria fosse a mesma.
     */
    consolidar(ordem: readonly string[]): void;
    private mesmaOrdem;
    private reordenar;
    /** Material do grupo (a vista pode trocar estilo/tema). */
    aplicarMaterial(material: THREE.Material): void;
    /** Sombras do grupo. */
    aplicarSombras(sombras: boolean): void;
    /**
     * Fecha a atualização: refaz as faixas globais de elemento, o `drawRange`, a caixa e os envios pendentes. Devolve
     * `true` quando houve mudança de geometria (o BVH do picking é invalidado pela versão).
     */
    finalizar(): boolean;
    dispose(): void;
    private criarGeometria;
    /** Garante capacidade; devolve `true` se recriou as arrays/geometria. */
    private garantir;
    /** Escreve os dados de um nível na posição dada (índices com o deslocamento de vértice). */
    private escrever;
    /** Faixas de atualização parcial (posições, normais e índices), em elementos das arrays. */
    private faixasParciais;
    /** Remonta o lote inteiro (compactação in-place sem reter cópia `dados` dos níveis). */
    private remontar;
    private atualizarCaixa;
}
