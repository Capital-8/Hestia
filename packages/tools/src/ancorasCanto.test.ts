import { describe, expect, it } from 'vitest';
import { DEFAULT_JOIN, familiaDaBiblioteca, isComponent, makeWall, type Component } from '@hestia/model';
import { frameOfWall } from '@hestia/engine';
import { contornoDoElemento } from './ancoras.ts';
import { ancoraDoPonteiro } from './ancoragemGesto.ts';
import { MoveTool } from './transformTools.ts';
import { makeEnv } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

const P = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });

/** Como a vista: captura a âncora sob o ponto e entrega o clique à ferramenta. */
const apontar = (t: MoveTool, env: ReturnType<typeof makeEnv>['env'], p: PointerInfo, destino: boolean, copia = false): void => {
  t.definirAncoraSob(ancoraDoPonteiro(env, p.raw, destino, copia));
  t.click(p);
};

/** Canto de duas paredes (topo em y = 4, esquerda em x = 0) e um sofá solto no meio. */
function cena(rotation: number) {
  const ctx = makeEnv();
  const parede = (id: string, a: { x: number; y: number }, b: { x: number; y: number }): void => {
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id, levelId: 'lv_0', typeId: 'wt_alv14', a, b, sag: 0, joinStart: { ...DEFAULT_JOIN }, joinEnd: { ...DEFAULT_JOIN }, baseOffset: 0, height: 2.8, topLevelId: null, topOffset: 0, locationLine: 'wallCenter', flipped: false, mark: '' }) });
  };
  parede('w1', { x: 0, y: 4 }, { x: 6, y: 4 });
  parede('w2', { x: 0, y: 0 }, { x: 0, y: 4 });
  const sofa = familiaDaBiblioteca('fam_sofa')!;
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(sofa) });
  ctx.store.exec({ type: 'addComponent', component: { id: 'sofa', kind: 'component', familyId: sofa.id, typeId: null, levelId: 'lv_0', x: 3, y: 2, z: 0, rotation, mirrored: false, mark: '' } as Component });
  return ctx;
}

const limites = (ctx: ReturnType<typeof cena>, id: string) => {
  const anel = contornoDoElemento(ctx.store.project, id)[0]!.ring;
  return { x0: Math.min(...anel.map((q) => q.x)), y1: Math.max(...anel.map((q) => q.y)) };
};

/** Faces internas: a da esquerda (maior x de w2) e a do topo (menor y de w1). */
function faces(ctx: ReturnType<typeof cena>) {
  const meia = frameOfWall(ctx.store.project, 'w1')!.thickness / 2;
  return { x: meia, y: 4 - meia };
}

describe('âncora no canto interno', () => {
  for (const [nome, rotation] of [['', 0], [' girado 90°', Math.PI / 2]] as const) {
    for (const copia of [false, true]) {
      it(`${copia ? 'Copiar' : 'Mover'} o sofá${nome}: as duas faces encostam nas faces internas (1 mm)`, () => {
        const ctx = cena(rotation);
        ctx.env.setSelection(['sofa']);
        const de = limites(ctx, 'sofa');
        const face = faces(ctx);
        const t = new MoveTool(ctx.env, copia);
        t.start();
        // Cliques perto (não em cima) das âncoras, do lado de dentro do cômodo.
        apontar(t, ctx.env, P(de.x0 + 0.01, de.y1 - 0.01), false, copia);
        apontar(t, ctx.env, P(face.x + 0.02, face.y - 0.02), true, copia);
        const novo = Object.values(ctx.store.project.elements).find((e) => isComponent(e) && (copia ? e.id !== 'sofa' : e.id === 'sofa'))!;
        const fim = limites(ctx, novo.id);
        expect(Math.abs(fim.x0 - face.x)).toBeLessThan(0.001);
        expect(Math.abs(fim.y1 - face.y)).toBeLessThan(0.001);
      });
    }
  }
});
