import { describe, expect, it } from 'vitest';
import { dimensoesEstofado, inflarEstofado, type OpcoesEstofadoInflar } from './estofadoInflar.ts';
import { triangulosDaMalha, type MalhaControle } from './malhaEditavel.ts';
import { resolverMaterialVisualCorpo } from './materiaisInstalacoes.ts';

const BASE: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.5,
  profundidadeM: 0.5,
  espessuraBordaM: 0.12,
  pressaoM: 0.04,
  vincoBorda: 0.8,
  divisoes: 12,
  raioCantoM: 0.06,
};

const alturaTopo = (o: OpcoesEstofadoInflar, i: number, j: number): number => {
  const m = inflarEstofado(o);
  const n = Math.round(o.divisoes);
  const lado = n + 1;
  return m.vertices[(j * lado + i) * 3 + 2]! * dimensoesEstofado(o)[2];
};

describe('estofado: medidas visíveis na geometria', () => {
  it('pressão de 40 mm forma pança arredondada com o centro 40 mm acima da borda', () => {
    const centro = alturaTopo(BASE, 6, 6);
    const borda = alturaTopo(BASE, 6, 0);
    expect(centro - borda).toBeCloseTo(0.04, 6);
    // A 2/3 do meio, a pança ainda tem de estar alta (perfil arredondado, não caixa): ~26,1 mm acima da borda.
    const doisTercos = alturaTopo(BASE, 10, 6);
    expect(doisTercos - borda).toBeGreaterThan(0.025);
    expect(doisTercos - borda).toBeLessThan(0.027);
  });

  it('gomos de 8 mm atingem a profundidade pedida mesmo quando a linha cai entre vértices da grade', () => {
    const com: OpcoesEstofadoInflar = { ...BASE, gomosLargura: 2, gomosProfundidadeM: 0.008 };
    const sem: OpcoesEstofadoInflar = { ...BASE, gomosLargura: 0, gomosProfundidadeM: 0 };
    // i=5 (u=-1/6) fica entre o centro e o vértice seguinte; a linha do gomo está em u=0.
    const diferenca = alturaTopo(sem, 5, 4) - alturaTopo(com, 5, 4);
    expect(diferenca).toBeGreaterThan(0.0079);
    expect(diferenca).toBeLessThan(0.0081);
  });

  it('costura rebaixada de 4 mm marca a borda e volta ao nível normal no primeiro vértice interno', () => {
    const com: OpcoesEstofadoInflar = { ...BASE, costuraRebaixadaM: 0.004 };
    const sem: OpcoesEstofadoInflar = { ...BASE, costuraRebaixadaM: 0 };
    const naBorda = alturaTopo(sem, 6, 0) - alturaTopo(com, 6, 0);
    expect(naBorda).toBeGreaterThan(0.0039);
    expect(naBorda).toBeLessThan(0.0041);
    const dentro = alturaTopo(sem, 6, 1) - alturaTopo(com, 6, 1);
    expect(dentro).toBeGreaterThan(0);
    expect(dentro).toBeLessThan(0.0002);
  });

  it('vinco separa as normais mesmo entre faces com ângulo suave', () => {
    const malha: MalhaControle = {
      vertices: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1.2, 0.01, 0, 1.2, 0.01],
      faces: [[0, 1, 2, 3], [3, 2, 4, 5]],
    };
    const lisa = triangulosDaMalha(malha, [1, 1, 1]);
    const vincada = triangulosDaMalha({ ...malha, vincos: { '2-3': 50 } }, [1, 1, 1]);
    const n = (t: { normals: number[] }, c: number): [number, number, number] => [t.normals[c * 3]!, t.normals[c * 3 + 1]!, t.normals[c * 3 + 2]!];
    const pontos = (t: { positions: number[] }, c: number): [number, number, number] => [t.positions[c * 3]!, t.positions[c * 3 + 1]!, t.positions[c * 3 + 2]!];
    const copias = (t: { positions: number[]; normals: number[] }): Array<{ pos: [number, number, number]; normal: [number, number, number] }> =>
      Array.from({ length: t.positions.length / 3 }, (_, c) => ({ pos: pontos(t, c), normal: n(t, c) })).filter((x) => x.pos[0] === 1 && x.pos[1] === 1 && x.pos[2] === 0);
    const dot = (a: [number, number, number], b: [number, number, number]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const copiasLisa = copias(lisa);
    const copiasVincada = copias(vincada);
    expect(copiasLisa).toHaveLength(2);
    expect(copiasVincada).toHaveLength(2);
    expect(dot(copiasLisa[0]!.normal, copiasLisa[1]!.normal)).toBeCloseTo(1, 6);
    expect(dot(copiasVincada[0]!.normal, copiasVincada[1]!.normal)).toBeLessThan(0.999);
  });

  it('mat_estofado (material padrão do corpo) resolve para a cor de estofado do catálogo', () => {
    expect(resolverMaterialVisualCorpo('mat_estofado')).toBe('comp_offwhite');
  });
});
