import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, estatisticasLegendaEletrica, familiaDaBiblioteca, projectSheets, sheetInnerBox, sheetOf, zerarEstatisticasLegendaEletrica, type Component, type Project } from '@hestia/model';
import { buildSheetDrawList, buildSheetLayers, mepSheetSizeMm, sheetCacheStats } from '@hestia/render';
import { t, useI18n, type Lang } from './i18n.ts';
import { addViewsAction, contentSizeMm } from './sheetInsert.ts';
import { addSheetAction, changeSheetAction, duplicateSheetCommand, moveViewportAction, resizeViewportAction, toggleViewportLockAction } from './sheetActions.ts';
import { alignViewportsAction } from './sheetAlign.ts';
import { inserirLegendaDePlacas, legendaDePlacasDoNivel } from './legendaPlacas.ts';
import { useUi } from './state.ts';

/*
 * Legenda elétrica e legenda de placas em A3 paisagem: a legenda reflui em colunas (altura máxima 250 mm), mantendo
 * letra e símbolo em mm de papel; quando ainda não cabe, divide em elétrica / incêndio+sinalização; só então recusa,
 * dizendo o tamanho necessário e a área útil. Nenhuma prancha vazia fica criada numa falha.
 */

const ELETRICAS = [
  'fam_tomada_2p_t', 'fam_tomada_dupla', 'fam_tomada_especifica', 'fam_interruptor_simples',
  'fam_interruptor_paralelo', 'fam_ponto_tv', 'fam_ponto_dados', 'fam_ponto_telefone',
  'fam_sensor_presenca', 'fam_quadro_distribuicao_eletrico', 'fam_caixa_4x2', 'fam_caixa_4x4',
  'fam_caixa_octogonal', 'fam_caixa_passagem',
];

const INCENDIO = [
  'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua', 'fam_inc_hidrante_abrigo',
  'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque', 'fam_inc_sprinkler_pendente',
  'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_acionador_manual',
  'fam_inc_avisador_sonoro', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia',
  'fam_inc_abrigo_gas', 'fam_inc_ventilacao_permanente', 'fam_inc_suporte_extintor',
];

const ABS = { x: 1, y: 1, z: 0, rotation: 0, mirrored: false } as const;

function componente(id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order, mark: id, ...ABS, ...extra };
}

/** Projeto com a legenda completa (elétrica com variantes + incêndio + placas) e possíveis famílias elétricas extras. */
function cenaProjeto(extrasEletricos = 0): Project {
  const p = createEmptyProject('legenda');
  const fam = (id: string) => {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    return structuredClone(f);
  };
  let order = 1;
  const elementos: Record<string, Component> = {};
  const familias: NonNullable<Project['componentFamilies']> = {};
  const add = (id: string, familyId: string, extra: Partial<Component> = {}) => {
    elementos[id] = componente(id, familyId, order++, extra);
  };
  for (const id of ELETRICAS) {
    familias[id] = fam(id);
    add(`e_${id}`, id);
  }
  // Três variantes de altura nas tomadas (baixa, média, alta): linhas distintas na legenda.
  for (const id of ELETRICAS.slice(0, 3)) {
    for (const [sufixo, hInst] of [['b', 300], ['m', 1200], ['a', 2000]] as const) {
      add(`e_${id}_${sufixo}`, id, { values: { hInst } });
    }
  }
  for (const id of INCENDIO) {
    familias[id] = fam(id);
    add(`i_${id}`, id);
  }
  const placa = fam('fam_inc_placa_saida');
  familias[placa.id] = placa;
  let nPlaca = 0;
  for (const tecnologia of ['fotoluminescente', 'iluminada']) {
    for (const face of ['simples', 'dupla']) {
      add(`p_${nPlaca++}`, placa.id, {
        typeId: 'p300',
        values: { conteudo: 'saida_direita', tecnologia, face },
      });
    }
  }
  if (extrasEletricos > 0) {
    const base = fam('fam_tomada_2p_t');
    for (let i = 0; i < extrasEletricos; i++) {
      const id = `fam_extra_${i}`;
      familias[id] = { ...structuredClone(base), id, nome: `Extra ${i}` };
      add(`x_${i}`, id);
    }
  }
  p.componentFamilies = familias;
  p.elements = { ...p.elements, ...elementos };
  p.nextOrder = order;
  return p;
}

function cenaGrande(): Project {
  const p = cenaProjeto();
  let order = p.nextOrder ?? 1000;
  // 500 instâncias da mesma família/variante: projeto grande sem acrescentar linhas à legenda.
  for (let i = 0; i < 500; i++) {
    const id = `g_${i}`;
    p.elements[id] = componente(id, 'fam_tomada_2p_t', order++, { values: { hInst: 300 } });
  }
  p.nextOrder = order;
  return p;
}

