import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { resolveLevel } from '@hestia/engine';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeWall,
  pesoAcoKgPorMetro,
  type ArmaduraBarra,
  type ArmaduraDef,
  type Project,
} from '@hestia/model';
import {
  CamadaArmaduras,
  COR_LONGITUDINAL_PILAR,
  CORES_PAPEL_ARMADURA,
  MAX_BARRAS_ARMADURA,
  MAX_SEGMENTOS_SOLIDOS,
  OPACIDADE_MODELO_ARMADURAS,
  ORDEM_ARMADURAS,
  PAPEIS_ARMADURA,
  coletarArmadurasDoProjeto,
  converterBarrasEmSegmentos,
  corDoPapelArmadura,
  raioArmaduraM,
  type DadosArmadurasProjeto,
} from './armaduraOverlay.ts';
import { ModelScene } from './scene3d.ts';

function projetoComPilarArmado(): Project {
  const p = createEmptyProject('Armadura');
  const armadura: ArmaduraDef[] = [
    { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
    { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
  ];
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura };
  p.elements.c1 = {
    ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }),
    order: 1,
  };
  return p;
}

function projetoComPilarEVigaArmados(): Project {
  const p = projetoComPilarArmado();
  p.beamTypes!['bt_conc_15x40'] = {
    ...p.beamTypes!['bt_conc_15x40']!,
    armadura: [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
      { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
    ],
  };
  p.elements.b1 = {
    ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3 }),
    order: 2,
  };
  return p;
}

function barra(
  id: string,
  papel: ArmaduraBarra['papel'],
  pontos: [number, number, number][],
  bitolaMm = 10,
): ArmaduraBarra {
  const comprimentoM = pontos.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pontos[i]![0], p[1] - pontos[i]![1], p[2] - pontos[i]![2]), 0);
  return {
    id,
    papel,
    bitolaMm,
    material: 'CA-50',
    pontos,
    comprimentoM,
    pesoKg: comprimentoM * pesoAcoKgPorMetro(bitolaMm),
  };
}

function dadosDe(barras: ArmaduraBarra[]): DadosArmadurasProjeto {
  return {
    barras,
    totalBarras: barras.length,
    totalPesoKg: barras.reduce((s, b) => s + b.pesoKg, 0),
    porPapel: {},
    porBitola: {},
    truncado: false,
  };
}

function casaComParede(): Project {
  const p = createEmptyProject('Casa');
  p.elements.w1 = {
    ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }),
    order: 1,
  };
  return p;
}

describe('coleta de armaduras do projeto', () => {
  it('gera as barras do pilar com armadura e agrega peso/bitola/papel', () => {
    const p = projetoComPilarArmado();
    const dados = coletarArmadurasDoProjeto(p);
    expect(dados.truncado).toBe(false);
    expect(dados.barras).toHaveLength(20);
    expect(dados.totalBarras).toBe(20);
    expect(dados.totalPesoKg).toBeCloseTo(dados.barras.reduce((s, b) => s + b.pesoKg, 0), 9);
    expect(dados.porPapel.longitudinal?.barras).toBe(4);
    expect(dados.porPapel.estribo?.barras).toBe(16);
    expect(dados.porBitola['12.5']?.barras).toBe(4);
    expect(dados.porBitola['8']?.barras).toBe(16);
  });

  it('ignora elementos sem armadura e tipos não estruturais, e nunca lança', () => {
    const p = casaComParede();
    expect(coletarArmadurasDoProjeto(p).barras).toHaveLength(0);
    // Parede com regras mas sem `estrutural`: a geração do modelo devolve vazio.
    const wt = p.wallTypes['wt_alv14']!;
    p.wallTypes['wt_alv14'] = { ...wt, armadura: [{ papel: 'malha', direcao: 'vertical', bitolaMm: 8, espacamentoCm: 20 }] };
    expect(coletarArmadurasDoProjeto(p).barras).toHaveLength(0);
  });

  it('respeita o limite de barras e marca truncamento', () => {
    const p = projetoComPilarArmado();
    const dados = coletarArmadurasDoProjeto(p, { maxBarras: 3 });
    expect(dados.barras).toHaveLength(3);
    expect(dados.totalBarras).toBe(3);
    expect(dados.truncado).toBe(true);
    expect(MAX_BARRAS_ARMADURA).toBeGreaterThanOrEqual(20_000);
  });

  it('anexa elementoKind nas barras e separa grupos de cor: longitudinal de pilar azul vs viga vermelha', () => {
    const dados = coletarArmadurasDoProjeto(projetoComPilarEVigaArmados());
    const longPilar = dados.barras.filter((b) => b.papel === 'longitudinal' && b.elementoKind === 'column');
    const longViga = dados.barras.filter((b) => b.papel === 'longitudinal' && b.elementoKind === 'beam');
    expect(longPilar.length).toBeGreaterThan(0);
    expect(longViga.length).toBeGreaterThan(0);
    // O total por papel continua somando pilar + viga (campo compatível).
    expect(dados.porPapel.longitudinal?.barras).toBe(longPilar.length + longViga.length);
    expect(dados.porGrupoCor?.['longitudinal:column']).toMatchObject({
      papel: 'longitudinal',
      cor: COR_LONGITUDINAL_PILAR,
      barras: longPilar.length,
    });
    expect(dados.porGrupoCor?.['longitudinal:beam']).toMatchObject({
      papel: 'longitudinal',
      cor: CORES_PAPEL_ARMADURA.longitudinal,
      barras: longViga.length,
    });
    expect(dados.porGrupoCor?.['longitudinal:column']?.cor).toBe('#2563eb');
    expect(dados.porGrupoCor?.['longitudinal:beam']?.cor).toBe('#e11d48');
  });
});

