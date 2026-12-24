import * as THREE from 'three';
import type { GraphicsCategory, Id } from '@hestia/model';
/**
 * Elemento sob o cursor: o id, o ponto (m) da face atingida e a categoria gráfica (parede, porta, janela, piso, ...).
 */
export interface ElementHit {
    id: Id;
    point: {
        x: number;
        y: number;
        z: number;
    };
    kind: GraphicsCategory;
}
/** Nível atingido nas linhas de nível (nome/cota) da vista 3D: o id e o ponto (m) do traço. */
export interface LevelHit {
    kind: 'level';
    levelId: Id;
    point: {
        x: number;
        y: number;
        z: number;
    };
}
/**
 * Cota atingida no 3D: o intervalo, a etiqueta (sprite) da cota e a posição (NDC) do **centro da etiqueta**, para o
 * editor abrir exatamente sobre ela. O clique pode ter acertado a linha ou os tiques; a etiqueta vem sempre do mesmo
 * intervalo (`levelId`/`neighborId`/`side`).
 */
export interface DimensionHit {
    levelId: Id;
    neighborId: Id;
    side: 'below' | 'above';
    value: number;
    /** Etiqueta 3D da cota: o editor a esconde enquanto o input ocupa o lugar dela. */
    label: THREE.Sprite;
    ndc: {
        x: number;
        y: number;
    };
}
/**
 * Picking na GPU (ID buffer). `ler` devolve um resultado **já lido** para este pixel e câmera (cache do leitor); `pedir`
 * agenda a leitura assíncrona do pixel para o próximo quadro. Enquanto a leitura não chega, `pickElement` responde pelo
 * BVH: o resultado na tela nunca fica sem resposta e a primeira leitura do pixel paga o caminho da CPU uma vez só.
 *
 * Ver `pickIdBuffer3d.ts` (implementação WebGL2 com MRT e leitura assíncrona).
 */
export interface LeitorDeIdsGpu {
    ler(ndc: {
        x: number;
        y: number;
    }, camera: THREE.Camera): ElementHit | null;
    pedir(ndc: {
        x: number;
        y: number;
    }, camera: THREE.Camera): void;
}
/**
 * Picking na vista 3D: raio do cursor (coordenadas normalizadas, −1..1) contra as malhas da cena. Devolve só o ponto (x, y)
 * da primeira superfície atingida, em metros: a ferramenta acha o elemento pela planta (telhado sob o ponto, parede sob o
 * ponto), sem precisar de id por malha (as malhas são agrupadas por material). Ignora linhas (arestas, grade) e o chão,
 * que é um plano de 400 m (`PlaneGeometry`); as malhas do modelo são `BufferGeometry`.
 *
 * Com `gpu` (ID buffer), o resultado lido na GPU vale primeiro; sem ele, o BVH. Os dois devolvem o mesmo ponto (dentro da
 * tolerância de ¼ de pixel da leitura por GPU).
 */
export declare function pickModelPoint(root: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, gpu?: LeitorDeIdsGpu | null): {
    x: number;
    y: number;
} | null;
/**
 * Distância (m) de `origin` à primeira superfície do modelo na direção `dir` (unitária), ou null. Mesmas regras de
 * `pickModelPoint`: ignora linhas e o chão. Usada pelo zoom para não atravessar paredes.
 */
