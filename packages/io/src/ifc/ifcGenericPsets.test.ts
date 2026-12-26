import { describe, expect, it } from 'vitest';
import { isGeneric } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/mapping.ts';
import { ifcBoxes, ref } from '../ifcImport/ifcTestKit.ts';

const VAZIO = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] } as never;
const conjunto = (base: number, nome: string, prop: string): string[] => [
  `#${base}=IFCPROPERTYSINGLEVALUE('${prop}',$,IFCIDENTIFIER('R1'),$);`,
  `#${base + 1}=IFCPROPERTYSET('PS${base}',$,'${nome}',$,(#${base}));`,
  `#${base + 2}=IFCRELDEFINESBYPROPERTIES('RD${base}',$,$,$,(${ref(1)}),#${base + 1});`,
];

describe('peça genérica com conjunto reservado da classe de origem', () => {
  it('sai com prefixo, sem perder dado, e volta com o nome original', () => {
    const caixa = { id: 1, type: 'IFCJUNCTIONBOX', name: 'Item 7', x: 0, y: 0, z: 1, dx: 0.07, dy: 0.05, dz: 0.108 };
    const entrada = ifcBoxes([caixa], [...conjunto(500, 'Pset_JunctionBoxTypeCommon', 'Reference'), ...conjunto(600, 'Pset_ManufacturerTypeInformation', 'Manufacturer')]);
    const nomes = (texto: string) => {
      const g = Object.values(importIfc(texto).project.elements).find(isGeneric)!;
      return (g.ifcProperties ?? []).map((p) => p.pset).sort();
    };
    const saida = exportIfc(importIfc(entrada).project, VAZIO);
    expect(saida).toContain("'Origem_Pset_JunctionBoxTypeCommon'");
    expect(saida).not.toContain("'Pset_JunctionBoxTypeCommon'");
    expect(saida).toContain("'Pset_ManufacturerTypeInformation'");
    expect(nomes(saida)).toEqual(nomes(entrada));
  });
});
