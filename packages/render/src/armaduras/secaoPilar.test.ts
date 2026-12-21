import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  createEmptyProject,
  makeColumn,
  makeColumnSectionView,
  sectionViewIssue,
  type ArmaduraDef,
  type Project,
} from '@hestia/model';
import { ESCALA_SECAO_PILAR, projetarSecaoHorizontalPilar } from './secaoPilar.ts';
import { buildColumnSectionDrawList } from '../section/build.ts';
import { LIGHT } from '../plan/types.ts';

const ARM: ArmaduraDef[] = [
  { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 30 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 30 },
];

function projeto(): Project {
  const p = createEmptyProject('Seção de pilar');
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: ARM, recobrimentoMm: 30 };
  p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 3 }, height: 3, rotation: 0.3, mark: 'P1' }), order: 1 };
  return p;
}

describe('seção horizontal de pilar (vista opcional)', () => {
  it('cria a vista opcional sem bump de esquema e valida o pilar associado', () => {
    const p = projeto();
    const view = makeColumnSectionView(p, 'c1', { id: 'v_secao', name: 'Seção do P1', lang: 'pt' });
    expect(view).not.toBeNull();
    expect(view!.kind).toBe('columnSection');
    expect(view!.columnId).toBe('c1');
    expect(view!.name).toBe('Seção do P1');
    expect(sectionViewIssue(view!)).toBeNull();
    expect(SCHEMA_VERSION).toBe(37);
    expect(sectionViewIssue({ ...view!, columnId: undefined })).toContain('pilar');
    // Arquivo antigo (sem kind novo) continua válido e sem campos novos.
    const antigo = p.views[0] ?? { id: 'v_old', name: 'Corte A', kind: 'section' as const, a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, depth: 4 };
    expect(sectionViewIssue(antigo)).toBeNull();
    expect(antigo.columnId).toBeUndefined();
  });

  it('em 1:20 desenha contorno, estribo com gancho, longitudinais em círculos e cotas de cobrimento', () => {
    const p = projeto();
    const r = projetarSecaoHorizontalPilar(p, 'c1');
    expect(r.escala).toBe(20);
    expect(r.escala).toBe(ESCALA_SECAO_PILAR);
    expect(r.recobrimentoMm).toBe(30);
    expect(r.primitivas.some((q) => q.tipo === 'linha' && q.traco === 'contorno')).toBe(true);
    expect(r.primitivas.filter((q) => q.tipo === 'dot')).toHaveLength(4);
    const estribo = r.primitivas.filter((q) => q.tipo === 'linha' && q.papel === 'estribo');
    expect(estribo).toHaveLength(1);
    expect(r.cotas).toHaveLength(2);
    expect(r.cotas.every((c) => c.valorMm === 30 && c.texto === '3')).toBe(true);
    expect(r.chamadas.filter((c) => c.texto === '3')).toHaveLength(2);
    const caixa = r.caixa;
    expect(caixa.maxX - caixa.minX).toBeGreaterThan(0.2);
    expect(caixa.maxY - caixa.minY).toBeGreaterThan(0.4);

    const dl = buildColumnSectionDrawList({
      project: p,
      viewport: { cx: 0, cy: 0, zoom: 500, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      view: makeColumnSectionView(p, 'c1')!,
    });
    expect(dl.fills).toHaveLength(4);
    expect(dl.strokes.some((s) => s.role === 'armadura:contorno')).toBe(true);
    expect(dl.strokes.some((s) => s.role === 'armadura:estribo')).toBe(true);
    expect(dl.strokes.filter((s) => s.role === 'armadura:cota')).toHaveLength(10);
    expect(dl.labels.filter((l) => l.text === '3')).toHaveLength(2);
    expect(dl.labels.some((l) => l.text === 'Seção horizontal do pilar P1' && l.underline === true && l.papel?.fontMm === 3.2)).toBe(true);
    expect(dl.labels.some((l) => l.text === 'ESC 1:20')).toBe(true);
    expect(dl.labels.some((l) => l.text === 'COTAS EM CM' && l.papel?.fontMm === 2)).toBe(true);
    expect(dl.labels.find((l) => l.text === '3')!.papel?.escala).toBe(20);
  });

  it('reaproveita a geometria da seção no cache por vista', () => {
    const p = projeto();
    const a = projetarSecaoHorizontalPilar(p, 'c1');
    const b = projetarSecaoHorizontalPilar(p, 'c1');
    expect(a).toBe(b);
  });
});
