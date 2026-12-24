import type { ContadoresPerf } from './contadores.ts';
import { type Lang } from '../i18n.ts';
export interface InstrumentacaoWebGpu {
    remover(): void;
}
/**
 * Conta os `queue.writeBuffer` do WebGPU como uploads de quadro. A contagem de desenho não é interceptada aqui: o
 * `WebGPURenderer` do three informa `info.render` e o `gpu.ts` usa esse fallback. Se a fila não expuser `writeBuffer`,
 * devolve `null` e o motivo fica registrado como indisponível.
 */
export declare function instrumentarWebGpu(dispositivo: unknown, contadores: ContadoresPerf, lang?: Lang): InstrumentacaoWebGpu | null;
