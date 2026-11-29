import { CATALOGO_PADRAO, type Catalogo, type Chapa } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import type { LinhaLista } from './listaPecas.ts';
import { planoDeCorte, type PecaParaCorte } from './planoCorte.ts';
import {
  KERF_PADRAO_MM,
  PRESETS_CHAPA,
  VARIANTES_DE_CORTE,
  configDaChapa,
  erroDaConfig,
  melhorPlanoDeCorte,
  multiplicarLinhas,
  planoDeChapas,
} from './planoChapas.ts';
import {
  CABECALHO_PLANO_CSV_PT,
  listaCorteCsv,
  planoChapasCsv,
  svgDaChapa,
  svgDoPlanoCompleto,
  svgsDoPlano,
  tamanhoDaFonte,
  textoQueCabe,
} from './planoChapasExport.ts';

const MDF: Chapa = { id: 'mdf18', nome: 'MDF 18 mm', material: 'MDF', espessura: 18, largura: 2000, altura: 1000, veio: false, refilo: 0 };
const MDF_VEIO: Chapa = { ...MDF, id: 'mdf15', nome: 'MDF 15 mm', espessura: 15, veio: true };
const CATALOGO: Catalogo = { ...CATALOGO_PADRAO, chapas: [MDF, MDF_VEIO] };

function linha(nome: string, quantidade: number, comprimento: number, largura: number, extra: Partial<LinhaLista> = {}): LinhaLista {
  return {
    nome,
    nomes: [nome],
    papel: 'lateral',
    quantidade,
    comprimento,
    largura,
    espessura: 18,
    chapa: 'mdf18',
    material: null,
    veio: null,
    fita: { c1: null, c2: null, l1: null, l2: null },
    furos: 0,
    rasgos: 0,
    recortes: 0,
    area: (comprimento * largura) / 1e6,
    ids: Array.from({ length: quantidade }, (_, i) => `${nome}${i}`),
    ...extra,
  };
}

const peca = (id: string, comprimento: number, largura: number): PecaParaCorte => ({ id, comprimento, largura, veio: null });

describe('configuração da chapa', () => {
  it('usa o catálogo e o kerf padrão de 4 mm; os ajustes mandam', () => {
    expect(KERF_PADRAO_MM).toBe(4);
    expect(configDaChapa(MDF)).toEqual({ largura: 2000, altura: 1000, refilo: 0, veio: false, kerf: 4 });
    expect(configDaChapa(MDF, { largura: 2440, altura: 1220, refilo: 5, kerf: 3, veio: true }))
      .toEqual({ largura: 2440, altura: 1220, refilo: 5, veio: true, kerf: 3 });
  });

  it('atalhos de tamanho: MDF 2750 × 1850 e compensado 2440 × 1220', () => {
    expect(PRESETS_CHAPA.map((p) => [p.largura, p.altura])).toEqual([[2750, 1850], [2440, 1220]]);
  });

  it('erroDaConfig acusa tamanho, refilo e serra', () => {
    const ok = { largura: 2750, altura: 1850, refilo: 10, veio: true, kerf: 4 };
    expect(erroDaConfig(ok)).toBeNull();
    expect(erroDaConfig({ ...ok, largura: 0 })).toBe('tamanho');
    expect(erroDaConfig({ ...ok, altura: Number.NaN })).toBe('tamanho');
    expect(erroDaConfig({ ...ok, refilo: -1 })).toBe('refilo');
    expect(erroDaConfig({ ...ok, refilo: 925 })).toBe('refilo');
    expect(erroDaConfig({ ...ok, kerf: -0.5 })).toBe('serra');
  });
});

