import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  escolherTerminalDoBarramento,
  layoutDosModulosDoQuadro,
  retanguloDoModuloDisposto,
  rotasDasLigacoesDoQuadro,
  trilhosDoQuadro,
  type Component,
  type LigacaoInternaQuadro,
  type ModuloQuadro,
  type Project,
  type RetanguloQuadro,
  type TrilhoQuadro,
} from './index.ts';

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(
  extra: Partial<Component> = {},
  values: Component['values'] = {},
  modulos?: ModuloQuadro[],
): { p: Project; c: Component } {
  const p = createEmptyProject('ligacoes-revisao-031');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(modulos ? { modulos } : {}),
    ...(Object.keys(values).length > 0 ? { values } : {}),
    ...extra,
  };
  p.elements.qd = c;
  return { p, c };
}

const modulo = (id: string, extra: Partial<ModuloQuadro> = {}): ModuloQuadro => ({
  id, tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, ...extra,
});

const ligacao = (id: string, origem: string, destino: string): LigacaoInternaQuadro => ({
  id, origem, destino, tipo: 'fase', secaoMm2: 1.5,
});

function segmentoEntraNoRetangulo(a: [number, number], b: [number, number], r: RetanguloQuadro, margem = 1e-4): boolean {
  const xmin = r.x + margem;
  const xmax = r.x + r.largura - margem;
  const zmin = r.z + margem;
  const zmax = r.z + r.altura - margem;
  if (xmax <= xmin || zmax <= zmin) return false;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [a[0] - xmin, xmax - a[0], a[1] - zmin, zmax - a[1]];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return t1 - t0 > 1e-7;
}

