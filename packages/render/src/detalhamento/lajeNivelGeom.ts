import { cosSenDirecao, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { extensao, type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import { larguraTextoMm } from './estilo.ts';
import { marcaDaPeca } from './iguais.ts';
import { direcaoDoGrupo } from './sapataContexto.ts';
import type { ContextoLaje } from './laje.ts';
import type { DesenhoDetalhe } from './tipos.ts';

export interface Trecho {
  grupo: GrupoBarras;
  barras: BarraLocal[];
  dir: 'u' | 'v';
}

export const cruzDe = (dir: 'u' | 'v'): 'u' | 'v' => (dir === 'u' ? 'v' : 'u');

/** Divide as barras de um grupo em faixas contínuas: mesmo começo e fim ao longo da barra e sem vão maior que o espaçamento. */
/**
 * Comprimento variável: uma linha e uma chamada por região contínua (a distribuição nunca atravessa um trecho sem barra),
 * desenhada pela barra de comprimento mediano.
 */
function trechosVariaveis(g: GrupoBarras, dir: 'u' | 'v'): Trecho[] {
  const cruz = cruzDe(dir);
  const passo = (g.posicao.espacamentoCm ?? 20) / 100;
  // Regiões: barras cujos comprimentos se sobrepõem na própria direção; depois, sem vão maior que o passo entre elas.
  const regioes: { ate: number; barras: BarraLocal[] }[] = [];
  for (const b of [...g.barras].sort((a, c) => extensao(a, dir).min - extensao(c, dir).min)) {
    const e = extensao(b, dir);
    const atual = regioes[regioes.length - 1];
    if (atual && e.min < atual.ate - 1e-6) {
      atual.barras.push(b);
      atual.ate = Math.max(atual.ate, e.max);
    } else regioes.push({ ate: e.max, barras: [b] });
  }
  const out: Trecho[] = [];
  const fechar = (barras: BarraLocal[]): void => {
    const ord = [...barras].sort((a, b) => extensao(a, dir).max - extensao(a, dir).min - (extensao(b, dir).max - extensao(b, dir).min));
    const [meio] = ord.splice(Math.floor(ord.length / 2), 1);
    if (meio) out.push({ grupo: g, barras: [meio, ...ord], dir });
  };
  for (const regiao of regioes) {
    let atual: BarraLocal[] = [];
    for (const b of regiao.barras.sort((a, c) => extensao(a, cruz).min - extensao(c, cruz).min)) {
      const ant = atual[atual.length - 1];
      if (ant && extensao(b, cruz).min - extensao(ant, cruz).min > passo * 1.6) {
        fechar(atual);
        atual = [];
      }
      atual.push(b);
    }
    if (atual.length) fechar(atual);
  }
  return out;
}

export function faixasDoGrupo(g: GrupoBarras): Trecho[] {
  const dir = direcaoDoGrupo(g);
  const cruz = cruzDe(dir);
  if (g.posicao.faixaCm) return trechosVariaveis(g, dir);
  const porExtensao = new Map<string, BarraLocal[]>();
  for (const b of g.barras) {
    const e = extensao(b, dir);
    const k = `${Math.round(e.min * 10)}|${Math.round(e.max * 10)}`;
    const l = porExtensao.get(k);
    if (l) l.push(b);
    else porExtensao.set(k, [b]);
  }
  const passo = (g.posicao.espacamentoCm ?? 20) / 100;
  const out: Trecho[] = [];
  for (const lista of porExtensao.values()) {
    const ord = [...lista].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    let atual: BarraLocal[] = [];
    for (const b of ord) {
      const ant = atual[atual.length - 1];
      if (ant && extensao(b, cruz).min - extensao(ant, cruz).min > passo * 1.6) {
        out.push({ grupo: g, barras: atual, dir });
        atual = [];
      }
      atual.push(b);
    }
    if (atual.length) out.push({ grupo: g, barras: atual, dir });
  }
  return out;
}

/** Retângulo no quadro girado `giro` graus em torno da origem do projeto (0 ou ausente: nos eixos do projeto). */
export interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  giro?: number;
  /** Texto oblíquo: o retângulo justo (centro, ângulo e meias medidas) dentro da caixa alinhada aos eixos. */
  justo?: { cx: number; cy: number; rad: number; meiaL: number; meiaA: number };
}

/** Leva um ponto do quadro girado para o projeto. */
export const doQuadro = (giro: number, q: Vec2): Vec2 => {
  if (giro === 0) return q;
  const { cos, sen } = cosSenDirecao(giro);
  return { x: q.x * cos - q.y * sen, y: q.x * sen + q.y * cos };
};

/** Envolvente da caixa `c` no quadro girado `giro`. */
function noQuadro(c: Caixa, giro: number): Caixa {
  const cantos = [{ x: c.x0, y: c.y0 }, { x: c.x1, y: c.y0 }, { x: c.x1, y: c.y1 }, { x: c.x0, y: c.y1 }].map((q) => doQuadro((c.giro ?? 0) - giro, q));
  const xs = cantos.map((q) => q.x);
  const ys = cantos.map((q) => q.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), giro };
}