describe('melhorPlanoDeCorte', () => {
  const chapa = { largura: 1000, altura: 500, refilo: 0, veio: false, kerf: 0 };

  it('serra (kerf) tira espaço: duas peças de 500 × 500 cabem sem kerf e não cabem com 4 mm', () => {
    const pecas = [peca('a', 500, 500), peca('b', 500, 500)];
    expect(melhorPlanoDeCorte(pecas, chapa).chapas).toHaveLength(1);
    expect(melhorPlanoDeCorte(pecas, { ...chapa, kerf: 4 }).chapas).toHaveLength(2);
  });

  it('aproveitamento de um caso conhecido: peça que enche a área útil dá 1', () => {
    const plano = melhorPlanoDeCorte([peca('a', 980, 480)], { ...chapa, refilo: 10 });
    expect(plano.chapas).toHaveLength(1);
    expect(plano.aproveitamento).toBeCloseTo(1, 9);
  });

  it('nunca usa mais chapas que o método original e é determinístico', () => {
    const pecas = [
      peca('a', 700, 400), peca('b', 300, 300), peca('c', 450, 200), peca('d', 600, 150),
      peca('e', 380, 380), peca('f', 250, 120), peca('g', 900, 90), peca('h', 520, 260),
    ];
    const original = planoDeCorte(pecas, chapa);
    const melhor = melhorPlanoDeCorte(pecas, chapa);
    expect(melhor.chapas.length).toBeLessThanOrEqual(original.chapas.length);
    expect(melhorPlanoDeCorte(pecas, chapa)).toEqual(melhor);
  });

  it('a variante padrão é a primeira e as 16 são distintas', () => {
    expect(VARIANTES_DE_CORTE).toHaveLength(16);
    expect(VARIANTES_DE_CORTE[0]).toEqual({ ordem: 'area', divisao: 'direita' });
    expect(new Set(VARIANTES_DE_CORTE.map((v) => `${v.ordem}/${v.divisao}`)).size).toBe(16);
  });

  it('o plano sem variante é o do método original (ordem por área, divisão à direita)', () => {
    const pecas = [peca('a', 300, 200), peca('b', 500, 250), peca('c', 100, 100)];
    expect(planoDeCorte(pecas, chapa)).toEqual(planoDeCorte(pecas, chapa, { ordem: 'area', divisao: 'direita' }));
  });
});

