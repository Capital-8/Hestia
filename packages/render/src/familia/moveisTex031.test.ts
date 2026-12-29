import {
  ACABAMENTOS_MOVEIS,
  FAMILIA_ARMARIO,
  createEmptyProject,
  definirMaterialDaPeca,
  lerMapeamento,
  materialComMapeamento,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  HistoricoFamilia,
  type Component,
  type Familia,
  type Material,
  type Project,
} from '@hestia/model';
import { resolverFamilia } from '@hestia/engine';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildComponentSolids, MATERIAIS_DE_COMPONENTE } from '../model3d/componentSolids.ts';
import type { TexturasProvedor3D } from '../model3d/texturas3d.ts';
import { corDoPapel } from '../plan/planComponentsGeo.ts';
import { assinaturaGeometriaPecas, criarMateriaisPeca, resolverAparenciaPeca, type ContextoAparenciaPecas } from './visualizadorPecas.ts';

/*
 * Ficha de texturas e materiais dos móveis (0.2.9): o editor, a planta e o 3D do projeto usam o MESMO material/aparência;
 * a troca de material é um passo de desfazer e não recalcula as outras peças; texturas são compartilhadas (um bitmap
 * por material, não por peça).
 */

function mapaVisual(): Record<string, Material> {
  const porId: Record<string, Material> = {};
  for (const a of ACABAMENTOS_MOVEIS) porId[a.id] = materialDoAcabamento(a);
  for (const id of ['comp_corpo', 'comp_porta', 'comp_tampo', 'comp_fundo', 'comp_rodape']) porId[id] = materialDoCatalogoUnico(id)!;
  return porId;
}
const CONTEXTO: ContextoAparenciaPecas = { materiaisVisuais: mapaVisual(), materiaisProjeto: new Set() };

function projetoCom(familia: Familia): Project {
  const p = createEmptyProject('t');
  const levelId = p.levels[0]!.id;
  p.componentFamilies = { [familia.id]: familia };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: null, levelId,
    order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
  return p;
}

describe('mesmo material no editor, na planta e no 3D do projeto', () => {
  it('a peça com material da biblioteca resolve no editor e no 3D do projeto com o mesmo id e parâmetros', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    familia.pecas.find((p) => p.id === 'latE')!.material = 'comp_freijo';
    const peca = resolverFamilia(familia).pecas.find((p) => p.id === 'latE')!;
    const editor = resolverAparenciaPeca(peca, 'frente', CONTEXTO);
    expect(editor.id).toBe('comp_freijo');
    const p = projetoCom(familia);
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    expect(ids).toContain('comp_freijo');
    expect(editor.id).toBe('comp_freijo');
    expect(editor.visual?.color).toBe(MATERIAIS_DE_COMPONENTE.comp_freijo!.color);
    expect(editor.visual?.gloss).toBe(MATERIAIS_DE_COMPONENTE.comp_freijo!.gloss);
    expect(editor.visual?.aparencia).toEqual(MATERIAIS_DE_COMPONENTE.comp_freijo!.aparencia);
    expect(corDoPapel({ values: {} } as unknown as Component, 'lateral', 'comp_freijo')).toBe(editor.visual?.color);
  });

  it('o padrão do armário usa a biblioteca nos três caminhos (corpo, porta, tampo)', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    const pecas = resolverFamilia(familia).pecas;
    const p = projetoCom(familia);
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    for (const [id, material] of [['latE', 'comp_corpo'], ['porta', 'comp_porta'], ['tampo', 'comp_tampo']] as const) {
      const peca = pecas.find((x) => x.id === id)!;
      expect(resolverAparenciaPeca(peca, 'frente', CONTEXTO).id).toBe(material);
      expect(ids).toContain(material);
      expect(corDoPapel({ values: {} } as unknown as Component, peca.papel, peca.material ?? undefined)).toBe(MATERIAIS_DE_COMPONENTE[material]!.color);
    }
  });

  it('escala/rotação da peça chega igual ao editor e ao 3D do projeto (mesma variante e mesma textura)', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    const lat = familia.pecas.find((p) => p.id === 'latE')!;
    lat.material = 'comp_carvalho';
    lat.mapeamento = { escalaMetros: 0.5, rotacaoGraus: 90 };
    const peca = resolverFamilia(familia).pecas.find((p) => p.id === 'latE')!;
    const editor = resolverAparenciaPeca(peca, 'frente', CONTEXTO);
    expect(editor.idVariante).toBe('comp_carvalho~maps0.5r90');
    const p = projetoCom(familia);
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    expect(ids).toContain('comp_carvalho~maps0.5r90');
    const lido = lerMapeamento('comp_carvalho~maps0.5r90')!;
    expect(lido.mapeamento).toEqual({ escalaMetros: 0.5, rotacaoGraus: 90 });
    const noProjeto = materialComMapeamento(MATERIAIS_DE_COMPONENTE.comp_carvalho!, lido.mapeamento, 'comp_carvalho~maps0.5r90');
    expect(noProjeto.aparencia?.textura?.escalaMetros).toBe(0.5);
    expect(noProjeto.aparencia?.textura?.rotacao).toBe(90);
    expect(editor.visual?.aparencia?.textura?.escalaMetros).toBe(0.5);
    expect(editor.visual?.aparencia?.textura?.rotacao).toBe(90);
    expect(noProjeto.aparencia?.textura?.imagemId).toBe(editor.visual?.aparencia?.textura?.imagemId);
  });

  it('material por face chega ao lote do 3D do projeto com o id da face', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    const lat = familia.pecas.find((p) => p.id === 'latE')!;
    lat.material = 'comp_freijo';
    lat.faces = { topo: { material: 'comp_branco' } };
    const p = projetoCom(familia);
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    expect(ids).toContain('comp_branco');
    expect(ids).toContain('comp_freijo');
  });
});

