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
import { subtrairMalha, volumeDaMalha } from './corposCsg.ts';
import type { Malha } from './malha.ts';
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

/** Volume, área, fecho (pontos unidos a 1e-6 m) e normais: o que vale numa saída de CSG além do hash. */
function medidas(m: Malha): { volume: number; area: number; abertas: number; normaisRuins: number } {
  const ponto = (i: number): number[] => m.positions.slice(i * 3, i * 3 + 3);
  const saldo = new Map<string, number>();
  let area = 0, normaisRuins = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => ponto(m.indices[t + k]!)) as [number[], number[], number[]];
    const u = b.map((v, k) => v - a[k]!), w = c.map((v, k) => v - a[k]!);
    const g = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    area += Math.hypot(...g) / 2;
    for (let k = 0; k < 3; k++) {
      const i = m.indices[t + k]!;
      const n = m.normals.slice(i * 3, i * 3 + 3);
      if (!(Math.abs(Math.hypot(...n) - 1) < 1e-9 && n[0]! * g[0]! + n[1]! * g[1]! + n[2]! * g[2]! > 0)) normaisRuins++;
      const de = ponto(i).map((v) => Math.round(v * 1e6)).join(), para = ponto(m.indices[t + (k + 1) % 3]!).map((v) => Math.round(v * 1e6)).join();
      const nome = de < para ? `${de}|${para}` : `${para}|${de}`;
      saldo.set(nome, (saldo.get(nome) ?? 0) + (de < para ? 1 : -1));
    }
  }
  return { volume: volumeDaMalha(m), area, abertas: [...saldo.values()].filter((v) => v !== 0).length, normaisRuins };
}

function conferir(m: Malha, volume: number, area: number, triangulos: number): void {
  const r = medidas(m);
  expect(Math.abs(r.volume - volume)).toBeLessThan(1e-9 * volume);
  expect(Math.abs(r.area - area)).toBeLessThan(1e-9 * area);
  expect(r.abertas).toBe(0);
  expect(r.normaisRuins).toBe(0);
  expect(m.indices.length / 3).toBe(triangulos);
}

describe('otimização da geração de corpos: resultado idêntico ao original', () => {
  it('subtração CSG (revolução − varredura; − transição) não muda a malha', () => {
    // Volume e área da implementação anterior à reescrita (mesmas entradas).
    const um = subtrairMalha(rev, vazio);
    conferir(um, 0.00146446609407, 0.12062547892, 512);
    expect(hash(um)).toBe('d8f996f60137854f0dee608d14287732b1aaae5baf6e0a175243d47b36a2dba5');
    const dois = subtrairMalha(um, transicao);
    conferir(dois, 0.00146446609407, 0.12062547892, 512);
    expect(hash(dois)).toBe('d8f996f60137854f0dee608d14287732b1aaae5baf6e0a175243d47b36a2dba5');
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
    const montagem = malhaDosCorpos(corpos);
    conferir(montagem.solidas, 0.00536161973345, 0.491631465573, 880);
    expect(hash(montagem)).toBe('9a008c1aaf145f495a1e567637f22711865012e152db4088349d9b0ce891c6bd');
  });

  for (const [id, hashCorpos, hashCaixa] of [
    ['fam_gerador_cama', '1f11b858066e4b9ca7af98bfa0db50306cbd0b6cd881d61aa7e4775afde3f97d', '7d38d43db3a1e5cf00ac3456676f94255e7e0e4080cdd757ca6df499f9f8328e'],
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
