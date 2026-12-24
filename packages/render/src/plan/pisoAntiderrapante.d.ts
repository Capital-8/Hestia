import type { Vec2 } from '@hestia/geom';
import { type Id, type Lang, type Project } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import type { PlanPaint } from './style.ts';
import { type PlanTheme } from './types.ts';
/** Cor do símbolo de piso antiderrapante na planta (círculo com "PAI"). */
export declare const COR_PISO_ANTIDERRAPANTE = "#1f7a3a";
/** Raio do círculo em mm de papel. */
export declare const RAIO_PISO_ANTIDERRAPANTE_MM = 2.8;
export interface OpcoesSimboloPisoAntiderrapante {
    /** Elemento do modelo dono do símbolo (chave fraca por objeto: mover outro não refaz este). */
    elemento?: object;
    /** Número único da chamada na legenda de incêndio. Ausente = sem chamada. */
    numero?: number;
    theme?: PlanTheme;
    lang?: string;
}
/** Número único da chamada do piso antiderrapante na legenda do nível: o do elemento (classe) ou o primeiro do piso. */
export declare function numeroLegendaPisoAntiderrapante(p: Project, levelId: Id | undefined, lang?: Lang, elementoId?: Id): number | undefined;
/** Contador para os testes de fluidez: símbolos de piso montados (cache miss). */
export declare function estatisticasSimboloPisoAntiderrapante(): {
    desenhos: number;
};
export declare function zerarEstatisticasSimboloPisoAntiderrapante(): void;
/**
 * Desenha o símbolo do piso antiderrapante (círculo verde com "PAI" e a classe, e a chamada numerada quando há número)
 * num ponto `at`, deslocado em mm de papel para não ficar em cima do rótulo do ambiente/escada/rampa. `escala` é o
 * denominador da vista. O desenho é guardado por elemento e opções: mover, selecionar ou inserir outro não o refaz.
 */
export declare function simboloPisoAntiderrapanteOps(out: FloorOps, at: Vec2, classe: string | undefined, paint: PlanPaint, scale: number, deslocamentoMm?: {
    x?: number;
    y?: number;
}, opcoes?: OpcoesSimboloPisoAntiderrapante): void;
/** Atalho para o elemento do modelo: só desenha quando `pisoAntiderrapante` está preenchido. */
export declare function temPisoAntiderrapante(el: {
    pisoAntiderrapante?: string;
} | undefined): boolean;
