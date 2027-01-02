import type { Raio3DInfo, SegmentoPrevia3D } from './types.ts';

/*
 * Plano de trabalho LIVRE no 3D (proposta/plano-trabalho-3d).
 *
 * Os modos antigos só davam planos horizontais (nível ativo, outro nível) ou a face sob o cursor, que some quando o mouse sai
 * dela. O plano livre é um plano qualquer, guardado até o usuário trocar, que se cria de quatro jeitos:
 *  - em pé:        vertical, passando pelo ponto apontado, de frente para a câmera (encaixa em X ou Y quando está perto);
 *  - 3 pontos:     o plano que passa por três pontos clicados (pode ser inclinado);
 *  - eixo:         perpendicular a X, Y ou Z, passando pelo ponto apontado;
 *  - face fixada:  a face que estava sob o cursor vira um plano que fica, mesmo com o mouse fora dela.
 *
 * Tudo aqui é puro (sem three e sem o modelo): só vetores em metros, z absoluto. O mesmo código serve ao projeto e ao criador
 * de móveis, que trabalha no quadro da família.
 */

export type V3l = [number, number, number];
export type OrigemPlanoLivre = 'emPe' | 'tresPontos' | 'eixo' | 'face';
export type EixoPlano = 'x' | 'y' | 'z';

export interface PlanoLivre3D {
  /** Ponto de apoio (absoluto). É a origem da grade do plano. */
  ponto: V3l;
  /** Normal unitária. */
  normal: V3l;
  /** Como o plano foi criado (só para o rótulo e para a dica). */
  origem: OrigemPlanoLivre;
  /** Eixo, quando `origem === 'eixo'` (ou quando o plano em pé encaixou num eixo). */
  eixo?: EixoPlano;
  /** Nome dado pelo usuário a um plano guardado. */
  nome?: string;
}

/** Só o que define um plano: ponto de apoio e normal (serve ao plano livre e ao `PlanoTrabalho3D`). */
export interface ApoioPlano {
  ponto: readonly number[];
  normal: readonly number[];
}

const EPS = 1e-9;
/** Abaixo deste cosseno entre o raio e o plano, o raio passa "de raspão": a interseção fica longe demais e salta. */
export const COS_RASPAO = 0.08;
/** Ângulo (graus) até onde o plano em pé encaixa no eixo X ou Y mais próximo. */
export const ENCAIXE_EIXO_GRAUS = 12;

