import * as THREE from 'three';
import type { SheetView3DCamera } from '@hestia/model';
/**
 * Vista padrão do app (botão Início e abertura da vista 3D): azimute −45° (câmera a sudeste, x leste, y norte) e
 * elevação de 0,5 rad.
 */
export declare const HOME_VIEW: {
    readonly azimuth: number;
    readonly elevation: number;
};
/** Elevação das vistas de topo e de base (cubo): quase 90°, sem degenerar a orientação da câmera. */
export declare const POLE_ELEVATION: number;
/** Vista destino de uma animação. `target` e `distance` são opcionais: sem eles, o alvo e a distância ficam como estão. */
export interface OrbitView {
    azimuth: number;
    elevation: number;
    distance?: number;
    target?: THREE.Vector3;
}
/** Ângulo normalizado para (−π, π]. */
export declare function wrapAngle(a: number): number;
/** Suavização cúbica: começa e termina devagar. Vai de 0 a 1 e passa por 0,5 no meio. */
export declare function easeInOut(k: number): number;
/**
 * Base da câmera orbital, na mesma convenção de `OrbitCamera.apply`: `toCamera` aponta do alvo para a câmera;
 * `right` (horizontal) e `up` são os eixos da tela. Não degenera para elevação alta.
 */
export declare function cameraBasis(azimuth: number, elevation: number): {
    toCamera: THREE.Vector3;
    right: THREE.Vector3;
    up: THREE.Vector3;
};
/** Câmera orbital com Z para cima: arrastar gira, Shift/botão do meio desloca, roda aproxima. */
export declare class OrbitCamera {
    /** Câmera em perspectiva (padrão). Os planos de recorte são recalculados a cada mudança (`clipPlanes`). */
    readonly perspective: THREE.PerspectiveCamera;
    /**
     * Câmera ortogonal alternativa. O enquadramento é o mesmo da perspectiva: a meia altura visível é
     * distância·tan(fov/2), que é a altura da perspectiva no plano do alvo.
     */
    readonly orthographic: THREE.OrthographicCamera;
    target: THREE.Vector3;
    /** Raio (m) do modelo, para o plano distante cobrir a cena (0 se vazio). Definido pela cena 3D. */
    sceneRadius: number;
    /**
     * Distância (m) da origem à primeira superfície do modelo na direção dada, ou null. Usada pelo zoom para a câmera não
     * atravessar uma parede (a cena 3D a fornece). Sem ela, o zoom só respeita a distância mínima.
     */
    obstacle: ((origin: THREE.Vector3, dir: THREE.Vector3) => number | null) | null;
    azimuth: number;
    elevation: number;
    distance: number;
    /** Projeção ativa: true usa a câmera ortogonal. */
    ortho: boolean;
    /** Altura da área de desenho em px CSS (define a escala do pan). */
    private viewHeightPx;
    private aspect;
    private anim;
    constructor();
    /** Câmera ativa (perspectiva ou ortogonal): é a que o renderizador e a seleção usam. */
    get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera;
    /** Troca entre perspectiva e ortogonal; o enquadramento (alvo, distância, ângulos) não muda. */
    setOrtho(on: boolean): void;
    /** Anima até a vista dada (suave, azimute pelo menor arco). Um novo `animateTo` substitui o anterior. */
    animateTo(v: OrbitView, ms?: number): void;
    /** Há uma animação em curso. */
    get animating(): boolean;
    /** Para a animação onde ela estiver (a câmera fica na última posição). */
    cancelAnimation(): void;
    /**
     * Avança a animação até `now` (ms, como performance.now()). O primeiro passo marca o início. Devolve true enquanto
     * ainda anima, para o laço de desenho pedir o próximo quadro.
     */
    step(now: number): boolean;
    setAspect(w: number, h: number): void;
    /** Posição da câmera (do alvo, a `distance`, na elevação e azimute atuais). */
    private eye;
    apply(): void;
    /**
     * Planos de recorte pela distância ao alvo (`clipPlanes`), nas duas câmeras. A ortogonal usa o mesmo plano próximo
     * positivo: um plano negativo mostraria paredes atrás da câmera por cima do alvo quando ela está dentro da casa.
     * Frustro ortogonal: meia altura = distância·tan(fov/2), a mesma da perspectiva no plano do alvo.
     */
    private updateFrustum;
    orbit(dxPx: number, dyPx: number): void;
    /**
     * Desloca a vista no plano da tela: a cena segue o cursor em qualquer ângulo.
     * Eixos da câmera: direita = normalizado(cross(frente, Z)), cima = cross(direita, frente).
     * Escala: a altura visível na distância do alvo é 2·d·tan(fov/2), que cobre viewHeightPx (vale para as duas câmeras).
     */
    pan(dxPx: number, dyPx: number): void;
    /**
     * Roda: aproxima (delta < 0) ou afasta. Ao aproximar, para antes da primeira superfície do modelo sobre o eixo de visão
     * (`obstacle`), para a câmera não atravessar a parede; afastar não tem esse limite.
     */
    zoom(delta: number): void;
    /** Alvo e distância que enquadram a caixa. Caixa vazia: a vista do modelo vazio (alvo na origem a 1 m do chão, 14 m). */
    framing(box: THREE.Box3): {
        target: THREE.Vector3;
        distance: number;
    };
    fit(box: THREE.Box3): void;
}
/**
 * Retrato serializável da câmera orbital (decisão 0040): é o que a prancha guarda para mostrar a vista 3D escolhida.
 * Copia só números: nenhum objeto do three vai para o projeto.
 */
export declare function cameraDaOrbita(o: OrbitCamera): SheetView3DCamera;
/**
 * Aplica na câmera o retrato de `cameraDaOrbita`. Usa a mesma `OrbitCamera` da tela: orientação, alvo, distância e
 * projeção ficam iguais; só a proporção (aspecto) é a do quadro da prancha, que define o recorte do papel.
 */
export declare function aplicarCameraNaOrbita(o: OrbitCamera, c: SheetView3DCamera): void;