const cruzaNoMesmo = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/** Os retângulos se cruzam? Em quadros diferentes, só quando nenhum eixo de nenhum dos dois os separa. */
export const cruza = (a: Caixa, b: Caixa, folga = 0): boolean => {
  const af = { ...a, x0: a.x0 - folga, y0: a.y0 - folga, x1: a.x1 + folga, y1: a.y1 + folga };
  const bf = { ...b, x0: b.x0 - folga, y0: b.y0 - folga, x1: b.x1 + folga, y1: b.y1 + folga };
  const [ga, gb] = [a.giro ?? 0, b.giro ?? 0];
  return ga === gb ? cruzaNoMesmo(af, bf) : cruzaNoMesmo(af, noQuadro(bf, ga)) && cruzaNoMesmo(noQuadro(af, gb), bf);
};

/** Segmento (a→b) cruza o retângulo `c`, expandido por `folga`? */
export function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: { x0: number; y0: number; x1: number; y1: number }, folga = 0): boolean {
  let t0 = 0;
  let t1 = 1;
  const x0 = c.x0 - folga;
  const y0 = c.y0 - folga;
  const x1 = c.x1 + folga;
  const y1 = c.y1 + folga;
  // Rejeição barata (quase todos os segmentos ficam longe): a busca de lugar para os textos chama isto milhões de vezes.
  if ((a.x < x0 && b.x < x0) || (a.x > x1 && b.x > x1) || (a.y < y0 && b.y < y0) || (a.y > y1 && b.y > y1)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

export interface LajeDoNivel {
  c: ContextoLaje;
  /** Deslocamento do quadro local da laje para o quadro do projeto girado `c.giro`. */
  origem: Vec2;
}

export const marcaDe = (project: Project, e: Parameters<typeof marcaDaPeca>[0]): string => marcaDaPeca(e, project);

export const ehSuperior = (b: BarraLocal): boolean => b.barra.face === 'superior' || (b.barra.face !== 'inferior' && b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length > 0.06);

/** Quanto a barra `a0..a1` sobrepõe uma já posta, quando é emenda (sobreposição curta nas pontas, não barras paralelas). */
export function sobreposicao(o: { a0: number; a1: number }, a0: number, a1: number): number {
  const s = Math.min(a1, o.a1) - Math.max(a0, o.a0);
  return s > 0.05 && s < 1.6 && (a0 > o.a0 + 1) === (a1 > o.a1 + 1) && Math.abs(a0 - o.a0) > 1 ? s : 0;
}

/** Quanto além das lajes uma viga ainda aparece na planta. */
export const FOLGA_VIGAS_M = 0.6;

export const pontoNoAnel = (q: Vec2, anel: readonly Vec2[]): boolean => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
  }
  return dentro;
};

