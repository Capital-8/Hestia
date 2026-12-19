import { criarFamiliaCaixaria, corpoEstofado, type Familia, type Peca } from '@hestia/model';
import { resolverFamilia } from '@hestia/engine';
import { parseStep } from '@hestia/io';
import { describe, expect, it } from 'vitest';
import { parsearGlb } from '../../render/blender/exportarGlb.ts';
import {
  exportarMovel,
  exportarMovelGlb,
  exportarMovelIfc,
  exportarMovelObj,
  limparCacheExportarMovel,
  obterMovelExportavel,
} from './exportarMovel.ts';

interface GltfDoc {
  asset: { version: string; extras?: { units?: string; upAxis?: string } };
  nodes: Array<{ name?: string; mesh?: number }>;
  meshes: Array<{ name?: string; primitives: Array<{ material?: number; attributes: { POSITION: number } }> }>;
  materials: Array<{ name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }>;
  accessors: Array<{ min?: number[]; max?: number[] }>;
}

const armario = (): Familia => criarFamiliaCaixaria({ L: 800, A: 720, P: 560, nome: 'Armário exportação', id: 'fam_armario_export' });

function gltfDe(bytes: Uint8Array): GltfDoc {
  return parsearGlb(bytes).json as unknown as GltfDoc;
}

function caixaDoGlb(doc: GltfDoc): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const no of doc.nodes) {
    if (no.mesh === undefined) continue;
    for (const prim of doc.meshes[no.mesh]!.primitives) {
      const acc = doc.accessors[prim.attributes.POSITION]!;
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, acc.min![k]!);
        max[k] = Math.max(max[k]!, acc.max![k]!);
      }
    }
  }
  return { min, max };
}

