import { describe, expect, it } from 'vitest';
import { createEmptyProject, ProjectStore, makeEspalhamento, makeTrepadeira, makeWall } from '@hestia/model';
import { folhasDaTrepadeira, plantasDoEspalhamento, plantasDoProjeto, quantitativoVegetacao } from './vegetacao.ts';

const mistura = [
  { especieId: 'ipe_amarelo', peso: 1, altura: 8, copa: 6 },
  { especieId: 'clusia', peso: 3, altura: 2, copa: 1.5 },
];
const regiao = (over = {}) =>
  makeEspalhamento({ id: 'e1', levelId: 'lv_0', forma: 'regiao', tracado: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], mistura, densidade: 0.2, distanciaMinima: 1, semente: 42, ...over });
const proj = (e: ReturnType<typeof regiao>) => {
  const s = new ProjectStore(createEmptyProject('T'));
  s.exec({ type: 'addEspalhamento', espalhamento: e });
  return s;
};

describe('espalhamento: determinístico e dentro da regra', () => {
  it('mesma semente, mesmo resultado; semente diferente, resultado diferente', () => {
    const a = plantasDoEspalhamento(proj(regiao()).project, regiao() as never);
    const b = plantasDoEspalhamento(proj(regiao()).project, regiao() as never);
    const c = plantasDoEspalhamento(proj(regiao({ semente: 43 })).project, regiao({ semente: 43 }) as never);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(40);
    expect(c[0]!.at).not.toEqual(a[0]!.at);
  });

  it('respeita a região, a distância mínima e os pesos da mistura', () => {
    const e = regiao({ densidade: 0.5 });
    const pl = plantasDoEspalhamento(proj(e).project, e as never);
    for (const q of pl) expect(q.at.x >= 0 && q.at.x <= 20 && q.at.y >= 0 && q.at.y <= 20).toBe(true);
    for (let i = 0; i < pl.length; i++) for (let j = i + 1; j < pl.length; j++) expect(Math.hypot(pl[i]!.at.x - pl[j]!.at.x, pl[i]!.at.y - pl[j]!.at.y)).toBeGreaterThanOrEqual(1 - 1e-9);
    const clusia = pl.filter((q) => q.especieId === 'clusia').length;
    expect(clusia / pl.length).toBeGreaterThan(0.55);
    expect(clusia / pl.length).toBeLessThan(0.95);
  });

  it('variação de escala fica no intervalo e sem variação as medidas são as da espécie', () => {
    const e = regiao({ variacaoEscala: 0.2 });
    for (const q of plantasDoEspalhamento(proj(e).project, e as never)) {
      const base = q.especieId === 'clusia' ? 2 : 8;
      expect(q.altura).toBeGreaterThanOrEqual(base * 0.8 - 1e-9);
      expect(q.altura).toBeLessThanOrEqual(base * 1.2 + 1e-9);
    }
    const f = regiao({ variacaoEscala: 0, variacaoGiro: 0 });
    for (const q of plantasDoEspalhamento(proj(f).project, f as never)) {
      expect(q.giro).toBe(0);
      expect(q.altura).toBe(q.especieId === 'clusia' ? 2 : 8);
    }
  });

  it('borracha remove só as plantas dentro dela e não muda as vizinhas', () => {
    const e = regiao();
    const todas = plantasDoEspalhamento(proj(e).project, e as never);
    const eb = regiao({ borrachas: [{ at: { x: 10, y: 10 }, raio: 4 }] });
    const sem = plantasDoEspalhamento(proj(eb).project, eb as never);
    expect(sem.length).toBeLessThan(todas.length);
    for (const q of sem) expect(todas.find((t) => t.id === q.id)).toEqual(q);
    for (const q of sem) expect(Math.hypot(q.at.x - 10, q.at.y - 10)).toBeGreaterThan(4);
  });

  it('não planta sobre parede nem piscina sem permissão, e planta com permissão', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: Object.keys(s.project.wallTypes)[0]!, levelId: 'lv_0', a: { x: 0, y: 10 }, b: { x: 20, y: 10 } }) });
    const e = regiao({ densidade: 2, distanciaMinima: 0.1 });
    s.exec({ type: 'addEspalhamento', espalhamento: e });
    const sem = plantasDoEspalhamento(s.project, e as never);
    const com = plantasDoEspalhamento(s.project, { ...e, permitirSobreConstrucao: true } as never);
    expect(com.length).toBeGreaterThan(sem.length);
    expect(sem.every((q) => Math.abs(q.at.y - 10) > 0.05)).toBe(true);
  });

  it('cerca viva segue a linha, com espaçamento pela densidade', () => {
    const e = makeEspalhamento({ id: 'c', levelId: 'lv_0', forma: 'cerca', tracado: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mistura, densidade: 2, raio: 0.2, semente: 3 });
    const pl = plantasDoEspalhamento(proj(e as never).project, e as never);
    expect(pl.length).toBeGreaterThanOrEqual(19);
    expect(pl.length).toBeLessThanOrEqual(22);
    for (const q of pl) expect(Math.abs(q.at.y)).toBeLessThanOrEqual(0.13);
  });

  it('milhares de plantas saem rápido e o teto protege contra exagero', () => {
    const e = regiao({ densidade: 3, distanciaMinima: 0.3, tracado: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], mistura: [mistura[0]!] });
    const t0 = performance.now();
    const pl = plantasDoEspalhamento(proj(e).project, e as never);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(pl.length).toBeGreaterThan(5000);
    expect(pl.length).toBeLessThanOrEqual(20000);
  });
});

