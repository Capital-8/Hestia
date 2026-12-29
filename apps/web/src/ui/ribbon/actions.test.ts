import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '@hestia/action-api';
import { areaPlanOf, createEmptyProject, makeLevel, makeRoom, makeWall, type UnitsSettings } from '@hestia/model';
import { createAreaPlanAction } from '../../editor/areaPlanActions.ts';
import { editor } from '../../editor/controller.ts';
import { t as translate, useI18n } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { ACTIONS } from './actions.ts';
import { applyAutoDimensions, tagMissingRooms } from './actions/annotate.ts';
import { applyUnits, createLevel, renameLevel } from './actions/project.ts';
import { createSheet } from './actions/sheets.ts';
import type { Txt } from './model.ts';

/** Registro mockado: a ponte da faixa não deve importar o host real (nem aplicar comandos por conta própria). */
const registro = vi.hoisted(() => ({
  chamadas: [] as Array<{ id: string; params: unknown }>,
  resposta: {} as ActionResult | ((id: string, params: unknown) => ActionResult),
}));

vi.mock('../../actions/registry.ts', () => ({
  run: (id: string, params: unknown) => {
    registro.chamadas.push({ id, params });
    const resposta = registro.resposta;
    return Promise.resolve(typeof resposta === 'function' ? resposta(id, params) : resposta);
  },
}));

const pt = (x: Txt): string => (typeof x === 'string' ? x : x.pt);
const en = (x: Txt): string => (typeof x === 'string' ? x : x.en);

beforeEach(() => {
  editor.store.load(createEmptyProject('Teste'));
  useUi.setState({ dialog: null, dialogArg: null, selection: [], view: 'plan', planKind: 'floor', areaPlanId: null, levelId: 'lv_0' });
  registro.chamadas.length = 0;
  registro.resposta = {};
});

describe('ações de projeto migradas para o registro', () => {
  it('o diálogo de unidades chama `projeto.unidades` e aplica o comando devolvido', async () => {
    const units: UnitsSettings = { length: { unit: 'cm', decimals: 1 } };
    registro.resposta = { commands: [{ type: 'setSettings', patch: { units } }] };
    await applyUnits(units);
    expect(registro.chamadas).toEqual([{ id: 'projeto.unidades', params: { units } }]);
    expect(editor.store.project.settings.units).toEqual(units);
  });

  it('"Restaurar padrões" (rascunho igual ao padrão) não chama ação: o registro não aceita `units` vazio', async () => {
    editor.store.exec({ type: 'setSettings', patch: { units: { length: { unit: 'cm', decimals: 1 } } } });
    registro.chamadas.length = 0;
    await applyUnits(undefined);
    expect(registro.chamadas).toHaveLength(0);
    expect(editor.store.project.settings.units).toBeUndefined();
  });

  it('"Novo nível" chama `nivel.criar` e grava num passo de desfazer do diálogo', async () => {
    const novo = makeLevel({ id: 'lv_novo', name: 'Cobertura', elevation: 6 });
    registro.resposta = { commands: [{ type: 'upsertLevel', level: novo }] };
    await createLevel('Cobertura', 6);
    expect(registro.chamadas).toEqual([{ id: 'nivel.criar', params: { name: 'Cobertura', elevation: 6 } }]);
    expect(editor.store.project.levels.some((l) => l.id === 'lv_novo')).toBe(true);
    expect(editor.store.undoLabel).toBe(translate(useI18n.getState().lang, 'dlm_undo_level_new'));
    editor.store.undo();
    expect(editor.store.project.levels.some((l) => l.id === 'lv_novo')).toBe(false);
  });

  it('renomear a linha do diálogo de níveis chama `nivel.editar`', async () => {
    const alvo = editor.store.project.levels[1]!;
    registro.resposta = { commands: [{ type: 'upsertLevel', level: { ...alvo, name: 'Pavimento tipo' } }] };
    await renameLevel(alvo.id, 'Pavimento tipo');
    expect(registro.chamadas).toEqual([{ id: 'nivel.editar', params: { levelId: alvo.id, name: 'Pavimento tipo' } }]);
    expect(editor.store.project.levels.find((l) => l.id === alvo.id)?.name).toBe('Pavimento tipo');
  });

  it('a ponte não inventa comandos: sem resultado, nada é gravado', async () => {
    await applyUnits({});
    await createLevel('Sem comando', 3);
    expect(editor.store.project.levels.some((l) => l.name === 'Sem comando')).toBe(false);
  });
});

