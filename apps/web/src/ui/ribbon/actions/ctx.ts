import type { Id, Project } from '@hestia/model';
import type { PerimeterModifyKind, ShortcutCommand, ToolOptions } from '@hestia/tools';
import type { DockLayout } from '../../../editor/dockLayout.ts';
import { editor } from '../../../editor/controller.ts';
import { useUi, type UiState } from '../../../editor/state.ts';
import type { Txt } from '../model.ts';

/** Estado que a faixa lê para decidir "pressionado" e "desabilitado". */
export interface RibbonCtx {
  tool: UiState['tool'];
  selection: Id[];
  view: UiState['view'];
  planKind: UiState['planKind'];
  areaPlanId: Id | null;
  /** Planta de disciplina ativa (só com `planKind` 'floor'); ausente ou null = planta padrão. */
  planViewId?: Id | null;
  levelId: Id;
  showGrid: boolean;
  showUnderlay: boolean;
  showRoofProjection: boolean;
  /** Mapa de corte e aterro ligado na planta (U2). */
  mapaCorteAterro: boolean;
  propsOpen: boolean;
  browserOpen: boolean;
  /** Dock de cada painel (Propriedades e Navegador). */
  sides: DockLayout['sides'];
  options: ToolOptions;
  p: Project;
  /** Pintura direta de faces no 3D ativa. */
  facePaintActive?: boolean;
  /** Modo da ferramenta de pintura de faces no 3D. */
  facePaintMode?: 'paint' | 'studioPick';
  /** Com o modo de perímetro aberto: o comando de Modificar ligado sobre o esboço (null = seleção de linhas). */
  perimetro?: { modify: PerimeterModifyKind | null; selecting?: boolean } | null;
}

export interface ActionDef {
  label: Txt;
  /** Rótulo alternativo quando `pressed` está ligado (ex.: Mostrar ↔ Ocultar armaduras). */
  labelOn?: Txt;
  icon: string;
  /** Explicação em uma frase (segunda linha do tooltip). */
  hint?: Txt;
  /** Comando de atalho por sequência (ex.: Criar semelhante = CS); o tooltip mostra a tecla atual. */
  shortcut?: ShortcutCommand;
  /** Atalho fixo com modificador (ex.: Ctrl+X), mostrado no tooltip sem entrar na configuração de sequências. */
  keys?: string;
  run: (arg?: string) => void;
  pressed?: (c: RibbonCtx) => boolean;
  /** Devolve o motivo quando a ação não pode rodar agora; `false` quando pode. */
  disabled?: (c: RibbonCtx) => Txt | false;
  /** Desenha o botão no estilo "em breve" (esmaecido), como os itens `soon`; vale junto com `disabled`. */
  emBreve?: () => boolean;
}

/** Contexto lido na hora do clique (os `run` nunca usam o valor de um render antigo). */
export function ctxNow(): RibbonCtx {
  const s = useUi.getState();
  const perim = editor.perimetro.view();
  return {
    tool: s.tool, selection: s.selection, view: s.view, planKind: s.planKind, areaPlanId: s.areaPlanId, planViewId: s.planViewId, levelId: s.levelId,
    showGrid: s.showGrid, showUnderlay: s.showUnderlay,
    showRoofProjection: s.showRoofProjection, mapaCorteAterro: s.mapaCorteAterro, propsOpen: s.propsOpen, browserOpen: s.browserOpen, sides: s.dock.sides, options: s.options, p: editor.project,
    facePaintActive: s.facePaint.active,
    facePaintMode: s.facePaint.mode,
    perimetro: perim.active ? { modify: perim.modify, selecting: perim.selecting === true } : null,
  };
}
