import { describe, expect, it } from 'vitest';
import { isComponent, type Component, type Project } from '@hestia/model';
import { importIfc } from './mapping.ts';
import { ifcBoxes, ref, type TestBox } from './ifcTestKit.ts';

const PISO_LONGE = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

function propriedades(id: number, base: number, itens: Array<[string, string | number]>): string[] {
  const pset = base + itens.length;
  const rel = pset + 1;
  const linhas = itens.map(([nome, valor], i) => {
    const v = typeof valor === 'number' ? `IFCREAL(${valor})` : `IFCLABEL('${valor.replace(/'/g, "''")}')`;
    return `#${base + i}=IFCPROPERTYSINGLEVALUE('${nome.replace(/'/g, "''")}',$ ,${v},$);`;
  });
  return [
    ...linhas,
    `#${pset}=IFCPROPERTYSET('PS${base}',$,'Pset_Teste',$,(${itens.map((_, i) => `#${base + i}`).join(',')}));`,
    `#${rel}=IFCRELDEFINESBYPROPERTIES('RD${base}',$,$,$,(${ref(id)}),#${pset});`,
  ];
}

const desc = (texto: string): [string, string][] => [['Descrição', texto]];

function caixa(id: number, type: string, name: string, x: number, y: number, z: number, dx: number, dy: number, dz: number): TestBox {
  return { id, type, name, x, y, z, dx, dy, dz };
}

/** Eletroduto vertical (centro em x + 0,02 e y + 0,02) que termina em `zFim`. */
function eletrodutoAte(id: number, x: number, y: number, zFim: number, altura: number): TestBox {
  return caixa(id, 'IFCCABLECARRIERSEGMENT', `Eletroduto ${id}`, x, y, zFim - altura, 0.04, 0.04, altura);
}

function componentesPorFamilia(p: Project, familia: string): Component[] {
  return Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.familyId === familia)
    .sort((a, b) => a.order - b.order);
}

function mapaDeLigacoes(p: Project): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const e of Object.values(p.elements).filter(isComponent).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    out[e.id] = e.ligacoes ?? null;
  }
  return out;
}

