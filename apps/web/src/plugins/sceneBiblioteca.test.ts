/**
 * W9e — a BIBLIOTECA de famílias (móveis prontos) chega ao contrato de cena com geometria, cor por peça e um grupo por
 * material. O projeto é montado como o app faz (`carregarNoProjeto` da família + instância `component`), passa por
 * `migrateProject` e pela `ModelScene` de verdade; o contrato sai de `buildSceneContent`. Valores esperados são literais
 * do repositório (cores/gloss do catálogo de acabamentos) ou calculados à mão a partir dos parâmetros da família.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { montarCatalogo } from '@hestia/io';
import { ModelScene, MATERIAIS_DE_COMPONENTE } from '@hestia/render';
import {
  BIBLIOTECA_BASE,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  migrateProject,
  type Component,
  type Material,
  type Project,
} from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { buildSceneContent, extractElementMeshes, materialDaCena } from './sceneExport.ts';
import { carregarNoProjeto } from '../ui/familia/carregarNoProjeto.ts';

// premissa atualizada: liberado pelo dono 11/12
const CATEGORIAS = ['marcenaria', 'mobiliario', 'decoracao', 'loucas', 'equipamento', 'generico', 'luminaria'] as const;

/** Uma família representativa de cada categoria da biblioteca (ids reais de `BIBLIOTECA_BASE`). */
const REPRESENTANTES = [
  { familiaId: 'fam_armario_baixo', categoria: 'marcenaria', grupos: ['comp_corpo', 'comp_fundo', 'comp_porta', 'comp_rodape', 'comp_tampo'] },
  { familiaId: 'fam_comoda', categoria: 'mobiliario', grupos: ['comp_aluminio', 'comp_corpo', 'comp_fundo', 'comp_porta', 'comp_rodape', 'comp_tampo'] },
  { familiaId: 'fam_cuba_inox', categoria: 'loucas', grupos: ['comp_cromado', 'comp_inox_escovado', 'comp_preto_fosco'] },
  { familiaId: 'fam_geladeira', categoria: 'equipamento', grupos: ['comp_aco_galv', 'comp_aco_preto_fosco', 'comp_branco', 'comp_inox_escovado', 'comp_preto_fosco', 'comp_pvc_branco', 'comp_pvc_cinza'] },
  { familiaId: 'fam_modulo_branco', categoria: 'generico', grupos: ['comp_corpo', 'comp_fundo'] },
  { familiaId: 'fam_luz_spot_embutir', categoria: 'luminaria', grupos: ['comp_aluminio', 'comp_vidro_incolor~lum_ffb96e_18.00'] },
] as const;

interface Instancia {
  id: string;
  familiaId: string;
  x: number;
  y?: number;
  rotation?: number;
  mirrored?: boolean;
  values?: Component['values'];
}

/** Projeto pelo caminho do app: `carregarNoProjeto` (valida e grava a família + dependências) e `addComponent`, como em
 * `inserirBloco.ts`/`carregarNoProjeto.ts`; salvo e relido por `migrateProject`. */
function projeto(instancias: readonly Instancia[], materiais: readonly Material[] = []): Project {
  const s = new ProjectStore(createEmptyProject('biblioteca'));
  for (const m of materiais) s.exec({ type: 'upsertMaterial', material: structuredClone(m) });
  for (const inst of instancias) {
    const f = familiaDaBiblioteca(inst.familiaId);
    expect(f, `família ${inst.familiaId} na biblioteca`).toBeDefined();
    const r = carregarNoProjeto(s, f!);
    expect(r.ok, r.ok ? '' : r.erro).toBe(true);
  }
  instancias.forEach((inst) => {
    s.exec({
      type: 'addComponent',
      component: {
        id: inst.id,
        kind: 'component',
        familyId: inst.familiaId,
        typeId: null,
        levelId: 'lv_0',
        x: inst.x,
        y: inst.y ?? 1,
        z: 0,
        rotation: inst.rotation ?? 0,
        mirrored: inst.mirrored ?? false,
        ...(inst.values ? { values: inst.values } : {}),
        mark: inst.id,
      },
    });
  });
  return migrateProject(JSON.parse(JSON.stringify(s.project)));
}

