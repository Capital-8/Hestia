import { afterEach, describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, type Familia } from '@hestia/model';
import { direcaoDoDeslocamento } from './alinhamentoExcentrica.ts';
import { posicionarConexao, type ConexaoEncontro } from './posicaoConexao.ts';
import { resolverFamilia } from './resolver.ts';
import { alinhamentoDoTipo, definirAlinhamentoExcentrica, TIPOS_TUBULACAO, tipoDaFamiliaDeTubo, tipoTemAlinhamentoExcentrica } from './tiposTubulacao.ts';

/*
 * Redução EXCÊNTRICA com alinhamento (ficha B6b). O deslocamento sai do catálogo (posição da ligação menor, Dx = (De - Db) / 2) e o lado
 * ('fundo' ou 'topo') do campo `alinhamentoExcentrica` do tipo de tubulação. Convenção: 'fundo' = geratriz comum embaixo = o eixo do tubo
 * MENOR fica Dx ABAIXO do eixo do maior; 'topo' = Dx ACIMA. Ver `alinhamentoExcentrica.ts`.
 */

const RED = 'fam_krona_esgoto_reducao_excentrica';
const LUVA_RED = 'fam_krona_soldavel_luva_reducao';
const TUBO_ESG = 'fam_krona_esgoto_tubo_corte';

const familia = (id: string): Familia => {
  const f = (BIBLIOTECA_MEP as Familia[]).find((x) => x.id === id);
  if (!f) throw new Error(`família ${id} ausente`);
  return f;
};

/** Dx (mm) do catálogo para o par `maior x menor`: (De - Db) / 2 lido dos valores do tipo da família, não de constante. */
function dxDoCatalogo(maior: number, menor: number): number {
  const f = familia(RED);
  const t = f.tipos.find((x) => new RegExp(`${maior}\\s*x\\s*${menor}$`, 'i').test(x.nome));
  if (!t) throw new Error(`par ${maior}x${menor} ausente`);
  const r = resolverFamilia(f, { tipoId: t.id });
  return ((r.env.De as number) - (r.env.Db as number)) / 2;
}

const reducao = (maior: number, menor: number, dir: [number, number, number], alinhamento?: 'fundo' | 'topo'): ConexaoEncontro => ({ tipo: 'reducao', familiaId: RED, direcoes: [[-dir[0], -dir[1], -dir[2]], dir], diametros: [maior, menor], ...(alinhamento ? { alinhamento } : {}) });
const norma = (v: readonly number[]): number => Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);

afterEach(() => { definirAlinhamentoExcentrica(TUBO_ESG, 'fundo'); });

describe('direção do deslocamento (convenção de sinal)', () => {
  it('horizontal: fundo desce (-z) e topo sobe (+z), em qualquer rumo em planta', () => {
    for (const u of [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0.6, 0.8, 0]] as const) {
      expect(direcaoDoDeslocamento(u, 'fundo')[2]).toBeCloseTo(-1, 9);
      expect(direcaoDoDeslocamento(u, 'topo')[2]).toBeCloseTo(1, 9);
    }
  });

  it('inclinado: perpendicular ao eixo, no plano vertical da direção, fundo = lado de baixo da seção', () => {
    const u: [number, number, number] = [Math.cos(0.1), 0, Math.sin(0.1)];
    const d = direcaoDoDeslocamento(u, 'fundo');
    expect(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]).toBeCloseTo(0, 9);
    expect(d[1]).toBeCloseTo(0, 9);
    expect(d[2]).toBeLessThan(0);
    expect(norma(d)).toBeCloseTo(1, 9);
  });

  it('vertical: sem lado de baixo, vale o eixo X do mundo (fundo = +X, topo = -X)', () => {
    const v = direcaoDoDeslocamento([0, 0, 1], 'fundo');
    expect([v[0], Math.abs(v[1]), Math.abs(v[2])]).toEqual([1, 0, 0]);
    expect(direcaoDoDeslocamento([0, 0, -1], 'topo')[0]).toBeCloseTo(-1, 9);
  });
});

