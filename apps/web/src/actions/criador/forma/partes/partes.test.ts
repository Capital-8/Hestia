import { describe, expect, it } from 'vitest';
import { bancada } from '../../apoioTeste.ts';
import { definirCodecs, limparReferencias, mapas } from '../sessao.ts';
import { vistaAjustada } from '../conferencia/camera.ts';
import { camerasJuntas } from './camerasJuntas.ts';
import type { VistaPronta } from './conferirPartes.ts';
import type { CorpoVisto } from '../conferencia/tipos.ts';
import type { Ajuste } from '../conferencia/camera.ts';
import { pecaDisputada } from './incoerencia.ts';
import { medeNoEixo, nomeBase } from './cobertura.ts';
import { avisosDeVersao, foraNaFoto } from './versao.ts';
import type { Mapa } from './mapa.ts';
import { recusa, type Placar } from './decisao.ts';
import { ajustarForma, momentos } from './formaSimples.ts';
import { formaDe, irregular, pioraDeForma } from './forma.ts';

interface Saida {
  avisos: { parte?: string; aviso: string }[];
  partes: { nome: string; borda: number }[];
}
interface Conferencia {
  texto: string[];
  vistas: { confiavel: boolean; semParte: string[]; partes: { parte: string; situacao: string; coincidencia: number; largura: number; altura: number }[] }[];
}

/** Foto de um armário visto de frente: corpo claro com duas portas escuras (400×500 px, 0,5 px por mm). */
const L = 600;
const A = 600;
function foto(): Uint8ClampedArray {
  const rgb = new Uint8ClampedArray(L * A * 3).fill(250);
  const pintar = (x0: number, y0: number, x1: number, y1: number, v: number): void => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.fill(v, (y * L + x) * 3, (y * L + x) * 3 + 3);
  };
  pintar(100, 100, 500, 500, 170);
  pintar(120, 130, 296, 470, 60);
  pintar(304, 130, 480, 470, 90);
  return rgb;
}
const ret = (x0: number, y0: number, x1: number, y1: number): number[][] => [[x0, y0, 1], [(x0 + x1) / 2, y0], [x1, y0, 1], [x1, (y0 + y1) / 2], [x1, y1, 1], [(x0 + x1) / 2, y1], [x0, y1, 1], [x0, (y0 + y1) / 2]];

async function armario() {
  limparReferencias();
  definirCodecs(
    async () => ({ largura: L, altura: A, rgb: foto() }),
    async (r) => ({ imagemBase64: 'x', width: r.largura, height: r.altura }),
  );
  const b = bancada();
  await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: [{ px: [100, 500], mm: [0, 0, 0] }, { px: [500, 500], mm: [800, 0, 0] }] } });
  return b;
}
async function modelar(b: ReturnType<typeof bancada>) {
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Armário', largura: 800, altura: 800, profundidade: 400 });
  await b.chamar('criador.corpo', { id: 'caixa', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 380, 800] }, posicao: [0, 20, 0] });
  // Porta esquerda certa; a direita 25% mais curta que a da foto.
  await b.chamar('criador.corpo', { id: 'porta_e', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [352, 20, 680] }, posicao: [40, 0, 60] });
  await b.chamar('criador.corpo', { id: 'porta_d', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [352, 20, 510] }, posicao: [408, 0, 60] });
}
const marcas = [
  { nome: 'porta esquerda', pontos: ret(121, 131, 295, 469), corpo: 'porta_e' },
  { nome: 'porta direita', pontos: ret(305, 131, 479, 469), corpo: 'porta_d' },
];
const contorno = ret(100, 100, 500, 500);