function cenaDe(p: Project, instanciar = true): ModelScene {
  const cena = new ModelScene({ instanciar });
  cena.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
  return cena;
}

const contratoDe = (p: Project, instanciar = true): SceneContent => buildSceneContent(p, cenaDe(p, instanciar).scene);
const entidade = (c: SceneContent, id: string) => {
  const e = c.entities.find((x) => x.id === id);
  expect(e?.mesh, `entidade ${id} com geometria`).toBeTruthy();
  return e!;
};
const material = (c: SceneContent, id: string) => {
  const m = c.materials.find((x) => x.id === id);
  expect(m, `material ${id} no contrato`).toBeDefined();
  return m!;
};

/** Volume com sinal da malha no mundo (soma dos tetraedros com a origem). Winding para fora ⇒ positivo. */
function volume(m: { positions: number[]; indices: number[] }): number {
  const P = (i: number) => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!] as const;
  let v = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = P(m.indices[t]!);
    const b = P(m.indices[t + 1]!);
    const c = P(m.indices[t + 2]!);
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
}

describe('W9e — biblioteca no render: enumeração das famílias', () => {
  it('toda família de BIBLIOTECA_BASE é encontrada por familiaDaBiblioteca e cobre as sete categorias', () => {
    const ids = BIBLIOTECA_BASE.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length); // sem id repetido
    for (const f of BIBLIOTECA_BASE) {
      expect(familiaDaBiblioteca(f.id)).toBe(f);
      expect(CATEGORIAS).toContain(f.categoria);
    }
    for (const c of CATEGORIAS) expect(BIBLIOTECA_BASE.some((f) => f.categoria === c), `categoria ${c}`).toBe(true);
    for (const r of REPRESENTANTES) expect(familiaDaBiblioteca(r.familiaId)!.categoria).toBe(r.categoria);
  });
});