describe('revisão 031: ligações internas e rotas do quadro', () => {
  it('rota ortogonal desce da canaleta ao destino sem trecho diagonal', () => {
    // A grade arredonda o destino em 0,2 mm (a ponteira de saída do m2 fica a 193,3 mm; a de entrada do m1, a
    // 193,5 mm). Sem o ponto explícito [s2.x, yCanal, s2.z], a descida até o borne sairia diagonal em y e z.
    const trilhos: TrilhoQuadro[] = [
      { id: 't1', z: 140, recuoEsquerdo: 26, recuoDireito: 26, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
      { id: 't2', z: 246.8, recuoEsquerdo: 26, recuoDireito: 26, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
    ];
    const { p, c } = projetoCom(
      { trilhosQuadro: trilhos },
      { modulosDIN: 12, L: 330, A: 360, P: 95 },
      [
        modulo('m1', { trilho: 1, slot: 0 }),
        modulo('m2', { trilho: 2, slot: 0 }),
      ],
    );
    const comLig = { ...c, ligacoesQuadro: [ligacao('l1', 'borne_entrada_m2', 'borne_entrada_m1')] };
    const { rotas } = rotasDasLigacoesDoQuadro(p, comLig);
    const rota = rotas.get('l1');
    expect(rota).toBeDefined();
    expect(rota!.pontos.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < rota!.pontos.length; i++) {
      const a = rota!.pontos[i - 1]!;
      const b = rota!.pontos[i]!;
      const eixos = [0, 1, 2].filter((k) => Math.abs(a[k]! - b[k]!) > 1e-6).length;
      expect(eixos, `trecho ${i} ortogonal`).toBeLessThanOrEqual(1);
    }
    // O último trecho antes de chegar ao borne muda só em z (no plano do borne), nunca em x ou y junto.
    const penultimo = rota!.pontos[rota!.pontos.length - 2]!;
    const ultimo = rota!.pontos[rota!.pontos.length - 1]!;
    expect(penultimo[0]).toBeCloseTo(ultimo[0], 6);
    expect(penultimo[1]).toBeCloseTo(ultimo[1], 6);
  });

  it('em caixa rasa (P = 10 mm) a canaleta fica em 2 mm, nunca em 6 mm fora do fundo', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 12, P: 10 }, [
      modulo('m1', { trilho: 1, slot: 0 }),
      modulo('m2', { trilho: 1, slot: 1 }),
    ]);
    const comLig = { ...c, ligacoesQuadro: [ligacao('l1', 'borne_saida_m1', 'borne_entrada_m2')] };
    const { rotas } = rotasDasLigacoesDoQuadro(p, comLig);
    const rota = rotas.get('l1');
    expect(rota).toBeDefined();
    const ys = rota!.pontos.map((pt) => pt[1]);
    const canal = ys.filter((y) => Math.abs(y - 43) > 0.01);
    expect(canal.length).toBeGreaterThan(0);
    for (const y of canal) {
      expect(y).toBeCloseTo(2, 6);
      expect(y).toBeLessThanOrEqual(10 - 8);
    }
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
  });

  it('terminal saturado distribui os condutores extras entre os terminais em vez de concentrar no 1', () => {
    const ocupacao = new Map<number, number>([
      [1, 2], [2, 1], [3, 0], [4, 0],
    ]);
    const livre = escolherTerminalDoBarramento(ocupacao, 4, 2);
    expect(livre).toEqual({ terminal: 2, excedeu: false, quantidade: 2 });
    ocupacao.set(livre.terminal, livre.quantidade);

    const cheio = new Map<number, number>([
      [1, 2], [2, 2], [3, 3], [4, 2],
    ]);
    const escolhas: number[] = [];
    for (let k = 0; k < 8; k++) {
      const escolha = escolherTerminalDoBarramento(cheio, 4, 2);
      expect(escolha.excedeu).toBe(true);
      escolhas.push(escolha.terminal);
      cheio.set(escolha.terminal, escolha.quantidade);
    }
    expect(escolhas.slice(0, 4)).toEqual([1, 2, 4, 1]);
    expect(escolhas.filter((t) => t === 1)).toHaveLength(3);
    expect(new Set(escolhas).size).toBe(4);
    expect(Math.max(...cheio.values()) - Math.min(...cheio.values())).toBeLessThanOrEqual(1);
  });

  it('rota longa (mais de 60 pontos) mantém caminho desviado sem cruzar módulos e avisa', () => {
    const LINHAS = 40;
    const trilhos: TrilhoQuadro[] = Array.from({ length: LINHAS }, (_, i) => ({
      id: `t${i + 1}`,
      z: 200 + i * 143,
      recuoEsquerdo: i % 2 === 0 ? -50 : 60,
      recuoDireito: 0,
      comprimentoModulos: 18,
      tipo: 'din35',
      rotulo: '',
    }));
    const modulos = Array.from({ length: LINHAS }, (_, i) =>
      modulo(`m${i + 1}`, { tipo: '1P', polos: 18, trilho: i + 1, slot: 0 }),
    );
    const { p, c } = projetoCom(
      { trilhosQuadro: trilhos },
      { modulosDIN: 24, L: 380, A: 6000, P: 95 },
      modulos,
    );
    const comLig = {
      ...c,
      ligacoesQuadro: [ligacao('l1', 'borne_saida_m1', `borne_entrada_m${LINHAS}`)],
    };
    const res = rotasDasLigacoesDoQuadro(p, comLig);
    const rota = res.rotas.get('l1');
    expect(rota).toBeDefined();
    expect(rota!.pontos.length).toBeGreaterThan(60);
    expect(res.avisos.length).toBeGreaterThan(0);
    expect(rota!.aviso).toMatch(/60/);

    const dim = dimensoesBasicasDoQuadro(p, comLig);
    const layout = layoutDosModulosDoQuadro(comLig.modulos ?? [], dim, trilhosDoQuadro(p, comLig));
    const retangulos = layout.map((d) => retanguloDoModuloDisposto(d));
    expect(retangulos).toHaveLength(LINHAS);
    const pontos2d = rota!.pontos.map((pt) => [pt[0], pt[2]] as [number, number]);
    for (let i = 1; i < pontos2d.length; i++) {
      for (const r of retangulos) {
        expect(segmentoEntraNoRetangulo(pontos2d[i - 1]!, pontos2d[i]!, r), `trecho ${i}`).toBe(false);
      }
    }
  });
});