describe('mapa de partes', () => {
  it('devolve a imagem e avisa a sobra; corrigir uma parte não exige remarcar as outras', async () => {
    const b = await armario();
    const um = await b.chamar<Saida & { imagemBase64: string }>('criador.mapear', { refId: 'frente', contorno, partes: [marcas[0]] });
    expect(um.imagemBase64).toBe('x');
    expect(um.avisos.map((a) => a.aviso).join()).toMatch(/não tem nome/);
    const dois = await b.chamar<Saida>('criador.mapear', { refId: 'frente', partes: [marcas[1]] });
    expect(dois.partes.map((p) => p.nome)).toEqual(['porta esquerda', 'porta direita']);
    for (const p of dois.partes) expect(p.borda).toBeGreaterThan(80);
    const errada = await b.chamar<Saida>('criador.mapear', { refId: 'frente', partes: [{ ...marcas[1]!, pontos: ret(200, 131, 479, 469), livre: true }] });
    expect(errada.avisos.map((a) => a.aviso).join()).toMatch(/cruza com/);
    const tirada = await b.chamar<Saida>('criador.mapear', { refId: 'frente', remover: ['porta direita'] });
    expect(tirada.partes.map((p) => p.nome)).toEqual(['porta esquerda']);
  });

  it('recusa marca incoerente sem guardar nada', async () => {
    const b = await armario();
    const tentar = (partes: unknown[]) => b.chamar('criador.mapear', { refId: 'frente', contorno, partes });
    await expect(tentar([{ nome: 'porta', pontos: [[120, 130], [296, 470], [296, 130], [120, 470]], corpo: 'porta_e' }])).rejects.toThrow(/se cruza/);
    await expect(tentar([{ nome: 'porta', pontos: ret(520, 130, 590, 300), corpo: 'porta_e' }])).rejects.toThrow(/fora do contorno/);
    await expect(tentar([marcas[0], { ...marcas[0]!, nome: 'outra porta' }])).rejects.toThrow(/mesma região/);
    expect(mapas.size).toBe(0);
  });

  it('mede cada parte e põe a errada em primeiro, em texto', async () => {
    const b = await armario();
    await b.chamar('criador.mapear', { refId: 'frente', contorno, partes: [...marcas, { nome: 'puxador', pontos: ret(270, 280, 285, 320), corpo: 'puxador' }] });
    await modelar(b);
    const r = await b.chamar<Conferencia>('criador.partes', {});
    const [falta, pior, certa] = r.vistas[0]!.partes;
    expect(falta).toMatchObject({ parte: 'puxador', situacao: 'falta no modelo' });
    expect(pior).toMatchObject({ parte: 'porta direita', situacao: 'difere' });
    expect(pior!.altura).toBeLessThan(-20);
    expect(certa).toMatchObject({ parte: 'porta esquerda', situacao: 'confere' });
    expect(r.texto[0]).toMatch(/porta direita: 2\d% baixo/);
  });
});

describe('ajuste das partes', () => {
  it('refaz o recorte pelo traçado da foto e não mexe no que já confere', async () => {
    const b = await armario();
    await b.chamar('criador.mapear', { refId: 'frente', contorno, partes: [{ nome: 'janela', pontos: ret(200, 200, 400, 400), corpo: 'casco_janela', livre: true }] });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Casco', largura: 800, altura: 800, profundidade: 400 });
    await b.chamar('criador.contornos', {
      id: 'casco',
      material: 'comp_carvalho',
      centroX: 400,
      topo: [[0, 800, 1], [400, 800, 1]],
      base: [[0, 0, 1], [400, 0, 1]],
      meiaLargura: [[0, 400], [400, 400]],
      secoes: [{ y: 0, pontos: [[0, 0], [1, 0, 1], [1, 1, 1], [0, 1]] }],
      // Janela com a metade da altura da foto.
      recortes: [{ id: 'janela', tipo: 'vidro', eixo: 'y', lado: '-', pontos: [[200, 300], [600, 300], [600, 500], [200, 500]], material: 'comp_vidro_fume' }],
    });
    const r = await b.chamar<{ partes: { parte: string; antes: number; depois: number; situacao: string }[] }>('criador.ajustarpartes', {});
    expect(r.partes[0]).toMatchObject({ parte: 'janela', situacao: 'ajustada' });
    expect(r.partes[0]!.antes).toBeLessThan(65);
    expect(r.partes[0]!.depois).toBeGreaterThan(85);
    const depois = await b.chamar<{ partes: { situacao: string }[] }>('criador.ajustarpartes', {});
    expect(depois.partes[0]!.situacao).toBe('já conferia');
  });
});

