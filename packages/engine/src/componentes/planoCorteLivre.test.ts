import { CATALOGO_PADRAO, type Catalogo, type Chapa } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import type { LinhaLista } from './listaPecas.ts';
import { listaDePecas } from './listaPecas.ts';
import type { PecaResolvida } from './pecas.ts';
import { planoDeChapas } from './planoChapas.ts';
import {
  CABECALHO_PLANO_CSV_PT,
  planoChapasCsv,
  pontosDoContornoNoSvg,
  svgDaChapa,
  svgDoPlanoCompleto,
  svgsDoPlano,
} from './planoChapasExport.ts';
import { planoDeCorte, pecasParaCorte, type ChapaParaCorte, type PecaParaCorte } from './planoCorte.ts';
import { caixaEnvolventeDaPeca, planoDeCorteLivre } from './planoCorteLivre.ts';

const CH: ChapaParaCorte = { largura: 2750, altura: 1850, refilo: 10, veio: true, kerf: 3 };
const p = (id: string, comprimento: number, largura: number, veio: PecaParaCorte['veio'] = 'comprimento'): PecaParaCorte => ({ id, comprimento, largura, veio });
const comContorno = (id: string, contorno: number[], veio: PecaParaCorte['veio'] = 'livre'): PecaParaCorte => {
  const caixa = caixaEnvolventeDaPeca({ comprimento: 0, largura: 0, contorno });
  return { id, comprimento: caixa.largura, largura: caixa.altura, veio, contorno };
};

/** L de 300 × 200 com 100 de largura nos dois braços: área 40 000 mm². */
const L300 = [0, 0, 300, 0, 300, 100, 100, 100, 100, 200, 0, 200];

describe('plano de corte: regressão das peças retas', () => {
  it('duas peças retas continuam com as posições exatas da guilhotina', () => {
    const pecas = [p('grande', 1000, 800), p('menor', 900, 400)];
    const plano = planoDeCorte(pecas, CH);
    expect(plano).toEqual({
      chapas: [{
        posicoes: [
          { peca: 0, x: 10, y: 10, w: 1000, h: 800, girada: false },
          { peca: 1, x: 1013, y: 10, w: 900, h: 400, girada: false },
        ],
        areaUsada: 1160000,
      }],
      naoCouberam: [],
      areaPecas: 1160000,
      areaChapas: 4995900,
      aproveitamento: 1160000 / 4995900,
    });
  });

  it('peças retas no plano misto mantêm exatamente as posições do plano só delas', () => {
    const retas = [p('grande', 1000, 800), p('menor', 900, 400)];
    const livre = comContorno('livre', [0, 0, 400, 0, 400, 120, 120, 120, 120, 300, 0, 300], 'comprimento');
    const soRetas = planoDeCorte(retas, CH);
    const misto = planoDeCorte([retas[0]!, livre, retas[1]!], CH);
    const semIndice = (q: { x: number; y: number; w: number; h: number; girada: boolean }): object => ({ x: q.x, y: q.y, w: q.w, h: q.h, girada: q.girada });
    expect(misto.chapas[0]!.posicoes.filter((q) => q.peca !== 1).map(semIndice)).toEqual(soRetas.chapas[0]!.posicoes.map(semIndice));
    expect(misto.chapas[1]!.posicoes[0]).toMatchObject({ peca: 1, x: 10, y: 10, w: 400, h: 300, girada: false });
    expect(misto.chapas[1]!.posicoes[0]!.contorno).toEqual(livre.contorno);
  });

  it('planoDeChapas sem contorno continua igual: 4 peças 1000 × 500 enchem 1 chapa 2000 × 1000', () => {
    const catalogo: Catalogo = { ...CATALOGO_PADRAO, chapas: [{ id: 'mdf18', nome: 'MDF 18 mm', material: 'MDF', espessura: 18, largura: 2000, altura: 1000, veio: false, refilo: 0 }] };
    const linha: LinhaLista = { nome: 'Prateleira', nomes: ['Prateleira'], papel: 'prateleira', quantidade: 4, comprimento: 1000, largura: 500, espessura: 18, chapa: 'mdf18', material: null, veio: null, fita: { c1: null, c2: null, l1: null, l2: null }, furos: 0, rasgos: 0, recortes: 0, area: 0.5, ids: ['a', 'b', 'c', 'd'] };
    const plano = planoDeChapas([linha], catalogo, { mdf18: { kerf: 0 } });
    expect(plano.totalChapas).toBe(1);
    expect(plano.pecasColocadas).toBe(4);
    expect(plano.aproveitamento).toBeCloseTo(1, 9);
    expect(plano.porChapa[0]!.plano.chapas[0]!.posicoes).toHaveLength(4);
  });
});

