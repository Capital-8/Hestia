import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDasPecas } from './malha.ts';
import { caixaEnvolvente } from './medidas.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Decoração da Biblioteca (ficha W77a): cada família resolve sem erro, gera geometria leve (malha de prismas) e cai na
 * caixa nominal esperada. Valores são LITERAIS (calculados à mão a partir dos parâmetros), nunca lidos do código testado.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

/** Peças que se atravessam (volume de interseção > 0) — o mesmo critério da bateria geral. */
function atravessada(pecas: readonly PecaResolvida[]): string {
  const ps = pecas.filter((p) => !p.vazio);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i]!;
    const b = ps[j]!;
    const ix = Math.min(a.origem[0] + a.extensao[0], b.origem[0] + b.extensao[0]) - Math.max(a.origem[0], b.origem[0]);
    const iy = Math.min(a.origem[1] + a.extensao[1], b.origem[1] + b.extensao[1]) - Math.max(a.origem[1], b.origem[1]);
    const iz = Math.min(a.origem[2] + a.extensao[2], b.origem[2] + b.extensao[2]) - Math.max(a.origem[2], b.origem[2]);
    if (ix > 1e-9 && iy > 1e-9 && iz > 1e-9) return `${a.id}#${a.indice} x ${b.id}#${b.indice}`;
  }
  return '';
}

function resolver(id: string, tipoId?: string, valores: Record<string, Valor> = {}): PecaResolvida[] {
  const familia = biblioteca(id);
  expect(familia, `${id} na biblioteca`).toBeDefined();
  const r = resolverFamilia(familia!, { ...(tipoId ? { tipoId } : {}), valores, biblioteca });
  expect(r.erros, id).toEqual([]);
  expect(r.pecas.length, `${id} sem peças`).toBeGreaterThan(0);
  expect(atravessada(r.pecas), `${id}: peças atravessadas`).toBe('');
  for (const peca of r.pecas) expect(peca.origem[2], `${id}/${peca.id}: abaixo do piso`).toBeGreaterThanOrEqual(-1e-6);
  return r.pecas;
}

const triangulos = (pecas: readonly PecaResolvida[]): number => malhaDasPecas(pecas).solidas.indices.length / 3;

describe('decoração: cada tipo resolve limpo e a malha é leve', () => {
  const ESPERADOS: ReadonlyArray<readonly [string, number]> = [
    ['fam_planta_vaso', 232],
    ['fam_quadro', 60],
    ['fam_tapete', 12],
    ['fam_almofadas', 24],
    ['fam_manta', 48],
    ['fam_livros', 120],
    ['fam_cortina', 136],
  ];

  for (const [id, esperado] of ESPERADOS) {
    it(`${id}: tipo padrão tem ${esperado} triângulos (literal)`, () => {
      const pecas = resolver(id);
      expect(triangulos(pecas)).toBe(esperado);
    });

    it(`${id}: todos os tipos resolvem e ficam abaixo de 400 triângulos`, () => {
      const familia = biblioteca(id)!;
      for (const tipo of familia.tipos) {
        const pecas = resolver(id, tipo.id);
        const t = triangulos(pecas);
        expect(t, `${id}/${tipo.id}`).toBeGreaterThan(0);
        expect(t, `${id}/${tipo.id}`).toBeLessThanOrEqual(400);
      }
    });
  }
});

describe('decoração: caixas nominais (± 1 mm)', () => {
  const CAIXAS: ReadonlyArray<readonly [string, string | undefined, Record<string, Valor>, number, number, number]> = [
    ['fam_planta_vaso', 'mesa', {}, 0.34, 0.34, 0.48],
    ['fam_planta_vaso', 'grande', {}, 0.95, 0.95, 1.7],
    ['fam_quadro', 'medio', {}, 0.5, 0.04, 0.7],
    ['fam_quadro', 'grande', {}, 0.8, 0.04, 1.0],
    ['fam_tapete', 'sala', {}, 2.0, 1.4, 0.01],
    ['fam_tapete', 'redondo200', {}, 2.0, 2.0, 0.01],
    ['fam_almofadas', 'duas', {}, 0.9, 0.14, 0.45],
    ['fam_almofadas', 'tres', {}, 1.35, 0.14, 0.45],
    ['fam_manta', 'sofa', {}, 1.2, 0.6, 0.12],
    ['fam_livros', 'prateleira600', {}, 0.6, 0.2, 0.24],
    ['fam_livros', 'prateleira300', {}, 0.3, 0.16, 0.2],
    ['fam_cortina', 'janela', {}, 1.4, 0.12, 2.2],
  ];

  for (const [id, tipo, valores, l, p, a] of CAIXAS) {
    it(`${id}${tipo ? ` (${tipo})` : ''} = ${l} × ${p} × ${a} m`, () => {
      const caixa = caixaEnvolvente(resolver(id, tipo, valores))!;
      expect(caixa.min[0]).toBeCloseTo(0, 3);
      expect(caixa.min[1]).toBeCloseTo(0, 3);
      expect(caixa.min[2]).toBeCloseTo(0, 3);
      expect(caixa.max[0]).toBeCloseTo(l, 3);
      expect(caixa.max[1]).toBeCloseTo(p, 3);
      expect(caixa.max[2]).toBeCloseTo(a, 3);
    });
  }
});

