/**
 * O móvel visto pela câmera da foto contra o que foi traçado nela: contorno de fora, partes, peça que falta e cor.
 * A câmera é antes acertada pelo próprio móvel (camera.ts); o que sobra de desencontro depois disso diz até onde dá
 * para acreditar na medida, e acima do limite a forma sai como "não verificado" em vez de virar defeito.
 */

import { reamostrar } from '../curva.ts';
import type { Raster } from '../imagem.ts';
import type { V2, V3 } from '../linear.ts';
import { dentro } from '../recorte.ts';
import type { CameraFoto, Vista } from '../vista.ts';
import { encaixarCamera, type Achada } from './camera.ts';
import { bordaDaMascara, mapaDeDistancias, rasterizar, type Quadro } from './mascara.ts';
import { caixaDe, type CorpoVisto, type Defeito } from './tipos.ts';

/** Acima disto (fração do móvel) o contorno não bate nem com a câmera acertada: a forma não se mede por esta foto. */
const RESIDUO_MAXIMO = 0.03;

export interface ParteTracada {
  nome: string;
  /** Contorno (fechado) ou linha (vivo, friso) em px na foto. */
  linha: V2[];
  fechada: boolean;
  corpos: CorpoVisto[];
  /** O traçado é só uma amostra para a cor (não é o contorno da peça). */
  soCor?: boolean;
  /** Ponto firme (roda, pé, quina): puxa o encaixe da câmera; é dado de entrada e não se mede. */
  firme?: boolean;
}

/**
 * Os pixels dos corpos que pertencem a este traçado: peça em par (os dois faróis) deixa ilhas separadas, e só valem as
 * que tocam a caixa do traçado. Nenhuma tocando quer dizer peça no lugar errado: vale tudo.
 */
function doTracado(q: Quadro, tem: (dono: number) => boolean, c: { x0: number; y0: number; w: number; h: number }): V2[] {
  const { largura, dono } = q;
  const visto = new Uint8Array(dono.length);
  const [tocam, todos]: [V2[], V2[]] = [[], []];
  const folga = 0.15 * Math.max(c.w, c.h);
  for (let i = 0; i < dono.length; i++) {
    if (visto[i] || !tem(dono[i]!)) continue;
    visto[i] = 1;
    const ilha = [i];
    let toca = false;
    for (let k = 0; k < ilha.length; k++) {
      const j = ilha[k]!;
      const [x, y] = [j % largura, Math.floor(j / largura)];
      toca ||= x >= c.x0 - folga && x <= c.x0 + c.w + folga && y >= c.y0 - folga && y <= c.y0 + c.h + folga;
      // Passo de 3 px: a moldura ou o friso por cima não separa a peça em duas.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [3, 0], [-3, 0], [0, 3], [0, -3]] as const) {
        const n = j + dy * largura + dx;
        if (x + dx >= 0 && x + dx < largura && n >= 0 && n < dono.length && !visto[n] && tem(dono[n]!)) {
          visto[n] = 1;
          ilha.push(n);
        }
      }
    }
    for (const j of ilha) {
      const p: V2 = [j % largura, Math.floor(j / largura)];
      todos.push(p);
      if (toca) tocam.push(p);
    }
  }
  return tocam.length ? tocam : todos;
}

const caixa2 = (p: readonly V2[]): { x0: number; y0: number; w: number; h: number; cx: number; cy: number } => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of p) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return { x0, y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
};

/** Distância de cada ponto de `a` ao conjunto `b`: média, o percentil 95 e onde está o maior desencontro. */
function afastamento(a: readonly V2[], b: readonly V2[]): { medio: number; max: number; onde: V2 } {
  // O mapa cobre só a caixa dos dois conjuntos.
  const c = caixa2([...a, ...b]);
  const mover = ([x, y]: V2): V2 => [x - c.x0, y - c.y0];
  const mapa = mapaDeDistancias(b.map(mover), Math.ceil(c.w) + 2, Math.ceil(c.h) + 2);
  const d = a.map((p) => ({ p, v: mapa.em(mover(p)) })).sort((x, y) => x.v - y.v);
  const alto = d[Math.floor((d.length - 1) * 0.95)];
  return { medio: d.reduce((s, x) => s + x.v, 0) / (d.length || 1), max: alto?.v ?? 0, onde: d[d.length - 1]?.p ?? [0, 0] };
}