describe('conversão barra → segmentos e cores por papel', () => {
  it('tem cor distinta para todos os papéis e fallback seguro', () => {
    expect(PAPEIS_ARMADURA).toHaveLength(10);
    const cores = new Set(PAPEIS_ARMADURA.map((p) => CORES_PAPEL_ARMADURA[p]));
    expect(cores.size).toBe(10);
    for (const p of PAPEIS_ARMADURA) expect(corDoPapelArmadura(p)).toMatch(/^#[0-9a-f]{6}$/);
    expect(corDoPapelArmadura('longitudinal')).toBe(CORES_PAPEL_ARMADURA.longitudinal);
  });

  it('converte polilinhas em pares de segmentos agrupados por papel', () => {
    const barras = [
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0], [1, 1, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ];
    const r = converterBarrasEmSegmentos(barras);
    expect(r.truncado).toBe(false);
    expect(r.totalSegmentos).toBe(3);
    expect(r.grupos.map((g) => g.papel)).toEqual(['longitudinal', 'estribo']);
    const long = r.grupos.find((g) => g.papel === 'longitudinal')!;
    expect(long.cor).toBe(CORES_PAPEL_ARMADURA.longitudinal);
    expect(long.segmentos).toBe(2);
    expect(long.posicoes).toEqual([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0]);
    expect(long.bitolas).toEqual([10, 10]);
    // Vértices para as esferas de junta: 3 na polilinha de 2 segmentos (sem duplicar o vértice compartilhado).
    expect(long.juntas).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0]);
    expect(long.bitolasJuntas).toEqual([10, 10, 10]);
    const estribo = r.grupos.find((g) => g.papel === 'estribo')!;
    expect(estribo.posicoes).toHaveLength(6);
    expect(estribo.juntas).toEqual([0, 0, 0, 0, 1, 0]);
    expect(r.totalJuntas).toBe(5);
  });

  it('guarda a bitola por segmento/junta e calcula o raio real em metros', () => {
    const r = converterBarrasEmSegmentos([
      barra('l12', 'longitudinal', [[0, 0, 0], [1, 0, 0]], 12.5),
      barra('l20', 'longitudinal', [[0, 0, 0], [0, 1, 0], [0, 2, 0]], 20),
    ]);
    const grupo = r.grupos.find((g) => g.papel === 'longitudinal')!;
    expect(grupo.bitolas).toEqual([12.5, 20, 20]);
    expect(grupo.bitolasJuntas).toEqual([12.5, 12.5, 20, 20, 20]);
    expect(raioArmaduraM(10)).toBeCloseTo(0.005, 12);
    expect(raioArmaduraM(12.5)).toBeCloseTo(0.00625, 12);
    expect(raioArmaduraM(20)).toBeCloseTo(0.01, 12);
    expect(raioArmaduraM(Number.NaN)).toBeCloseTo(0.005, 12);
  });

  it('ignora pontos inválidos e trunca no limite de segmentos', () => {
    const barras = [
      barra('b0', 'malha', [[0, 0, 0], [1, 0, 0], [Number.NaN, 1, 0]]),
      barra('b2', 'malha', [[0, 0, 0], [1, 0, 0], [2, 0, 0]]),
    ];
    const invalido = converterBarrasEmSegmentos(barras);
    expect(invalido.totalSegmentos).toBe(3);
    expect(invalido.grupos[0]!.cor).toBe(CORES_PAPEL_ARMADURA.malha);
    const truncado = converterBarrasEmSegmentos(barras, 2);
    expect(truncado.totalSegmentos).toBe(2);
    expect(truncado.truncado).toBe(true);
    expect(truncado.grupos[0]!.posicoes).toHaveLength(12);
  });
});

