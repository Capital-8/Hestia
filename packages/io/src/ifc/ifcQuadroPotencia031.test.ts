import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { importIfc } from '../ifcImport/index.ts';

/*
 * IFC dos módulos novos (ficha elet-disjuntores-potencia): só quando existe módulo o quadro publica as propriedades
 * `ModulosQuantidade`/`ModulosJSON`; os campos aditivos novos (capacidade, cor, carcaça, dimensões, posição de
 * potência e fusível) voltam iguais pelo registro nativo.
 */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const MODULOS: ModuloQuadro[] = [
  { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 200, curva: 'D', ligado: true, capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', dimensoesPotenciaMm: { larguraMm: 108, alturaMm: 165, profundidadeMm: 85 }, posicaoPotenciaMm: { x: 450, z: 20 } },
  { id: 'f', tipo: 'FUSIVEL', polos: 1, corrente: 63, curva: 'C', ligado: false, fusivel: '14x51' },
  { id: 's', tipo: 'SINALIZADOR', polos: 1, corrente: 2, curva: 'C', ligado: true, cor: 'amarelo' },
  { id: 'b', tipo: 'BORNE_PASSAGEM', polos: 1, corrente: 32, curva: 'C', ligado: true, cor: 'terra' },
  { id: 'm4', tipo: '4P', polos: 4, corrente: 63, curva: 'C', ligado: true, posicaoPotenciaMm: undefined },
];

function projeto(modulos?: ModuloQuadro[]): Project {
  const p = createEmptyProject('quadro-potencia-ifc');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(modulos !== undefined ? { modulos } : {}),
    values: { modulosDIN: 24, L: 600, A: 500, mostrarInterior: true, anguloPorta: 45, anguloEspelho: 40 },
  };
  p.elements.qd = c;
  return p;
}

describe('IFC do quadro: módulos novos só quando existem e volta exata', () => {
  it('sem módulos não publica ModulosQuantidade/ModulosJSON', () => {
    const text = exportIfc(projeto(), EMPTY, { timestamp: TS });
    expect(text).not.toContain("IFCPROPERTYSINGLEVALUE('ModulosQuantidade'");
    expect(text).not.toContain("IFCPROPERTYSINGLEVALUE('ModulosJSON'");
  });

  it('com módulos novos exporta e importa todos os campos aditivos', () => {
    const text = exportIfc(projeto(MODULOS), EMPTY, { timestamp: TS });
    expect(text).toContain('"posicaoPotenciaMm"');
    expect(text).toContain('"fusivel":"14x51"');
    expect(text).toContain('"cor":"amarelo"');
    const { project } = importIfc(text);
    const lido = (project.elements.qd as Component).modulos;
    expect(lido).toHaveLength(MODULOS.length);
    expect(lido![0]).toMatchObject({
      id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 200, curva: 'D', capacidadeInterrupcaoKa: 36,
      tamanhoCarcaca: 'media', dimensoesPotenciaMm: { larguraMm: 108, alturaMm: 165, profundidadeMm: 85 },
      posicaoPotenciaMm: { x: 450, z: 20 },
    });
    expect(lido![1]).toMatchObject({ tipo: 'FUSIVEL', fusivel: '14x51', ligado: false });
    expect(lido![2]).toMatchObject({ tipo: 'SINALIZADOR', cor: 'amarelo' });
    expect(lido![3]).toMatchObject({ tipo: 'BORNE_PASSAGEM', cor: 'terra' });
  });
});
