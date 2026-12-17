import { describe, expect, it } from 'vitest';
import { computeSection, trechoDeTubo } from '@hestia/engine';
import { applyCommand as aplicar, createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from './build.ts';
import { pickSection, pickSectionLigacao } from './pick.ts';

function cenaMep(): { p: Project; tuboId: string; curvaId: string; portaLivre: [number, number, number] } {
  const p = createEmptyProject('m21');
  const lv = p.levels[0]!.id;
  const fTubo = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
  const fCurva = familiaDaBiblioteca('fam_pvc_esgoto_curva90_longa')!;
  aplicar(p, { type: 'upsertFamily', family: structuredClone(fTubo) });
  aplicar(p, { type: 'upsertFamily', family: structuredClone(fCurva) });
  const tubo = trechoDeTubo([1, 2, 0.8], [3, 2, 0.8], fTubo, 100, { id: 'tubo1', levelId: lv })!;
  const curva: Component = {
    id: 'curva1',
    kind: 'component',
    familyId: fCurva.id,
    typeId: fCurva.tipoPadrao ?? null,
    levelId: lv,
    x: 3.15,
    y: 2,
    z: 0.8,
    rotation: 0,
    inclinacao: [0, 0],
    mirrored: false,
    values: { DN: 100 },
    mark: '',
    order: 1,
  };
  aplicar(p, { type: 'addComponent', component: tubo });
  aplicar(p, { type: 'addComponent', component: curva });
  p.sistemasMep = { sis1: { id: 'sis1', nome: 'Esgoto Teste', dominio: 'esgoto', cor: '#8d5b4c' } };
  return { p, tuboId: tubo.id, curvaId: curva.id, portaLivre: [1, 2, 0.8] };
}

describe('M21 — corte/elevação: desenho, corpos e ligações MEP', () => {
  it('desenha tubo e conexão com cor do sistema e clareia em meio-tom', () => {
    const { p, curvaId } = cenaMep();
    const c = p.elements[curvaId] as Component;
    c.ligacoes = { p1: { componenteId: 'tubo1', ligacaoId: 'fim', sistemaId: 'sis1' } };
    (p.elements.tubo1 as Component).ligacoes = { fim: { componenteId: 'curva1', ligacaoId: 'p1', sistemaId: 'sis1' } };

    const line = { a: { x: 0, y: 2 }, b: { x: 5, y: 2 }, depth: 2 };
    const sec = computeSection(p, line);
    const vp = { cx: 2.5, cy: 1, zoom: 100, width: 800, height: 600 };

    const normal = buildSectionDrawList({
      project: p,
      section: sec,
      viewport: vp,
      theme: LIGHT,
      dark: false,
      showGrid: false,
    });
    expect(normal.fills.length).toBeGreaterThan(0);

    const tom = buildSectionDrawList({
      project: p,
      section: sec,
      viewport: vp,
      theme: LIGHT,
      dark: false,
      showGrid: false,
      apresentacoes: { plumbingFixture: { tone: 'halftone', clareamento: 0.65, opacidade: 0.45 }, component: { tone: 'halftone', clareamento: 0.65, opacidade: 0.45 } },
    });
    expect(tom.fills.some((f) => (f.alpha ?? 1) < 0.6)).toBe(true);

    const comHalo = buildSectionDrawList({
      project: p,
      section: sec,
      viewport: vp,
      theme: LIGHT,
      dark: false,
      showGrid: false,
      highlight: { selection: ['tubo1'], hover: null, ligacao: { componentId: 'tubo1', ligacaoId: 'a' } },
    });
    expect(comHalo.labels.some((l) => /Livre/i.test(l.text))).toBe(true);
  });

  it('seleciona corpo do tubo e da conexão no corte, e bloqueia seleção em meio-tom', () => {
    const { p } = cenaMep();
    const line = { a: { x: 0, y: 2 }, b: { x: 5, y: 2 }, depth: 2 };
    const sec = computeSection(p, line);

    const hitTubo = pickSection(sec, { x: 2.0, y: 0.8 }, 0.05, undefined, p);
    expect(hitTubo?.id).toBe('tubo1');
    const hitCurva = pickSection(sec, { x: 3.15, y: 0.8 }, 0.05, undefined, p);
    expect(hitCurva?.id).toBe('curva1');

    const bloq = new Set(['tubo1', 'curva1']);
    expect(pickSection(sec, { x: 2.0, y: 0.8 }, 0.05, undefined, p, bloq)).toBeNull();
    expect(pickSection(sec, { x: 3.15, y: 0.8 }, 0.05, undefined, p, bloq)).toBeNull();
  });

  it('pickSectionLigacao encontra porta dentro da tolerância em metros e recusa fora/bloqueado', () => {
    const { p } = cenaMep();
    const line = { a: { x: 0, y: 2 }, b: { x: 5, y: 2 }, depth: 2 };
    const hit = pickSectionLigacao(p, line, { x: 1.03, y: 0.81 }, 0.08);
    expect(hit?.componentId).toBe('tubo1');
    expect(hit?.ligacaoId).toBe('a');

    expect(pickSectionLigacao(p, line, { x: 1.25, y: 0.8 }, 0.08)).toBeNull();
    expect(pickSectionLigacao(p, line, { x: 1.01, y: 0.8 }, 0.08, undefined, new Set(['tubo1']))).toBeNull();
  });
});