describe('CamadaArmaduras (Three.js sem WebGL)', () => {
  const R = 8;
  const malhaDe = (camada: CamadaArmaduras, papel: string): THREE.Mesh =>
    camada.grupo.children.find(
      (o) => (o as THREE.Mesh).isMesh && o.userData.armaduraPapel === papel && o.userData.armaduraPrimitiva === 'tubo',
    ) as THREE.Mesh;

  const contarVertices = (m: number): number => m * R + 2 * (R + 1);
  const contarIndices = (segs: number): number => segs * R * 6 + 2 * R * 3;


  it('cria um tubo sólido contínuo por papel (sem esferas/InstancedMesh), em profundidade normal e sem picking', () => {
    const camada = new CamadaArmaduras();
    const barras = [
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ];
    camada.atualizar(dadosDe(barras));
    // Um mesh de tubo por papel; nenhuma esfera de junta e nenhum InstancedMesh.
    expect(camada.quantidadeObjetos).toBe(2);
    expect(camada.totalBarras).toBe(2);
    expect(camada.totalSegmentos).toBe(2);
    expect(camada.totalJuntas).toBe(0);
    expect(camada.segmentosInstanciados).toBe(2);
    expect(camada.juntasInstanciadas).toBe(0);
    expect(camada.modo).toBe('sobrepor');
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.grupo.userData).toMatchObject({ armaduraOverlay: true, semPick: true });
    expect(MAX_SEGMENTOS_SOLIDOS).toBeGreaterThan(0);

    for (const o of camada.grupo.children as THREE.Mesh[]) {
      expect(o).toBeInstanceOf(THREE.Mesh);
      expect(o).not.toBeInstanceOf(THREE.InstancedMesh);
      expect(o.name).toMatch(/^armadura:(longitudinal|estribo):tubos$/);
      expect(o.renderOrder).toBe(ORDEM_ARMADURAS);
      expect(o.frustumCulled).toBe(false);
      expect(o.matrixAutoUpdate).toBe(false);
      expect(o.userData).toMatchObject({ armaduraOverlay: true, semPick: true, armaduraPrimitiva: 'tubo' });
      expect(o.children).toHaveLength(0);
    }

    const longitudinal = malhaDe(camada, 'longitudinal');
    const mat = longitudinal.material as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.color.getHexString()).toBe(CORES_PAPEL_ARMADURA.longitudinal.slice(1));
    expect(mat.transparent).toBe(false);
    expect(mat.opacity).toBe(1);
    expect(mat.roughness).toBeGreaterThan(0);
    expect(mat.metalness).toBeGreaterThan(0);
    // Profundidade normal também em `sobrepor`: o estribo atrás do longitudinal não vaza através dele.
    expect(mat.depthTest).toBe(true);
    expect(mat.depthWrite).toBe(true);

    const geo = longitudinal.geometry as THREE.BufferGeometry;
    expect(geo).toBeInstanceOf(THREE.BufferGeometry);
    expect(geo.getAttribute('position').count).toBe(contarVertices(2));
    expect(geo.getAttribute('normal').count).toBe(contarVertices(2));
    expect(geo.index!.count).toBe(contarIndices(1));
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
    const raio = 10 / 2000;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect(bb.min.x).toBeCloseTo(0, 6);
    expect(bb.max.x).toBeCloseTo(1, 6);
    expect(bb.max.y).toBeCloseTo(raio, 5);
    expect(bb.min.y).toBeCloseTo(-raio, 5);
    expect(bb.max.z).toBeCloseTo(raio, 5);
    expect(bb.min.z).toBeCloseTo(-raio, 5);

    const estribo = malhaDe(camada, 'estribo');
    expect(estribo.material).not.toBe(mat);
    expect((estribo.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(CORES_PAPEL_ARMADURA.estribo.slice(1));

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    for (const c of camada.grupo.children as THREE.Mesh[]) {
      expect(c.userData.semPick).toBe(true);
      geos.add(c.geometry as THREE.BufferGeometry);
      mats.add(c.material as THREE.Material);
    }
    expect(geos.size).toBe(2);
    expect(mats.size).toBe(2);
    const spies = [...[...geos].map((g) => vi.spyOn(g, 'dispose')), ...[...mats].map((m) => vi.spyOn(m, 'dispose'))];
    camada.limpar();
    expect(camada.grupo.children).toHaveLength(0);
    for (const sp of spies) expect(sp).toHaveBeenCalled();
    expect(camada.quantidadeObjetos).toBe(0);
    expect(camada.totalSegmentos).toBe(0);
    expect(camada.totalJuntas).toBe(0);
    expect(camada.modo).toBe('off');

    camada.atualizar(dadosDe(barras));
    expect(camada.grupo.children.length).toBeGreaterThan(0);
    camada.dispose();
    expect(camada.grupo.children).toHaveLength(0);
    expect(camada.grupo.parent).toBeNull();
  });

  it('usa o raio real de cada bitola, funde barras do mesmo papel e mantém a curva contínua sem "bolinhas"', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(
      dadosDe([
        barra('l12', 'longitudinal', [[0, 0, 0], [1, 0, 0]], 12.5),
        barra('l20', 'longitudinal', [[0, 0, 2], [1, 0, 2], [1, 1, 2]], 20),
        barra('e8', 'estribo', [[0, 0, 0], [0, 0, 0.5]], 8),
      ]),
    );
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.quantidadeObjetos).toBe(2);
    expect(camada.totalSegmentos).toBe(4);
    expect(camada.totalJuntas).toBe(0);
    expect(camada.segmentosInstanciados).toBe(4);

    // As duas barras longitudinais (bitolas diferentes) viram um único mesh/geometria contínua.
    const cil = malhaDe(camada, 'longitudinal');
    const geo = cil.geometry as THREE.BufferGeometry;
    // l12 (2 pontos) + l20 (3 pontos): (2*R + 2*(R+1)) + (3*R + 2*(R+1)) vértices.
    expect(geo.getAttribute('position').count).toBe(contarVertices(2) + contarVertices(3));
    // l12 1 segmento + l20 2 segmentos: 3 segmentos de tubo + 4 tampas (2 por barra).
    expect(geo.index!.count).toBe(3 * R * 6 + 4 * R * 3);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    // Raio real Ø12,5 = 0,00625 m em z≈0 e Ø20 = 0,01 m em z≈2.
    expect(bb.min.z).toBeCloseTo(-12.5 / 2000, 5);
    expect(bb.max.z).toBeCloseTo(2 + 20 / 2000, 5);
    const pos = geo.getAttribute('position');
    let viuRaio12 = false;
    let viuRaio20 = false;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (Math.abs(z) < 0.1 && Math.abs(Math.abs(y) - 12.5 / 2000) < 1e-5) viuRaio12 = true;
      if (Math.abs(z - 2) < 0.1 && Math.abs(Math.abs(y) - 20 / 2000) < 1e-5) viuRaio20 = true;
    }
    expect(viuRaio12).toBe(true);
    expect(viuRaio20).toBe(true);

    const estribo = malhaDe(camada, 'estribo');
    expect((estribo.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(CORES_PAPEL_ARMADURA.estribo.slice(1));

    // Curva em L: um anel compartilhado no vértice (sem esferas e sem tampas internas).
    const curva = new CamadaArmaduras();
    curva.atualizar(dadosDe([barra('lc', 'longitudinal', [[0, 0, 0], [1, 0, 0], [1, 1, 0]], 10)]));
    const mCurva = malhaDe(curva, 'longitudinal');
    const gCurva = mCurva.geometry as THREE.BufferGeometry;
    expect(gCurva.getAttribute('position').count).toBe(contarVertices(3));
    expect(gCurva.index!.count).toBe(contarIndices(2));
    expect(mCurva.children).toHaveLength(0);
    // Nenhuma geometria do tipo SphereGeometry em lugar nenhum da camada.
    curva.grupo.traverse((o) => {
      expect((o as THREE.Mesh).geometry?.type ?? 'BufferGeometry').not.toBe('SphereGeometry');
    });
  });

  it('mantém profundidade normal nos dois modos (sobrepor e isolar); off limpa', () => {
    const camada = new CamadaArmaduras();
    const dados = dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]);

    camada.atualizar(dados, { modo: 'sobrepor' });
    expect(camada.modo).toBe('sobrepor');
    for (const o of camada.grupo.children as THREE.Mesh[]) {
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(o.renderOrder).toBe(ORDEM_ARMADURAS);
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(true);
    }

    camada.atualizar(dados, { modo: 'isolar' });
    expect(camada.modo).toBe('isolar');
    for (const o of camada.grupo.children as THREE.Mesh[]) {
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(true);
    }

    camada.atualizar(dados, { modo: 'off' });
    expect(camada.grupo.children).toHaveLength(0);
    expect(camada.modo).toBe('off');
  });

  it('trunca segmentos acima do teto e ignora segmentos degenerados', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]])]), {
      modo: 'sobrepor',
      maxSegmentos: 2,
    });
    expect(camada.truncado).toBe(true);
    expect(camada.totalSegmentos).toBe(2);
    expect(camada.segmentosInstanciados).toBe(2);
    expect(malhaDe(camada, 'longitudinal').geometry.getAttribute('position').count).toBe(contarVertices(3));
    expect(malhaDe(camada, 'longitudinal').geometry.index!.count).toBe(contarIndices(2));

    camada.atualizar(
      dadosDe([barra('degen', 'longitudinal', [[0, 0, 0], [0, 0, 0], [2, 0, 0]])]),
      { modo: 'sobrepor' },
    );
    expect(camada.truncado).toBe(false);
    expect(camada.totalSegmentos).toBe(2);
    // O segmento de comprimento zero não gera tubo: só o trecho 0→2 é desenhado.
    expect(camada.segmentosInstanciados).toBe(1);
    expect(malhaDe(camada, 'longitudinal').geometry.getAttribute('position').count).toBe(contarVertices(2));
  });

  it('separa longitudinal de pilar (azul) e de viga (vermelho) em malhas e materiais distintos', () => {
    const dados = coletarArmadurasDoProjeto(projetoComPilarEVigaArmados());
    const camada = new CamadaArmaduras();
    camada.atualizar(dados);
    const malhaPorCategoria = (categoria: string): THREE.Mesh => {
      const malha = camada.grupo.children.find(
        (o) => (o as THREE.Mesh).isMesh && o.userData.armaduraCategoria === categoria && o.userData.armaduraPrimitiva === 'tubo',
      ) as THREE.Mesh | undefined;
      expect(malha, categoria).toBeDefined();
      return malha!;
    };
    const longPilar = malhaPorCategoria('longitudinal:column');
    const longViga = malhaPorCategoria('longitudinal:beam');
    expect(longPilar.name).toBe('armadura:longitudinal:column:tubos');
    expect(longViga.name).toBe('armadura:longitudinal:beam:tubos');
    expect(longPilar.geometry).not.toBe(longViga.geometry);
    expect(longPilar.material).not.toBe(longViga.material);
    const matPilar = longPilar.material as THREE.MeshStandardMaterial;
    const matViga = longViga.material as THREE.MeshStandardMaterial;
    expect(matPilar.color.getHexString()).toBe(COR_LONGITUDINAL_PILAR.slice(1));
    expect(matPilar.color.getHexString()).toBe('2563eb');
    expect(matViga.color.getHexString()).toBe(CORES_PAPEL_ARMADURA.longitudinal.slice(1));
    expect(matViga.color.getHexString()).toBe('e11d48');
    expect(longPilar.userData.armaduraPapel).toBe('longitudinal');
    expect(longViga.userData.armaduraPapel).toBe('longitudinal');
    // Campo legado de papéis presentes continua único e ordenado (pilar e viga são ambos longitudinal + estribo).
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.gruposCor).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ categoria: 'longitudinal:column', cor: '#2563eb' }),
        expect.objectContaining({ categoria: 'longitudinal:beam', cor: '#e11d48' }),
      ]),
    );
    // Barras manuais sem tipo continuam no grupo longitudinal vermelho padrão (sem material compartilhado com o pilar).
    const manual = new CamadaArmaduras();
    manual.atualizar(dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]));
    const malhaManual = malhaDe(manual, 'longitudinal');
    expect(malhaManual.name).toBe('armadura:longitudinal:tubos');
    expect(malhaManual.userData.armaduraCategoria).toBe('longitudinal');
    expect((malhaManual.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(CORES_PAPEL_ARMADURA.longitudinal.slice(1));
  });

  it('dados nulos ou vazios limpam a camada', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]));
    expect(camada.grupo.children).toHaveLength(1);
    camada.atualizar(null);
    expect(camada.grupo.children).toHaveLength(0);
    camada.atualizar(dadosDe([]));
    expect(camada.grupo.children).toHaveLength(0);
  });
});