function lugar(p: V2, c: ReturnType<typeof caixa2>): string {
  const h = p[0] < c.cx - c.w / 6 ? 'à esquerda' : p[0] > c.cx + c.w / 6 ? 'à direita' : 'no meio';
  const v = p[1] < c.cy - c.h / 6 ? 'em cima' : p[1] > c.cy + c.h / 6 ? 'embaixo' : 'à meia altura';
  return `${v} ${h} na foto (px ${Math.round(p[0])}, ${Math.round(p[1])})`;
}

function estatistica(r: Raster, pixels: readonly number[]): { cor: V3; claro: number; desvio: number } {
  const cor: V3 = [0, 0, 0];
  let [s, s2] = [0, 0];
  for (const i of pixels) {
    const [vr, vg, vb] = [r.rgb[i * 3]!, r.rgb[i * 3 + 1]!, r.rgb[i * 3 + 2]!];
    cor[0] += vr;
    cor[1] += vg;
    cor[2] += vb;
    const l = 0.3 * vr + 0.6 * vg + 0.1 * vb;
    s += l;
    s2 += l * l;
  }
  const n = pixels.length || 1;
  return { cor: [cor[0] / n, cor[1] / n, cor[2] / n], claro: s / n, desvio: Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) };
}

export interface EntradaFoto {
  nome: string;
  vista: Vista;
  /** Câmera em perspectiva, para acertar pelo móvel (desenho ortogonal não tem). */
  camera?: CameraFoto;
  /** Ajuste achado antes para esta foto e este contorno. */
  inicio?: Achada;
  raster: Raster;
  silhueta?: V2[];
  partes: ParteTracada[];
  /** Foto do próprio modelo pela mesma câmera, para comparar cor e aspecto. */
  modelo?: Raster;
}

interface Medida {
  q: Quadro;
  alvo: V2[] | undefined;
  confiavel: boolean;
  folgaPx: number;
  tamanhoFoto: number;
  mmPorPx: number;
  medidas: Record<string, unknown>;
}

