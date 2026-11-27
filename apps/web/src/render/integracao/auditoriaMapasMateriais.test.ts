/**
 * W56 — auditoria de mapas por material: o que a biblioteca/catálogo declara × o que o `SceneMaterial` entrega.
 *
 * Os literais vêm do projeto de teste (`~/hestia-tools/banco/teste/cena.json`) e da §4.2 da W48 (madeiras 1,2 m, mármore
 * 1,6 m, tijolos 1,2 m). O lado do render é produzido pelo resolvedor real (`resolverMaterial`), não por um objeto à mão:
 * assim o teste prova o mapeamento e a auditoria juntos.
 */
import { describe, expect, it } from 'vitest';
import { montarCatalogo } from '@hestia/io';
import { createEmptyProject, type Material, type Project } from '@hestia/model';
import type { SceneContent, SceneMaterial } from '@hestia/plugin-api';
import {
  auditarMapasMateriais,
  estadoDeMapasDoRender,
  type DeclaracaoDeMapas,
  type EstadoDeMapa,
} from './auditoriaMateriais.ts';
import { declararMapasDaBiblioteca, declararMapasDoMaterial } from './mapasDaBiblioteca.ts';
import { completarMapasDaBiblioteca, imagemUsaCatalogo } from './complementosTextura.ts';
import { resolverMaterial, type ContextoMaterial } from '../../plugins/resolverMaterial.ts';

const mat = (id: string, name: string, color: string, gloss: number, extra: Partial<Material> = {}): Material => ({
  id,
  name,
  color,
  hatch: 'none',
  gloss,
  opacity: 1,
  cost: 0,
  unit: 'm2',
  ...extra,
});

const textura = (imagemId: string, escalaMetros: number): NonNullable<Material['aparencia']> => ({
  rugosidade: 0.55,
  textura: { imagemId, escalaMetros, rotacao: 0, deslocamento: [0, 0], repetir: true },
});

/** Literais do cena.json: madeira Carvalho Claro (basica:Wood022, 1,2 m), mármore (1,6 m) e tijolinho (1,2 m). */
const carvalho = mat('mat_carvalho_claro', 'Madeira Carvalho Claro', '#ceaa74', 0.3, { aparencia: textura('basica:Wood022', 1.2) });
const marmore = mat('mat_marmore_carrara', 'Mármore Branco Carrara', '#dfddd7', 0.72, {
  aparencia: { ...textura('basica:Marble001', 1.6), rugosidade: 0.18 },
});
const tijolinho = mat('mat_tijolinho_ingles', 'Tijolo Aparente Tradicional', '#a7705e', 0.1, {
  aparencia: { ...textura('basica:Bricks051', 1.2), rugosidade: 0.85 },
});
const concreto = mat('mat_concreto', 'Concreto', '#8f9296', 0.1);
const estofado = mat('mat_estofado', 'Estofado', '#9a8f80', 0.4, { category: 'fabric' });
const corpo = mat('comp_corpo', 'Componente · corpo', '#c9a176', 0.25);

const catalogo = montarCatalogo([
  { key: 'textures/Wood022/Color.jpg', size: 1, etag: 'wood-c' },
  { key: 'textures/Wood022/NormalDX.jpg', size: 1, etag: 'wood-n' },
  { key: 'textures/Wood022/Roughness.jpg', size: 1, etag: 'wood-r' },
  { key: 'textures/Marble001/Color.jpg', size: 1, etag: 'marble-c' },
  { key: 'textures/Marble001/NormalDX.jpg', size: 1, etag: 'marble-n' },
  { key: 'textures/Bricks051/Color.jpg', size: 1, etag: 'brick-c' },
  { key: 'textures/Bricks051/NormalDX.jpg', size: 1, etag: 'brick-n' },
  { key: 'textures/Bricks051/Roughness.jpg', size: 1, etag: 'brick-r' },
]);

const PROCEDURAIS = new Set(['comp_corpo']);

