/**
 * Componente HOSPEDADO (em parede, forro) e sobre mesa: o cache por componente e o cache por entidade não podem devolver
 * geometria velha quando o componente, o hospedeiro, o tipo, os valores, o material ou a família mudam. Cada passo compara a
 * extração incremental (um extrator que vive a sequência toda) com a de um extrator novo (do zero).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACABAMENTOS_MOVEIS, migrateProject, type Project } from '@hestia/model';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { ExtratorDeGeometria } from './geometriaCena.ts';

const RAIZ = resolve(__dirname, '../../../../..');
type Mapa = Record<string, Record<string, unknown>>;
let base: Project;

beforeAll(() => {
  base = migrateProject(JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')));
});

const el = (p: Project): Mapa => p.elements as unknown as Mapa;
const comElemento = (p: Project, id: string, patch: Record<string, unknown>): Project =>
  ({ ...p, elements: { ...p.elements, [id]: { ...el(p)[id], ...patch } } }) as unknown as Project;

/** Malha e posição, como o app envia ao motor: o componente sai em malha local e a posição vai na matriz (`ultimosTransforms`). */
const conteudo = (p: Project, ex: ExtratorDeGeometria): string => {
  const malhas = ex.extrair(p, []);
  return JSON.stringify(buildSceneContent(p, null, { catalogo: null, base: '' }, false, {}, { ocultos: new Set() }, undefined, malhas, ex.ultimosTransforms).entities);
};

describe('componente hospedado: nada de cache velho', () => {
  it('mover, girar, hospedeiro (espessura/altura/forro), tipo, valores, material e família', () => {
    const comps = Object.values(el(base)).filter((e) => e.kind === 'component');
    const peca = comps.find((c) => c.familyId === 'fam_aparador')!;
    const emForro = comps.find((c) => c.id !== peca.id && c.levelId === peca.levelId)!;
    const sobreMesa = comps.find((c) => c.id !== peca.id && c.id !== emForro.id)!;
    const parede = Object.values(el(base)).find((e) => e.kind === 'wall' && e.levelId === peca.levelId)!;
    const forro = Object.values(el(base)).find((e) => e.kind === 'ceiling')!;
    const tipoParede = parede.typeId as string;
    const fam = peca.familyId as string;
    const acab = ACABAMENTOS_MOVEIS[0]!.id;

    let p = comElemento(base, peca.id as string, { hospedeiro: { tipo: 'parede', id: parede.id, lado: 'a', aoLongo: 1, profundidadeMm: 0 } });
    p = comElemento(p, emForro.id as string, { hospedeiro: { tipo: 'forro', id: forro.id, face: 'inferior', x: emForro.x, y: emForro.y, rotacao: 0, profundidadeMm: 0 } });
    const passos: Array<[string, Project]> = [['inicial (hospedados)', p]];
    const somar = (q: Project, id: string, campo: string, d: number): Project => comElemento(q, id, { [campo]: (el(q)[id]![campo] as number) + d });

    p = somar(p, peca.id as string, 'x', 0.3);
    passos.push(['mover a peça da parede', p]);
    p = somar(p, peca.id as string, 'rotation', 0.5);
    passos.push(['girar a peça da parede', p]);
    p = somar(p, sobreMesa.id as string, 'z', 0.75);
    passos.push(['peça sobre a mesa: z da mesa', p]);
    const wt = (p.wallTypes as unknown as Record<string, { layers: Array<{ thickness: number }> }>)[tipoParede]!;
    const mais = { ...wt, layers: wt.layers.map((l, i) => (i === 1 ? { ...l, thickness: l.thickness + 0.05 } : l)) };
    p = { ...p, wallTypes: { ...p.wallTypes, [tipoParede]: mais } } as unknown as Project;
    passos.push(['hospedeiro mais espesso (a peça NÃO é movida)', p]);
    p = somar(p, peca.id as string, 'y', 0.05);
    passos.push(['a peça acompanha a espessura', p]);
    p = somar(p, parede.id as string, 'height', 0.4);
    passos.push(['altura do hospedeiro', p]);
    p = somar(p, forro.id as string, 'offset', 0.1);
    passos.push(['forro hospedeiro muda de cota', p]);
    p = comElemento(p, peca.id as string, { values: { ...(el(p)[peca.id as string]!.values as object), L: 2000 } });
    passos.push(['valor do parâmetro editado', p]);
    p = comElemento(p, peca.id as string, { typeId: 'aparador200' });
    passos.push(['tipo editado', p]);
    p = comElemento(p, peca.id as string, { acabCorpo: acab });
    passos.push(['acabamento da instância', p]);
    const matId = Object.keys(p.materials)[0]!;
    p = { ...p, materials: { ...p.materials, [matId]: { ...p.materials[matId]!, color: '#a1b2c3' } } } as Project;
    passos.push(['material do projeto editado', p]);
    const familia = (p.componentFamilies as Record<string, { tipos: Array<{ id: string; valores: Record<string, unknown> }> }>)[fam]!;
    const famEditada = { ...familia, tipos: familia.tipos.map((t) => (t.id === 'aparador200' ? { ...t, valores: { ...t.valores, L: 1800 } } : t)) };
    p = { ...p, componentFamilies: { ...p.componentFamilies, [fam]: famEditada } } as unknown as Project;
    passos.push(['família editada (tipo)', p]);
    p = comElemento(p, peca.id as string, { hospedeiro: undefined });
    passos.push(['peça solta (sem hospedeiro)', p]);
    passos.push(['voltou ao inicial', base]);

    const incremental = new ExtratorDeGeometria();
    const falhas: string[] = [];
    let anterior = '';
    let mudou = 0;
    for (const [nome, q] of passos) {
      const inc = conteudo(q, incremental);
      const zero = conteudo(q, new ExtratorDeGeometria());
      if (inc !== zero) falhas.push(nome);
      if (inc !== anterior) mudou += 1;
      anterior = inc;
    }
    expect(falhas).toEqual([]);
    // Os passos mexem mesmo na geometria (senão o teste não prova nada).
    expect(mudou).toBeGreaterThanOrEqual(8);
    expect(incremental.estatisticas().acertos).toBeGreaterThan(0);
  }, 900_000);
});
