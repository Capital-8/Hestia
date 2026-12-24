import * as THREE from 'three';
import type { GraphicsCategory } from '@hestia/model';
import type { OrcamentoVram } from './orcamento.ts';
import { type Caixa } from './loteGeometria.ts';
/** Caixa (mundo) de um conjunto de matrizes de caixa unitária (16 números por instância). */
export declare function caixaDeMatrizes(matrizes: Float32Array): Caixa | null;
export declare class InstanciasGpu {
    readonly chave: string;
    readonly categoria: GraphicsCategory;
    readonly materialId: string;
    private readonly caixaUnitaria;
    private material;
    private readonly orcamento;
    private malhaAtual;
    private matrizes;
    private cap;
    private total;
    private segmentos;
    private sujo;
    private completo;
    private chaveOrcamento;
    constructor(chave: string, categoria: GraphicsCategory, materialId: string, caixaUnitaria: THREE.BufferGeometry, material: THREE.Material, orcamento: OrcamentoVram);
    get malha(): THREE.InstancedMesh | null;
    get vazio(): boolean;
    get instancias(): number;
    get bytes(): number;
    get(levelId: string): boolean;
    /** Aplica as matrizes de um nível (16 números por caixa). */
    definir(levelId: string, dados: Float32Array): void;
    remover(levelId: string): boolean;
    /** Ordena os segmentos pela ordem do projeto e corta a capacidade para o total exato de instâncias. */
    consolidar(ordem: readonly string[]): void;
    aplicarMaterial(material: THREE.Material): void;
    /** Fecha a atualização: conta, sombras, caixa e envio pendente. */
    finalizar(sombras: boolean): boolean;
    dispose(): void;
    private faixaParcial;
    /** Garante capacidade; recria a `InstancedMesh` (os buffers antigos são liberados) quando precisa crescer. */
    private garantir;
    private remontar;
    private atualizarCaixa;
}
