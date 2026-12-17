import { createHash } from 'node:crypto';
import { familiaDaBiblioteca, GERADORES_MOVEIS, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { malhaRevolucao, posicionarPerfilRevolucao } from './corposMalhaRevolucao.ts';
import { malhaVarredura } from './corposMalhaVarredura.ts';
import { malhaExtrusao } from './corposMalhaExtrusao.ts';
import { malhaTransicao } from './corposMalhaTransicao.ts';
import { malhaImportada } from './corposMalhaImportada.ts';
import { resolverPerfil } from './corposPerfil.ts';
import { filetarCaminho } from './corposCaminho.ts';
import { subtrairMalha } from './corposCsg.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Otimização da geração de corpos (0.3.0): os hashes abaixo foram gravados ANTES das mudanças de desempenho (CSG,
 * montagem do quadro, malha importada em cache, chave do cache da extrusão). Se algum mudar, a saída mudou.
 * Casos pequenos (16 segmentos) para o teste ficar rápido; os números são os mesmos do código original.
 */

const hash = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const mm = (expr: string): number => Number(expr);
const perf = (p: Parameters<typeof resolverPerfil>[0]) => {
  const r = resolverPerfil(p, mm);
  if (!r.ok) throw new Error(r.erro);
  return r.perfil;
};
const circ = (d: string, seg = '16') => perf({ tipo: 'circulo', diametro: d, segmentos: seg });
const caminho = (pontosMm: Array<[number, number, number]>, raiosMm: number[]) => {
  const r = filetarCaminho(
    pontosMm.map((p): [number, number, number] => [p[0] / 1000, p[1] / 1000, p[2] / 1000]),
    raiosMm.map((x) => x / 1000),
    12,
  );
  if (!r.ok) throw new Error(r.erro);
  return r.caminho;
};
const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

const eixo = caminho([[0, 0, 0], [0, 0, 500]], []);
const rev = malhaRevolucao((posicionarPerfilRevolucao(circ('50'), 0.1, true) as { perfil: ReturnType<typeof circ> }).perfil, 2 * Math.PI, 16);
const vazio = malhaVarredura(circ('50'), eixo);
const transicao = malhaTransicao(circ('100'), circ('50'), 0.1, [0, 0]);
const retangulo = perf({ tipo: 'retangulo', largura: '100', altura: '50' });

describe('otimização da geração de corpos: resultado idêntico ao original', () => {
  it('subtração CSG (revolução − varredura; − transição) não muda a malha', () => {
    expect(hash(subtrairMalha(rev, vazio))).toBe('f49558d9814676893a2ffaac3471feff1df8aa2a926d0b206b157f4e8e80edb1');
    expect(hash(subtrairMalha(subtrairMalha(rev, vazio), transicao))).toBe('46993f5f7a53a3581056e9da74b76d5b002968a2b9be40529e8cf52766d714d4');
  });

  it('extrusão com arredondamento, chanfro e sem arestas não muda a malha', () => {
    expect(hash(malhaExtrusao(retangulo, 0.2, { arredondar: 0.01 }))).toBe('feb3f9ce193d81c7f1925cda4caf0c152a6fb7b276a2c6cee2c51906ab2bcb35');
    expect(hash(malhaExtrusao(retangulo, 0.2, { chanfrar: 0.01 }))).toBe('40a21acc1f724cf0691a89f83735fb3478fbea17f508853a2dd5eabcb55206cc');
    expect(hash(malhaExtrusao(retangulo, 0.2))).toBe('1c10495b97c517835941e808fc2c18c280448bc3db10b86944f6c77e9968ed96');
  });

  it('montagem com corpo vazio (fantasma) e quadro rotacionado não muda a malha', () => {
    const corpo = (id: string, forma: unknown, extra: Record<string, unknown> = {}) => ({
      id,
      nome: id,
      indice: 0,
      papel: 'estrutura',
      forma,
      origem: [0.1, 0, 0],
      rotacao: [0, 0, 1, 0, 1, 0, -1, 0, 0],
      vazio: false,
      material: null,
      detalhe3d: null,
      vistas: null,
      grupo: null,
      ...extra,
    });
    const corpos = [
      corpo('a', { tipo: 'extrusao', perfil: retangulo, comprimento: 1 }),
      corpo('b', { tipo: 'revolucao', perfil: circ('50'), angulo: 2 * Math.PI, segmentos: 16, afastamento: 0.1, centradoNoEixo: true }),
      corpo('c', { tipo: 'varredura', perfil: circ('50'), caminho: eixo }, { vazio: true }),
      corpo('d', { tipo: 'transicao', perfilA: circ('100'), perfilB: circ('50'), comprimento: 0.1, desvio: [0, 0] }, { vazio: true }),
    ] as Parameters<typeof malhaDosCorpos>[0];
    expect(hash(malhaDosCorpos(corpos))).toBe('0237151509077aa6457a652246e4e1c1457a1d595a5545fa0e18fde87542e8d7');
  });

  for (const [id, hashCorpos, hashCaixa] of [
    ['fam_gerador_cama', '93c9443eace6e01e4fd12a9e69cd2b83dcb4eeba8aa8b5ad949d58afe912f5df', '7d38d43db3a1e5cf00ac3456676f94255e7e0e4080cdd757ca6df499f9f8328e'],
    ['fam_gerador_mesa', 'a0b17c26412cdca92c086b50e881266217d8b4e0ce05c543178884b9ccb5b4ed', 'aa9d68fed66cbd1fc9bd30f8e0ca2e4033c921cc6ff630c2ccda831985c4378c'],
  ] as const) {
    it(`${id}: corpos resolvidos (malha importada) e caixa não mudam`, () => {
      const f = GERADORES_MOVEIS.find((g) => g.id === id)!;
      const r = resolverFamilia(f, { tipoId: f.tipoPadrao, biblioteca });
      expect(hash(malhaDosCorpos(r.corpos ?? [], { semCortes: true }))).toBe(hashCorpos);
      expect(hash(r.caixaCorpos)).toBe(hashCaixa);
    });
  }

  it('malha importada em cache: mesma entrada devolve o mesmo resultado; medida diferente muda a malha', () => {
    const f = GERADORES_MOVEIS.find((g) => g.id === 'fam_gerador_cama')!;
    const r = resolverFamilia(f, { tipoId: f.tipoPadrao, biblioteca });
    const importada = (r.corpos ?? []).find((c) => c.forma.tipo === 'malha');
    expect(importada).toBeDefined();
    const forma = importada?.forma;
    if (forma?.tipo !== 'malha') throw new Error('sem malha importada');
    const a = malhaImportada(forma);
    const b = malhaImportada(forma);
    expect(hash(a)).toBe(hash(b));
    const maior = malhaImportada({ ...forma, largura: forma.largura * 1.5 });
    expect(hash(maior)).not.toBe(hash(a));
    expect(hash(malhaImportada(forma))).toBe(hash(a));
  });
});