describe('ações de anotação migradas para o registro', () => {
  it('o diálogo de cotas automáticas chama `cotas.automaticas` e aplica o lote num passo de desfazer', async () => {
    const dimension = { id: 'd1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 0.6 };
    registro.resposta = { commands: [{ type: 'addDimension', levelId: 'lv_0', dimension }] };
    await applyAutoDimensions({ lados: 'sul', geral: true, somenteExternas: true });
    expect(registro.chamadas).toEqual([{
      id: 'cotas.automaticas',
      params: { levelId: 'lv_0', lados: 'sul', geral: true, somenteExternas: true },
    }]);
    expect(editor.store.project.levels[0]!.dimensions).toHaveLength(1);
    expect(editor.store.undoLabel).toBe('eds_undo_auto_dimensions');
  });

  it('na planta de área as cotas vão com `planId` e o status fala da planta', async () => {
    useUi.setState({ planKind: 'area', areaPlanId: 'ap_1' });
    await applyAutoDimensions({ geral: true });
    expect(registro.chamadas[0]?.params).toEqual({ levelId: 'lv_0', planId: 'ap_1', geral: true });
    expect(useUi.getState().status).toEqual({ key: 'eds_msg_auto_dimensions_none' });
  });

  it('"Etiquetar todos" da planta de área chama `etiqueta.ambiente` por ambiente sem etiqueta', async () => {
    const pontos = [{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 0 }];
    pontos.forEach((a, i) => {
      const b = pontos[(i + 1) % pontos.length]!;
      editor.store.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }) });
    });
    editor.store.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 2.5 } }) });
    const planId = createAreaPlanAction(editor.store, 'lv_0');
    registro.resposta = (_id: string, params: unknown) => {
      const p = params as { planId: string; roomId: string };
      const tag = { id: `tag_${p.roomId}`, planId: p.planId, roomId: p.roomId, at: { x: 2, y: 2.5 }, orientation: 'horizontal', leader: 'none', fields: ['name'], visible: true };
      return { commands: [{ type: 'addRoomTag', planId: p.planId, tag }] };
    };
    await tagMissingRooms(planId);
    expect(registro.chamadas.map((c) => c.id)).toEqual(['etiqueta.ambiente']);
    expect(registro.chamadas[0]?.params).toMatchObject({ planId, roomId: 'r1' });
    expect(areaPlanOf(editor.store.project, planId)!.tags).toHaveLength(1);
    expect(editor.store.undoLabel).toBe('eds_undo_tag_rooms');
    expect(useUi.getState().status).toEqual({ key: 'shr_status_rooms_tagged_one', args: { n: 1 } });
  });

  it('sem ambiente por etiquetar, nada é chamado no registro', async () => {
    const planId = createAreaPlanAction(editor.store, 'lv_0');
    await tagMissingRooms(planId);
    expect(registro.chamadas).toHaveLength(0);
    expect(useUi.getState().status).toEqual({ key: 'shr_status_rooms_all_tagged' });
  });
});

describe('ações de prancha migradas para o registro', () => {
  it('o botão Prancha chama `prancha.criar` com o carimbo de antes e abre a prancha criada', async () => {
    const lang = useI18n.getState().lang;
    const sheet = {
      id: 'sht_1', number: 'A-101', name: translate(lang, 'cvs_new_sheet'), size: 'A3' as const, orientation: 'landscape' as const, margin: 10,
      titleBlock: { project: 'Teste', client: '', author: '', date: '22/11/2026', revision: '0' }, viewports: [],
    };
    registro.resposta = { commands: [{ type: 'addSheet', sheet }], result: { id: sheet.id } };
    await createSheet();
    expect(registro.chamadas).toHaveLength(1);
    const { id, params } = registro.chamadas[0]!;
    expect(id).toBe('prancha.criar');
    expect(params).toMatchObject({
      name: translate(lang, 'cvs_new_sheet'),
      titleBlock: { project: 'Teste', client: '', author: '', revision: '0' },
    });
    expect(editor.store.project.sheets).toHaveLength(1);
    expect(useUi.getState().view).toBe('sheet');
    expect(useUi.getState().status).toEqual({ key: 'shr_status_sheet_created' });
  });
});