describe('W9e — uma família de cada categoria chega com geometria e material por grupo', () => {
  const p = projeto(REPRESENTANTES.map((r, i) => ({ id: `e${i}`, familiaId: r.familiaId, x: i * 2 })));
  const c = contratoDe(p);

  it('cada categoria vira uma entidade com geometria real e um grupo por material, todos no contrato', () => {
    for (const [i, r] of REPRESENTANTES.entries()) {
      const e = entidade(c, `e${i}`);
      expect(e.kind).toBe('component');
      const m = e.mesh!;
      // Componentes são desenhados com um vértice por triângulo (sombreamento chapado): sem vértice sobrando nem malha dobrada.
      expect(m.vertexCount).toBe(m.indexCount);
      expect(m.indexCount).toBe(m.groups.reduce((s, g) => s + g.count, 0));
      expect(m.indexCount).toBeGreaterThan(100);
      expect(m.groups.map((g) => g.materialId)).toEqual([...r.grupos]);
      for (const g of m.groups) expect(c.materials.some((x) => x.id === g.materialId), `${r.familiaId} → ${g.materialId}`).toBe(true);
    }
  });

  it('todo grupo de toda entidade referencia um materialId que existe em SceneContent.materials', () => {
    const ids = new Set(c.materials.map((m) => m.id));
    let grupos = 0;
    for (const e of c.entities) {
      for (const g of e.mesh?.groups ?? []) {
        grupos++;
        expect(g.materialId, `${e.id} com materialId`).not.toBeNull();
        expect(ids.has(g.materialId!), `${e.id} → ${g.materialId}`).toBe(true);
      }
    }
    // 5 + 6 + 3 + 7 + 2 + 2 grupos (cuba inox estampada: inox, crivos cromados e corpo escuro da válvula; geladeira com junta, grelha e puxador) dos representantes (nada a mais: sem móveis importados no projeto).
    expect(grupos).toBe(25);
  });

  it('família/peça ⇒ cor literal no material do grupo (armário baixo, uma cor por papel)', () => {
    const ab = contratoDe(projeto([{ id: 'ab', familiaId: 'fam_armario_baixo', x: 0 }]));
    const e = entidade(ab, 'ab');
    // Ordem dos grupos = ordem dos lotes (ids ordenados por `buildComponentSolids`).
    const esperado = [
      ['comp_corpo', '#c9a176', 0.38],
      ['comp_fundo', '#c2b59f', 0.28],
      ['comp_porta', '#ede7dc', 0.62],
      ['comp_rodape', '#3c4046', 0.5],
      ['comp_tampo', '#e9e5dc', 0.76],
    ] as const;
    expect(e.mesh!.groups.map((g) => g.materialId)).toEqual(esperado.map(([id]) => id));
    for (const [id, color, gloss] of esperado) {
      expect(material(ab, id)).toMatchObject({ id, color, gloss, opacity: 1 });
    }
  });

  it('as cores literais de cada peça/acabamento saem no material do grupo', () => {
    // Acabamentos do catálogo (ACABAMENTOS_MOVEIS) e bases por papel (MATERIAIS_DE_COMPONENTE).
    const cores: Record<string, { color: string; gloss: number; opacity: number }> = {
      comp_corpo: { color: '#c9a176', gloss: 0.38, opacity: 1 },
      comp_fundo: { color: '#c2b59f', gloss: 0.28, opacity: 1 },
      comp_porta: { color: '#ede7dc', gloss: 0.62, opacity: 1 },
      comp_rodape: { color: '#3c4046', gloss: 0.5, opacity: 1 },
      comp_tampo: { color: '#e9e5dc', gloss: 0.76, opacity: 1 },
      comp_aluminio: { color: '#b9bec4', gloss: 0.72, opacity: 1 },
      comp_branco: { color: '#f4f4f1', gloss: 0.64, opacity: 1 },
      // plástico preto dos pés da geladeira (rugosidade 0.81 ⇒ 1 - 0.81 em ponto flutuante binário)
      comp_preto_fosco: { color: '#2b2e33', gloss: 1 - 0.81, opacity: 1 },
    };
    for (const [id, esperado] of Object.entries(cores)) {
      const m = material(c, id);
      expect({ color: m.color, gloss: m.gloss, opacity: m.opacity }).toEqual(esperado);
    }
  });

  it('acabamento escolhido na instância (acabCorpo) troca a cor do grupo, sem duplicar material', () => {
    const pc = projeto([{ id: 'tn', familiaId: 'fam_modulo_branco', x: 0, values: { acabCorpo: 'comp_nogueira' } }]);
    const cc = contratoDe(pc);
    const m = entidade(cc, 'tn').mesh!;
    expect(m.groups.map((g) => g.materialId)).toEqual(['comp_fundo', 'comp_nogueira']);
    // comp_nogueira tem rugosidade 0.56 ⇒ 1 - 0.56 = 0.43999999999999995 em ponto flutuante binário
    expect(material(cc, 'comp_nogueira')).toMatchObject({ color: '#5c3c28', opacity: 1 });
    expect(material(cc, 'comp_nogueira').gloss).toBeCloseTo(0.44, 6);
    expect(cc.materials.filter((x) => x.id === 'comp_nogueira')).toHaveLength(1);
  });

  it('caminho de referência (instanciar:false) entrega os mesmos grupos por material da biblioteca', () => {
    const cr = contratoDe(p, false);
    for (const [i, r] of REPRESENTANTES.entries()) expect(entidade(cr, `e${i}`).mesh!.groups.map((g) => g.materialId)).toEqual([...r.grupos]);
  });
});

