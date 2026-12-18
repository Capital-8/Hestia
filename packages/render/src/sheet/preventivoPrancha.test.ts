import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaPlacaTeste } from '@hestia/engine';
import { makePlanView, type Project, type SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { planPartsOf } from './viewports.ts';

/* 0.3.0: quadros de especificação/notas na prancha e cobertura desenhada na planta da prancha. */

const EXT = 'fam_inc_extintor_pqs';
const FUMACA = 'fam_inc_detector_fumaca';

function cena(): Project {
  const p = comComponentes(casaDeTresComodos({ familias: [familiaPlacaTeste(FUMACA)] }), [
    componenteDeTeste('e1', EXT, 2.5, 3.5),
    componenteDeTeste('d1', FUMACA, 7.5, 5.5),
  ]);
  return {
    ...p,
    preventivoEspecificacoes: { central: { modelo: 'Central do projeto', tensao: '24 V' } },
    preventivoNotasGerais: ['Nota própria 1', 'Nota própria 2'],
  };
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('quadros de especificação e notas do preventivo na prancha', () => {
  it('um quadro por equipamento: título, quatro campos e valores do projeto sobre o padrão', () => {
    const p = cena();
    const view = { kind: 'preventivoTable' as const, equipamento: 'central' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view, 'pt').texts.map((x) => x.text);
    expect(textos).toContain('Quadro de especificação — Central de alarme');
    expect(textos).toEqual(expect.arrayContaining(['Modelo', 'Tensão', 'Autonomia', 'Grau de proteção']));
    expect(textos).toContain('Central do projeto');
    expect(textos).toContain('24 V');
    // Campo não editado continua com o padrão marcado (conferir).
    expect(textos.some((x) => x.includes('24 h') && x.includes('(conferir)'))).toBe(true);
    // Outro idioma: título e rótulos próprios.
    const en = mepSheetPartsOf(p, vp, view, 'en').texts.map((x) => x.text);
    expect(en).toContain('Specification table — Alarm control panel');
    expect(en).toEqual(expect.arrayContaining(['Model', 'Voltage', 'Autonomy', 'Protection degree']));
  });

  it('quadro de notas gerais editável: imprime as notas do projeto na ordem e cresce com mais linhas', () => {
    const p = cena();
    const view = { kind: 'preventivoNotes' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view, 'pt').texts.map((x) => x.text);
    expect(textos).toContain('Notas gerais do preventivo');
    expect(textos).toContain('Nota própria 1');
    expect(textos).toContain('Nota própria 2');
    const tamanho = mepSheetSizeMm(p, view)!;
    const maior = mepSheetSizeMm({ ...p, preventivoNotasGerais: ['1', '2', '3', '4', '5'] }, view)!;
    expect(maior.h).toBeGreaterThan(tamanho.h);
    expect(mepSheetPartsOf({ ...p, preventivoNotasGerais: [] }, vp, view, 'pt').texts.some((x) => x.text === 'Sem itens')).toBe(true);
  });

  it('tamanho da caixa: tabela de especificação tem 200 mm de largura', () => {
    const p = cena();
    expect(mepSheetSizeMm(p, { kind: 'preventivoTable', equipamento: 'detector' })!.w).toBe(200);
    expect(mepSheetSizeMm(p, { kind: 'preventivoNotes' })!.w).toBe(200);
  });
});

describe('cobertura do preventivo na planta da prancha', () => {
  it('liga na vista: a planta da prancha desenha o círculo do detector e a hachura da área sem cobertura', () => {
    const base = cena();
    const pv = makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' });
    const comCobertura: Project = {
      ...base,
      planViews: [{ ...pv, coberturaPreventiva: { extintores: true, detectores: true } }],
    };
    const vp: SheetViewport = { id: 'vp', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 10, y: 10 }, size: { w: 180, h: 140 }, scale: 100 };
    const partes = planPartsOf(comCobertura, 'lv_0', vp, 'pt', 'pv_prev');
    expect(partes.paths.some((x) => x.closed && x.pts.length === 64)).toBe(true);
    expect(partes.paths.some((x) => !x.closed && Math.hypot(x.pts[1]!.x - x.pts[0]!.x, x.pts[1]!.y - x.pts[0]!.y) > 0.5)).toBe(true);
    const semCobertura = planPartsOf({ ...comCobertura, planViews: [pv] }, 'lv_0', vp, 'pt', 'pv_prev');
    expect(semCobertura.paths.some((x) => x.closed && x.pts.length === 64)).toBe(false);
  });

  it('a cobertura ligada na planta do nível também sai na prancha', () => {
    const base = cena();
    const p: Project = { ...base, levels: base.levels.map((l) => (l.id === 'lv_0' ? { ...l, coberturaPreventiva: { detectores: true } } : l)) };
    const vp: SheetViewport = { id: 'vp', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 10, y: 10 }, size: { w: 180, h: 140 }, scale: 100 };
    const partes = planPartsOf(p, 'lv_0', vp, 'pt');
    expect(partes.paths.some((x) => x.closed && x.pts.length === 64)).toBe(true);
  });
});
