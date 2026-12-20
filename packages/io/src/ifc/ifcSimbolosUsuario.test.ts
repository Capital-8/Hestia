import { describe, expect, it } from 'vitest';
import { createEmptyProject, FAMILIA_ARMARIO, type Component, type ConjuntoSimbolos } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/* Símbolos do usuário no IFC: o conjunto viaja no Hestia_Project e o componente cita o símbolo ativo. */

const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const TS = '2026-01-01T00:00:00';

describe('IFC: símbolos 2D do usuário', () => {
  it('exporta o conjunto e o nome do símbolo do componente e importa o conjunto de volta', () => {
    const p = createEmptyProject('simbolos-ifc');
    p.componentFamilies = { [FAMILIA_ARMARIO.id]: structuredClone(FAMILIA_ARMARIO) };
    p.elements.c1 = {
      id: 'c1', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: 'lv_0', order: 1,
      x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    } satisfies Component;
    const conjunto: ConjuntoSimbolos = {
      id: 'meu', nome: 'Meu conjunto', origem: 'escritorio', escala: 'papel',
      desenhos: {
        [FAMILIA_ARMARIO.id]: {
          id: 'desenho_custom', nome: 'Armario custom', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
          primitivos: [{ tipo: 'retangulo', de: [-2, -2], ate: [2, 2], traco: 0.35, cor: 'vermelho-preventivo' }],
          ancoras: { insercao: [0, 0], ligacao: { ponto: [2, 0], direcaoGraus: 90 } },
        },
      },
      regrasVariantes: [{ id: 'r1', familiaId: FAMILIA_ARMARIO.id, variante: 'parede', tipoId: 'A80' }],
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    expect(texto).toContain("'ConjuntosSimbolosJSON'");
    expect(texto).toContain("IFCPROPERTYSINGLEVALUE('SimboloId',$,IFCLABEL('desenho_custom'),$)");
    expect(texto).toContain("IFCPROPERTYSINGLEVALUE('SimboloNome',$,IFCLABEL('Armario custom'),$)");
    const { project } = importIfc(texto);
    expect(project.conjuntosSimbolos).toEqual([conjunto]);
    const texto2 = exportIfc(project, VAZIA, { timestamp: TS });
    expect(texto2).toContain("'ConjuntosSimbolosJSON'");
    const volta = importIfc(texto2).project;
    expect(volta.conjuntosSimbolos).toEqual(project.conjuntosSimbolos);
  });

  it('projeto sem conjunto não ganha as propriedades', () => {
    const texto = exportIfc(createEmptyProject('sem'), VAZIA, { timestamp: TS });
    expect(texto).not.toContain('ConjuntosSimbolosJSON');
    expect(texto).not.toContain("'SimboloId'");
  });
});