function contexto(): ContextoMaterial {
  return {
    materiais: { mat_carvalho_claro: carvalho, mat_marmore_carrara: marmore, mat_tijolinho_ingles: tijolinho, mat_concreto: concreto, mat_estofado: estofado },
    componentes: { comp_corpo: corpo },
    vidro: {},
    assets: {},
    // A cena-base é a exportação SEM catálogo (o caso do cena.json): só a cor procedural dos basica: chega.
    catalogo: null,
    base: 'https://x.dev',
    procedurais: true,
    acabamentosProcedurais: PROCEDURAIS,
  };
}

/** Os seis materiais como o resolvedor real os entrega ao render (projeto ×5 + componente). */
function cena(): SceneMaterial[] {
  const ctx = contexto();
  const ids = ['mat_carvalho_claro', 'mat_marmore_carrara', 'mat_tijolinho_ingles', 'mat_concreto', 'mat_estofado'];
  const doProjeto = ids.map((id) => resolverMaterial(ctx, { tipo: 'projeto', materialId: id })!.scene);
  return [...doProjeto, resolverMaterial(ctx, { tipo: 'componente', materialId: 'comp_corpo' })!.scene];
}

function projetoComMateriais(): Project {
  const p = createEmptyProject();
  p.materials = {
    mat_carvalho_claro: carvalho,
    mat_marmore_carrara: marmore,
    mat_tijolinho_ingles: tijolinho,
    mat_concreto: concreto,
    mat_estofado: estofado,
    comp_corpo: corpo,
  };
  return p;
}

function conteudo(materiais: SceneMaterial[]): SceneContent {
  return { projectName: 'teste', entities: [], materials: materiais, textures: [] };
}

/** A cena do render no desktop: exportação sem catálogo + o passo W56 que completa os `basica:` com o catálogo. */
function cenaComCatalogo(): SceneContent {
  return completarMapasDaBiblioteca(conteudo(cena()), projetoComMateriais(), { catalogo, base: 'https://x.dev' });
}

const biblioteca = declararMapasDaBiblioteca([carvalho, marmore, tijolinho, concreto, estofado, corpo], catalogo, { procedurais: PROCEDURAIS });
const codigos = (achados: ReturnType<typeof auditarMapasMateriais>['achados']): string[] => achados.map((a) => `${a.materialId}:${a.codigo}${a.slot ? `:${a.slot}` : ''}`);

const esperado = (mapa: Partial<Record<keyof DeclaracaoDeMapas['mapas'], EstadoDeMapa>>): DeclaracaoDeMapas['mapas'] => ({
  cor: 'escalar',
  normal: 'ausente',
  rugosidade: 'escalar',
  ao: 'ausente',
  metal: 'ausente',
  altura: 'ausente',
  ...mapa,
});

describe('W56 — declaração da biblioteca/catálogo por categoria', () => {
  it('madeira com basica:Wood022 + catálogo: cor, normal e rugosidade são mapas; escala 1,2 m', () => {
    const d = declararMapasDoMaterial(carvalho, catalogo);
    expect(d).toEqual({
      materialId: 'mat_carvalho_claro',
      nome: 'Madeira Carvalho Claro',
      categoria: 'madeira',
      mapas: esperado({ cor: 'mapa', normal: 'mapa', rugosidade: 'mapa' }),
      escalaUvM: 1.2,
      fonte: 'basica',
    });
  });

  it('pedra com catálogo só de cor+normal: normal é mapa, rugosidade fica escalar; 1,6 m', () => {
    expect(declararMapasDoMaterial(marmore, catalogo)).toMatchObject({
      categoria: 'pedra',
      mapas: esperado({ cor: 'mapa', normal: 'mapa' }),
      escalaUvM: 1.6,
    });
  });

  it('cerâmica (tijolinho) com catálogo completo: cor, normal e rugosidade; escala 1,2 m', () => {
    expect(declararMapasDoMaterial(tijolinho, catalogo)).toMatchObject({
      categoria: 'ceramica',
      mapas: esperado({ cor: 'mapa', normal: 'mapa', rugosidade: 'mapa' }),
      escalaUvM: 1.2,
    });
  });

  it('concreto sem textura: nenhum mapa, só cor e rugosidade escalares', () => {
    expect(declararMapasDoMaterial(concreto, catalogo)).toMatchObject({
      categoria: 'concreto',
      mapas: esperado({}),
      escalaUvM: null,
      fonte: 'escalar',
    });
  });

  it('tecido/estofado (category fabric) é categoria tecido e não tem mapa de origem', () => {
    expect(declararMapasDoMaterial(estofado, catalogo)).toMatchObject({ categoria: 'tecido', mapas: esperado({}), escalaUvM: null });
  });

  it('componente procedural comp_corpo: cor é mapa (receita) e altura existe na biblioteca (bump do 3D)', () => {
    expect(declararMapasDoMaterial(corpo, catalogo, { procedurais: PROCEDURAIS })).toMatchObject({
      mapas: esperado({ cor: 'mapa', altura: 'mapa' }),
      escalaUvM: null,
      fonte: 'procedural',
    });
  });
});

