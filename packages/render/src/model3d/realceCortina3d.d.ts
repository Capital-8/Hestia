import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { type LoteAvulsoCortina3d, type LoteCortina3d } from './cortina3d.ts';
import type { HighlightStyle } from './highlight3d.ts';
/**
 * Realce das paredes cortina (seleção, cursor e aviso). A caixa de picking da cortina nunca é realçada: o realce segue a geometria real,
 * montante a montante e painel a painel, como as paredes comuns.
 *
 * - **Preenchimento**: cada desenho da cortina (um `InstancedMesh` por lote, ou um `Mesh` por peça avulsa) ganha uma sobreposição que reusa o
 *   `position`, o `index` e a matriz de instância da malha de origem (mesmo buffer na GPU). Um atributo `aElem` (por instância, ou por vértice nas
 *   peças avulsas) diz a qual cortina cada instância pertence, e o shader de realce (`realceGpu3d.ts`) só desenha as que estão na máscara. Trocar a
 *   seleção escreve 1 byte por cortina; nenhuma malha nova é criada por peça.
 * - **Arestas**: as arestas vivas do protótipo, levadas ao mundo pela matriz de cada instância da cortina (`arestasDaCortina`). Calculadas uma vez
 *   por cortina e guardadas enquanto o grupo do nível for o mesmo.
 */
/** Um desenho da cortina na cena: o lote instanciado (com as instâncias) ou a peça avulsa (malha no mundo). */
export type DesenhoDeCortina = {
    malha: THREE.InstancedMesh;
    lote: LoteCortina3d;
} | {
    malha: THREE.Mesh;
    avulso: LoteAvulsoCortina3d;
};
/** O que o realce precisa de um nível com cortina: os desenhos e o ângulo das arestas vivas (rad). */
export interface GrupoDeRealceCortina {
    readonly desenhos: readonly DesenhoDeCortina[];
    readonly anguloRad: number;
}
/** Nível sem cortina (ou sem o kernel): nada a realçar. */
export declare const GRUPO_DE_REALCE_VAZIO: GrupoDeRealceCortina;
type Ranhura = 'sel' | 'hov' | 'aviso';
/** Realces das cortinas da cena: um por ranhura, num objeto à parte (`camada`), fora do modelo. */
export declare class RealceDaCortina {
    /** Onde as sobreposições e as arestas ficam; a cena a põe como filha. */
    readonly camada: THREE.Object3D<THREE.Object3DEventMap>;
    private ranhuras;
    private tabela;
    private grupos;
    private caches;
    /** Troca os grupos da cena (o modelo foi refeito): tira todos os realces, que são refeitos na próxima chamada de `definir`. */
    trocarGrupos(grupos: readonly GrupoDeRealceCortina[]): void;
    /** Realça as cortinas `ids` na ranhura (ou tira, com `ids` vazio). Só refaz o que mudou. */
    definir(slot: Ranhura, ids: readonly Id[], style: HighlightStyle): void;
    soltar(slot: Ranhura): void;
    soltarTodos(): void;
    /** Sobreposições de preenchimento na camada agora (diagnóstico e teste). */
    sobreposicoesNoAr(slot: Ranhura): THREE.Object3D[];
    /** Arestas na camada agora (diagnóstico e teste): `null` quando a ranhura não tem arestas. */
    arestasNoAr(slot: Ranhura): THREE.LineSegments | null;
    /** Solta toda a GPU deste realce (a cena foi descartada). */
    dispose(): void;
    private limpar;
    private preencher;
    private arestas;
    /** Arestas vivas da cortina `id` neste grupo, no mundo (cache por cortina enquanto o grupo for o mesmo). */
    private arestasDaCortina;
}
export {};