describe('posicionarConexao na redução excêntrica do esgoto', () => {
  it('100 x 75, fundo: o eixo do menor fica Dx do catálogo ABAIXO do eixo do maior; o maior não se desloca', () => {
    const pos = posicionarConexao(familia(RED), [0, 0, 0.5], reducao(100, 75, [1, 0, 0], 'fundo'));
    const dx = dxDoCatalogo(100, 75) / 1000;
    expect(pos?.deslocamentos[0]).toEqual([0, 0, 0]);
    expect(pos?.deslocamentos[1]?.[0]).toBeCloseTo(0, 9);
    expect(pos?.deslocamentos[1]?.[1]).toBeCloseTo(0, 9);
    expect(pos?.deslocamentos[1]?.[2]).toBeCloseTo(-dx, 9);
    expect(dx * 1000).toBeGreaterThan(13);
    expect(dx * 1000).toBeLessThan(13.1);
  });

  it('100 x 75, topo: o eixo do menor fica Dx ACIMA', () => {
    const pos = posicionarConexao(familia(RED), [0, 0, 0.5], reducao(100, 75, [1, 0, 0], 'topo'));
    expect(pos?.deslocamentos[1]?.[2]).toBeCloseTo(dxDoCatalogo(100, 75) / 1000, 9);
  });

  it('o deslocamento é o mesmo com o trecho menor a montante ou a jusante (só depende de qual lado é o menor)', () => {
    const adiante = posicionarConexao(familia(RED), [0, 0, 0], reducao(100, 75, [1, 0, 0], 'fundo'));
    const atras = posicionarConexao(familia(RED), [0, 0, 0], { tipo: 'reducao', familiaId: RED, direcoes: [[1, 0, 0], [-1, 0, 0]], diametros: [75, 100], alinhamento: 'fundo' });
    expect(adiante?.deslocamentos[1]?.[2]).toBeCloseTo(-dxDoCatalogo(100, 75) / 1000, 9);
    expect(atras?.deslocamentos[0]?.[2]).toBeCloseTo(-dxDoCatalogo(100, 75) / 1000, 9);
    expect(atras?.deslocamentos[1]).toEqual([0, 0, 0]);
  });

  it('os pares do catálogo (75x50, 100x50, 100x75, 200x150) deslocam Dx = (De - Db) / 2 de cada tipo', () => {
    for (const [maior, menor] of [[75, 50], [100, 50], [100, 75], [200, 150]] as const) {
      const pos = posicionarConexao(familia(RED), [0, 0, 0], reducao(maior, menor, [1, 0, 0], 'fundo'));
      expect(pos, `${maior}x${menor}`).not.toBeNull();
      expect(norma(pos?.deslocamentos[1] ?? [])).toBeCloseTo(dxDoCatalogo(maior, menor) / 1000, 9);
    }
  });

  it('a porta do menor da peça posicionada cai exatamente em ponto + deslocamento, no eixo do tubo menor', () => {
    const pos = posicionarConexao(familia(RED), [2, 3, 0.5], reducao(100, 75, [0, 1, 0], 'fundo'));
    expect(pos?.z).toBeCloseTo(0.5, 9);
    expect(pos?.deslocamentos[1]?.[2]).toBeLessThan(0);
  });

  it('o recuo da bolsa pequena é AXIAL (a ligação está fora do eixo): C - B do catálogo', () => {
    const f = familia(RED);
    const pos = posicionarConexao(f, [0, 0, 0], reducao(100, 75, [1, 0, 0], 'fundo'));
    const r = resolverFamilia(f, { tipoId: pos?.typeId ?? '' });
    const b = r.ligacoes?.find((l) => l.id === 'b');
    expect(pos?.recuos[1]).toBeCloseTo((b?.posicao[2] ?? 0) - (b?.encaixe?.tipo === 'bolsa' ? b.encaixe.profundidade : 0), 9);
  });

  it('em eixo inclinado o deslocamento é perpendicular ao eixo e de baixo para o menor (fundo)', () => {
    const u: [number, number, number] = [Math.cos(0.05), 0, Math.sin(0.05)];
    const pos = posicionarConexao(familia(RED), [0, 0, 0], reducao(100, 75, u, 'fundo'));
    const d = pos?.deslocamentos[1] ?? [0, 0, 0];
    expect(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]).toBeCloseTo(0, 9);
    expect(d[2]).toBeLessThan(0);
  });

  it('em eixo vertical o deslocamento é horizontal em X', () => {
    const pos = posicionarConexao(familia(RED), [0, 0, 0], reducao(100, 75, [0, 0, 1], 'fundo'));
    const d = pos?.deslocamentos[1] ?? [0, 0, 0];
    expect(d[0]).toBeGreaterThan(0.012);
    expect(d[2]).toBeCloseTo(0, 9);
  });
});