describe('peças com contorno livre', () => {
  it('caixa envolvente conhecida: L de 300 × 200 tem área 40 000 e contorno real preservado', () => {
    const peca = comContorno('L', L300, 'comprimento');
    expect(caixaEnvolventeDaPeca(peca)).toEqual({ largura: 300, altura: 200, area: 40000, contorno: L300 });
    const chapa: ChapaParaCorte = { largura: 1000, altura: 500, refilo: 0, veio: true, kerf: 0 };
    const plano = planoDeCorteLivre([peca], chapa);
    expect(plano.naoCouberam).toEqual([]);
    expect(plano.chapas).toHaveLength(1);
    expect(plano.chapas[0]!.posicoes[0]).toEqual({ peca: 0, x: 0, y: 0, w: 300, h: 200, girada: false, contorno: L300 });
    expect(plano.chapas[0]!.areaUsada).toBe(40000);
    expect(plano.chapas[0]!.areaEnvolventes).toBe(60000);
    expect(plano.chapas[0]!.areaUtil).toBe(500000);
    expect(plano.chapas[0]!.sobra).toBe(460000);
    expect(plano.chapas[0]!.aproveitamento).toBeCloseTo(0.08, 12);
    expect(plano.areaPecas).toBe(40000);
    expect(plano.areaChapas).toBe(500000);
    expect(plano.aproveitamento).toBeCloseTo(0.08, 12);
    expect(plano.sobra).toBe(460000);
  });

  it('margem e serra separam as caixas envolventes: folga = kerf + margem', () => {
    const quad = [0, 0, 200, 0, 200, 100, 0, 100];
    const pecas = [comContorno('a', quad, 'comprimento'), comContorno('b', quad, 'comprimento')];
    const chapa: ChapaParaCorte = { largura: 1000, altura: 500, refilo: 0, veio: true, kerf: 4, margem: 6 };
    const plano = planoDeCorteLivre(pecas, chapa);
    const [a, b] = plano.chapas[0]!.posicoes;
    expect(a).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
    expect(b).toMatchObject({ x: 210, y: 0, w: 200, h: 100 });
    expect(b!.x - (a!.x + a!.w)).toBe(10);
  });

  it('rotação de 90° só acontece quando o veio permite (chapa ou peça livre)', () => {
    const contorno = [0, 0, 800, 0, 800, 300, 0, 300];
    const chapa: ChapaParaCorte = { largura: 400, altura: 900, refilo: 0, veio: true, kerf: 0 };
    const travada: PecaParaCorte = { id: 'travada', comprimento: 800, largura: 300, veio: 'comprimento', contorno };
    const comVeio = planoDeCorte([travada], chapa);
    expect(comVeio.naoCouberam).toEqual([0]);
    expect(comVeio.chapas).toEqual([]);

    const livre = planoDeCorte([{ ...travada, veio: 'livre' }], chapa);
    expect(livre.naoCouberam).toEqual([]);
    expect(livre.chapas[0]!.posicoes[0]).toMatchObject({ x: 0, y: 0, w: 300, h: 800, girada: true });
    expect(livre.chapas[0]!.posicoes[0]!.contorno).toEqual([300, 0, 300, 800, 0, 800, 0, 0]);

    const semVeioNaChapa = planoDeCorte([travada], { ...chapa, veio: false });
    expect(semVeioNaChapa.chapas[0]!.posicoes[0]!.girada).toBe(true);
  });

  it('peça maior que a chapa vira aviso (naoCouberam) sem sair do plano das outras', () => {
    const chapa: ChapaParaCorte = { largura: 1000, altura: 500, refilo: 0, veio: false, kerf: 0 };
    const grande = comContorno('grande', [0, 0, 1200, 0, 1200, 400, 0, 400]);
    const pequena = comContorno('pequena', [0, 0, 200, 0, 200, 100, 0, 100]);
    const plano = planoDeCorteLivre([pequena, grande], chapa);
    expect(plano.naoCouberam).toEqual([1]);
    expect(plano.chapas).toHaveLength(1);
    expect(plano.chapas[0]!.posicoes).toHaveLength(1);
    const misto = planoDeCorte([p('reta', 500, 200, 'livre'), grande, pequena], chapa);
    expect(misto.naoCouberam).toEqual([1]);
    expect(misto.chapas).toHaveLength(2);
    expect(misto.chapas[1]!.posicoes[0]!.peca).toBe(2);
  });

  it('aproveitamento e sobra são a área real das peças sobre a área útil', () => {
    const chapa: ChapaParaCorte = { largura: 1000, altura: 1000, refilo: 0, veio: false, kerf: 0 };
    const pecas = [comContorno('L', L300), comContorno('Q', [0, 0, 200, 0, 200, 200, 0, 200])];
    const plano = planoDeCorteLivre(pecas, chapa);
    expect(plano.areaPecas).toBe(80000);
    expect(plano.areaChapas).toBe(1000000);
    expect(plano.aproveitamento).toBeCloseTo(0.08, 12);
    expect(plano.chapas[0]!.aproveitamento).toBeCloseTo(0.08, 12);
    expect(plano.chapas[0]!.sobra).toBe(920000);
  });

  it('é determinístico: mesma entrada, mesmo plano em JSON', () => {
    let s = 17;
    const r = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
    const pecas: PecaParaCorte[] = [];
    for (let i = 0; i < 24; i++) {
      const w = 150 + Math.floor(r() * 500);
      const h = 100 + Math.floor(r() * 350);
      pecas.push(comContorno(`p${i}`, [0, 0, w, 0, w, h / 2, w / 2, h / 2, w / 2, h, 0, h], r() < 0.5 ? 'livre' : 'comprimento'));
    }
    const chapa: ChapaParaCorte = { largura: 2000, altura: 1000, refilo: 10, veio: true, kerf: 4, margem: 2 };
    const um = planoDeCorte(pecas, chapa);
    const dois = planoDeCorte(pecas, chapa);
    expect(dois).toEqual(um);
    expect(JSON.stringify(dois)).toBe(JSON.stringify(um));
  });

  it('200 peças livres são planejadas em menos de 300 ms', () => {
    const pecas: PecaParaCorte[] = Array.from({ length: 200 }, (_, i) => {
      const w = 180 + (i % 7) * 20;
      const h = 120 + (i % 5) * 15;
      return comContorno(`p${i}`, [0, 0, w, 0, w, h, 0, h]);
    });
    const chapa: ChapaParaCorte = { largura: 2750, altura: 1850, refilo: 10, veio: false, kerf: 4, margem: 2 };
    const t0 = performance.now();
    const plano = planoDeCorte(pecas, chapa);
    const ms = performance.now() - t0;
    const colocadas = plano.chapas.reduce((soma, cortada) => soma + cortada.posicoes.length, 0);
    expect(colocadas + plano.naoCouberam.length).toBe(200);
    expect(ms).toBeLessThan(300);
  });
});