describe('ações ainda não migradas continuam abrindo o diálogo', () => {
  it.each([
    ['cotasAuto', 'cotasAuto'],
    ['dimensionFamilies', 'dimensionFamilies'],
    ['tagFamilies', 'tagFamilies'],
    ['materials', 'materials'],
    ['levels', 'levels'],
    ['units', 'units'],
    ['lineWeights', 'lineWeights'],
    ['wallTilt', 'wallTilt'],
    ['publishSheets', 'publish'],
  ] as const)('%s abre o diálogo "%s"', (acao, dialogo) => {
    useUi.setState({ dialog: null, dialogArg: null });
    ACTIONS[acao].run();
    expect(useUi.getState().dialog).toBe(dialogo);
  });
});

describe('paridade da faixa: rótulos, atalhos e composição', () => {
  it('rótulos e atalhos das ações tocadas pela migração não mudaram', () => {
    expect(pt(ACTIONS.units.label)).toBe('Unidades do projeto');
    expect(en(ACTIONS.units.label)).toBe('Project Units');
    expect(ACTIONS.units.icon).toBe('type');
    expect(ACTIONS.units.shortcut).toBe('unidades');
    expect(pt(ACTIONS.levels.label)).toBe('Gerenciar níveis');
    expect(ACTIONS.levels.icon).toBe('level');
    expect(pt(ACTIONS.createSimilar.label)).toBe('Criar semelhante');
    expect(ACTIONS.createSimilar.shortcut).toBe('createSimilar');
    expect(ACTIONS.copySelection.keys).toBe('Ctrl+C');
    expect(ACTIONS.cutSelection.keys).toBe('Ctrl+X');
    expect(ACTIONS.pasteAligned.keys).toBe('Ctrl+V');
    expect(pt(ACTIONS.editPerimeter.label)).toBe('Editar perímetro');
  });

  it('a composição por área mantém exatamente as 202 ações (nenhuma some nem duplica)', () => {
    expect(Object.keys(ACTIONS).sort()).toEqual([...IDS_DA_FAIXA, ...IDS_MEP029_FRENTE_D].sort());
    for (const [id, def] of Object.entries(ACTIONS)) {
      expect(def.label, id).toBeTruthy();
      expect(def.icon, id).toBeTruthy();
      expect(typeof def.run, id).toBe('function');
    }
  });
});

/** 0.2.9, frente D (RC11, registrado em ESTADO.md): plantas por disciplina (M61) e os botões do painel Incêndio (M94 a M98). */
// Inventário atualizado (dono 11/12): ação nova 'ligarTodasPortas' (faixa e menu de contexto).
const IDS_MEP029_FRENTE_D = [
  'ligarTodasPortas',
  'plantaHidro', 'plantaEletrico', 'plantaHvac', 'incendioPreparar', 'incendioAdicionarDisciplina',
  // M94
  'incExtintorPqs4', 'incExtintorPqs6', 'incExtintorPqs12', 'incExtintorCo2_4', 'incExtintorCo2_6', 'incExtintorAgua10',
  'incPlacaSaida', 'incPlacaExtintor', 'incPlacaHidrante', 'incPlacaAlarme', 'incPlacaSeta', 'incMostrarCobertura', 'incConferirExtintores',
  // M98
  'incSugerirPlacas', 'incLegendaPlacas', 'incConferirRotas',
  // 0.3.1: plano de emergência e detalhes do preventivo
  'incPlanoEmergencia', 'incVoceAqui', 'incPontoEncontro',
  // M95
  'incHidranteAbrigo', 'incHidranteMangotinho', 'incHidranteRecalque', 'incMostrarAlcance', 'incConferirHidrantes',
  // M96
  'incConferirChuveiros',
  // M62
  'proximoPasso',
  // M97
  'incDetectorFumaca', 'incDetectorTemperatura', 'incAcionador', 'incAvisador', 'incCentralAlarme', 'incBlocoEmergencia', 'incConferirAlarme', 'incQuantitativoPreventivo',
  // 0.3.0: abrigo de gás, ventilação permanente e suporte de extintor (colocar)
  'incAbrigoGas1', 'incAbrigoGas2', 'incAbrigoGas4', 'incVentilacaoPar', 'incVentilacaoUnica',
  'incSuporteExtintorParede', 'incSuporteExtintorPiso',
  // premissa atualizada: liberado pelo dono 12/12 (aba Analisar e menu de contexto do Tubo/Eletroduto)
  'aplicarBitola', 'caixaPassagem', 'diagramaUnifilar', 'editarSistemaMep', 'reaplicarTipo',
] as const;