describe('luva de redução soldável (concêntrica): sem deslocamento e com recuo negativo', () => {
  it('32 x 25 e 25 x 20 não deslocam eixo algum, com fundo ou topo', () => {
    for (const [maior, menor] of [[32, 25], [25, 20]] as const) {
      for (const alinhamento of ['fundo', 'topo'] as const) {
        const pos = posicionarConexao(familia(LUVA_RED), [0, 0, 0], { tipo: 'reducao', familiaId: LUVA_RED, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [maior, menor], alinhamento });
        expect(pos, `${maior}x${menor}`).not.toBeNull();
        expect(pos?.deslocamentos.every((d) => norma(d) < 1e-9)).toBe(true);
      }
    }
  });

  it('25 x 20: o recuo da boca grande é NEGATIVO (a ponta do DN 25 entra na bolsa grande) e `recuos` o mantém com sinal', () => {
    const pos = posicionarConexao(familia(LUVA_RED), [0, 0, 0], { tipo: 'reducao', familiaId: LUVA_RED, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [25, 20] });
    expect(pos?.recuos[0]).toBeCloseTo(-0.0186, 6);
    expect(pos?.recuosComSinal[0]).toBeCloseTo(-0.0186, 6);
    expect(pos?.recuos[1]).toBeGreaterThan(0);
  });

  it('o resto das peças segue com recuo limitado a 0 (luva comum de duas bocas)', () => {
    const luva = familia('fam_krona_soldavel_luva');
    const pos = posicionarConexao(luva, [0, 0, 0], { tipo: 'luva', familiaId: luva.id, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [25, 25] });
    expect(pos?.recuos.every((r) => r >= 0)).toBe(true);
  });
});

describe('alinhamento editável por tipo de tubulação', () => {
  it('o esgoto da Krona declara fundo por padrão e o soldável não declara o campo (luva concêntrica)', () => {
    expect(tipoDaFamiliaDeTubo(TUBO_ESG)?.alinhamentoExcentrica).toBe('fundo');
    expect(TIPOS_TUBULACAO.find((t) => t.id === 'krona_soldavel')?.alinhamentoExcentrica).toBeUndefined();
    expect(tipoTemAlinhamentoExcentrica(TUBO_ESG)).toBe(true);
    expect(tipoTemAlinhamentoExcentrica('fam_krona_soldavel_tubo_corte')).toBe(false);
  });

  it('trocar o campo do tipo muda o lado da posição sem passar alinhamento explícito', () => {
    const sem = { tipo: 'reducao', familiaId: RED, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [100, 75] } as ConexaoEncontro;
    expect(posicionarConexao(familia(RED), [0, 0, 0], sem)?.deslocamentos[1]?.[2]).toBeLessThan(0);
    expect(definirAlinhamentoExcentrica(TUBO_ESG, 'topo')).toBe(true);
    expect(alinhamentoDoTipo(tipoDaFamiliaDeTubo(TUBO_ESG))).toBe('topo');
    expect(posicionarConexao(familia(RED), [0, 0, 0], sem)?.deslocamentos[1]?.[2]).toBeGreaterThan(0);
  });

  it('tipo sem o campo recusa a troca (o painel não mostra o seletor)', () => {
    expect(definirAlinhamentoExcentrica('fam_krona_soldavel_tubo_corte', 'topo')).toBe(false);
  });
});