export const centroDoAnel = (anel: readonly Vec2[]): Vec2 => {
  let a = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < anel.length; i++) {
    const p = anel[i]!;
    const q = anel[(i + 1) % anel.length]!;
    const cr = p.x * q.y - q.x * p.y;
    a += cr;
    sx += (p.x + q.x) * cr;
    sy += (p.y + q.y) * cr;
  }
  const s = a / 2;
  if (Math.abs(s) > 1e-12) return { x: sx / (6 * s), y: sy / (6 * s) };
  return { x: anel.reduce((m, q) => m + q.x, 0) / anel.length, y: anel.reduce((m, q) => m + q.y, 0) / anel.length };
};

/** Caixa de um texto girado (envolvente), com a mesma âncora do Pincel. */
export function caixaTextoAngulo(center: Vec2, angleGraus: number, texto: string, fontMm: number, escala: number): Caixa {
  const k = escala / 1000;
  const lw = larguraTextoMm(texto, fontMm) * k;
  const r = (angleGraus * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  const dx = c * (lw / 2) + s * (fontMm * 0.5 * k);
  const dy = s * (lw / 2) + c * (fontMm * 0.55 * k);
  const shift = fontMm * 0.175 * k;
  const at = { x: center.x + Math.sin(r) * shift, y: center.y - Math.cos(r) * shift };
  const justo = { cx: at.x, cy: at.y, rad: r, meiaL: lw / 2, meiaA: fontMm * 0.55 * k };
  return { x0: at.x - dx, y0: at.y - dy, x1: at.x + dx, y1: at.y + dy, justo };
}

/**
 * O segmento cruza o texto? Em texto oblíquo a conta é no retângulo justo: a caixa alinhada aos eixos de um texto a 30°
 * cobre várias vezes a área das letras e recusaria o lugar encostado na própria barra.
 */
export function segmentoCruzaTexto(a: Vec2, b: Vec2, c: Caixa, folga = 0): boolean {
  if (!segmentoCruzaCaixa(a, b, c, folga)) return false;
  if (!c.justo) return true;
  const { cx, cy, rad, meiaL, meiaA } = c.justo;
  const cos = Math.cos(rad);
  const sen = Math.sin(rad);
  const local = (q: Vec2): Vec2 => ({ x: (q.x - cx) * cos + (q.y - cy) * sen, y: (q.y - cy) * cos - (q.x - cx) * sen });
  return segmentoCruzaCaixa(local(a), local(b), { x0: -meiaL, y0: -meiaA, x1: meiaL, y1: meiaA }, folga);
}

export interface ResultadoFace {
  /** Fecha o desenho com o título `acima` metros sobre a planta (altura comum às plantas do pavimento). */
  titular: (acima: number) => DesenhoDetalhe;
  /** Quanto o desenho passa acima da planta (m). */
  acima: number;
  /** Planta densa: a armadura vai separada em X e Y. */
  separar: boolean;
}

/**
 * Lugar do círculo com o nome da laje: sempre dentro dela. Tenta livre no raio cheio e depois menor, primeiro nas
 * posições preferidas e depois numa malha fina (beiral e lajes recortadas); sem lugar livre, o primeiro dentro.
 */
export function lugarDoCirculo(
  caixa: { x0: number; x1: number; y0: number; y1: number },
  raios: readonly number[],
  dentro: (q: Vec2, r: number) => boolean,
  livre: (q: Vec2, r: number, apertado: boolean) => boolean,
): { q: Vec2; r: number } | null {
  const { x0, x1, y0, y1 } = caixa;
  const fracoes = [0.5, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88, 0.4, 0.6];
  const candidatos = (r: number): Vec2[] => {
    const out = fracoes.flatMap((fy) => fracoes.map((fx) => ({ x: x0 + (x1 - x0) * fx, y: y0 + (y1 - y0) * fy })));
    const passo = Math.max(r / 2, Math.max(x1 - x0, y1 - y0) / 160);
    for (let y = y0 + r; y <= y1 - r; y += passo) for (let x = x0 + r; x <= x1 - r; x += passo) out.push({ x, y });
    return out.filter((q) => dentro(q, r));
  };
  const porRaio = raios.map((r) => ({ r, qs: candidatos(r) }));
  for (const apertado of [false, true]) {
    for (const { r, qs } of porRaio) {
      const q = qs.find((c) => livre(c, r, apertado));
      if (q) return { q, r };
    }
  }
  return null;
}
