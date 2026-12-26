import { describe, expect, it } from 'vitest';
import { isComponent, isGeneric, type Component, type Project } from '@hestia/model';
import { importIfc } from './mapping.ts';
import { ifcBoxes, ref } from './ifcTestKit.ts';
import { DESVIO_MAXIMO_CURVA_M } from './reconhecerEletricaCadeia.ts';

type P = [number, number, number];
interface Cilindro { a: P; b: P; r?: number }

const PISO = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

/** Eletroduto do arquivo feito de cilindros extrudados e esferas nos joelhos. */
function produto(id: number, cilindros: Cilindro[], esferas: P[], nome = 'Eletroduto corrugado amarelo'): string[] {
  const linhas: string[] = [];
  let n = 100000 + id * 1000;
  const itens: string[] = [];
  const nova = (corpo: string): string => { linhas.push(`#${n}=${corpo};`); return `#${n++}`; };
  const ponto = (p: number[]): string => nova(`IFCCARTESIANPOINT((${p.map((v) => v.toFixed(9)).join(',')}))`);
  const direcao = (d: number[]): string => nova(`IFCDIRECTION((${d.map((v) => v.toFixed(9)).join(',')}))`);
  for (const c of cilindros) {
    const d = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
    const L = Math.hypot(...d);
    const u = d.map((v) => v / L);
    const lado = Math.abs(u[2]!) < 0.9 ? [-u[1]!, u[0]!, 0] : [0, -u[2]!, u[1]!];
    const perfil = nova(`IFCCIRCLEPROFILEDEF(.AREA.,$,$,${(c.r ?? 0.0125).toFixed(6)})`);
    const eixo = nova(`IFCAXIS2PLACEMENT3D(${ponto(c.a)},${direcao(u)},${direcao(lado)})`);
    itens.push(nova(`IFCEXTRUDEDAREASOLID(${perfil},${eixo},#9,${L.toFixed(9)})`));
  }
  for (const s of esferas) itens.push(nova(`IFCSPHERE(${nova(`IFCAXIS2PLACEMENT3D(${ponto(s)},$,$)`)},0.0125)`));
  const forma = nova(`IFCSHAPEREPRESENTATION(#2,'Body','SweptSolid',(${itens.join(',')}))`);
  const def = nova(`IFCPRODUCTDEFINITIONSHAPE($,$,(${forma}))`);
  const el = 1000 + id * 20 + 10;
  linhas.push(`#${el}=IFCCABLECARRIERSEGMENT('${String(el).padStart(22, '0')}',$,'${nome}',$,$,#7,${def},'T${id}');`);
  return linhas;
}

function propriedades(id: number, base: number, itens: Array<[string, string]>): string[] {
  return [
    ...itens.map(([nome, v], i) => `#${base + i}=IFCPROPERTYSINGLEVALUE('${nome}',$,IFCLABEL('${v}'),$);`),
    `#${base + itens.length}=IFCPROPERTYSET('PS${base}',$,'Pset_Teste',$,(${itens.map((_, i) => `#${base + i}`).join(',')}));`,
    `#${base + itens.length + 1}=IFCRELDEFINESBYPROPERTIES('RD${base}',$,$,$,(${ref(id)}),#${base + itens.length});`,
  ];
}

const condutos = (p: Project): Component[] =>
  Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.familyId.startsWith('fam_eletroduto'))
    .sort((a, b) => a.order - b.order);
const soma = (cs: Component[]): number => cs.reduce((s, c) => s + Number(c.values?.L), 0);
const importar = (linhas: string[]) => importIfc(ifcBoxes([PISO], linhas));

const L: Cilindro[] = [{ a: [2, 2, 0.3], b: [2, 2, 2.8] }, { a: [2, 2, 2.8], b: [3.2, 2, 2.8] }];

