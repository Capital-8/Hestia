import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { resolveLevel } from '@hestia/engine';
import {
  createEmptyProject,
  makeColumn,
  makeWall,
  pesoAcoKgPorMetro,
  type ArmaduraBarra,
  type ArmaduraDef,
  type Project,
} from '@hestia/model';
import {
  CamadaArmaduras,
  CORES_PAPEL_ARMADURA,
  MAX_BARRAS_ARMADURA,
  MAX_SEGMENTOS_SOLIDOS,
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
});

describe('conversão barra → segmentos e cores por papel', () => {
  it('tem cor distinta para todos os papéis e fallback seguro', () => {
    expect(PAPEIS_ARMADURA).toHaveLength(8);
    const cores = new Set(PAPEIS_ARMADURA.map((p) => CORES_PAPEL_ARMADURA[p]));
    expect(cores.size).toBe(8);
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
  const malhaDe = (
    camada: CamadaArmaduras,
    papel: string,
    primitiva: 'cilindro' | 'junta',
  ): THREE.InstancedMesh =>
    camada.grupo.children.find(
      (o) => o.userData.armaduraPapel === papel && o.userData.armaduraPrimitiva === primitiva,
    ) as THREE.InstancedMesh;

  const matrizDe = (malha: THREE.InstancedMesh, i: number): THREE.Matrix4 => {
    const m = new THREE.Matrix4();
    malha.getMatrixAt(i, m);
    return m;
  };

  const escalasDe = (malha: THREE.InstancedMesh, i: number): THREE.Vector3 => {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const escala = new THREE.Vector3();
    matrizDe(malha, i).decompose(pos, quat, escala);
    return escala;
  };

  it('cria cilindros e juntas sólidos instanciados por papel, com raio real, sem picking, e libera recursos', () => {
    const camada = new CamadaArmaduras();
    const barras = [
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ];
    camada.atualizar(dadosDe(barras));
    // 2 papéis × (malha de cilindros + malha de juntas).
    expect(camada.quantidadeObjetos).toBe(4);
    expect(camada.totalBarras).toBe(2);
    expect(camada.totalSegmentos).toBe(2);
    expect(camada.totalJuntas).toBe(4);
    expect(camada.segmentosInstanciados).toBe(2);
    expect(camada.juntasInstanciadas).toBe(4);
    expect(camada.modo).toBe('sobrepor');
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.grupo.userData).toMatchObject({ armaduraOverlay: true, semPick: true });
    expect(MAX_SEGMENTOS_SOLIDOS).toBeGreaterThan(0);

    const cilindro = malhaDe(camada, 'longitudinal', 'cilindro');
    expect(cilindro).toBeInstanceOf(THREE.InstancedMesh);
    expect(cilindro.count).toBe(1);
    expect(cilindro.renderOrder).toBe(ORDEM_ARMADURAS);
    expect(cilindro.frustumCulled).toBe(false);
    expect(cilindro.userData).toMatchObject({
      armaduraOverlay: true,
      semPick: true,
      armaduraPapel: 'longitudinal',
      armaduraPrimitiva: 'cilindro',
    });
    const mat = cilindro.material as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.color.getHexString()).toBe(CORES_PAPEL_ARMADURA.longitudinal.slice(1));
    // Sobrepor = raio-X por cima do concreto, sem escrever/consultar profundidade.
    expect(mat.depthTest).toBe(false);
    expect(mat.depthWrite).toBe(false);
    expect(mat.transparent).toBe(false);
    expect(mat.roughness).toBeGreaterThan(0);
    expect(mat.metalness).toBeGreaterThan(0);
    const escCil = escalasDe(cilindro, 0);
    expect(escCil.x).toBeCloseTo(10 / 2000, 6);
    expect(escCil.z).toBeCloseTo(10 / 2000, 6);
    expect(escCil.y).toBeCloseTo(1, 6);

    const junta = malhaDe(camada, 'longitudinal', 'junta');
    expect(junta).toBeInstanceOf(THREE.InstancedMesh);
    expect(junta.count).toBe(2);
    expect(junta.geometry).toBeInstanceOf(THREE.SphereGeometry);
    expect(junta.userData).toMatchObject({ semPick: true, armaduraPrimitiva: 'junta' });
    // Material do papel é reaproveitado entre cilindros e juntas.
    expect(junta.material).toBe(mat);
    for (let i = 0; i < junta.count; i++) {
      const e = escalasDe(junta, i);
      expect(e.x).toBeCloseTo(10 / 2000, 6);
      expect(e.y).toBeCloseTo(10 / 2000, 6);
      expect(e.z).toBeCloseTo(10 / 2000, 6);
    }

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    for (const c of camada.grupo.children as THREE.Mesh[]) {
      expect(c.userData.semPick).toBe(true);
      geos.add(c.geometry);
      mats.add(c.material as THREE.Material);
    }
    expect(geos.size).toBe(4);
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

  it('respeita bitola por segmento (raio real) e coloca juntas nos vértices de dobras', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(
      dadosDe([
        barra('l12', 'longitudinal', [[0, 0, 0], [2, 0, 0]], 12.5),
        barra('l20', 'longitudinal', [[0, 1, 0], [0, 1, 3], [1, 1, 3]], 20),
        barra('e8', 'estribo', [[0, 0, 0], [0, 0, 0.5]], 8),
      ]),
    );
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.quantidadeObjetos).toBe(4);
    expect(camada.totalSegmentos).toBe(4);
    // l12: 2 vértices; l20: 3 vértices; e8: 2 vértices = 7 juntas.
    expect(camada.totalJuntas).toBe(7);
    expect(camada.juntasInstanciadas).toBe(7);

    const cil = malhaDe(camada, 'longitudinal', 'cilindro');
    expect(cil.count).toBe(3);
    const raios = new Set<number>();
    const comprimentos: number[] = [];
    for (let i = 0; i < cil.count; i++) {
      const e = escalasDe(cil, i);
      expect(e.x).toBeCloseTo(e.z, 6);
      raios.add(Number(e.x.toFixed(6)));
      comprimentos.push(e.y);
    }
    expect(raios).toEqual(new Set([0.00625, 0.01]));
    expect(comprimentos.sort((x, y) => x - y)).toEqual([1, 2, 3]);

    const juntas = malhaDe(camada, 'longitudinal', 'junta');
    expect(juntas.count).toBe(5);
    expect(juntas.material).toBe(cil.material);

    const e8 = malhaDe(camada, 'estribo', 'cilindro');
    expect(escalasDe(e8, 0).x).toBeCloseTo(8 / 2000, 6);
    const alfaEstribo = (e8.material as THREE.MeshStandardMaterial).color.getHexString();
    expect(alfaEstribo).toBe(CORES_PAPEL_ARMADURA.estribo.slice(1));
  });

  it('modo isolar usa profundidade normal; sobrepor fica raio-X; off limpa', () => {
    const camada = new CamadaArmaduras();
    const dados = dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]);

    camada.atualizar(dados, { modo: 'sobrepor' });
    expect(camada.modo).toBe('sobrepor');
    for (const o of camada.grupo.children as THREE.InstancedMesh[]) {
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(o.renderOrder).toBe(ORDEM_ARMADURAS);
      expect(mat.depthTest).toBe(false);
      expect(mat.depthWrite).toBe(false);
    }

    camada.atualizar(dados, { modo: 'isolar' });
    expect(camada.modo).toBe('isolar');
    for (const o of camada.grupo.children as THREE.InstancedMesh[]) {
      const mat = o.material as THREE.MeshStandardMaterial;
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(true);
    }

    camada.atualizar(dados, { modo: 'off' });
    expect(camada.grupo.children).toHaveLength(0);
    expect(camada.modo).toBe('off');
  });

  it('trunca segmentos e juntas acima do teto e ignora segmentos degenerados', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]])]), {
      modo: 'sobrepor',
      maxSegmentos: 2,
      maxJuntas: 3,
    });
    expect(camada.truncado).toBe(true);
    expect(camada.totalSegmentos).toBe(2);
    expect(camada.totalJuntas).toBe(3);
    expect(camada.segmentosInstanciados).toBe(2);
    expect(camada.juntasInstanciadas).toBe(3);
    expect(malhaDe(camada, 'longitudinal', 'cilindro').count).toBe(2);
    expect(malhaDe(camada, 'longitudinal', 'junta').count).toBe(3);

    camada.atualizar(
      dadosDe([barra('degen', 'longitudinal', [[0, 0, 0], [0, 0, 0], [2, 0, 0]])]),
      { modo: 'sobrepor' },
    );
    expect(camada.truncado).toBe(false);
    expect(camada.totalSegmentos).toBe(2);
    // O segmento de comprimento zero não vira instância de cilindro, mas não quebra o desenho.
    expect(camada.segmentosInstanciados).toBe(1);
    expect(malhaDe(camada, 'longitudinal', 'cilindro').count).toBe(1);
  });

  it('dados nulos ou vazios limpam a camada', () => {
    const camada = new CamadaArmaduras();
    camada.atualizar(dadosDe([barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]])]));
    expect(camada.grupo.children).toHaveLength(2);
    camada.atualizar(null);
    expect(camada.grupo.children).toHaveLength(0);
    camada.atualizar(dadosDe([]));
    expect(camada.grupo.children).toHaveLength(0);
  });
});