describe('decoração: detalhes literais', () => {
  it('planta: vaso octogonal de 300 mm, haste no centro e quatro folhas de 3 mm por nível', () => {
    const pecas = resolver('fam_planta_vaso');
    const vaso = pecas.find((p) => p.id === 'vaso')!;
    expect(vaso.material).toBe('mat_terracota');
    expect(vaso.extensao).toEqual([0.3, 0.3, 0.36]);
    expect(vaso.contorno).toHaveLength(16);
    expect(pecas.find((p) => p.id === 'haste')!.material).toBe('mat_carvalho_claro');
    const folhas = pecas.filter((p) => p.id.startsWith('folha'));
    expect(folhas).toHaveLength(16);
    for (const folha of folhas) {
      expect(folha.material).toBe('mat_azul_petroleo');
      expect(folha.extensao[2]).toBeCloseTo(0.003, 6);
    }
    // Primeiro nível: a folha da direita começa na borda da haste (0,340 m) e chega à borda da folhagem (0,650 m).
    const direita1 = pecas.find((p) => p.id === 'folhaDireita' && p.indice === 1)!;
    expect(direita1.origem[0]).toBeCloseTo(0.34, 3);
    expect(direita1.extensao[0]).toBeCloseTo(0.31, 3);
    expect(direita1.origem[2]).toBeCloseTo(0.3785, 3);
  });

  it('quadro: moldura madeira ou preta em quatro barras e arte lisa de 4 mm', () => {
    const madeira = resolver('fam_quadro');
    expect(madeira.map((p) => p.id)).toEqual([
      'molduraInf_madeira',
      'molduraSup_madeira',
      'molduraEsq_madeira',
      'molduraDir_madeira',
      'arte',
    ]);
    for (const barra of madeira.filter((p) => p.id.startsWith('moldura'))) expect(barra.material).toBe('mat_carvalho_claro');
    expect(madeira.find((p) => p.id === 'arte')).toMatchObject({ material: 'mat_branco_gelo', espessura: 0.004 });
    const preta = resolver('fam_quadro', 'medio', { acabamento: 'preta' });
    expect(preta.filter((p) => p.id.startsWith('moldura')).every((p) => p.material === 'mat_preto_fosco')).toBe(true);
  });

  it('tapete redondo: polígono de 32 lados com 10 mm de espessura', () => {
    const pecas = resolver('fam_tapete', 'redondo200');
    expect(pecas).toHaveLength(1);
    expect(pecas[0]!.contorno).toHaveLength(64);
    expect(pecas[0]!.espessura).toBeCloseTo(0.01, 6);
    expect(pecas[0]!.material).toBe('mat_tecido_linho');
  });

  it('livros: 8 de pé (altura alternada 240/172,8 mm) mais 2 deitados', () => {
    const pecas = resolver('fam_livros', 'prateleira600');
    const altos = pecas.filter((p) => p.id === 'livroAlto');
    const baixos = pecas.filter((p) => p.id === 'livroBaixo');
    const deitados = pecas.filter((p) => p.id === 'livroDeitado');
    expect([altos.length, baixos.length, deitados.length]).toEqual([4, 4, 2]);
    expect(altos[0]!.extensao[2]).toBeCloseTo(0.24, 6);
    expect(baixos[0]!.extensao[2]).toBeCloseTo(0.1728, 6);
    expect(altos[0]!.extensao[0]).toBeCloseTo(0.04825, 6);
    expect(deitados[0]!.origem).toEqual([0.42, 0.02, 0]);
    expect(deitados[1]!.origem[2]).toBeCloseTo(0.05, 6);
  });

  it('cortina: varão octogonal e nove pregas alternadas em profundidade', () => {
    const pecas = resolver('fam_cortina', 'janela');
    const varao = pecas.find((p) => p.id === 'varao')!;
    expect(varao.material).toBe('mat_metal_escovado');
    expect(varao.contorno).toHaveLength(16);
    expect(varao.origem[2]).toBeCloseTo(2.17, 3);
    const pregas = pecas.filter((p) => p.id === 'prega');
    expect(pregas).toHaveLength(9);
    expect(pregas.map((p) => p.origem[1])).toEqual([0, 0.102, 0, 0.102, 0, 0.102, 0, 0.102, 0]);
    expect(pregas[0]!.espessura).toBeCloseTo(0.018, 6);
  });
});
