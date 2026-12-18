import { describe, expect, it } from 'vitest';
import { corpoEstofadoInflado, dimensoesEstofado, inflarEstofado, LIMITE_TRIANGULOS_CAPITONE, type OpcoesEstofadoInflar } from './estofadoInflar.ts';
import { mapaDeArestas, numeroDeVertices, problemaDaMalha, triangulosDaMalha, type MalhaControle } from './malhaEditavel.ts';

const BASE: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.6,
  profundidadeM: 0.6,
  espessuraBordaM: 0.12,
  pressaoM: 0.06,
  vincoBorda: 0.5,
  divisoes: 8,
  raioCantoM: 0.04,
};

const CAPITONE: OpcoesEstofadoInflar = {
  ...BASE,
  capitone: true,
  capitoneFace: 'topo',
  capitonePadrao: 'alinhado',
  capitoneLinhas: 2,
  capitoneColunas: 2,
  capitoneMargemM: 0.15,
  capitonePuxaoM: 0.02,
  capitoneRaioM: 0.12,
  capitoneBotoes: true,
  capitoneBotaoMaterial: 'comp_tecido_couro',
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

describe('estofado capitonê', () => {
  it('gera malha fechada, manifold e sem NaN nas faces de cima e da frente', () => {
    const casos: OpcoesEstofadoInflar[] = [
      CAPITONE,
      { ...CAPITONE, capitonePadrao: 'losango', capitoneLinhas: 3, capitoneColunas: 3 },
      {
        ...BASE,
        profundidadeM: 0.4,
        espessuraBordaM: 0.4,
        pressaoM: 0.03,
        capitone: true,
        capitoneFace: 'frente',
        capitonePadrao: 'losango',
        capitoneLinhas: 3,
        capitoneColunas: 2,
        capitoneMargemM: 0.06,
        capitonePuxaoM: 0.03,
        capitoneRaioM: 0.08,
        capitoneBotoes: true,
        capitoneBotaoMaterial: 'comp_tecido_couro',
      },
      {
        ...BASE,
        contorno: 'circulo',
        larguraM: 0.6,
        profundidadeM: 0.6,
        raioCantoM: undefined,
        capitone: true,
        capitonePadrao: 'alinhado',
        capitoneLinhas: 2,
        capitoneColunas: 3,
        capitoneMargemM: 0.05,
        capitonePuxaoM: 0.015,
        capitoneRaioM: 0.07,
      },
    ];
    for (const o of casos) {
      const m = inflarEstofado(o);
      expect(semNan(m)).toBe(true);
      expect(problemaDaMalha(m)).toBeNull();
      expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
      expect(m.faces.length).toBeLessThanOrEqual(4096);
    }
  });

  it('a altura no botão é menor do que entre os botões', () => {
    const m = inflarEstofado(CAPITONE);
    const indice = (i: number, j: number): number => j * 9 + i;
    const noBotao = [indice(2, 2), indice(6, 2), indice(2, 6), indice(6, 6)].map((v) => m.vertices[v * 3 + 2]!);
    const entreBotoes = m.vertices[indice(4, 4) * 3 + 2]!;
    expect(entreBotoes).toBeCloseTo(1, 12);
    for (const z of noBotao) {
      expect(z).toBeCloseTo(0.8055555555555556, 10);
      expect(z).toBeLessThan(entreBotoes);
    }
  });

  it('os padrões alinhado e em losango têm contagens e puxões distintos', () => {
    const alinhado = inflarEstofado({ ...CAPITONE, capitonePadrao: 'alinhado', capitoneLinhas: 3, capitoneColunas: 3 });
    const losango = inflarEstofado({ ...CAPITONE, capitonePadrao: 'losango', capitoneLinhas: 3, capitoneColunas: 3 });
    expect(alinhado.faces).toHaveLength(2 * 8 * 8 + 4 * 8 + 9 * 24);
    expect(losango.faces).toHaveLength(2 * 8 * 8 + 4 * 8 + 8 * 24);
    expect(alinhado.faces).toHaveLength(376);
    expect(losango.faces).toHaveLength(352);
    expect(alinhado.vertices).not.toEqual(losango.vertices);
    expect(problemaDaMalha(alinhado)).toBeNull();
    expect(problemaDaMalha(losango)).toBeNull();
  });

  it('os vincos ficam marcados entre os botões e a malha continua fechada', () => {
    const m = inflarEstofado({ ...CAPITONE, vincoBorda: 0 });
    expect(m.vincos).toBeDefined();
    expect(Object.keys(m.vincos ?? {}).length).toBeGreaterThan(0);
    const arestas = mapaDeArestas(m);
    for (const k of Object.keys(m.vincos ?? {})) expect(arestas.get(k)?.faces).toHaveLength(2);
    expect(fechadaComDuasFacesPorAresta(m)).toBe(true);
  });

  it('é determinística e o corpo congela a malha editável comum', () => {
    const a = inflarEstofado(CAPITONE);
    const b = inflarEstofado(CAPITONE);
    expect(a).toEqual(b);
    const corpoA = corpoEstofadoInflado('c1', 'Cabeceira', CAPITONE);
    const corpoB = corpoEstofadoInflado('c1', 'Cabeceira', CAPITONE);
    expect(corpoA).toEqual(corpoB);
    expect(corpoA.forma.tipo).toBe('malhaEditavel');
    if (corpoA.forma.tipo === 'malhaEditavel') {
      expect(corpoA.forma.vertices).toEqual(a.vertices);
      expect(corpoA.forma.faces).toEqual(a.faces);
      expect(corpoA.forma.materiais).toBeDefined();
    }
  });

  it('os botões são calotas fechadas com material próprio e podem ser desligados', () => {
    const com = inflarEstofado({ ...CAPITONE, capitoneLinhas: 1, capitoneColunas: 1, capitoneMargemM: 0, capitoneBotoes: true });
    const sem = inflarEstofado({ ...CAPITONE, capitoneLinhas: 1, capitoneColunas: 1, capitoneMargemM: 0, capitoneBotoes: false });
    expect(com.faces).toHaveLength(160 + 24);
    expect(sem.faces).toHaveLength(160);
    expect(com.materiais).toHaveLength(com.faces.length);
    expect(com.materiais!.filter((x) => x === 'comp_tecido_couro')).toHaveLength(24);
    expect(sem.materiais).toBeUndefined();
    expect(problemaDaMalha(com)).toBeNull();
    expect(problemaDaMalha(sem)).toBeNull();
  });

  it('respeita o limite de triângulos do capitonê no topo e na frente', () => {
    const baseTopo = inflarEstofado({ ...BASE, capitone: false });
    const dimsTopo = dimensoesEstofado(BASE);
    const trisBaseTopo = triangulosDaMalha(baseTopo, dimsTopo).indices.length / 3;
    const cheio = inflarEstofado({ ...CAPITONE, capitoneLinhas: 20, capitoneColunas: 20, capitoneMargemM: 0.04, capitoneRaioM: 0.05 });
    const trisCheio = triangulosDaMalha(cheio, dimsTopo).indices.length / 3;
    expect(trisCheio - trisBaseTopo).toBeLessThanOrEqual(LIMITE_TRIANGULOS_CAPITONE);
    expect(trisCheio - trisBaseTopo).toBe(2400);
    expect(cheio.faces).toHaveLength(160 + 75 * 24);
    expect(problemaDaMalha(cheio)).toBeNull();

    const frenteBase: OpcoesEstofadoInflar = { ...BASE, profundidadeM: 0.4, espessuraBordaM: 0.4, pressaoM: 0.03, capitone: false };
    const frenteCom: OpcoesEstofadoInflar = {
      ...frenteBase,
      capitone: true,
      capitoneFace: 'frente',
      capitoneLinhas: 20,
      capitoneColunas: 20,
      capitoneMargemM: 0.04,
      capitonePuxaoM: 0.03,
      capitoneRaioM: 0.05,
    };
    const baseFrente = inflarEstofado(frenteBase);
    const comFrente = inflarEstofado(frenteCom);
    const dimsFrente = dimensoesEstofado(frenteBase);
    const trisBaseFrente = triangulosDaMalha(baseFrente, dimsFrente).indices.length / 3;
    const trisFrente = triangulosDaMalha(comFrente, dimsFrente).indices.length / 3;
    expect(trisFrente - trisBaseFrente).toBeLessThanOrEqual(LIMITE_TRIANGULOS_CAPITONE);
    expect(trisFrente - trisBaseFrente).toBe(2400);
    expect(comFrente.faces.length).toBeLessThanOrEqual(4096);
    expect(fechadaComDuasFacesPorAresta(comFrente)).toBe(true);
    expect(semNan(comFrente)).toBe(true);
  });
});
