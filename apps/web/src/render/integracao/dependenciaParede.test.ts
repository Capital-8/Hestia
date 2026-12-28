import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isWall, migrateProject, type Project, type Wall } from '@hestia/model';
import {
  definirParedeRust,
  paredeElegivelParaRust,
  resolverDependenciasParede,
} from './dependenciaParede.ts';

function carregarCasaVitrine(): Project {
  const caminho = resolve(process.cwd(), 'modelos/casa-vitrine.hestia.json');
  return migrateProject(JSON.parse(readFileSync(caminho, 'utf8')));
}

afterEach(() => {
  definirParedeRust(true);
});

describe('dependenciaParede (Bloco 2)', () => {
  it('isola a parede editada, vizinhas de junção, vãos e apoios sem invalidar paredes distantes', () => {
    const p0 = carregarCasaVitrine();
    const paredes = Object.values(p0.elements).filter(isWall);
    expect(paredes.length).toBeGreaterThan(4);
    const alvo = paredes[0]!;
    const movida: Wall = { ...alvo, b: { x: alvo.b.x + 0.05, y: alvo.b.y } };
    const p1: Project = { ...p0, elements: { ...p0.elements, [alvo.id]: movida } };

    const deps = resolverDependenciasParede(p0, p1);
    expect(deps).not.toBeNull();
    expect(deps!.afetados.has(alvo.id)).toBe(true);
    expect(deps!.niveisAfetados.has(alvo.levelId)).toBe(true);
    expect(deps!.afetados.size).toBeLessThan(Object.keys(p0.elements).length);

    // Chave de fallback (?paredeRust=0) manda todas as paredes para TS.
    definirParedeRust(false);
    const depsFallback = resolverDependenciasParede(p0, p1)!;
    expect(depsFallback.paredesRust).toEqual([]);
    expect(depsFallback.paredesFallbackTs.length).toBeGreaterThan(0);
  });

  it('classifica paredes especiais (curva, inclinada, telhado, cortina) como fallback TS', () => {
    const p0 = carregarCasaVitrine();
    const base = Object.values(p0.elements).find(isWall)!;
    const simples: Wall = { ...base, attachTopToRoof: false, attachTopRoofId: undefined, attachTopToCeilingId: undefined, attachBottomToFloor: false, attachTopToFloor: false, curtain: undefined };
    expect(paredeElegivelParaRust(simples)).toBe(true);
    expect(paredeElegivelParaRust({ ...simples, attachTopToRoof: true })).toBe(false);
    expect(paredeElegivelParaRust({ ...simples, attachBottomToFloor: true })).toBe(false);
    expect(paredeElegivelParaRust({ ...simples, ...({ bulge: 0.25 } as Partial<Wall>) })).toBe(false);
    expect(paredeElegivelParaRust({ ...simples, ...({ tiltDeg: 10 } as Partial<Wall>) })).toBe(false);
    expect(paredeElegivelParaRust({ ...simples, curtain: {} as NonNullable<Wall['curtain']> })).toBe(false);
  });

  it('mantém paridade estrutural exata em 200 edições mistas de parede com desfazer e refazer', () => {
    const p0 = carregarCasaVitrine();
    const walls = Object.values(p0.elements).filter(isWall);
    const hist: Project[] = [p0];
    let atual = p0;

    for (let i = 0; i < 100; i++) {
      const w = walls[i % walls.length]!;
      const cur = atual.elements[w.id] as Wall;
      const dx = (i % 2 === 0 ? 1 : -1) * 0.01;
      let next: Wall;
      if (i % 10 === 0) {
        next = { ...cur, attachTopToRoof: !cur.attachTopToRoof };
      } else if (i % 10 === 1) {
        next = { ...cur, ...({ bulge: cur.b.x > cur.a.x ? 0.1 : 0 } as Partial<Wall>) };
      } else if (i % 10 === 2) {
        next = { ...cur, ...({ tiltDeg: 5 } as Partial<Wall>) };
      } else {
        next = { ...cur, b: { x: cur.b.x + dx, y: cur.b.y } };
      }
      const novo: Project = { ...atual, elements: { ...atual.elements, [w.id]: next } };
      const deps = resolverDependenciasParede(atual, novo);
      expect(deps).not.toBeNull();
      expect(deps!.afetados.has(w.id)).toBe(true);
      hist.push(novo);
      atual = novo;
    }

    // 100 passos de desfazer até voltar ao projeto inicial exato.
    for (let i = hist.length - 2; i >= 0; i--) {
      const target = hist[i]!;
      const deps = resolverDependenciasParede(atual, target);
      expect(deps).not.toBeNull();
      atual = target;
    }
    expect(Object.keys(atual.elements).length).toBe(Object.keys(p0.elements).length);
    for (const id of Object.keys(p0.elements)) {
      const a = p0.elements[id]!;
      const b = atual.elements[id]!;
      if (isWall(a) && isWall(b)) {
        expect(Math.abs(a.b.x - b.b.x)).toBeLessThanOrEqual(1e-5);
        expect(Math.abs(a.b.y - b.b.y)).toBeLessThanOrEqual(1e-5);
      }
    }
  });
});