function assertDentroDaAreaUtil(p: Project, sheetId: string): void {
  const sheet = sheetOf(p, sheetId)!;
  const inner = sheetInnerBox(sheet);
  const lista = buildSheetDrawList(p, sheetId, 'pt')!;
  for (const grupo of lista.groups.slice(0, sheet.viewports.length)) {
    for (const texto of grupo.texts) {
      const largura = texto.text.length * texto.sizeMm * 0.6;
      const x0 = texto.center ? texto.at.x - largura / 2 : texto.at.x;
      expect(x0, texto.text).toBeGreaterThanOrEqual(inner.x0 - 0.01);
      expect(x0 + largura, texto.text).toBeLessThanOrEqual(inner.x1 + 0.01);
      expect(texto.at.y, texto.text).toBeGreaterThanOrEqual(inner.y0 - 0.01);
      expect(texto.at.y + texto.sizeMm, texto.text).toBeLessThanOrEqual(inner.y1 + 0.01);
    }
    for (const caminho of grupo.paths) {
      for (const pt of caminho.pts) {
        expect(pt.x).toBeGreaterThanOrEqual(inner.x0 - 0.01);
        expect(pt.x).toBeLessThanOrEqual(inner.x1 + 0.01);
        expect(pt.y).toBeGreaterThanOrEqual(inner.y0 - 0.01);
        expect(pt.y).toBeLessThanOrEqual(inner.y1 + 0.01);
      }
    }
  }
}

describe('legenda elétrica em A3 paisagem reflui em colunas', () => {
  it('insere sem erro e todas as linhas ficam dentro da área útil', () => {
    const s = new ProjectStore(cenaProjeto());
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const tamanho = mepSheetSizeMm(s.project, view, 'pt')!;
    expect(tamanho.w).toBeGreaterThan(130);
    expect(tamanho.w % 130).toBe(0);
    expect(tamanho.h).toBeLessThanOrEqual(250);
    const sheetId = addSheetAction(s);
    const ids = addViewsAction(s, sheetId, [{ view, scale: 100 }]);
    expect(ids).toHaveLength(1);
    const sheet = sheetOf(s.project, sheetId)!;
    const inner = sheetInnerBox(sheet);
    const vp = sheet.viewports[0]!;
    expect(vp.size.w).toBeLessThanOrEqual(inner.x1 - inner.x0);
    expect(vp.size.h).toBeLessThanOrEqual(inner.y1 - inner.y0);
    assertDentroDaAreaUtil(s.project, sheetId);
    const lista = buildSheetDrawList(s.project, sheetId, 'pt')!;
    const textos = lista.groups[0]!.texts;
    expect(textos.map((x) => x.text)).toContain('Legenda elétrica');
    expect(textos.map((x) => x.text)).toContain('Extintor de pó químico');
    expect(textos.map((x) => x.text)).toContain('Legenda de incêndio');
    expect(textos.map((x) => x.text)).toContain('Legenda de sinalização');
    // A segunda coluna existe à direita: há texto além da primeira coluna de 130 mm.
    expect(textos.some((x) => x.at.x > vp.at.x + 130)).toBe(true);
  });

  it('A1, A2 e A3 retrato continuam cabendo (iguais ou melhores)', () => {
    for (const size of ['A1', 'A2', 'A3'] as const) {
      const s = new ProjectStore(cenaProjeto());
      const sheetId = addSheetAction(s);
      expect(changeSheetAction(s, sheetId, { size, orientation: 'portrait' })).toBeNull();
      const ids = addViewsAction(s, sheetId, [{ view: { kind: 'mepLegend', levelId: 'lv_0' }, scale: 100 }]);
      expect(ids, size).toHaveLength(1);
      const sheet = sheetOf(s.project, sheetId)!;
      const inner = sheetInnerBox(sheet);
      const vp = sheet.viewports[0]!;
      expect(vp.size.w, size).toBeLessThanOrEqual(inner.x1 - inner.x0);
      expect(vp.size.h, size).toBeLessThanOrEqual(inner.y1 - inner.y0);
      expect(vp.size.h, size).toBeLessThanOrEqual(250);
      assertDentroDaAreaUtil(s.project, sheetId);
    }
  });
});

