/**
 * Regressão do "Anexar topo/base" na parede-cortina (exigência do dono): as esquadrias de célula (porta e janela) têm
 * de manter posição, vão, batente/folha e peitoril quando o topo da cortina é anexado ao telhado de oitão. A cortina
 * perde/ganha altura e linhas no topo; a célula com a esquadria e a esquadria em si não podem mudar.
 *
 * Usa o kernel (o vão e a grade vêm dele, como no editor) e a grade vertical manual em 2,4 m, para que a linha da
 * esquadria não dependa da altura máxima da cortina.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GerenciadorKernelV2 } from '@hestia/geom';
import {
  createEmptyProject,
  makeRoof,
  makeWall,
  ProjectStore,
  resolverParede,
  type Command,
  type Project,
  type Wall,
} from '@hestia/model';
import { instalarDespachoKernel, removerDespachoKernel } from './kernelDespacho.ts';
import { definirGerenciadorDaCortina, servicoCortina } from './kernelCortinaServico.ts';
import { esquadriasDaCortina, modeloDaEsquadriaCortina } from './cortinaEsquadrias.ts';
import { zDaCortina } from './cortinaProjeto.ts';
import { especCortinaTeste, tipoCortinaTeste } from './fixtureCortina.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

beforeAll(async () => {
  const ger = await GerenciadorKernelV2.dosBytes(readFileSync(new URL('../../geom/assets/geom_wasm.wasm', import.meta.url)));
  instalarDespachoKernel({ gerenciador: () => ger, config: () => ({ fatiaA: true, fatiaB: true, sombra: false }) });
  definirGerenciadorDaCortina(() => ger);
});
afterAll(() => {
  definirGerenciadorDaCortina(() => null);
  removerDespachoKernel();
});

/** Cortina de 6 m com 4 colunas iguais e uma linha horizontal em 2,4 m; `anexoTelhado` liga o topo ao oitão. */
function cena(anexoTelhado: boolean): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertWallType', wallType: tipoCortinaTeste(especCortinaTeste({ u: { mode: 'fixedNumber', count: 4 }, v: { mode: 'manual', positions: [2.4], anchor: 'start' } })) });
  if (anexoTelhado) {
    s.exec({ type: 'addRoof', roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 1), shape: 'gable', slopePercent: 30, dir: { x: 1, y: 0 }, heightOffset: 3 }) });
  }
  s.exec({ type: 'addWall', wall: makeWall({ id: 'ct1', typeId: 'wt_ct', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, ...(anexoTelhado ? { attachTopToRoof: true } : {}) }) });
  // Porta na célula (0,0) e janela com peitoril na célula (1,0): as duas na faixa baixa (até 2,4 m), que não muda.
  s.exec({ type: 'setCellOpening', wallId: 'ct1', i: 0, j: 0, openingTypeId: 'ot_p80', flipHand: false, flipFacing: false, mark: 'P1', fit: 'cell', align: 'center', fundir: false } as Command);
  s.exec({ type: 'setCellOpening', wallId: 'ct1', i: 1, j: 0, openingTypeId: 'ot_j60', flipHand: false, flipFacing: false, mark: 'J1', fit: 'cell', align: 'center', fundir: false } as Command);
  return s.project;
}

/** Tudo da esquadria da célula que o anexo do topo não pode mudar: vão (recorte da célula), peitoril, geometria e peças. */
function snap(p: Project): string {
  return JSON.stringify(
    esquadriasDaCortina(p)
      .filter((e) => e.wallId === 'ct1')
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((e) => ({
        i: e.i,
        j: e.j,
        vao: { s0: e.porta.s0, s1: e.porta.s1, z0: e.porta.z0, z1: e.porta.z1 },
        soleira: e.porta.soleira,
        livre: { largura: e.porta.larguraLivre, altura: e.porta.alturaLivre },
        geometria: e.geometria,
        pecas: modeloDaEsquadriaCortina(p, e).parts,
      })),
  );
}

describe('parede-cortina: porta e janela de célula com o topo livre (controle)', () => {
  const p = cena(false);
  const esq = () => esquadriasDaCortina(p).filter((e) => e.wallId === 'ct1');

  it('a porta mantém o vão do tipo (0,80 x 2,10) e o peitoril no piso', () => {
    const porta = esq().find((e) => e.opening.mark === 'P1')!;
    expect(porta).toBeDefined();
    expect(porta.porta.s1 - porta.porta.s0).toBeCloseTo(0.8, 3);
    expect(porta.porta.z1 - porta.porta.z0).toBeCloseTo(2.1, 3);
    expect(porta.porta.z0).toBeCloseTo(0, 3);
    expect(porta.opening.kind).toBe('door');
    expect(modeloDaEsquadriaCortina(p, porta).parts.some((q) => q.role === 'leaf')).toBe(true);
  });

  it('a janela mantém o vão 0,60 x 0,60 com peitoril em 1,50 m', () => {
    const janela = esq().find((e) => e.opening.mark === 'J1')!;
    expect(janela).toBeDefined();
    expect(janela.porta.s1 - janela.porta.s0).toBeCloseTo(0.6, 3);
    expect(janela.porta.z1 - janela.porta.z0).toBeCloseTo(0.6, 3);
    expect(janela.geometria.sill).toBeCloseTo(1.5, 3);
  });
});

describe('parede-cortina sob o oitão: as esquadrias de célula ficam iguais à base', () => {
  const base = cena(false);
  const anexada = cena(true);

  it('o anexo muda a cortina: o topo segue o telhado (altura maior que 3 m)', () => {
    const w = anexada.elements.ct1 as Wall;
    expect(zDaCortina(anexada, w)!.height).toBeGreaterThan(3);
    expect(zDaCortina(anexada, w)!.profile).toBeDefined();
    expect(servicoCortina().pronto()).toBe(true);
  });

  it('a grade da célula com esquadria é a mesma ao longo do eixo e na faixa baixa', () => {
    const sem = resolverParede(base, base.elements.ct1 as Wall)!;
    const com = resolverParede(anexada, anexada.elements.ct1 as Wall)!;
    expect(com.nu).toBe(sem.nu);
    expect(com.bu).toEqual(sem.bu);
    expect(com.bv.slice(0, 2)).toEqual(sem.bv.slice(0, 2));
    const celulas = (p: Project) =>
      resolverParede(p, p.elements.ct1 as Wall)!.celulas
        .filter((e) => e.override.kind === 'opening')
        .map((e) => `${e.key.i},${e.key.j}:${e.override.kind}`)
        .sort();
    expect(celulas(anexada)).toEqual(celulas(base));
  });

  it('porta e janela: vão, peitoril, geometria e peças iguais ao comportamento da base', () => {
    expect(snap(anexada)).toBe(snap(base));
  });
});
