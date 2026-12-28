import { applyCommand as aplicar, BIBLIOTECA_MEP, createEmptyProject, defaultPenTable, penMm, penTableOf, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { aplicarPenaDasRedes, ehDeInstalacao, temaDasRedes } from './planComponentsRedes.ts';
import { LIGHT, type StrokeOp } from './types.ts';

const TUBO = 'fam_pvc_esgoto_tubo_corte';
const H: Pick<Component, 'inclinacao'> = { inclinacao: [Math.PI / 2, 0] };

function familia(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function cena(): Project {
  const p = createEmptyProject('redes e penas');
  const tubo = familia(TUBO);
  const louca = familia('fam_bacia_caixa_acoplada');
  aplicar(p, { type: 'upsertFamily', family: tubo });
  aplicar(p, { type: 'upsertFamily', family: louca });
  p.elements.t1 = {
    id: 't1', kind: 'component', familyId: tubo.id, typeId: 'dn100', levelId: p.levels[0]!.id, order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 't1', ...H, values: { L: 2000 },
  } as Component;
  p.elements.l1 = {
    id: 'l1', kind: 'component', familyId: louca.id, typeId: louca.tipoPadrao ?? louca.tipos[0]?.id ?? null,
    levelId: p.levels[0]!.id, order: 2, x: 4, y: 4, z: 0, rotation: 0, mirrored: false, mark: 'l1',
  } as Component;
  return p;
}

const stroke0 = (): StrokeOp => ({ pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }], closed: false, widthPx: 1, color: '#111111', alpha: 1 });

describe('redes na planta: tinta cheia e pena própria mep.rede', () => {
  it('o tema das redes troca o cinza pela tinta cheia, sem alterar o tema original', () => {
    const t = temaDasRedes(LIGHT);
    expect(LIGHT.inkSoft).toBe('#7a828c');
    expect(t.inkSoft).toBe(LIGHT.ink);
    expect(t.ink).toBe('#16181c');
    expect(LIGHT.inkSoft).toBe('#7a828c');
    expect(temaDasRedes(LIGHT)).toBe(t);
  });

  it('só peças de instalação recebem a tinta das redes; louça segue como mobiliário', () => {
    const p = cena();
    expect(ehDeInstalacao(p, p.elements.t1 as Component)).toBe(true);
    expect(ehDeInstalacao(p, p.elements.l1 as Component)).toBe(false);
  });

  it('aplicarPenaDasRedes troca espessura e cor só dos traços sem papel e finos', () => {
    const strokes: StrokeOp[] = [
      stroke0(),
      { ...stroke0(), papel: { mm: 0.4, escala: 50 } },
      { ...stroke0(), widthPx: 2 },
    ];
    aplicarPenaDasRedes(strokes, 0, { widthPx: 6, papel: { mm: 0.77, escala: 50 }, color: '#123456' });
    expect(strokes[0]!.papel).toEqual({ mm: 0.77, escala: 50 });
    expect(strokes[0]!.color).toBe('#123456');
    expect(strokes[0]!.widthPx).toBe(6);
    expect(strokes[1]!.papel).toEqual({ mm: 0.4, escala: 50 });
    expect(strokes[1]!.color).toBe('#111111');
    expect(strokes[2]!.papel).toBeUndefined();
    expect(strokes[2]!.color).toBe('#111111');
  });

  it('na planta as redes saem na tinta cheia e recebem mep.rede; a louça continua no cinza', () => {
    const p = cena();
    const lv = p.levels[0]!.id;
    const sem = componentsPlanOps(p, lv, LIGHT, undefined, false, 'medium', false, { escala: 50 });
    expect(sem.strokes.some((s) => s.color === '#6d4c41')).toBe(true);
    expect(sem.strokes.some((s) => s.color === LIGHT.inkSoft)).toBe(true);

    const com = componentsPlanOps(p, lv, LIGHT, undefined, false, 'medium', false, {
      escala: 50,
      penaRede: { widthPx: 6, papel: { mm: 0.77, escala: 50 }, color: '#123456' },
    });
    const rede = com.strokes.filter((s) => s.papel?.mm === 0.77);
    expect(rede.length).toBeGreaterThan(0);
    expect(rede.every((s) => s.color === '#123456')).toBe(true);
    expect(com.strokes.some((s) => s.color === LIGHT.inkSoft && s.papel?.mm !== 0.77)).toBe(true);
  });

  it('a tabela de penas traz mep.rede a 0,18 mm em 1:100, sobe para 0,25 mm em 1:50 e completa projeto antigo', () => {
    const tabela = defaultPenTable('byScale');
    expect(tabela.rows['mep.rede'].mm).toBe(0.18);
    expect(penMm(tabela, 'mep.rede', 100)).toBe(0.18);
    expect(penMm(tabela, 'mep.rede', 50)).toBe(0.25);
    const antiga = penTableOf({ graphics: { penTable: { mode: 'fixed', rows: { dim: { mm: 0.3 } } } as never } });
    expect(antiga?.rows['mep.rede'].mm).toBe(0.18);
  });
});
