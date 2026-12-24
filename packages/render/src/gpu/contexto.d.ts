import * as THREE from 'three';
import { type Lang } from '../i18n.ts';
export type Backend = 'webgpu' | 'webgl2' | 'none';
export interface GpuContext {
    backend: Backend;
    renderer: THREE.WebGLRenderer;
    setSize(w: number, h: number, dpr: number): void;
    render(scene: THREE.Scene, camera: THREE.Camera): void;
    /** Chamado se o dispositivo de GPU for perdido (driver reiniciou, aba em segundo plano, etc.). */
    onLost(cb: (reason: string) => void): void;
    /** Chamado quando o **mesmo** contexto WebGL2 voltou: a cena precisa ser reenviada (recursos de GPU sumiram). */
    onRestored(cb: () => void): void;
    dispose(): void;
}
export declare function mensagem(e: unknown): string;
export interface TentativaWebGpu {
    gpu: GpuContext | null;
    motivo: string | null;
}
export declare function tryWebGpu(canvas: HTMLCanvasElement, lang?: Lang): Promise<TentativaWebGpu>;
export declare function wrap(r: THREE.WebGLRenderer, backend: Backend, lang?: Lang): GpuContext;
/** Simula a perda do contexto WebGL2 (só para o teste de recuperação em `?perf=1`). */
export declare function simularPerdaDeContexto(gpu: GpuContext): boolean;
/** Simula a perda do dispositivo WebGPU (só para o teste de recuperação em `?perf=1`). */
export declare function simularPerdaDeDispositivo(gpu: GpuContext): boolean;
/** Modo CPU: sem GPU, sem timer. Centraliza o que o `ViewportCanvas` precisa registrar. */
export declare function registrarBackendCpu(): void;
