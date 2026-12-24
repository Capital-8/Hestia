import * as THREE from 'three';
import type { OrcamentoVram } from './orcamento.ts';
export declare class LoteLinhasGpu {
    private readonly orcamento;
    readonly linhas: THREE.LineSegments;
    private segmentos;
    private posicoes;
    private cap;
    private n;
    private geometria;
    private sujo;
    private completo;
    private chaveOrcamento;
    constructor(material: THREE.Material, orcamento: OrcamentoVram);
    get(levelId: string): boolean;
    get vazio(): boolean;
    get bytes(): number;
    /** Define as arestas de um nível (pares x, y, z). */
    definir(levelId: string, dados: Float32Array): void;
    remover(levelId: string): boolean;
    /** Ordena os segmentos pela ordem do projeto e corta a capacidade para o tamanho exato. */
    consolidar(ordem: readonly string[]): void;
    private mesmaOrdem;
    finalizar(): boolean;
    /** Material da linha (a vista pode trocar tema/estilo). */
    aplicarMaterial(material: THREE.Material): void;
    /** Liga/desliga a linha sem descartar as arestas (o próximo `definir` volta a preencher). */
    definirVisivel(visivel: boolean): void;
    dispose(): void;
    private criarGeometria;
    private garantir;
    private remontar;
    private atualizarCaixa;
}
