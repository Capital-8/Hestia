/** Cada parte do móvel contra a região dela na foto, pela mesma câmera: área, largura, altura, posição e linha. */

import type { V2, V3 } from '../linear.ts';
import { maisPerto, preparar, reduzir, type Foto } from '../conferencia/ajusteMedida.ts';
import { conferirComCache } from '../conferencia/acao.ts';
import type { EntradaFoto } from '../conferencia/foto.ts';
import { rasterizar, type Quadro } from '../conferencia/mascara.ts';
import { caixaDe, type CorpoVisto } from '../conferencia/tipos.ts';
import type { Referencia } from '../sessao.ts';
import { foraNaFoto } from './versao.ts';
import { formaDe, type Forma } from './forma.ts';
import { contar, preencher, regioes, semAsDeDentro, type Mapa, type Regiao } from './mapa.ts';

export interface MedidaDaParte {
  parte: string;
  situacao: 'confere' | 'difere' | 'falta no modelo' | 'cortada na foto' | 'outra versão';
  /** Áreas em comum sobre a área das duas juntas, em %. */
  coincidencia: number;
  /** Modelo em relação à foto, em % (+ = maior). */
  largura: number;
  altura: number;
  /** A mesma largura e altura medidas como fração do objeto inteiro, em %. */
  larguraNoTodo: number;
  alturaNoTodo: number;
  deslocamentoMm: number;
  /** Do centro da foto ao do modelo, na imagem: direita e baixo positivos. */
  direitaMm: number;
  baixoMm: number;
  linhaP95Mm: number;
  linhaMaxMm: number;
  texto: string;
  /** Só quando a parte tem o que mostrar. */
  forma?: Forma;
}

/** A envoltória convexa dos pontos (região de uma parte que no modelo é só linha de junção). */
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

/**
 * Do que o modelo mostra, só os pedaços que correspondem à parte traçada (tocam a região dela; se nenhum toca, o
 * maior): a roda do outro lado, aparecendo por baixo, não é a roda desta parte.
 */
export function correspondentes(m: Uint8Array, alvo: Uint8Array, largura: number): Uint8Array {
  const visto = new Uint8Array(m.length);
  const pedacos: number[][] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue;
    const fila = [s];
    visto[s] = 1;
    for (let n = 0; n < fila.length; n++) {
      const k = fila[n]!;
      for (const v of [k - 1, k + 1, k - largura, k + largura, k - largura - 1, k - largura + 1, k + largura - 1, k + largura + 1]) {
        if (v >= 0 && v < m.length && m[v] && !visto[v]) {
          visto[v] = 1;
          fila.push(v);
        }
      }
    }
    pedacos.push(fila);
  }
  const tocam = pedacos.filter((p) => p.filter((k) => alvo[k]).length > p.length * 0.3);
  const r = new Uint8Array(m.length);
  for (const p of tocam.length ? tocam : [pedacos.reduce((a, b) => (b.length > a.length ? b : a), [])]) for (const k of p) r[k] = 1;
  return r;
}

export interface VistaConferida {
  refId: string;
  confiavel: boolean;
  /** Do pior para o melhor. */
  partes: MedidaDaParte[];
  /** Corpos visíveis que nenhuma parte do mapa cita. */
  semParte: string[];
}

/** O desenho do modelo pela câmera usada na medida, para mostrar. */
export interface Desenho {
  quadro: Quadro;
  contorno: Regiao;
  partes: Regiao[];
  escala: number;
}

export const casa = (id: string, padroes: readonly string[]): boolean => padroes.some((p) => id === p || (p.endsWith('*') && id.startsWith(p.slice(0, -1))));

export const LARGURA = 1000;

interface Caixa2 {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  area: number;
}

