/* Gerado por reports/i18n/unificar-areas.mjs — não editar à mão. */
import { PT_BIBLIOTECA, EN_BIBLIOTECA } from './biblioteca.ts';
import { PT_CANVAS_NAV, EN_CANVAS_NAV } from './canvas-nav.ts';
import { PT_CANVAS_SHEET, EN_CANVAS_SHEET } from './canvas-sheet.ts';
import { PT_CANVAS_VIEWPORT, EN_CANVAS_VIEWPORT } from './canvas-viewport.ts';
import { PT_CANVAS, EN_CANVAS } from './canvas.ts';
import { PT_COMMON, EN_COMMON } from './common.ts';
import { PT_DIALOGS_CAD, EN_DIALOGS_CAD } from './dialogs-cad.ts';
import { PT_DIALOGS_MISC, EN_DIALOGS_MISC } from './dialogs-misc.ts';
import { PT_DIALOGS_OPENING, EN_DIALOGS_OPENING } from './dialogs-opening.ts';
import { PT_DIALOGS_STAIRS, EN_DIALOGS_STAIRS } from './dialogs-stairs.ts';
import { PT_DIALOGS_TYPES, EN_DIALOGS_TYPES } from './dialogs-types.ts';
import { PT_DIALOGS_MATERIAIS, EN_DIALOGS_MATERIAIS } from './dialogs-materiais.ts';
import { PT_DIALOGS, EN_DIALOGS } from './dialogs.ts';
import { PT_EDITOR_CONTEXT, EN_EDITOR_CONTEXT } from './editor-context.ts';
import { PT_EDITOR_STATUS, EN_EDITOR_STATUS } from './editor-status.ts';
import { PT_ENGINE, EN_ENGINE } from './engine.ts';
import { PT_EXPORTS, EN_EXPORTS } from './exports.ts';
import { PT_GEOM, EN_GEOM } from './geom.ts';
import { PT_FURNITURE, EN_FURNITURE } from './furniture.ts';
import { PT_IO, EN_IO } from './io.ts';
import { PT_MISC_UI, EN_MISC_UI } from './misc-ui.ts';
import { PT_MODEL, EN_MODEL } from './model.ts';
import { PT_PACKAGES_ENGINE_SCHEDULES, EN_PACKAGES_ENGINE_SCHEDULES } from './packages-engine-schedules.ts';
import { PT_PACKAGES_ENGINE, EN_PACKAGES_ENGINE } from './packages-engine.ts';
import { PT_PACKAGES_IO, EN_PACKAGES_IO } from './packages-io.ts';
import { PT_PACKAGES_MODEL, EN_PACKAGES_MODEL } from './packages-model.ts';
import { PT_PACKAGES_RENDER, EN_PACKAGES_RENDER } from './packages-render.ts';
import { PT_PACKAGES_TOOLS, EN_PACKAGES_TOOLS } from './packages-tools.ts';
import { PT_PROPS_CORE, EN_PROPS_CORE } from './props-core.ts';
import { PT_PROPS_ELEMENTS_A, EN_PROPS_ELEMENTS_A } from './props-elements-a.ts';
import { PT_PROPS_ELEMENTS_B, EN_PROPS_ELEMENTS_B } from './props-elements-b.ts';
import { PT_PROPS_ELEMENTS_C, EN_PROPS_ELEMENTS_C } from './props-elements-c.ts';
import { PT_PROPS_OPTIONS, EN_PROPS_OPTIONS } from './props-options.ts';
import { PT_PROPS, EN_PROPS } from './props.ts';
import { PT_RENDER, EN_RENDER } from './render.ts';
import { PT_SCHEDULES_EXTRA, EN_SCHEDULES_EXTRA } from './schedules-extra.ts';
import { PT_SCHEDULES, EN_SCHEDULES } from './schedules.ts';
import { PT_SHELL_CHROME, EN_SHELL_CHROME } from './shell-chrome.ts';
import { PT_SHELL_RIBBON, EN_SHELL_RIBBON } from './shell-ribbon.ts';
import { PT_SHELL, EN_SHELL } from './shell.ts';
import { PT_STAIR, EN_STAIR } from './stair.ts';
import { PT_GUARDA_CORPO, EN_GUARDA_CORPO } from './guarda-corpo.ts';
import { PT_DIALOGS_OPENING_SHAPE, EN_DIALOGS_OPENING_SHAPE } from './dialogs-opening-shape.ts';
import { PT_DIALOGS_OPENING_SHAPE_LISTA, EN_DIALOGS_OPENING_SHAPE_LISTA } from './dialogs-opening-shape-lista.ts';
import { PT_MASSA, EN_MASSA } from './massa.ts';
import { PT_MASSA_PISOS, EN_MASSA_PISOS } from './massa-pisos.ts';
import { PT_MASSA_PAREDES, EN_MASSA_PAREDES } from './massa-paredes.ts';
import { PT_PAREDE_CORTINA, EN_PAREDE_CORTINA } from './parede-cortina-1.ts';
import { PT_STRUCTURAL, EN_STRUCTURAL } from './structural.ts';
import { PT_TAGGING, EN_TAGGING } from './tagging.ts';
import { PT_SUPLEMENTOS, EN_SUPLEMENTOS } from './suplementos.ts';
import { PT_SUPLEMENTOS_IO, EN_SUPLEMENTOS_IO } from './suplementos-io.ts';
import { PT_SUPUI, EN_SUPUI } from './suplementosUi.ts'; // SUPLEMENTOS (fase H)
import { PT_TOOLS, EN_TOOLS } from './tools.ts';
import { PT_TERRENO, EN_TERRENO } from './terreno.ts';
import { PT_TERRENO_VISTA, EN_TERRENO_VISTA } from './terreno-vista.ts';
import { PT_GRAVIDADE, EN_GRAVIDADE } from './gravidade.ts';
import { PT_GIZMO_MODOS, EN_GIZMO_MODOS } from './gizmo-modos.ts';
import { PT_TERRENO_TABELA, EN_TERRENO_TABELA } from './terreno-tabela.ts';
import { PT_LOTE_TABELA, EN_LOTE_TABELA } from './lote-tabela.ts';
import { PT_LOTE_UI, EN_LOTE_UI } from './lote-ui.ts';