describe('legenda que não cabe é dividida em elétrica / incêndio+sinalização', () => {
  it('em A2 retrato, a legenda grande demais cabe em duas vistas empilhadas', () => {
    const s = new ProjectStore(cenaProjeto(80));
    const sheetId = addSheetAction(s);
    // Cenário dimensionado para a área útil de 10 mm de margem (com a de encadernação cabe menos na mesma folha).
    s.exec({ type: 'updateSheet', id: sheetId, patch: { margins: undefined } });
    expect(changeSheetAction(s, sheetId, { size: 'A2', orientation: 'portrait' })).toBeNull();
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const inteira = contentSizeMm(s.project, view, 100);
    expect(inteira.w).toBeGreaterThan(400);
    const ids = addViewsAction(s, sheetId, [{ view, scale: 100 }]);
    expect(ids).toHaveLength(2);
    const sheet = sheetOf(s.project, sheetId)!;
    expect(sheet.viewports).toHaveLength(2);
    expect(sheet.viewports.map((v) => (v.view.kind === 'mepLegend' ? v.view.part : null)).sort()).toEqual(['electrical', 'fire']);
    const [a, b] = sheet.viewports;
    expect(a!.at.y + a!.size.h <= b!.at.y || b!.at.y + b!.size.h <= a!.at.y || a!.at.x + a!.size.w <= b!.at.x || b!.at.x + b!.size.w <= a!.at.x).toBe(true);
    assertDentroDaAreaUtil(s.project, sheetId);
    const textos = buildSheetDrawList(s.project, sheetId, 'pt')!.groups.slice(0, 2).flatMap((g) => g.texts.map((x) => x.text));
    expect(textos).toContain('Legenda elétrica');
    expect(textos.some((x) => x === 'Incêndio e sinalização' || x === 'Legenda de incêndio')).toBe(true);
  });
});

describe('legenda de placas sem prancha órfã', () => {
  it('coloca a legenda numa prancha nova, num único passo de desfazer', () => {
    const s = new ProjectStore(cenaProjeto());
    const r = inserirLegendaDePlacas(s, 'lv_0')!;
    expect(r.jaExistia).toBe(false);
    const sheets = s.project.sheets ?? [];
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.viewports).toHaveLength(1);
    assertDentroDaAreaUtil(s.project, r.sheetId);
    s.undo();
    expect((s.project.sheets ?? [])[0]?.viewports ?? []).toHaveLength(0);
  });

  it('quando a legenda não cabe, não deixa prancha vazia criada e avisa o tamanho e a área útil', () => {
    useI18n.setState({ lang: 'pt' });
    const s = new ProjectStore(cenaProjeto(130));
    expect(s.project.sheets ?? []).toHaveLength(0);
    let msg = '';
    try {
      inserirLegendaDePlacas(s, 'lv_0');
    } catch (e) {
      msg = e instanceof Error ? e.message : String(e);
    }
    expect(msg).toContain('A legenda precisa de');
    expect(msg).toContain('385 x 277 mm');
    expect(s.project.sheets ?? []).toHaveLength(0);
    useUi.setState({ view: 'plan', sheetId: null, levelId: 'lv_0' });
    legendaDePlacasDoNivel(s, 'lv_0');
    expect(s.project.sheets ?? []).toHaveLength(0);
    const status = useUi.getState().status;
    expect(typeof status === 'string' ? status : '').toContain('385 x 277 mm');
  });
});

