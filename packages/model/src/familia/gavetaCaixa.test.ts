import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, garantirCaixaria } from './caixaria.ts';
import { preencherVao } from './caixariaEstrutura.ts';
import { afim } from './caixariaAfim.ts';
import { tentar } from './expressao.ts';
import { desenharGavetasNaFachada } from './fachadaGaveta.ts';
import {
  ALTURA_FRENTE_INTERNA_BAIXA_MM,
  COMPRIMENTOS_CORREDICA_MM,
  corredicaParaProfundidade,
  dimensoesDaGaveta,
  pecasDaGaveta,
  profCaixaLegado,
  profCaixaPorCorredica,
  profUtilAfim,
  REGRA_GAVETA_INTERNA,
} from './gavetaCaixa.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { Familia, Peca } from './tipos.ts';

/*
 * Rotina única da caixa de gaveta (E4). Valores LITERAIS, calculados à mão: família padrão L 800, A 720, P 560, MDF 18 (esp 18),
 * base_topo, fundo encaixado 6 mm com recuo 15. Vão da raiz: x de 18 a 782 (764 mm), z de 18 a 702 (684 mm), y de 0 a 539
 * (P - 21). Profundidade útil = 539 - 50 = 489 mm; corrediça de 450.
 */

const ENV = { L: 800, A: 720, P: 560, esp: 18 };

function val(expr: string): number {
  const r = tentar(expr, ENV);
  if (!r.ok) throw new Error(`fórmula inválida: ${expr} (${r.erro.message})`);
  return Number(r.valor);
}

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (p === undefined) throw new Error(`peça ${id} não existe`);
  return p;
};
const origem = (p: Peca): number[] => p.origem.map(val);
const tamanho = (p: Peca): number[] => p.tamanho.map(val);

describe('dimensões da caixa de gaveta (números)', () => {
  it('vão de 764 mm, frente de 237 mm, profundidade de 539 mm', () => {
    const d = dimensoesDaGaveta({ larguraVaoMm: 764, alturaFrenteMm: 237, profundidadeVaoMm: 539, espMm: 18 });
    expect(d).toEqual({
      larguraInternaMm: 764,
      larguraExternaCaixaMm: 738,
      larguraCaixaMm: 702,
      alturaCaixaMm: 197,
      profundidadeUtilMm: 489,
      corredicaMm: 450,
      profundidadeCaixaMm: 450,
    });
  });

  it('gaveta interna: caixa 20 mm mais baixa que o espaço', () => {
    const d = dimensoesDaGaveta({ larguraVaoMm: 764, alturaFrenteMm: 225, profundidadeVaoMm: 519, espMm: 18, regra: REGRA_GAVETA_INTERNA });
    expect(d.alturaCaixaMm).toBe(205);
    expect(d.profundidadeUtilMm).toBe(469);
    expect(d.corredicaMm).toBe(450);
  });

  it('altura máxima limita a caixa', () => {
    const d = dimensoesDaGaveta({ larguraVaoMm: 764, alturaFrenteMm: 238, profundidadeVaoMm: 539, espMm: 18, alturaMaxMm: 155 });
    expect(d.alturaCaixaMm).toBe(155);
  });

  it('corrediça: o maior comprimento de mercado que cabe, de 250 a 550', () => {
    expect(COMPRIMENTOS_CORREDICA_MM).toEqual([250, 300, 350, 400, 450, 500, 550]);
    expect(corredicaParaProfundidade(489)).toBe(450);
    expect(corredicaParaProfundidade(500)).toBe(500);
    expect(corredicaParaProfundidade(250)).toBe(250);
    expect(corredicaParaProfundidade(249)).toBeNull();
    expect(corredicaParaProfundidade(1000)).toBe(550);
  });

  it('profundidade útil menor que 250: nenhuma corrediça cabe e a caixa fica com 250', () => {
    const d = dimensoesDaGaveta({ larguraVaoMm: 764, alturaFrenteMm: 237, profundidadeVaoMm: 290, espMm: 18 });
    expect(d.profundidadeUtilMm).toBe(240);
    expect(d.corredicaMm).toBeNull();
    expect(d.profundidadeCaixaMm).toBe(250);
  });

  it('as fórmulas de profundidade dão o mesmo que os números (P 560 e P 700)', () => {
    const util = profUtilAfim(afim(0, 0, 0), afim(1, 0, -21));
    const f = profCaixaPorCorredica(util);
    expect(val(f)).toBe(450);
    const r700 = tentar(f, { ...ENV, P: 700 });
    expect(r700.ok && Number(r700.valor)).toBe(550);
    const r300 = tentar(f, { ...ENV, P: 300 });
    expect(r300.ok && Number(r300.valor)).toBe(250);
    // Gaveta por espaço antiga: min(500, útil).
    expect(val(profCaixaLegado(util))).toBe(489);
  });
});