describe('ModelScene: armaduras, preenchimento translúcido e isolamento', () => {
  const materiaisDeMalha = (ms: ModelScene): THREE.Material[] => {
    const modelo = (ms as unknown as { model: THREE.Group }).model;
    const out = new Set<THREE.Material>();
    modelo.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
      const mat = mesh.material;
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (!m) continue;
        const anyM = m as THREE.Material & { colorWrite?: boolean; opacity?: number };
        if (anyM.colorWrite === false || typeof anyM.opacity !== 'number') continue;
        const eMalha =
          (m as THREE.MeshStandardMaterial).isMeshStandardMaterial === true ||
          (m as THREE.MeshLambertMaterial).isMeshLambertMaterial === true ||
          (m as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
        if (eMalha) out.add(m);
      }
    });
    return [...out];
  };

  const originais = (mats: readonly THREE.Material[]): Array<{ opacity: number; transparent: boolean; depthWrite: boolean }> =>
    mats.map((m) => ({ opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite }));

  it('sobrepor deixa o preenchimento do modelo translúcido mantendo estilo/arestas; isolar restaura e oculta só no render', () => {
    const p = casaComParede();
    const ms = new ModelScene({ instanciar: false });
    ms.update(p, [resolveLevel(p, 'lv_0')], { edges: false, shadows: false, dark: false });
    const antesVetores = ms.exportarVetores();
    const antesBox = ms.bounds().clone();
    const matsMalha = materiaisDeMalha(ms);
    expect(matsMalha.length).toBeGreaterThan(0);
    const antesMats = originais(matsMalha);
    // Arestas do modelo continuam no estilo padrão (não entram na translucidez).
    const modelo = (ms as unknown as { model: THREE.Group }).model;
    const arestas: THREE.LineBasicMaterial[] = [];
    modelo.traverse((o) => {
      if ((o as THREE.LineSegments).isLineSegments) arestas.push((o as THREE.LineSegments).material as THREE.LineBasicMaterial);
    });
    const antesArestas = arestas.map((m) => ({ opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite }));

    const dados = dadosDe([
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ]);
    ms.setArmaduras(dados, 'sobrepor');
    expect(ms.modoArmadurasAtual).toBe('sobrepor');
    expect(ms.scene.children).toContain(ms.camadaArmaduras.grupo);
    expect(ms.camadaArmaduras.quantidadeObjetos).toBe(2);
    for (const o of ms.camadaArmaduras.grupo.children as THREE.Mesh[]) {
      expect(o).toBeInstanceOf(THREE.Mesh);
      expect(o).not.toBeInstanceOf(THREE.InstancedMesh);
      expect(o.userData.semPick).toBe(true);
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(true);
    }
    // Preenchimentos quase transparentes, no mesmo estilo (só opacidade/transparência/depthWrite mudam).
    for (const m of matsMalha) {
      expect(m.transparent).toBe(true);
      expect(m.opacity).toBeLessThanOrEqual(OPACIDADE_MODELO_ARMADURAS + 1e-9);
      expect(m.depthWrite).toBe(false);
    }
    for (let i = 0; i < arestas.length; i++) {
      expect({ opacity: arestas[i]!.opacity, transparent: arestas[i]!.transparent, depthWrite: arestas[i]!.depthWrite }).toEqual(antesArestas[i]);
    }
    expect(ms.bounds().equals(antesBox)).toBe(true);
    expect(ms.exportarVetores().trianglePositions.length).toBe(antesVetores.trianglePositions.length);

    const niveis = (ms as unknown as { niveis3d: THREE.Group }).niveis3d;
    const grid = (ms as unknown as { grid: THREE.GridHelper }).grid;
    grid.visible = false; // visibilidade pré-existente deve voltar exatamente igual depois do render isolado

    let visivelDentroSobrepor = false;
    ms.renderizarComArmaduras(() => {
      visivelDentroSobrepor = modelo.visible;
      // Em sobrepor o modelo continua visível (translúcido) para dar o raio-X com oclusão entre barras.
      for (const m of matsMalha) expect(m.opacity).toBeLessThanOrEqual(OPACIDADE_MODELO_ARMADURAS + 1e-9);
    });
    expect(visivelDentroSobrepor).toBe(true);

    ms.setArmaduras(dados, 'isolar');
    expect(ms.modoArmadurasAtual).toBe('isolar');
    // Ao sair de sobrepor os materiais originais são restaurados exatamente.
    for (let i = 0; i < matsMalha.length; i++) {
      expect({ opacity: matsMalha[i]!.opacity, transparent: matsMalha[i]!.transparent, depthWrite: matsMalha[i]!.depthWrite }).toEqual(antesMats[i]);
    }
    for (const o of ms.camadaArmaduras.grupo.children as THREE.Mesh[]) {
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(true);
    }
    let ocultosDentro: boolean[] = [];
    ms.renderizarComArmaduras(() => {
      ocultosDentro = [modelo.visible, niveis.visible, grid.visible];
      expect(ms.camadaArmaduras.grupo.visible).toBe(true);
    });
    expect(ocultosDentro).toEqual([false, false, false]);
    expect(modelo.visible).toBe(true);
    expect(niveis.visible).toBe(true);
    expect(grid.visible).toBe(false);
    // Fora do render o modelo continua íntegro para picking/bounds/exportação.
    expect(ms.bounds().equals(antesBox)).toBe(true);
    expect(ms.exportarVetores().trianglePositions.length).toBe(antesVetores.trianglePositions.length);

    // Mesmo se o render lançar, a visibilidade anterior é restaurada.
    expect(() => ms.renderizarComArmaduras(() => { throw new Error('falha no render'); })).toThrow('falha no render');
    expect(modelo.visible).toBe(true);
    expect(niveis.visible).toBe(true);
    expect(grid.visible).toBe(false);

    ms.clearArmaduras();
    expect(ms.camadaArmaduras.grupo.children).toHaveLength(0);
    expect(ms.modoArmadurasAtual).toBe('off');
    // Voltar a sobrepor reaplica a translucidez; desligar restaura de novo.
    ms.setArmaduras(dados, 'sobrepor');
    expect(matsMalha.every((m) => m.transparent && m.opacity <= OPACIDADE_MODELO_ARMADURAS + 1e-9)).toBe(true);
    ms.clearArmaduras();
    for (let i = 0; i < matsMalha.length; i++) {
      expect({ opacity: matsMalha[i]!.opacity, transparent: matsMalha[i]!.transparent, depthWrite: matsMalha[i]!.depthWrite }).toEqual(antesMats[i]);
    }
    ms.setArmaduras(dados, 'sobrepor');
    expect(ms.camadaArmaduras.grupo.children.length).toBeGreaterThan(0);
    ms.dispose();
    expect(ms.camadaArmaduras.grupo.children).toHaveLength(0);
    expect(ms.scene.children).not.toContain(ms.camadaArmaduras.grupo);
  });

  it('reaplica a translucidez aos materiais novos quando a cena é remontada com o modo ativo', () => {
    const p = casaComParede();
    const ms = new ModelScene({ instanciar: false });
    ms.update(p, [resolveLevel(p, 'lv_0')], { edges: false, shadows: false, dark: false });
    const dados = dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]);
    ms.setArmaduras(dados, 'sobrepor');
    ms.update(p, [resolveLevel(p, 'lv_0')], { edges: true, shadows: false, dark: false });
    const mats = materiaisDeMalha(ms);
    expect(mats.length).toBeGreaterThan(0);
    for (const m of mats) {
      expect(m.transparent).toBe(true);
      expect(m.opacity).toBeLessThanOrEqual(OPACIDADE_MODELO_ARMADURAS + 1e-9);
    }
    ms.clearArmaduras();
    for (const m of mats) {
      expect(m.transparent).toBe(false);
      expect(m.opacity).toBe(1);
      expect(m.depthWrite).toBe(true);
    }
    ms.dispose();
  });
});
