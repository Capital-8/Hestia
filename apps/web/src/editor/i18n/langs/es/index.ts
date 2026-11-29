/** Agrega os dicionários espanhóis por área. Gerado/atualizado conforme cada shard recebe ES_*. */
import { ES_SHELL_RIBBON } from '../../areas/shell-ribbon.ts';
import { ES_MISC_UI } from '../../areas/misc-ui.ts';
import { ES_SCHEDULES_EXTRA } from '../../areas/schedules-extra.ts';
import { ES_CANVAS_VIEWPORT } from '../../areas/canvas-viewport.ts';
import { ES_PACKAGES_RENDER } from '../../areas/packages-render.ts';
import { ES_RENDER } from '../../areas/render.ts';
import { ES_DIALOGS_STAIRS } from '../../areas/dialogs-stairs.ts';
import { ES_PACKAGES_ENGINE_SCHEDULES } from '../../areas/packages-engine-schedules.ts';
import { ES_CANVAS_SHEET } from '../../areas/canvas-sheet.ts';
import { ES_PROPS_ELEMENTS_C } from '../../areas/props-elements-c.ts';
import { ES_CANVAS_NAV } from '../../areas/canvas-nav.ts';
import { ES_PACKAGES_ENGINE } from '../../areas/packages-engine.ts';
import { ES_SHELL_CHROME } from '../../areas/shell-chrome.ts';
import { ES_PROPS_ELEMENTS_B } from '../../areas/props-elements-b.ts';
import { ES_EDITOR_STATUS } from '../../areas/editor-status.ts';
import { ES_PROPS_ELEMENTS_A } from '../../areas/props-elements-a.ts';
import { ES_PROPS_CORE } from '../../areas/props-core.ts';
import { ES_DIALOGS_MISC } from '../../areas/dialogs-misc.ts';
import { ES_PACKAGES_MODEL } from '../../areas/packages-model.ts';
import { ES_DIALOGS_TYPES } from '../../areas/dialogs-types.ts';
import { ES_DIALOGS_MATERIAIS } from '../../areas/dialogs-materiais-idiomas.ts';
import { ES_DIALOGS_OPENING } from '../../areas/dialogs-opening.ts';
import { ES_DIALOGS_CAD } from '../../areas/dialogs-cad.ts';
import { ES_EDITOR_CONTEXT } from '../../areas/editor-context.ts';
import { ES_PROPS_OPTIONS } from '../../areas/props-options.ts';
import { ES_PACKAGES_IO } from '../../areas/packages-io.ts';
import { ES_BIBLIOTECA } from '../../areas/biblioteca.ts';
import { ES_GUARDA_CORPO } from '../../areas/guarda-corpo.ts';
import { ES_DIALOGS_OPENING_SHAPE } from '../../areas/dialogs-opening-shape.ts';
import { ES_DIALOGS_OPENING_SHAPE_LISTA } from '../../areas/dialogs-opening-shape-lista.ts';
import { ES_TERRENO } from '../../areas/terreno.ts';
import { ES_TERRENO_VISTA } from '../../areas/terreno-vista.ts';
import { ES_GRAVIDADE } from '../../areas/gravidade.ts';
import { ES_GIZMO_MODOS } from '../../areas/gizmo-modos.ts';
import { ES_TERRENO_TABELA } from '../../areas/terreno-tabela.ts';
import { ES_LOTE_TABELA } from '../../areas/lote-tabela.ts';
import { ES_LOTE_UI } from '../../areas/lote-ui.ts';
import { ES_MASSA } from '../../areas/massa.ts';
import { ES_MASSA_PISOS } from '../../areas/massa-pisos.ts';
import { ES_MASSA_PAREDES } from '../../areas/massa-paredes.ts';
import { ES_SUPLEMENTOS } from '../../areas/suplementos.ts';
import { ES_SUPLEMENTOS_IO } from '../../areas/suplementos-io.ts';
import { ES_SUPUI } from '../../areas/suplementosUi.ts'; // SUPLEMENTOS (fase H)
import { ES_PAREDE_CORTINA } from '../../areas/parede-cortina-1.ts';
import { ES_STRUCTURAL } from '../../areas/structural.ts';
import { ES_TAGGING } from '../../areas/tagging.ts';
import { ES_FURNITURE } from '../../areas/furniture.ts';

export const ES_ALL = {
  ...ES_STRUCTURAL,
  ...ES_TAGGING,
  ...ES_GUARDA_CORPO,
  ...ES_DIALOGS_OPENING_SHAPE,
  ...ES_DIALOGS_OPENING_SHAPE_LISTA,
  ...ES_TERRENO,
  ...ES_TERRENO_VISTA,
  ...ES_GRAVIDADE,
  ...ES_GIZMO_MODOS,
  ...ES_TERRENO_TABELA,
  ...ES_LOTE_TABELA,
  ...ES_LOTE_UI,
  ...ES_MASSA,
  ...ES_MASSA_PISOS,
  ...ES_MASSA_PAREDES,
  ...ES_SUPLEMENTOS,
  ...ES_SUPLEMENTOS_IO,
  ...ES_SUPUI,
  ...ES_PAREDE_CORTINA,
  ...ES_SHELL_RIBBON,
  ...ES_MISC_UI,
  ...ES_SCHEDULES_EXTRA,
  ...ES_CANVAS_VIEWPORT,
  ...ES_PACKAGES_RENDER,
  ...ES_RENDER,
  ...ES_DIALOGS_STAIRS,
  ...ES_PACKAGES_ENGINE_SCHEDULES,
  ...ES_CANVAS_SHEET,
  ...ES_PROPS_ELEMENTS_C,
  ...ES_CANVAS_NAV,
  ...ES_PACKAGES_ENGINE,
  ...ES_SHELL_CHROME,
  ...ES_PROPS_ELEMENTS_B,
  ...ES_EDITOR_STATUS,
  ...ES_PROPS_ELEMENTS_A,
  ...ES_PROPS_CORE,
  ...ES_DIALOGS_MISC,
  ...ES_PACKAGES_MODEL,
  ...ES_DIALOGS_TYPES,
  ...ES_DIALOGS_MATERIAIS,
  ...ES_DIALOGS_OPENING,
  ...ES_DIALOGS_CAD,
  ...ES_EDITOR_CONTEXT,
  ...ES_PROPS_OPTIONS,
  ...ES_PACKAGES_IO,
  ...ES_BIBLIOTECA,
  ...ES_FURNITURE,
};
