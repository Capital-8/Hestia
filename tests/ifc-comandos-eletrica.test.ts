import { describe, expect, it } from 'vitest';
import { isComponent, migrateProject, ProjectStore, serializeProject, type Component, type Project } from '@hestia/model';
import { letrasDeComando } from '@hestia/render';
import { exportIfc } from '../packages/io/src/ifc/ifcExport.ts';
import type { IfcGeometry } from '../packages/io/src/ifc/ifcTypes.ts';
import { importIfc } from '../packages/io/src/ifcImport/mapping.ts';
import { ifcBoxes, ref, type TestBox } from '../packages/io/src/ifcImport/ifcTestKit.ts';

const VAZIO: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const PISO = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

function propriedades(id: number, itens: Array<[string, string]>): string[] {
  const base = 3000 + id * 20;
  return [
    ...itens.map(([nome, v], i) => `#${base + i}=IFCPROPERTYSINGLEVALUE('${nome}',$,IFCLABEL('${v}'),$);`),
    `#${base + 10}=IFCPROPERTYSET('PS${base}',$,'Pset_Teste',$,(${itens.map((_, i) => `#${base + i}`).join(',')}));`,
    `#${base + 11}=IFCRELDEFINESBYPROPERTIES('RD${base}',$,$,$,(${ref(id)}),#${base + 10});`,
  ];
}

/** Pares interruptor + ponto de luz; cada par com o seu circuito e o seu código de comando. */
function casa(pares: Array<{ circuito: string; codigo: string }>): Project {
  const caixas: TestBox[] = [PISO];
  const extra: string[] = [];
  pares.forEach(({ circuito, codigo }, i) => {
    const s = 1 + i * 2, l = 2 + i * 2;
    caixas.push({ id: s, type: 'IFCJUNCTIONBOX', name: `S${i}`, x: i, y: 1, z: 1.1, dx: 0.08, dy: 0.05, dz: 0.08 });
    caixas.push({ id: l, type: 'IFCLIGHTFIXTURE', name: `L${i}`, x: i, y: 3, z: 2.5, dx: 0.1, dy: 0.1, dz: 0.05 });
    const circ: Array<[string, string]> = [['Circuito_1', circuito], ['Comando_1', codigo]];
    extra.push(...propriedades(s, [['Descrição', 'Interruptor simples 1 tecla - 1,20m do piso'], ...circ]));
    extra.push(...propriedades(l, [['Descrição', 'Ponto de luz 15W'], ...circ]));
  });
  return importIfc(ifcBoxes(caixas, extra)).project;
}

const comandos = (p: Project) => Object.values(p.comandosEletricos ?? {});
/** Letra escrita em cada luminária, na ordem em que os pares foram declarados. */
function letras(p: Project): string[] {
  const nivel = p.levels.find((l) => Object.values(p.elements).some((e) => isComponent(e) && e.levelId === l.id))!.id;
  const todas = letrasDeComando(p, nivel);
  return Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.familyId.startsWith('fam_lumin'))
    .sort((a, b) => a.x - b.x)
    .map((c) => todas.get(c.id) ?? '');
}

describe('código de comando vindo do arquivo', () => {
  it('fica no comando e é o que a planta escreve', () => {
    const p = casa([{ circuito: 'C1', codigo: 'h' }, { circuito: 'C1', codigo: 'e' }]);
    expect(comandos(p).map((c) => c.codigo).sort()).toEqual(['e', 'h']);
    expect(letras(p)).toEqual(['h', 'e']);
  });

  it('o mesmo código em dois circuitos são dois comandos com a mesma letra', () => {
    const p = casa([{ circuito: 'C1', codigo: 'a' }, { circuito: 'C2', codigo: 'a' }]);
    expect(comandos(p)).toHaveLength(2);
    expect(letras(p)).toEqual(['a', 'a']);
  });

  it('código vazio não cria comando; comando sem código usa a letra automática que nenhum código ocupa', () => {
    expect(comandos(casa([{ circuito: 'C1', codigo: '' }]))).toHaveLength(0);
    const p = casa([{ circuito: 'C1', codigo: 'a' }, { circuito: 'C1', codigo: 'z' }]);
    const semCodigo = comandos(p).find((c) => c.codigo === 'z')!;
    delete semCodigo.codigo;
    // cópia: o cache de letras vale pela referência dos comandos
    expect(letras({ ...p, comandosEletricos: { ...p.comandosEletricos } })).toEqual(['a', 'b']);
  });

  it('salvar e reabrir, editar e desfazer e a ida e volta por IFC conservam o código', () => {
    const p = casa([{ circuito: 'C1', codigo: 'h' }]);
    const reaberto = migrateProject(JSON.parse(serializeProject(p)));
    expect(comandos(reaberto)[0]!.codigo).toBe('h');
    const store = new ProjectStore(reaberto);
    const id = comandos(reaberto)[0]!.id;
    store.exec({ type: 'updateComandoEletrico', id, patch: { tipo: 'paralelo' } });
    expect(comandos(store.project)[0]!.codigo).toBe('h');
    store.exec({ type: 'removeComandoEletrico', id });
    store.undo();
    expect(comandos(store.project)[0]!.codigo).toBe('h');
    const volta = importIfc(exportIfc(store.project, VAZIO)).project;
    expect(comandos(volta)[0]!.codigo).toBe('h');
  });
});
