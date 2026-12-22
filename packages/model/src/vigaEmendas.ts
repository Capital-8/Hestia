// Onde emendar a barra longitudinal de uma viga mais comprida que a barra comprada. Só posiciona o desenho: a de cima
// emenda no trecho central do vão, a de baixo sobre o apoio (ou junto dele).
import type { ArmaduraDef, ArmaduraFace } from './armadura.ts';
import { beamLength, type Beam } from './beam.ts';
import { COMPRIMENTO_BARRA_PADRAO_MM, type ZonasDeEmenda } from './emendaBarras.ts';
import type { Project } from './types.ts';
import { apoiosIntermediariosDaViga, vaosDaViga } from './vigaApoios.ts';

type P3 = readonly [number, number, number];

/**
 * O que os caches precisam olhar além da própria viga: a posição dos apoios, só quando alguma barra pode passar do
 * comprimento comprado (as demais vigas não olham os vizinhos). A folga de 2 m conta os ganchos das pontas.
 */
export function dependenciaDasEmendas(project: Project, beam: Beam, regras: unknown): string {
  const lista = Array.isArray(regras) ? (regras as ArmaduraDef[]) : [];
  const maximoMm = Math.min(COMPRIMENTO_BARRA_PADRAO_MM, ...lista.map((r) => r?.comprimentoMaximoMm || COMPRIMENTO_BARRA_PADRAO_MM));
  if (!(beamLength(beam) > maximoMm / 1000 - 2)) return '';
  return apoiosIntermediariosDaViga(project, beam).map((a) => `${a.s}:${a.larguraM}`).join('|');
}

/** Comprimento de arco em que a barra passa pela posição `s` do eixo da viga. */
function arcoEm(pontos: readonly P3[], estacas: readonly number[], s: number): number {
  let arco = 0;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const sa = estacas[i - 1]!;
    const sb = estacas[i]!;
    if (Math.abs(sb - sa) > 1e-6 && (s - sa) * (s - sb) <= 0) return arco + (l * (s - sa)) / (sb - sa);
    arco += l;
  }
  // antes da primeira ponta ou depois da última, no sentido em que a barra corre
  const cresce = estacas[estacas.length - 1]! >= estacas[0]!;
  return (s < Math.min(estacas[0]!, estacas[estacas.length - 1]!)) === cresce ? 0 : arco;
}

/** Zonas (em arco da barra) para o meio das emendas; `undefined` = viga em arco ou barra de pele (peças iguais). */
export function zonasDeEmendaDaViga(project: Project, beam: Beam, face: ArmaduraFace | undefined, pontos: readonly P3[]): ZonasDeEmenda | undefined {
  if ((beam.sag ?? 0) !== 0 || (face !== 'superior' && face !== 'inferior')) return undefined;
  const L = beamLength(beam);
  const ux = (beam.b.x - beam.a.x) / L;
  const uy = (beam.b.y - beam.a.y) / L;
  const estacas = pontos.map((p) => (p[0] - beam.a.x) * ux + (p[1] - beam.a.y) * uy);
  const apoios = apoiosIntermediariosDaViga(project, beam);
  const vaos = vaosDaViga(beam, apoios);
  const emArco = (de: number, ate: number): [number, number] => {
    const a = arcoEm(pontos, estacas, de);
    const b = arcoEm(pontos, estacas, ate);
    return [Math.min(a, b), Math.max(a, b)];
  };
  const fracao = (v: { de: number; ate: number }, i: number, f: number): [number, number] => emArco(v.de + (v.ate - v.de) * i, v.de + (v.ate - v.de) * f);
  if (face === 'superior') return [vaos.map((v) => fracao(v, 1 / 3, 2 / 3))];
  return [apoios.map((a) => emArco(a.s - a.larguraM / 2, a.s + a.larguraM / 2)), vaos.flatMap((v) => [fracao(v, 0, 1 / 4), fracao(v, 3 / 4, 1)])];
}
