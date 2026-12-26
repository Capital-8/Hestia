import { describe, expect, it } from 'vitest';
import { isComponent, isGeneric, type Component } from '@hestia/model';
import { importIfc } from './mapping.ts';
import { condutoDeCilindros, ifcBoxes, type TestBox } from './ifcTestKit.ts';

const PISO: TestBox = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };
/** Corpo de caixa 4x2 sem nome que a identifique, centrado em (2; 2; 1,2). */
const caixa = (extra: Partial<TestBox> = {}): TestBox => ({ id: 1, type: 'IFCJUNCTIONBOX', name: 'Item 7', x: 1.965, y: 1.975, z: 1.146, dx: 0.07, dy: 0.05, dz: 0.108, ...extra });
/** Eletroduto reto do centro da caixa para um dos lados. */
const PONTAS = { esq: [0.5, 2, 1.2], dir: [3.5, 2, 1.2], cima: [2, 2, 2.7] } as const;
const tubo = (id: number, lado: keyof typeof PONTAS): string[] => condutoDeCilindros(id, [{ a: [2, 2, 1.2], b: [...PONTAS[lado]] }], []);
/** Eletroduto que só passa pela caixa: as duas pontas ficam longe. */
const passante = condutoDeCilindros(2, [{ a: [0.5, 2, 1.2], b: [3.5, 2, 1.2] }], []);

const importar = (boxes: TestBox[], linhas: string[] = []) => importIfc(ifcBoxes([PISO, ...boxes], linhas)).project;
const caixasNativas = (p: ReturnType<typeof importar>): Component[] =>
  Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.familyId.startsWith('fam_caixa'));
const genericas = (p: ReturnType<typeof importar>): number => Object.values(p.elements).filter((e) => isGeneric(e) && e.sourceClass !== 'IFCSLAB').length;

describe('caixa sem identificação com eletrodutos vira caixa de ligação', () => {
  it('três pontas no mesmo lugar: uma caixa 4x2 com cada ponta numa entrada', () => {
    const p = importar([caixa()], [...tubo(2, 'esq'), ...tubo(3, 'dir'), ...tubo(4, 'cima')]);
    const [c, ...resto] = caixasNativas(p);
    expect(resto).toHaveLength(0);
    expect(c!.familyId).toBe('fam_caixa_4x2');
    const vizinhos = Object.values(c!.ligacoes ?? {}).map((l) => l.componenteId);
    expect(new Set(vizinhos).size).toBe(3);
    expect(genericas(p)).toBe(0);
  });

  const dois = [...tubo(2, 'esq'), ...tubo(3, 'dir')];
  const recusas: Array<[string, TestBox, string[]]> = [
    ['uma ponta só', caixa(), tubo(2, 'esq')],
    ['corpo grande', caixa({ x: 1.6, dx: 0.8, z: 0.9, dz: 0.6 }), dois],
    ['móvel', caixa({ type: 'IFCFURNISHINGELEMENT' }), dois],
    ['laje atravessada', caixa({ type: 'IFCSLAB', x: 1, y: 1, z: 1.15, dx: 2, dy: 2, dz: 0.1 }), dois],
    ['peça genérica do tamanho de uma caixa', caixa({ type: 'IFCBUILDINGELEMENTPROXY' }), dois],
    ['eletroduto que só atravessa', caixa(), passante],
  ];
  for (const [nome, corpo, linhas] of recusas) {
    it(`${nome}: nenhuma caixa é criada`, () => {
      expect(caixasNativas(importar([corpo], linhas))).toHaveLength(0);
    });
  }
});