describe('pecasDaGaveta: a rotina única', () => {
  const caixa = { x0: afim(0, 1, 0), x1: afim(1, -1, 0), y0: afim(0, 0, 0), profCaixa: '450', z: '22', h: '197', zFundo: '30' };
  const ids = { latE: 'a', latD: 'b', tras: 'c', fundo: 'd' };
  const nomes = { latE: 'A', latD: 'B', tras: 'C', fundo: 'D' };

  it('sem frente interna: laterais, traseira e fundo até a frente (como a gaveta por espaço sempre foi)', () => {
    const p = pecasDaGaveta({ ids, nomes, grupo: 'g', caixa });
    expect(p.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(p[0]!.origem).toEqual(['esp + 13', '0', '22']);
    expect(p[1]!.origem).toEqual(['L - 2 * esp - 13', '0', '22']);
    expect(p[2]!.origem).toEqual(['2 * esp + 13', '450 - esp', '22']);
    expect(p[2]!.tamanho).toEqual(['L - 4 * esp - 26', '197']);
    expect(p[3]!.origem).toEqual(['2 * esp + 13', '0', '30']);
    expect(p[3]!.tamanho).toEqual(['L - 4 * esp - 26', '450 - esp']);
  });

  it('com frente interna: o fundo fica entre a frente interna e a traseira', () => {
    const p = pecasDaGaveta({
      ids: { ...ids, frenteInterna: 'e' },
      nomes: { ...nomes, frenteInterna: 'E' },
      grupo: 'g',
      caixa: { ...caixa, frenteInternaH: '197' },
    });
    expect(p.map((x) => x.id)).toEqual(['a', 'b', 'e', 'c', 'd']);
    expect(p[2]!.origem).toEqual(['2 * esp + 13', '0', '22']);
    expect(p[2]!.tamanho).toEqual(['L - 4 * esp - 26', '197']);
    expect(p[4]!.origem).toEqual(['2 * esp + 13', 'esp', '30']);
    expect(p[4]!.tamanho).toEqual(['L - 4 * esp - 26', '450 - 2 * esp']);
  });

  it('com frente de fachada (gaveta por espaço): a frente vem primeiro, com repetir', () => {
    const p = pecasDaGaveta({
      ids: { ...ids, frente: 'f' },
      nomes: { ...nomes, frente: 'F' },
      grupo: 'g',
      repetir: '3',
      frente: { x: '2', y: '-18', z: '2', w: 'L - 4', h: '200' },
      caixa,
    });
    expect(p.map((x) => x.id)).toEqual(['f', 'a', 'b', 'c', 'd']);
    expect(p.every((x) => x.repetir === '3')).toBe(true);
    expect(p[0]!.papel).toBe('frente_gaveta');
  });
});

describe('gaveta por espaço e gaveta da fachada: mesma regra', () => {
  it('largura, laterais e traseira têm as MESMAS fórmulas nas duas', () => {
    const espaco = criarFamiliaCaixaria();
    expect(preencherVao(espaco, 'raiz', { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' })).toBeNull();
    const fachada = criarFamiliaCaixaria();
    const r = desenharGavetasNaFachada(garantirCaixaria(fachada), { x0: 0, x1: 800, z0: 0, z1: 720 }, { quantidade: 1 }, { L: 800, A: 720, esp: 18 });
    expect(r.erro).toBeNull();
    sincronizarCaixaria(fachada);

    const a = { latE: peca(espaco, 'cx_gav_latE_raiz'), latD: peca(espaco, 'cx_gav_latD_raiz'), tras: peca(espaco, 'cx_gav_tras_raiz') };
    const b = { latE: peca(fachada, 'cx_gav_gaveta_1_1_latE'), latD: peca(fachada, 'cx_gav_gaveta_1_1_latD'), tras: peca(fachada, 'cx_gav_gaveta_1_1_tras') };
    expect(b.latE.origem[0]).toBe(a.latE.origem[0]);
    expect(b.latD.origem[0]).toBe(a.latD.origem[0]);
    expect(b.tras.origem[0]).toBe(a.tras.origem[0]);
    expect(b.tras.tamanho[0]).toBe(a.tras.tamanho[0]);
    expect(b.latE.espessura).toBe(a.latE.espessura);
    expect(b.latE.material).toBe(a.latE.material);
    // Valores: lateral esquerda em 31 mm, direita em 751 mm, traseira de 702 mm de largura.
    expect([val(a.latE.origem[0]), val(a.latD.origem[0]), val(a.tras.tamanho[0])]).toEqual([31, 751, 702]);
  });

  it('a gaveta por espaço antiga continua com min(500, útil) e sem frente interna', () => {
    const f = criarFamiliaCaixaria();
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' })).toBeNull();
    const lat = peca(f, 'cx_gav_latE_raiz');
    expect(lat.tamanho[0]).toBe('min(500, P - 71)');
    expect(val(lat.tamanho[0]!)).toBe(489);
    expect(f.pecas.some((p) => p.id.startsWith('cx_gav_fint_'))).toBe(false);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_corredica_raiz')?.nome).toBe('Corrediça telescópica');
  });
});

describe('gaveta interna sem frente (atrás de porta)', () => {
  function interna(opcoes: { quantidade: number; recuo?: number; frenteBaixa?: boolean }): Familia {
    const f = criarFamiliaCaixaria();
    expect(
      preencherVao(f, 'raiz', {
        tipo: 'gavetas',
        quantidade: opcoes.quantidade,
        montagem: 'embutida',
        interna: { ...(opcoes.recuo !== undefined ? { recuo: opcoes.recuo } : {}), ...(opcoes.frenteBaixa !== undefined ? { frenteBaixa: opcoes.frenteBaixa } : {}) },
      }),
    ).toBeNull();
    return f;
  }

  it('2 gavetas: sem frente aparente, recuadas 20 mm, caixa de 319 mm e corrediça de 450', () => {
    const f = interna({ quantidade: 2 });
    expect(f.pecas.some((p) => p.papel === 'frente_gaveta')).toBe(false);
    // Vão de 684 mm (z 18 a 702): cada espaço tem 342 mm, menos 3 mm de folga = 339; caixa = 339 - 20 = 319; base 10 mm acima.
    const lat = peca(f, 'cx_gav_latE_raiz_1');
    expect(origem(lat)).toEqual([31, 20, 29.5]);
    expect(tamanho(lat)).toEqual([450, 319]);
    expect(origem(peca(f, 'cx_gav_latD_raiz_1'))[0]).toBe(751);
    const fint = peca(f, 'cx_gav_fint_raiz_1');
    expect(fint.papel).toBe('painel');
    expect(origem(fint)).toEqual([49, 20, 29.5]);
    expect(tamanho(fint)).toEqual([702, 319]);
    expect(origem(peca(f, 'cx_gav_tras_raiz_1'))).toEqual([49, 452, 29.5]);
    const fundo = peca(f, 'cx_gav_fundo_raiz_1');
    expect(origem(fundo)).toEqual([49, 38, 37.5]);
    expect(tamanho(fundo)).toEqual([702, 414]);
    // Segunda gaveta: base em 18 + 342 + 1,5 + 10 = 371,5 e topo em 690,5 (abaixo do topo do vão, 702).
    expect(origem(peca(f, 'cx_gav_latE_raiz_2'))[2]).toBe(371.5);
    const ferro = f.ferragens.find((g) => g.id === 'cx_fer_corredica_raiz');
    expect(ferro).toMatchObject({ nome: 'Corrediça telescópica 450', codigo: 'cor_telescopica_450', quantidade: '2' });
    expect(f.ferragens.some((g) => g.nome === 'Puxador')).toBe(false);
  });

  it('frente interna baixa: 100 mm em vez de 319 mm', () => {
    const f = interna({ quantidade: 2, frenteBaixa: true });
    expect(ALTURA_FRENTE_INTERNA_BAIXA_MM).toBe(100);
    expect(tamanho(peca(f, 'cx_gav_fint_raiz_1'))[1]).toBe(100);
    expect(tamanho(peca(f, 'cx_gav_latE_raiz_1'))[1]).toBe(319);
  });

  it('recuo de 50 mm para porta de correr: a caixa começa em y 50 e a corrediça cai para 450 ou menos', () => {
    const f = interna({ quantidade: 1, recuo: 50 });
    const lat = peca(f, 'cx_gav_latE_raiz_1');
    expect(origem(lat)[1]).toBe(50);
    // Útil = 539 - 50 - 50 = 439: a corrediça é a de 400.
    expect(tamanho(lat)[0]).toBe(400);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_corredica_raiz')?.nome).toBe('Corrediça telescópica 400');
  });

  it('recuo fora de 0 a 200 mm é recusado', () => {
    const f = criarFamiliaCaixaria();
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 1, montagem: 'embutida', interna: { recuo: 300 } })).toBe('recuo da gaveta interna de 0 a 200 mm');
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 1, montagem: 'embutida', interna: { recuo: 0 } })).toBeNull();
  });
});
