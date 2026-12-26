import { describe, expect, it } from 'vitest';
import { isGeneric } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/mapping.ts';
import { IfcFile } from '../ifcImport/ifc.ts';
import { propertiesOf, storedPropertiesOf } from '../ifcImport/psets.ts';
import { ifcBoxes, ref } from '../ifcImport/ifcTestKit.ts';

const VAZIO = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] } as never;
const valor = (id: number, nome: string, v: string): string => `#${id}=IFCPROPERTYSINGLEVALUE('${nome}',$,IFCLABEL('${v}'),$);`;
const conjunto = (id: number, nome: string, itens: number[]): string => `#${id}=IFCPROPERTYSET('PS${id}',$,'${nome}',$,(${itens.map((i) => `#${i}`).join(',')}));`;
const ligado = (id: number, alvo: string, pset: number): string => `#${id}=IFCRELDEFINESBYPROPERTIES('RD${id}',$,$,$,(${alvo}),#${pset});`;

/* Elemento: conjuntos PsB (primeiro) e PsA. Tipo: PsA (mesmo nome do elemento) e PsC. */
const EXTRA = [
  valor(500, 'Reference', 'b'), conjunto(501, 'PsB', [500]), ligado(502, ref(1), 501),
  valor(510, 'Reference', 'a'), conjunto(511, 'PsA', [510]), ligado(512, ref(1), 511),
  valor(520, 'Reference', 'a-do-tipo'), valor(521, 'Fire', 'tipo'), conjunto(522, 'PsA', [520, 521]),
  valor(530, 'Reference', 'c'), conjunto(531, 'PsC', [530]),
  `#540=IFCBUILDINGELEMENTPROXYTYPE('0000000000000000000540',$,'T',$,$,(#522,#531),$,$,$,.NOTDEFINED.);`,
  `#541=IFCRELDEFINESBYTYPE('RT',$,$,$,(${ref(1)}),#540);`,
];
const ENTRADA = ifcBoxes([{ id: 1, type: 'IFCBUILDINGELEMENTPROXY', name: 'Item', x: 0, y: 0, z: 1, dx: 0.3, dy: 0.3, dz: 0.3 }], EXTRA);
const ESPERADO = [['Fire', 'PsA', 'tipo'], ['Reference', 'PsB', 'b'], ['Reference', 'PsA', 'a'], ['Reference', 'PsC', 'c']];

const gravadas = (texto: string) => {
  const g = Object.values(importIfc(texto).project.elements).find(isGeneric)!;
  return (g.ifcProperties ?? []).map((p) => [p.name, p.pset, p.value]);
};

describe('mesmo nome em conjuntos diferentes', () => {
  it('grava um valor por conjunto, com o elemento sobre o tipo, e volta igual do arquivo exportado', () => {
    expect(gravadas(ENTRADA)).toEqual(ESPERADO);
    const volta = gravadas(exportIfc(importIfc(ENTRADA).project, VAZIO));
    expect(volta).toEqual(ESPERADO);
  });

  it('a consulta por nome continua com um valor só, o primeiro lido', () => {
    const f = new IfcFile(ENTRADA);
    const e = f.byType('IFCBUILDINGELEMENTPROXY')[0]!;
    const tipo = f.byType('IFCBUILDINGELEMENTPROXYTYPE')[0]!;
    expect(propertiesOf(f, e, tipo).map((p) => [p.name, p.value])).toEqual([['Fire', 'tipo'], ['Reference', 'b']]);
    expect(storedPropertiesOf(f, e, tipo)).toHaveLength(4);
  });
});
