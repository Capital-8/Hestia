import * as THREE from 'three';
import type { GraphicsCategory, Id } from '@hestia/model';
import type { ElementHit, LeitorDeIdsGpu } from './pick3d.ts';
/**
 * Picking por **ID buffer** na GPU (Fase 2.4): o modelo é desenhado uma vez num alvo de 1×1 pixel com dois anexos (MRT):
 * o código do elemento e a distância do raio. A leitura é assíncrona (`readRenderTargetPixelsAsync`) e o resultado fica
 * em cache por pixel/câmera; enquanto ele não chega, `pickElement` responde pelo BVH (`pick3d.ts`), então a tela nunca
 * fica sem resposta.
 *
 * O que este caminho **não** faz: copiar triângulos. O passe de IDs usa a mesma `position` e o mesmo `index` das malhas
 * do modelo (a mesma instância de `BufferAttribute`, portanto os mesmos buffers da GPU) e só acrescenta um atributo
 * `aId` por vértice, montado uma vez por versão da geometria (`geometry.userData.versao`, o contador do R1).
 *
 * Encaixe no app (o R3 não altera `scene3d.ts` nem `ViewportCanvas.tsx`):
 * ```ts
 * const picker = new PickGpu3d({ renderer: g.gpu.renderer, raiz: model.current.scene });
 * picker.redimensionar(w * dpr, h * dpr);
 * // no lugar de pickElement(cena, camera, ndc), sem mudar mais nada:
 * const hit = pickElement(cena, camera, ndc, picker);
 * // para o hover aproveitar a leitura assíncrona no quadro seguinte:
 * picker.aoResolver = () => useUi.setState({ previewTick: ... });
 * // e, quando o modelo muda, descartar os pixels lidos:
 * picker.invalidar();
 * ```
 * `raiz` é a cena inteira (não o grupo do modelo): o filtro do passe é `userData.ranges`, então o chão, a grade, as
 * arestas, o realce e as caixas instanciadas ficam de fora — e as malhas de picking do wireframe (que vivem fora do grupo
 * do modelo) entram.
 */
/** Código 0 = nenhum elemento (o alvo é limpo com zero). */
export declare const CODIGO_VAZIO = 0;
/** 24 bits de código: 16,7 M de elementos (o cenário de 60×256 tem ~39 mil). */
export declare const MAX_CODIGOS = 16777215;
/** Categoria e id de um código. */
interface EntradaDaTabela {
    id: Id;
    kind: GraphicsCategory;
}
/**
 * Tabela id ↔ código (uint32, 1-based, 0 = vazio). Os códigos são estáveis: um id novo ganha o próximo código livre e
 * nunca é reaproveitado, então o atributo `aId` de uma geometria continua válido enquanto a tabela viver.
 */
export declare class TabelaDeIds {
    private porId;
    private entradas;
    /** Código do id, registrando-o se for novo. `null` quando a tabela estourou os 24 bits. */
    codigo(id: Id, kind: GraphicsCategory): number | null;
    /** Código já registrado, sem registrar. */
    codigoDe(id: Id): number | null;
    /** Id e categoria do código; `null` no vazio (0) e nos códigos fora da tabela. */
    entrada(codigo: number): EntradaDaTabela | null;
    get tamanho(): number;
}
/**
 * Geometria do passe de IDs: a mesma `position` e o mesmo `index` da malha (instâncias compartilhadas) mais o atributo
 * `aId` por vértice, montado a partir das faixas (`userData.ranges`). Devolve `null` quando a malha não é indexada ou
 * quando os ids não cabem na tabela.
 */
export declare function geometriaDeId(mesh: THREE.Mesh, tabela: TabelaDeIds): THREE.BufferGeometry | null;
/** Valor 24 bits → bytes RGB (0..255). */
export declare function empacotar24(valor: number): [number, number, number];
/** Bytes RGBA lidos do buffer → valor 24 bits. */
export declare function desempacotar24(rgba: ArrayLike<number>, base?: number): number;
/** Distância empacotada de 24 bits → metros, dado o limite usado no uniforme. */
export declare function decodificarDistancia(q: number, limite: number): number;
/**
 * O que o passe de IDs precisa do renderizador. O `WebGLRenderer` do three implementa esta forma; nos testes um dublê
 * devolve pixels prontos.
 */
