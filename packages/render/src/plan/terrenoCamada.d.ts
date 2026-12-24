import type { Id, Project } from '@hestia/model';
import type { PlanInput } from './build.ts';
import type { FloorOps } from './floors.ts';
import type { PlanPaint } from './style.ts';
import { type DadosTerreno } from './terreno.ts';
/**
 * Terrenos e regiões ocultos na vista: o Hide in View do usuário (menos os revelados) e, com a categoria `site` desligada, todos os do nível.
 * Mesma regra de `ocultosDoLote`.
 */
export declare function ocultosDoTerreno(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, revealed: ReadonlySet<Id> | undefined, categoriaVisivel: boolean): ReadonlySet<Id> | undefined;
/** Dados do kernel para o nível: superfície proposta (1) e, se algum terreno pede, a existente (0); com `comMapa`, também o mapa de corte e aterro. `null` em tudo sem kernel. */
export declare function dadosDoKernel(p: Project, levelId: Id, comExistente: boolean, comMapa?: boolean): DadosTerreno;
/**
 * Camada de terrenos do nível na planta: regiões (preenchimento e contorno), depois curvas, borda, pontos cotados e rótulos, no estilo da categoria
 * `site`. Terreno de outro nível não entra; planta de área não desenha terreno. Sem terreno no projeto, nada é consultado. `dados` é injetável para teste.
 */
export declare function terrenoOpsDaPlanta(input: PlanInput, paint: PlanPaint, scale: number, dados?: DadosTerreno): FloorOps;
/** Realce do terreno e das regiões selecionados ou sob o cursor (só borda e contorno). Sem terreno no projeto, vazio e sem consulta ao kernel. */
export declare function terrenoSelecaoDaPlanta(input: PlanInput, selection: readonly Id[], hover: Id | null, visivel: boolean, dados?: DadosTerreno): FloorOps;