export function medidas(m: Uint8Array, largura: number): Caixa2 {
  let [x0, y0, x1, y1, sx, sy, n] = [Infinity, Infinity, -Infinity, -Infinity, 0, 0, 0];
  for (let k = 0; k < m.length; k++) {
    if (!m[k]) continue;
    const [x, y] = [k % largura, Math.floor(k / largura)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    sx += x;
    sy += y;
    n++;
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / n, cy: sy / n, area: n };
}

function borda(m: Uint8Array, largura: number): V2[] {
  const saida: V2[] = [];
  for (let k = largura; k < m.length - largura; k++) if (m[k] && !(m[k - 1] && m[k + 1] && m[k - largura] && m[k + largura])) saida.push([k % largura, Math.floor(k / largura)]);
  return saida;
}

const ralear = (l: V2[]): V2[] => (l.length <= 500 ? l : l.filter((_, i) => i % Math.ceil(l.length / 500) === 0));
const pct = (v: number): number => Math.round(v * 100);

/** O que não muda quando o móvel muda: o traçado do mapa e a câmera da foto. Calculado uma vez por vista. */
export interface VistaPronta {
  /** Partes que nesta foto são de outra versão (fora da nota e da recusa). */
  fora: ReadonlySet<string>;
  ref: Referencia;
  contorno: Regiao;
  partes: Regiao[];
  foto: Foto;
  centro: V3;
}

/** Uma vez acertada para um mapa, a câmera não muda: antes e depois de mexer no móvel se medem com a mesma régua. */
const fixadas = new WeakMap<Mapa, VistaPronta>();

export function prepararVista(corpos: readonly CorpoVisto[], ref: Referencia, mapa: Mapa): VistaPronta {
  const feita = fixadas.get(mapa);
  if (feita && feita.ref.raster === ref.raster) return feita;
  if (!ref.vista) throw new Error(`a referência "${ref.id}" não tem câmera`);
  const { contorno, partes } = regioes(ref, mapa);
  const todos = caixaDe(corpos.flatMap((c) => Object.values(caixaDe(c.malha.p))));
  const centro = [0, 1, 2].map((d) => (todos.min[d]! + todos.max[d]!) / 2) as V3;
  // A câmera se acerta pelo contorno e por todas as partes com peça própria, como na conferência: são 7 medidas de
  // câmera contra muitas partes, então ela tira o desvio comum a todas e não consegue esconder o erro de uma.
  const usadas = partes.flatMap((p) => {
    const meus = corpos.filter((c) => !c.friso && casa(c.id, p.marca.corpos));
    return meus.length && !foraNaFoto(mapa, p.marca.nome) ? [{ nome: p.marca.nome, linha: p.linha, fechada: true, firme: p.marca.firme === true, corpos: meus }] : [];
  });
  const entrada: EntradaFoto = {
    nome: `${ref.id}#mapa`,
    vista: ref.vista,
    ...(ref.camera ? { camera: ref.camera } : {}),
    raster: ref.raster,
    silhueta: contorno.linha,
    partes: usadas,
  };
  const achada = ref.camera ? conferirComCache(corpos, entrada).camera : undefined;
  const foto = preparar(corpos, { ...entrada, ...(achada ? { inicio: achada } : {}) }, centro)!;
  const fora = new Set(partes.map((p) => p.marca.nome).filter((n) => foraNaFoto(mapa, n)));
  const pronta = { fora, ref, contorno, partes, foto, centro };
  fixadas.set(mapa, pronta);
  return pronta;
}

export function medirVista(corpos: readonly CorpoVisto[], pronta: VistaPronta): VistaConferida & { desenho: Desenho } {
  const { fora, ref, contorno, partes, foto, centro } = pronta;
  const f = Math.min(1, LARGURA / ref.raster.largura);
  const vista = reduzir(foto.vista, f);
  const q = rasterizar(corpos, vista);
  const { largura, altura } = vista;
  const mmPorPx = foto.mmPorPx / f;
  const emQuadro = (l: V2[]): V2[] => l.map(([x, y]) => [x * f, y * f] as V2);
  const todoFoto = medidas(preencher(emQuadro(contorno.linha), largura, altura), largura);
  const cheio = new Uint8Array(q.dono.length);
  q.dono.forEach((d, i) => (cheio[i] = d >= 0 ? 1 : 0));
  const todoModelo = medidas(cheio, largura);

  // Para que lado do móvel vai a horizontal da foto: o comprimento (y) numa vista de lado, a largura (x) de frente.
  const na = (p: V3): V2 => vista.projetar(p) ?? [0, 0];
  const horizontal = (eixo: 0 | 1): number => {
    const p: V3 = [...centro];
    p[eixo] += 100;
    return na(p)[0] - na(centro)[0];
  };
  const [hx, hy] = [horizontal(0), horizontal(1)];
  const deLado = Math.abs(hy) > Math.abs(hx);

  const daFoto = semAsDeDentro(partes.map((p) => preencher(emQuadro(p.linha), largura, altura)));
  const cheioDe = (dono: Int16Array): Uint8Array => {
    const r = new Uint8Array(dono.length);
    for (let k = 0; k < dono.length; k++) if (dono[k]! >= 0) r[k] = 1;
    return r;
  };
  const objeto = preencher(emQuadro(contorno.linha), largura, altura);
  const alheioA = (i: number): Uint8Array => objeto.map((v, k) => (!v || daFoto.some((m, j) => j !== i && m[k]) ? 1 : 0));
  const lista = partes.map((p, i): MedidaDaParte => {
    const nome = p.marca.nome;
    const meus = new Set(corpos.flatMap((c, k) => (casa(c.id, p.marca.corpos) ? [k] : [])));
    const alvo = daFoto[i]!;
    let modelo: Uint8Array = new Uint8Array(q.dono.length);
    q.dono.forEach((d, k) => (modelo[k] = meus.has(d) ? 1 : 0));
    // Porta, capô e tampa sem peça própria: a região é a que as linhas de junção cercam.
    const soLinha = meus.size > 0 && [...meus].every((k) => corpos[k]!.friso);
    if (soLinha) {
      const pontos = [...modelo.keys()].filter((k) => modelo[k]).map((k): V2 => [k % largura, Math.floor(k / largura)]);
      if (pontos.length > 2) modelo = preencher(envoltoria(pontos), largura, altura);
    } else modelo = correspondentes(modelo, alvo, largura);
    if (contar(modelo) < Math.max(20, contar(alvo) * 0.05)) {
      return { parte: nome, situacao: 'falta no modelo', coincidencia: 0, largura: -100, altura: -100, larguraNoTodo: -100, alturaNoTodo: -100, deslocamentoMm: 0, direitaMm: 0, baixoMm: 0, linhaP95Mm: 0, linhaMaxMm: 0, texto: `${nome}: ${meus.size ? 'o corpo não aparece por esta câmera' : 'sem peça correspondente no modelo'}` };
    }
    let [comum, junta] = [0, 0];
    for (let k = 0; k < alvo.length; k++) {
      comum += alvo[k]! & modelo[k]!;
      junta += alvo[k]! | modelo[k]!;
    }
    const [a, m] = [medidas(alvo, largura), medidas(modelo, largura)];
    const [bf, bm] = [ralear(borda(alvo, largura)), ralear(borda(modelo, largura))];
    const longe = [...bf.map((x) => maisPerto(x, bm).d), ...bm.map((x) => maisPerto(x, bf).d)].sort((x, y) => x - y);
    const [dw, dh] = [m.w / a.w - 1, m.h / a.h - 1];
    const [dx, dy] = [(m.cx - a.cx) * mmPorPx, (m.cy - a.cy) * mmPorPx];
    const coincide = comum / (junta || 1);
    const ditos: string[] = [];
    if (Math.abs(dw) > 0.05) ditos.push(`${pct(Math.abs(dw))}% ${dw < 0 ? (deLado ? 'curto' : 'estreito') : deLado ? 'comprido' : 'largo'}`);
    if (Math.abs(dh) > 0.05) ditos.push(`${pct(Math.abs(dh))}% ${dh < 0 ? 'baixo' : 'alto'}`);
    if (Math.abs(dx) > 15) ditos.push(`${Math.round(Math.abs(dx))} mm ${deLado ? (dx > 0 === hy > 0 ? 'atrás' : 'à frente') : dx > 0 ? 'à direita na foto' : 'à esquerda na foto'}`);
    if (Math.abs(dy) > 15) ditos.push(`${Math.round(Math.abs(dy))} mm ${dy > 0 ? 'abaixo' : 'acima'}`);
    const confere = coincide >= 0.85 && Math.abs(dw) <= 0.05 && Math.abs(dh) <= 0.05;
    const cortada = p.marca.cortada === true || p.linha.some(([x, y]) => x < 3 || y < 3 || x > ref.raster.largura - 4 || y > ref.raster.altura - 4);
    if (cortada) {
      // Só o que se vê: quanto da região visível o modelo cobre e quão longe passa a borda traçada.
      const coberto = pct(comum / (contar(alvo) || 1));
      const perto = bf.map((x) => maisPerto(x, bm).d).sort((x, y) => x - y);
      const linha95 = Math.round(perto[Math.floor((perto.length - 1) * 0.95)]! * mmPorPx);
      return { parte: nome, situacao: 'cortada na foto', coincidencia: coberto, largura: 0, altura: 0, larguraNoTodo: 0, alturaNoTodo: 0, deslocamentoMm: 0, direitaMm: 0, baixoMm: 0, linhaP95Mm: linha95, linhaMaxMm: Math.round(perto[perto.length - 1]! * mmPorPx), texto: `${nome}: cortada na foto, tamanho não se compara; o modelo cobre ${coberto}% do que aparece` };
    }
    const proprios = corpos.filter((c, k) => meus.has(k) && !c.friso);
    const forma = proprios.length ? formaDe(modelo, correspondentes(cheioDe(rasterizar(proprios, vista).dono), alvo, largura), alvo, alheioA(i), largura) : undefined;
    return {
      parte: nome,
      ...(forma ? { forma } : {}),
      situacao: confere ? 'confere' : 'difere',
      coincidencia: pct(coincide),
      largura: pct(dw),
      altura: pct(dh),
      larguraNoTodo: pct(m.w / todoModelo.w / (a.w / todoFoto.w) - 1),
      alturaNoTodo: pct(m.h / todoModelo.h / (a.h / todoFoto.h) - 1),
      deslocamentoMm: Math.round(Math.hypot(dx, dy)),
      direitaMm: Math.round(dx),
      baixoMm: Math.round(dy),
      linhaP95Mm: Math.round(longe[Math.floor((longe.length - 1) * 0.95)]! * mmPorPx),
      linhaMaxMm: Math.round(longe[longe.length - 1]! * mmPorPx),
      texto: `${nome}: ${ditos.join(', ') || (confere ? 'confere' : 'o desenho da borda difere')} (coincide ${pct(coincide)}%${soLinha ? '; no modelo é só linha de junção, sem peça própria' : ''})`,
    };
  });
  const gravidade = (m: MedidaDaParte): number => (m.situacao === 'outra versão' ? -1 : m.situacao === 'falta no modelo' ? 10 : m.situacao === 'cortada na foto' ? (100 - m.coincidencia) / 200 : (100 - m.coincidencia + Math.abs(m.largura) + Math.abs(m.altura)) / 100);
  for (const m of lista) {
    if (!fora.has(m.parte)) continue;
    m.situacao = 'outra versão';
    m.texto = `${m.parte}: nesta foto é de outra versão, fora da conta (coincidiria ${m.coincidencia}%)`;
  }
  lista.sort((a, b) => gravidade(b) - gravidade(a));

  const citados = partes.flatMap((p) => p.marca.corpos);
  const area = new Map<number, number>();
  for (const d of q.dono) if (d >= 0) area.set(d, (area.get(d) ?? 0) + 1);
  const semParte = [...area].filter(([k, n]) => !corpos[k]!.friso && !casa(corpos[k]!.id, citados) && n > todoModelo.area * 0.01).sort((a, b) => b[1] - a[1]).map(([k]) => corpos[k]!.id);
  const emEscala = (r: Regiao): Regiao => ({ ...r, linha: emQuadro(r.linha) });
  return { refId: ref.id, confiavel: foto.achada.residuo <= 0.03, partes: lista, semParte, desenho: { quadro: q, contorno: emEscala(contorno), partes: partes.map(emEscala), escala: f } };
}

export const conferirVista = (corpos: readonly CorpoVisto[], ref: Referencia, mapa: Mapa): VistaConferida & { desenho: Desenho } => medirVista(corpos, prepararVista(corpos, ref, mapa));