describe('quantitativo e lista única', () => {
  it('soma por espécie, porte pela altura e área de forração', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addPlanta', planta: { kind: 'planta', id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 0, y: 0 }, altura: 8, copa: 6, giro: 0, semente: 1, hospedeiro: 'terreno', cotaBase: 0, mark: '', comments: '' } });
    const f = makeEspalhamento({ id: 'f', levelId: 'lv_0', forma: 'regiao', tracado: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], mistura: [{ especieId: 'grama_amendoim', peso: 1, altura: 0.2, copa: 0.3 }], densidade: 1, distanciaMinima: 0.3 });
    s.exec({ type: 'addEspalhamento', espalhamento: f });
    const q = quantitativoVegetacao(s.project);
    expect(q.linhas.find((l) => l.especieId === 'ipe_amarelo')).toMatchObject({ quantidade: 1, porte: 'grande' });
    expect(q.linhas.find((l) => l.especieId === 'grama_amendoim')?.porte).toBe('pequeno');
    expect(q.areaForracao).toBeCloseTo(100, 6);
    expect(plantasDoProjeto(s.project).length).toBe(q.total);
  });
});

describe('trepadeira contorna portas e janelas', () => {
  it('nenhuma folha cai dentro do vão e a cobertura maior gera mais folhas', () => {
    const s = new ProjectStore(createEmptyProject('T'));
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: Object.keys(s.project.wallTypes)[0]!, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 }) });
    s.exec({ type: 'addOpening', opening: { id: 'o', kind: 'window', typeId: 'ot_j120', hostId: 'w', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const t = (cobertura: number) => makeTrepadeira({ id: 't', levelId: 'lv_0', hostId: 'w', especieId: 'x', cobertura, altura: 3, folgaAberturas: 0.1, face: 'a' });
    const cheia = folhasDaTrepadeira(s.project, { ...t(1), order: 0 });
    const meia = folhasDaTrepadeira(s.project, { ...t(0.5), order: 0 });
    expect(meia.length).toBeLessThan(cheia.length * 0.7);
    for (const f of cheia) {
      const dentro = f.pos[0] > 3 - 0.6 && f.pos[0] < 3 + 0.6 && f.pos[2] > 1.1 && f.pos[2] < 2.3;
      expect(dentro).toBe(false);
    }
    expect(cheia.every((f) => f.pos[2] >= 0 && f.pos[2] <= 3.001)).toBe(true);
  });
});
