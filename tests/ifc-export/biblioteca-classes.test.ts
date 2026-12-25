/**
 * Biblioteca inteira no IFC: cada família colocada uma vez precisa sair com a classe, o `PredefinedType`, o material, a cor
 * e o número de portas declarados na tabela versionada (`biblioteca-classes.json`). Família nova sem linha faz falhar.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, createEmptyProject, GERADORES_CORTINA, GERADORES_MOVEIS, type Familia, type Project } from '../../packages/model/src/index.ts';
import { ifcGuid } from '../../packages/io/src/ifc/ifcGuid.ts';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';

interface Linha {
  classe: string;
  predefinido: string;
  material: boolean;
  cor: boolean;
  portas: number;
}

const TABELA = fileURLToPath(new URL('./biblioteca-classes.json', import.meta.url));
const familias: Familia[] = [...new Map([...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA].map((f) => [f.id, f])).values()];

function projetoComTudo(): Project {
  const p = createEmptyProject('biblioteca');
  p.componentFamilies = {};
  familias.forEach((f, i) => {
    p.componentFamilies![f.id] = structuredClone(f);
    p.elements[`fx_${f.id}`] = {
      id: `fx_${f.id}`, kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: p.levels[0]!.id,
      x: (i % 22) * 5, y: Math.floor(i / 22) * 5, z: 1, rotation: 0, mirrored: false, mark: `M${i}`, order: i + 1,
    } as Project['elements'][string];
  });
  p.nextOrder = familias.length + 1;
  return p;
}

/** Argumentos de primeiro nível de um registro STEP. */
function argumentos(s: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  let aspas = false;
  let ini = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") aspas = !aspas;
    else if (aspas) continue;
    else if (ch === '(') nivel++;
    else if (ch === ')') nivel--;
    else if (ch === ',' && nivel === 0) {
      out.push(s.slice(ini, i));
      ini = i + 1;
    }
  }
  out.push(s.slice(ini));
  return out;
}

const refs = (s: string): number[] => [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

function linhasDoIfc(texto: string): Map<string, Linha> {
  const ents = new Map<number, { type: string; args: string[] }>();
  for (const r of texto.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)) ents.set(Number(r[1]), { type: r[2]!, args: argumentos(r[3]!) });
  const porGuid = new Map<string, number>();
  const comMaterial = new Set<number>();
  const comCor = new Set<number>();
  const portas = new Map<number, number>();
  const tipoDe = new Map<number, number>();
  for (const [id, e] of ents) {
    if (e.args[0]?.startsWith("'")) porGuid.set(e.args[0].slice(1, -1), id);
    if (e.type === 'IFCRELASSOCIATESMATERIAL') for (const r of refs(e.args[4]!)) comMaterial.add(r);
    if (e.type === 'IFCSTYLEDITEM') for (const r of refs(e.args[0]!)) comCor.add(r);
    if (e.type === 'IFCRELNESTS') portas.set(refs(e.args[4]!)[0]!, refs(e.args[5]!).length);
    if (e.type === 'IFCRELDEFINESBYTYPE') for (const r of refs(e.args[4]!)) tipoDe.set(r, refs(e.args[5]!)[0]!);
  }
  /** Itens de geometria do produto, atravessando as representações mapeadas. */
  const itens = (id: number): number[] => {
    const e = ents.get(id)!;
    if (e.type === 'IFCPRODUCTDEFINITIONSHAPE') return refs(e.args[2]!).flatMap(itens);
    if (e.type === 'IFCSHAPEREPRESENTATION') return refs(e.args[3]!).flatMap(itens);
    if (e.type === 'IFCMAPPEDITEM') return [id, ...itens(refs(ents.get(refs(e.args[0]!)[0]!)!.args[1]!)[0]!)];
    return [id];
  };
  const enumDe = (args: string[]): string | undefined => [...args].reverse().find((a) => /^\.[A-Z_]+\.$/.test(a) && a !== '.T.' && a !== '.F.')?.slice(1, -1);
  const out = new Map<string, Linha>();
  for (const f of familias) {
    const id = porGuid.get(ifcGuid(`component:fx_${f.id}`));
    if (id === undefined) continue;
    const e = ents.get(id)!;
    const tipo = tipoDe.get(id);
    const forma = e.args[6] !== undefined && e.args[6] !== '$' ? refs(e.args[6])[0] : undefined;
    out.set(f.id, {
      classe: e.type,
      predefinido: enumDe(e.args.slice(7)) ?? (tipo === undefined ? undefined : enumDe(ents.get(tipo)!.args.slice(9))) ?? '',
      material: comMaterial.has(id),
      cor: forma !== undefined && itens(forma).some((i) => comCor.has(i)),
      portas: portas.get(id) ?? 0,
    });
  }
  return out;
}

describe('classes, materiais, cores e portas da biblioteca no IFC', () => {
  let linhas: Map<string, Linha>;
  beforeAll(() => {
    linhas = linhasDoIfc(projectIfc(projetoComTudo(), new Date('2026-01-01T00:00:00Z'), 'pt'));
    // Regrava a tabela quando pedido (revisar o diff antes de versionar).
    if (process.env.HESTIA_GRAVAR_TABELA_IFC === '1') {
      const corpo = [...linhas].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, l]) => `  ${JSON.stringify(id)}: ${JSON.stringify([l.classe, l.predefinido, l.material, l.cor, l.portas])}`);
      writeFileSync(TABELA, `{\n${corpo.join(',\n')}\n}\n`);
    }
  }, 180_000);

  it('toda família da biblioteca tem linha na tabela e sai como a linha diz', () => {
    const tabela = JSON.parse(readFileSync(TABELA, 'utf8')) as Record<string, [string, string, boolean, boolean, number]>;
    expect([...linhas.keys()].filter((id) => !(id in tabela)), 'famílias sem linha na tabela').toEqual([]);
    expect(Object.keys(tabela).filter((id) => !linhas.has(id)), 'linhas sem família exportada').toEqual([]);
    const diferentes = [...linhas].filter(([id, l]) => JSON.stringify(tabela[id]) !== JSON.stringify([l.classe, l.predefinido, l.material, l.cor, l.portas]));
    expect(diferentes).toEqual([]);
  });

  it('nenhuma família usa classe obsoleta, fica sem PredefinedType, e móveis e eletrodomésticos têm material e cor', () => {
    expect(linhas.size).toBeGreaterThan(400);
    expect([...linhas].filter(([, l]) => l.classe === 'IFCFLOWTERMINAL' || l.predefinido === 'NOTDEFINED' && l.classe !== 'IFCBUILDINGELEMENTPROXY').map(([id, l]) => `${id} ${l.classe}`)).toEqual([]);
    const semAparencia = [...linhas].filter(([, l]) => /^IFC(FURNITURE|ELECTRICAPPLIANCE|AUDIOVISUALAPPLIANCE)$/.test(l.classe) && !(l.material && l.cor));
    expect(semAparencia.map(([id]) => id)).toEqual([]);
    expect([...linhas].filter(([id, l]) => id.startsWith('fam_luz_') && l.classe !== 'IFCLIGHTFIXTURE').map(([id]) => id)).toEqual([]);
  });
});
