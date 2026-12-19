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
  ORDEM_ARMADURAS,
  PAPEIS_ARMADURA,
  coletarArmadurasDoProjeto,
  converterBarrasEmSegmentos,
  corDoPapelArmadura,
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

function barra(id: string, papel: ArmaduraBarra['papel'], pontos: [number, number, number][]): ArmaduraBarra {
  const comprimentoM = pontos.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pontos[i]![0], p[1] - pontos[i]![1], p[2] - pontos[i]![2]), 0);
  return {
    id,
    papel,
    bitolaMm: 10,
    material: 'CA-50',
    pontos,
    comprimentoM,
    pesoKg: comprimentoM * pesoAcoKgPorMetro(10),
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
    const estribo = r.grupos.find((g) => g.papel === 'estribo')!;
    expect(estribo.posicoes).toHaveLength(6);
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
  it('cria uma LineSegments por papel, sem picking, e libera recursos', () => {
    const camada = new CamadaArmaduras();
    const barras = [
      barra('l1', 'longitudinal', [[0, 0, 0], [1, 0, 0]]),
      barra('e1', 'estribo', [[0, 0, 0], [0, 1, 0]]),
    ];
    camada.atualizar(dadosDe(barras));
    expect(camada.quantidadeObjetos).toBe(2);
    expect(camada.totalBarras).toBe(2);
    expect(camada.totalSegmentos).toBe(2);
    expect(camada.papeisPresentes).toEqual(['longitudinal', 'estribo']);
    expect(camada.grupo.userData).toMatchObject({ armaduraOverlay: true, semPick: true });
    const linha = camada.grupo.children[0] as THREE.LineSegments;
    expect(linha).toBeInstanceOf(THREE.LineSegments);
    expect(linha.geometry.getAttribute('position').count).toBe(2);
    expect(linha.renderOrder).toBe(ORDEM_ARMADURAS);
    expect(linha.frustumCulled).toBe(false);
    expect(linha.userData).toMatchObject({ armaduraOverlay: true, semPick: true, armaduraPapel: 'longitudinal' });
    const mat = linha.material as THREE.LineBasicMaterial;
    expect(mat.color.getHexString()).toBe(CORES_PAPEL_ARMADURA.longitudinal.slice(1));
    expect(mat.depthTest).toBe(false);
    expect(mat.depthWrite).toBe(false);
    expect(mat.linewidth).toBe(2);

    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    for (const c of camada.grupo.children as THREE.LineSegments[]) {
      geos.push(c.geometry);
      mats.push(c.material as THREE.Material);
    }
    const spies = [...geos.map((g) => vi.spyOn(g, 'dispose')), ...mats.map((m) => vi.spyOn(m, 'dispose'))];
    camada.limpar();
    expect(camada.grupo.children).toHaveLength(0);
    for (const s of spies) expect(s).toHaveBeenCalled();
    expect(camada.quantidadeObjetos).toBe(0);
    expect(camada.totalSegmentos).toBe(0);

    camada.atualizar(dadosDe(barras));
    expect(camada.grupo.children.length).toBeGreaterThan(0);
    camada.dispose();
    expect(camada.grupo.children).toHaveLength(0);
    expect(camada.grupo.parent).toBeNull();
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
    expect(ms.camadaArmaduras.quantidadeObjetos).toBe(2);
    for (const o of ms.camadaArmaduras.grupo.children) expect(o.userData.semPick).toBe(true);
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