const norma = (d: readonly number[]): number => Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
export const normalizar3 = (d: readonly number[]): V3l => {
  const n = norma(d) || 1;
  return [(d[0] ?? 0) / n, (d[1] ?? 0) / n, (d[2] ?? 0) / n];
};
const dot = (a: readonly number[], b: readonly number[]): number => (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
const sub = (a: readonly number[], b: readonly number[]): V3l => [(a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0)];
const cross = (a: readonly number[], b: readonly number[]): V3l => [
  (a[1] ?? 0) * (b[2] ?? 0) - (a[2] ?? 0) * (b[1] ?? 0),
  (a[2] ?? 0) * (b[0] ?? 0) - (a[0] ?? 0) * (b[2] ?? 0),
  (a[0] ?? 0) * (b[1] ?? 0) - (a[1] ?? 0) * (b[0] ?? 0),
];
const v3 = (p: readonly number[]): V3l => [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];

/** Normal do eixo: X -> plano YZ (normal X), Y -> plano XZ (normal Y), Z -> plano horizontal (normal Z). */
export function normalDoEixo(eixo: EixoPlano): V3l {
  return eixo === 'x' ? [1, 0, 0] : eixo === 'y' ? [0, 1, 0] : [0, 0, 1];
}

/** Plano perpendicular ao eixo passando por `ponto`. */
export function planoDoEixo(eixo: EixoPlano, ponto: readonly number[]): PlanoLivre3D {
  return { ponto: v3(ponto), normal: normalDoEixo(eixo), origem: 'eixo', eixo };
}

/**
 * Plano EM PÉ (vertical) passando por `ponto`, de frente para quem olha na direção `direcaoOlhar`.
 * A normal é a direção do olhar deitada no chão e virada para a câmera; a menos de `ENCAIXE_EIXO_GRAUS` de X ou Y, encaixa no eixo
 * (o desenho fica alinhado com a casa). Olhando reto de cima, não há "frente": usa o plano XZ (normal Y).
 */
export function planoEmPe(ponto: readonly number[], direcaoOlhar: readonly number[], encaixeGraus = ENCAIXE_EIXO_GRAUS): PlanoLivre3D {
  const h: V3l = [-(direcaoOlhar[0] ?? 0), -(direcaoOlhar[1] ?? 0), 0];
  if (norma(h) < 1e-6) return { ponto: v3(ponto), normal: [0, 1, 0], origem: 'emPe', eixo: 'y' };
  const n = normalizar3(h);
  const lim = Math.cos((encaixeGraus * Math.PI) / 180);
  if (Math.abs(n[0]) >= lim) return { ponto: v3(ponto), normal: [Math.sign(n[0]), 0, 0], origem: 'emPe', eixo: 'x' };
  if (Math.abs(n[1]) >= lim) return { ponto: v3(ponto), normal: [0, Math.sign(n[1]), 0], origem: 'emPe', eixo: 'y' };
  return { ponto: v3(ponto), normal: n, origem: 'emPe' };
}

/**
 * Plano pelos três pontos `a`, `b`, `c` (apoio em `a`). `null` se os pontos são quase o mesmo ou estão em linha (não definem plano).
 * A normal fica para cima quando o plano é deitado e, em pé, do lado de `lado` (ex.: a câmera), se informado.
 */
export function planoPorTresPontos(a: readonly number[], b: readonly number[], c: readonly number[], lado?: readonly number[]): PlanoLivre3D | null {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const n = cross(ab, ac);
  const escala = Math.max(norma(ab) * norma(ac), EPS);
  // Seno do ângulo entre AB e AC: abaixo de ~0,6° os pontos estão praticamente em linha.
  if (norma(ab) < 1e-4 || norma(ac) < 1e-4 || norma(n) / escala < 0.01) return null;
  let normal = normalizar3(n);
  if (lado) {
    if (dot(normal, sub(lado, a)) < 0) normal = [-normal[0], -normal[1], -normal[2]];
  } else if (normal[2] < -EPS) {
    normal = [-normal[0], -normal[1], -normal[2]];
  }
  return { ponto: v3(a), normal, origem: 'tresPontos' };
}

/** Plano que fica no lugar da face sob o cursor (a face deixa de depender do mouse). */
export function planoDaFace(ponto: readonly number[], normal: readonly number[]): PlanoLivre3D {
  return { ponto: v3(ponto), normal: normalizar3(normal), origem: 'face' };
}

/**
 * Eixos (u, v) do plano, unitários e ortogonais entre si e à normal. Deitado: X e Y do mundo. Em pé: u no chão e v para cima,
 * para a grade e as medidas ficarem "de pé" como numa elevação. Inclinado: u no chão (linha de nível) e v subindo a rampa.
 */
export function eixosDoPlanoLivre(normal: readonly number[]): { u: V3l; v: V3l } {
  const n = normalizar3(normal);
  if (Math.abs(n[2]) > 0.999) return { u: [1, 0, 0], v: [0, 1, 0] };
  const u = normalizar3([-n[1], n[0], 0]);
  const v = normalizar3(cross(n, u));
  return { u, v: v[2] < 0 ? [-v[0], -v[1], -v[2]] : v };
}

/** Coordenadas (u, v) de `p` no plano, a partir do ponto de apoio. */
export function coordenadasNoPlano(plano: ApoioPlano, p: readonly number[]): { u: number; v: number } {
  const { u, v } = eixosDoPlanoLivre(plano.normal);
  const r = sub(p, plano.ponto);
  return { u: dot(r, u), v: dot(r, v) };
}

/** Ponto do mundo a partir das coordenadas (u, v) do plano. */
export function pontoDasCoordenadas(plano: ApoioPlano, cu: number, cv: number): V3l {
  const { u, v } = eixosDoPlanoLivre(plano.normal);
  const o = v3(plano.ponto);
  return [o[0] + u[0] * cu + v[0] * cv, o[1] + u[1] * cu + v[1] * cv, o[2] + u[2] * cu + v[2] * cv];
}

/** Projeção ortogonal de `p` sobre o plano. */
export function projetarNoPlanoLivre(plano: ApoioPlano, p: readonly number[]): V3l {
  const n = normalizar3(plano.normal);
  const d = dot(sub(p, plano.ponto), n);
  return [(p[0] ?? 0) - n[0] * d, (p[1] ?? 0) - n[1] * d, (p[2] ?? 0) - n[2] * d];
}

/**
 * Ponto do raio sobre o plano SEM SALTO. Com o raio cruzando o plano de frente, é a interseção comum. Quando o raio passa de
 * raspão (quase paralelo) ou o plano está atrás da câmera, a interseção iria para longe (ou para a posição da câmera); então
 * o ponto é a projeção, no plano, do ponto do raio mais perto do apoio. O desenho anda devagar em vez de pular.
 * `raspao` diz qual dos dois aconteceu (a interface pode sugerir girar a vista).
 */
export function pontoNoPlanoSemSalto(raio: Raio3DInfo, plano: ApoioPlano): { ponto: V3l; raspao: boolean } {
  const d = normalizar3(raio.direcao);
  const n = normalizar3(plano.normal);
  const den = dot(n, d);
  if (Math.abs(den) >= COS_RASPAO) {
    const t = dot(n, sub(plano.ponto, raio.origem)) / den;
    if (t >= 0) return { ponto: [raio.origem[0] + d[0] * t, raio.origem[1] + d[1] * t, raio.origem[2] + d[2] * t], raspao: false };
  }
  const t = Math.max(0, dot(sub(plano.ponto, raio.origem), d));
  const maisPerto: V3l = [raio.origem[0] + d[0] * t, raio.origem[1] + d[1] * t, raio.origem[2] + d[2] * t];
  return { ponto: projetarNoPlanoLivre(plano, maisPerto), raspao: true };
}

/** Encaixa `p` (sobre o plano) na grade do plano de passo `passo` (m), ancorada no ponto de apoio. `passo <= 0` não encaixa. */
export function encaixarNaGradeDoPlano(plano: ApoioPlano, p: readonly number[], passo: number): V3l {
  if (!(passo > 0)) return v3(p);
  const c = coordenadasNoPlano(plano, p);
  return pontoDasCoordenadas(plano, Math.round(c.u / passo) * passo, Math.round(c.v / passo) * passo);
}

/**
 * O que mostra o plano na cena: um quadro tracejado de lado `2 * meioLado` em volta do cursor (o plano "existe" ali) e, com grade,
 * só as linhas a até `raioGrade` do cursor (grade leve, que não enche a tela). Mais o rótulo no ponto.
 */
export function segmentosDoPlanoLivre(
  plano: ApoioPlano,
  centro: readonly number[],
  opcoes: { meioLado?: number; passoGrade?: number; raioGrade?: number; rotulo?: string } = {},
): SegmentoPrevia3D[] {
  const meio = opcoes.meioLado ?? 1;
  const c = coordenadasNoPlano(plano, centro);
  const P = (a: number, b: number): V3l => pontoDasCoordenadas(plano, a, b);
  const out: SegmentoPrevia3D[] = [];
  const q = [P(c.u - meio, c.v - meio), P(c.u + meio, c.v - meio), P(c.u + meio, c.v + meio), P(c.u - meio, c.v + meio)];
  for (let i = 0; i < 4; i++) out.push({ a: q[i]!, b: q[(i + 1) % 4]!, dashed: true, fina: true });
  const passo = opcoes.passoGrade ?? 0;
  if (passo > 0) {
    const raio = Math.max(opcoes.raioGrade ?? passo * 4, passo);
    const k = Math.min(Math.ceil(raio / passo), 20);
    const cu = Math.round(c.u / passo) * passo;
    const cv = Math.round(c.v / passo) * passo;
    for (let i = -k; i <= k; i++) {
      const d = i * passo;
      const meia = Math.sqrt(Math.max(raio * raio - d * d, 0));
      if (meia <= 0) continue;
      out.push({ a: P(cu - meia, cv + d), b: P(cu + meia, cv + d), grade: true });
      out.push({ a: P(cu + d, cv - meia), b: P(cu + d, cv + meia), grade: true });
    }
  }
  if (opcoes.rotulo) {
    const p = v3(centro);
    out.push({ a: p, b: p, point: p, label: opcoes.rotulo });
  }
  return out;
}

/**
 * Vista de frente para o plano: azimute e elevação (radianos) da câmera orbital, na convenção do Hestia (Z para cima; `toCamera`
 * = [cos e · cos a, cos e · sin a, sin e]). A câmera fica do lado para onde a normal aponta e olha para `alvo`.
 */
export function vistaDeFrenteDoPlano(plano: { normal: readonly number[] }): { azimute: number; elevacao: number } {
  const n = normalizar3(plano.normal);
  const elevacao = Math.asin(Math.max(-1, Math.min(1, n[2])));
  const azimute = Math.hypot(n[0], n[1]) < 1e-6 ? -Math.PI / 2 : Math.atan2(n[1], n[0]);
  return { azimute, elevacao };
}

/** Normal virada para o lado de quem olha (o raio entra pela frente do plano). */
export function normalParaQuemOlha(normal: readonly number[], direcaoOlhar: readonly number[]): V3l {
  const n = normalizar3(normal);
  return dot(n, direcaoOlhar) > 0 ? [-n[0], -n[1], -n[2]] : n;
}

/** Inclinação do plano em graus (0 = deitado, 90 = em pé), para o rótulo. */
export function inclinacaoGraus(normal: readonly number[]): number {
  const n = normalizar3(normal);
  return (Math.acos(Math.min(1, Math.abs(n[2]))) * 180) / Math.PI;
}
