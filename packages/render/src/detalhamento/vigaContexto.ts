import {
  barrasDoElemento,
  findBeamType,
  isBeam,
  posicoesComBarrasDoElemento,
  type Beam,
  type BeamType,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { PerfilCor } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';
import {
  apoiosDaViga,
  projetarBarras,
  quadroDaViga,
  zonasDeEstribo,
  type ApoioViga,
  type BarraProjetada,
  type QuadroViga,
  type ZonaEstribo,
} from './vigaDados.ts';

/** Uma posição (N) de barra longitudinal ou de pele pronta para virar uma linha da elevação (tudo em m reais). */
export interface LinhaBarra {
  posicao: PosicaoBarra;
  face: 'sup' | 'inf' | 'pele';
  sMin: number;
  sMax: number;
  /** Altura média da barra (m acima da face de baixo). */
  h: number;
  /** Pernas dobradas nas pontas (m); 0 = sem perna. Apontam para dentro da viga. */
  perna0: number;
  perna1: number;
  /** Trecho reto entre as dobras (m), o que se cota sobre a barra. */
  retoM: number;
  barraProj: BarraProjetada;
}

export interface PosicaoEstribo {
  posicao: PosicaoBarra;
  zonas: ZonaEstribo[];
  modelo: BarraProjetada;
}

export interface CorteViga {
  id: 'A' | 'B';
  s: number;
}

export interface ContextoViga {
  beam: Beam;
  tipo: BeamType;
  marca: string;
  q: QuadroViga;
  apoios: ApoioViga[];
  barras: BarraProjetada[];
  linhas: LinhaBarra[];
  estribos: PosicaoEstribo[];
  cortes: CorteViga[];
  lang: Lang;
  perfil: PerfilCor;
  escalaElevacao: number;
  escalaCorte: number;
  avisos: string[];
}

const assinatura = (b: { bitolaMm: number; comprimentoM: number; papel: string }): string => `${b.papel}|${b.bitolaMm}|${b.comprimentoM.toFixed(4)}`;

function linhaDaPosicao(posicao: PosicaoBarra, bp: BarraProjetada, altura: number): LinhaBarra {
  const ss = bp.pts.map((p) => p.s);
  const sMin = Math.min(...ss);
  const sMax = Math.max(...ss);
  const h = bp.pts.reduce((a, p) => a + p.h, 0) / Math.max(1, bp.pts.length);
  const c = posicao.forma.cotasMm.map((v) => v / 1000);
  let perna0 = 0;
  let perna1 = 0;
  let retoM = Math.max(0, sMax - sMin);
  const primeiroVertical = bp.pts.length > 1 && Math.abs(bp.pts[1]!.s - bp.pts[0]!.s) < 1e-4 && Math.abs(bp.pts[1]!.h - bp.pts[0]!.h) > 1e-4;
  if (posicao.forma.codigo === 'U' && c.length >= 3) {
    perna0 = c[0]!;
    retoM = c[1]!;
    perna1 = c[2]!;
  } else if (posicao.forma.codigo === 'L' && c.length >= 2) {
    retoM = c[0]!;
    if (primeiroVertical) perna0 = c[1]!;
    else perna1 = c[1]!;
  } else if (posicao.forma.codigo === 'reta' && c.length >= 1) {
    retoM = c[0]!;
  }
  const face: LinhaBarra['face'] = posicao.papel === 'pele' ? 'pele' : h >= altura / 2 ? 'sup' : 'inf';
  return { posicao, face, sMin, sMax, h, perna0, perna1, retoM, barraProj: bp };
}

/** Monta tudo o que os desenhos da viga leem do app; `null` quando o elemento não é uma viga. */
export function montarContextoViga(project: Project, beamId: string, opcoes: OpcoesDetalhe = {}): ContextoViga | null {
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return null;
  const tipo = findBeamType(project, beam.typeId);
  const q = quadroDaViga(project, beam, tipo);
  const avisos: string[] = [];
  const barras = projetarBarras(q, barrasDoElemento(project, beam));
  const pos = posicoesComBarrasDoElemento(project, beam);
  if (pos.length === 0) avisos.push('sem-armadura');
  const porAssinatura = new Map<string, BarraProjetada[]>();
  for (const b of barras) {
    const k = assinatura(b.barra);
    const l = porAssinatura.get(k);
    if (l) l.push(b);
    else porAssinatura.set(k, [b]);
  }
  const linhas: LinhaBarra[] = [];
  const estribos: PosicaoEstribo[] = [];
  for (const { posicao, barra } of pos) {
    if (!barra) continue;
    const grupo = porAssinatura.get(assinatura(barra));
    if (!grupo || grupo.length === 0) continue;
    if (posicao.papel === 'estribo' || posicao.papel === 'estriboVertical') {
      estribos.push({ posicao, zonas: zonasDeEstribo(grupo), modelo: grupo[0]! });
    } else if (posicao.papel === 'longitudinal' || posicao.papel === 'pele') {
      linhas.push(linhaDaPosicao(posicao, grupo[0]!, q.altura));
    }
  }
  const marca = beam.marca ?? (beam.mark || beam.id);
  // Cortes: A perto do apoio inicial e B no meio do vão, sempre sobre um estribo (a seção mostra o estribo cortado).
  const sEst = estribos.flatMap((e) => e.zonas.flatMap((z) => z.barras)).map((b) => b.pts.reduce((a, p) => a + p.s, 0) / Math.max(1, b.pts.length));
  const perto = (alvo: number): number => (sEst.length === 0 ? alvo : sEst.reduce((m, s) => (Math.abs(s - alvo) < Math.abs(m - alvo) ? s : m), sEst[0]!));
  const sA = perto(Math.min(0.6, q.L * 0.15));
  const sB = perto(q.L * 0.5);
  const cortes: CorteViga[] = [
    { id: 'A', s: sA },
    ...(Math.abs(sB - sA) > q.L * 0.1 ? [{ id: 'B' as const, s: sB }] : []),
  ];
  return {
    beam,
    tipo,
    marca,
    q,
    apoios: apoiosDaViga(project, beam, q.L),
    barras,
    linhas,
    estribos,
    cortes,
    lang: opcoes.lang ?? project.lang ?? 'pt',
    perfil: opcoes.perfil ?? 'mono',
    escalaElevacao: opcoes.escalaElevacao ?? 50,
    escalaCorte: opcoes.escalaCorte ?? 25,
    avisos,
  };
}