describe('ligações elétricas: várias pontas na mesma peça', () => {
  for (const n of [1, 2, 4, 6]) {
    it(`${n} eletroduto(s) na mesma caixa ligam todos em portas distintas`, () => {
      const condutos = Array.from({ length: n }, (_, i) => eletrodutoAte(10 + i, 4.03, 2.03, 2.52, 0.3 * (i + 1)));
      const texto = ifcBoxes(
        [
          PISO_LONGE,
          caixa(2, 'IFCJUNCTIONBOX', 'Caixa 4x2', 4, 2, 2.5, 0.1, 0.1, 0.08),
          ...condutos,
        ],
        propriedades(2, 1000, desc('Caixa 4x2 de embutir')),
      );
      const { project, report } = importIfc(texto);
      expect(report.ligacoesFeitas).toBe(n);
      expect(report.ligacoesAmbiguas).toBe(0);
      expect(report.ligacoesSoltas).toBe(n);
      const cx = componentesPorFamilia(project, 'fam_caixa_4x2')[0]!;
      const ligacoes = Object.entries(cx.ligacoes ?? {});
      expect(ligacoes).toHaveLength(n);
      expect(new Set(ligacoes.map(([porta]) => porta)).size).toBe(n);
      const ids = new Set(componentesPorFamilia(project, 'fam_eletroduto_rigido').map((c) => c.id));
      expect(ligacoes.every(([, lig]) => ids.has(lig.componenteId))).toBe(true);
      expect(ligacoes.every(([, lig]) => project.sistemasMep?.[lig.sistemaId ?? '']?.dominio === 'eletroduto')).toBe(true);
    });
  }

  it('caixa dentro da luminária escolhe a caixa, que contém a ponta e é menor', () => {
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        caixa(2, 'IFCLIGHTFIXTURE', 'Luz', 4, 2, 2.4, 0.4, 0.4, 0.4),
        caixa(3, 'IFCJUNCTIONBOX', 'Caixa 4x2', 4.17, 2.17, 2.5, 0.06, 0.06, 0.04),
        eletrodutoAte(10, 4.18, 2.18, 2.52, 1),
      ],
      [
        ...propriedades(2, 1500, desc('Ponto de luz 15W')),
        ...propriedades(3, 1700, desc('Caixa 4x2 de embutir')),
      ],
    );
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(1);
    expect(report.ligacoesAmbiguas).toBe(0);
    const cx = componentesPorFamilia(project, 'fam_caixa_4x2')[0]!;
    const luz = componentesPorFamilia(project, 'fam_luminaria_ponto_luz_teto')[0]!;
    expect(Object.keys(cx.ligacoes ?? {})).toHaveLength(1);
    expect(luz.ligacoes).toBeUndefined();
  });

  it('duas peças com distância clara escolhe a mais próxima; empate real continua ambíguo', () => {
    const pertoLonge = ifcBoxes(
      [
        PISO_LONGE,
        caixa(2, 'IFCJUNCTIONBOX', 'Tomada A', 4, 2, 2.5, 0.1, 0.1, 0.08),
        caixa(3, 'IFCJUNCTIONBOX', 'Tomada B', 4.13, 2, 2.5, 0.1, 0.1, 0.08),
        eletrodutoAte(10, 4.09, 2.03, 2.52, 1),
      ],
      [
        ...propriedades(2, 2000, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
        ...propriedades(3, 2200, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
      ],
    );
    const rPerto = importIfc(pertoLonge);
    expect(rPerto.report.ligacoesFeitas).toBe(1);
    expect(rPerto.report.ligacoesAmbiguas).toBe(0);
    const maisPerto = componentesPorFamilia(rPerto.project, 'fam_tomada_2p_t')[0]!;
    expect(Object.keys(maisPerto.ligacoes ?? {})).toHaveLength(1);

    const empate = ifcBoxes(
      [
        PISO_LONGE,
        caixa(2, 'IFCJUNCTIONBOX', 'Tomada A', 4, 2, 2.5, 0.1, 0.1, 0.08),
        caixa(3, 'IFCJUNCTIONBOX', 'Tomada B', 4, 2, 2.5, 0.1, 0.1, 0.08),
        eletrodutoAte(10, 4.03, 2.03, 2.52, 1),
      ],
      [
        ...propriedades(2, 2400, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
        ...propriedades(3, 2600, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
      ],
    );
    const rEmpate = importIfc(empate);
    expect(rEmpate.report.ligacoesFeitas).toBe(0);
    expect(rEmpate.report.ligacoesAmbiguas).toBe(1);
    expect(rEmpate.report.ligacoesSoltas).toBe(1);
    expect(rEmpate.report.warnings.some((w) => w.includes('ambígua') && w.includes('1'))).toBe(true);
  });

  it('quadro com doze chegadas liga todas nas doze portas disponíveis', () => {
    const condutos = Array.from({ length: 12 }, (_, i) => eletrodutoAte(10 + i, 2.08, 1.03, 5.2, 0.3 * (i + 1)));
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        caixa(2, 'IFCELECTRICDISTRIBUTIONBOARD', 'QD1', 2, 1, 5, 0.3, 0.1, 0.4),
        ...condutos,
      ],
      propriedades(2, 2800, desc('Quadro de distribuição - embutir a 1,50m do piso')),
    );
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(12);
    expect(report.ligacoesAmbiguas).toBe(0);
    expect(report.ligacoesSoltas).toBe(12);
    const quadro = componentesPorFamilia(project, 'fam_quadro_distribuicao_eletrico')[0]!;
    const portas = Object.keys(quadro.ligacoes ?? {});
    expect(portas).toHaveLength(12);
    expect(new Set(portas).size).toBe(12);
  });

  it('mais pontas do que portas livres usa todas as portas e avisa as restantes uma vez', () => {
    const condutos = Array.from({ length: 8 }, (_, i) => eletrodutoAte(10 + i, 4.03, 2.03, 2.52, 0.3 * (i + 1)));
    const texto = ifcBoxes(
      [
        PISO_LONGE,
        caixa(2, 'IFCJUNCTIONBOX', 'Caixa 4x2', 4, 2, 2.5, 0.1, 0.1, 0.08),
        ...condutos,
      ],
      propriedades(2, 3000, desc('Caixa 4x2 de embutir')),
    );
    const { project, report } = importIfc(texto);
    expect(report.ligacoesFeitas).toBe(7);
    expect(report.ligacoesAmbiguas).toBe(0);
    expect(report.ligacoesSoltas).toBe(9);
    const cx = componentesPorFamilia(project, 'fam_caixa_4x2')[0]!;
    expect(new Set(Object.keys(cx.ligacoes ?? {})).size).toBe(7);
    expect(report.warnings.filter((w) => w.includes('porta livre'))).toHaveLength(1);
    expect(report.warnings.some((w) => w.includes('porta livre') && w.includes('1'))).toBe(true);
  });
});

