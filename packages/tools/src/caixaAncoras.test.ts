import { describe, expect, it } from 'vitest';
import { DEFAULT_JOIN, familiaDaBiblioteca, makeWall, type Component } from '@hestia/model';
import { caixaDaMalha } from './caixaDaMalha.ts';
import { caixaDaSelecao, pontosDaSelecao } from './caixaAncoras.ts';
import { makeEnv } from './testEnv.ts';

const GRAUS = Math.PI / 180;

function cena() {
  const ctx = makeEnv();
  const peca = (id: string, familia: string, x: number, y: number, rotation = 0): void => {
    const f = familiaDaBiblioteca(familia);
    if (!f) throw new Error(`família ausente: ${familia}`);
    if (!ctx.store.project.componentFamilies?.[familia]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: familia, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z: 0, rotation, mirrored: false, values: {}, mark: id } as unknown as Component });
  };
  const parede = (id: string, y: number, sag: number): void => {
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id, levelId: 'lv_0', typeId: 'wt_alv14', a: { x: 0, y }, b: { x: 4, y }, sag, joinStart: { ...DEFAULT_JOIN }, joinEnd: { ...DEFAULT_JOIN }, baseOffset: 0, height: 2.8, topLevelId: null, topOffset: 0, locationLine: 'wallCenter', flipped: false, mark: '' }) });
  };
  peca('vaso', 'fam_vaso_sanitario', 1, 1);
  peca('lavatorio', 'fam_lavatorio', 3, 1);
  peca('luminaria', 'fam_luminaria_teto', 5, 1);
  peca('sofa', 'fam_sofa', 2, 3, 30 * GRAUS);
  parede('reta', 6, 0);
  parede('curva', 9, 0.8);
  return ctx;
}

/** Cada ponto está dentro da caixa; os cantos são cantos dela. */
function confere(ctx: ReturnType<typeof cena>, ids: string[]): void {
  const p = ctx.store.project;
  const c = caixaDaSelecao(p, ids)!;
  for (const em3d of [true, false]) {
    const pontos = pontosDaSelecao(p, ids, em3d);
    expect(pontos).toHaveLength(em3d ? 9 : 5);
    for (const a of pontos.filter((q) => q.tipo === 'canto')) {
      expect(Math.min(...c.anel.map((q) => Math.hypot(q.x - a.x, q.y - a.y)))).toBeLessThan(0.001);
      expect(Math.min(Math.abs(a.z - c.z0), Math.abs(a.z - c.z1))).toBeLessThan(0.001);
    }
  }
}

describe('caixa dos pontos de ancoragem', () => {
  const casos: [string, string[]][] = [['vaso', ['vaso']], ['lavatório', ['lavatorio']], ['luminária', ['luminaria']], ['sofá a 30°', ['sofa']], ['parede reta', ['reta']], ['parede curva', ['curva']], ['três peças', ['vaso', 'lavatorio', 'sofa']]];
  it.each(casos)('%s: 9 pontos na 3D e 5 na planta, sobre a caixa', (_nome, ids) => confere(cena(), ids));

  it('o lavatório inclui o sifão e a torneira desenhados', () => {
    const c = caixaDaSelecao(cena().store.project, ['lavatorio'])!;
    expect(c.z1 - c.z0).toBeGreaterThan(0.3);
  });

  it('a caixa de uma peça é a justa da malha, girada com ela e na posição atual', () => {
    const ctx = cena();
    for (const id of ['vaso', 'lavatorio', 'luminaria', 'sofa']) {
      for (const z of [0, 0.4]) {
        ctx.store.exec({ type: 'updateComponent', id, patch: { z } });
        const e = ctx.store.project.elements[id] as Component;
        const local = caixaDaMalha(ctx.store.project, e)!;
        const [cos, sen] = [Math.cos(e.rotation), Math.sin(e.rotation)];
        const c = caixaDaSelecao(ctx.store.project, [id])!;
        for (const x of [local.min[0], local.max[0]]) {
          for (const y of [local.min[1], local.max[1]]) {
            const q = { x: e.x + x * cos - y * sen, y: e.y + x * sen + y * cos };
            expect(Math.min(...c.anel.map((a) => Math.hypot(a.x - q.x, a.y - q.y)))).toBeLessThan(0.001);
          }
        }
        expect(c.z0).toBeCloseTo(e.z + local.min[2], 3);
        expect(c.z1).toBeCloseTo(e.z + local.max[2], 3);
      }
    }
  });
});
