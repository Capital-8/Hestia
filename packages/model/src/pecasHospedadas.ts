import { applyTransform, type Transform, type Vec2 } from '@hestia/geom';
import { ceilingTypeThickness } from './ceiling.ts';
import { openingOffsetAfterEnds, type WallEndsPatch } from './hostedOffset.ts';
import { t, type Lang } from './i18n.ts';
import { slabRiseAt, slabTypeThickness } from './slab.ts';
import { levelElevation, wallLength } from './queries.ts';
import {
  isCeiling,
  isComponent,
  isOpening,
  isSlab,
  isWall,
  type Component,
  type HospedeiroDePeca,
  type Id,
  type Project,
  type Wall,
} from './types.ts';
import type { ValidationIssue } from './validate.ts';
import { coreSpan, wallThicknessOf } from './wallType.ts';

/*
 * Peças hospedadas em parede, laje ou forro (0.2.9). O vínculo fica no campo opcional `Component.hospedeiro` e a posição
 * da peça é DERIVADA dele: a cada comando, `sincronizarPecasHospedadas` regrava x, y, rotação (e a cota, quando o
 * hospedeiro é laje/forro). Assim a tomada, o interruptor, a caixa, a luminária ou o terminal acompanham o hospedeiro
 * quando ele é movido, engrossado/afinado, dividido ou aparado. Ao apagar o hospedeiro, a peça é solta do vínculo e
 * permanece no lugar. As conexões elétricas/hidráulicas são lidas pelo motor de conexões existente, que enxerga a porta
 * da peça na posição nova; nada aqui cria ou altera tubo.
 */

const EPS = 1e-6;
/** Arredondamento determinístico da pose (1 µm) e da rotação (1 prad, precisão suficiente para o desenho). */
const arred = (n: number): number => Math.round(n * 1e6) / 1e6;
const arredRot = (n: number): number => Math.round(n * 1e12) / 1e12;

/** Há alguma peça com vínculo de hospedagem no projeto? */
export function temPecaHospedada(p: Project): boolean {
  for (const e of Object.values(p.elements)) if (isComponent(e) && e.hospedeiro) return true;
  return false;
}

interface FaceDeParede {
  parede: Wall;
  lado: 'esquerda' | 'direita';
  comprimento: number;
  d: Vec2;
  df: Vec2;
  nf: Vec2;
  /** Coordenada `s` (ao longo da normal esquerda de a→b) da face escolhida, a partir da linha de localização. */
  sFace: number;
}

/** Coordenada da face esquerda/direita da parede segundo a linha de localização (mesma regra do quadro da parede). */
function facesDaParede(p: Project, parede: Wall): { esquerda: number; direita: number } | null {
  const tipo = p.wallTypes[parede.typeId] ?? p.wallTypes[p.defaults.wallTypeId];
  if (!tipo) return null;
  const total = wallThicknessOf(tipo);
  const core = coreSpan(tipo);
  let extOffset: number;
  switch (parede.locationLine) {
    case 'wallCenter': extOffset = total / 2; break;
    case 'coreCenter': extOffset = (core.from + core.to) / 2; break;
    case 'finishExterior': extOffset = 0; break;
    case 'finishInterior': extOffset = total; break;
    case 'coreExterior': extOffset = core.from; break;
    case 'coreInterior': extOffset = core.to; break;
    default: extOffset = total / 2;
  }
  const sign = parede.flipped ? -1 : 1;
  const sExt = sign * extOffset;
  const sInt = sign * (extOffset - total);
  return { esquerda: Math.max(sExt, sInt), direita: Math.min(sExt, sInt) };
}

/** Face de uma parede reta e vertical; `null` em parede curva, inclinada ou degenerada (a peça não tem como acompanhar). */
function faceDaParede(p: Project, parede: Wall, lado: 'esquerda' | 'direita'): FaceDeParede | null {
  if (parede.sag !== 0) return null;
  if (parede.tilt !== undefined && parede.tilt !== 0) return null;
  const dx = parede.b.x - parede.a.x;
  const dy = parede.b.y - parede.a.y;
  const comprimento = Math.hypot(dx, dy);
  if (!(comprimento > EPS)) return null;
  const d = { x: dx / comprimento, y: dy / comprimento };
  const n = { x: -d.y, y: d.x };
  const esquerda = lado === 'esquerda';
  const faces = facesDaParede(p, parede);
  if (!faces) return null;
  return {
    parede,
    lado,
    comprimento,
    d,
    df: esquerda ? d : { x: -d.x, y: -d.y },
    nf: esquerda ? n : { x: -n.x, y: -n.y },
    sFace: esquerda ? faces.esquerda : faces.direita,
  };
}