export const PT_ALL = {
  ...PT_STRUCTURAL,
  ...PT_TAGGING,
  ...PT_SUPLEMENTOS,
  ...PT_SUPLEMENTOS_IO,
  ...PT_SUPUI,
  ...PT_GUARDA_CORPO,
  ...PT_DIALOGS_OPENING_SHAPE,
  ...PT_DIALOGS_OPENING_SHAPE_LISTA,
  ...PT_TERRENO,
  ...PT_TERRENO_VISTA,
  ...PT_GRAVIDADE,
  ...PT_GIZMO_MODOS,
  ...PT_TERRENO_TABELA,
  ...PT_LOTE_TABELA,
  ...PT_LOTE_UI,
  ...PT_MASSA,
  ...PT_MASSA_PISOS,
  ...PT_MASSA_PAREDES,
  ...PT_PAREDE_CORTINA,
  ...PT_BIBLIOTECA,
  ...PT_CANVAS,
  ...PT_CANVAS_NAV,
  ...PT_CANVAS_SHEET,
  ...PT_CANVAS_VIEWPORT,
  ...PT_COMMON,
  ...PT_DIALOGS,
  ...PT_DIALOGS_CAD,
  ...PT_DIALOGS_MISC,
  ...PT_DIALOGS_OPENING,
  ...PT_DIALOGS_STAIRS,
  ...PT_DIALOGS_TYPES,
  ...PT_DIALOGS_MATERIAIS,
  ...PT_EDITOR_CONTEXT,
  ...PT_EDITOR_STATUS,
  ...PT_ENGINE,
  ...PT_EXPORTS,
  ...PT_GEOM,
  ...PT_FURNITURE,
  ...PT_IO,
  ...PT_MISC_UI,
  ...PT_MODEL,
  ...PT_PACKAGES_ENGINE,
  ...PT_PACKAGES_ENGINE_SCHEDULES,
  ...PT_PACKAGES_IO,
  ...PT_PACKAGES_MODEL,
  ...PT_PACKAGES_RENDER,
  ...PT_PACKAGES_TOOLS,
  ...PT_PROPS,
  ...PT_PROPS_CORE,
  ...PT_PROPS_ELEMENTS_A,
  ...PT_PROPS_ELEMENTS_B,
  ...PT_PROPS_ELEMENTS_C,
  ...PT_PROPS_OPTIONS,
  ...PT_RENDER,
  ...PT_SCHEDULES,
  ...PT_SCHEDULES_EXTRA,
  ...PT_SHELL,
  ...PT_SHELL_CHROME,
  ...PT_SHELL_RIBBON,
  ...PT_STAIR,
  ...PT_TOOLS,
} as const;

