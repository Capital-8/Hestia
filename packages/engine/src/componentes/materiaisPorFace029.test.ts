import { CATALOGO_PADRAO, FAMILIA_ARMARIO, criarFamiliaCaixaria, definirMaterialDoCorpo, type Familia, type Peca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas } from './listaPecas.ts';
import { malhaDasPecas } from './malha.ts';
import { faceDaNormal } from './malhaGeometria.ts';
import type { PecaResolvida } from './pecas.ts';
import { planoDeChapas } from './planoChapas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * 0.2.9: chapa de produção x aparência, aparência por face e UV de caixa por face. A lista de corte continua usando a
 * CHAPA (não a aparência), então pintar o móvel não apaga o plano de chapa.
 */

const base = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'p', nome: 'P', indice: 1, papel: 'painel', eixo: 'z', vazio: false, origem: [0, 0, 0], tamanho: [0.5, 0.4], espessura: 0.018,
  extensao: [0.5, 0.4, 0.018], contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null, ...extra,
});

const clone = <T>(x: T): T => structuredClone(x);

describe('resolução: chapa e aparência separadas', () => {
  it('móvel existente abre igual: material da chapa e chapa continuam iguais', () => {
    const r = resolverFamilia(FAMILIA_ARMARIO);
    const lat = r.pecas.find((p) => p.id === 'latE')!;
    expect([lat.material, lat.chapa]).toEqual(['mdf18', 'mdf18']);
    // Cópia salva antes de a porta da biblioteca ganhar chapa: continua sem ela.
    const salva = { ...FAMILIA_ARMARIO, pecas: FAMILIA_ARMARIO.pecas.map((p) => (p.id === 'porta' ? { ...p, chapa: undefined } : p)) };
    const porta = resolverFamilia(salva).pecas.find((p) => p.id === 'porta')!;
    expect([porta.material, porta.chapa]).toEqual(['mat_porta', null]);
  });

  it('aparência explícita não apaga a chapa; faces resolvem material e giro', () => {
    const f = clone(FAMILIA_ARMARIO) as Familia;
    const lat = f.pecas.find((p) => p.id === 'latE')!;
    lat.aparencia = 'comp_carvalho';
    lat.faces = { frente: { material: 'comp_freijo', giro: 90 }, topo: { giro: 270 } };
    const p = resolverFamilia(f).pecas.find((x) => x.id === 'latE')!;
    expect(p.material).toBe('comp_carvalho');
    expect(p.chapa).toBe('mdf18');
    expect(p.faces?.frente).toEqual({ material: 'comp_freijo', veio: null, giro: 90 });
    expect(p.faces?.topo).toEqual({ material: null, veio: null, giro: 270 });
  });

  it('chapa explícita vence e a aparência cai para a chapa quando não há material', () => {
    const f = clone(FAMILIA_ARMARIO) as Familia;
    const p0 = f.pecas.find((p) => p.id === 'latE')!;
    delete (p0 as Peca).material;
    p0.chapa = 'mdf25';
    const p = resolverFamilia(f).pecas.find((x) => x.id === 'latE')!;
    expect(p.chapa).toBe('mdf25');
    expect(p.material).toBe('mdf25');
  });
});

describe('lista e plano de chapa continuam pela produção', () => {
  const comAparencia = base({ material: 'comp_carvalho', chapa: 'mdf18', espessura: 0.018, tamanho: [0.5, 0.4], extensao: [0.5, 0.4, 0.018] });

  it('a linha mostra a chapa de produção e a aparência separadas', () => {
    const [linha] = listaDePecas([comAparencia]);
    expect(linha?.chapa).toBe('mdf18');
    expect(linha?.material).toBe('comp_carvalho');
  });

  it('o plano de chapa usa a chapa e não cai em “sem chapa”', () => {
    const linhas = listaDePecas([comAparencia]);
    const plano = planoDeChapas(linhas, CATALOGO_PADRAO);
    expect(plano.semChapa).toEqual([]);
    expect(plano.porChapa.map((c) => c.chapaId)).toEqual(['mdf18']);
    expect(plano.porChapa[0]!.plano.chapas[0]!.posicoes.length).toBe(1);
  });

  it('o caso do teste de uso: pintar o corpo com uma esfera mantém o plano de chapa do armário', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    const r = resolverFamilia(f);
    const lat = r.pecas.find((p) => p.id === 'cx_latE')!;
    expect([lat.material, lat.chapa]).toEqual(['comp_carvalho', 'mdf18']);
    const linhas = listaDePecas(r.pecas);
    const plano = planoDeChapas(linhas, CATALOGO_PADRAO);
    // O fundo também é chapa (6 mm), além do corpo.
    expect(plano.porChapa.map((c) => c.chapaId)).toEqual(['mdf6', 'mdf18']);
    expect(plano.porChapa[0]!.pecas.length).toBeGreaterThan(0);
    expect(plano.porChapa[0]!.plano.chapas.length).toBeGreaterThan(0);
  });
});

describe('malha: UV de caixa e face por triângulo', () => {
  it('cada vértice ganha u,v e cada triângulo ganha uma das seis faces', () => {
    const { solidas } = malhaDasPecas([base()]);
    expect(solidas.uvs).toHaveLength((solidas.positions.length / 3) * 2);
    expect(solidas.faceDoTriangulo).toHaveLength(solidas.indices.length / 3);
    expect(new Set(solidas.faceDoTriangulo)).toEqual(new Set(['frente', 'fundo', 'topo', 'base', 'esq', 'dir']));
    expect(solidas.uvs!.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('o giro do veio por face muda a UV daquela face', () => {
    const semGiro = malhaDasPecas([base()]).solidas;
    const comGiro = malhaDasPecas([base({ faces: { topo: { material: null, veio: null, giro: 90 } } })]).solidas;
    const uvsDoTopo = (m: typeof semGiro): number[] => {
      const saida: number[] = [];
      for (let t = 0; t < m.faceDoTriangulo!.length; t++) {
        if (m.faceDoTriangulo![t] !== 'topo') continue;
        for (let k = 0; k < 3; k++) {
          const i = m.indices[t * 3 + k]!;
          saida.push(m.uvs![i * 2]!, m.uvs![i * 2 + 1]!);
        }
      }
      return saida;
    };
    expect(uvsDoTopo(comGiro)).not.toEqual(uvsDoTopo(semGiro));
  });

  it('a normal vira a face no sistema da família', () => {
    expect(faceDaNormal([0, -1, 0])).toBe('frente');
    expect(faceDaNormal([0, 1, 0])).toBe('fundo');
    expect(faceDaNormal([0, 0, 1])).toBe('topo');
    expect(faceDaNormal([0, 0, -1])).toBe('base');
    expect(faceDaNormal([-1, 0, 0])).toBe('esq');
    expect(faceDaNormal([1, 0, 0])).toBe('dir');
  });
});
