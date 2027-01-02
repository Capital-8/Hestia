/* eslint-disable max-lines -- resolução do ponto 3D: portas, superfícies, eixos e face ativa na mesma passada; a inferência pura está em `traco3d.ts`. */
import { closestOnSegment } from '@hestia/geom';
import { dominioDaFamiliaDeTubo, tipoSemConexoes, type LigacaoResolvida } from '@hestia/engine';
import {
  floorTypeThickness,
  isComponent,
  isFloor,
  isSlab,
  isWall,
  levelElevation,
  slabTypeThickness,
  unitsOf,
  wallHeight,
  wallThicknessOf,
  wallType,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo, ligacoesAbertas, ligacoesAbertasDoDominio, regrasDoDominio, temConexoes, type ContextoTraco, type LigacaoAberta } from './tuboApoio.ts';
import { podeUsarNoPlano } from './visibilidade.ts';
import { portaCompativelCom } from './tuboCorteHelper.ts';
import { dnDaPortaTexto } from './tuboPortas.ts';
import { eixosHospedeirosNoPonto, snapDirecaoHospedeiro } from './tuboEixoHospedeiro.ts';
import { extremosDoTubo, extremosDoTuboAbs, tubosDoDominio, type ExtremosTubo, type PontoTubo } from './tuboGeometria.ts';
import { paraAbsoluto, paraRelativo, posicaoAbsolutaDaLigacao, zAbsoluto } from './quadroZ.ts';
import { type MeioDeTubo } from './tuboMeio.ts';
import { DOMINIOS_DE_TUBO } from './tuboOrigem.ts';
import { planoHorizontalDoNivel, snapComoNaPlanta3d } from './snapPlano3d.ts';
import { faceDaSuperficie, inferirTraco3d, type Eixo3D, type Face3D } from './traco3d.ts';
import { encaixarNaGuia3d, projetarRaioNoEixo, textoGuiaSnap } from './tuboEixo3dGuias.ts';
import type { Lang } from './i18n.ts';
import type { PointerInfo, Raio3DInfo, SegmentoPrevia3D, Superficie3DInfo, ToolEnv } from './types.ts';
import type { Verificacao } from './tuboRota.ts';

import { encaixarNaGradeDoPlano, pontoNoPlanoSemSalto } from './planoLivre3d.ts';
/*
 * Plano de trabalho sob o cursor na vista 3D (M22): resolve ponto no mundo a partir de um raio 3D,
 * priorizando snaps (portas livres, eixos de tubo, aparelhos), trava Ctrl na cota do último ponto,
 * superfície visível mais próxima fora de disciplina bloqueada e plano horizontal padrão.
 */

export type Raio3D = Raio3DInfo;
export type SuperficieHit3D = Superficie3DInfo;
export type V3 = [number, number, number];

/**
 * Opções do ponto 3D. TODAS as cotas (`ultimoPonto`, `cotaPadrao`, `excluirOrigem`) e o ponto devolvido estão em z ABSOLUTO
 * (ver `quadroZ.ts`); o chamador converte para o z relativo ao nível de gravação só na borda.
 */
export interface ModoPonto3D {
  ultimoPonto?: readonly [number, number, number];
  travarZ?: boolean;
  cotaPadrao?: number;
  toleranciaSnapM?: number;
  excluirCompId?: Id;
  excluirOrigem?: readonly number[];
  candidatosSuperficie?: readonly SuperficieHit3D[];
  semSnaps?: boolean;
  /** Ignora superfícies (nem a malha sintética): sobra o plano horizontal em `cotaPadrao`. Usado pelo plano de trabalho quando nenhuma superfície vale. */
  semSuperficies?: boolean;
  /**
   * Plano de apoio qualquer (plano de trabalho livre: em pé, inclinado, por 3 pontos). Quando presente, o ponto sem superfície cai
   * neste plano, sem salto quando o raio passa de raspão, em vez do plano horizontal em `cotaPadrao`.
   */
  planoApoio?: { ponto: readonly number[]; normal: readonly number[] };
  /** Passo (m) da grade do `planoApoio`: o ponto que cai no plano encaixa nela. */
  gradeM?: number;
  /** Filtro opcional de compatibilidade para impedir que uma porta incompatível no mesmo ponto mascare a válida. */
  aceitarPorta?: (ab: LigacaoAberta) => boolean;
  /** Sistema das portas candidatas: usa o índice por domínio (sem varrer todas as pontas a cada quadro). */
  dominioPorta?: string;
  /** Sistema dos tubos candidatos ao snap de meio de trecho: usa o índice por domínio antes da geometria. */
  dominioTubo?: string;
  /** Filtro opcional dos tubos no snap e na superfície sintética (a ferramenta Tubo só aceita o mesmo sistema). */
  aceitarTubo?: (c: Component) => boolean;
}

