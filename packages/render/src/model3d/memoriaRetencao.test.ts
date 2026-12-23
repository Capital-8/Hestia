import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyProject, type Project } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from './scene3d.ts';
import { filaDeVersoesLeves } from './furnitureLod.ts';
import { MoveisDaCena } from './furnitureCena.ts';
import { estatisticasCacheComponentes, limparCacheComponentes } from './componentSolidsBase.ts';
import type { TexturasProvedor3D } from './texturas3d.ts';

function projetoBasicoComParede(): Project {
  const base = createEmptyProject('retencao-teste');
  const levelId = base.levels[0]!.id;
  const typeId = Object.keys(base.wallTypes)[0]!;
  return {
    ...base,
    elements: {
      w1: {
        id: 'w1',
        kind: 'wall',
        typeId,
        levelId,
        a: { x: 0, y: 0 },
        b: { x: 6, y: 0 },
        height: 2.8,
        baseOffset: 0,
        topLevelId: null,
        topOffset: 0,
        attachBottomToFloor: false,
        attachTopToFloor: false,
        attachTopToRoof: false,
        locationLine: 'wallCenter',
        flipped: false,
        noJoinStart: false,
        noJoinEnd: false,
        joinStart: { kind: 'butt', flip: false },
        joinEnd: { kind: 'butt', flip: false },
        sag: 0,
        topProfile: null,
        mark: '',
        comments: '',
        order: 1,
      },
    },
  };
}

describe('retenção de memória em uso contínuo', () => {
  it('criar e descartar dezenas de ModelScene sem móveis pendentes não acumula ouvintes em FilaDeVersoesLeves', () => {
    const antes = filaDeVersoesLeves.quantidadeOuvintes;
    for (let i = 0; i < 50; i++) {
      // Simula re-render/troca de vista: mesmo sem chamar dispose(), nenhum ouvinte global deve ser criado.
      new ModelScene();
    }
    expect(filaDeVersoesLeves.quantidadeOuvintes).toBe(antes);
  });

  it('MoveisDaCena é seguro em inicio() e dispose() repetidos e não deixa ouvintes', () => {
    const antes = filaDeVersoesLeves.quantidadeOuvintes;
    const m = new MoveisDaCena(() => {});
    m.inicio();
    m.dispose();
    m.dispose();
    expect(filaDeVersoesLeves.quantidadeOuvintes).toBe(antes);
  });

  it('limparCacheComponentes zera contagens e bytes retidos', () => {
    limparCacheComponentes();
    const s = estatisticasCacheComponentes();
    expect(s.bytes).toBe(0);
    expect(s.bases).toBe(0);
    expect(s.registros).toBe(0);
  });

  it('com instanciar: true, mudança de versaoArquitetura/versao reaproveita níveis sem remontar geometria e reaplica material', () => {
    const p = projetoBasicoComParede();
    const levels = p.levels.map((l) => resolveLevel(p, l.id));
    const cena = new ModelScene();
    const tex = new THREE.Texture();
    let pronto = false;
    const prov: TexturasProvedor3D = {
      versao: 0,
      versaoArquitetura: 0,
      obter: () => (pronto ? { cor: tex } : undefined),
    };
    cena.texturas = prov;
    const opt = { edges: false, shadows: false, dark: false };
    const spyMontar = vi.spyOn(cena as unknown as { montarNivel: (...args: unknown[]) => unknown }, 'montarNivel');
    cena.update(p, levels, opt);
    const chamadasIniciais = spyMontar.mock.calls.length;
    expect(chamadasIniciais).toBe(levels.length);

    // Simula chegada de textura: material é reaplicado em LotesPorFaixa sem remontar geometria do nível.
    pronto = true;
    (prov as { versao: number }).versao = 1;
    (prov as { versaoArquitetura: number }).versaoArquitetura = 1;
    const spyAplicar = vi.spyOn((cena as unknown as { mats: { face: (...args: unknown[]) => THREE.Material } }).mats, 'face');
    cena.update(p, levels, opt);
    expect(spyMontar).toHaveBeenCalledTimes(chamadasIniciais);
    expect(spyAplicar).toHaveBeenCalled();

    cena.dispose();
    tex.dispose();
  });

  it('enquadrarProjeto ajusta orbit.distance conforme extensão e cotas dos níveis', () => {
    const base = createEmptyProject('enquadramento-teste');
    const lv = base.levels[0]!;
    const p: Project = {
      ...base,
      levels: [
        { ...lv, id: 'lv_0', name: 'Térreo', elevation: 0 },
        { ...lv, id: 'lv_1', name: 'Cobertura', elevation: 36 },
      ],
    };
    const cena = new ModelScene();
    const antes = cena.orbit.distance;
    cena.enquadrarProjeto(p);
    expect(cena.orbit.distance).toBeGreaterThan(antes);
    expect(Number.isFinite(cena.orbit.distance)).toBe(true);
    cena.dispose();
  });
});