describe('texturas compartilhadas e fluidez da troca de material', () => {
  it('a contagem de texturas únicas não cresce com o número de peças (1 bitmap por material)', () => {
    const textura = { id: 'tex-carvalho' } as unknown as THREE.Texture;
    let chamadas = 0;
    const provedor: TexturasProvedor3D = {
      versao: 1,
      obter: (imagemId) => {
        chamadas++;
        return imagemId === 'comp_carvalho' ? { cor: textura } : undefined;
      },
    };
    const ctx: ContextoAparenciaPecas = { materiaisVisuais: mapaVisual(), texturas: provedor, materiaisProjeto: new Set() };
    const peca = (i: number) => ({
      id: `p${i}`, nome: `P${i}`, indice: i, papel: 'lateral' as const, eixo: 'z' as const, vazio: false,
      origem: [0, 0, 0] as [number, number, number], tamanho: [0.5, 0.4] as [number, number], espessura: 0.018,
      extensao: [0.5, 0.4, 0.018] as [number, number, number], contorno: null, material: 'comp_carvalho',
      fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
    });
    const texturasUnicas = (n: number): number => {
      const vistas = new Set<unknown>();
      for (let i = 0; i < n; i++) {
        for (const mat of criarMateriaisPeca(peca(i), {}, 1, false, ctx)) {
          const tp = mat.userData.triplanar as { uniformes?: { tpColor?: { value: unknown } } } | undefined;
          if (tp?.uniformes?.tpColor) vistas.add(tp.uniformes.tpColor.value);
        }
      }
      return vistas.size;
    };
    expect(texturasUnicas(1)).toBe(1);
    expect(texturasUnicas(120)).toBe(1);
    expect(chamadas).toBeGreaterThanOrEqual(120);
  });

  it('trocar o material de uma peça em 200 não recalcula as outras (geometria intacta, 1 passo de desfazer, teto de tempo)', () => {
    const base = structuredClone(FAMILIA_ARMARIO);
    const modelo = base.pecas[0]!;
    const familia: Familia = {
      ...base,
      pecas: Array.from({ length: 200 }, (_, i) => ({
        ...structuredClone(modelo), id: `p${i}`, nome: `Peça ${i}`, origem: [String(i * 10), '0', '0'], material: 'comp_carvalho',
      })),
    };
    const h = new HistoricoFamilia<Familia>(familia);
    const antes = h.atual.pecas;
    const assinaturaAntes = assinaturaGeometriaPecas(resolverFamilia(h.atual).pecas);
    const inicio = performance.now();
    h.exec('Trocar material de uma peça', (d) => { definirMaterialDaPeca(d as unknown as Familia, 'p100', 'comp_nogueira'); });
    const ms = performance.now() - inicio;
    const depois = h.atual.pecas;
    expect(depois[100]?.material).toBe('comp_nogueira');
    const alteradas = depois.filter((p, i) => p !== antes[i]).map((p) => p.id);
    expect(alteradas).toEqual(['p100']);
    expect(assinaturaGeometriaPecas(resolverFamilia(h.atual).pecas)).toBe(assinaturaAntes);
    expect(h.desfazer()).toBe(true);
    expect(h.atual.pecas[100]?.material).toBe('comp_carvalho');
    expect(ms).toBeLessThan(250);
  });
});
