import * as THREE from 'three';
import type { AlcaGizmoComponente, AlvoComponente3D, HitGizmoComponente, ModoGizmoComponente } from './gizmoComponenteTipos.ts';
/** Opções do gizmo. `ocultarGiro` (padrão false) não cria o anel `girar` nem a sua hitbox: o projeto não muda. */
export interface OpcoesGizmoComponente3D {
    ocultarGiro?: boolean;
}
/**
 * Gizmo 3D do componente selecionado na vista 3D do projeto:
 * - Alças de movimento: centro `mover_xy` (arrasto no piso com snaps), lateral `mover_x` e frente `mover_y`.
 * - Anel laranja `girar` com pegador amplo e hitbox invisível.
 * - Setas cônicas dimensionais (`dim_L`, `dim_P`, `dim_A`) sempre visíveis (`depthTest: false`) e com hitbox ampla.
 * - Dois modos: `mover` (padrão) mostra só mover + anel; `redimensionar` mostra só as setas de tamanho. O que está fora do modo
 *   não é criado, então não aparece nem pode ser pego.
 */
export declare class GizmoComponente3D {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    private readonly raycaster;
    private readonly geoSetaChao;
    private readonly geoHaste;
    private readonly geoCone;
    private readonly geoHitAlca;
    private readonly geoHitCentro;
    private readonly geoPadCentro;
    private readonly geoAnelCentro;
    private readonly geoPegador;
    private readonly geoHitPegador;
    private geoAnel;
    private geoHitAnel;
    private ultimoRaio;
    private readonly matHit;
    private readonly mats;
    private readonly coresOriginais;
    private readonly matHaste;
    private meshAnel;
    private alvosPick;
    private hoverAlca;
    private destruido;
    private readonly ocultarGiro;
    constructor(opcoes?: OpcoesGizmoComponente3D);
    /** Destaca visualmente a alça sob o cursor (ou limpa com `null`). Devolve true se mudou. */
    definirHover(alca: AlcaGizmoComponente | null): boolean;
    /** Reposiciona e remonta os elementos do gizmo para o componente alvo, ou oculta se `null`. */
    atualizar(alvo: AlvoComponente3D | null, cameraPos?: {
        x: number;
        y: number;
        z: number;
    }, modo?: ModoGizmoComponente): void;
    /** Faz raycast apenas nos alvos de picking do gizmo quando visível. */
    pick(camera: THREE.Camera, ndc: {
        x: number;
        y: number;
    }): HitGizmoComponente | null;
    destruir(): void;
    private garantirGeometriasAnel;
    private adicionarSeta;
}