describe('ligações elétricas: ordem, avisos e derivação', () => {
  it('resultado não depende da ordem dos elementos no arquivo', () => {
    const produtos = [
      caixa(2, 'IFCJUNCTIONBOX', 'Caixa 4x2', 4, 2, 2.5, 0.1, 0.1, 0.08),
      caixa(3, 'IFCJUNCTIONBOX', 'Caixa 4x2 B', 8, 2, 2.5, 0.1, 0.1, 0.08),
      eletrodutoAte(10, 4.03, 2.03, 2.52, 0.5),
      eletrodutoAte(11, 4.03, 2.03, 2.52, 0.9),
      eletrodutoAte(12, 8.03, 2.03, 2.52, 0.4),
      eletrodutoAte(13, 8.03, 2.03, 2.52, 0.8),
    ];
    const extra = [
      ...propriedades(2, 3400, desc('Caixa 4x2 de embutir')),
      ...propriedades(3, 3600, desc('Caixa 4x2 de embutir')),
    ];
    const a = importIfc(ifcBoxes([PISO_LONGE, ...produtos], extra));
    const b = importIfc(ifcBoxes([produtos[5]!, produtos[3]!, PISO_LONGE, produtos[1]!, produtos[0]!, produtos[4]!, produtos[2]!], extra));
    expect(a.report.ligacoesFeitas).toBe(4);
    expect(a.report.ligacoesAmbiguas).toBe(0);
    expect(b.report.ligacoesFeitas).toBe(a.report.ligacoesFeitas);
    expect(b.report.ligacoesAmbiguas).toBe(a.report.ligacoesAmbiguas);
    expect(b.report.ligacoesSoltas).toBe(a.report.ligacoesSoltas);
    expect(mapaDeLigacoes(b.project)).toEqual(mapaDeLigacoes(a.project));
    expect(b.project.sistemasMep).toEqual(a.project.sistemasMep);
  });

  it('três pontas sem peça ficam ambíguas com um aviso agrupado e duas pontas ligam entre si', () => {
    const par = ifcBoxes([
      PISO_LONGE,
      eletrodutoAte(10, 1, 1, 2, 1),
      eletrodutoAte(11, 1, 1, 2, 1.5),
    ]);
    const rPar = importIfc(par);
    expect(rPar.report.ligacoesFeitas).toBe(1);
    expect(rPar.report.ligacoesAmbiguas).toBe(0);
    expect(rPar.report.ligacoesSoltas).toBe(2);

    const trio = ifcBoxes([
      PISO_LONGE,
      eletrodutoAte(10, 1, 1, 2, 1),
      eletrodutoAte(11, 1, 1, 2, 1.5),
      eletrodutoAte(12, 1, 1, 2, 0.5),
    ]);
    const rTrio = importIfc(trio);
    expect(rTrio.report.ligacoesFeitas).toBe(0);
    expect(rTrio.report.ligacoesAmbiguas).toBe(3);
    expect(rTrio.report.ligacoesSoltas).toBe(3);
    expect(rTrio.report.warnings).toHaveLength(1);
    expect(rTrio.report.warnings[0]).toContain('ambígua');
    expect(rTrio.report.warnings[0]).toContain('3');
  });

  it('avisos iguais de pontos ambíguos saem agrupados com a contagem', () => {
    const produtos: TestBox[] = [PISO_LONGE];
    const extra: string[] = [];
    for (let i = 0; i < 5; i++) {
      const x = 1 + i * 0.5;
      const idCx = 20 + i * 2;
      produtos.push(
        caixa(idCx, 'IFCJUNCTIONBOX', `Tomada A${i}`, x, 2, 0.3, 0.1, 0.1, 0.08),
        caixa(idCx + 1, 'IFCJUNCTIONBOX', `Tomada B${i}`, x, 2, 0.3, 0.1, 0.1, 0.08),
        eletrodutoAte(10 + i, x + 0.03, 2.03, 0.32, 0.3),
      );
      extra.push(
        ...propriedades(idCx, 4000 + i * 300, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
        ...propriedades(idCx + 1, 4100 + i * 300, desc('Tomada hexagonal - 2P+T 10 A a 0,30m do piso')),
      );
    }
    const { report } = importIfc(ifcBoxes(produtos, extra));
    expect(report.ligacoesFeitas).toBe(0);
    expect(report.ligacoesAmbiguas).toBe(5);
    expect(report.ligacoesSoltas).toBe(5);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain('ambígua');
    expect(report.warnings[0]).toContain('5');
  });
});
