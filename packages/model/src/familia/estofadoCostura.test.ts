import { describe, expect, it } from 'vitest';
import { corpoEstofadoInflado, dimensoesEstofado, inflarEstofado, LIMITE_TRIANGULOS_PESPONTO, type OpcoesEstofadoInflar } from './estofadoInflar.ts';
import { mapaDeArestas, numeroDeVertices, problemaDaMalha, triangulosDaMalha, type MalhaControle } from './malhaEditavel.ts';

const BASE: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.6,
  profundidadeM: 0.4,
  espessuraBordaM: 0.12,
  pressaoM: 0.06,
  vincoBorda: 0.5,
  divisoes: 8,
  raioCantoM: 0.04,
};

function fechadaComDuasFacesPorAresta(m: MalhaControle): boolean {
  const arestas = mapaDeArestas(m);
  if ([...arestas.values()].some((a) => a.faces.length !== 2)) return false;
  const dirigidas = new Map<string, number>();
  for (const f of m.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      const b = f[(i + 1) % f.length]!;
      const k = `${a}>${b}`;
      dirigidas.set(k, (dirigidas.get(k) ?? 0) + 1);
    }
  }
  return [...dirigidas.values()].every((n) => n === 1) && [...dirigidas.keys()].every((k) => {
    const [a, b] = k.split('>').map(Number) as [number, number];
    return dirigidas.get(`${b}>${a}`) === 1;
  });
}

function semNan(m: MalhaControle): boolean {
  return m.vertices.every((v) => Number.isFinite(v)) && m.faces.every((f) => f.every((v) => Number.isInteger(v) && v >= 0 && v < numeroDeVertices(m)));
}

