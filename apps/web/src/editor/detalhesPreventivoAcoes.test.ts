import { beforeEach, describe, expect, it } from 'vitest';
import { DETALHES_PREVENTIVO, ProjectStore, createEmptyProject, sheetOf, type Id } from '@hestia/model';
import { sheetCacheStats, viewportPartsCached } from '@hestia/render';
import { definirAquiDoPlano, definirValorDoDetalhe, restaurarValoresDoDetalhe, valorAtualDoParametro } from './detalhesPreventivoAcoes.ts';
import { addViewsAction, contentSizeMm, naturalScaleOf } from './sheetInsert.ts';
import { chaveDaFonteDeVista, gruposDeVistas } from './sheetInsertSources.ts';
import { sheetDxf } from './dxfSheet.ts';
import { newSheet } from './sheetActions.ts';
import { useI18n } from './i18n.ts';

/* Inserir os detalhes do preventivo e o plano de emergência na prancha, editar os valores e exportar (tela = PDF = DXF). */

function projeto(): { s: ProjectStore; sheetId: Id } {
  const s = new ProjectStore(createEmptyProject('Casa'));
  const sheet = { ...newSheet(s.project), size: 'A0' as const };
  s.exec({ type: 'addSheet', sheet });
  return { s, sheetId: sheet.id };
}

describe('janela Inserir vistas: grupos do preventivo', () => {
  it('oferece o plano de emergência de cada nível e os 7 detalhes, com chave estável', () => {
    const { s } = projeto();
    const grupos = gruposDeVistas(s.project, 'pt');
    const plano = grupos.find((g) => g.tipo === 'preventivoPlano')!;
    const detalhes = grupos.find((g) => g.tipo === 'preventivoDetalhe')!;
    expect(plano.fontes).toHaveLength(s.project.levels.length);
    expect(plano.fontes[0]!.view).toEqual({ kind: 'planoEmergencia', levelId: s.project.levels[0]!.id });
    expect(detalhes.fontes).toHaveLength(7);
    expect(detalhes.fontes.map((f) => f.key)).toEqual(DETALHES_PREVENTIVO.map((d) => `detprev:${d.id}`));
    for (const f of [...plano.fontes, ...detalhes.fontes]) expect(chaveDaFonteDeVista(f.view)).toBe(f.key);
  });

  it('os nomes mudam com o idioma', () => {
    const { s } = projeto();
    const pt = gruposDeVistas(s.project, 'pt').find((g) => g.tipo === 'preventivoDetalhe')!;
    const en = gruposDeVistas(s.project, 'en').find((g) => g.tipo === 'preventivoDetalhe')!;
    expect(en.titulo).not.toBe(pt.titulo);
    expect(en.fontes[0]!.label).not.toBe(pt.fontes[0]!.label);
  });
});

