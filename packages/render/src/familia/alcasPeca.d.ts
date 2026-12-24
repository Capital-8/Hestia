import * as THREE from 'three';
export type EixoAlca = 0 | 1 | 2;
export type FaceAlca = 'min' | 'max';
/** `"<eixo>:<face>"` (ex.: `0:max`) ou `mover`. */
export type IdAlcaPeca = `${EixoAlca}:${FaceAlca}` | 'mover';
export interface AlvoAlcasPeca {
    /** Caixa da peça (metros). */
    min: readonly [number, number, number];
    max: readonly [number, number, number];
    /** Eixo da espessura de uma prateleira ou divisória: ganha a seta de mover no lugar das setas das duas faces dele. */
    moverEixo?: EixoAlca | null;
}
/** Id da alça de uma face. */
export declare function idDaAlca(eixo: EixoAlca, face: FaceAlca): IdAlcaPeca;
/** Eixo e face de um id de alça; `mover` e ids inválidos devolvem `null`. */
export declare function lerIdDaAlca(id: string): {
    eixo: EixoAlca;
    face: FaceAlca;
} | null;
/** Posição (m) do centro da face, ou do centro da peça para `mover`. */
export declare function centroDaAlca(alvo: AlvoAlcasPeca, id: IdAlcaPeca): [number, number, number];
/** Alças que existem para o alvo, na ordem X-, X+, Y-, Y+, Z-, Z+ (+ `mover`). */
export declare function alcasDoAlvo(alvo: AlvoAlcasPeca): IdAlcaPeca[];
export declare class AlcasPeca {
    private readonly camera;
    private readonly canvas;
    private readonly agendar;
    private readonly grupo;
    private readonly raycaster;
    private readonly geoSeta;
    private readonly geoProxy;
    private readonly matProxy;
    private readonly materiais;
    private alcas;
    private alvo;
    private emHover;
    private destruido;
    constructor(raiz: THREE.Object3D, camera: THREE.Camera, canvas: HTMLCanvasElement, agendar: () => void);
    private material;
    /** Mostra as alças da peça (caixa em metros); `null` esconde. Pode ser chamado de novo a cada passo do arrasto. */
    definirAlvo(alvo: AlvoAlcasPeca | null): void;
    private reconstruir;
    /** Reposiciona e reescala as setas (tamanho constante na tela); chamado também ao orbitar. */
    atualizar(): void;
    private ndc;
    /** Id da alça sob o ponteiro (ou null). Não altera nada. */
    pick(clientX: number, clientY: number): IdAlcaPeca | null;
    /** Realça a alça sob o ponteiro (ou tira o realce). */
    hover(clientX: number, clientY: number): IdAlcaPeca | null;
    /** Realça a alça `id` (ou nenhuma). */
    definirRealce(id: IdAlcaPeca | null): void;
    destruir(): void;
}