describe('forma da peça', () => {
  const N = 80;
  const desenho = (dentro: (x: number, y: number) => boolean): Uint8Array => Uint8Array.from({ length: N * N }, (_, k) => (dentro(k % N, Math.floor(k / N)) ? 1 : 0));
  const lisa = desenho((x, y) => x >= 20 && x < 60 && y >= 20 && y < 60);
  const vazio = desenho(() => false);
  const base = formaDe(lisa, lisa, lisa, vazio, N);

  it('recusa borda serrilhada, peça afundada e peça sobre a vizinha; aceita a lisa maior', () => {
    const serra = desenho((x, y) => x >= 20 && x < 60 && y >= 20 + (Math.floor(x / 3) % 2) * 4 && y < 60);
    expect(pioraDeForma(base, formaDe(serra, serra, lisa, vazio, N))).toMatch(/serrilhada/);
    const mancha = desenho((x, y) => lisa[y * N + x] === 1 && !(x >= 30 && x < 45 && y >= 30 && y < 45));
    expect(pioraDeForma(base, formaDe(mancha, lisa, lisa, vazio, N))).toMatch(/encoberta/);
    const vizinha = desenho((_, y) => y < 20);
    const subiu = desenho((x, y) => x >= 20 && x < 60 && y >= 10 && y < 60);
    expect(pioraDeForma(base, formaDe(subiu, subiu, lisa, vizinha, N))).toMatch(/vizinhas/);
    const entalhada = desenho((x, y) => lisa[y * N + x] === 1 && !(x >= 34 && x < 46 && y < 34));
    expect(pioraDeForma(base, formaDe(entalhada, entalhada, lisa, vazio, N))).toMatch(/entalhes/);
    const comAletas = desenho((x, y) => lisa[y * N + x] === 1 && !(y % 10 === 5 && x > 24 && x < 56));
    expect(irregular(comAletas, N)).toBeCloseTo(irregular(lisa, N), 1);
    const maior = desenho((x, y) => x >= 18 && x < 62 && y >= 18 && y < 62);
    expect(pioraDeForma(base, formaDe(maior, maior, maior, vizinha, N))).toBeNull();
  });
});

describe('decisão e forma dada', () => {
  const placarDe = (v: Record<string, number>): Placar => new Map(Object.entries(v).map(([k, coincidencia]) => [`f|${k}`, { coincidencia }]));

  it('perda pequena em vizinha que continua boa não barra ganho grande; o piso barra o resto', () => {
    const antes = placarDe({ neblina: 15, entrada: 98, farol: 59 });
    expect(recusa(antes, antes, placarDe({ neblina: 96, entrada: 92, farol: 59 }), 'neblina')).toBeNull();
    expect(recusa(antes, antes, placarDe({ neblina: 96, entrada: 80, farol: 59 }), 'neblina')).toMatch(/entrada em f 98→80/);
    expect(recusa(antes, antes, placarDe({ neblina: 96, entrada: 98, farol: 16 }), 'neblina')).toMatch(/farol em f 59→16/);
  });

  it('peça retangular muda de lugar e tamanho, e continua retangular apesar do traçado solto', () => {
    const placa: [number, number][] = [[0, 0], [400, 0], [400, 100], [0, 100]];
    // Traçado frouxo, meio oval, em volta de um retângulo de 440×130 com centro em [500, 300].
    const tracado: [number, number][] = [[280, 300], [300, 250], [400, 235], [600, 235], [700, 250], [720, 300], [700, 350], [600, 365], [400, 365], [300, 350]];
    const nova = ajustarForma(placa, tracado);
    const m = momentos(nova);
    expect(m.c[0]).toBeCloseTo(500, 0);
    expect(m.c[1]).toBeCloseTo(300, 0);
    const xs = nova.map((p) => p[0]);
    const ys = nova.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(400);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(145);
    // Os lados continuam retos: a borda de cima se estende por mais da metade da largura.
    const topo = nova.filter((p) => Math.max(...ys) - p[1] < 1).map((p) => p[0]);
    expect(Math.max(...topo) - Math.min(...topo)).toBeGreaterThan(200);
  });
});

describe('o que as fotos medem', () => {
  it('não mede no eixo ao longo do qual a vista olha; a forma dada guarda essa coordenada', () => {
    expect(medeNoEixo([1, 0.1, 0.1], 0)).toBe(false);
    expect(medeNoEixo([1, 0.1, 0.1], 1)).toBe(true);
    expect(nomeBase('lanterna esquerda')).toBe('lanterna');
    const placa: [number, number][] = [[0, 0], [400, 0], [400, 100], [0, 100]];
    const nova = ajustarForma(placa, [[900, 200], [960, 200], [960, 350], [900, 350]], [true, false]);
    expect(nova.map((p) => p[0])).toEqual([0, 400, 400, 0]);
    expect(Math.max(...nova.map((p) => p[1]))).toBeCloseTo(350, 0);
  });
});