export const EN_ALL: Record<keyof typeof PT_ALL, string> = {
  ...EN_STRUCTURAL,
  ...EN_TAGGING,
  ...EN_SUPLEMENTOS,
  ...EN_SUPLEMENTOS_IO,
  ...EN_SUPUI,
  ...EN_GUARDA_CORPO,
  ...EN_DIALOGS_OPENING_SHAPE,
  ...EN_DIALOGS_OPENING_SHAPE_LISTA,
  ...EN_TERRENO,
  ...EN_TERRENO_VISTA,
  ...EN_GRAVIDADE,
  ...EN_GIZMO_MODOS,
  ...EN_TERRENO_TABELA,
  ...EN_LOTE_TABELA,
  ...EN_LOTE_UI,
  ...EN_MASSA,
  ...EN_MASSA_PISOS,
  ...EN_MASSA_PAREDES,
  ...EN_PAREDE_CORTINA,
  ...EN_BIBLIOTECA,
  ...EN_CANVAS,
  ...EN_CANVAS_NAV,
  ...EN_CANVAS_SHEET,
  ...EN_CANVAS_VIEWPORT,
  ...EN_COMMON,
  ...EN_DIALOGS,
  ...EN_DIALOGS_CAD,
  ...EN_DIALOGS_MISC,
  ...EN_DIALOGS_OPENING,
  ...EN_DIALOGS_STAIRS,
  ...EN_DIALOGS_TYPES,
  ...EN_DIALOGS_MATERIAIS,
  ...EN_EDITOR_CONTEXT,
  ...EN_EDITOR_STATUS,
  ...EN_ENGINE,
  ...EN_EXPORTS,
  ...EN_GEOM,
  ...EN_FURNITURE,
  ...EN_IO,
  ...EN_MISC_UI,
  ...EN_MODEL,
  ...EN_PACKAGES_ENGINE,
  ...EN_PACKAGES_ENGINE_SCHEDULES,
  ...EN_PACKAGES_IO,
  ...EN_PACKAGES_MODEL,
  ...EN_PACKAGES_RENDER,
  ...EN_PACKAGES_TOOLS,
  ...EN_PROPS,
  ...EN_PROPS_CORE,
  ...EN_PROPS_ELEMENTS_A,
  ...EN_PROPS_ELEMENTS_B,
  ...EN_PROPS_ELEMENTS_C,
  ...EN_PROPS_OPTIONS,
  ...EN_RENDER,
  ...EN_SCHEDULES,
  ...EN_SCHEDULES_EXTRA,
  ...EN_SHELL,
  ...EN_SHELL_CHROME,
  ...EN_SHELL_RIBBON,
  ...EN_STAIR,
  ...EN_TOOLS,
};