/** Contorno de fora e partes traçadas contra o modelo desenhado por uma câmera. */
function medirForma(corpos: readonly CorpoVisto[], e: EntradaFoto, m: Medida): Defeito[] {
  const { q, alvo, confiavel, folgaPx, tamanhoFoto, mmPorPx, medidas } = m;
  const defeitos: Defeito[] = [];
  if (alvo && confiavel) {
    const minha = bordaDaMascara(q, () => true);
    // Peça fina ou pequena que o traçado não contornou (retrovisor, antena) não é erro de contorno: fica como não traçada.
    const area = new Map<number, number>();
    for (const d of q.dono) if (d >= 0) area.set(d, (area.get(d) ?? 0) + 1);
    const total = [...area.values()].reduce((s, v) => s + v, 0);
    const perto = mapaDeDistancias(alvo, q.largura, q.altura);
    const dentroDoTraco = (p: V2): boolean => dentro(p, alvo);
    const fora = new Set(
      minha.flatMap((p) => {
        const d = q.dono[p[1] * q.largura + p[0]]!;
        return (area.get(d) ?? 0) < total * 0.015 && !dentroDoTraco(p) && perto.em(p) > folgaPx ? [d] : [];
      }),
    );
    for (const d of fora) medidas.naoTracado = [...((medidas.naoTracado as string[] | undefined) ?? []), corpos[d]!.id];
    const contada = fora.size ? bordaDaMascara(q, (d) => !fora.has(d)) : minha;
    const [falta, sobra] = [afastamento(alvo, minha), afastamento(contada, alvo)];
    const pior = falta.max > sobra.max ? falta : sobra;
    const tam = caixa2(alvo);
    const medio = (falta.medio + sobra.medio) / 2;
    medidas.contorno = { medioMm: Math.round(medio * mmPorPx), maxMm: Math.round(pior.max * mmPorPx), tamanhoMm: Math.round(tamanhoFoto * mmPorPx) };
    if (pior.max > Math.max(0.045 * tamanhoFoto, folgaPx * 1.5)) {
      defeitos.push({ tipo: 'contorno', gravidade: Math.min(0.8, (pior.max / tamanhoFoto) * 6), onde: `${lugar(pior.onde, tam)}, foto "${e.nome}"`, medida: `até ${Math.round(pior.max * mmPorPx)} mm (médio ${Math.round(medio * mmPorPx)} mm)`, sugestao: 'ajuste o contorno ou a seção do corpo nesse lugar' });
    }
  }

  for (const parte of e.partes.filter((p) => !p.soCor && !p.firme)) {
    const ids = new Set(parte.corpos.map((c) => corpos.indexOf(c)));
    if (ids.size === 0) {
      defeitos.push({ tipo: 'peça que falta', gravidade: 0.95, onde: parte.nome, medida: 'traçada na foto, sem corpo no modelo', sugestao: 'crie a peça (recorte ou corpo) com este contorno' });
      continue;
    }
    const tem = (d: number): boolean => ids.has(d);
    const linha = reamostrar(parte.linha, 160, parte.fechada) as V2[];
    const c = caixa2(linha);
    const meus = doTracado(q, tem, c);
    const areaTracada = parte.fechada ? c.w * c.h * 0.6 : Math.max(c.w, c.h) * 3;
    if (meus.length < areaTracada * 0.08) {
      defeitos.push({ tipo: 'peça que falta', gravidade: 0.9, corpo: parte.corpos[0]!.id, onde: parte.nome, medida: 'não aparece pela câmera da foto', sugestao: 'confira o lado, o eixo e a saliência da peça' });
      continue;
    }
    const m = caixa2(meus);
    const [rw, rh] = [m.w / Math.max(1, c.w), m.h / Math.max(1, c.h)];
    const dim = Math.max(c.w, c.h);
    const de = (v: number): number => Math.max(1 - v, v - 1);
    // Numa peça estreita, poucos px de traçado já mudam muito a razão: a sobra tem de passar da folga da câmera.
    const passa = (v: number, meu: number, dele: number): boolean => (v < 0.75 || v > 1.3) && Math.abs(meu - dele) > folgaPx;
    if (parte.fechada && (passa(rw, m.w, c.w) || passa(rh, m.h, c.h))) {
      defeitos.push({ tipo: rw < 0.75 ? 'peça estreita' : rh < 0.75 ? 'peça baixa' : 'peça grande demais', gravidade: Math.min(1, 0.3 + Math.max(de(rw), de(rh))), corpo: parte.corpos[0]!.id, onde: `${parte.nome}, foto "${e.nome}"`, medida: `largura ${Math.round(rw * 100)}% e altura ${Math.round(rh * 100)}% da foto`, sugestao: 'refaça o contorno da peça pelas medidas traçadas' });
      continue;
    }
    if (!confiavel) continue;
    const passo: V2 = [m.cx - c.cx, m.cy - c.cy];
    const longe = Math.hypot(...passo);
    if (longe > Math.max(0.12 * dim, folgaPx * 1.5)) {
      defeitos.push({ tipo: 'peça fora do lugar', gravidade: Math.min(0.9, 0.25 + longe / dim), corpo: parte.corpos[0]!.id, onde: `${parte.nome}, foto "${e.nome}"`, medida: `a ${Math.round(longe * mmPorPx)} mm de onde aparece na foto`, sugestao: 'mova a peça (confira os mm do traçado)' });
      continue;
    }
    // Forma: o traçado vai para cima da peça, e só então se compara. Linha (vivo, friso) a peça tem de correr por ela.
    const ali = (p: V2[]): V2[] => p.map(([x, y]) => [x + passo[0], y + passo[1]]);
    const perto = new Set(meus.map(([x, y]) => y * q.largura + x));
    const contorno = parte.fechada ? bordaDaMascara(q, tem).filter(([x, y]) => perto.has(y * q.largura + x)) : meus;
    const ida = afastamento(ali(linha), contorno);
    const volta = afastamento(contorno, ali(parte.fechada ? linha : (reamostrar(parte.linha, 480, false) as V2[])));
    const media = (ida.medio + volta.medio) / 2;
    // Depois de levar o traçado para cima da peça, o que a câmera ainda erra é menos que a folga de posição.
    const sobrando = !parte.fechada && volta.max > Math.max(0.15 * dim, folgaPx * 1.8);
    if (media > (parte.fechada ? Math.max(0.07 * dim, folgaPx) : Math.max(0.03 * dim, folgaPx * 0.4)) || sobrando) {
      defeitos.push({ tipo: 'forma da peça', gravidade: Math.min(0.8, 0.2 + (media / dim) * 3), corpo: parte.corpos[0]!.id, onde: `${parte.nome}, ${lugar(ida.onde, c)}, foto "${e.nome}"`, medida: sobrando ? `tem trecho a ${Math.round(volta.max * mmPorPx)} mm de qualquer linha da foto` : `afasta em média ${Math.round(media * mmPorPx)} mm do traçado`, sugestao: parte.fechada ? 'use o contorno traçado nesta peça' : 'o friso deve correr pela linha traçada' });
    }
  }
  return defeitos;
}