/** Ids da faixa antes da extração por área (paridade da composição); `penSets` e `lightFixture` vieram da release 0.2.8; as 12 do MEP (famílias por sistema, circuitos, quantitativos, etiquetas, navegador e verificar rede) da junção 0.2.9. */
const IDS_DA_FAIXA = [
  'lineStyles', 'familiasHidro', 'familiasEletrico', 'familiasHvac', 'familiasEstrutura', 'catalogoMep', 'circuitos',
  'quantitativosEletricos', 'quadroDeCargas', 'notasProjeto', 'tabelasDimensionamento', 'pecasDoTipo', 'aparelhoSanitario', 'quantitativosHidraulicos', 'etiquetasMep', 'navegadorSistemas', 'verificarRede',
  'cotasAuto', 'dimensionFamilies', 'tagFamilies', 'numberMarks', 'tagRoom', 'typeProps',
  'properties', 'browser', 'propsSide', 'tagAll', 'wallTags', 'browserSide', 'resetDock',
  'sameType', 'sameName', 'createSimilar', 'groupComponents', 'ungroupComponents', 'moveLevel', 'editPerimeter',
  'copySelection', 'cutSelection', 'pasteAligned', 'syncLinked', 'unlinkLinked', 'pasteAlignedLevels', 'delete',
  'zoomFit', 'thinLines', 'grid', 'underlay', 'roofProjection', 'showMass', 'pisosDaMassa', 'paredesDaMassa',
  'graphicsVisibility', 'view3d', 'renderLive', 'renderGallery', 'genElevations',
  'attachWallsBelowRoof',
  'newSheet', 'addViewSheet', 'publishSheets', 'sheetsPerLevel',
  'materials', 'externalTools', 'pluginManager', 'importCad', 'importFurniture', 'myBlocks', 'manageCad',
  'levels', 'levelTool', 'lineWeights', 'penSets', 'units', 'shortcutsConfig', 'shortcuts',
  'familyEditor', 'componentLibrary', 'componentBudget', 'componentRun', 'lightFixture',
  'pontoTomada', 'pontoTomadaDupla', 'pontoTomadaEspecifica', 'pontoInterruptor', 'pontoInterruptorParalelo',
  'pontoTv', 'pontoDados', 'pontoTelefone', 'pontoSensor', 'pontoQuadro', 'conferirEletrica',
  'schedWalls', 'schedFloors', 'schedSlabs', 'schedCeilings', 'schedRoofs', 'schedStairs', 'schedRamps',
  'schedRooms', 'schedOpenings', 'schedMass', 'schedVegetacao',
  'stairSketch', 'stairTypes', 'rampTypes', 'wallTilt', 'tiltFollow', 'tiltWedge', 'railingForHost', 'armaduras', 'isolarArmaduras', 'numerarMarcasEstruturais', 'renumerarMarcasEstruturais', 'tabelaFerros', 'resumoAco', 'pranchaDetalhamento', 'etiquetarArmaduras', 'abrirDetalhamento',
  'terrenoPontos', 'terrenoCurvas', 'regiaoSubdivisao', 'regiaoPlataforma', 'regiaoPlataformaElemento',
  'regiaoNivelada', 'loteDesenhar', 'lotePorTabela', 'indicesLote', 'importTerreno', 'editTerreno',
  'localizacao', 'corteAterro', 'mapaCorteAterro',
  'schedColumns', 'schedBeams', 'schedFootings', 'lajeEstrutural', 'armaduraNegativa', 'column', 'beam', 'footing', 'bloco', 'estaca',
  'structuralEditType', 'structuralRotate90', 'columnSection', 'footingAtColumns', 'paintFace3d', 'openFaceStudio',
  'collabSession', 'collabShare', 'collabJoin', 'collabPeers', 'collabSync', 'collabActivity', 'collabWorksets',
] as const;