describe('W9e — instâncias, espelho e geometria', () => {
  const p = projeto([
    { id: 'n', familiaId: 'fam_modulo_branco', x: 0 },
    { id: 'm', familiaId: 'fam_modulo_branco', x: 2, mirrored: true },
    { id: 'r', familiaId: 'fam_modulo_branco', x: 4, rotation: Math.PI / 2 },
  ]);
  const c = contratoDe(p);

  it('duas ou três instâncias da mesma família usam UM material por id', () => {
    for (const id of ['comp_corpo', 'comp_fundo']) expect(c.materials.filter((m) => m.id === id)).toHaveLength(1);
    for (const id of ['n', 'm', 'r']) expect(entidade(c, id).mesh!.groups.map((g) => g.materialId)).toEqual(['comp_corpo', 'comp_fundo']);
  });

  it('transform é a identidade (geometria já no mundo) e o winding é positivo também espelhado/girado', () => {
    // Volume à mão (M600: L 0,6 × A 0,6 × P 0,4, chapa 18 mm): 2 laterais 0,4×0,6×0,018 + 2 bases (0,564×0,4×0,018)
    // + fundo 0,564×0,564×0,018 = 0,022487328 m³.
    const VOLUME = 0.022487328;
    for (const id of ['n', 'm', 'r']) {
      const e = entidade(c, id);
      expect(e.transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      expect(volume(e.mesh!)).toBeCloseTo(VOLUME, 6);
      // Sem malha dobrada pela duplicação de lotes: 5 chapas × 12 triângulos × 3 índices.
      expect(e.mesh!.indexCount).toBe(180);
    }
    const caixa = (id: string) => {
      const ps = entidade(c, id).mesh!.positions;
      const xs = ps.filter((_, i) => i % 3 === 0);
      const ys = ps.filter((_, i) => i % 3 === 1);
      return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    };
    expect(caixa('n').map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0.6, 1, 1.4]);
    // Espelhado em X em torno de x = 2: o mesmo intervalo de largura, do outro lado.
    expect(caixa('m').map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1.4, 2, 1, 1.4]);
    // Girado 90°: largura e profundidade trocam (x 0,4 e y 0,6).
    expect(caixa('r').map((v) => Math.round(v * 1e6) / 1e6)).toEqual([3.6, 4, 1, 1.6]);
  });

  it('o conteúdo é determinístico (3 montagens, mesmos materiais e hashes)', () => {
    const hashes = (cc: SceneContent) => cc.entities.map((e) => [e.id, e.mesh?.hash]);
    const a = contratoDe(p);
    expect(hashes(a)).toEqual(hashes(c));
    expect(hashes(contratoDe(p))).toEqual(hashes(c));
    expect(JSON.stringify(a.materials)).toBe(JSON.stringify(c.materials));
  });
});