describe('ModelScene: camada de armaduras e modo isolar', () => {
  it('fica fora do modelo, não altera bounds/exportação e o isolamento oculta só durante o render', () => {
    const p = casaComParede();
    const ms = new ModelScene({ instanciar: false });
    ms.update(p, [resolveLevel(p, 'lv_0')], { edges: false, shadows: false, dark: false });
    const antesVetores = ms.exportarVetores();
    const antesBox = ms.bounds().clone();
    const dados = dadosDe([
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ]);

    ms.setArmaduras(dados, 'sobrepor');
    expect(ms.modoArmadurasAtual).toBe('sobrepor');
    expect(ms.scene.children).toContain(ms.camadaArmaduras.grupo);
    expect(ms.camadaArmaduras.quantidadeObjetos).toBe(4);
    for (const o of ms.camadaArmaduras.grupo.children) {
      expect(o.userData.semPick).toBe(true);
      expect((o as THREE.InstancedMesh)).toBeInstanceOf(THREE.InstancedMesh);
      const mat = (o as THREE.InstancedMesh).material as THREE.MeshStandardMaterial;
      expect(mat.depthTest).toBe(false);
      expect(mat.depthWrite).toBe(false);
    }
    expect(ms.bounds().equals(antesBox)).toBe(true);
    expect(ms.exportarVetores().trianglePositions.length).toBe(antesVetores.trianglePositions.length);

    const modelo = (ms as unknown as { model: THREE.Group }).model;
    const niveis = (ms as unknown as { niveis3d: THREE.Group }).niveis3d;
    const grid = (ms as unknown as { grid: THREE.GridHelper }).grid;
    grid.visible = false; // visibilidade pré-existente deve voltar exatamente igual depois do render isolado

    let visivelDentroSobrepor = false;
    ms.renderizarComArmaduras(() => {
      visivelDentroSobrepor = modelo.visible;
    });
    expect(visivelDentroSobrepor).toBe(true);

    ms.setArmaduras(dados, 'isolar');
    expect(ms.modoArmadurasAtual).toBe('isolar');
    for (const o of ms.camadaArmaduras.grupo.children as THREE.InstancedMesh[]) {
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
    ms.setArmaduras(dados, 'sobrepor');
    expect(ms.camadaArmaduras.grupo.children.length).toBeGreaterThan(0);
    ms.dispose();
    expect(ms.camadaArmaduras.grupo.children).toHaveLength(0);
    expect(ms.scene.children).not.toContain(ms.camadaArmaduras.grupo);
  });
});