describe('W56 — antes (sem catálogo) × depois (basica:Wood022/… resolvidos)', () => {
  it('antes: normal/rugosidade do catálogo não chegam; catálogo ausente explica; altura do comp_* fica de fora', () => {
    const r = auditarMapasMateriais(cena(), { biblioteca, catalogoPresente: false });
    expect(codigos(r.achados)).toEqual([
      'comp_corpo:mapa_nao_enviado:altura',
      'mat_carvalho_claro:mapa_nao_enviado:normal',
      'mat_carvalho_claro:mapa_nao_enviado:rugosidade',
      'mat_carvalho_claro:catalogo_ausente',
      'mat_concreto:rugosidade_sem_mapa',
      'mat_estofado:rugosidade_sem_mapa',
      'mat_marmore_carrara:mapa_nao_enviado:normal',
      'mat_marmore_carrara:rugosidade_sem_mapa',
      'mat_marmore_carrara:catalogo_ausente',
      'mat_tijolinho_ingles:mapa_nao_enviado:normal',
      'mat_tijolinho_ingles:mapa_nao_enviado:rugosidade',
      'mat_tijolinho_ingles:catalogo_ausente',
    ]);
    expect(r.resumo).toMatchObject({ total: 6, comMapaNormal: 0, comMapaDeRugosidade: 0, comMapaDeCor: 4 });
  });

  it('depois: normal e rugosidade chegam nas madeiras/pedra/cerâmica; só a altura (v2) e a rugosidade sem mapa restam', () => {
    const depois = cenaComCatalogo();
    const r = auditarMapasMateriais(depois.materials, { biblioteca, catalogoPresente: true });
    expect(depois.textures.map((t) => t.id)).toEqual(['Wood022:normal', 'Wood022:roughness', 'Marble001:normal', 'Bricks051:normal', 'Bricks051:roughness'].sort());
    expect(codigos(r.achados)).toEqual([
      'comp_corpo:mapa_nao_enviado:altura',
      'mat_concreto:rugosidade_sem_mapa',
      'mat_estofado:rugosidade_sem_mapa',
      'mat_marmore_carrara:rugosidade_sem_mapa',
    ]);
    expect(r.resumo).toEqual({
      total: 6,
      completos: 5,
      comMapaDeCor: 4,
      comMapaDeRugosidade: 2,
      comMapaNormal: 3,
      porCodigo: { mapa_nao_enviado: 1, escala_uv_divergente: 0, rugosidade_sem_mapa: 3, catalogo_ausente: 0 },
    });
    const carvalhoLinha = r.linhas.find((l) => l.materialId === 'mat_carvalho_claro')!;
    expect(carvalhoLinha.render).toEqual({ cor: 'mapa', normal: 'mapa', rugosidade: 'mapa', ao: 'ausente', metal: 'ausente', altura: 'ausente' });
    expect(carvalhoLinha.escalaUvM).toBe(1.2);
    expect(carvalhoLinha.escalaBibliotecaM).toBe(1.2);
  });

  it('determinístico: embaralhar a entrada não muda linhas nem achados', () => {
    const depois = cenaComCatalogo();
    const a = auditarMapasMateriais(depois.materials, { biblioteca, catalogoPresente: true });
    const b = auditarMapasMateriais([...depois.materials].reverse(), { biblioteca, catalogoPresente: true });
    expect(b).toEqual(a);
  });
});

