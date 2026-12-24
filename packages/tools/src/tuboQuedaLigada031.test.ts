import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component, type Familia, type Wall } from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';

function cena() {
  const p = createEmptyProject('queda');
  p.componentFamilies = Object.fromEntries([VASO, ESGOTO].map((id): [string, Familia] => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  p.elements.alvo = { ...trechoDeTubo([4, -5, 0], [7, -5, 0], { id: ESGOTO }, 50, { id: 'alvo', levelId: 'lv_0' })!, order: 1 };
  const ctx = makeEnv(new ProjectStore(p));
  const ditos: string[] = [];
  ctx.env.say = (m) => { ditos.push(m); };
  ctx.env.gridStep = () => 0.01;
  ctx.env.options().componentFamilyId = ESGOTO;
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 20, y: 3 } }) as Wall });
  ctx.store.exec({ type: 'addComponent', component: { id: 'vs1', kind: 'component', familyId: VASO, typeId: 'vaso360', levelId: 'lv_0', x: 6, y: -5.6, z: 0, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1' } });
  ligarTodasAsPortas(ctx.env, { ids: ['vs1'] });
  const comp = (id: string) => ctx.store.project.elements[id] as Component;
  const queda = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => Object.values(c.ligacoes ?? {}).some((l) => l.componenteId === 'vs1') && c.familyId === ESGOTO)!.id;
  ctx.env.setSelection([queda]);
  ditos.length = 0;
  return { ctx, ditos, comp, queda };
}

/*
 * O trecho que desce do vaso é segurado pelas ligações (o vaso não anda junto): Mover e Alinhar recusam com aviso, sem afastar a
 * ligação em silêncio. Soltando as ligações (Alt ou "Desconectar"), o mesmo trecho anda.
 */
describe('trecho vertical curto ligado ao vaso', () => {
  it('Mover recusa e avisa; soltando as ligações, anda', () => {
    const { ctx, ditos, comp, queda } = cena();
    const c = comp(queda);
    const antes = ctx.store.project;
    const mover = () => { const m = tool('move', ctx.env); clickAt(m, c.x, c.y); clickAt(m, c.x + 0.5, c.y + 0.5); };
    mover();
    expect(ctx.store.project).toBe(antes);
    expect(ditos.at(-1)).toContain('ligações deste trecho');
    ctx.env.options().moveDisjoin = true;
    mover();
    expect(comp(queda).x).toBeCloseTo(c.x + 0.5, 6);
    expect(comp('vs1').x).toBe(6);
  });

  it('Alinhar recusa porque afastaria a ligação', () => {
    const { ctx, ditos, comp, queda } = cena();
    ctx.env.options().alignPrefer = 'eixos';
    const antes = ctx.store.project;
    const a = tool('align', ctx.env);
    clickAt(a, 15, 3);
    clickAt(a, comp(queda).x, comp(queda).y);
    expect(ctx.store.project).toBe(antes);
    expect(ditos.at(-1)).toContain('ligação afastada');
  });
});
