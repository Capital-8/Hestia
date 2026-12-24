import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
export interface Ligacao3dHit {
    componentId: Id;
    ligacaoId: string;
    posicao: [number, number, number];
    distancePx: number;
    ndcZ: number;
}
export interface PickLigacao3dOpts {
    tolerancePx?: number;
    viewportWidth?: number;
    viewportHeight?: number;
    hidden?: ReadonlySet<Id>;
    bloqueados?: ReadonlySet<Id>;
    /** Filtro opcional: só entram na escolha as ligações aceitas (ex.: as portas livres de tubo/eletroduto). */
    aceitar?: (componentId: Id, ligacaoId: string) => boolean;
    /** Limita a busca a um componente (hover da alça "+" da peça selecionada, sem varrer o projeto inteiro). */
    componentId?: Id;
}
/** Seleciona a ligação MEP mais próxima de `ndc` (entre −1 e 1) na câmera 3D, ou null se fora da tolerância. */
export declare function pickLigacao3d(p: Project, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, opts?: PickLigacao3dOpts): Ligacao3dHit | null;
