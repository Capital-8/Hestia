import { describe, expect, it } from 'vitest';
import { bancada } from '../../apoioTeste.ts';
import { definirCodecs, limparReferencias } from '../sessao.ts';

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
