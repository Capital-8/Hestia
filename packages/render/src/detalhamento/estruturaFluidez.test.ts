import { describe, expect, it } from 'vitest';
import { makeColumn, makeFooting, makePile, makeSlab, ProjectStore, type Element, type Project } from '@hestia/model';
import { detalharBloco, detalharEstaca, detalharLaje, detalharPilar, detalharSapata } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';

/** 400 elementos com armadura: 100 pilares, 100 sapatas sob eles, 80 blocos, 80 estacas e 40 lajes. */
function projetoGrande(): { store: ProjectStore; chamadas: ((p: Project) => unknown)[] } {
  const base = projetoEstrutural().project;
  const p: Project = { ...base, elements: {} };
  const el: Record<string, Element> = {};
  let ordem = 1;
  const add = (e: object): void => {
    const x = e as { id: string };
    el[x.id] = { ...(e as Element), order: ordem++ } as Element;
  };
  const chamadas: ((p: Project) => unknown)[] = [];
  for (let i = 0; i < 100; i++) {
    add(makeColumn({ id: `P${i}`, typeId: 'ct_t2', levelId: 'lv_0', at: { x: (i % 10) * 6, y: Math.floor(i / 10) * 6 }, height: 3, marca: `P${i}` } as never));
    add(makeFooting({ id: `S${i}`, typeId: 'ft_s1', levelId: 'lv_0', at: { x: (i % 10) * 6, y: Math.floor(i / 10) * 6 }, columnId: `P${i}`, marca: `S${i}`, heightOffset: -0.5 } as never));
    chamadas.push((q) => detalharPilar(q, `P${i}`), (q) => detalharSapata(q, `S${i}`));
  }
  for (let i = 0; i < 80; i++) {
    add(makeFooting({ id: `B${i}`, typeId: 'ft_b2', levelId: 'lv_0', at: { x: (i % 10) * 6, y: 70 + Math.floor(i / 10) * 6 }, marca: `B${i}`, heightOffset: -0.5 } as never));
    add(makePile({ id: `E${i}`, typeId: 'pt_e1', levelId: 'lv_0', at: { x: (i % 10) * 6, y: 130 + Math.floor(i / 10) * 6 }, marca: `E${i}`, length: 5, topOffset: -0.5 } as never));
    chamadas.push((q) => detalharBloco(q, `B${i}`), (q) => detalharEstaca(q, `E${i}`));
  }
  for (let i = 0; i < 40; i++) {
    add(makeSlab({ id: `L${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 200 + i * 5 }, { x: 4, y: 200 + i * 5 }, { x: 4, y: 204 + i * 5 }, { x: 0, y: 204 + i * 5 }], marca: `L${i}` } as never));
    chamadas.push((q) => detalharLaje(q, `L${i}`));
  }
  p.elements = el;
  return { store: new ProjectStore(p), chamadas };
}

describe('fluidez do detalhamento estrutural: 400 elementos com armadura', () => {
  it('a segunda passada pelos 400 reutiliza o cache (mesmos objetos) e custa poucos milissegundos', () => {
    const { store, chamadas } = projetoGrande();
    expect(chamadas).toHaveLength(400);
    const t0 = performance.now();
    const primeira = chamadas.map((f) => f(store.project));
    const dt1 = performance.now() - t0;
    const t1 = performance.now();
    const segunda = chamadas.map((f) => f(store.project));
    const dt2 = performance.now() - t1;
    console.log(`DETALHAMENTO ESTRUTURAL 400 elementos: 1a passada ${dt1.toFixed(0)} ms, 2a passada ${dt2.toFixed(1)} ms`);
    segunda.forEach((r, i) => expect(r).toBe(primeira[i]));
    expect(dt2).toBeLessThan(80);
  }, 30_000);

  it('editar um pilar refaz só o pilar e a sapata que o lê (2 de 400)', () => {
    const { store, chamadas } = projetoGrande();
    const antes = chamadas.map((f) => f(store.project));
    store.exec({ type: 'updateElements', ids: ['P7'], patch: { marca: 'PX' } });
    const depois = chamadas.map((f) => f(store.project));
    const mudou = depois.filter((r, i) => r !== antes[i]);
    expect(mudou.length).toBeLessThanOrEqual(2);
  }, 30_000);
});