export interface ResultadoPonto3D {
  ponto: V3;
  origem: 'porta' | 'tubo' | 'aparelho' | 'superficie' | 'plano';
  elementId?: Id;
  ligacao?: LigacaoAberta;
  /** Meio do tubo sob o cursor: `ext` e `xyz` ficam no quadro do nível do próprio tubo (como o motor); `ponto` é o absoluto. */
  meio?: MeioDeTubo;
}

/** Ajustes do traçado 3D (T-traço): eixo escolhido/travado, face ativa e idioma das dicas. */
export interface OpcoesTraco3D {
  eixoForcado?: Eixo3D | null;
  /** Cota (m, relativa ao nível) que o usuário mudou no meio do traçado. */
  cotaPedida?: number;
  face?: Face3D | null;
  lang?: Lang;
  /** Trava vertical (tecla V / botão Vertical): o ponto segue a projeção do raio no eixo Z a partir do início. */
  travarVertical?: boolean;
}

const EPS = 1e-9;

function normalizarDir(d: readonly [number, number, number]): V3 {
  const n = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** Interseção do raio com o plano horizontal `z = cota` (ou projeção quando paralelo). */
export function intersectarPlanoHorizontal(raio: Raio3D, z: number): V3 {
  const d = normalizarDir(raio.direcao);
  if (Math.abs(d[2]) > 1e-6) {
    const t = (z - raio.origem[2]) / d[2];
    if (t >= 0) return [raio.origem[0] + d[0] * t, raio.origem[1] + d[1] * t, z];
  }
  return [raio.origem[0], raio.origem[1], z];
}

function distPontoAoRaio(raio: Raio3D, p: readonly [number, number, number]): { dRaio: number; tRaio: number } {
  const d = normalizarDir(raio.direcao);
  const wx = p[0] - raio.origem[0];
  const wy = p[1] - raio.origem[1];
  const wz = p[2] - raio.origem[2];
  const t = Math.max(0, wx * d[0] + wy * d[1] + wz * d[2]);
  const qx = raio.origem[0] + d[0] * t;
  const qy = raio.origem[1] + d[1] * t;
  const qz = raio.origem[2] + d[2] * t;
  return { dRaio: Math.hypot(p[0] - qx, p[1] - qy, p[2] - qz), tRaio: t };
}

function distSegmentoAoRaio(
  raio: Raio3D,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): { d: number; u: number; ponto: V3; tRaio: number } {
  const d = normalizarDir(raio.direcao);
  const v: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w: V3 = [raio.origem[0] - a[0], raio.origem[1] - a[1], raio.origem[2] - a[2]];
  const A = 1;
  const B = d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
  const C = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const D = d[0] * w[0] + d[1] * w[1] + d[2] * w[2];
  const E = v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
  const denom = A * C - B * B;
  let sc = 0;
  let tc = 0;
  if (denom < EPS) {
    sc = 0;
    tc = C > EPS ? Math.max(0, Math.min(1, E / C)) : 0;
  } else {
    sc = Math.max(0, (B * E - C * D) / denom);
    tc = (A * E - B * D) / denom;
    if (tc < 0) {
      tc = 0;
      sc = Math.max(0, -D);
    } else if (tc > 1) {
      tc = 1;
      sc = Math.max(0, B - D);
    }
  }
  const pr: V3 = [raio.origem[0] + d[0] * sc, raio.origem[1] + d[1] * sc, raio.origem[2] + d[2] * sc];
  const ps: V3 = [a[0] + v[0] * tc, a[1] + v[1] * tc, a[2] + v[2] * tc];
  return { d: Math.hypot(pr[0] - ps[0], pr[1] - ps[1], pr[2] - ps[2]), u: tc, ponto: ps, tRaio: sc };
}

function pontoEmPoligono2D(pt: { x: number; y: number }, poly: readonly { x: number; y: number }[]): boolean {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x, yi = poly[i]!.y;
    const xj = poly[j]!.x, yj = poly[j]!.y;
    if (((yi > pt.y) !== (yj > pt.y)) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Interseção analítica de raio 3D contra lajes, pisos, paredes e tubos (fallback para testes e CPU). */
function intersectarSuperficieSintetica(p: Project, raio: Raio3D, permitido: (id: Id) => boolean, aceitarTubo?: (c: Component) => boolean): SuperficieHit3D | null {
  const d = normalizarDir(raio.direcao);
  let melhor: SuperficieHit3D | null = null;
  const aceitar = (id: Id, ponto: V3, dist: number): void => {
    if (dist < 0) return;
    if (!melhor || dist < melhor.distancia) melhor = { elementId: id, ponto, distancia: dist };
  };

  for (const e of Object.values(p.elements)) {
    if (!permitido(e.id)) continue;
    if ((isSlab(e) || isFloor(e)) && Math.abs(d[2]) > 1e-6) {
      const topZ = levelElevation(p, e.levelId) + e.heightOffset;
      const esp = isSlab(e)
        ? (p.slabTypes[e.typeId] ? slabTypeThickness(p.slabTypes[e.typeId]!) : 0.12)
        : (p.floorTypes[e.typeId] ? floorTypeThickness(p.floorTypes[e.typeId]!) : 0.05);
      const botZ = topZ - esp;
      const poly = e.boundary;
      for (const zFace of [topZ, botZ]) {
        const t = (zFace - raio.origem[2]) / d[2];
        if (t <= 0) continue;
        const hx = raio.origem[0] + d[0] * t;
        const hy = raio.origem[1] + d[1] * t;
        if (poly.length >= 3 && pontoEmPoligono2D({ x: hx, y: hy }, poly)) aceitar(e.id, [hx, hy, zFace], t);
      }
    } else if (isWall(e) && e.sag === 0) {
      const zMin = levelElevation(p, e.levelId) + (e.baseOffset ?? 0);
      const zMax = zMin + wallHeight(p, e);
      const half = wallThicknessOf(wallType(p, e)) / 2 + 0.01;
      for (const zTry of [zMax, zMin]) {
        if (Math.abs(d[2]) > 1e-6) {
          const t = (zTry - raio.origem[2]) / d[2];
          if (t > 0) {
            const hx = raio.origem[0] + d[0] * t;
            const hy = raio.origem[1] + d[1] * t;
            const c = closestOnSegment({ x: hx, y: hy }, e.a, e.b);
            if (Math.hypot(hx - c.x, hy - c.y) <= half) aceitar(e.id, [hx, hy, zTry], t);
          }
        }
      }
      // Face vertical aproximada pelo segmento ao longo da parede
      const hitSeg = distSegmentoAoRaio(raio, [e.a.x, e.a.y, (zMin + zMax) / 2], [e.b.x, e.b.y, (zMin + zMax) / 2]);
      if (hitSeg.d <= Math.max(half, (zMax - zMin) / 2)) {
        const pr = [raio.origem[0] + d[0] * hitSeg.tRaio, raio.origem[1] + d[1] * hitSeg.tRaio, raio.origem[2] + d[2] * hitSeg.tRaio] as V3;
        if (pr[2] >= zMin - 0.05 && pr[2] <= zMax + 0.05) aceitar(e.id, [hitSeg.ponto[0], hitSeg.ponto[1], pr[2]], hitSeg.tRaio);
      }
    } else if (isComponent(e)) {
      if (aceitarTubo && !aceitarTubo(e)) continue;
      const ext = extremosDoTuboAbs(p, e);
      if (!ext) continue;
      const r = (ext.dn > 0 ? ext.dn / 2000 : 0.05) + 0.03;
      const hitTubo = distSegmentoAoRaio(raio, ext.a, ext.b);
      if (hitTubo.d <= r) aceitar(e.id, hitTubo.ponto, hitTubo.tRaio);
    }
  }
  return melhor;
}

/**
 * Resolve o ponto 3D sob o cursor na vista 3D:
 * 1) Snaps 3D (portas livres, eixo/pontas de tubo, centro de aparelho) excluindo ocultos/bloqueados;
 * 2) Ctrl trava Z no plano horizontal do último ponto;
 * 3) Superfície mais próxima que não pertença à disciplina bloqueada;
 * 4) Plano horizontal fallback na cota do último ponto / nível ativo.
 */
export function pontoDoTresD(env: ToolEnv, raioDoMouse: Raio3D, modo: ModoPonto3D = {}): ResultadoPonto3D {
  const p = env.project();
  const permitido = (id: Id): boolean => podeUsarNoPlano(env, id);
  const tolSnap = modo.toleranciaSnapM ?? 0.15;
  const travarZ = Boolean(modo.travarZ && modo.ultimoPonto);
  const zTravado = modo.ultimoPonto?.[2];

  if (!modo.semSnaps) {
    let bestPorta: { ab: LigacaoAberta; d: number; t: number } | null = null;
    const fontesPorta = modo.dominioPorta !== undefined ? ligacoesAbertasDoDominio(p, modo.dominioPorta) : ligacoesAbertas(p);
    for (const ab of fontesPorta) {
      if (modo.dominioPorta !== undefined && ab.lig.dominio !== modo.dominioPorta) continue;
      if (!permitido(ab.componentId) || ab.componentId === modo.excluirCompId) continue;
      if (modo.aceitarPorta && !modo.aceitarPorta(ab)) continue;
      const posAbs = posicaoAbsolutaDaLigacao(p, ab);
      if (modo.excluirOrigem && Math.hypot(posAbs[0] - (modo.excluirOrigem[0] ?? 0), posAbs[1] - (modo.excluirOrigem[1] ?? 0), posAbs[2] - (modo.excluirOrigem[2] ?? 0)) <= 1e-4) continue;
      const r = distPontoAoRaio(raioDoMouse, posAbs);
      if (r.dRaio <= tolSnap && (!bestPorta || r.dRaio < bestPorta.d - 1e-4 || (Math.abs(r.dRaio - bestPorta.d) <= 1e-4 && r.tRaio < bestPorta.t))) {
        bestPorta = { ab, d: r.dRaio, t: r.tRaio };
      }
    }
    if (bestPorta) {
      const pos = posicaoAbsolutaDaLigacao(p, bestPorta.ab);
      const ponto: V3 = [pos[0], pos[1], travarZ && zTravado !== undefined ? zTravado : pos[2]];
      return { ponto, origem: 'porta', elementId: bestPorta.ab.componentId, ligacao: bestPorta.ab };
    }

    let bestTubo: { c: Component; ext: ExtremosTubo; xyz: V3; d: number } | null = null;
    const candidatosTubo: Array<{ c: Component; ext: ExtremosTubo }> = modo.dominioTubo !== undefined
      ? [...tubosDoDominio(p, modo.dominioTubo)]
      : Object.values(p.elements).flatMap((e) => {
          if (!isComponent(e) || (modo.aceitarTubo && !modo.aceitarTubo(e))) return [];
          const ext = extremosDoTubo(p, e);
          return ext ? [{ c: e, ext }] : [];
        });
    for (const { c: e, ext } of candidatosTubo) {
      if (!permitido(e.id) || e.id === modo.excluirCompId) continue;
      if (modo.aceitarTubo && !modo.aceitarTubo(e)) continue;
      const dz = levelElevation(p, e.levelId);
      const extAbs: ExtremosTubo = dz === 0 ? ext : { ...ext, a: [ext.a[0], ext.a[1], ext.a[2] + dz], b: [ext.b[0], ext.b[1], ext.b[2] + dz] };
      const hit = distSegmentoAoRaio(raioDoMouse, extAbs.a, extAbs.b);
      if (hit.d <= tolSnap && (!bestTubo || hit.d < bestTubo.d)) {
        const snapAbs: V3 = hit.u < 0.05 ? [...extAbs.a] : hit.u > 0.95 ? [...extAbs.b] : hit.ponto;
        bestTubo = { c: e, ext, xyz: snapAbs, d: hit.d };
      }
    }
    if (bestTubo) {
      const ponto: V3 = [bestTubo.xyz[0], bestTubo.xyz[1], travarZ && zTravado !== undefined ? zTravado : bestTubo.xyz[2]];
      return { ponto, origem: 'tubo', elementId: bestTubo.c.id, meio: { c: bestTubo.c, ext: bestTubo.ext, xyz: paraRelativo(p, bestTubo.c.levelId, bestTubo.xyz) } };
    }

    let bestAp: { c: Component; pos: V3; d: number } | null = null;
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e) || !permitido(e.id) || e.id === modo.excluirCompId) continue;
      if (extremosDoTubo(p, e)) continue;
      const pos: V3 = [e.x, e.y, e.z + levelElevation(p, e.levelId)];
      const r = distPontoAoRaio(raioDoMouse, pos);
      if (r.dRaio <= tolSnap && (!bestAp || r.dRaio < bestAp.d)) bestAp = { c: e, pos, d: r.dRaio };
    }
    if (bestAp) {
      const ponto: V3 = [bestAp.pos[0], bestAp.pos[1], travarZ && zTravado !== undefined ? zTravado : bestAp.pos[2]];
      return { ponto, origem: 'aparelho', elementId: bestAp.c.id };
    }
  }

  if (travarZ && zTravado !== undefined) {
    return { ponto: intersectarPlanoHorizontal(raioDoMouse, zTravado), origem: 'plano' };
  }

  if (modo.semSuperficies) {
    // só o plano horizontal abaixo
  } else if (modo.candidatosSuperficie && modo.candidatosSuperficie.length > 0) {
    const validos = modo.candidatosSuperficie.filter((c) => permitido(c.elementId)).sort((a, b) => a.distancia - b.distancia);
    if (validos[0]) {
      return { ponto: [validos[0].ponto[0], validos[0].ponto[1], validos[0].ponto[2]], origem: 'superficie', elementId: validos[0].elementId };
    }
  } else {
    const sint = intersectarSuperficieSintetica(p, raioDoMouse, permitido, modo.aceitarTubo);
    if (sint) return { ponto: [sint.ponto[0], sint.ponto[1], sint.ponto[2]], origem: 'superficie', elementId: sint.elementId };
  }

  if (modo.planoApoio) {
    const noPlano = pontoNoPlanoSemSalto(raioDoMouse, modo.planoApoio).ponto;
    return { ponto: encaixarNaGradeDoPlano(modo.planoApoio, noPlano, modo.gradeM ?? 0), origem: 'plano' };
  }
  const zFallback = modo.ultimoPonto?.[2] ?? modo.cotaPadrao ?? levelElevation(p, env.levelId());
  return { ponto: intersectarPlanoHorizontal(raioDoMouse, zFallback), origem: 'plano' };
}