/** Medida (mm) da peça por id (`L`, `A`...): instância, tipo ou padrão da família; `reserva` sem família. */
function medidaMm(p: Project, c: Component, id: string, reserva: number): number {
  const valor = c.values?.[id];
  if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0) return valor;
  const familia = p.componentFamilies?.[c.familyId];
  const tipo = familia?.tipos.find((x) => x.id === c.typeId);
  const doTipo = tipo?.valores[id];
  if (typeof doTipo === 'number' && Number.isFinite(doTipo) && doTipo > 0) return doTipo;
  const parametro = familia?.parametros.find((x) => x.id === id);
  const padrao = parametro?.padrao;
  return typeof padrao === 'number' && Number.isFinite(padrao) && padrao > 0 ? padrao : reserva;
}

/** Largura (mm) da peça: `L` da instância, do tipo ou o padrão da família; 80 mm sem família. */
function larguraMm(p: Project, c: Component): number {
  return medidaMm(p, c, 'L', 80);
}

/** Pose (x, y, rotação) de uma peça de `larguraMm`, centrada em `aoLongo`, com a frente na face e o corpo entrando na parede. */
function poseNaFace(face: FaceDeParede, aoLongo: number, larguraMm2: number, profundidadeMm: number): { x: number; y: number; rotation: number } {
  const meia = larguraMm2 / 2000;
  const n = { x: -face.d.y, y: face.d.x };
  const c = {
    x: face.parede.a.x + face.d.x * aoLongo + n.x * face.sFace,
    y: face.parede.a.y + face.d.y * aoLongo + n.y * face.sFace,
  };
  const dentro = profundidadeMm / 1000;
  const rotation = Math.atan2(-face.df.y, -face.df.x);
  return {
    x: c.x + face.df.x * meia - face.nf.x * dentro,
    y: c.y + face.df.y * meia - face.nf.y * dentro,
    rotation: rotation <= -Math.PI ? rotation + 2 * Math.PI : rotation,
  };
}

/** Família de placa de sinalização paramétrica (a mesma marca das famílias `fam_inc_placa_*`). */
export function ehFamiliaPlacaModelo(p: Pick<Project, 'componentFamilies'>, familyId: Id): boolean {
  const f = p.componentFamilies?.[familyId];
  return !!f && f.id.startsWith('fam_inc_placa_') && f.parametros.some((x) => x.id === 'conteudo');
}

/** Valor bruto de um parâmetro da instância (values, tipo ou padrão) para a pose da placa no hospedeiro. */
function valorDaPlaca(p: Project, c: Component, id: string): boolean | number | string | undefined {
  const f = p.componentFamilies?.[c.familyId];
  const tipo = f?.tipos.find((x) => x.id === c.typeId);
  return c.values?.[id] ?? tipo?.valores[id] ?? f?.parametros.find((x) => x.id === id)?.padrao;
}

function numeroDaPlaca(p: Project, c: Component, id: string, padrao: number): number {
  const v = valorDaPlaca(p, c, id);
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : padrao;
}

function textoDaPlaca(p: Project, c: Component, id: string, padrao: string): string {
  const v = valorDaPlaca(p, c, id);
  return typeof v === 'string' && v.trim() !== '' ? v : padrao;
}

/** Pose (x, y, rotação) de uma placa na face, respeitando bandeira (perpendicular) e espessura fora da parede. */
function poseDaPlacaNaFace(
  p: Project,
  c: Component,
  centroFace: Vec2,
  df: Vec2,
  nf: Vec2,
  profundidadeMm: number,
): { x: number; y: number; rotation: number } {
  const rotationBruta = Math.atan2(-df.y, -df.x);
  const rotation = rotationBruta <= -Math.PI ? rotationBruta + 2 * Math.PI : rotationBruta;
  const montagem = textoDaPlaca(p, c, 'montagem', 'parede');
  if (montagem === 'bandeira') {
    // A placa de bandeira tem X centrado na origem e Y de −L a 0: a origem fica na própria face, estendendo para o lado livre.
    return { x: centroFace.x, y: centroFace.y, rotation };
  }
  const L = numeroDaPlaca(p, c, 'L', 300);
  const meia = L / 2000;
  const dentro = profundidadeMm / 1000;
  return {
    x: centroFace.x + df.x * meia - nf.x * dentro,
    y: centroFace.y + df.y * meia - nf.y * dentro,
    rotation,
  };
}