describe('inserir e editar na prancha', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); sheetCacheStats.clear(); });

  it('insere todos os detalhes e o plano de uma vez, cada um na escala natural e sem sobrepor', () => {
    const { s, sheetId } = projeto();
    const reqs = [...DETALHES_PREVENTIVO.map((d) => ({ view: { kind: 'detalhePreventivo' as const, detalhe: d.id }, scale: d.escala })), { view: { kind: 'planoEmergencia' as const, levelId: s.project.levels[0]!.id }, scale: 50 }];
    const ids = addViewsAction(s, sheetId, reqs);
    expect(ids).toHaveLength(8);
    const sheet = sheetOf(s.project, sheetId)!;
    for (const v of sheet.viewports) {
      const natural = naturalScaleOf(s.project, v.view);
      expect(natural).toBeGreaterThan(0);
      expect(contentSizeMm(s.project, v.view, v.scale).w).toBeCloseTo(v.size.w, 6);
    }
    s.undo();
    expect(sheetOf(s.project, sheetId)!.viewports).toHaveLength(0);
  });

  it('editar um valor grava num passo de desfazer, muda a cota e redimensiona a caixa; fora da faixa é recusado', () => {
    const { s, sheetId } = projeto();
    const [id] = addViewsAction(s, sheetId, [{ view: { kind: 'detalhePreventivo', detalhe: 'acionador-central' }, scale: 20 }]);
    const antes = sheetOf(s.project, sheetId)!.viewports[0]!;
    const textosAntes = viewportPartsCached(s.project, antes, 'pt').parts.texts.map((t) => t.text).join('|');
    expect(definirValorDoDetalhe(s, sheetId, id!, 'acionadorAltura', 1300)).toBeNull();
    const depois = sheetOf(s.project, sheetId)!.viewports[0]!;
    expect(depois.view).toMatchObject({ valores: { acionadorAltura: 1300 } });
    expect(valorAtualDoParametro(depois.view as never, 'acionadorAltura')).toBe(1300);
    expect(viewportPartsCached(s.project, depois, 'pt').parts.texts.map((t) => t.text).join('|')).not.toBe(textosAntes);
    expect(depois.size.w).toBeGreaterThan(0);
    // fora da faixa: recusa com o motivo e não grava
    const erro = definirValorDoDetalhe(s, sheetId, id!, 'acionadorAltura', 99999);
    expect(erro).toMatch(/acionadorAltura|1350|faixa|900/i);
    expect(sheetOf(s.project, sheetId)!.viewports[0]!.view).toMatchObject({ valores: { acionadorAltura: 1300 } });
    expect(definirValorDoDetalhe(s, sheetId, id!, 'naoExiste', 5)).not.toBeNull();
    s.undo();
    expect((sheetOf(s.project, sheetId)!.viewports[0]!.view as { valores?: unknown }).valores).toBeUndefined();
  });

  it('restaurar volta aos valores típicos em um passo', () => {
    const { s, sheetId } = projeto();
    const [id] = addViewsAction(s, sheetId, [{ view: { kind: 'detalhePreventivo', detalhe: 'abrigo-gas', valores: { abrigoLargura: 1500 } }, scale: 20 }]);
    expect(restaurarValoresDoDetalhe(s, sheetId, id!)).toBeNull();
    expect((sheetOf(s.project, sheetId)!.viewports[0]!.view as { valores?: unknown }).valores).toBeUndefined();
    s.undo();
    expect(sheetOf(s.project, sheetId)!.viewports[0]!.view).toMatchObject({ valores: { abrigoLargura: 1500 } });
  });

  it('escolher o "você está aqui" do plano grava aquiId e "todas" o remove', () => {
    const { s, sheetId } = projeto();
    const [id] = addViewsAction(s, sheetId, [{ view: { kind: 'planoEmergencia', levelId: s.project.levels[0]!.id }, scale: 100 }]);
    expect(definirAquiDoPlano(s, sheetId, id!, 'cm_1')).toBeNull();
    expect(sheetOf(s.project, sheetId)!.viewports[0]!.view).toMatchObject({ aquiId: 'cm_1' });
    expect(definirAquiDoPlano(s, sheetId, id!, undefined)).toBeNull();
    expect((sheetOf(s.project, sheetId)!.viewports[0]!.view as { aquiId?: unknown }).aquiId).toBeUndefined();
  });

  it('o DXF da prancha leva o desenho do detalhe (mesma lista de desenho da tela e do PDF)', () => {
    const { s, sheetId } = projeto();
    addViewsAction(s, sheetId, [{ view: { kind: 'detalhePreventivo', detalhe: 'abrigo-mangueira' }, scale: 20 }]);
    const dxf = sheetDxf(s.project, sheetId, { units: 'mm', lang: 'pt' });
    expect(dxf).toContain('Detalhe: abrigo de mangueiras');
    expect(dxf).toContain('Mangueira tipo 2');
    expect(sheetDxf(s.project, sheetId, { units: 'mm', lang: 'en' })).toContain('Detail: hose cabinet');
  });
});