describe('conduto com joelhos vira trechos retos ligados', () => {
  it('L: dois trechos ligados no vértice, comprimento total igual, um produto no relatório e propriedades uma vez', () => {
    const { project, report } = importar([...produto(1, L, [[2, 2, 2.8]]), ...propriedades(1, 500, [['Comprimento', '3.7'], ['Material', 'PVC']])]);
    const [t1, t2, ...resto] = condutos(project);
    expect(resto).toHaveLength(0);
    expect(soma([t1!, t2!])).toBeCloseTo(3700, 0);
    expect(t1!.ligacoes?.b?.componenteId).toBe(t2!.id);
    expect(t2!.ligacoes?.a?.componenteId).toBe(t1!.id);
    expect(report.ligacoesFeitas).toBe(1);
    expect(t2!.id).toBe(`${t1!.id}_1`);
    const grupo = report.reconhecimento!.find((g) => g.classe === 'IFCCABLECARRIERSEGMENT')!;
    expect(grupo.quantidade).toBe(1);
    expect(grupo.elementoIds).toEqual([t1!.id, t2!.id]);
    expect(t1!.ifcProperties!.map((p) => p.name)).toEqual(['Comprimento', 'Material']);
    expect(t2!.ifcProperties!.map((p) => p.name)).toEqual(['Material']);
    expect(Object.values(project.elements).some(isGeneric)).toBe(false);
  });

  it('dois joelhos: três trechos, mesmo com os cilindros fora de ordem no arquivo', () => {
    const c: Cilindro[] = [{ a: [3, 2, 2.8], b: [3, 3, 2.8] }, { a: [2, 2, 0.3], b: [2, 2, 2.8] }, { a: [3, 2, 2.8], b: [2, 2, 2.8] }];
    const trechos = condutos(importar(produto(1, c, [[2, 2, 2.8], [3, 2, 2.8]])).project);
    expect(trechos.map((t) => t.values?.L)).toEqual([2500, 1000, 1000]);
  });

  it('curva fatiada: poucas peças, dentro do desvio máximo e com o comprimento quase igual', () => {
    const R = 0.6;
    const arco = Array.from({ length: 31 }, (_, i): P => [2 + R * Math.sin((i * 3 * Math.PI) / 180), 2 + R * (1 - Math.cos((i * 3 * Math.PI) / 180)), 2.8]);
    const trechos = condutos(importar(produto(1, arco.slice(1).map((b, i) => ({ a: arco[i]!, b })), [])).project);
    expect(trechos.length).toBeGreaterThan(1);
    expect(trechos.length).toBeLessThan(10);
    const original = 30 * 2 * R * Math.sin((1.5 * Math.PI) / 180) * 1000;
    expect(Math.abs(soma(trechos) - original)).toBeLessThan(original * 0.01);
    // Todo vértice do arco fica a menos do desvio máximo de algum trecho.
    for (const [x, y] of arco) {
      const d = Math.min(...trechos.map((t) => {
        const ux = Math.cos(t.rotation), uy = Math.sin(t.rotation), len = Number(t.values?.L) / 1000;
        const s = Math.max(0, Math.min(len, (x - t.x) * ux + (y - t.y) * uy));
        return Math.hypot(x - t.x - s * ux, y - t.y - s * uy);
      }));
      expect(d).toBeLessThanOrEqual(DESVIO_MAXIMO_CURVA_M + 1e-4);
    }
  });

  it('curva curta e fechada, dentro do desvio mas com o comprimento mudando mais de 1%: continua genérico', () => {
    const arco = Array.from({ length: 9 }, (_, i): P => [2 + 0.006 * Math.sin((i * Math.PI) / 8), 2 + 0.006 * (1 - Math.cos((i * Math.PI) / 8)), 2.8]);
    const { project } = importar(produto(1, arco.slice(1).map((b, i) => ({ a: arco[i]!, b })), []));
    expect(condutos(project)).toHaveLength(0);
  });

  const recusas: Array<[string, Cilindro[], P[]]> = [
    ['ramificação', [...L, { a: [2, 2, 2.8], b: [2, 3, 2.8] }], [[2, 2, 2.8]]],
    ['vão no vértice', [L[0]!, { a: [2.05, 2, 2.8], b: [3.2, 2, 2.8] }], [[2, 2, 2.8]]],
    ['raios diferentes', [L[0]!, { ...L[1]!, r: 0.016 }], [[2, 2, 2.8]]],
    ['quina viva sem esfera', L, []],
    ['esfera fora do vértice', L, [[2, 2, 1.5]]],
  ];
  for (const [nome, cilindros, esferas] of recusas) {
    it(`${nome}: continua genérico`, () => {
      const { project } = importar(produto(1, cilindros, esferas));
      expect(condutos(project)).toHaveLength(0);
      expect(Object.values(project.elements).filter(isGeneric)).toHaveLength(1);
    });
  }

  it('marca e identificador do arquivo ficam nos dois trechos', () => {
    const { project } = importar(produto(1, L, [[2, 2, 2.8]], 'Eletroduto El7'));
    const guid = String(1030).padStart(22, '0');
    const trechos = condutos(project);
    expect(trechos.map((t) => t.id)).toEqual([`el_${guid}`, `el_${guid}_1`]);
    expect(trechos.map((t) => t.mark)).toEqual(['T1', 'T1']);
  });

  /* Conduto que entra pela face do quadro (x = 1,6): toco dentro dele, vão até a face, e o resto do percurso. */
  const QUADRO = { id: 901, type: 'IFCELECTRICDISTRIBUTIONBOARD', name: 'Quadro de distribuição QD1', x: 1.2, y: 1.95, z: 0.8, dx: 0.4, dy: 0.1, dz: 0.5 };
  const ENTRADA: Cilindro[] = [{ a: [1.5, 2, 0.95], b: [1.5, 2, 1] }, { a: [1.6, 2, 1], b: [2, 2, 1] }, { a: [2, 2, 1], b: [2, 2, 2.8] }];
  const comQuadro = (cilindros: Cilindro[]) => importIfc(ifcBoxes([PISO, QUADRO], produto(1, cilindros, [[1.5, 2, 1], [2, 2, 1]]))).project;

  it('vão dentro do quadro: o toco sai, o trecho termina na face e liga ao quadro', () => {
    const project = comQuadro(ENTRADA);
    const trechos = condutos(project);
    expect(trechos.map((t) => t.values?.L).sort()).toEqual([1800, 400].sort());
    const quadro = Object.values(project.elements).find((e) => isComponent(e) && e.familyId.startsWith('fam_quadro'))!;
    expect(trechos.some((t) => Object.values(t.ligacoes ?? {}).some((l) => l.componenteId === quadro.id))).toBe(true);
  });

  it('fatia menor que a tolerância na boca do quadro não recusa o produto', () => {
    const fatiada: Cilindro[] = [ENTRADA[0]!, { a: [1.6, 2, 1], b: [1.6008, 2, 1] }, { a: [1.6008, 2, 1], b: [2, 2, 1] }, ENTRADA[2]!];
    expect(condutos(comQuadro(fatiada))).toHaveLength(2);
  });

  it('o mesmo vão sem chegar ao quadro continua genérico', () => {
    const afastado = ENTRADA.map((c, i): Cilindro => (i === 1 ? { a: [1.7, 2, 1], b: c.b } : c));
    expect(condutos(comQuadro(afastado))).toHaveLength(0);
  });

  it('o circuito do arquivo leva o produto uma vez só', () => {
    const { project } = importar([...produto(1, L, [[2, 2, 2.8]]), ...propriedades(1, 500, [['Circuito_1', '1 - ILUMINAÇÃO']])]);
    const pontos = Object.values(project.circuitosEletricos ?? {}).flatMap((c) => c.pontos);
    expect(pontos).toHaveLength(1);
  });
});