function refsQuebradas(texto: string): number[] {
  const definidas = new Set([...texto.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const semTextos = texto.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !definidas.has(id));
}

const contar = (texto: string, tipo: string): number => (texto.match(new RegExp(`=${tipo}\\(`, 'g')) ?? []).length;

describe('exportação do móvel — GLB', () => {
  it('armário simples: cabeçalho válido, nós = peças, caixa envolvente = medidas do móvel e material por peça', () => {
    const f = armario();
    const res = resolverFamilia(f);
    const pecas = res.pecas.filter((p) => !p.vazio);
    expect(pecas).toHaveLength(5);
    const r = exportarMovelGlb(f, res, { formato: 'glb', nome: 'armario', escala: 1, unidade: 'm', incluirEstofados: true });
    const doc = gltfDe(r.bytes);
    expect(doc.asset.version).toBe('2.0');
    expect(doc.asset.extras).toEqual({ units: 'meters', upAxis: 'Y' });
    expect(r.resumo.malhas).toBe(5);
    expect(doc.nodes).toHaveLength(5);
    expect(doc.nodes.map((n) => n.name)).toEqual(pecas.map((p) => p.nome));
    const caixa = caixaDoGlb(doc);
    expect(caixa.max[0]! - caixa.min[0]!).toBeCloseTo(0.8, 6);
    expect(caixa.max[1]! - caixa.min[1]!).toBeCloseTo(0.72, 6);
    expect(caixa.max[2]! - caixa.min[2]!).toBeCloseTo(0.56, 6);
    // Material da biblioteca preservado: a peça de chapa mdf18 sai com o nome do catálogo, não com id técnico.
    const comMaterial = pecas.find((p) => p.material === 'mdf18')!;
    const indiceNo = doc.nodes.findIndex((n) => n.name === comMaterial.nome);
    const matIdx = doc.meshes[doc.nodes[indiceNo]!.mesh!]!.primitives[0]!.material!;
    expect(doc.materials[matIdx]!.name).toBe('MDF 18 mm');
    expect(r.resumo.materiais).toBeGreaterThan(0);
  });

  it('material por face: uma peça com faces diferentes vira dois grupos de material no mesmo nó', () => {
    const f = armario();
    const alvo = f.pecas.find((p) => p.id === 'latE' || p.papel === 'lateral') ?? f.pecas[0]!;
    const peca: Peca = {
      ...alvo,
      id: 'peca_faces',
      nome: 'Peça faces',
      repetir: undefined,
      material: 'comp_carvalho',
      faces: { topo: { material: 'comp_branco' }, base: { material: 'comp_branco' } },
    };
    f.pecas = [peca];
    delete f.caixaria;
    const res = resolverFamilia(f);
    const r = exportarMovelGlb(f, res, { formato: 'glb', nome: 'faces', escala: 1, unidade: 'm', incluirEstofados: true });
    const doc = gltfDe(r.bytes);
    expect(doc.nodes).toHaveLength(1);
    const mesh = doc.meshes[doc.nodes[0]!.mesh!]!;
    expect(mesh.primitives).toHaveLength(2);
    const nomes = mesh.primitives.map((p) => doc.materials[p.material!]!.name).sort();
    expect(nomes).toEqual(['Laca Branca Acetinada', 'MDF Carvalho Natural']);
  });
});

describe('exportação do móvel — OBJ + MTL', () => {
  it('OBJ coerente: vértices, faces dentro da faixa, grupos por peça e usemtl existente no MTL', () => {
    const f = armario();
    const res = resolverFamilia(f);
    const r = exportarMovelObj(f, res, { formato: 'obj', nome: 'armario obj', escala: 1, unidade: 'm', incluirEstofados: true });
    const linhas = r.obj.split('\n');
    expect(r.nomeArquivoObj).toBe('armario obj.obj');
    expect(r.nomeArquivoMtl).toBe('armario obj.mtl');
    expect(r.obj).toContain(`mtllib ${r.nomeArquivoMtl}`);
    const v = linhas.filter((l) => l.startsWith('v '));
    const faces = linhas.filter((l) => l.startsWith('f '));
    const objetos = linhas.filter((l) => l.startsWith('o '));
    const grupos = linhas.filter((l) => l.startsWith('g '));
    expect(res.pecas.filter((p) => !p.vazio)).toHaveLength(5);
    expect(objetos).toHaveLength(5);
    expect(grupos).toHaveLength(5);
    expect(v.length).toBeGreaterThan(0);
    expect(faces.length).toBeGreaterThan(0);
    const totalV = v.length;
    for (const fLine of faces) {
      for (const token of fLine.slice(2).trim().split(/\s+/)) {
        for (const parte of token.split('/').filter((x) => x !== '')) {
          const idx = Number(parte);
          expect(Number.isInteger(idx)).toBe(true);
          expect(idx).toBeGreaterThanOrEqual(1);
          expect(idx).toBeLessThanOrEqual(totalV);
        }
      }
    }
    const materiaisMtl = new Set([...r.mtl.matchAll(/^newmtl (.+)$/gm)].map((m) => m[1]!.trim()));
    expect(materiaisMtl.size).toBeGreaterThan(0);
    for (const linha of linhas.filter((l) => l.startsWith('usemtl '))) {
      expect(materiaisMtl.has(linha.slice(7).trim())).toBe(true);
    }
    expect(r.mtl).toContain('Kd 0.847059 0.725490 0.545098'); // #d8b98b do MDF 18 mm da biblioteca
  });

  it('unidade milímetro multiplica as coordenadas do OBJ por 1000', () => {
    const f = armario();
    const res = resolverFamilia(f);
    const m = exportarMovelObj(f, res, { formato: 'obj', nome: 'mm', escala: 1, unidade: 'm', incluirEstofados: true });
    const mm = exportarMovelObj(f, res, { formato: 'obj', nome: 'mm', escala: 1, unidade: 'mm', incluirEstofados: true });
    const primeiroV = (texto: string): number[] => texto.split('\n').find((l) => l.startsWith('v '))!.slice(2).trim().split(/\s+/).map(Number);
    const a = primeiroV(m.obj);
    const b = primeiroV(mm.obj);
    for (let k = 0; k < 3; k++) expect(b[k]!).toBeCloseTo(a[k]! * 1000, 3);
  });
});

describe('exportação do móvel — IFC', () => {
  it('IFC com N partes, nome do móvel, material por peça preservado e referências íntegras', () => {
    const f = armario();
    const res = resolverFamilia(f);
    expect(res.pecas.filter((p) => !p.vazio)).toHaveLength(5);
    const r = exportarMovelIfc(f, res, { formato: 'ifc', nome: 'Armário exportação', escala: 1, unidade: 'm', incluirEstofados: true });
    expect(r.nomeArquivo).toBe('Armário exportação.ifc');
    expect(refsQuebradas(r.texto)).toEqual([]);
    expect(parseStep(r.texto).entities.size).toBeGreaterThan(0);
    expect(parseStep(r.texto).broken).toBe(0);
    expect(r.texto).toContain("IFCFURNITURE(");
    expect(r.texto).toContain('Hestia_Movel');
    expect(r.texto).toContain("IFCPROPERTYSINGLEVALUE('Partes',$,IFCINTEGER(5),$)");
    const agregados = [...r.texto.matchAll(/=IFCRELAGGREGATES\([^;]+/g)].map((m) => m[0]);
    const doMovel = agregados.find((l) => l.includes('agg:movel')) ?? agregados.at(-1)!;
    const refs = [...doMovel.matchAll(/#\d+/g)].length;
    expect(refs).toBe(6); // pai + 5 partes
    expect(contar(r.texto, 'IFCFURNITURE')).toBe(6); // pai + uma por peça
    expect(contar(r.texto, 'IFCRELASSOCIATESMATERIAL')).toBe(5);
    expect(r.texto).toContain("IFCMATERIAL('MDF 18 mm'");
    expect(r.texto).toContain("IFCPROPERTYSINGLEVALUE('Partes',$,IFCINTEGER(");
    const arquivos = exportarMovel(f, res, { formato: 'glb', nome: 'x', escala: 1, unidade: 'm', incluirEstofados: true }).arquivos;
    expect(arquivos.map((a) => a.nome)).toEqual(['x.glb']);
    expect(parsearGlb(arquivos[0]!.conteudo as Uint8Array).json).toBeTruthy();
  });
});

describe('exportação do móvel — estofados e desempenho', () => {
  it('"incluir estofados congelados" liga e desliga os corpos de estofado sem recalcular a malha', () => {
    const f = armario();
    const almofada = corpoEstofado(
      'almofada',
      'Almofada',
      { largura: '200', profundidade: '200', altura: '60', fofo: '0.5' },
      { larguraM: 0.2, profundidadeM: 0.2, alturaM: 0.06, fofo: 0.5, segmentos: 6 },
    );
    f.corpos = [{ ...almofada, papel: 'estofado' }];
    const res = resolverFamilia(f);
    const sem = exportarMovelGlb(f, res, { formato: 'glb', nome: 'sem', escala: 1, unidade: 'm', incluirEstofados: false });
    const com = exportarMovelGlb(f, res, { formato: 'glb', nome: 'com', escala: 1, unidade: 'm', incluirEstofados: true });
    const docSem = gltfDe(sem.bytes);
    const docCom = gltfDe(com.bytes);
    expect(docCom.nodes.some((n) => n.name === 'Almofada')).toBe(true);
    expect(docSem.nodes.some((n) => n.name === 'Almofada')).toBe(false);
    expect(docCom.nodes.length).toBe(docSem.nodes.length + 1);
    const a = obterMovelExportavel(f, res, { incluirEstofados: false });
    const b = obterMovelExportavel(f, res, { incluirEstofados: false });
    expect(b).toBe(a); // cache: mesma resolução não reextrai a malha
    limparCacheExportarMovel();
    expect(obterMovelExportavel(f, res, { incluirEstofados: false })).not.toBe(a);
  });

  it('móvel de 100 peças exporta GLB, OBJ e IFC em menos de 1 s cada', () => {
    const f = armario();
    const pecas: Peca[] = Array.from({ length: 100 }, (_, i) => ({
      id: `p${i}`,
      nome: `Peça ${i}`,
      papel: 'prateleira',
      eixo: 'x',
      origem: ['0', String((i % 10) * 60), String(Math.floor(i / 10) * 80)],
      tamanho: ['540', '720'],
      espessura: '18',
      material: 'comp_carvalho',
      veio: 'a',
    }));
    f.pecas = pecas;
    delete f.caixaria;
    const res = resolverFamilia(f);
    expect(res.pecas).toHaveLength(100);
    const inicioGlb = performance.now();
    const glb = exportarMovelGlb(f, res, { formato: 'glb', nome: 'cem', escala: 1, unidade: 'm', incluirEstofados: true });
    const msGlb = performance.now() - inicioGlb;
    const inicioObj = performance.now();
    const obj = exportarMovelObj(f, res, { formato: 'obj', nome: 'cem', escala: 1, unidade: 'm', incluirEstofados: true });
    const msObj = performance.now() - inicioObj;
    const inicioIfc = performance.now();
    const ifc = exportarMovelIfc(f, res, { formato: 'ifc', nome: 'cem', escala: 1, unidade: 'm', incluirEstofados: true });
    const msIfc = performance.now() - inicioIfc;
    expect(glb.resumo.nos).toBe(100);
    expect(obj.obj.split('\n').filter((l) => l.startsWith('o '))).toHaveLength(100);
    expect(contar(ifc.texto, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')).toBeGreaterThan(0);
    expect(msGlb).toBeLessThan(1000);
    expect(msObj).toBeLessThan(1000);
    expect(msIfc).toBeLessThan(1000);
  });
});