export declare function firstSurfaceDistance(root: THREE.Object3D, origin: THREE.Vector3, dir: THREE.Vector3): number | null;
/** Tolerância mínima de clique (px de tela) para peças MEP finas/pequenas: tubos DN20, caixas, tomadas e detectores. */
export declare const TOLERANCIA_MEP_PX = 8;
/** Folga (m) para preferir uma peça MEP embutida na parede/laje mesmo quando a face da parede vem alguns milímetros à frente. */
export declare const FOLGA_MEP_EMBUTIDA_M = 0.05;
/** Ajustes do picking de elementos. O app passa o tamanho CSS do canvas; sem ele vale a tela padrão. */
export interface PickElementOpcoes {
    viewportWidth?: number;
    viewportHeight?: number;
    /** Tolerância de clique das peças MEP, em pixels de tela (mínimo prático; padrão 8). */
    toleranciaMepPx?: number;
    /** Quanto uma peça MEP pode ficar atrás da face da parede/laje e ainda ganhar o clique, em metros (padrão 0,05). */
    folgaMepEmbutidaM?: number;
}
/**
 * Elemento da face atingida pelo raio do cursor (decisão 0016). Só as malhas do modelo entram: as que têm
 * `userData.ranges` (chão, grade, arestas e realce não têm). O triângulo atingido (`faceIndex`) cai numa faixa, e a faixa
 * dá o id; as esquadrias têm uma faixa com o id da abertura. Sem nada atingido, null.
 *
 * Com `gpu` (ID buffer), o resultado lido na GPU vale primeiro e o BVH é o fallback (leitura ainda não pronta, GPU sem
 * MRT, elemento sem código). Sem `gpu`, o caminho é o de sempre.
 *
 * Peças MEP (categorias `plumbingFixture`, `electricalFixture` e `mechanicalEquipment`) têm tolerância mínima de
 * `toleranciaMepPx` pixels: o raio vira uma cápsula do tamanho dos pixels na distância do clique, testada no BVH de cada
 * malha MEP. Se o raio exato achar parede/laje e houver peça MEP a poucos pixels (ou embutida até `folgaMepEmbutidaM`),
 * a peça MEP ganha. Nada disso varre as peças: continua sendo um raio contra os BVHs existentes.
 */
export declare function pickElement(root: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, gpuOuOpcoes?: LeitorDeIdsGpu | PickElementOpcoes | null, opcoes?: PickElementOpcoes): ElementHit | null;
/**
 * Nível atingido pelo raio do cursor no datum da vista 3D (linha tracejada, bolha, texto e o plano do nível selecionado).
 * Só os objetos com `userData.levelId` do grupo `userData.levels` (ou o plano com `userData.levelsPlane`) entram: as
 * linhas do CAD e as malhas do modelo não têm esse campo (o `pickElement` continua devolvendo só elementos). A tolerância
 * de linha é a de um clique confortável.
 */
export declare function pickLevel(scene: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}): LevelHit | null;
/**
 * Cota sob o cursor: procura as linhas/etiquetas com `userData.dimension` e devolve o intervalo, a etiqueta e o centro
 * dela em NDC. A etiqueta é um sprite e as linhas de cota têm tolerância; o clique não precisa acertar o pixel exato.
 * Como o editor HTML substitui a etiqueta no lugar dela, a posição devolvida é sempre a do sprite (mesmo quando o raio
 * acerta a linha ou os tiques), nunca a do ponto clicado.
 */
export declare function pickDimension(scene: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}): DimensionHit | null;
/** Superfície de um elemento atingida por um raio 3D (M22), com posição no mundo e distância da câmera. */
export interface Superficie3dHit {
    elementId: Id;
    ponto: [number, number, number];
    distancia: number;
}
/**
 * Superfícies do modelo atingidas pelo raio em `ndc`, usando o BVH de cada malha com `userData.ranges`.
 * Quando `aceitar` é fornecido, triângulos pertencentes a elementos rejeitados (ex.: disciplina bloqueada)
 * são ignorados diretamente na travessia do BVH, permitindo alcançar superfícies atrás deles.
 * Malhas estruturais em meio-tom (`ranges` vazio e categoria de casca) continuam sendo superfícies físicas de apoio.
 */
export declare function pickSuperficies3d(root: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, normalizarId?: (id: Id) => Id, aceitar?: (id: Id) => boolean): Superficie3dHit[];
/**
 * Prepara o picking em segundo plano: monta as caixas de bloco (a única parte do BVH que custa por malha inteira) das
 * malhas que ainda não as têm, parando quando `orcamentoMs` se esgota (uma malha por vez, no mínimo uma). Devolve
 * `{ feitas, total }` das malhas que entram no picking nesta passada: `feitas === total` quando não sobra nada. O
 * resultado do picking é o mesmo com ou sem este preparo; ele só tira o custo do primeiro raio.
 */
export declare function prepararPicking(root: THREE.Object3D, orcamentoMs: number, agora?: () => number): {
    feitas: number;
    total: number;
};