/** Face de uma abertura em parede reta, a partir do centro do vão e do lado escolhido. */
function faceDaAbertura(
  p: Project,
  aberturaId: Id,
  lado: 'esquerda' | 'direita',
  deslocamentoAoLongo: number,
): { centro: Vec2; d: Vec2; df: Vec2; nf: Vec2 } | null {
  const o = p.elements[aberturaId];
  if (!isOpening(o)) return null;
  const parede = p.elements[o.hostId];
  if (!isWall(parede) || parede.sag !== 0 || (parede.tilt !== undefined && parede.tilt !== 0)) return null;
  const dx = parede.b.x - parede.a.x;
  const dy = parede.b.y - parede.a.y;
  const comprimento = Math.hypot(dx, dy);
  if (!(comprimento > EPS)) return null;
  const d = { x: dx / comprimento, y: dy / comprimento };
  const n = { x: -d.y, y: d.x };
  const faces = facesDaParede(p, parede);
  if (!faces) return null;
  const esquerda = lado === 'esquerda';
  const df = esquerda ? d : { x: -d.x, y: -d.y };
  const nf = esquerda ? n : { x: -n.x, y: -n.y };
  const s = o.offset + deslocamentoAoLongo;
  if (s < -EPS || s > comprimento + EPS) return null;
  const sFace = esquerda ? faces.esquerda : faces.direita;
  return {
    centro: { x: parede.a.x + d.x * s + n.x * sFace, y: parede.a.y + d.y * s + n.y * sFace },
    d,
    df,
    nf,
  };
}

/** Altura (m) da face escolhida da laje/forro, e a espessura que define a face oposta. */
function facesDaPlaca(p: Project, hostId: Id, ponto: Vec2): { topo: number; base: number } | null {
  const e = p.elements[hostId];
  if (isCeiling(e)) {
    const topo = levelElevation(p, e.levelId) + e.heightOffset;
    const tipo = p.ceilingTypes[e.typeId];
    return { topo, base: topo - (tipo ? ceilingTypeThickness(tipo) : 0) };
  }
  if (isSlab(e)) {
    const topo = levelElevation(p, e.levelId) + e.heightOffset + slabRiseAt(e.slope, ponto);
    const tipo = p.slabTypes[e.typeId];
    return { topo, base: topo - (tipo ? slabTypeThickness(tipo) : 0) };
  }
  return null;
}

export interface PoseDaPecaHospedada {
  x: number;
  y: number;
  rotation: number;
  /** Cota (m) relativa ao piso do nível; só a laje/forro define (na parede a altura continua vindo da peça). */
  z?: number;
}

/** Pose efetiva da peça: a derivada do hospedeiro (recursiva) ou a própria pose gravada. */
function poseEfetiva(p: Project, c: Component, visitados: Set<Id>): PoseDaPecaHospedada | null {
  if (!c.hospedeiro) return { x: c.x, y: c.y, rotation: c.rotation, z: c.z };
  if (visitados.has(c.id)) return null;
  visitados.add(c.id);
  try {
    return poseDaPecaHospedadaInterno(p, c, visitados);
  } finally {
    visitados.delete(c.id);
  }
}

/** Pose derivada do hospedeiro; `null` quando o vínculo não pode ser cumprido (hospedeiro ausente ou inválido). */
export function poseDaPecaHospedada(p: Project, c: Component): PoseDaPecaHospedada | null {
  if (!c.hospedeiro) return null;
  return poseDaPecaHospedadaInterno(p, c, new Set());
}