describe('contorno na lista, SVG e CSV', () => {
  const CHAPA: Chapa = { id: 'mdf18', nome: 'MDF 18 mm', material: 'MDF', espessura: 18, largura: 2000, altura: 1000, veio: true, refilo: 0 };
  const CATALOGO: Catalogo = { ...CATALOGO_PADRAO, chapas: [CHAPA] };

  it('listaDePecas leva o contorno em mm e pecasParaCorte o propaga', () => {
    const resolvida: PecaResolvida = {
      id: 'r', nome: 'Recorte', indice: 1, papel: 'painel', eixo: 'z', vazio: false,
      origem: [0, 0, 0], tamanho: [0.6, 0.4], espessura: 0.018, extensao: [0.6, 0.4, 0.018],
      contorno: [0, 0, 0.6, 0, 0.6, 0.15, 0.15, 0.15, 0.15, 0.4, 0, 0.4],
      material: 'mdf18', chapa: 'mdf18', fita: null, veio: 'livre', grupo: null, usinagens: [], deAninhado: null,
    };
    const linha = listaDePecas([resolvida])[0]!;
    expect(linha.contorno).toEqual([0, 0, 600, 0, 600, 150, 150, 150, 150, 400, 0, 400]);
    const pronta = pecasParaCorte([linha]);
    expect(pronta).toHaveLength(1);
    expect(pronta[0]!.contorno).toEqual(linha.contorno);
  });

  it('SVG desenha a caixa envolvente e o contorno real; CSV lista peça, chapa, x, y e rotação', () => {
    const linha = (nome: string, contorno: number[], comprimento: number, largura: number): LinhaLista => ({
      nome, nomes: [nome], papel: 'painel', quantidade: 1, comprimento, largura, espessura: 18,
      chapa: 'mdf18', material: null, veio: 'comprimento', fita: { c1: null, c2: null, l1: null, l2: null },
      furos: 0, rasgos: 0, recortes: 0, area: 0.1, ids: [nome], contorno,
    });
    const linhas = [
      linha('Recorte', [0, 0, 600, 0, 600, 150, 150, 150, 150, 400, 0, 400], 600, 400),
      linha('Grande', [0, 0, 1800, 0, 1800, 800, 0, 800], 1800, 800),
    ];
    const plano = planoDeChapas(linhas, CATALOGO, { mdf18: { kerf: 0, margem: 0 } });
    expect(plano.totalChapas).toBe(2);
    expect(plano.pecasColocadas).toBe(2);
    expect(plano.pecasForaDoPlano).toBe(0);

    const csv = planoChapasCsv(plano).split('\n');
    expect(csv[0]).toBe(CABECALHO_PLANO_CSV_PT.join(';'));
    expect(csv[0]).toBe('Chapa;Nº da chapa;Peça;X;Y;Comprimento;Largura;Girada');
    expect(csv).toHaveLength(3);
    expect(csv[1]).toBe('MDF 18 mm;1;Grande #1;0;200;1800;800;0');
    expect(csv[2]).toBe('MDF 18 mm;2;Recorte #1;0;600;600;400;0');

    const svgs = svgsDoPlano(plano);
    expect(svgs.map((s) => s.nome)).toEqual(['mdf18-01', 'mdf18-02']);
    for (const s of svgs) {
      expect(s.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(s.svg.endsWith('</svg>')).toBe(true);
      expect(s.svg).toContain('<polygon points=');
      expect(s.svg).toContain('<rect');
    }
    expect(svgDaChapa(plano.porChapa[0]!, 1)).toContain('Recorte #1');
    expect(svgDaChapa(plano.porChapa[0]!, 1)).toContain('stroke-dasharray');
    const completo = svgDoPlanoCompleto(plano);
    expect(completo.match(/MDF 18 mm — chapa [12]</g)).toHaveLength(2);
    expect(pontosDoContornoNoSvg({ x: 0, y: 0, w: 600, h: 400, contorno: [0, 0, 600, 0, 600, 150, 150, 150, 150, 400, 0, 400] }, 1000))
      .toBe('0,1000 600,1000 600,850 150,850 150,600 0,600');
  });
});