describe('W9e — acabamento com textura e material desconhecido', () => {
  const catalogo = montarCatalogo([{ key: 'textures/Cobertura/Color.jpg', size: 1, etag: 'c1' }]);
  const textura = { imagemId: 'catalogo:Cobertura', escalaMetros: 0.5, rotacao: 0, deslocamento: [0, 0] as [number, number], repetir: true };

  it('material de componente com textura de catálogo usa o mesmo mapeamento planar em metros do projeto', () => {
    const m: Material = { id: 'comp_madeira_teste', name: 'Madeira de teste', color: '#abcdef', hatch: 'solid', gloss: 0.3, opacity: 1, cost: 0, unit: 'm2', aparencia: { textura } };
    const cena = materialDaCena(m, { catalogo, base: 'app://texturas' });
    expect(cena.material).toEqual({
      id: 'comp_madeira_teste',
      name: 'Madeira de teste',
      color: '#abcdef',
      gloss: 0.225,
      opacity: 1,
      textures: [{ slot: 'color', textureId: 'Cobertura:color' }],
      textureMapping: { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    });
    expect(cena.material.uvSource).toBeUndefined(); // superfície: planar em metros, não UV da malha
    expect(cena.texturas).toEqual([{ id: 'Cobertura:color', colorSpace: 'srgb', mime: 'image/jpeg', hash: 'c1', uri: 'app://texturas/textures/Cobertura/Color.jpg' }]);
  });

  it('textura do material do projeto chega ao grupo do componente no buildSceneContent (mesmo id do acabamento)', () => {
    // O 3D prefere o material do projeto quando o id coincide com o do acabamento (`materialNoProjeto`); o contrato segue
    // a mesma precedência. O grupo continua sendo `comp_corpo`; só o `SceneMaterial` dele ganha a textura de catálogo.
    const corpo: Material = { id: 'comp_corpo', name: 'Corpo de carvalho', color: '#c9a176', hatch: 'solid', gloss: 0.25, opacity: 1, cost: 0, unit: 'm2', aparencia: { textura } };
    const pc = projeto([{ id: 'ab', familiaId: 'fam_armario_baixo', x: 0 }], [corpo]);
    const cc = buildSceneContent(pc, cenaDe(pc).scene, { catalogo, base: 'app://texturas' });
    expect(entidade(cc, 'ab').mesh!.groups.map((g) => g.materialId)).toEqual(['comp_corpo', 'comp_fundo', 'comp_porta', 'comp_rodape', 'comp_tampo']);
    const m = material(cc, 'comp_corpo');
    expect(m.color).toBe('#c9a176');
    expect(m.textures).toEqual([{ slot: 'color', textureId: 'Cobertura:color' }]);
    expect(m.textureMapping).toEqual({ scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
    expect(m.uvSource).toBeUndefined();
    expect(cc.materials.filter((x) => x.id === 'comp_corpo')).toHaveLength(1);
    expect(cc.textures.filter((t) => t.id === 'Cobertura:color')).toHaveLength(1);
    // B3.6: o outro acabamento do mesmo móvel não tem catálogo; ele usa a receita procedural do 3D, planar em metros.
    const fundo = material(cc, 'comp_fundo');
    expect(fundo.textures).toEqual([{ slot: 'color', textureId: expect.stringMatching(/^proc-[0-9a-f]{16}$/) }]);
    expect(fundo.textureMapping).toEqual({ scaleMeters: 1 / 1.35, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
    expect(cc.textures.find((t) => t.id === fundo.textures![0]!.textureId)).toMatchObject({ hash: 'proc:comp_fundo@1', colorSpace: 'srgb', mime: 'image/png' });
  });

  it('material de componente com aparencia.metal mantém o metal e a rugosidade que o 3D usa (W9j)', () => {
    // O projeto pode substituir o material de um papel da biblioteca (`materialNoProjeto`): a aparência do material
    // do projeto é a mesma que o `MeshStandardMaterial` do 3D recebe (roughness = 0,35, metalness = 0,72), e o
    // contrato guarda o complemento da rugosidade (gloss = 1 − 0,35 = 0,65).
    const corpo: Material = { id: 'comp_corpo', name: 'Corpo de aço', color: '#b9bec4', hatch: 'solid', gloss: 0.25, opacity: 1, cost: 0, unit: 'm2', aparencia: { metal: 0.72, rugosidade: 0.35 } };
    const pc = projeto([{ id: 'ab', familiaId: 'fam_armario_baixo', x: 0 }], [corpo]);
    const cc = contratoDe(pc);
    const m = material(cc, 'comp_corpo');
    expect(m).toMatchObject({ color: '#b9bec4', gloss: 0.65, metalness: 0.72, opacity: 1 });
    // Os outros papéis, sem aparência, continuam exatamente com o material da biblioteca (sem chave metalness).
    const fundo = material(cc, 'comp_fundo');
    expect(fundo).toMatchObject({ color: '#c2b59f', gloss: 0.28, opacity: 1 });
    expect('metalness' in fundo).toBe(false);
  });

  it('id de material desconhecido cai no material base, sem lançar', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2]);
    const malha = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    malha.userData = { ranges: [{ id: 'e1', start: 0, count: 3 }], materialId: 'comp_nao_existe' };
    const raiz = new THREE.Group();
    raiz.add(malha);
    const out = extractElementMeshes(raiz, () => 'mat_base', new Set([...Object.keys(MATERIAIS_DE_COMPONENTE), 'mat_base']));
    expect(out.get('e1')!.groups).toEqual([{ start: 0, count: 3, materialId: 'mat_base' }]);
  });
});

describe('luminária acesa: o difusor emissivo herda a textura e ela existe na cena', () => {
  it('toda textura citada por um material está em `textures` (senão o sidecar recusa a cena e o 1º quadro não chega)', () => {
    const p = projeto([{ id: 'lum1', familiaId: 'fam_luz_spot_embutir', x: 1 }]);
    const c = contratoDe(p);
    const difusor = c.materials.find((m) => m.id.startsWith('comp_vidro_incolor~lum_'));
    expect(difusor, 'material do difusor emissivo').toBeDefined();
    const ids = new Set(c.textures.map((t) => t.id));
    const penduradas = c.materials.flatMap((m) => (m.textures ?? []).filter((t) => !ids.has(t.textureId)).map((t) => `${m.id} -> ${t.textureId}`));
    expect(penduradas).toEqual([]);
  });
});
