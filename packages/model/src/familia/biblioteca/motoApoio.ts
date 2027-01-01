import type { Corpo, FormaCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import { corpo } from './mepCorposComum.ts';
import { MALHAS_MOTO, type NomeGaiolaMoto } from './motoMalhas.gerado.ts';

/*
 * Apoio dos corpos da moto. Medidas em mm; `x` é contado do eixo da moto (o meio da largura, positivo para o lado esquerdo de quem
 * pilota), `y` cresce da roda da frente para trás e `z` sobe do chão.
 */

export type N = number | string;
export type P3 = readonly [N, N, N];
type Papel = Corpo['papel'];

// Materiais do catálogo único.
export const PNEU = 'comp_borracha_pneu';
export const PRETO = 'comp_aco_preto_fosco';
export const PLASTICO = 'comp_preto_fosco';
export const GRAFITE = 'comp_grafite';
export const ALUMINIO = 'comp_aluminio';
export const ACO = 'comp_aco';
export const FUNDIDO = 'comp_aco';
export const CROMADO = 'comp_cromado';
export const COR = 'cor';
export const RODA = 'corRoda';

// Geometria básica: eixos das rodas, raio do pneu e inclinação do garfo.
export const EIXO_D = 309;
export const EIXO_T = 1620;
export const ALTURA_EIXO = 308.5;
const CASTER = 25.5;
const SEN = Math.sin((CASTER * Math.PI) / 180);
const COS = Math.cos((CASTER * Math.PI) / 180);

const t = (v: N): string => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v);
/** Coordenada x da família a partir do eixo da moto. */
export const ex = (x: N): string => (x === 0 ? 'L / 2' : `L / 2 + (${t(x)})`);
export const ponto = ([x, y, z]: P3): Ponto3 => [ex(x), t(y), t(z)];

/** Ponto na linha do garfo: `s` mm acima do eixo da roda, `f` mm para trás da linha. */
export const noGarfo = (x: N, s: number, f = 0): [N, number, number] => [x, EIXO_D + s * SEN + f * COS, ALTURA_EIXO + s * COS - f * SEN];
export const GIRO_GARFO: P3 = [-CASTER, 0, 0];
/** Quadro com o perfil no plano lateral (u para trás, v para cima) e a extrusão crescendo para a esquerda da moto (+x). */
export const LATERAL: P3 = [90, 0, 90];

export const giro = (r: P3): Ponto3 => [t(r[0]), t(r[1]), t(r[2])];

export function peca(id: string, nome: string, papel: Papel, forma: FormaCorpo, em: P3, material: string, rot?: P3, extra: Partial<Corpo> = {}): Corpo {
  return { ...corpo(id, nome, papel, forma, ponto(em), material, rot === undefined ? undefined : giro(rot)), ...extra };
}

/** Par simétrico: o lado direito é o espelho vivo do esquerdo. */
export const PAR: Partial<Corpo> = { espelho: { eixo: 'x', posicao: 'L / 2', vivo: true } };

/** Círculo; com menos de 8 lados vira polígono regular (cabeça sextavada, arame da mola). */
export const circulo = (d: number, seg: number): Perfil => (seg >= 8
  ? { tipo: 'circulo', diametro: t(d), segmentos: t(seg) }
  : { tipo: 'poligono', pontos: Array.from({ length: seg }, (_, k): [string, string] => [t((d / 2) * Math.cos((2 * Math.PI * k) / seg)), t((d / 2) * Math.sin((2 * Math.PI * k) / seg))]) });

/** Tubo redondo por um caminho suave ou com raios de curva. */
export function tubo(id: string, nome: string, d: number, pontos: readonly P3[], material: string, extra: Partial<Corpo> = {}, seg = 10, raios?: number[]): Corpo {
  const caminho = raios === undefined
    ? { pontos: pontos.map(ponto), suave: true, segmentosPorCurva: '5' }
    : { pontos: pontos.map(ponto), raios: raios.map(t), segmentosPorCurva: '5' };
  return { ...corpo(id, nome, 'tubo', { tipo: 'varredura', perfil: circulo(d, seg), caminho }, ['0', '0', '0'], material), ...extra };
}

