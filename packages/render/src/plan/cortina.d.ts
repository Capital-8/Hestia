import { type LinhaPlantaCortinaProjeto } from '@hestia/engine';
import type { Id, Project, SubelementoCortina } from '@hestia/model';
import type { MultiPolygon } from '@hestia/geom';
import { type PlanPaint } from './style.ts';
import type { FloorOps } from './floors.ts';
import type { DetailLevel } from '@hestia/model';
import type { PlanTheme, StrokeOp } from './types.ts';
/** Cota de corte padrão da planta (m acima do nível) quando a vista não traz uma (a mesma das paredes). */
export declare const CORTINA_CORTE_PADRAO = 1.2;
/** Nível de detalhe da planta (grosseiro, médio, fino) -> argumento `detalhe` de `cortina_planta` (0, 1, 2). */
export declare const detalheDaCortina: (d: DetailLevel) => 0 | 1 | 2;
/**
 * Linhas de planta das cortinas de um nível (`cortina_planta`, ADR 0056 §5.6). Sem kernel pronto devolve `null` (a planta desenha só o eixo e o aviso
 * `cortina-sem-kernel` sai pelos avisos do projeto; nunca TypeScript no lugar).
 */
export declare function linhasCortinaPlanta(p: Project, levelId: Id, cutZ: number | undefined, detalhe: 0 | 1 | 2): LinhaPlantaCortinaProjeto[] | null;
/** Contorno (planta, anel fechado) de uma parede cortina, para o realce de seleção e de aviso. Vazio sem kernel ou sem linha de contorno. */
export declare function contornoDaCortina(p: Project, levelId: Id, wallId: Id, cutZ: number | undefined): MultiPolygon;
/**
 * Cortinas do nível na planta, no estilo da categoria parede: contorno e vidro com o traço de corte (cheio), de projeção (fino) ou de oculto (tracejado,
 * `estilo` 0, 1, 2); montantes cortados e painéis sólidos cortados com preenchimento. Sem o kernel, só o eixo (tracejado) de cada cortina.
 */
export declare function cortinaOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, cutZ: number | undefined, detail: DetailLevel): FloorOps;
/**
 * Destaque do subelemento de uma parede cortina na planta (ADR 0056, fase 2): o traço da linha ou do trecho de montante, ou o contorno da faixa e da
 * célula, na cor de seleção. Sem kernel, ou se o subelemento não está na grade, nada.
 */
export declare function destaqueSubelementoPlanta(p: Project, sub: SubelementoCortina, cor: string): StrokeOp[];
