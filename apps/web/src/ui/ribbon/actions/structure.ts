import { footingTypeMap, isColumn, isElementoEstrutural, isFooting, isRamp, isStair, isWall, makeColumnSectionView, pileTypeMap, temArmaduraDefinida, type Id } from '@hestia/model';
import {
  criarGuardaCorpoDeEscada, criarGuardaCorpoDeRampa, mensagensDeGuardaCorpo, placeFootingsAtColumns, type ToolEnv,
} from '@hestia/tools';
import { pedirAlerta } from '../../../editor/alertaPrompt.ts';
import { editor } from '../../../editor/controller.ts';
import { t as translate, useI18n } from '../../../editor/i18n.ts';
import { useUi } from '../../../editor/state.ts';
import { alternarArmaduras, alternarIsolamentoArmaduras, getModoArmaduras } from '../../../editor/armadurasVisiveis.ts';
import { abrirTabelaFerros } from '../../../ui/tabelaFerros/tabelaFerrosStore.ts';
import { abrirResumoAco } from '../../../ui/resumoAco/resumoAcoStore.ts';
import { acaoEtiquetarArmaduras } from '../../../editor/armaduraChamadas.ts';
import { criarPranchaDetalhamento } from '../../../editor/pranchaDetalhamento.ts';
import { abrirDetalhamentoDaSelecao, elementoDetalhavelDe } from '../../../editor/detalhamentoAcoes.ts';
import { activateView } from '../../../editor/viewTabActions.ts';
import { numerarMarcasEstruturais } from '../../../editor/marcasEstruturais.ts';
import { acompanharInclinacao, definirTransicaoDaCadeia } from '../../../editor/wallTiltActions.ts';
import { escolherTipoLajeEstrutural } from '../../../editor/lajeEstrutural.ts';
import { ativarNegativaApoio, desativarNegativaApoio, useNegativaApoio } from '../../../editor/negativaApoio.ts';
import { t } from '../model.ts';
import { ctxNow, type ActionDef } from './ctx.ts';
import { openDialog, rampsIn, stairsIn, typeDialogFor, wallsIn } from './helpers.ts';