/** Cilindro com o eixo na transversal da moto, de `em` para a esquerda. */
export function eixoX(id: string, nome: string, d: number, comp: number, em: P3, material: string, extra: Partial<Corpo> = {}, seg = 16, quina = 0): Corpo {
  return peca(id, nome, 'corpo', { tipo: 'extrusao', perfil: circulo(d, seg), comprimento: t(comp), ...(quina > 0 ? { arredondarArestas: t(quina) } : {}) }, em, material, LATERAL, extra);
}

/** Peça de revolução com o eixo na transversal: `pontos` = [raio, x]. */
export function torneado(id: string, nome: string, pontos: readonly (readonly [number, number])[], em: P3, material: string, extra: Partial<Corpo> = {}, seg = 32): Corpo {
  return peca(id, nome, 'corpo', { tipo: 'revolucao', angulo: '360', segmentos: t(seg), perfil: { tipo: 'poligono', pontos: pontos.map(([r, h]) => [t(r), t(h)]) } }, em, material, LATERAL, extra);
}

/** Chapa ou bloco de contorno livre visto de lado (pontos = [y, z] da família), com `esp` na transversal a partir de `x`. */
export function recorte(id: string, nome: string, contorno: readonly (readonly [number, number])[], x: number, esp: number, material: string, extra: Partial<Corpo> = {}, op: { curva?: boolean; quina?: number; raio?: number } = {}): Corpo {
  const pontos = contorno.map(([y, z]): [string, string] => [t(y), t(z)]);
  const perfil: Perfil = op.curva === true
    ? { tipo: 'contorno', externo: { tipo: 'pontos', pontos } }
    : { tipo: 'poligono', pontos, ...(op.raio === undefined ? {} : { raioCanto: t(op.raio) }) };
  return peca(id, nome, 'corpo', { tipo: 'extrusao', perfil, comprimento: t(esp), ...(op.quina === undefined ? {} : { arredondarArestas: t(op.quina) }) }, [x, 0, 0], material, LATERAL, extra);
}

/** Bloco de cantos redondos centrado em x e y, com a base em `em`. */
export function caixa(id: string, nome: string, dx: number, dy: number, dz: number, em: P3, material: string, rot?: P3, extra: Partial<Corpo> = {}, raio = 6, quina = 0): Corpo {
  return peca(id, nome, 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: t(dx), altura: t(dy), raio: t(raio) }, comprimento: t(dz), ...(quina > 0 ? { arredondarArestas: t(quina) } : {}) }, em, material, rot, extra);
}

/** Casca orgânica: gaiola de controle com subdivisão, no lugar desenhado ou levada para `em` (com x do eixo). */
export function casca(id: string, nome: string, malha: NomeGaiolaMoto, material: string, em?: P3, extra: Partial<Corpo> = {}): Corpo {
  const g = MALHAS_MOTO[malha];
  const [x0, y0, z0, dx, dy, dz] = g.caixa;
  const mais = (a: number, b: N): string => (b === 0 ? t(a) : `${t(a)} + (${t(b)})`);
  const [ox, oy, oz] = em ?? [0, 0, 0];
  return {
    ...corpo(id, nome, 'corpo', {
      tipo: 'malhaEditavel', largura: t(dx), profundidade: t(dy), altura: t(dz),
      vertices: g.vertices, faces: g.faces, subdivisao: g.subdivisao, ...(g.vincos === undefined ? {} : { vincos: g.vincos }), ...(g.materiais === undefined ? {} : { materiais: g.materiais }),
    }, [`L / 2 + ${mais(x0, ox)}`, mais(y0, oy), mais(z0, oz)], material),
    ...extra,
  };
}

/** Casca desenhada em torno da própria origem, girada `graus` em torno da transversal e levada para `em`. */
export function cascaGirada(id: string, nome: string, malha: NomeGaiolaMoto, material: string, em: readonly [number, number, number], graus: number, extra: Partial<Corpo> = {}): Corpo {
  const [x0, y0, z0] = MALHAS_MOTO[malha].caixa;
  const a = (graus * Math.PI) / 180;
  const origem = ponto([em[0] + x0, em[1] + y0 * Math.cos(a) - z0 * Math.sin(a), em[2] + y0 * Math.sin(a) + z0 * Math.cos(a)]);
  return { ...casca(id, nome, malha, material), quadro: { origem, rotacao: giro([graus, 0, 0]) }, ...extra };
}