function raioDoPonteiro(env: ToolEnv, p: PointerInfo): Raio3D {
  if (p.ray3d) return p.ray3d;
  const zRef = p.hitZ ?? levelElevation(env.project(), env.levelId());
  return { origem: [p.raw.x, p.raw.y, zRef + 10], direcao: [0, 0, -1] };
}

/** Resolve ponto de `TuboTool` / `EletrodutoTool` no espaço 3D (M22). */
export function resolvePontoTubo3d(
  env: ToolEnv,
  p: PointerInfo,
  ctx: ContextoTraco,
  inicio: PontoTubo | null,
  ehFim: boolean,
  tol: number,
  bitolaLivre: boolean,
  padraoZ: number,
  opcoes: OpcoesTraco3D = {},
): { pt: PontoTubo; porta: LigacaoAberta | null; meio: MeioDeTubo | null; cursor3d: V3; rotuloEixo?: string; rotulo?: string; eixo?: Eixo3D; face?: Face3D } {
  const proj = env.project();
  const raio = raioDoPonteiro(env, p);
  // Quadro: `PontoTubo.xyz` e `padraoZ` são relativos ao nível de gravação (o ativo); o cálculo abaixo é todo em z ABSOLUTO.
  const nivel = env.levelId();
  const inicioAbs: V3 | undefined = inicio ? paraAbsoluto(proj, nivel, inicio.xyz) : undefined;
  const lang = opcoes.lang ?? 'pt';
  // Travamento vertical (V): o mouse sobe/desce pela projeção do raio no eixo Z do ponto inicial, sem depender de face ou superfície.
  if (ehFim && inicio && inicioAbs && opcoes.travarVertical) {
    const projZ = projetarRaioNoEixo(raio, inicioAbs, 'z');
    const pontoAbs: V3 = [inicioAbs[0], inicioAbs[1], projZ.ponto[2]];
    return {
      porta: null,
      meio: null,
      cursor3d: pontoAbs,
      pt: { xyz: paraRelativo(proj, nivel, pontoAbs), alvo: null },
      rotulo: textoGuiaSnap('z', projZ.parametro, lang, unitsOf(proj)),
      eixo: 'z',
    };
  }
  const pontaAlvo = ehFim ? ctx.pontas.fim : ctx.pontas.inicio;
  const dominioAlvo = pontaAlvo.dominio;
  const aceitarPorta = (ab: LigacaoAberta): boolean =>
    DOMINIOS_DE_TUBO.has(ab.lig.dominio) && ab.lig.dominio === dominioAlvo && portaCompativelCom(pontaAlvo, ab, bitolaLivre, proj);
  const aceitarTubo = (c: Component): boolean => {
    const dominio = dominioDaFamiliaDeTubo(c.familyId, proj);
    return dominio === null || dominio === ctx.pontas.inicio.dominio;
  };
  // Cota mudada no meio do traçado: o cursor vale no plano horizontal da cota NOVA (senão o ponto aparece deslocado do mouse).
  const cotaNova = ehFim && inicioAbs && opcoes.cotaPedida !== undefined && !p.ctrl ? zAbsoluto(proj, nivel, opcoes.cotaPedida) : null;
  const res = pontoDoTresD(env, raio, {
    ultimoPonto: cotaNova !== null && inicioAbs ? [inicioAbs[0], inicioAbs[1], cotaNova] : inicioAbs,
    semSuperficies: cotaNova !== null && !opcoes.face,
    travarZ: p.ctrl,
    cotaPadrao: zAbsoluto(proj, nivel, padraoZ),
    toleranciaSnapM: tol,
    excluirOrigem: inicioAbs,
    excluirCompId: inicio?.alvo?.componentId,
    candidatosSuperficie: p.superficies3d,
    aceitarPorta,
    dominioPorta: dominioAlvo,
    dominioTubo: ctx.pontas.inicio.dominio,
    aceitarTubo,
  });

  if (res.origem === 'porta' && res.ligacao && aceitarPorta(res.ligacao)) {
    const dono = proj.elements[res.ligacao.componentId] as { familyId: string } | undefined;
    const cat = dono ? proj.componentFamilies?.[dono.familyId]?.categoria : undefined;
    const comEntrada = cat !== 'eletroduto' && cat !== 'tubulacao' && cat !== 'conexao_tubo';
    const dir = res.ligacao.lig.direcaoMundo;
    const donoFam = dono ? proj.componentFamilies?.[dono.familyId] : undefined;
    const daFamilia = donoFam !== undefined && ehFamiliaDeTrechoDeTubo(donoFam) && extremosDoTubo(proj, proj.elements[res.ligacao.componentId] as never) !== null;
    const portaAbs = posicaoAbsolutaDaLigacao(proj, res.ligacao);
    return {
      porta: res.ligacao,
      meio: null,
      cursor3d: portaAbs,
      pt: {
        xyz: paraRelativo(proj, nivel, portaAbs),
        alvo: { componentId: res.ligacao.componentId, ligacaoId: res.ligacao.lig.id },
        ...(comEntrada ? { direcao: dir } : {}),
        ...(daFamilia ? { saidaDeTubo: [dir[0] ?? 0, dir[1] ?? 0, dir[2] ?? 0] as V3 } : {}),
      },
    };
  }

  const regras = regrasDoDominio(ctx, proj, ctx.pontas.inicio.dnNominal ?? 0);
  const podeDerivar = tipoSemConexoes(ctx.familia.id) !== undefined || Boolean(regras && temConexoes(proj, regras));
  // Derivação só em tubo do MESMO SISTEMA e do próprio nível de gravação, longe das pontas (na ponta vale a porta): o motor
  // confere `meio` no quadro do nível do tubo.
  const noMeioDoTubo = (() => {
    const m = res.meio;
    if (!m) return false;
    const dom = dominioDaFamiliaDeTubo(m.c.familyId, proj);
    if (dom !== null && dom !== ctx.pontas.inicio.dominio) return false;
    const ext = m.ext;
    const dx = ext.b[0] - ext.a[0], dy = ext.b[1] - ext.a[1], dz = ext.b[2] - ext.a[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-9) return false;
    const s = ((m.xyz[0] - ext.a[0]) * dx + (m.xyz[1] - ext.a[1]) * dy + (m.xyz[2] - ext.a[2]) * dz) / L;
    const margem = Math.max(tol, 0.01);
    return s > margem && L - s > margem;
  })();
  if (!p.alt && podeDerivar && res.origem === 'tubo' && res.meio && noMeioDoTubo && res.meio.c.levelId === nivel) {
    return { porta: null, meio: res.meio, cursor3d: res.ponto, pt: { xyz: res.meio.xyz, alvo: null, derivacao: true } };
  }

  // Encaixe em tela nas guias de eixo: se o cursor está a até 10 px da guia projetada, o ponto vira o ponto da guia mais
  // próximo do raio (mínima distância raio↔eixo). Vale para os três eixos; empate fica com Z.
  if (ehFim && inicio && inicioAbs && p.tela3d && !p.shift && !opcoes.eixoForcado) {
    const guia = encaixarNaGuia3d({ inicioAbs, raio, tela: p.tela3d, lang, units: unitsOf(proj) });
    if (guia) {
      return {
        porta: null,
        meio: null,
        cursor3d: guia.pontoAbs,
        pt: { xyz: paraRelativo(proj, nivel, guia.pontoAbs), alvo: null },
        rotulo: guia.rotulo,
        eixo: guia.eixo,
      };
    }
  }

  let rx = res.ponto[0];
  let ry = res.ponto[1];
  let rotuloEixo: string | undefined;
  if (ehFim && inicio && !p.shift) {
    const orig = { x: inicio.xyz[0], y: inicio.xyz[1] };
    const candidatos = [
      ...eixosHospedeirosNoPonto(proj, env.levelId(), orig),
      ...eixosHospedeirosNoPonto(proj, env.levelId(), { x: rx, y: ry }),
    ];
    const snap = snapDirecaoHospedeiro(orig, { x: rx, y: ry }, candidatos);
    if (snap) {
      rx = snap.ponto.x;
      ry = snap.ponto.y;
      rotuloEixo = snap.rotulo;
    }
  }
  let wz = res.ponto[2];
  let rotulo: string | undefined;
  let eixo: Eixo3D | undefined;
  let faceAtiva: Face3D | null = opcoes.face ?? null;
  if (ehFim && inicio) {
    const faceSobCursor = res.origem === 'superficie' && res.elementId
      ? faceDaSuperficie(proj, { elementId: res.elementId, ponto: res.ponto, distancia: 0 })
      : null;
    const inf = inferirTraco3d({
      projeto: proj,
      // Cota pedida no meio do traçado: a inferência de eixo corre no plano dela, não no do ponto inicial.
      inicio: opcoes.cotaPedida !== undefined && inicioAbs ? [inicioAbs[0], inicioAbs[1], zAbsoluto(proj, nivel, opcoes.cotaPedida)] : (inicioAbs ?? inicio.xyz),
      cursor: [rx, ry, wz],
      toleranciaM: Math.max(tol, 0.05),
      forcar: opcoes.eixoForcado ?? null,
      face: p.ctrl ? null : opcoes.face,
      faceSobCursor: p.ctrl ? null : faceSobCursor,
      lang: opcoes.lang,
    });
    rx = inf.ponto[0];
    ry = inf.ponto[1];
    wz = inf.ponto[2];
    rotulo = inf.rotulo || undefined;
    eixo = inf.eixo;
    faceAtiva = inf.face ?? faceAtiva;
  }
  // A régua da planta (extremidade, meio, interseção, perpendicular, faces e cantos de parede/laje, outros níveis) sobre o plano do ponto.
  if (!p.ctrl && !opcoes.eixoForcado) {
    const geo = snapComoNaPlanta3d(env, p, {
      plano: planoHorizontalDoNivel(proj, nivel, wz),
      cursor: [rx, ry, wz],
      ...(inicioAbs ? { inicio: inicioAbs } : {}),
      tolM: Math.max(tol, 0.005),
      lang: opcoes.lang ?? 'pt',
    });
    if (geo) {
      rx = geo.ponto[0];
      ry = geo.ponto[1];
      wz = geo.ponto[2];
      rotulo = geo.rotulo || undefined;
      eixo = undefined;
    }
  }
  const finalPt: V3 = [rx, ry, wz];
  return {
    porta: null,
    meio: null,
    cursor3d: finalPt,
    pt: { xyz: paraRelativo(proj, nivel, finalPt), alvo: null },
    ...(rotuloEixo ? { rotuloEixo } : {}),
    ...(rotulo ? { rotulo } : {}),
    ...(eixo ? { eixo } : {}),
    ...(faceAtiva ? { face: faceAtiva } : {}),
  };
}