function poseDaPecaHospedadaInterno(p: Project, c: Component, visitados: Set<Id>): PoseDaPecaHospedada | null {
  const h = c.hospedeiro;
  if (!h) return null;
  if (h.tipo === 'parede') {
    const parede = p.elements[h.id];
    if (!isWall(parede)) return null;
    const face = faceDaParede(p, parede, h.lado);
    if (!face) return null;
    if (!(h.aoLongo >= -EPS && h.aoLongo <= face.comprimento + EPS)) return null;
    if (ehFamiliaPlacaModelo(p, c.familyId)) {
      const n = { x: -face.d.y, y: face.d.x };
      const centro = {
        x: parede.a.x + face.d.x * h.aoLongo + n.x * face.sFace,
        y: parede.a.y + face.d.y * h.aoLongo + n.y * face.sFace,
      };
      return poseDaPlacaNaFace(p, c, centro, face.df, face.nf, h.profundidadeMm);
    }
    return poseNaFace(face, h.aoLongo, larguraMm(p, c), h.profundidadeMm);
  }
  if (h.tipo === 'abertura') {
    const face = faceDaAbertura(p, h.id, h.lado, h.deslocamentoAoLongo);
    if (!face) return null;
    if (ehFamiliaPlacaModelo(p, c.familyId)) return poseDaPlacaNaFace(p, c, face.centro, face.df, face.nf, h.profundidadeMm);
    return poseNaFace({ parede: p.elements[h.id] as Wall, lado: h.lado, comprimento: 0, d: face.d, df: face.df, nf: face.nf, sFace: 0 }, 0, larguraMm(p, c), h.profundidadeMm);
  }
  if (h.tipo === 'componente') {
    const donoEl = p.elements[h.id];
    if (!isComponent(donoEl) || donoEl.id === c.id) return null;
    const poseDono = poseEfetiva(p, donoEl, visitados);
    if (!poseDono) return null;
    const cos = Math.cos(poseDono.rotation);
    const sin = Math.sin(poseDono.rotation);
    const lx = donoEl.mirrored ? -h.dx : h.dx;
    const dx = lx * cos - h.dy * sin;
    const dy = lx * sin + h.dy * cos;
    return {
      x: poseDono.x + dx,
      y: poseDono.y + dy,
      rotation: poseDono.rotation + h.dRotacao,
      z: (poseDono.z ?? 0) + h.dz,
    };
  }
  const faces = facesDaPlaca(p, h.id, { x: h.x, y: h.y });
  if (!faces) return null;
  const cota = h.face === 'cima' ? faces.topo : faces.base;
  const dentro = Math.max(0, h.profundidadeMm) / 1000;
  // A cota gravada no componente é relativa ao piso do nível (`levelElevation + c.z`); o hospedeiro devolve cota absoluta.
  const elevacao = levelElevation(p, c.levelId);
  // Luminária de teto: a origem local fica no fundo da peça. Na face de baixo do forro/laje, o topo encosta nela
  // (sobreposta/pendurada) ou o aro fica na espessura prevista (embutida), em vez de a origem subir para dentro do forro.
  const montagem = p.componentFamilies?.[c.familyId]?.montagemTeto;
  if (montagem && h.face === 'baixo') {
    const deslocamentoMm = montagem.modo === 'embutida'
      ? (typeof montagem.espessuraMm === 'number' && Number.isFinite(montagem.espessuraMm) ? montagem.espessuraMm : 0)
      : medidaMm(p, c, 'A', 0);
    return { x: h.x, y: h.y, rotation: h.rotacao, z: cota - elevacao - deslocamentoMm / 1000 + dentro };
  }
  const z = (h.face === 'baixo' ? cota + dentro : cota - dentro) - elevacao;
  return { x: h.x, y: h.y, rotation: h.rotacao, z };
}

/**
 * Regrava a pose de toda peça hospedada a partir do hospedeiro. Vínculo que não pode ser cumprido é removido: a peça fica
 * solta onde está, sem perder geometria nem conexões. Roda depois de cada comando (como a sincronização da cortina).
 */
export function sincronizarPecasHospedadas(p: Project, apenas?: ReadonlySet<Id>): void {
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || !c.hospedeiro || (apenas !== undefined && !apenas.has(c.id))) continue;
    const pose = poseDaPecaHospedada(p, c);
    if (!pose) {
      delete c.hospedeiro;
      continue;
    }
    c.x = arred(pose.x);
    c.y = arred(pose.y);
    c.rotation = arredRot(pose.rotation);
    if (pose.z !== undefined) c.z = arred(pose.z);
  }
}

/**
 * Transformação do hospedeiro (mover, girar, espelhar, copiar). A parede é recomposta pelo vínculo (offset e face), então
 * aqui só o espelho inverte a face escolhida, para a peça continuar do MESMO lado físico. Laje/forro guardam a posição no
 * plano, que é transformada junto. Na cópia, a peça copiada só continua hospedada se o hospedeiro dela também foi copiado.
 */
