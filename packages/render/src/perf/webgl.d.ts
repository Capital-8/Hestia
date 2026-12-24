import type { ContadoresPerf, EstadoTimerGpu } from './contadores.ts';
import { type Lang } from '../i18n.ts';
export interface InstrumentacaoGl {
    timer: EstadoTimerGpu;
    /** Marca o início do trabalho de GPU do quadro (timer query) e colhe o resultado de quadros anteriores. */
    iniciar(): void;
    /** Fecha o timer do quadro; a resposta chega assíncrona nas próximas chamadas de `iniciar`. */
    encerrar(): void;
    /** Se a interceção viu alguma draw call desde o último `iniciar()` (senão o renderer serve de fallback). */
    desenhouNoQuadro(): boolean;
    /** Devolve os métodos originais e descarta a query em voo. */
    remover(): void;
}
/**
 * Intercepta as chamadas de desenho e de upload do contexto WebGL2. A contagem fica no acumulador do quadro corrente;
 * `iniciarQuadro`/`encerrarQuadro` (no laço de desenho) é que fecham a janela. Importante: métodos são sombreados na
 * própria instância do contexto (não no protótipo), então dois canvases não se contaminam.
 */
export declare function instrumentarWebGl2(gl: WebGL2RenderingContext, contadores: ContadoresPerf, lang?: Lang): InstrumentacaoGl;
