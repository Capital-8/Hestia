import { describe, expect, it } from 'vitest';
import { bancada } from '../../apoioTeste.ts';
import type { Raster } from '../imagem.ts';
import type { V2, V3 } from '../linear.ts';
import { definirCodecs } from '../sessao.ts';
import { vistaDaCamera, type CameraFoto } from '../vista.ts';
import { errosDasFotos } from './acao.ts';
import { conferirFoto } from './foto.ts';
import { bordaDaMascara, rasterizar } from './mascara.ts';
import { conferirGeometria } from './geometria.ts';
import type { CorpoVisto } from './tipos.ts';

/** Prisma do polígono (x, z) entre y0 e y1. */
function prisma(id: string, contorno: V2[], y0: number, y1: number, extra: Partial<CorpoVisto> = {}): CorpoVisto {
  const n = contorno.length;
  const p: V3[] = [...contorno.map(([x, z]) => [x, y0, z] as V3), ...contorno.map(([x, z]) => [x, y1, z] as V3)];
  const t: [number, number, number][] = [];
  for (let i = 0; i < n; i++) t.push([i, (i + 1) % n, ((i + 1) % n) + n], [i, ((i + 1) % n) + n, i + n]);
  for (let i = 1; i + 1 < n; i++) t.push([0, i, i + 1], [n, n + i + 1, n + i]);
  return { id, malha: { p, t }, material: null, forma: 'malha', ...extra };
}
const caixa = (id: string, x0: number, z0: number, x1: number, z1: number, extra: Partial<CorpoVisto> = {}): CorpoVisto =>
  prisma(id, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], 0, 400, extra);

/** Câmera de frente, um pouco de lado e de cima. */
const camera: CameraFoto = { olho: [1.6, -5, 1.4], alvo: [0.4, 0, 0.3], giro: 0, fov: 14 };
const vista = vistaDaCamera(camera, 600, 500);
const px = (x: number, z: number): V2 => vista.projetar([x, 0, z])!;