export function transformarPecasHospedadas(p: Project, transform: Transform, ids: readonly Id[], idMap?: Record<Id, Id>): void {
  const movidos = new Set(ids);
  if (!idMap) {
    for (const c of Object.values(p.elements)) {
      if (!isComponent(c) || !c.hospedeiro || !movidos.has(c.hospedeiro.id)) continue;
      const h = c.hospedeiro;
      if (h.tipo === 'parede') {
        if (transform.kind === 'mirror') c.hospedeiro = { ...h, lado: h.lado === 'esquerda' ? 'direita' : 'esquerda' };
        continue;
      }
      if (h.tipo === 'abertura') {
        if (transform.kind === 'mirror') c.hospedeiro = { ...h, lado: h.lado === 'esquerda' ? 'direita' : 'esquerda' };
        continue;
      }
      if (h.tipo === 'componente') continue;
      const ponto = applyTransform(transform, { x: h.x, y: h.y });
      const direcao = applyTransform(transform, { x: h.x + Math.cos(h.rotacao), y: h.y + Math.sin(h.rotacao) });
      c.hospedeiro = { ...h, x: arred(ponto.x), y: arred(ponto.y), rotacao: arredRot(Math.atan2(direcao.y - ponto.y, direcao.x - ponto.x)) };
    }
    return;
  }
  for (const copiaId of Object.values(idMap)) {
    const copia = p.elements[copiaId];
    if (!isComponent(copia) || !copia.hospedeiro) continue;
    const novoHost = idMap[copia.hospedeiro.id];
    if (novoHost) copia.hospedeiro = { ...copia.hospedeiro, id: novoHost };
    else delete copia.hospedeiro;
  }
}

/**
 * Aparar/estender a parede: a peça não anda no mundo quando só uma ponta muda (mesma regra das aberturas). Peça que
 * passaria a ficar fora da parede fica solta, no lugar em que estava.
 */
export function rehostPecasHospedadas(p: Project, antes: Wall, depois: Wall, patch: WallEndsPatch): void {
  const comprimento = wallLength(depois);
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.hospedeiro?.tipo !== 'parede' || c.hospedeiro.id !== antes.id) continue;
    const h = c.hospedeiro;
    const aoLongo = openingOffsetAfterEnds(antes, h.aoLongo, patch);
    const meia = larguraMm(p, c) / 2000;
    if (aoLongo + meia < -EPS || aoLongo - meia > comprimento + EPS) {
      delete c.hospedeiro;
      continue;
    }
    h.aoLongo = arred(Math.max(meia, Math.min(comprimento - meia, aoLongo)));
  }
}

/**
 * Divisão do hospedeiro: a peça do trecho da direita passa para a parede nova (`aoLongo` recalculado a partir de `hi`); a
 * peça que cair na lacuna do corte fica solta; a da esquerda continua na parede original.
 */
export function reassociarPecasNoCorte(p: Project, hospedeiro: Wall, novoId: Id, lo: number, hi: number): void {
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.hospedeiro?.tipo !== 'parede' || c.hospedeiro.id !== hospedeiro.id) continue;
    const h = c.hospedeiro;
    if (h.aoLongo >= hi) {
      c.hospedeiro = { ...h, id: novoId, aoLongo: arred(h.aoLongo - hi) };
    } else if (h.aoLongo >= lo) {
      delete c.hospedeiro;
    }
  }
}

/** Peças que perderiam o vínculo porque o hospedeiro está na lista de exclusão (para avisar antes/depois). */
export function pecasSoltasNaExclusao(p: Project, ids: readonly Id[]): Id[] {
  const excluidos = new Set(ids);
  return Object.values(p.elements)
    .filter(isComponent)
    .filter((c) => !excluidos.has(c.id) && c.hospedeiro !== undefined && excluidos.has(c.hospedeiro.id))
    .map((c) => c.id);
}

/** Solta as peças cujo hospedeiro está sendo apagado, mantendo a pose e as conexões; devolve os ids soltos. */
export function soltarPecasDeHospedeirosExcluidos(p: Project, ids: readonly Id[]): Id[] {
  const soltas = pecasSoltasNaExclusao(p, ids);
  for (const id of soltas) {
    const c = p.elements[id];
    if (isComponent(c)) delete c.hospedeiro;
  }
  return soltas;
}

