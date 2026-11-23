/**
 * W9c — cobertura de portas, janelas e escadas no contrato de cena do render.
 *
 * A cena é montada pelo MESMO `ModelScene` do app (caminho padrão, `instanciar: true`) e exportada por
 * `buildSceneContent`: o que os testes leem é o que chega ao sidecar. Cores e opacidades são literais do projeto
 * de fixture; nenhum valor é calculado pelo código testado.
 */
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { montarCatalogo } from '@hestia/io';
import { ProjectStore, createEmptyProject, makeFloor, makeLevel, makeStair, makeWall, view3dOf, type Material, type Project, type StairRun, type VisualStyle } from '@hestia/model';
import { ModelScene } from '@hestia/render';
import { buildSceneContent } from './sceneExport.ts';

const CAIXA = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 3 },
  { x: 0, y: 3 },
];

const material = (id: string, name: string, color: string, extra: Partial<Material> = {}): Material => ({
  id,
  name,
  color,
  hatch: 'solid',
  gloss: 0.2,
  opacity: 1,
  cost: 0,
  unit: 'm2',
  ...extra,
});

/** Catálogo autoral: uma textura de cor para o material do batente/caixilho/estrutura da escada. */
const catalogo = montarCatalogo([{ key: 'textures/Cobertura/Color.jpg', size: 1, etag: 'c1' }]);
const textura = { imagemId: 'catalogo:Cobertura', escalaMetros: 0.5, rotacao: 0, deslocamento: [0, 0] as [number, number], repetir: true };

const RUN: StairRun = {
  id: 'lance',
  kind: 'run',
  boundaryLeft: [{ a: { x: 1, y: 0.5 }, b: { x: 1, y: 3 }, sag: 0 }],
  boundaryRight: [{ a: { x: 2, y: 0.5 }, b: { x: 2, y: 3 }, sag: 0 }],
  risers: Array.from({ length: 16 }, (_, i) => ({ a: { x: 1, y: 0.5 + i * 0.16 }, b: { x: 2, y: 0.5 + i * 0.16 }, sag: 0 })),
  path: [],
  generatedBy: 'straight',
};

/**
 * Projeto de fixture: duas paredes (porta e janela), piso e escada com acabamento de piso e de espelho.
 * A porta separa batente (#6b4a2f, textura), folha (#a0522d) e ferragens (mat_aco, #7b8189); a janela separa
 * caixilho (#d4d4d4, textura), folha (#9aa7b0), trilhos (mat_aco) e vidro (#88ccdd, opacidade 0,3). `vidro` dá o
 * `glassKind` do tipo de janela (fumê, bronze, verde) e `janelas` repete a janela na mesma parede.
 */
