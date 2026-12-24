import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, makePlanView, type Component, type Familia, type Project, type SheetViewport } from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { planPartsOf } from '../sheet/viewports.ts';

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const PRUMADA = 'fam_prumada_esgoto';

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function projeto(): Project {
  const p = createEmptyProject('hidro-diametros');
  p.componentFamilies = { [AGUA]: familia(AGUA), [PRUMADA]: familia(PRUMADA) };
  p.planViews = [makePlanView({ id: 'pv_h', levelId: 'lv_0', name: 'Hidrossanitário', discipline: 'hidrossanitario' })];
  const a = trechoDeTubo([0, 0, 0.3], [1, 0, 0.3], { id: AGUA }, 25, { id: 't1', levelId: 'lv_0' })!;
  const b = trechoDeTubo([1, 0, 0.3], [2, 0, 0.3], { id: AGUA }, 25, { id: 't2', levelId: 'lv_0' })!;
  p.elements.t1 = { ...a, ligacoes: { b: { componenteId: 't2', ligacaoId: 'a' } }, order: 1 } as Component;
  p.elements.t2 = { ...b, ligacoes: { a: { componenteId: 't1', ligacaoId: 'b' } }, order: 2 } as Component;
  p.elements.pr = {
    id: 'pr', kind: 'component', familyId: PRUMADA, typeId: 'dn100', levelId: 'lv_0', order: 3,
    x: 3, y: 1, z: 0, rotation: 0, mirrored: false, mark: '', values: { A: 3600, DN: 100, L: 100, P: 100 },
  } as Component;
  return p;
}

const vp: SheetViewport = { id: 'vp', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_h' }, at: { x: 0, y: 0 }, size: { w: 300, h: 220 }, scale: 50 };
const textos = (p: Project): string[] => planPartsOf(p, 'lv_0', vp, 'pt', 'pv_h').texts.map((t) => t.text);

describe('item 2: diâmetros na planta hidrossanitária da folha', () => {
  it('um DN por trecho contínuo e a prumada com sobe/desce', () => {
    const p = projeto();
    const ts = textos(p);
    expect(ts.filter((t) => t === 'DN 25')).toHaveLength(1);
    expect(ts.some((t) => /Esgoto/.test(t) && t.includes('DN 100') && /sobe|desce/.test(t))).toBe(true);
  });

  it('a escolha explícita de desligar o DN continua valendo', () => {
    const p = projeto();
    p.settings.etiquetasMep = { tuboDn: false };
    expect(textos(p).filter((t) => t === 'DN 25')).toHaveLength(0);
  });

  it('a escolha explícita de ligar continua valendo por trecho', () => {
    const p = projeto();
    p.settings.etiquetasMep = { tuboDn: true };
    expect(textos(p).filter((t) => t === 'DN 25')).toHaveLength(2);
  });
});