/** Ponto final digitado ao longo do segmento 3D atual. */
export function pontoDigitado3d(inicio: readonly [number, number, number], cursor3d: readonly [number, number, number], distM: number): V3 {
  const dx = cursor3d[0] - inicio[0];
  const dy = cursor3d[1] - inicio[1];
  const dz = cursor3d[2] - inicio[2];
  const h = Math.hypot(dx, dy, dz);
  if (h < EPS) return [inicio[0] + distM, inicio[1], inicio[2]];
  return [inicio[0] + (dx / h) * distM, inicio[1] + (dy / h) * distM, inicio[2] + (dz / h) * distM];
}

/** Porta aberta ou meio de tubo sob cursor 3D para `LigarTool`. */
export function alvoLigar3d(
  env: ToolEnv,
  p: PointerInfo,
  tol: number,
  excluirCompId?: Id,
  dominio?: string,
): { porta: LigacaoAberta | null; meio: MeioDeTubo | null } {
  const aceitarPorta = (ab: LigacaoAberta): boolean =>
    DOMINIOS_DE_TUBO.has(ab.lig.dominio) && (dominio === undefined || ab.lig.dominio === dominio);
  const res = pontoDoTresD(env, raioDoPonteiro(env, p), {
    toleranciaSnapM: tol,
    excluirCompId,
    candidatosSuperficie: p.superficies3d,
    aceitarPorta,
  });
  if (res.origem === 'porta' && res.ligacao && aceitarPorta(res.ligacao)) return { porta: res.ligacao, meio: null };
  if (res.origem === 'tubo' && res.meio) return { porta: null, meio: res.meio };
  return { porta: null, meio: null };
}