function projeto(vidro: 'smoke' | 'bronze' | 'green' | null = null, janelas = 1): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }) });
  for (const m of [
    material('mat_batente', 'Batente', '#6b4a2f'),
    material('mat_folha', 'Folha da porta', '#a0522d'),
    material('mat_caixilho', 'Caixilho', '#d4d4d4'),
    material('mat_folha_janela', 'Folha da janela', '#9aa7b0'),
    material('mat_vidro_azul', 'Vidro azul', '#88ccdd', { gloss: 0.9, opacity: 0.3 }),
    material('mat_escada', 'Estrutura da escada', '#8a8f94'),
    material('mat_degrau', 'Piso do degrau', '#b06a4a'),
    material('mat_espelho_escada', 'Espelho do degrau', '#c0c0c0'),
  ]) {
    s.exec({ type: 'upsertMaterial', material: m });
  }
  // Textura do catálogo em três materiais: batente (porta), caixilho (janela) e estrutura (escada) — o mapeamento é
  // planar em metros do contrato (`uvSource` ausente = world).
  for (const id of ['mat_batente', 'mat_caixilho', 'mat_escada']) {
    const m = s.project.materials[id]!;
    s.exec({ type: 'upsertMaterial', material: { ...m, aparencia: { textura } } });
  }
  const porta = s.project.openingTypes['ot_p80']!;
  s.exec({ type: 'upsertOpeningType', openingType: { ...porta, id: 'ot_porta_fx', frameMaterialId: 'mat_batente', leafMaterialId: 'mat_folha' } });
  const janela = s.project.openingTypes['ot_j120']!;
  s.exec({
    type: 'upsertOpeningType',
    openingType: {
      ...janela,
      id: 'ot_janela_fx',
      frameMaterialId: 'mat_caixilho',
      leafMaterialId: 'mat_folha_janela',
      glassMaterialId: 'mat_vidro_azul',
      ...(vidro ? { glassKind: vidro } : {}),
    },
  });
  const escadaTipo = s.project.stairTypes['stt_monolitica']!;
  s.exec({
    type: 'upsertStairType',
    stairType: {
      ...escadaTipo,
      id: 'stt_cobertura',
      materialId: 'mat_escada',
      treadFinishEnabled: true,
      treadFinishMaterialId: 'mat_degrau',
      treadFinishThickness: 0.02,
      riserFinishEnabled: true,
      riserFinishMaterialId: 'mat_espelho_escada',
      riserFinishThickness: 0.02,
    },
  });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_porta', typeId: 'wt_alv14', levelId: 'lv_0', a: CAIXA[0]!, b: CAIXA[1]! }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_janela', typeId: 'wt_alv14', levelId: 'lv_0', a: CAIXA[2]!, b: CAIXA[3]! }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f0', typeId: 'ft_ceram', levelId: 'lv_0', boundary: CAIXA }) });
  const base = { flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  s.exec({ type: 'addOpening', opening: { id: 'porta', kind: 'door', typeId: 'ot_porta_fx', hostId: 'w_porta', offset: 1, ...base } });
  s.exec({ type: 'addOpening', opening: { id: 'janela', kind: 'window', typeId: 'ot_janela_fx', hostId: 'w_janela', offset: 2, ...base } });
  // Segunda janela na mesma parede (1,30 m à esquerda): só para provar que a variante de vidro é emitida uma vez.
  for (let k = 1; k < janelas; k++) {
    s.exec({ type: 'addOpening', opening: { id: `janela_${k + 1}`, kind: 'window', typeId: 'ot_janela_fx', hostId: 'w_janela', offset: 2 - 1.3 * k, ...base } });
  }
  s.exec({ type: 'addStair', stair: makeStair({ id: 'escada', typeId: 'stt_cobertura', levelId: 'lv_0', components: [RUN], openingMode: 'none', mark: 'E1' }) });
  return s.project;
}

/** Contrato da cena do projeto, montada pelo mesmo caminho do app (caixas instanciadas). */
function contrato(instanciar = true, vidro: 'smoke' | 'bronze' | 'green' | null = null, estilo: VisualStyle = 'realistic', janelas = 1): ReturnType<typeof buildSceneContent> {
  const p0 = projeto(vidro, janelas);
  const p: Project = { ...p0, view3d: { ...view3dOf(p0), style: estilo, edges: false } };
  const cena = new ModelScene({ instanciar });
  cena.update(
    p,
    p.levels.map((l) => resolveLevel(p, l.id)),
    { edges: false, shadows: false, dark: false },
  );
  return buildSceneContent(p, cena.scene, { catalogo, base: 'app://texturas' });
}

const idsDosGrupos = (c: ReturnType<typeof buildSceneContent>, id: string): string[] => {
  const e = c.entities.find((x) => x.id === id);
  expect(e?.mesh, `${id} sem malha`).toBeTruthy();
  return [...new Set((e!.mesh!.groups ?? []).map((g) => g.materialId ?? 'null'))].sort();
};

const materialDoGrupo = (c: ReturnType<typeof buildSceneContent>, entidade: string, materialId: string) => {
  const e = c.entities.find((x) => x.id === entidade)!;
  const g = e.mesh!.groups.find((x) => x.materialId === materialId);
  expect(g, `grupo ${materialId} da entidade ${entidade}`).toBeDefined();
  const m = c.materials.find((x) => x.id === materialId);
  expect(m, `material ${materialId} no contrato`).toBeDefined();
  return { grupo: g!, material: m! };
};