export interface PlanoTrocaDeFace {
  ok: boolean;
  motivo?: string;
  /** Patch de `updateComponent`; a sincronização seguinte regrava a pose na face nova. */
  patch?: Partial<Omit<Component, 'id' | 'kind' | 'order'>>;
}

/** Plano de "Trocar de face": a peça passa para a face oposta do mesmo hospedeiro, mantendo a posição ao longo dele. */
export function planejarTrocaDeFace(p: Project, id: Id): PlanoTrocaDeFace {
  const c = p.elements[id];
  if (!isComponent(c)) return { ok: false, motivo: 'Peça não encontrada.' };
  const h = c.hospedeiro;
  if (!h) return { ok: false, motivo: 'A peça não está hospedada.' };
  if (h.tipo === 'parede') {
    const parede = p.elements[h.id];
    if (!isWall(parede)) return { ok: false, motivo: 'O hospedeiro da peça não é uma parede.' };
    const outro = h.lado === 'esquerda' ? 'direita' : 'esquerda';
    if (!faceDaParede(p, parede, outro)) return { ok: false, motivo: 'A parede não tem a outra face.' };
    return { ok: true, patch: { hospedeiro: { ...h, lado: outro } } };
  }
  if (h.tipo === 'abertura') {
    const outro = h.lado === 'esquerda' ? 'direita' : 'esquerda';
    if (!faceDaAbertura(p, h.id, outro, h.deslocamentoAoLongo)) return { ok: false, motivo: 'A abertura não tem a outra face.' };
    return { ok: true, patch: { hospedeiro: { ...h, lado: outro } } };
  }
  if (h.tipo === 'componente') return { ok: false, motivo: 'A peça hospedada no componente não tem face para trocar.' };
  const dono = p.elements[h.id];
  if (h.tipo === 'laje' ? !isSlab(dono) : !isCeiling(dono)) return { ok: false, motivo: 'O hospedeiro da peça não existe.' };
  return { ok: true, patch: { hospedeiro: { ...h, face: h.face === 'baixo' ? 'cima' : 'baixo' } } };
}

/** Problemas de projeto da peça hospedada: vínculo apontando para hospedeiro ausente/inválido ou posição fora da face. */
export function pecasHospedadasIssues(p: Project, lang: Lang = 'pt'): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || !c.hospedeiro) continue;
    const h: HospedeiroDePeca = c.hospedeiro;
    const dono = p.elements[h.id];
    const valido =
      h.tipo === 'parede' ? isWall(dono)
        : h.tipo === 'laje' ? isSlab(dono)
          : h.tipo === 'forro' ? isCeiling(dono)
            : h.tipo === 'abertura' ? isOpening(dono)
              : isComponent(dono);
    if (!valido) {
      out.push({ severity: 'warning', code: 'peca-hospedeiro-ausente', message: t(lang, 'md_hp_w_hospedeiro_ausente', { id: c.id, hospedeiro: h.id }), elementId: c.id });
      continue;
    }
    if (h.tipo === 'parede') {
      const face = faceDaParede(p, dono as Wall, h.lado);
      if (!face || h.aoLongo < -EPS || h.aoLongo > face.comprimento + EPS) {
        out.push({ severity: 'warning', code: 'peca-fora-do-hospedeiro', message: t(lang, 'md_hp_w_fora_do_hospedeiro', { id: c.id, hospedeiro: h.id }), elementId: c.id, ids: [c.id, h.id] });
      }
    } else if (h.tipo === 'abertura') {
      if (!faceDaAbertura(p, h.id, h.lado, h.deslocamentoAoLongo)) {
        out.push({ severity: 'warning', code: 'peca-fora-do-hospedeiro', message: t(lang, 'md_hp_w_fora_do_hospedeiro', { id: c.id, hospedeiro: h.id }), elementId: c.id, ids: [c.id, h.id] });
      }
    } else if (poseDaPecaHospedada(p, c) === null) {
      out.push({ severity: 'warning', code: 'peca-fora-do-hospedeiro', message: t(lang, 'md_hp_w_fora_do_hospedeiro', { id: c.id, hospedeiro: h.id }), elementId: c.id, ids: [c.id, h.id] });
    }
  }
  return out;
}