function pintar(corpos: CorpoVisto[], cores: V3[]): Raster {
  const q = rasterizar(corpos, vista);
  const rgb = new Uint8ClampedArray(q.largura * q.altura * 3).fill(250);
  q.dono.forEach((d, i) => d >= 0 && rgb.set(cores[d]!, i * 3));
  return { largura: q.largura, altura: q.altura, rgb };
}
function envoltoria(p: V2[]): V2[] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const meia = (l: V2[]): V2[] => {
    const h: V2[] = [];
    for (const q of l) {
      while (h.length > 1 && (h[h.length - 1]![0] - h[h.length - 2]![0]) * (q[1] - h[h.length - 2]![1]) - (h[h.length - 1]![1] - h[h.length - 2]![1]) * (q[0] - h[h.length - 2]![0]) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...meia(s), ...meia([...s].reverse())];
}
const contornoPx = (x0: number, z0: number, x1: number, z1: number): V2[] => [px(x0, z0), px(x1, z0), px(x1, z1), px(x0, z1)];
const tipos = (d: { tipo: string }[]): string[] => d.map((x) => x.tipo);

describe('conferência contra a foto', () => {
  const certo = [caixa('corpo', 0, 0, 800, 600), caixa('grade', 200, 150, 600, 300)];
  certo[1] = { ...certo[1]!, malha: { p: certo[1]!.malha.p.map(([x, y, z]) => [x, y === 0 ? -10 : 0, z]), t: certo[1]!.malha.t } };
  const foto = pintar(certo, [[180, 180, 185], [20, 20, 20]]);
  /** O contorno de fora da foto é o do próprio modelo certo, visto pela câmera certa. */
  const q = rasterizar(certo, vista);
  const silhueta = envoltoria(bordaDaMascara(q, () => true));
  const entrada = (corpos: CorpoVisto[], modelo?: Raster) => ({
    nome: 'f',
    vista,
    raster: foto,
    silhueta,
    partes: [{ nome: 'grade', linha: contornoPx(200, 150, 600, 300), fechada: true, corpos: corpos.filter((c) => c.id === 'grade') }],
    ...(modelo ? { modelo } : {}),
  });

  it('modelo igual à foto não acusa nada', () => {
    expect(conferirFoto(certo, entrada(certo, foto)).defeitos).toEqual([]);
  });
  it('câmera errada não vira defeito: é acertada pelo próprio móvel', () => {
    const torta: CameraFoto = { olho: [2.1, -4.7, 1.7], alvo: [0.45, 0, 0.33], giro: 1.5, fov: 15 };
    const r = conferirFoto(certo, { ...entrada(certo), camera: torta, vista: vistaDaCamera(torta, 600, 500) });
    expect(r.defeitos).toEqual([]);
    expect(r.medidas.camera).toBeDefined();
  });
  it('contorno que nenhuma câmera faz bater sai como não verificado', () => {
    const estrela = Array.from({ length: 12 }, (_, i) => [300 + (i % 2 ? 40 : 200) * Math.cos(i), 250 + (i % 2 ? 40 : 200) * Math.sin(i)] as V2);
    const r = conferirFoto(certo, { ...entrada(certo), camera, silhueta: estrela, partes: [] });
    expect(r.defeitos).toEqual([]);
    expect(r.naoVerificado.join()).toMatch(/encaixe da câmera ficou ruim/);
  });
  it('acusa peça estreita com a medida', () => {
    const c = [certo[0]!, caixa('grade', 320, 150, 480, 300)];
    c[1]!.malha.p = c[1]!.malha.p.map(([x, y, z]) => [x, y === 0 ? -10 : 0, z]);
    const d = conferirFoto(c, entrada(c)).defeitos;
    expect(tipos(d)).toContain('peça estreita');
    expect(d.find((x) => x.tipo === 'peça estreita')!.medida).toMatch(/largura (39|40|41)%/);
  });
  it('acusa peça traçada sem corpo e contorno diferente', () => {
    const c = [prisma('corpo', [[0, 0], [800, 0], [800, 300], [400, 600], [0, 600]], 0, 400)];
    const t = tipos(conferirFoto(c, entrada(c)).defeitos);
    expect(t).toContain('peça que falta');
    expect(t).toContain('contorno');
  });
  it('acusa cor muito mais escura que a da foto', () => {
    const modelo = pintar(certo, [[5, 5, 5], [20, 20, 20]]);
    const corpo = { ...entrada(certo, modelo), partes: [{ nome: 'corpo', linha: contornoPx(0, 0, 800, 600), fechada: true, corpos: [certo[0]!] }] };
    expect(tipos(conferirFoto(certo, corpo).defeitos)).toEqual(['cor']);
  });
  it('sem silhueta diz que o contorno não foi verificado', () => {
    const { silhueta: _, ...sem } = entrada(certo);
    expect(conferirFoto(certo, sem).naoVerificado.join()).toMatch(/contorno/);
  });
});

describe('conferência da geometria', () => {
  const liso: V2[] = [[0, 0], [800, 0], [800, 600], [0, 600]];
  it('caixa lisa não acusa', () => {
    expect(conferirGeometria([prisma('a', liso, 0, 400)])).toEqual([]);
  });
  it('acusa dente no eixo', () => {
    const d = conferirGeometria([prisma('a', [[0, 0], [800, 0], [800, 600], [440, 600], [400, 540], [360, 600], [0, 600]], 0, 400)]);
    expect(tipos(d)).toContain('dente no eixo');
  });
  it('acusa base em ponta', () => {
    const d = conferirGeometria([prisma('a', [[380, 0], [420, 0], [800, 500], [800, 800], [0, 800], [0, 500]], 0, 400)]);
    expect(tipos(d)).toContain('base em ponta');
  });
  it('acusa corpo solto no ar', () => {
    expect(tipos(conferirGeometria([prisma('a', liso, 0, 400), caixa('b', 100, 700, 300, 800)]))).toContain('corpo flutuando');
  });
  it('acusa corpo do meio torto e não o que é igual dos dois lados', () => {
    const base = caixa('base', 0, 0, 800, 100);
    expect(tipos(conferirGeometria([base, caixa('grade', 300, 100, 500, 200)]))).not.toContain('assimetria');
    expect(tipos(conferirGeometria([base, caixa('grade', 360, 100, 580, 200)]))).toContain('assimetria');
  });
  it('acusa bico no alto', () => {
    const d = conferirGeometria([prisma('a', [[0, 0], [800, 0], [800, 450], [460, 480], [400, 600], [340, 480], [0, 450]], 0, 400)]);
    expect(tipos(d)).toContain('bico');
  });
  const linha = (id: string, a: V3, b: V3, diametro: number): CorpoVisto => ({ ...caixa(id, 0, 0, 800, 600), forma: 'varredura', friso: { pontos: [a, b], diametro, fechado: false } });
  it('acusa frisos da mesma grossura que se cruzam; não o que só encosta na ponta nem a faixa grossa por cima da fresta', () => {
    const chapa = prisma('a', liso, 0, 400);
    const h = linha('h', [100, 0, 300], [700, 0, 300], 8);
    const cruzam = (outro: CorpoVisto): boolean => tipos(conferirGeometria([chapa, h, outro])).includes('frisos cruzados');
    expect(cruzam(linha('v', [400, 0, 100], [400, 0, 500], 8))).toBe(true);
    expect(cruzam(linha('v', [400, 0, 300], [400, 0, 500], 8))).toBe(false);
    expect(cruzam(linha('v', [400, 0, 100], [400, 0, 500], 24))).toBe(false);
  });
});

describe('criador.confrontar', () => {
  it('usa a referência e o traçado abertos e não grava nada no projeto', async () => {
    definirCodecs(
      async () => ({ largura: 600, altura: 500, rgb: new Uint8ClampedArray(600 * 500 * 3).fill(250) }),
      async (r) => ({ imagemBase64: '', width: r.largura, height: r.altura }),
    );
    const b = bancada();
    const marcas = [{ px: [50, 450], mm: [0, 0, 0] }, { px: [450, 450], mm: [800, 0, 0] }];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    await b.chamar('criador.tracar', { refId: 'frente', linhas: [{ id: 'fora', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }] });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Bloco', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] });
    const antes = JSON.stringify(b.projeto);
    const r = await b.chamar<{ defeitos: { tipo: string; medida: string }[]; naoVerificado: string[] }>('criador.confrontar', { fotos: [{ refId: 'frente', silhueta: 'fora' }] });
    expect(r.defeitos.map((d) => d.tipo)).toContain('contorno');
    expect(r.naoVerificado.join()).toMatch(/cor/);
    expect(JSON.stringify(b.projeto)).toBe(antes);

    const familia = Object.values(b.projeto.componentFamilies!).at(-1)!;
    const [medida, semContorno] = errosDasFotos(familia, [{ refId: 'frente', silhueta: 'fora' }, { refId: 'frente' }]);
    expect(medida).toMatchObject({ foto: 'frente', cameraConfiavel: true });
    expect(medida!.maxMm).toBeGreaterThan(50);
    expect(semContorno).toEqual({ foto: 'frente', cameraConfiavel: false, medioMm: null, maxMm: null });
  });
});