describe('estofado: acabamentos de costura', () => {
  it('vivo, costura rebaixada com gomos e pesponto mantêm a malha fechada e sem NaN', () => {
    const casos: OpcoesEstofadoInflar[] = [
      {
        ...BASE,
        vivo: true,
        vivoDiametroM: 0.008,
        vivoMaterial: 'comp_tecido_linho',
        costuraRebaixadaM: 0.004,
        gomosComprimento: 3,
        gomosLargura: 2,
        gomosProfundidadeM: 0.008,
        pesponto: true,
        pespontoPassoM: 0.02,
        pespontoMaterial: 'comp_tecido_couro',
      },
      {
        ...BASE,
        contorno: 'circulo',
        larguraM: 0.6,
        profundidadeM: 0.6,
        raioCantoM: undefined,
        vivo: true,
        vivoDiametroM: 0.006,
        costuraRebaixadaM: 0.003,
        gomosLargura: 4,
        gomosProfundidadeM: 0.006,
        pesponto: true,
        pespontoPassoM: 0.03,
      },
    ];
    for (const o of casos) {
      const m = inflarEstofado(o);
      expect(semNan(m)).toBe(true);
      expect(problemaDaMalha(m)).toBeNull();
      expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
      expect(m.faces.length).toBeLessThanOrEqual(4096);
      if (m.materiais !== undefined) {
        expect(m.materiais).toHaveLength(m.faces.length);
        expect(m.materiais.some((x) => x !== '')).toBe(true);
      }
    }
  });

  it('o vivo segue o contorno, em cima e embaixo, e usa o material próprio', () => {
    const o: OpcoesEstofadoInflar = { ...BASE, vivo: true, vivoDiametroM: 0.01, vivoMaterial: 'comp_tecido_couro' };
    const m = inflarEstofado(o);
    const base = 2 * 9 * 9;
    const porAneis = 2 * 4 * 8 * 6;
    expect(numeroDeVertices(m)).toBe(base + porAneis);
    const dims = dimensoesEstofado(o);
    const r = 0.01 / 2;
    const baseSem = inflarEstofado(BASE);
    const topoCentros: Array<[number, number, number]> = [];
    const fundoCentros: Array<[number, number, number]> = [];
    const n = 8;
    const contorno: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) contorno.push([i, 0]);
    for (let j = 0; j < n; j++) contorno.push([n, j]);
    for (let i = n; i > 0; i--) contorno.push([i, n]);
    for (let j = n; j > 0; j--) contorno.push([0, j]);
    for (const [i, j] of contorno) {
      const topo = j * 9 + i;
      const fundo = 81 + topo;
      topoCentros.push([(baseSem.vertices[topo * 3]! - 0.5) * dims[0], (baseSem.vertices[topo * 3 + 1]! - 0.5) * dims[1], baseSem.vertices[topo * 3 + 2]! * dims[2]]);
      fundoCentros.push([(baseSem.vertices[fundo * 3]! - 0.5) * dims[0], (baseSem.vertices[fundo * 3 + 1]! - 0.5) * dims[1], baseSem.vertices[fundo * 3 + 2]! * dims[2]]);
    }
    const distXY = (x: number, y: number, c: [number, number, number]): number => Math.hypot(x - c[0], y - c[1]);
    let topoAcima = false;
    let topoAbaixo = false;
    let fundoAcima = false;
    let fundoAbaixo = false;
    const zTopo = Math.max(...topoCentros.map((c) => c[2]));
    const zFundo = Math.min(...fundoCentros.map((c) => c[2]));
    for (let v = base; v < numeroDeVertices(m); v++) {
      const x = (m.vertices[v * 3]! - 0.5) * dims[0];
      const y = (m.vertices[v * 3 + 1]! - 0.5) * dims[1];
      const z = m.vertices[v * 3 + 2]! * dims[2];
      const centros = v < base + (porAneis / 2) ? topoCentros : fundoCentros;
      const menor = Math.min(...centros.map((c) => distXY(x, y, c)));
      expect(menor).toBeLessThanOrEqual(r + 1e-9);
      if (v < base + porAneis / 2) {
        if (z > zTopo) topoAcima = true;
        if (z < zTopo) topoAbaixo = true;
      } else {
        if (z > zFundo) fundoAcima = true;
        if (z < zFundo) fundoAbaixo = true;
      }
    }
    expect(topoAcima && topoAbaixo).toBe(true);
    expect(fundoAcima && fundoAbaixo).toBe(true);
    const baseFaces = inflarEstofado(BASE).faces.length;
    expect(m.materiais).toBeDefined();
    expect(m.materiais!.slice(0, baseFaces).every((x) => x === '')).toBe(true);
    expect(m.materiais!.slice(baseFaces).every((x) => x === 'comp_tecido_couro')).toBe(true);
  });

  it('o vivo no contorno circular acompanha o raio do círculo', () => {
    const o: OpcoesEstofadoInflar = {
      ...BASE,
      contorno: 'circulo',
      larguraM: 0.6,
      profundidadeM: 0.6,
      raioCantoM: undefined,
      vivo: true,
      vivoDiametroM: 0.008,
    };
    const m = inflarEstofado(o);
    const dims = dimensoesEstofado(o);
    const r = 0.008 / 2;
    const raio = 0.6 / 2;
    const base = 2 * 9 * 9;
    for (let v = base; v < numeroDeVertices(m); v++) {
      const x = (m.vertices[v * 3]! - 0.5) * dims[0];
      const y = (m.vertices[v * 3 + 1]! - 0.5) * dims[1];
      const d = Math.hypot(x, y);
      expect(d).toBeGreaterThanOrEqual(raio - r - 1e-9);
      expect(d).toBeLessThanOrEqual(raio + r + 1e-9);
    }
  });

  it('a costura rebaixada cria o sulco na linha de costura', () => {
    const sem = inflarEstofado(BASE);
    const com = inflarEstofado({ ...BASE, costuraRebaixadaM: 0.006 });
    const borda = 6; // i=6, j=0 (meio da borda de baixo)
    const topo = borda;
    const interior = 4 * 9 + 6;
    expect(com.vertices[topo * 3 + 2]!).toBeLessThan(sem.vertices[topo * 3 + 2]!);
    expect(com.vertices[interior * 3 + 2]!).toBeCloseTo(sem.vertices[interior * 3 + 2]!, 12);
  });

  it('os gomos reduzem a altura na linha, no comprimento e na largura', () => {
    const sem = inflarEstofado(BASE);
    const centro = 4 * 9 + 4;
    const largura = inflarEstofado({ ...BASE, gomosLargura: 2, gomosProfundidadeM: 0.02 });
    expect(largura.vertices[centro * 3 + 2]!).toBeLessThan(sem.vertices[centro * 3 + 2]!);
    const alturaSem = sem.vertices[centro * 3 + 2]!;
    const alturaLinha = largura.vertices[centro * 3 + 2]!;
    const dist = inflarEstofado({ ...BASE, gomosComprimento: 2, gomosProfundidadeM: 0.02 });
    expect(dist.vertices[centro * 3 + 2]!).toBeLessThan(alturaSem);
    expect(dist.vertices[centro * 3 + 2]!).toBeCloseTo(alturaLinha, 12);
  });

  it('o pesponto respeita o limite de triângulos e continua sendo geometria leve', () => {
    const base = inflarEstofado(BASE);
    const dims = dimensoesEstofado(BASE);
    const trisBase = triangulosDaMalha(base, dims).indices.length / 3;
    const com = inflarEstofado({ ...BASE, pesponto: true, pespontoPassoM: 0.0001 });
    const tris = triangulosDaMalha(com, dims).indices.length / 3;
    const trisPesponto = tris - trisBase;
    expect(trisPesponto).toBeGreaterThan(0);
    expect(trisPesponto).toBeLessThanOrEqual(LIMITE_TRIANGULOS_PESPONTO);
    expect(trisPesponto).toBeLessThanOrEqual(2400);
    expect(com.faces.length).toBeLessThanOrEqual(4096);
    expect(problemaDaMalha(com)).toBeNull();
  });

  it('os acabamentos são determinísticos e o corpo congela tudo numa malha editável comum', () => {
    const o: OpcoesEstofadoInflar = {
      ...BASE,
      vivo: true,
      vivoDiametroM: 0.007,
      vivoMaterial: 'comp_tecido_linho',
      costuraRebaixadaM: 0.004,
      gomosLargura: 3,
      gomosProfundidadeM: 0.008,
      pesponto: true,
      pespontoPassoM: 0.015,
      pespontoMaterial: 'comp_tecido_couro',
    };
    const a = inflarEstofado(o);
    const b = inflarEstofado(o);
    expect(a).toEqual(b);
    const corpoA = corpoEstofadoInflado('e1', 'Almofada', o);
    const corpoB = corpoEstofadoInflado('e1', 'Almofada', o);
    expect(corpoA).toEqual(corpoB);
    expect(corpoA.forma.tipo).toBe('malhaEditavel');
    if (corpoA.forma.tipo === 'malhaEditavel') {
      expect(corpoA.forma.vertices).toEqual(a.vertices);
      expect(corpoA.forma.faces).toEqual(a.faces);
      expect(corpoA.forma.materiais).toEqual(a.materiais);
    }
  });
});
