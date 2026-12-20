import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Component, type ModuloQuadro, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { importIfc } from '../ifcImport/index.ts';

/*
 * Persistência do interior do quadro no IFC (ficha elet-quadro-montagem): propriedades `ModulosJSON`/`ModulosQuantidade`
 * no conjunto do componente, famílias/circuitos/nomes no projeto e volta exata pelo registro Hestia (incluindo curva,
 * alavanca, fase, etiqueta e posição explícita).
 */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral', trilho: 1, slot: 0 },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: false, fase: 'S', circuitoId: 'c1', rotulo: 'C1 Luz', trilho: 1, slot: 3 },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1', circuitosIds: ['c1'], trilho: 1, slot: 4 },
];

function projeto(): Project {
  const p = createEmptyProject('quadro-montagem');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos: MODULOS,
    values: { modulosDIN: 12, mostrarInterior: true, anguloPorta: 45, anguloEspelho: 40 },
  };
  p.elements.qd = c;
  p.circuitosEletricos = {
    c1: { id: 'c1', nome: 'C1 Luz', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: 600 }] },
  };
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
  return p;
}

describe('IFC do quadro: peças e propriedades da montagem', () => {
  it('exporta módulos e dados do quadro como propriedades e no registro nativo', () => {
    const text = exportIfc(projeto(), EMPTY, { timestamp: TS });
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('ModulosQuantidade',$,IFCINTEGER(3),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('ModulosJSON',");
    expect(text).toContain('ComponentFamiliesJSON');
    expect(text).toContain('CircuitosEletricosJSON');
    expect(text).toContain('QuadrosEletricosJSON');
    expect(text).toContain('C1 Luz');
    expect(text).toContain('"curva":"B"');
  });

  it('volta pelo import com os módulos, curva, alavanca, fase, etiqueta e posição', () => {
    const text = exportIfc(projeto(), EMPTY, { timestamp: TS });
    const { project } = importIfc(text);
    const c = project.elements.qd as Component;
    expect(c.kind).toBe('component');
    expect(c.modulos).toEqual(MODULOS);
    expect(project.circuitosEletricos?.c1?.nome).toBe('C1 Luz');
    expect(project.quadrosEletricos?.qd?.nome).toBe('QD 1');
    expect(project.componentFamilies?.[ID_QUADRO_ELETRICO]).toBeDefined();
  });
});