describe('fluidez da legenda em colunas com cenário grande', () => {
  it('monta uma vez; redesenhar, mover ou inserir outra vista não recalcula a legenda', () => {
    sheetCacheStats.clear();
    zerarEstatisticasLegendaEletrica();
    const s = new ProjectStore(cenaGrande());
    const sheetId = addSheetAction(s);
    // Cenário dimensionado para a área útil de 10 mm de margem (com a de encadernação cabe menos na mesma folha).
    s.exec({ type: 'updateSheet', id: sheetId, patch: { margins: undefined } });
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const t0 = performance.now();
    addViewsAction(s, sheetId, [{ view, scale: 100 }]);
    const l1 = buildSheetLayers(s.project, sheetId, 'pt')!;
    const frio = performance.now() - t0;
    expect(l1.layers).toHaveLength(1);
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 1, hits: 0 });
    const calculos = estatisticasLegendaEletrica().calculos;
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) buildSheetLayers(s.project, sheetId, 'pt');
    const quente = performance.now() - t1;
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(20);
    expect(sheetCacheStats.parts().misses).toBe(1);
    expect(estatisticasLegendaEletrica().calculos).toBe(calculos);
    // Inserir uma tabela não recalcula a legenda.
    addViewsAction(s, sheetId, [{ view: { kind: 'areaTable' }, scale: 100 }]);
    const l3 = buildSheetLayers(s.project, sheetId, 'pt')!;
    expect(l3.layers).toHaveLength(2);
    expect(sheetCacheStats.parts().misses).toBe(2);
    expect(estatisticasLegendaEletrica().calculos).toBe(calculos);
    // Mover a vista reusa o desenho (translação do cache), sem novo cálculo da legenda.
    const vp = sheetOf(s.project, sheetId)!.viewports[0]!;
    s.exec({ type: 'updateViewport', sheetId, id: vp.id, patch: { at: { x: 20, y: 20 } } });
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(2);
    expect(estatisticasLegendaEletrica().calculos).toBe(calculos);
    console.log(`[fluidez] legenda em colunas (500 pontos): frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(5000);
    expect(quente).toBeLessThan(300);
  }, 60_000);

  it('Modificar as vistas da legenda não recalcula a legenda nem a vista vizinha', () => {
    sheetCacheStats.clear();
    zerarEstatisticasLegendaEletrica();
    const s = new ProjectStore(cenaGrande());
    const sheetId = addSheetAction(s);
    // Cenário dimensionado para a área útil de 10 mm de margem (com a de encadernação cabe menos na mesma folha).
    s.exec({ type: 'updateSheet', id: sheetId, patch: { margins: undefined } });
    const legenda = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const [legId] = addViewsAction(s, sheetId, [{ view: legenda, scale: 100 }]);
    const [tabId] = addViewsAction(s, sheetId, [{ view: { kind: 'areaTable' }, scale: 100 }]);
    buildSheetLayers(s.project, sheetId, 'pt');
    const miss0 = sheetCacheStats.parts().misses;
    const calc0 = estatisticasLegendaEletrica().calculos;
    expect(miss0).toBe(2);
    expect(calc0).toBeGreaterThanOrEqual(1);

    // Mover a legenda e a vista vizinha: o desenho é transladado do cache, nada é recalculado.
    const t0 = performance.now();
    expect(moveViewportAction(s, sheetId, legId!, { x: 20, y: 20 })).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    const tab = sheetOf(s.project, sheetId)!.viewports.find((v) => v.id === tabId)!;
    expect(moveViewportAction(s, sheetId, tabId!, { x: tab.at.x, y: tab.at.y + 10 })).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(miss0);
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);

    // Alinhar as duas vistas: só as posições mudam.
    expect(alignViewportsAction(s, sheetId, [legId!, tabId!], 'left')).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(miss0);
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);

    // Travar, destravar e duplicar a prancha: a cópia reusa os mesmos desenhos.
    expect(toggleViewportLockAction(s, sheetId, legId!)).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(toggleViewportLockAction(s, sheetId, legId!)).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(miss0);
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);
    s.exec(duplicateSheetCommand(s.project, sheetId)!);
    const copiaId = projectSheets(s.project).find((sh) => sh.id !== sheetId)!.id;
    buildSheetLayers(s.project, copiaId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(miss0);
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);
    expect(performance.now() - t0).toBeLessThan(1000);

    // Redimensionar a legenda recalcula só a legenda (a caixa mudou); a tabela continua no cache.
    const leg = sheetOf(s.project, sheetId)!.viewports.find((v) => v.id === legId)!;
    expect(resizeViewportAction(s, sheetId, legId!, { x: leg.at.x, y: leg.at.y, w: leg.size.w, h: Math.max(120, leg.size.h - 20) })).toBeNull();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(miss0 + 1);
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);

    // Remover a tabela, desfazer e refazer não recalcula a legenda.
    s.exec({ type: 'removeViewport', sheetId, id: tabId! });
    buildSheetLayers(s.project, sheetId, 'pt');
    s.undo();
    buildSheetLayers(s.project, sheetId, 'pt');
    s.redo();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(estatisticasLegendaEletrica().calculos).toBe(calc0);
  }, 60_000);
});

describe('mensagem de recusa com o tamanho necessário e a área útil nos 7 idiomas', () => {
  it('informa os dois tamanhos e não deixa placeholder', () => {
    const langs: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    const anterior = useI18n.getState().lang;
    try {
      for (const lang of langs) {
        useI18n.setState({ lang });
        const s = new ProjectStore(cenaProjeto(130));
        const sheetId = addSheetAction(s);
        const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
        const tamanho = contentSizeMm(s.project, view, 100);
        let mensagem = '';
        try {
          addViewsAction(s, sheetId, [{ view, scale: 100 }]);
        } catch (e) {
          mensagem = e instanceof Error ? e.message : String(e);
        }
        expect(mensagem, lang).toContain(`${tamanho.w} x ${tamanho.h} mm`);
        expect(mensagem, lang).toContain('385 x 277 mm');
        expect(mensagem, lang).not.toContain('{');
        expect(sheetOf(s.project, sheetId)!.viewports, lang).toHaveLength(0);
      }
      useI18n.setState({ lang: 'pt' });
      const s = new ProjectStore(cenaProjeto(130));
      const sheetId = addSheetAction(s);
      let pt = '';
      try {
        addViewsAction(s, sheetId, [{ view: { kind: 'mepLegend', levelId: 'lv_0' }, scale: 100 }]);
      } catch (e) {
        pt = e instanceof Error ? e.message : String(e);
      }
      expect(pt).toContain(t('pt', 'cvs_legend_does_not_fit', { w: 650, h: 250, aw: 385, ah: 277 }).slice(0, 25));
      expect(pt).toContain('área útil');
    } finally {
      useI18n.setState({ lang: anterior });
    }
  });
});
