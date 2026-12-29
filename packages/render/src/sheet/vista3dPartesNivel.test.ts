/**
 * Uma decisão do projeto inteiro pode refazer a malha de um pavimento que não foi editado: a parte dele tem de ser
 * exportada de novo, mesmo sem a chave da parte ter mudado.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, type Generic, type Id, type Project } from '@hestia/model';
import { ORCAMENTO_TRIANGULOS_GENERICOS } from '../model3d/lotesMalha3d.ts';
import { ConstrutorVetoresPorParte } from './vista3dNiveis.ts';

const tetraedro = (id: string, levelId: string): Generic => ({
  id,
  kind: 'generic',
  levelId,
  name: 'Peça',
  sourceClass: 'IFCBEAM',
  mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] },
  order: 1,
});

/** Só triângulos degenerados: conta no orçamento de arestas sem desenhar nada. */
const cheio = (id: string, levelId: string): Generic => ({
  id,
  kind: 'generic',
  levelId,
  name: 'Massa',
  sourceClass: 'IFCBUILDINGELEMENTPROXY',
  mesh: { positions: new Float32Array(3), indices: new Uint32Array((ORCAMENTO_TRIANGULOS_GENERICOS + 1) * 3) },
  order: 2,
});

function projeto(genericos: Generic[]): Project {
  const p = createEmptyProject();
  return {
    ...p,
    levels: [...p.levels, makeLevel({ id: 'lv_2', name: 'Nível 3', elevation: 6 })],
    elements: Object.fromEntries(genericos.map((g) => [g.id, g])),
  };
}

const arestasDoNivel = (c: ConstrutorVetoresPorParte, p: Project, id: Id): number => c.atualizar(p, false).partes.get(id)!.edges.length;

describe('partes da vista 3D por pavimento', () => {
  it('passar do orçamento de arestas num pavimento redesenha os que não são vizinhos dele', () => {
    const antes = projeto([tetraedro('t', 'lv_0')]);
    const depois = projeto([tetraedro('t', 'lv_0'), cheio('c', 'lv_2')]);
    const quente = new ConstrutorVetoresPorParte();
    expect(arestasDoNivel(quente, antes, 'lv_0')).toBeGreaterThan(0);
    for (const p of [depois, antes]) {
      expect(arestasDoNivel(quente, p, 'lv_0')).toBe(arestasDoNivel(new ConstrutorVetoresPorParte(), p, 'lv_0'));
    }
  });
});