describe('planoDeChapas', () => {
  it('quantidade vira unidades: 4 peças de 1000 × 500 enchem uma chapa de 2000 × 1000', () => {
    const plano = planoDeChapas([linha('Prateleira', 4, 1000, 500)], CATALOGO, { mdf18: { kerf: 0 } });
    expect(plano.totalChapas).toBe(1);
    expect(plano.pecasColocadas).toBe(4);
    expect(plano.pecasForaDoPlano).toBe(0);
    expect(plano.aproveitamento).toBeCloseTo(1, 9);
    expect(plano.areaPecasM2).toBeCloseTo(2, 9);
    expect(plano.areaChapasM2).toBeCloseTo(2, 9);
    expect(plano.porChapa[0]!.pecas.map((p) => p.id)).toEqual(['Prateleira #1', 'Prateleira #2', 'Prateleira #3', 'Prateleira #4']);
  });

  it('uma peça de 1000 × 500 numa chapa de 2000 × 1000 aproveita 25%', () => {
    const plano = planoDeChapas([linha('Prateleira', 1, 1000, 500)], CATALOGO, { mdf18: { kerf: 0 } });
    expect(plano.aproveitamento).toBeCloseTo(0.25, 9);
    expect(plano.porChapa[0]!.aproveitamentoBruto).toBeCloseTo(0.25, 9);
  });

  it('o refilo conta como perda no aproveitamento bruto', () => {
    const plano = planoDeChapas([linha('Tampo', 1, 980, 480)], CATALOGO, { mdf18: { largura: 1000, altura: 500, refilo: 10, kerf: 0 } });
    expect(plano.aproveitamento).toBeCloseTo(1, 9);
    expect(plano.porChapa[0]!.aproveitamentoBruto).toBeCloseTo(470400 / 500000, 9);
  });

  it('o kerf do ajuste vale: duas peças de 500 × 500 em 1000 × 500 ocupam 1 chapa sem serra e 2 com 4 mm', () => {
    const base = { largura: 1000, altura: 500, refilo: 0 };
    const linhas = [linha('Fundo', 2, 500, 500)];
    expect(planoDeChapas(linhas, CATALOGO, { mdf18: { ...base, kerf: 0 } }).totalChapas).toBe(1);
    expect(planoDeChapas(linhas, CATALOGO, { mdf18: { ...base, kerf: 4 } }).totalChapas).toBe(2);
    expect(planoDeChapas(linhas, CATALOGO, { mdf18: base }).totalChapas).toBe(2);
  });

  it('o veio trava a rotação: 900 × 400 com veio no comprimento não cabe numa chapa de 500 × 1000, e cabe com a chapa sem veio', () => {
    const comVeio = linha('Montante', 1, 900, 400, { chapa: 'mdf15', espessura: 15, veio: 'comprimento' });
    const pequena = { largura: 500, altura: 1000, refilo: 0, kerf: 0 };
    // veio ao longo de X: o comprimento (900) fica na horizontal e a chapa só tem 500 de largura
    const travado = planoDeChapas([comVeio], CATALOGO, { mdf15: { ...pequena, veio: true } });
    expect(travado.pecasForaDoPlano).toBe(1);
    expect(travado.totalChapas).toBe(0);
    const livre = planoDeChapas([comVeio], CATALOGO, { mdf15: { ...pequena, veio: false } });
    expect(livre.pecasForaDoPlano).toBe(0);
    expect(livre.totalChapas).toBe(1);
    expect(livre.porChapa[0]!.plano.chapas[0]!.posicoes[0]!.girada).toBe(true);
  });

  it('veio na largura obriga a girar numa chapa com veio', () => {
    const l = linha('Travessa', 1, 600, 300, { chapa: 'mdf15', espessura: 15, veio: 'largura' });
    const plano = planoDeChapas([l], CATALOGO, { mdf15: { refilo: 0, kerf: 0 } });
    const posicao = plano.porChapa[0]!.plano.chapas[0]!.posicoes[0]!;
    expect(posicao.girada).toBe(true);
    expect([posicao.w, posicao.h]).toEqual([300, 600]);
  });

  it('chapas separadas na ordem do catálogo; linha sem chapa do catálogo vai para semChapa', () => {
    const linhas = [
      linha('A', 1, 300, 200, { chapa: 'mdf15', espessura: 15 }),
      linha('B', 1, 300, 200),
      linha('C', 1, 300, 200, { chapa: null, material: 'vidro' }),
      linha('D', 1, 300, 200, { chapa: 'inexistente' }),
    ];
    const plano = planoDeChapas(linhas, CATALOGO);
    expect(plano.porChapa.map((c) => c.chapaId)).toEqual(['mdf18', 'mdf15']);
    expect(plano.semChapa.map((l) => l.nome)).toEqual(['C', 'D']);
    expect(plano.totalChapas).toBe(2);
  });

  it('configuração inválida: nada é cortado e todas as peças ficam fora', () => {
    const plano = planoDeChapas([linha('A', 2, 300, 200)], CATALOGO, { mdf18: { refilo: 600 } });
    expect(plano.porChapa[0]!.erro).toBe('refilo');
    expect(plano.totalChapas).toBe(0);
    expect(plano.pecasForaDoPlano).toBe(2);
    expect(plano.porChapa[0]!.plano.naoCouberam).toEqual([0, 1]);
  });

  it('lista vazia: plano vazio', () => {
    const plano = planoDeChapas([], CATALOGO);
    expect(plano).toEqual({
      porChapa: [], totalChapas: 0, pecasColocadas: 0, pecasForaDoPlano: 0, areaPecasM2: 0, areaChapasM2: 0, aproveitamento: 0, semChapa: [],
    });
  });

  it('é determinístico: a mesma lista dá o mesmo plano', () => {
    const linhas = [linha('A', 5, 700, 400), linha('B', 3, 350, 300), linha('C', 7, 900, 90), linha('D', 2, 600, 590)];
    const um = planoDeChapas(linhas, CATALOGO, { mdf18: { kerf: 4 } });
    const dois = planoDeChapas(linhas, CATALOGO, { mdf18: { kerf: 4 } });
    expect(dois).toEqual(um);
    expect(JSON.stringify(dois)).toBe(JSON.stringify(um));
  });

  it('nenhuma peça fica sobreposta nem fora da área útil (com serra de 4 mm)', () => {
    const linhas = [linha('A', 6, 700, 400), linha('B', 4, 350, 300), linha('C', 8, 900, 90)];
    const plano = planoDeChapas(linhas, CATALOGO, { mdf18: { refilo: 10, kerf: 4 } });
    const config = plano.porChapa[0]!.config;
    for (const chapa of plano.porChapa[0]!.plano.chapas) {
      const ps = chapa.posicoes;
      for (const q of ps) {
        expect(q.x).toBeGreaterThanOrEqual(config.refilo);
        expect(q.y).toBeGreaterThanOrEqual(config.refilo);
        expect(q.x + q.w).toBeLessThanOrEqual(config.largura - config.refilo);
        expect(q.y + q.h).toBeLessThanOrEqual(config.altura - config.refilo);
      }
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i]!;
          const b = ps[j]!;
          const folgaX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
          const folgaY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
          expect(Math.max(folgaX, folgaY)).toBeGreaterThanOrEqual(4 - 1e-9);
        }
      }
    }
    expect(plano.pecasColocadas).toBe(18);
  });
});

