import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { ifcGuid } from './ifcGuid.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/* Ficha M80: sistemas, circuitos e caixas no IFC. Contagens, determinismo e arquivo idêntico quando não há nada disso. */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

function familiaMep(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`Família ${id} não está na biblioteca MEP.`);
  return structuredClone(f);
}
function instancia(id: string, familyId: string, extra: Partial<Component> = {}): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra };
}
const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const linhas = (text: string, type: string): string[] => text.split('\n').filter((l) => new RegExp(`^#\\d+=${type}\\(`).test(l));
/** Quantidade de produtos na lista de um `IFCRELASSIGNSTOGROUP`. */
const membros = (linha: string): number => linha.match(/\(([#\d,]+)\),\$,#\d+\);$/)?.[1]?.split(',').length ?? 0;

/** 2 tubos de água fria (sistema "AF") e 2 de esgoto (sistema "ES"), cada par ligado e com o `sistemaId` gravado, mais 2 tomadas em 1 circuito. */
function projetoComSistemas(): Project {
  const p = createEmptyProject('Sistemas');
  p.componentFamilies = Object.fromEntries([familiaMep('fam_tubo_agua_fria'), familiaMep('fam_tubo_esgoto'), familiaMep('fam_tomada')].map((f) => [f.id, f]));
  p.sistemasMep = { sis_af: { id: 'sis_af', nome: 'Água fria 1', dominio: 'agua_fria' }, sis_es: { id: 'sis_es', nome: 'Esgoto 1', dominio: 'esgoto' } };
  const par = (a: string, b: string, fam: string, sis: string): Component[] => [
    instancia(a, fam, { ligacoes: { b: { componenteId: b, ligacaoId: 'a', sistemaId: sis } } }),
    instancia(b, fam, { ligacoes: { a: { componenteId: a, ligacaoId: 'b', sistemaId: sis } } }),
  ];
  for (const comp of [...par('af1', 'af2', 'fam_tubo_agua_fria', 'sis_af'), ...par('es1', 'es2', 'fam_tubo_esgoto', 'sis_es'), instancia('tm1', 'fam_tomada'), instancia('tm2', 'fam_tomada')]) p.elements[comp.id] = comp;
  p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'tm1', potenciaVA: 100 }, { componenteId: 'tm2', potenciaVA: 600 }] } };
  return p;
}

describe('ifcSistemas: sistemas', () => {
  it('2 sistemas conectados viram 2 IFCDISTRIBUTIONSYSTEM, com um IFCRELASSIGNSTOGROUP de 2 produtos cada', () => {
    const text = exportIfc(projetoComSistemas(), EMPTY, { timestamp: TS });
    expect(count(text, 'IFCDISTRIBUTIONSYSTEM')).toBe(2);
    expect(text).toMatch(/=IFCDISTRIBUTIONSYSTEM\('[^']+',\$,'\\X2\\00C1\\X0\\gua fria 1'/);
    expect(text).toMatch(/IFCDISTRIBUTIONSYSTEM\(.*\.DOMESTICCOLDWATER\.\);/);
    expect(text).toMatch(/IFCDISTRIBUTIONSYSTEM\(.*\.SEWAGE\.\);/);
    const grupos = linhas(text, 'IFCRELASSIGNSTOGROUP');
    expect(grupos).toHaveLength(3);
    expect(grupos.map(membros).sort()).toEqual([2, 2, 2]);
  });

  it('sistema sem componente conectado não é escrito', () => {
    const p = projetoComSistemas();
    p.sistemasMep = { ...p.sistemasMep, sis_vazio: { id: 'sis_vazio', nome: 'Gás 1', dominio: 'gas' } };
    expect(count(exportIfc(p, EMPTY, { timestamp: TS }), 'IFCDISTRIBUTIONSYSTEM')).toBe(2);
  });
});

describe('ifcSistemas: circuitos', () => {
  it('1 circuito de 2 pontos: IFCDISTRIBUTIONCIRCUIT, o rótulo do tipo e o pset com potência total e tensão', () => {
    const text = exportIfc(projetoComSistemas(), EMPTY, { timestamp: TS });
    expect(count(text, 'IFCDISTRIBUTIONCIRCUIT')).toBe(1);
    expect(text).toContain("'C1','Tomadas de uso geral'");
    expect(text).toContain("'Hestia_Circuito'");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('PotenciaTotalVA',$,IFCINTEGER(700),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Tensao',$,IFCINTEGER(127),$)");
  });

  it('circuito sem nenhum produto exportado não é escrito', () => {
    const p = projetoComSistemas();
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'fantasma', potenciaVA: 100 }] } };
    expect(count(exportIfc(p, EMPTY, { timestamp: TS }), 'IFCDISTRIBUTIONCIRCUIT')).toBe(0);
  });
});