describe('W9c — portas, janelas e escadas chegam ao contrato com geometria e material por grupo', () => {
  it('porta: folha (#a0522d), batente (#6b4a2f, com textura) e maçaneta (#7b8189) em grupos distintos, com geometria real', () => {
    const c = contrato();
    const e = c.entities.find((x) => x.id === 'porta')!;
    expect(e.mesh).not.toBeNull();
    expect(e.mesh!.vertexCount).toBeGreaterThan(100); // batente em L, folha, ferragens e dobradiças: não é a caixa de picking
    expect(e.mesh!.indexCount).toBe(e.mesh!.groups.reduce((s, g) => s + g.count, 0));
    expect(e.mesh!.hash).toMatch(/^blake3:[0-9a-f]{64}$/);
    expect(idsDosGrupos(c, 'porta')).toEqual(['mat_aco', 'mat_batente', 'mat_folha']);
    expect(materialDoGrupo(c, 'porta', 'mat_folha').material.color).toBe('#a0522d');
    expect(materialDoGrupo(c, 'porta', 'mat_batente').material.color).toBe('#6b4a2f');
    expect(materialDoGrupo(c, 'porta', 'mat_aco').material.color).toBe('#7b8189');
    // Maçaneta é ferragem (metal): o grupo dela tem triângulos de verdade.
    expect(materialDoGrupo(c, 'porta', 'mat_aco').grupo.count).toBeGreaterThan(0);
  });

  it('janela: caixilho (#d4d4d4), folha (#9aa7b0) e vidro (#88ccdd) com opacidade 0,3 em grupos próprios', () => {
    const c = contrato();
    const e = c.entities.find((x) => x.id === 'janela')!;
    expect(e.mesh).not.toBeNull();
    expect(e.mesh!.vertexCount).toBeGreaterThan(100);
    expect(idsDosGrupos(c, 'janela')).toEqual(['mat_aco', 'mat_caixilho', 'mat_folha_janela', 'mat_vidro_azul']);
    expect(materialDoGrupo(c, 'janela', 'mat_caixilho').material.color).toBe('#d4d4d4');
    expect(materialDoGrupo(c, 'janela', 'mat_folha_janela').material.color).toBe('#9aa7b0');
    const vidro = materialDoGrupo(c, 'janela', 'mat_vidro_azul');
    expect(vidro.material.color).toBe('#88ccdd');
    expect(vidro.material.opacity).toBe(0.3);
    expect(vidro.grupo.count).toBeGreaterThan(0);
  });

  it('escada: estrutura (#8a8f94), piso (#b06a4a) e espelho (#c0c0c0) com geometria real e grupo por material', () => {
    const c = contrato();
    const e = c.entities.find((x) => x.id === 'escada')!;
    expect(e.mesh).not.toBeNull();
    expect(e.mesh!.vertexCount).toBeGreaterThan(100);
    expect(e.mesh!.indexCount).toBe(e.mesh!.groups.reduce((s, g) => s + g.count, 0));
    expect(idsDosGrupos(c, 'escada')).toEqual(['mat_degrau', 'mat_escada', 'mat_espelho_escada']);
    expect(materialDoGrupo(c, 'escada', 'mat_escada').material.color).toBe('#8a8f94');
    expect(materialDoGrupo(c, 'escada', 'mat_degrau').material.color).toBe('#b06a4a');
    expect(materialDoGrupo(c, 'escada', 'mat_espelho_escada').material.color).toBe('#c0c0c0');
  });

  it('textura do catálogo chega no material do grupo (batente, caixilho e escada), por mapeamento planar do contrato', () => {
    const c = contrato();
    for (const [entidade, materialId] of [
      ['porta', 'mat_batente'],
      ['janela', 'mat_caixilho'],
      ['escada', 'mat_escada'],
    ] as const) {
      const { material: m, grupo } = materialDoGrupo(c, entidade, materialId);
      expect(m.textures).toEqual([{ slot: 'color', textureId: 'Cobertura:color' }]);
      expect(m.textureMapping).toEqual({ scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
      expect(m.uvSource).toBeUndefined(); // superfícies do projeto: planar em metros, não UV da malha
      expect(grupo.count).toBeGreaterThan(0);
    }
    expect(c.textures.filter((t) => t.id === 'Cobertura:color')).toHaveLength(1);
    expect(c.textures.find((t) => t.id === 'Cobertura:color')!.uri).toBe('app://texturas/textures/Cobertura/Color.jpg');
  });

  it('todos os materiais usados por grupos existem no contrato (nenhum grupo cai em material ausente)', () => {
    const c = contrato();
    const ids = new Set(c.materials.map((m) => m.id));
    for (const id of ['porta', 'janela', 'escada']) {
      for (const g of c.entities.find((x) => x.id === id)!.mesh!.groups) expect(ids.has(g.materialId!)).toBe(true);
    }
  });

  it('caminho de referência (instanciar:false) e wireframe também levam o material por grupo', () => {
    for (const c of [contrato(false), contrato(true, null, 'wireframe')]) {
      expect(idsDosGrupos(c, 'porta')).toEqual(['mat_aco', 'mat_batente', 'mat_folha']);
      expect(idsDosGrupos(c, 'janela')).toEqual(['mat_aco', 'mat_caixilho', 'mat_folha_janela', 'mat_vidro_azul']);
      expect(idsDosGrupos(c, 'escada')).toEqual(['mat_degrau', 'mat_escada', 'mat_espelho_escada']);
    }
  });

  it('janela com vidro fumê usa a variante mat_vidro_azul#smoke, com #5f6368 e opacidade 0,55', () => {
    const c = contrato(true, 'smoke');
    expect(idsDosGrupos(c, 'janela')).toEqual(['mat_aco', 'mat_caixilho', 'mat_folha_janela', 'mat_vidro_azul#smoke']);
    const v = materialDoGrupo(c, 'janela', 'mat_vidro_azul#smoke');
    expect(v.material.name).toBe('Vidro azul');
    expect(v.material.color).toBe('#5f6368');
    expect(v.material.opacity).toBe(0.55);
    expect(v.material.gloss).toBe(0.675); // 0,75 × 0,9 (W9r): o tipo não traz gloss, herda o do material base
    expect(v.grupo.count).toBeGreaterThan(0);
    // O material base continua no contrato, com a cor do projeto.
    expect(c.materials.find((m) => m.id === 'mat_vidro_azul')!.color).toBe('#88ccdd');
  });

  it('janela com vidro bronze (#a0724a, 0,5) e verde (#7fbf9a, 0,4) leva a cor e a opacidade literais do tipo', () => {
    const bronze = materialDoGrupo(contrato(true, 'bronze'), 'janela', 'mat_vidro_azul#bronze').material;
    expect(bronze.color).toBe('#a0724a');
    expect(bronze.opacity).toBe(0.5);
    const verde = materialDoGrupo(contrato(true, 'green'), 'janela', 'mat_vidro_azul#green').material;
    expect(verde.color).toBe('#7fbf9a');
    expect(verde.opacity).toBe(0.4);
  });

  it('duas janelas fumê usam UM só material de variante; vidro sem tipo continua no material base', () => {
    const c = contrato(true, 'smoke', 'realistic', 2);
    expect(c.materials.filter((m) => m.id.includes('#'))).toHaveLength(1);
    expect(c.materials.filter((m) => m.id === 'mat_vidro_azul#smoke')).toHaveLength(1);
    for (const id of ['janela', 'janela_2']) expect(idsDosGrupos(c, id)).toContain('mat_vidro_azul#smoke');
    const comum = contrato();
    expect(idsDosGrupos(comum, 'janela')).toContain('mat_vidro_azul');
    expect(comum.materials.some((m) => m.id.includes('#'))).toBe(false);
  });
});