describe('multiplicarLinhas', () => {
  it('soma quantidades e repete os ids sem alterar a entrada', () => {
    const original = [linha('A', 2, 300, 200)];
    const tres = multiplicarLinhas(original, 3);
    expect(tres[0]!.quantidade).toBe(6);
    expect(tres[0]!.ids).toHaveLength(6);
    expect(original[0]!.quantidade).toBe(2);
    expect(multiplicarLinhas(original, 0)).toEqual([]);
    expect(multiplicarLinhas(original, 1)[0]!.quantidade).toBe(2);
  });
});

describe('exportação', () => {
  it('CSV da lista de corte: cabeçalho, nome da chapa, material, fita por lado e decimais com vírgula', () => {
    const l = linha('Lateral', 2, 764, 560, { veio: 'comprimento', fita: { c1: 'pvc', c2: null, l1: null, l2: 'pvc' } });
    expect(listaCorteCsv([l], CATALOGO).split('\n')).toEqual([
      'Chapa;Material;Qtd;Peça;Comprimento;Largura;Espessura;Veio;Fita C1;Fita C2;Fita L1;Fita L2',
      'MDF 18 mm;MDF;2;Lateral;764;560;18;comprimento;pvc;;;pvc',
    ]);
    const fracionada = linha('Régua; fina', 1, 12.5, 40, { chapa: null, material: 'pinus' });
    expect(listaCorteCsv([fracionada], CATALOGO).split('\n')[1]).toBe(';pinus;1;"Régua; fina";12,5;40;18;;;;;');
  });

  it('CSV do plano: posição do canto superior esquerdo da peça', () => {
    const l = linha('Prateleira', 1, 1000, 500, { veio: 'comprimento' });
    const plano = planoDeChapas([l], CATALOGO, { mdf18: { kerf: 0, veio: true } });
    expect(planoChapasCsv(plano).split('\n')).toEqual([
      CABECALHO_PLANO_CSV_PT.join(';'),
      'MDF 18 mm;1;Prateleira #1;0;500;1000;500;0',
    ]);
  });

  it('CSV do plano lista as peças que não couberam com o número da chapa vazio', () => {
    const plano = planoDeChapas([linha('Grande', 1, 3000, 1500)], CATALOGO, { mdf18: { kerf: 0 } });
    expect(planoChapasCsv(plano).split('\n')[1]).toBe('MDF 18 mm;;Grande #1;;;3000;1500;');
  });

  it('SVG da chapa: viewBox com título e rodapé, peça rotulada e texto escapado', () => {
    const plano = planoDeChapas([linha('A&B', 1, 1000, 500)], CATALOGO, { mdf18: { kerf: 0 } });
    const svg = svgDaChapa(plano.porChapa[0]!, 0);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2000 1160"')).toBe(true);
    expect(svg).toContain('MDF 18 mm — chapa 1');
    expect(svg).toContain('A&amp;B #1');
    expect(svg).toContain('1000 × 500');
    expect(svg).toContain('Aproveitamento 25%');
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svgDaChapa(plano.porChapa[0]!, 5)).toBe('');
  });

  it('um SVG por chapa cortada, com nomes numerados, e o completo empilha todas', () => {
    const plano = planoDeChapas([linha('Fundo', 3, 1500, 1000)], CATALOGO, { mdf18: { kerf: 0 } });
    expect(plano.totalChapas).toBe(3);
    const svgs = svgsDoPlano(plano);
    expect(svgs.map((s) => s.nome)).toEqual(['mdf18-01', 'mdf18-02', 'mdf18-03']);
    expect(svgs.every((s) => s.svg.startsWith('<svg'))).toBe(true);
    const completo = svgDoPlanoCompleto(plano);
    expect(completo.match(/chapa [123]</g)).toHaveLength(3);
    expect(svgDoPlanoCompleto(planoDeChapas([], CATALOGO))).toBe('');
  });

  it('rótulo: fonte limitada e texto cortado com reticências', () => {
    expect(tamanhoDaFonte(1000, 500)).toBe(44);
    expect(tamanhoDaFonte(40, 400)).toBe(14);
    expect(textoQueCabe('abc', 20, 20)).toBe('');
    expect(textoQueCabe('Lateral esquerda', 100, 20)).toBe('Lateral …');
    expect(textoQueCabe('Base', 400, 20)).toBe('Base');
  });
});
