import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { applyCommand, migrateProject, ProjectStore, type Id, type Project } from './index.ts';
import { obterIndiceElementos } from './indiceElementosComando.ts';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(gunzipSync(readFileSync(`tests/fixtures/cenas/${nome}.hestia.json.gz`)).toString('utf8'));
  return migrateProject(raw);
}

describe('edicao incremental: contagem de varreduras no draft e paridade', () => {
  it('mover 1 componente ou 1 parede em muito-grande nao varre todos os elementos do draft', () => {
    const p = carregarCena('muito-grande');
    const wall = Object.values(p.elements).find((e) => e.kind === 'wall')!;
    const comp = Object.values(p.elements).find((e) => e.kind === 'component')!;
    let reads = 0;
    const elementsProxy = new Proxy(p.elements, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && prop in target) reads++;
        return Reflect.get(target, prop, receiver);
      },
    });
    const pContado: Project = { ...p, elements: elementsProxy };
    // Aquece o indice uma vez para medir apenas as leituras de execucao do comando.
    obterIndiceElementos(pContado);

    reads = 0;
    applyCommand(pContado, { type: 'transform', ids: [comp.id as Id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
    expect(reads).toBeLessThan(200);

    reads = 0;
    applyCommand(pContado, { type: 'transform', ids: [wall.id as Id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
    // Parede consulta apenas a faixa vertical de niveis proximos (<= 1000 vs 9809 elementos).
    expect(reads).toBeLessThan(1000);

    const store = new ProjectStore(p);
    store.exec({ type: 'transform', ids: [comp.id as Id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
    expect(store.lastTouchedIds).toEqual([comp.id]);
  });

  it.each(['pequena', 'media', 'muito-grande'] as const)(
    'paridade apos mover, girar, apagar, desfazer e refazer (%s)',
    (cena) => {
      const p0 = carregarCena(cena);
      const wall = Object.values(p0.elements).find((e) => e.kind === 'wall');
      const comp = Object.values(p0.elements).find((e) => e.kind === 'component');
      const store = new ProjectStore(p0);
      if (wall) {
        const ax0 = wall.a.x;
        store.exec({ type: 'transform', ids: [wall.id], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
        expect((store.project.elements[wall.id] as typeof wall).a.x).toBeCloseTo(ax0 + 0.5, 6);
        store.undo();
        expect((store.project.elements[wall.id] as typeof wall).a.x).toBeCloseTo(ax0, 6);
        store.redo();
        expect((store.project.elements[wall.id] as typeof wall).a.x).toBeCloseTo(ax0 + 0.5, 6);
        store.undo();
      }
      if (comp) {
        const r0 = comp.rotation;
        store.exec({ type: 'transform', ids: [comp.id], transform: { kind: 'rotate', about: { x: comp.x, y: comp.y }, angle: Math.PI / 4 } });
        const r1 = (store.project.elements[comp.id] as typeof comp).rotation;
        expect(Math.abs(Math.atan2(Math.sin(r1 - (r0 + Math.PI / 4)), Math.cos(r1 - (r0 + Math.PI / 4))))).toBeLessThan(1e-6);
        store.undo();
        expect((store.project.elements[comp.id] as typeof comp).rotation).toBeCloseTo(r0, 6);
        store.exec({ type: 'deleteElements', ids: [comp.id] });
        expect(store.project.elements[comp.id]).toBeUndefined();
        store.undo();
        expect(store.project.elements[comp.id]).toBeDefined();
        store.redo();
        expect(store.project.elements[comp.id]).toBeUndefined();
      }
    },
  );
});
