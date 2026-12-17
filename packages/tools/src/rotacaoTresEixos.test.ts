import { trechoDeTubo } from '@hestia/engine';
import { componentIssue, familiaDaBiblioteca, isComponent, matrizDoComponente, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { PecaLinhaTool } from './pecaLinhaTool.ts';
import {
  alternarEixo3D,
  decomporParaComponente,
  estadoGiroInicial,
  girarEspaco3D,
  type EstadoGiro3D,
  type M3,
} from './rotacaoTresEixos.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

function chaveMatriz(m: M3): string {
  return m.flat().map((v) => Math.round(v)).join(',');
}

function todas24Orientacoes(): EstadoGiro3D[] {
  const visitados = new Map<string, EstadoGiro3D>();
  const fila: EstadoGiro3D[] = [estadoGiroInicial()];
  visitados.set(chaveMatriz(fila[0]!.matriz), fila[0]!);
  while (fila.length > 0) {
    const atual = fila.shift()!;
    for (const eixo of ['Z', 'X', 'Y'] as const) {
      const prox = girarEspaco3D({ ...atual, eixo, passosNoEixo: 0 });
      const ch = chaveMatriz(prox.matriz);
      if (!visitados.has(ch)) {
        visitados.set(ch, prox);
        fila.push(prox);
      }
    }
  }
  return [...visitados.values()];
}

describe('Rotação em 3 eixos com Espaço e prévia ao vivo em planta, corte e 3D (T3)', () => {
  it('cobre todas as 24 orientações ortogonais com ida e volta exata em matrizDoComponente e componentIssue nulo', () => {
    const ctx = makeEnv();
    const fam = familiaDaBiblioteca('fam_eletrica_curva90')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });

    const orientacoes = todas24Orientacoes();
    expect(orientacoes).toHaveLength(24);

    for (const est of orientacoes) {
      const { rotation, inclinacao } = decomporParaComponente(est.matriz);
      const comp: Component = {
        id: 'c_teste',
        kind: 'component',
        familyId: fam.id,
        typeId: null,
        levelId: 'lv_0',
        x: 0,
        y: 0,
        z: 0,
        rotation,
        ...(inclinacao ? { inclinacao } : {}),
        mirrored: false,
        mark: '',
        order: 0,
      };
      expect(componentIssue(ctx.store.project, comp)).toBeNull();
      const mat = matrizDoComponente(comp);
      for (let col = 0; col < 3; col++) {
        for (let row = 0; row < 3; row++) {
          expect(mat[4 * col + row]).toBeCloseTo(est.matriz[row]![col]!, 6);
        }
      }
    }
  });

  it('ciclo de 12 pressões de Espaço percorre Z -> X -> Y -> Z a cada volta completa e Tab troca eixo', () => {
    let est = estadoGiroInicial();
    expect(est.eixo).toBe('Z');
    const eixos: string[] = [];
    for (let i = 0; i < 12; i++) {
      est = girarEspaco3D(est);
      eixos.push(est.eixo);
    }
    expect(eixos).toEqual(['Z', 'Z', 'Z', 'X', 'X', 'X', 'X', 'Y', 'Y', 'Y', 'Y', 'Z']);
    expect(chaveMatriz(est.matriz)).toBe(chaveMatriz(estadoGiroInicial().matriz));

    const tab1 = alternarEixo3D(estadoGiroInicial());
    const tab2 = alternarEixo3D(tab1);
    const tab3 = alternarEixo3D(tab2);
    expect([tab1.eixo, tab2.eixo, tab3.eixo]).toEqual(['X', 'Y', 'Z']);
  });

  it('ComponentTool atualiza prévia ao vivo sem mover o cursor em planta, corte e 3D e grava inclinação em X após 5 Espaços', () => {
    for (const famId of ['fam_eletrica_curva90', 'fam_pvc_esgoto_te', 'fam_caixa_passagem']) {
      const ctx = makeEnv();
      const fam = familiaDaBiblioteca(famId)!;
      ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
      ctx.options.componentFamilyId = famId;
      ctx.options.componentTypeId = fam.tipos[0]?.id ?? null;

      // 1) Planta: mover 1x, apertar Espaço sem mover o cursor -> prévia muda imediatamente.
      const tPlanta = tool('component', ctx.env);
      tPlanta.move(P(2, 2));
      const antesPlanta = JSON.stringify(tPlanta.preview());
      tPlanta.space?.();
      const depoisPlanta1 = JSON.stringify(tPlanta.preview());
      expect(depoisPlanta1).not.toBe(antesPlanta);

      // Completa 360° em Z (4º Espaço -> eixo X) + 5º Espaço (90° no eixo X).
      for (let i = 0; i < 4; i++) tPlanta.space?.();
      const depoisPlanta5 = JSON.stringify(tPlanta.preview());
      expect(depoisPlanta5).not.toBe(antesPlanta);

      // 2) Corte: mover 1x, apertar Espaço no eixo X sem mover o cursor -> prévia do corte atualiza ao vivo.
      const envCorte: ToolEnv = {
        ...ctx.env,
        section: () => ({
          id: 'v_corte_t3',
          line: { a: { x: 0, y: 2 }, b: { x: 10, y: 2 }, depth: 4, elevation: false },
          annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] }),
          setAnnotations: () => {},
          inferContext: () => ({
            project: ctx.store.project,
            levelId: 'lv_0',
            mpp: 0.01,
            gridStep: 0.1,
            snap: {
              endpoint: false,
              midpoint: false,
              perpendicular: false,
              intersection: false,
              intersections: false,
              nearest: false,
              grid: false,
              axis: false,
              faces: false,
              core: false,
              angleIncrementDeg: 15,
              polar: false,
              alignment: false,
              center: false,
              tangent: false,
            },
            orthoLock: false,
          }),
          result: () => ({ length: 10, levels: [], walls: [], slabs: [], openings: [], stairs: [], ramps: [], roofs: [], beams: [], columns: [], footings: [], cuts: [], beyond: [] }) as never,
        }),
      };
      const tCorte = tool('component', envCorte);
      tCorte.move(P(3, 1.5));
      const antesCorte = JSON.stringify(tCorte.preview());
      for (let i = 0; i < 5; i++) tCorte.space?.();
      const depoisCorte = JSON.stringify(tCorte.preview());
      expect(depoisCorte).not.toBe(antesCorte);

      // 3) 3D: mover 1x com raio 3D, apertar Espaço 5x sem mover -> preview3d atualiza ao vivo; clique grava inclinacao.
      const t3d = tool('component', ctx.env);
      const ptr3d: PointerInfo = {
        raw: { x: 4, y: 5 },
        shift: false,
        ctrl: false,
        alt: false,
        ray3d: { origem: [4, 5, 6], direcao: [0, 0, -1] },
        superficies3d: [{ elementId: 'laje', ponto: [4, 5, 1.2], distancia: 4.8 }],
        hit3d: 'laje',
        hitZ: 1.2,
      };
      t3d.move(ptr3d);
      const antes3d = JSON.stringify(t3d.preview3d?.());
      for (let i = 0; i < 5; i++) t3d.space?.();
      const depois3d = JSON.stringify(t3d.preview3d?.());
      expect(depois3d).not.toBe(antes3d);

      t3d.click(ptr3d);
      const inseridos = Object.values(ctx.store.project.elements).filter(isComponent);
      const ultimo = inseridos[inseridos.length - 1]!;
      expect(ultimo.inclinacao?.[0]).toBeCloseTo(Math.PI / 2, 6);
      expect(componentIssue(ctx.store.project, ultimo)).toBeNull();
    }
  });

  it('PecaLinhaTool atualiza o fantasma 3D ao vivo ao pressionar Espaço sem mover o mouse', () => {
    const ctx = makeEnv();
    const famTubo = familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte')!;
    const famReg = familiaDaBiblioteca('fam_agua_fria_registro_gaveta')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(famTubo) });
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(famReg) });
    const seg = trechoDeTubo([0, 0, 1], [4, 0, 1], famTubo, 25, { id: 'tubo_1', levelId: 'lv_0' })!;
    ctx.store.exec({ type: 'addComponent', component: seg });
    ctx.options.pecaLinhaFamilyId = famReg.id;

    const pTool = new PecaLinhaTool(ctx.env);
    pTool.start();
    const ptr3d: PointerInfo = {
      raw: { x: 2, y: 0 },
      shift: false,
      ctrl: false,
      alt: false,
      ray3d: { origem: [2, 0, 4], direcao: [0, 0, -1] },
      superficies3d: [{ elementId: seg.id, ponto: [2, 0, 1], distancia: 3 }],
      hit3d: seg.id,
      hitZ: 1,
    };
    pTool.move(ptr3d);
    const antes3d = JSON.stringify(pTool.preview3d());
    pTool.space();
    const depois3d = JSON.stringify(pTool.preview3d());
    expect(antes3d.length).toBeGreaterThan(2);
    expect(depois3d).not.toBe(antes3d);
  });
});