export function conferirFoto(corpos: readonly CorpoVisto[], e: EntradaFoto): { defeitos: Defeito[]; medidas: Record<string, unknown>; naoVerificado: string[]; camera?: Achada | undefined } {
  const defeitos: Defeito[] = [];
  const naoVerificado: string[] = [];
  const medidas: Record<string, unknown> = { foto: e.nome };
  const todos = caixaDe(corpos.flatMap((c) => [...caixaDeCorpo(c)]));
  const centro: V3 = [0, 1, 2].map((d) => (todos.min[d]! + todos.max[d]!) / 2) as V3;
  let vista = e.vista;
  let residuo = 0;
  let achada: Achada | undefined;
  let outra: Vista | undefined;
  const { largura, altura } = e.vista;
  const alvo = e.silhueta && (reamostrar(e.silhueta, 300, true) as V2[]);
  if (alvo && e.camera) {
    const firmes = e.partes.filter((p) => p.firme && p.corpos.length);
    const partes = e.partes.filter((p) => !p.soCor && !p.firme && p.corpos.length);
    const r = encaixarCamera(corpos, { camera: e.camera, centro, largura, altura, silhueta: alvo, firmes, partes, ...(e.inicio ? { inicio: e.inicio } : {}) });
    outra = r.outra;
    [vista, residuo, achada] = [r.vista, r.residuo, { ajuste: r.ajuste, residuo: r.residuo }];
    const ajuste = r.ajuste;
    medidas.camera = { azimuteGraus: Math.round(ajuste[0] * 10) / 10, elevacaoGraus: Math.round(ajuste[1] * 10) / 10, distancia: Math.round(Math.exp(ajuste[2]) * 100) / 100, escala: Math.round(Math.exp(ajuste[3]) * 100) / 100, desencontroPct: Math.round(residuo * 1000) / 10 };
  }
  const [pa, pb] = [vista.projetar(centro), vista.projetar([centro[0], centro[1], centro[2] + 100])];
  const mmPorPx = pa && pb ? 100 / Math.max(0.01, Math.hypot(pa[0] - pb[0], pa[1] - pb[1])) : 1;
  const q = rasterizar(corpos, vista);
  const confiavel = residuo <= RESIDUO_MAXIMO;
  // Sem contorno traçado não há com que acertar a câmera nem conferi-la.
  medidas.cameraConfiavel = !!alvo && confiavel;
  if (!alvo) {
    medidas.motivoCamera = 'silhueta não traçada na foto de referência';
  } else if (!confiavel) {
    const motivo = `o encaixe da câmera ficou ruim: ${Math.round(residuo * 1000) / 10}% de desencontro (limite ${Math.round(RESIDUO_MAXIMO * 100)}%)`;
    medidas.motivoCamera = motivo;
    naoVerificado.push(`contorno e forma das partes (${motivo}; refaça os pontos da referência)`);
  }
  if (!q.dono.some((d) => d >= 0)) {
    defeitos.push({ tipo: 'peça que falta', gravidade: 1, onde: 'foto inteira', medida: 'o modelo não aparece pela câmera da foto', sugestao: 'confira se os corpos foram criados e a câmera da referência' });
    return { defeitos, medidas, naoVerificado: ['contorno', 'partes', 'cor'], camera: achada };
  }
  const tamanhoFoto = alvo ? Math.max(caixa2(alvo).w, caixa2(alvo).h) : Math.max(largura, altura) / 2;
  const folgaPx = Math.max(8, 2.5 * residuo * tamanhoFoto);

  if (!alvo) naoVerificado.push('contorno de fora (trace a silhueta e passe em "silhueta")');
  const forma = medirForma(corpos, e, { q, alvo, confiavel, folgaPx, tamanhoFoto, mmPorPx, medidas });
  if (outra) {
    // O que só aparece numa das duas câmeras igualmente boas é dúvida, não defeito certo.
    const nela = medirForma(corpos, e, { q: rasterizar(corpos, outra), alvo, confiavel, folgaPx, tamanhoFoto, mmPorPx, medidas: {} });
    for (const d of forma) {
      if (nela.some((o) => o.tipo === d.tipo && o.corpo === d.corpo)) continue;
      d.gravidade *= 0.5;
      d.medida += ' (incerto: outra câmera igualmente boa não mostra)';
    }
  }
  defeitos.push(...forma);

  if (e.modelo && e.modelo.largura === e.raster.largura && e.modelo.altura === e.raster.altura) {
    // A foto do modelo foi tirada pela câmera da referência, não pela acertada.
    const cru = vista === e.vista ? q : rasterizar(corpos, e.vista);
    for (const parte of e.partes.filter((p) => p.fechada && p.corpos.length && !p.corpos.some((c) => c.vidro))) {
      const poligono = reamostrar(parte.linha, 80, true) as V2[];
      const c = caixa2(poligono);
      const naFoto: number[] = [];
      for (let y = Math.max(0, Math.floor(c.y0)); y < Math.min(e.raster.altura, c.y0 + c.h); y += 2) {
        for (let x = Math.max(0, Math.floor(c.x0)); x < Math.min(e.raster.largura, c.x0 + c.w); x += 2) if (dentro([x, y], poligono)) naFoto.push(y * e.raster.largura + x);
      }
      const ids = new Set(parte.corpos.map((p) => corpos.indexOf(p)));
      const noModelo: number[] = [];
      for (let i = 0; i < cru.dono.length; i += 3) if (ids.has(cru.dono[i]!)) noModelo.push(i);
      if (naFoto.length < 50 || noModelo.length < 50) {
        naoVerificado.push(`cor de ${parte.nome}`);
        continue;
      }
      const [f, m] = [estatistica(e.raster, naFoto), estatistica(e.modelo, noModelo)];
      const hex = (v: V3): string => `#${v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
      if (Math.abs(f.claro - m.claro) > 55) {
        defeitos.push({ tipo: 'cor', gravidade: Math.min(1, 0.4 + Math.abs(f.claro - m.claro) / 200), corpo: parte.corpos[0]!.id, onde: `${parte.nome}, foto "${e.nome}"`, medida: `foto ${hex(f.cor)}, modelo ${hex(m.cor)}`, maisClara: f.claro > m.claro, sugestao: f.claro > m.claro ? 'use um material mais claro (metal sem ambiente sai preto)' : 'use um material mais escuro' });
      } else if (f.desvio > 28 && m.desvio < 7) {
        defeitos.push({ tipo: 'material sem variação', gravidade: 0.3, corpo: parte.corpos[0]!.id, onde: parte.nome, medida: `variação de luz na foto ${Math.round(f.desvio)}, no modelo ${Math.round(m.desvio)}`, sugestao: 'material com brilho e textura' });
      }
    }
  } else naoVerificado.push('cor (passe em "imagemModelo" a foto do modelo pela mesma câmera)');
  return { defeitos, medidas, naoVerificado, camera: achada };
}

function caixaDeCorpo(c: CorpoVisto): V3[] {
  const { min, max } = caixaDe(c.malha.p);
  return [min, max];
}