describe('fotos de versões diferentes', () => {
  const marca = (nome: string): Mapa['contorno'] => ({ nome, pontos: [], corpos: [] });
  const mapa = (versao: string | undefined, divergem?: string[]): Mapa => ({ contorno: marca('contorno'), partes: new Map([['grade', marca('grade')], ['porta', marca('porta')]]), ...(versao ? { versao } : {}), ...(divergem ? { divergem } : {}) });

  it('pede a versão, avisa a mistura e deixa a peça que muda numa foto só', () => {
    expect(avisosDeVersao([['a', mapa(undefined)], ['b', mapa('2004')]]).join()).toMatch(/declare a versão.*a em/);
    expect(avisosDeVersao([['a', mapa('2006')], ['b', mapa('2004')]]).join()).toMatch(/versões diferentes/);
    expect(avisosDeVersao([['a', mapa('2006')], ['b', mapa('2004', ['grade'])]])).toEqual([]);
    expect(avisosDeVersao([['a', mapa('2006', ['grade'])], ['b', mapa('2004', ['grade'])]]).join()).toMatch(/não conta em foto nenhuma/);
    expect(foraNaFoto(mapa('2004', ['grade']), 'grade')).toBe(true);
    expect(foraNaFoto(mapa('2004', ['grade']), 'porta')).toBe(false);
  });
});

describe('câmera acertada', () => {
  it('o raio de um pixel passa pelo ponto que se projeta nele, mesmo com deslocamento', () => {
    const vista = vistaAjustada({ olho: [6, -4, 2], alvo: [0.4, 1, 0.6], fov: 20, giro: 3 }, [400, 1000, 600], [5, -3, 0.1, 0.02, 1, 0.07, -0.05], 800, 600);
    const p: [number, number, number] = [300, 900, 500];
    const px = vista.projetar(p)!;
    const r = vista.raio(px);
    const n = Math.hypot(...r.direcao);
    const d = r.direcao.map((x) => x / n);
    const v = [0, 1, 2].map((i) => p[i]! - r.origem[i]!);
    const t = v[0]! * d[0]! + v[1]! * d[1]! + v[2]! * d[2]!;
    expect(Math.hypot(...v.map((x, i) => x - t * d[i]!))).toBeLessThan(1);
  });
});

describe('peça disputada', () => {
  it('recusa o mesmo corpo em duas partes diferentes, mas não os dois lados da mesma peça', () => {
    const corpo = (id: string) => ({ id, malha: { p: [], t: [] }, material: null, forma: 'malha' });
    const corpos = [corpo('c_re'), corpo('c_refletor')];
    const m = (nome: string, c: string) => ({ nome, pontos: [], corpos: [c] });
    expect(pecaDisputada(corpos, [[m('lanterna', 'c_re*'), m('farol', 'c_refletor')]])).toMatch(/c_refletor.*lanterna, farol/);
    expect(pecaDisputada(corpos, [[m('farol', 'c_refletor')], [m('farol do lado', 'c_refletor')]])).toBeNull();
  });
});

describe('câmeras em conjunto', () => {
  it('duas câmeras tortas voltam a concordar sobre onde estão as peças', () => {
    const [L, A] = [800, 600];
    // Placas finas em profundidades diferentes, para a câmera ficar decidida.
    const placa = (id: string, x: number, y: number, z: number): CorpoVisto => ({ id, material: null, forma: 'malha', malha: { p: [[x, y, z], [x + 200, y, z], [x + 200, y, z + 150], [x, y, z + 150]], t: [[0, 1, 2], [0, 2, 3]] } });
    const corpos = [placa('a', 200, 0, 100), placa('b', 900, 300, 500), placa('c', 500, 900, 250), placa('d', 100, 600, 700), placa('e', 1100, 0, 800)];
    const centro: [number, number, number] = [650, 450, 450];
    const vistas = [-6, 5].map((lado, n): VistaPronta => {
      const camera = { olho: [lado, -7, 2] as [number, number, number], alvo: [0.65, 0.45, 0.45] as [number, number, number], fov: 18, giro: 0 };
      const certa = vistaAjustada(camera, centro, [0, 0, 0, 0, 0, 0, 0], L, A);
      const torta: Ajuste = [1.5, -1, 0, 0, 0, 0.01, -0.008];
      const partes = corpos.map((c) => ({ marca: { nome: c.id, pontos: [], corpos: [c.id] }, linha: c.malha.p.map((p) => certa.projetar(p)!), apoio: 1 }));
      return { fora: new Set(), ref: { id: `v${n}`, raster: { largura: L, altura: A, rgb: new Uint8ClampedArray(0) }, camera }, centro, contorno: partes[0]!, partes, foto: { vista: vistaAjustada(camera, centro, torta, L, A), achada: { ajuste: torta, residuo: 0 } } as unknown as VistaPronta['foto'] };
    });
    const r = camerasJuntas(corpos, vistas)!;
    expect(r.pecas).toBe(5);
    expect(r.depoisPx).toBeLessThan(r.antesPx / 3);
  });
});
