import { describe, expect, it } from 'vitest';
import { boxOf } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  zerarEstatisticasPaineisLaje,
  type Beam,
  type Id,
  type Slab,
} from '@hestia/model';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { beamGrip } from './structuralPick.ts';
import { makeEnv, P, tool } from './testEnv.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

const idsCasa: Id[] = ['laje', 'laje_2', 'borda_esq', 'borda_dir', 'borda_baixo', 'borda_cima', 'meio'];

function casaLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Laje 8x4 — acompanhamento'));
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) s.exec({ type: 'addBeam', beam: v });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  return s;
}

const contadorMint = (): ((prefix: string) => Id) => {
  const n = new Map<string, number>();
  return (prefix) => {
    const next = (n.get(prefix) ?? 0) + 1;
    n.set(prefix, next);
    return `${prefix}_t${next}`;
  };
};

describe('laje acompanhada: arraste e cópia em nível', () => {
  it('4: durante o arraste só há prévia leve; a divisão completa roda ao soltar', () => {
    const s = casaLaje();
    const ctx = makeEnv(s);
    ctx.env.setSelection(['meio']);
    const t = tool('move', ctx.env);
    t.move(P(4, 2));
    t.click(P(4, 2));
    zerarEstatisticasPaineisLaje();
    const painelAntes = s.project.elements.laje;
    const vigaAntes = (s.project.elements.meio as Beam).a;
    for (let i = 1; i <= 18; i++) {
      t.move(P(4 + i * 0.05, 2));
      expect(estatisticasPaineisLaje().calculos).toBe(0);
      expect(s.project.elements.laje).toBe(painelAntes);
      expect((s.project.elements.meio as Beam).a).toEqual(vigaAntes);
    }
    t.click(P(4.9, 2));
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect((s.project.elements.meio as Beam).a.x).toBeGreaterThan(4.5);
    expect(s.project.elements.laje).not.toBe(painelAntes);
  });

  it('4: alça da viga também só mostra a prévia no arraste e grava/refaz o grupo ao soltar', () => {
    const s = casaLaje();
    const ctx = makeEnv(s);
    ctx.env.setSelection(['meio']);
    zerarEstatisticasPaineisLaje();
    const hold = beamGrip(ctx.env, { x: 4, y: 2 });
    expect(hold).not.toBeNull();
    const snap = (): { x: number; y: number } => ({ x: 5, y: 2 });
    hold!.drag(P(5, 2), snap);
    hold!.drag(P(5, 2), snap);
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    expect((s.project.elements.meio as Beam).a.x).toBe(4);
    hold!.release(P(5, 2), () => undefined);
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect((s.project.elements.meio as Beam).a.x).toBe(5);
    expect(boxOf((s.project.elements.laje as Slab).boundary).maxX).toBeCloseTo(5, 6);
  });

  it('6: copiar para outro nível mantém o acompanhamento no nível novo sem tocar o original', () => {
    const s = casaLaje();
    const origem = s.project.elements.laje;
    const clip = clipboardFrom(s.project, idsCasa)!;
    const r = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'], { mint: contadorMint() })!;
    s.exec(r.command);
    const ids = r.byLevel.lv_1!;
    const copiados = ids.slabs;
    expect(copiados).toHaveLength(2);
    expect(ids.beams).toHaveLength(5);
    for (const id of copiados) {
      const p = s.project.elements[id] as Slab;
      expect(p.levelId).toBe('lv_1');
      expect(p.grupoContorno).toHaveLength(4);
    }
    { const p = s.project.elements[copiados[0]!] as Slab; expect(p.grupoLancamento).toBe(`gl_${copiados[0]}`); }
    expect(s.project.elements.laje).toBe(origem);
    zerarEstatisticasPaineisLaje();
    const antesLv0 = {
      laje: s.project.elements.laje,
      laje_2: s.project.elements.laje_2,
    };
    s.exec({ type: 'transform', ids: [ids.beams![4]!], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(s.project.elements.laje).toBe(antesLv0.laje);
    expect(s.project.elements.laje_2).toBe(antesLv0.laje_2);
    const copyEsq = Object.values(s.project.elements).filter(isSlab).find((x) => x.levelId === 'lv_1' && boxOf(x.boundary).maxX < 6) as Slab;
    expect(copyEsq).toBeDefined();
    expect(boxOf(copyEsq.boundary).maxX).toBeCloseTo(5, 5);
  });
});