/** `IFCRELAGGREGATES` de caixa: o relacionado é um componente (dispositivo), o todo é o produto da caixa. */
const agregadosDeCaixa = (text: string): RegExpMatchArray[] =>
  [...text.matchAll(/^#\d+=IFCRELAGGREGATES\('([^']*)',.*,#(\d+),\((#[\d,#]+)\)\);$/gm)].filter((m) => m[1] === ifcGuid('caixa:cx1'));

/** Posição no mundo do produto: soma da cadeia de colocações (com o giro em planta de cada uma). */
function posicaoDoProduto(text: string, produto: string): { x: number; y: number; z: number; pai: string; colocacao: string } {
  const e = new Map([...text.matchAll(/^(#\d+)=(.*);$/gm)].map((m) => [m[1]!, m[2]!]));
  const refs = (s: string): string[] => s.match(/#\d+/g) ?? [];
  const nums = (s: string): number[] => (s.slice(s.indexOf('(')).match(/-?\d+\.\d*/g) ?? []).map(Number);
  const colocacao = refs(e.get(produto)!).find((r) => e.get(r)!.startsWith('IFCLOCALPLACEMENT('))!;
  const mundo = (id: string): { x: number; y: number; z: number; g: number } => {
    const linha = e.get(id)!;
    const [a, b] = linha.slice(linha.indexOf('(') + 1, -1).split(',');
    const [ponto, , dirX] = e.get(b!)!.slice('IFCAXIS2PLACEMENT3D('.length, -1).split(',');
    const [px = 0, py = 0, pz = 0] = nums(e.get(ponto!)!);
    const [dx = 1, dy = 0] = dirX === '$' ? [] : nums(e.get(dirX!)!);
    const base = a === '$' ? { x: 0, y: 0, z: 0, g: 0 } : mundo(a!);
    const [c, s] = [Math.cos(base.g), Math.sin(base.g)];
    return { x: base.x + c * px - s * py, y: base.y + s * px + c * py, z: base.z + pz, g: base.g + Math.atan2(dy, dx) };
  };
  return { ...mundo(colocacao), pai: e.get(colocacao)!.slice('IFCLOCALPLACEMENT('.length).split(',')[0]!, colocacao };
}

describe('ifcSistemas: caixas', () => {
  it('dispositivo com caixaId é agregado à caixa, com colocação relativa a ela e sem sair do lugar', () => {
    const p = projetoComSistemas();
    p.componentFamilies = { ...p.componentFamilies, fam_caixa_4x2: familiaMep('fam_caixa_4x2') };
    p.elements.cx1 = { ...instancia('cx1', 'fam_caixa_4x2'), x: 3, y: 2, rotation: Math.PI / 2 };
    const solto = exportIfc(p, EMPTY, { timestamp: TS });
    p.elements.tm1 = { ...(p.elements.tm1 as Component), caixaId: 'cx1' };
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    const agregados = agregadosDeCaixa(text);
    expect(agregados).toHaveLength(1);
    const [, , caixa, dispositivo] = agregados[0]!;
    const contidos = [...text.matchAll(/^#\d+=IFCRELCONTAINEDINSPATIALSTRUCTURE\(.*,\(([^)]*)\),#\d+\);$/gm)].flatMap((m) => m[1]!.split(','));
    expect(contidos).toContain(`#${caixa}`);
    expect(contidos).not.toContain(dispositivo);
    const depois = posicaoDoProduto(text, dispositivo!);
    expect(depois.pai).toBe(posicaoDoProduto(text, `#${caixa}`).colocacao);
    const linhaAntes = new RegExp(`^(#\\d+)=IFC\\w+\\('${ifcGuid('component:tm1').replace(/[$]/g, '\\$&')}'`, 'm').exec(solto)![1]!;
    const antes = posicaoDoProduto(solto, linhaAntes);
    for (const k of ['x', 'y', 'z'] as const) expect(depois[k], k).toBeCloseTo(antes[k], 5);
  });

  it('caixa que não existe como produto não gera relação', () => {
    const p = projetoComSistemas();
    p.elements.tm1 = { ...(p.elements.tm1 as Component), caixaId: 'fantasma' };
    expect(agregadosDeCaixa(exportIfc(p, EMPTY, { timestamp: TS }))).toHaveLength(0);
  });
});

describe('ifcSistemas: determinismo e arquivo idêntico sem sistemas', () => {
  it('o mesmo projeto exportado duas vezes dá o mesmo texto', () => {
    expect(exportIfc(projetoComSistemas(), EMPTY, { timestamp: TS })).toBe(exportIfc(projetoComSistemas(), EMPTY, { timestamp: TS }));
  });

  it('sem sistemas, sem circuitos e sem caixas, nenhuma dessas entidades aparece', () => {
    const p = projetoComSistemas();
    delete p.sistemasMep;
    delete p.circuitosEletricos;
    for (const e of Object.values(p.elements)) if ((e as Component).ligacoes) p.elements[e.id] = { ...(e as Component), ligacoes: undefined };
    const text = exportIfc(p, EMPTY, { timestamp: TS });
    for (const tipo of ['IFCDISTRIBUTIONSYSTEM', 'IFCDISTRIBUTIONCIRCUIT', 'IFCRELASSIGNSTOGROUP']) expect(count(text, tipo), tipo).toBe(0);
    // Os aninhamentos de portas continuam; o agrupamento por caixa não aparece.
    expect(agregadosDeCaixa(text)).toHaveLength(0);
  });
});
