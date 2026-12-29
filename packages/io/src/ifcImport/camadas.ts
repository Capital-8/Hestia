import type { Id, Layer, Project } from '@hestia/model';
import type { IfcFile } from './ifc.ts';
import { slug } from './elementTypes.ts';
import type { StepEntity } from './step.ts';

/*
 * Camadas de um produto, nas duas formas: o conjunto de constituintes com a espessura em quantidade complexa
 * (`Discrimination` "layer", mesmo nome) e o conjunto de camadas (`IfcMaterialLayerSet`, direto ou pelo `Usage`).
 * A ordem é a do arquivo.
 */

export interface CamadaImportada {
  nome: string;
  espessura: number;
}

/** Espessuras por nome nas quantidades complexas de cada produto (m). */
function larguras(f: IfcFile): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>();
  for (const rel of f.byType('IFCRELDEFINESBYPROPERTIES')) {
    const conjunto = f.ent(rel, 5);
    if (conjunto?.type !== 'IFCELEMENTQUANTITY') continue;
    for (const q of f.list(conjunto, 5)) {
      if (q.type !== 'IFCPHYSICALCOMPLEXQUANTITY' || f.text(q, 3).toLowerCase() !== 'layer') continue;
      const largura = f.list(q, 2).find((s) => s.type === 'IFCQUANTITYLENGTH');
      const valor = largura ? f.num(largura, 3) : null;
      if (valor == null) continue;
      for (const obj of f.list(rel, 4)) {
        const m = out.get(obj.id) ?? new Map<string, number>();
        out.set(obj.id, m.set(f.text(q, 0), valor * f.units.length));
      }
    }
  }
  return out;
}

export function camadasImportadas(f: IfcFile, typeOf: Map<number, StepEntity>): Map<number, CamadaImportada[]> {
  const materialDe = new Map<number, StepEntity>();
  for (const rel of f.byType('IFCRELASSOCIATESMATERIAL')) {
    const material = f.ent(rel, 5);
    if (material) for (const obj of f.list(rel, 4)) materialDe.set(obj.id, material);
  }
  const medidas = larguras(f);
  const out = new Map<number, CamadaImportada[]>();
  const produtos = new Set([...materialDe.keys(), ...typeOf.keys()]);
  for (const id of produtos) {
    let material = materialDe.get(id) ?? materialDe.get(typeOf.get(id)?.id ?? 0);
    if (material?.type === 'IFCMATERIALLAYERSETUSAGE') material = f.ent(material, 0);
    let camadas: CamadaImportada[] = [];
    if (material?.type === 'IFCMATERIALLAYERSET') {
      camadas = f.list(material, 0).map((l) => ({ nome: f.text(f.ent(l, 0), 0), espessura: (f.num(l, 1) ?? 0) * f.units.length }));
    } else if (material?.type === 'IFCMATERIALCONSTITUENTSET') {
      const porNome = medidas.get(id);
      if (!porNome) continue;
      camadas = f.list(material, 2).map((k) => ({ nome: f.text(f.ent(k, 2), 0), espessura: porNome.get(f.text(k, 0)) ?? 0 }));
    }
    if (camadas.length > 0 && camadas.every((k) => k.espessura > 0)) out.set(id, camadas);
  }
  return out;
}

/** Material do projeto com esse nome, criado (cinza neutro) quando não há. */
function materialPorNome(p: Project, nome: string): Id {
  const existente = Object.values(p.materials).find((m) => m.name === nome);
  if (existente) return existente.id;
  const id = `imm_${slug(nome) || 'camada'}`;
  p.materials[id] ??= { id, name: nome, color: '#b0b0b0', hatch: 'none', gloss: 0.1, opacity: 1, cost: 0, unit: 'm2' };
  return id;
}

/**
 * Camadas do tipo a partir das importadas, quando há mais de uma e a soma bate com a espessura medida na geometria
 * (até 5 mm). Caso contrário devolve `undefined` e o tipo fica com a camada única de sempre.
 */
export function camadasDoTipo(p: Project, camadas: readonly CamadaImportada[] | undefined, espessura: number): Layer[] | undefined {
  if (!camadas || camadas.length < 2) return undefined;
  const soma = camadas.reduce((s, k) => s + k.espessura, 0);
  if (Math.abs(soma - espessura) > 0.005) return undefined;
  return camadas.map((k) => ({ function: 'structure', materialId: materialPorNome(p, k.nome), thickness: k.espessura, wraps: false }));
}