/**
 * Marcadores 3D das portas livres compatíveis ao redor de `cursor3d` + destaque e dica na porta sob o cursor (`pega`).
 * `cursor3d` e `opts.excluirOrigem` em z ABSOLUTO; os marcadores saem em z absoluto (prévia). Quando `ponta` é nula, aceita qualquer ligação de tubulação/eletroduto (opcionalmente filtrada por `dominio`).
 */
export function marcadoresPortas3d(
  env: ToolEnv,
  cursor3d: readonly [number, number, number],
  ponta: LigacaoResolvida | null,
  pega: LigacaoAberta | null,
  bitolaLivre: boolean,
  opts: { excluirOrigem?: readonly number[]; excluirCompId?: Id; raioM?: number; maximo?: number; dominio?: string } = {},
): SegmentoPrevia3D[] {
  const proj = env.project();
  const raio = opts.raioM ?? 1.8;
  const maximo = opts.maximo ?? 24;
  const dist = (pos: readonly [number, number, number]): number =>
    Math.hypot(pos[0] - cursor3d[0], pos[1] - cursor3d[1], pos[2] - cursor3d[2]);
  const dominioFiltro = opts.dominio ?? ponta?.dominio;
  const base = dominioFiltro !== undefined ? ligacoesAbertasDoDominio(proj, dominioFiltro) : ligacoesAbertas(proj);
  const cand = base
    .filter((ab) => {
      if (dominioFiltro !== undefined && ab.lig.dominio !== dominioFiltro) return false;
      if (ponta && ab.lig.dominio !== ponta.dominio) return false;
      const pos = posicaoAbsolutaDaLigacao(proj, ab);
      if (opts.excluirOrigem && Math.hypot(pos[0] - (opts.excluirOrigem[0] ?? 0), pos[1] - (opts.excluirOrigem[1] ?? 0), pos[2] - (opts.excluirOrigem[2] ?? 0)) <= 1e-4) return false;
      if (!podeUsarNoPlano(env, ab.componentId)) return false;
      if (opts.excluirCompId && ab.componentId === opts.excluirCompId) return false;
      if (!DOMINIOS_DE_TUBO.has(ab.lig.dominio)) return false;
      if (opts.dominio !== undefined && ab.lig.dominio !== opts.dominio) return false;
      if (ponta && !portaCompativelCom(ponta, ab, bitolaLivre, proj)) return false;
      return dist(pos) <= raio;
    })
    .sort((a, b) => dist(posicaoAbsolutaDaLigacao(proj, a)) - dist(posicaoAbsolutaDaLigacao(proj, b)))
    .slice(0, maximo);

  const out: SegmentoPrevia3D[] = [];
  for (const ab of cand) {
    if (pega && ab.componentId === pega.componentId && ab.lig.id === pega.lig.id) continue;
    const pos = posicaoAbsolutaDaLigacao(proj, ab);
    out.push({ a: pos, b: pos, point: pos, portKind: 'livre', normal: ab.lig.direcaoMundo });
  }
  if (pega) {
    const pos = posicaoAbsolutaDaLigacao(proj, pega);
    out.push({
      a: pos,
      b: pos,
      point: pos,
      portKind: 'ativa',
      normal: pega.lig.direcaoMundo,
      label: `Porta: ${pega.lig.nome}${dnDaPortaTexto(pega.lig)}`,
    });
  }
  return out;
}

/** Prévia 3D dos segmentos planejados para `TuboTool`, `LigarTool` e `PecaLinhaTool`. */
export function segmentosVerificacao3d(inicio: PontoTubo | null, pt: PontoTubo, v: Verificacao | null, elevacao = 0): SegmentoPrevia3D[] {
  // `PontoTubo.xyz` é relativo ao nível de gravação; a prévia 3D é absoluta: soma a elevação do nível (único ponto de conversão).
  const abs = (q: readonly number[]): V3 => [q[0] ?? 0, q[1] ?? 0, (q[2] ?? 0) + elevacao];
  const out: SegmentoPrevia3D[] = [{ a: abs(pt.xyz), b: abs(pt.xyz), point: abs(pt.xyz) }];
  if (!inicio) return out;
  if (v?.bloqueio) {
    out.push({ a: abs(inicio.xyz), b: abs(pt.xyz), dashed: true, invalid: true });
    return out;
  }
  const rota = v && v.pts.length > 2 ? v.pts : [inicio, pt];
  for (let k = 1; k < rota.length; k++) {
    out.push({ a: abs(rota[k - 1]!.xyz), b: abs(rota[k]!.xyz), dashed: true });
  }
  return out;
}
