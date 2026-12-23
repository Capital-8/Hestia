import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, ladoDeCima, resolverFamiliaEmCache } from '@hestia/engine';
import { isComponent, type Component } from '@hestia/model';
import { opcoesBandeja } from './bandejaTool.ts';
import { opcoesDuto } from './dutoTool.ts';
import type { TuboTool } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Curva vertical de calha, leito e duto retangular: os eixos da seção na boca da curva coincidem com os do trecho ligado
 * (largura na mesma linha, altura no mesmo sentido), na subida e na descida, nos quatro rumos.
 */
type V3 = [number, number, number];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const soma = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vezes = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norma = (a: V3): number => Math.hypot(...a);

/** `Rz(rotation) · Ry(i0) · Rz(i1)` aplicado a um vetor local. */
function mundo(c: Component, v: V3): V3 {
  const [i0, i1] = c.inclinacao ?? [0, 0];
  const r = c.rotation;
  const [x1, y1, z1] = [Math.cos(i1) * v[0] - Math.sin(i1) * v[1], Math.sin(i1) * v[0] + Math.cos(i1) * v[1], v[2]];
  const [x2, y2, z2] = [Math.cos(i0) * x1 + Math.sin(i0) * z1, y1, -Math.sin(i0) * x1 + Math.cos(i0) * z1];
  return [Math.cos(r) * x2 - Math.sin(r) * y2, Math.sin(r) * x2 + Math.cos(r) * y2, z2];
}

const RUMOS: Array<[number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const CASOS = [
  ['bandeja', 'fam_eletrocalha_reta'],
  ['bandeja', 'fam_eletrocalha_perfurada_reta'],
  ['bandeja', 'fam_leito_cabos_reta'],
  ['duto', 'fam_duto_retangular'],
] as const;

describe('curva vertical sem torção', () => {
  beforeEach(() => {
    opcoesBandeja.z = 0;
    Object.assign(opcoesDuto, { z: 0, familiaId: 'fam_duto_retangular', dutoLargura: 300, dutoAltura: 200 });
  });

  for (const [nome, familia] of CASOS) {
    for (const dz of [1.2, -1.2]) {
      it(`${familia}: ${dz > 0 ? 'subida' : 'descida'} nos quatro rumos`, () => {
        for (const [dx, dy] of RUMOS) {
          const ctx = makeEnv();
          const falas: string[] = [];
          ctx.env.say = (m: string) => void falas.push(m);
          ctx.env.options().componentFamilyId = familia;
          const t = tool(nome, ctx.env) as unknown as TuboTool;
          clickAt(t as never, 0, 0);
          clickAt(t as never, 3 * dx, 3 * dy);
          expect(t.aplicarAltura(dz), falas.join(' | ')).toBe(true);
          clickAt(t as never, 6 * dx, 6 * dy);
          const p = ctx.store.project;
          const comps = Object.values(p.elements).filter(isComponent);
          const fam = (c: Component) => p.componentFamilies![c.familyId]!;
          const retas = comps.filter((c) => c.familyId === familia);
          const curvas = comps.filter((c) => c.familyId !== familia);
          expect(retas.length, falas.join(' | ')).toBe(3);
          expect(curvas.length).toBe(2);
          for (const c of curvas) expect(c.familyId).toContain('_vert');
          const bocas = (c: Component) => (resolverFamiliaEmCache(fam(c), { ...(c.typeId ? { tipoId: c.typeId } : {}), valores: c.values }).ligacoes ?? []).map((l) => ({ pos: soma([c.x, c.y, c.z ?? 0], mundo(c, vezes(l.posicao as V3, 1))), dir: mundo(c, l.direcao as V3) }));
          for (const curva of curvas) {
            for (const boca of bocas(curva)) {
              const reta = retas.find((r) => bocas(r).some((q) => norma(sub(q.pos, boca.pos)) < 0.004));
              expect(reta, `boca sem trecho em ${boca.pos.map((v) => v.toFixed(3)).join(',')}`).toBeDefined();
              const duto = familia === 'fam_duto_retangular';
              const cima = ladoDeCima(reta!) as V3;
              // Eixo da largura do trecho (normal do plano da subida) e eixo de altura na boca.
              const largura = mundo(reta!, duto ? [1, 0, 0] : [0, 1, 0]);
              const normalDaCurva = mundo(curva, duto ? [0, 0, 1] : [0, 1, 0]);
              expect(Math.abs(dot(largura, normalDaCurva))).toBeCloseTo(1, 6);
              expect(Math.abs(dot(cima, boca.dir))).toBeCloseTo(0, 6);
              if (!duto) {
                // Na calha o lado de cima também é contínuo: interna olha para o centro do arco, externa para fora.
                const outra = bocas(curva).find((q) => norma(sub(q.pos, boca.pos)) > 0.004)!;
                const paraOCentro = sub(sub(outra.pos, boca.pos), vezes(boca.dir, dot(sub(outra.pos, boca.pos), boca.dir)));
                expect(Math.sign(dot(cima, paraOCentro))).toBe(curva.familyId.endsWith('_int') ? 1 : -1);
              }
            }
          }
          // Lado de cima: para cima na planta; para trás na subida e para a frente na descida.
          for (const r of retas) {
            const emPe = Math.abs(mundo(r, [0, 0, 1])[2]) > 0.9;
            const esperado: V3 = emPe ? [dz > 0 ? -dx : dx, dz > 0 ? -dy : dy, 0] : [0, 0, 1];
            expect(dot(ladoDeCima(r) as V3, esperado)).toBeCloseTo(1, 6);
          }
        }
      });
    }
  }

  for (const [nome, familia] of CASOS) {
    it(`${familia}: mudar a cota e o rumo de uma vez põe a curva em planta antes da subida`, () => {
      const ctx = makeEnv();
      const falas: string[] = [];
      ctx.env.say = (m: string) => void falas.push(m);
      ctx.env.options().componentFamilyId = familia;
      const t = tool(nome, ctx.env) as unknown as TuboTool;
      clickAt(t as never, 0, 0);
      clickAt(t as never, 3, 0);
      Object.assign(nome === 'duto' ? opcoesDuto : opcoesBandeja, { z: 1.2 });
      clickAt(t as never, 3, 3);
      const comps = Object.values(ctx.store.project.elements).filter(isComponent);
      expect(comps.filter((c) => c.familyId.includes('_vert')), falas.join(' | ')).toHaveLength(2);
      expect(comps.filter((c) => c.familyId !== familia && !c.familyId.includes('_vert'))).toHaveLength(1);
      expect(diagnosticarRede(ctx.store.project).map((d) => d.codigo).filter((c) => c !== 'ligacao_aberta')).toEqual([]);
    });

    it(`${familia}: virar no topo de uma subida já feita segue um trecho curto e curva`, () => {
      const ctx = makeEnv();
      const falas: string[] = [];
      ctx.env.say = (m: string) => void falas.push(m);
      ctx.env.options().componentFamilyId = familia;
      const t = tool(nome, ctx.env) as unknown as TuboTool;
      clickAt(t as never, 0, 0);
      clickAt(t as never, 3, 0);
      expect(t.aplicarAltura(1.2)).toBe(true);
      clickAt(t as never, 3, 3);
      const comps = Object.values(ctx.store.project.elements).filter(isComponent);
      expect(comps.filter((c) => c.familyId !== familia && !c.familyId.includes('_vert')), falas.join(' | ')).toHaveLength(1);
      expect(diagnosticarRede(ctx.store.project).map((d) => d.codigo).filter((c) => c !== 'ligacao_aberta')).toEqual([]);
    });
  }
});