/** Estrutura, escadas, rampas, guarda-corpo e inclinação de parede. */
export const structureActions = {
  stairSketch: {
    label: t('Editar croqui', 'Edit Sketch'),
    icon: 'stair',
    hint: t('Edita o croqui da escada selecionada.', 'Edit the sketch of the selected stair.'),
    run: () => editor.setTool('stair'),
    disabled: (c) => (stairsIn(c).length === 1 ? false : t('Selecione uma única escada.', 'Select a single stair.')),
  },
  stairTypes: {
    label: t('Tipos de escada', 'Stair Types'),
    icon: 'type',
    run: () => {
      const s = stairsIn(ctxNow())[0];
      if (s) useUi.setState({ dialog: 'stairType', dialogArg: s.typeId });
    },
    disabled: (c) => (stairsIn(c).length > 0 ? false : t('Selecione uma escada.', 'Select a stair.')),
  },
  rampTypes: {
    label: t('Tipos de rampa', 'Ramp Types'),
    icon: 'type',
    run: () => {
      const r = rampsIn(ctxNow())[0];
      if (r) useUi.setState({ dialog: 'rampType', dialogArg: r.typeId });
    },
    disabled: (c) => (rampsIn(c).length > 0 ? false : t('Selecione uma rampa.', 'Select a ramp.')),
  },
  wallTilt: {
    label: t('Inclinar', 'Tilt'),
    icon: 'slope',
    hint: t('Inclina as paredes selecionadas pelo ângulo digitado (positivo: topo à esquerda de a→b).', 'Tilts the selected walls by the typed angle (positive: top to the left of a→b).'),
    run: openDialog('wallTilt'),
    disabled: (c) => (wallsIn(c).length > 0 ? false : t('Selecione paredes primeiro.', 'Select walls first.')),
  },
  tiltFollow: {
    label: t('Acompanhar inclinação', 'Follow tilt'),
    icon: 'slope',
    hint: t('Aplica a inclinação da primeira parede selecionada a toda a cadeia de paredes contínuas (sinal por sentido a→b), num só desfazer.', 'Applies the first selected wall tilt to its whole chain of continuous walls (sign per a→b direction), in a single undo.'),
    run: () => {
      const erro = acompanharInclinacao(editor.store, useUi.getState().selection);
      if (erro) useUi.setState({ status: erro });
    },
    disabled: (c) => (wallsIn(c).length > 0 ? false : t('Selecione paredes primeiro.', 'Select walls first.')),
  },
  tiltWedge: {
    label: t('Cunha', 'Wedge'),
    icon: 'slope',
    hint: t('Fecha com um prisma o degrau entre paredes contínuas de inclinações diferentes (alterna com o degrau aberto).', 'Closes with a prism the step between continuous walls of different tilts (toggles with the open step).'),
    run: () => {
      const sel = useUi.getState().selection;
      const ref = editor.project.elements[sel.find((id) => isWall(editor.project.elements[id])) ?? ''];
      const j = isWall(ref) ? ref.joinEnd : undefined;
      const erro = definirTransicaoDaCadeia(editor.store, sel, !(j?.transicao === 'cunha'));
      if (erro) useUi.setState({ status: erro });
    },
    disabled: (c) => (wallsIn(c).length > 0 ? false : t('Selecione paredes primeiro.', 'Select walls first.')),
  },
  railingForHost: {
    label: t('Guarda-corpo da escada ou rampa', 'Railing for stair or ramp'),
    icon: 'railing',
    hint: t('Cria um guarda-corpo nos dois lados da escada ou rampa selecionada.', 'Creates a railing on both sides of the selected stair or ramp.'),
    run: () => {
      const c = ctxNow();
      const lang = useI18n.getState().lang;
      const host = c.selection.map((id) => c.p.elements[id]).find((e) => isStair(e) || isRamp(e));
      if (!host) return;
      const env = {
        project: () => editor.project,
        exec: (cmd: Parameters<typeof editor.store.exec>[0]) => editor.store.exec(cmd, translate(lang, 'gc6a_undo_create')),
        setSelection: (ids: Id[]) => useUi.setState({ selection: ids }),
      };
      const msgs = mensagensDeGuardaCorpo(lang);
      const r = isStair(host) ? criarGuardaCorpoDeEscada(env, host.id, msgs) : criarGuardaCorpoDeRampa(env, host.id, msgs);
      if ('error' in r) pedirAlerta(r.error);
    },
    disabled: (c) => (c.selection.some((id) => isStair(c.p.elements[id]) || isRamp(c.p.elements[id])) ? false : t('Selecione uma escada ou uma rampa.', 'Select a stair or a ramp.')),
  },
  // Ferramentas interativas: o clique arma a colocação (pilar, viga, sapata). As ações `pilar.criar`,
  // `viga.criar` e `sapata.criar` são do agente e recebem a geometria pronta; não substituem o clique.
  armaduraNegativa: {
    label: t('Armadura negativa da laje', 'Slab negative reinforcement'),
    icon: 'rebar',
    hint: t(
      'Ajusta a armadura negativa da laje sobre a viga entre lajes ou na borda engastada do balanço: barras de cima que cruzam a viga; não altera a armadura da viga.',
      'Adjusts the slab negative reinforcement over the beam between slabs or on the fixed cantilever edge: top bars crossing the beam; does not change the beam reinforcement.',
    ),
    run: () => {
      if (useNegativaApoio.getState().ativo) {
        desativarNegativaApoio();
        return;
      }
      editor.setTool('select');
      ativarNegativaApoio();
    },
    pressed: () => useNegativaApoio.getState().ativo,
    disabled: (c) => (c.view === 'sheet' || c.view === 'face' || c.view === 'detalhe' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  lajeEstrutural: {
    label: t('Laje estrutural', 'Structural slab'),
    icon: 'slab',
    hint: t('Desenha uma laje estrutural com um tipo estrutural, no mesmo modo de contorno da ferramenta Laje.', 'Draws a structural slab with a structural type, in the same outline mode as the Slab tool.'),
    shortcut: 'slab',
    run: () => {
      const ui = useUi.getState();
      // Com um esboço aberto ou na planta de área, a mesma recusa das demais ferramentas vale antes de criar o tipo.
      if (editor.perimetro.ativo || (ui.planKind === 'area' && ui.view !== '3d')) {
        editor.setTool('slab');
        return;
      }
      const lang = useI18n.getState().lang;
      const escolhido = escolherTipoLajeEstrutural(editor.store, lang, ui.options.slabTypeId);
      if (ui.options.slabTypeId !== escolhido.typeId) {
        useUi.setState((s) => ({ options: { ...s.options, slabTypeId: escolhido.typeId } }));
      }
      editor.setTool('slab');
    },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  column: {
    label: t('Pilar', 'Column'),
    icon: 'column',
    hint: t('Insere um pilar estrutural no projeto.', 'Places a structural column in the project.'),
    run: () => editor.setTool('column'),
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  beam: {
    label: t('Viga', 'Beam'),
    icon: 'beam',
    hint: t('Desenha uma viga estrutural entre dois pontos.', 'Draws a structural beam between two points.'),
    run: () => editor.setTool('beam'),
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  footing: {
    label: t('Sapata', 'Footing'),
    icon: 'footing',
    hint: t('Insere uma sapata isolada sob um pilar ou livre no projeto.', 'Places an isolated footing under a column or free in the project.'),
    run: () => editor.setTool('footing'),
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  bloco: {
    label: t('Bloco', 'Pile cap'),
    icon: 'footing',
    hint: t('Coloca um bloco sob estaca com o tipo de bloco e abre o editor do tipo.', 'Places a pile cap with the pile cap type and opens the type editor.'),
    run: () => {
      const tipos = Object.values(footingTypeMap(editor.project));
      const id = (tipos.find((ft) => ft.shape === 'blocoEstaca') ?? tipos[0])?.id ?? 'ft_bloco_80x80';
      useUi.setState((s) => ({ options: { ...s.options, footingTypeId: id } }));
      editor.setTool('footing');
      useUi.setState({ dialog: 'footingType', dialogArg: id });
    },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  estaca: {
    label: t('Estaca', 'Pile'),
    icon: 'footing',
    hint: t('Coloca uma estaca isolada com o tipo de estaca e abre o editor do tipo.', 'Places a standalone pile with the pile type and opens the type editor.'),
    run: () => {
      const tipos = Object.values(pileTypeMap(editor.project));
      const id = tipos[0]?.id ?? 'pt_conc_30';
      useUi.setState((s) => ({ options: { ...s.options, pileTypeId: id } }));
      editor.setTool('pile');
      useUi.setState({ dialog: 'pileType', dialogArg: id });
    },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  structuralEditType: {
    label: t('Editar tipo', 'Edit Type'),
    icon: 'type',
    hint: t('Abre o diálogo de propriedades de tipo da seleção estrutural.', 'Opens the type properties dialog for structural selection.'),
    run: () => {
      const d = typeDialogFor(ctxNow());
      if (d) useUi.setState({ dialog: d.dialog, dialogArg: d.arg });
    },
    disabled: (c) => (typeDialogFor(c) ? false : t('Selecione um elemento com tipo, ou ative uma ferramenta de criação.', 'Select an element with a type.')),
  },
  structuralRotate90: {
    label: t('Girar 90°', 'Rotate 90°'),
    icon: 'rotate',
    hint: t('Gira 90 graus a rotação do pilar ou sapata (na colocação ou nos selecionados).', 'Rotates column or footing by 90 degrees.'),
    run: () => {
      const c = ctxNow();
      if (c.tool === 'column') {
        const cur = c.options.columnRotation ?? 0;
        useUi.setState((s) => ({ options: { ...s.options, columnRotation: (cur + Math.PI / 2) % (2 * Math.PI) } }));
        return;
      }
      if (c.tool === 'footing') {
        const cur = c.options.footingRotation ?? 0;
        useUi.setState((s) => ({ options: { ...s.options, footingRotation: (cur + Math.PI / 2) % (2 * Math.PI) } }));
        return;
      }
      const cols = c.selection.map((id) => c.p.elements[id]).filter(isColumn);
      const fts = c.selection.map((id) => c.p.elements[id]).filter(isFooting);
      for (const col of cols) {
        editor.store.exec({ type: 'updateElements', ids: [col.id], patch: { rotation: (col.rotation + Math.PI / 2) % (2 * Math.PI) } });
      }
      for (const ft of fts) {
        editor.store.exec({ type: 'updateElements', ids: [ft.id], patch: { rotation: (ft.rotation + Math.PI / 2) % (2 * Math.PI) } });
      }
    },
    disabled: (c) => {
      if (c.tool === 'column' || c.tool === 'footing') return false;
      const hasStructural = c.selection.some((id) => {
        const el = c.p.elements[id];
        return isColumn(el) || isFooting(el);
      });
      return hasStructural ? false : t('Selecione pilares ou sapatas para girar.', 'Select columns or footings to rotate.');
    },
  },
  armaduras: {
    label: t('Mostrar armaduras', 'Show reinforcement'),
    labelOn: t('Ocultar armaduras', 'Hide reinforcement'),
    icon: 'rebar',
    hint: t('Liga ou desliga a visualização nativa das armaduras no 3D e nos cortes/elevações 2D (sobreposta ao desenho).', 'Turns the native reinforcement preview on or off in 3D and 2D sections/elevations (overlaid on the drawing).'),
    run: () => { alternarArmaduras(); },
    pressed: () => getModoArmaduras() !== 'off',
  },
  isolarArmaduras: {
    label: t('Isolar armaduras', 'Isolate reinforcement'),
    icon: 'isolate',
    hint: t('Mostra só as barras de armadura no 3D e nos cortes/elevações 2D, escondendo o desenho normal (sem alterar o projeto).', 'Shows only the reinforcement bars in 3D and 2D sections/elevations, hiding the normal drawing (without changing the project).'),
    run: () => { alternarIsolamentoArmaduras(); },
    pressed: () => getModoArmaduras() === 'isolar',
  },
  numerarMarcasEstruturais: {
    label: t('Numerar marcas', 'Number marks'),
    icon: 'tag',
    hint: t('Preenche as marcas estruturais vazias dos elementos selecionados (P1, V2, S1…) mantendo a unicidade por tipo de elemento.', 'Fills empty structural marks on selected elements (P1, V2, S1…) keeping them unique per element kind.'),
    run: () => { numerarMarcasEstruturais(); },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  renumerarMarcasEstruturais: {
    label: t('Renumerar marcas…', 'Renumber marks…'),
    icon: 'tag',
    hint: t('Abre o diálogo de renumeração automática das marcas estruturais por convenção, com prévia e respeito às marcas fixas.', 'Opens the dialog to renumber structural marks by convention, with preview and fixed mark protection.'),
    run: () => { useUi.setState({ dialog: 'renumerarMarcas', dialogArg: null }); },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  tabelaFerros: {
    label: t('Tabela de ferros', 'Rebar schedule'),
    icon: 'rebar',
    hint: t('Abre a lista de posições N por elemento, o resumo de aço, a exportação CSV e a colocação da tabela na prancha.', 'Opens the N position list per element, the steel summary, CSV export and placing the schedule on a sheet.'),
    run: () => { abrirTabelaFerros(); },
  },
  resumoAco: {
    label: t('Resumo de aço', 'Steel summary'),
    icon: 'rebar',
    hint: t('Abre o resumo de aço do projeto: peso total e por bitola das armaduras que você montou.', 'Opens the project steel summary: total and per bar size weight of the reinforcement you defined.'),
    run: () => { abrirResumoAco(); },
  },
  abrirDetalhamento: {
    label: t('Abrir detalhamento', 'Open detailing'),
    icon: 'detail',
    hint: t('Abre a aba de detalhamento da peça selecionada: elevação, seções, barras desdobradas e tabela de ferros.', 'Opens the detailing tab of the selected element: elevation, sections, bent bar shapes and bar schedule.'),
    run: () => { abrirDetalhamentoDaSelecao(editor.project, useUi.getState().selection); },
    disabled: (c) => (elementoDetalhavelDe(c.p, c.selection) ? false : t('Selecione um elemento estrutural.', 'Select a structural element.')),
  },
  pranchaDetalhamento: {
    label: t('Criar prancha de detalhamento', 'Create detailing sheet'),
    icon: 'sheet',
    hint: t('Monta as pranchas por tipo e pavimento (fundação, pilares, vigas e lajes) com o detalhamento de cada peça, peças iguais num desenho só, a tabela de ferros e o resumo de aço. Sem cálculo nem verificação de norma.', 'Builds the sheets by type and level (foundation, columns, beams and slabs) with each element detail, equal elements in a single drawing, the bar schedules and the steel summary. No calculation or code checking.'),
    run: () => {
      const lang = useI18n.getState().lang;
      try {
        const st = useUi.getState();
        const ids = st.selection.filter((id) => {
          const e = editor.project.elements[id];
          return !!e && isElementoEstrutural(e) && (e.kind === 'slab' || temArmaduraDefinida(editor.project, e));
        });
        if (st.selection.length > 0 && ids.length === 0) throw new Error(translate(lang, 'dph_err_none'));
        const r = criarPranchaDetalhamento(editor.store, ids.length > 0 ? { ids } : {});
        activateView({ kind: 'sheet', sheetId: r.sheetId });
        useUi.setState({ status: r.viewports > 0 ? { key: 'dph_status_created', args: { n: r.viewports } } : { key: 'det031_ja_na_prancha' } });
      } catch (e) {
        useUi.setState({ status: e instanceof Error ? e.message : translate(lang, 'dph_err_no_space') });
      }
    },
  },
  etiquetarArmaduras: {
    label: t('Etiquetar armaduras', 'Tag reinforcement'),
    icon: 'rebar',
    hint: t(
      'Cria as chamadas de cada posição N (quantidade, bitola, espaçamento e comprimento) e as cotas de cobrimento e espaçamento na vista ativa. Etiqueta os elementos selecionados ou, sem seleção estrutural, todas as armaduras da vista.',
      'Creates the callouts for each N position (quantity, bar size, spacing and length) and the cover and spacing dimensions in the active view. Tags the selected elements or, with no structural selection, every reinforcement in the view.',
    ),
    run: () => { acaoEtiquetarArmaduras(); },
    disabled: (c) => (c.view === 'sheet' || c.view === '3d' || c.view === 'face' ? t('Não vale para pranchas nem para a vista 3D.', 'Not available for sheets or the 3D view.') : false),
  },
  columnSection: {
    label: t('Seção horizontal de pilar', 'Horizontal column section'),
    icon: 'column',
    hint: t('Cria uma vista opcional de seção horizontal do pilar selecionado (detalhe 1:20 com cotas de cobrimento).', 'Creates an optional horizontal section view of the selected column (1:20 detail with cover dimensions).'),
    run: () => {
      const c = ctxNow();
      const col = c.selection.map((id) => c.p.elements[id]).find(isColumn) ?? Object.values(c.p.elements).find(isColumn);
      const lang = useI18n.getState().lang;
      if (!col) {
        useUi.setState({ status: translate(lang, 'str_column_section_none') });
        return;
      }
      const view = makeColumnSectionView(c.p, col.id, { lang });
      if (!view) return;
      editor.store.exec({ type: 'addView', view }, translate(lang, 'str_column_section_undo'));
      editor.openSection(view.id);
      useUi.setState({ status: translate(lang, 'str_column_section_created') });
    },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  footingAtColumns: {
    label: t('Nos pilares', 'At Columns'),
    icon: 'footing',
    hint: t('Insere sapatas isoladas alinhadas aos pilares do nível ativo.', 'Places isolated footings aligned to columns on the active level.'),
    run: () => {
      const c = ctxNow();
      const selectedColIds = c.selection.filter((id) => isColumn(c.p.elements[id]));
      const env = {
        project: () => editor.project,
        levelId: () => useUi.getState().levelId,
        options: () => useUi.getState().options,
        transaction: (label: string, fn: () => void) => editor.store.transaction(label, fn),
        exec: (cmd: Parameters<typeof editor.store.exec>[0]) => editor.store.exec(cmd),
        setSelection: (ids: Id[]) => useUi.setState({ selection: ids }),
        say: (msg: string) => useUi.setState({ status: msg }),
      } as unknown as ToolEnv;
      placeFootingsAtColumns(env, selectedColIds.length > 0 ? selectedColIds : undefined);
    },
  },
} satisfies Record<
  'stairSketch' | 'stairTypes' | 'rampTypes' | 'wallTilt' | 'tiltFollow' | 'tiltWedge' | 'railingForHost' | 'lajeEstrutural' | 'armaduraNegativa' | 'column'
  | 'beam' | 'footing' | 'bloco' | 'estaca' | 'structuralEditType' | 'structuralRotate90' | 'columnSection' | 'footingAtColumns' | 'armaduras' | 'isolarArmaduras' | 'numerarMarcasEstruturais' | 'renumerarMarcasEstruturais' | 'tabelaFerros' | 'resumoAco' | 'pranchaDetalhamento' | 'etiquetarArmaduras' | 'abrirDetalhamento',
  ActionDef
>;