export interface RenderizadorDeIds {
    /**
     * O `render` do three não recebe o alvo (o MiniBIM2 passava um 3º argumento, que o three 0.180 ignora — o passe saía no
     * canvas e a leitura voltava `undefined`). Quem tem `setRenderTarget` (o `WebGLRenderer`) aponta o alvo antes do desenho;
     * sem ele, o dublê dos testes segue devolvendo pixels prontos. Ver `executar`.
     */
    setRenderTarget?(alvo: THREE.WebGLRenderTarget | null): void;
    render(cena: THREE.Scene, camera: THREE.Camera, alvo?: THREE.WebGLRenderTarget): void;
    readRenderTargetPixelsAsync(alvo: THREE.WebGLRenderTarget, x: number, y: number, largura: number, altura: number, buffer: Uint8Array, face?: number, textura?: number): Promise<ArrayLike<number>>;
    setClearColor(cor: THREE.ColorRepresentation, alpha?: number): void;
    getClearColor(alvo: THREE.Color): THREE.Color;
    getClearAlpha(): number;
}
export interface OpcoesPickGpu {
    renderer: RenderizadorDeIds;
    /** Raiz de onde saem as malhas do picking (a cena): só as que têm `userData.ranges` entram no passe. */
    raiz: THREE.Object3D;
    /** Tabela própria (padrão: uma nova). */
    tabela?: TabelaDeIds;
    /** Chamado quando uma leitura assíncrona termina (o app atualiza o hover aqui). */
    aoResolver?: (hit: ElementHit | null) => void;
}
/**
 * Leitor de IDs por GPU (WebGL2 com MRT). O uso no app é `pickElement(cena, camera, ndc, picker)`: o resultado lido vale
 * na hora, o pixel novo é pedido para o próximo quadro e o BVH cobre o intervalo.
 */
export declare class PickGpu3d implements LeitorDeIdsGpu {
    readonly tabela: TabelaDeIds;
    private readonly renderer;
    private readonly raiz;
    private readonly alvo;
    private readonly material;
    private readonly espelho;
    private readonly corDeFundo;
    private readonly porPixel;
    private readonly bytesId;
    private readonly bytesDistancia;
    private largura;
    private altura;
    private emVoo;
    private pedido;
    private ultimaChave;
    /** Última câmera vista e a cópia da matriz dela: a versão muda quando a câmera se move. */
    private cameraVista;
    private readonly matrizVista;
    private versaoDaCamera;
    /** Chamado quando uma leitura termina (resultado pode ser null: vazio). */
    aoResolver?: (hit: ElementHit | null) => void;
    constructor(opcoes: OpcoesPickGpu);
    /** Tamanho do canvas em pixels de dispositivo (o mesmo do `setSize` do renderizador). */
    redimensionar(largura: number, altura: number): void;
    /** Descarta os resultados lidos (modelo editado, câmera trocada de vista). */
    invalidar(): void;
    /** Resultado já lido para este pixel e câmera, ou null (e aí o chamador usa o BVH). */
    ler(ndc: {
        x: number;
        y: number;
    }, camera: THREE.Camera): ElementHit | null;
    /** Pede a leitura do pixel para o próximo quadro (uma leitura em voo por vez). */
    pedir(ndc: {
        x: number;
        y: number;
    }, camera: THREE.Camera): void;
    /** Leitura direta (clique): renderiza, espera a GPU e devolve o elemento sob o pixel. */
    pick(ndc: {
        x: number;
        y: number;
    }, camera: THREE.Camera): Promise<ElementHit | null>;
    /** Libera o alvo e o material (a tabela e as geometrias de id saem com a cena). */
    dispose(): void;
    private chave;
    private pixel;
    /**
     * Versão da câmera: sobe quando a matriz do mundo ou a de projeção muda. Compara os 32 números sem alocar string por
     * chamada (o hover chama isto a cada quadro).
     */
    private versaoDaCameraDe;
    /** Guarda o resultado do pixel, com teto de entradas (o hover percorre muitos pixels). */
    private guardar;
    private processar;
    /**
     * Desenha o modelo no alvo de 1×1 recortando o pixel pedido (a câmera de recorte mantém a projeção da câmera real) e lê
     * os dois anexos. Nada da cena do app é alterado: o passe usa uma cena espelho com as mesmas geometrias.
     */
    private executar;
    /** Ponto (mundo) a `t` metros da câmera de recorte, na direção do pixel (centro do sub-frustum). */
    private pontoDoRaio;
    /**
     * Câmera de recorte: cópia da câmera real (perspectiva ou ortográfica) com o pixel pedido como viewport de 1×1. O
     * `setViewOffset` do three já trata as duas projeções; a matriz do mundo é copiada da real.
     */
    private cameraDeRecorte;
    /** Cena espelho: uma malha por malha do modelo com faixas, com a geometria de IDs e a matriz do mundo. */
    private montarEspelho;
}
export {};