describe('W56 — passo de complemento (puro, pós-exportação)', () => {
  it('sem catálogo devolve o MESMO objeto; com catálogo a madeira ganha normal/rugosidade na escala 1,2 m', () => {
    const base = conteudo(cena());
    expect(completarMapasDaBiblioteca(base, projetoComMateriais(), { catalogo: null, base: 'https://x.dev' })).toBe(base);
    const depois = cenaComCatalogo();
    const carvalho = depois.materials.find((m) => m.id === 'mat_carvalho_claro')!;
    expect(carvalho.textures).toEqual([
      { slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) },
      { slot: 'normal', textureId: 'Wood022:normal' },
      { slot: 'roughness', textureId: 'Wood022:roughness' },
    ]);
    expect(carvalho.textureMapping).toEqual({ scaleMeters: 1.2, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
  });

  it('material de bloco (uvSource mesh) ou sem cor no fio não é tocado', () => {
    const bloco: SceneMaterial = {
      id: 'mat_carvalho_claro',
      name: 'Madeira Carvalho Claro',
      color: '#ffffff',
      gloss: 0.45,
      opacity: 1,
      uvSource: 'mesh',
      textures: [{ slot: 'color', textureId: 'bloco-cor' }],
      textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    };
    const semCor: SceneMaterial = { id: 'mat_marmore_carrara', name: 'Mármore Branco Carrara', color: '#dfddd7', gloss: 0.82, opacity: 1 };
    const base = conteudo([bloco, semCor]);
    expect(completarMapasDaBiblioteca(base, projetoComMateriais(), { catalogo, base: 'https://x.dev' })).toBe(base);
  });

  it('imagemUsaCatalogo: catalogo: e basica: pedem catálogo; proc:, zip: e ausente não', () => {
    expect([
      imagemUsaCatalogo('catalogo:Wood022'),
      imagemUsaCatalogo('basica:Wood022'),
      imagemUsaCatalogo('proc:brick:#a84e38:#d6cfc4'),
      imagemUsaCatalogo('zip:abc'),
      imagemUsaCatalogo(undefined),
    ]).toEqual([true, true, false, false, false]);
  });
});

describe('W56 — escala, ORM de bloco e slots que o contrato não tem', () => {
  it('escala 2,0 m no render × 1,2 m na biblioteca → escala_uv_divergente', () => {
    const m: SceneMaterial = {
      id: 'mat_carvalho_claro',
      name: 'Madeira Carvalho Claro',
      color: '#ffffff',
      gloss: 0.45,
      opacity: 1,
      textures: [{ slot: 'color', textureId: 'Wood022:color' }],
      textureMapping: { scaleMeters: 2, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    };
    expect(codigos(auditarMapasMateriais([m], { biblioteca }).achados)).toContain('mat_carvalho_claro:escala_uv_divergente');
  });

  it('material de bloco com ORM: rugosidade, metal e AO chegam como mapa; normal e altura não', () => {
    const m: SceneMaterial = {
      id: 'm1',
      name: 'Madeira importada',
      color: '#ffffff',
      gloss: 0.5,
      opacity: 1,
      uvSource: 'mesh',
      textures: [
        { slot: 'color', textureId: 'bloco-c' },
        { slot: 'roughness', textureId: 'bloco-orm' },
        { slot: 'metalness', textureId: 'bloco-orm' },
        { slot: 'ao', textureId: 'bloco-orm' },
      ],
      textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    };
    expect(estadoDeMapasDoRender(m)).toEqual({
      cor: 'mapa',
      normal: 'ausente',
      rugosidade: 'mapa',
      ao: 'mapa',
      metal: 'mapa',
      altura: 'ausente',
    });
  });

  it('sem declaração de biblioteca os dois lados são iguais e nada é acusado (compatível com a W48)', () => {
    const r = auditarMapasMateriais([concreto]);
    expect(r.linhas[0]!.biblioteca).toEqual(r.linhas[0]!.render);
    expect(r.achados).toEqual([]);
  });
});
