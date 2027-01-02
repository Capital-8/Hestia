import {
  formatQuantity,
  isFloor,
  isOpening,
  isRoof,
  isSlab,
  isWall,
  levelElevation,
  type Id,
  type Level,
  type Project,
  unitsOf,
} from '@hestia/model';
import { t as translate, type Lang } from './i18n.ts';
import { faceDaSuperficie, type Face3D } from './traco3d.ts';
import { inclinacaoGraus, normalParaQuemOlha, type PlanoLivre3D } from './planoLivre3d.ts';
import type { PointerInfo, Raio3DInfo, SegmentoPrevia3D, Superficie3DInfo } from './types.ts';

/*
 * Plano de trabalho 3D (0.2.9, base comum das ferramentas de desenho no 3D).
 *
 * Três modos:
 *  - 'nivel'      (padrão) plano horizontal na elevação do nível ativo;
 *  - 'face'       plano da face sob o cursor (parede, laje, piso, forro, telhado; porta/janela valem como a parede hospedeira);
 *  - 'outroNivel' plano horizontal na elevação de um nível escolhido (lista ou tecla);
 *  - 'livre'      plano qualquer que fica até ser trocado: em pé, por 3 pontos, num eixo ou a face fixada (`planoLivre3d.ts`).
 *
 * REGRA DE NÍVEL: o elemento é gravado no nível DO PLANO (`plano.nivelId`), com o z relativo a esse nível
 * (`registrarNoPlano`), nunca no nível ativo com z deslocado. Todos os pontos aqui estão em z ABSOLUTO (ver `quadroZ.ts`).
 * Funções puras: não alteram o projeto e não lançam.
 */

export type V3p = [number, number, number];
export type ModoPlano3D = 'nivel' | 'face' | 'outroNivel' | 'livre';

/** Escolha do usuário (persistida pela interface): modo e, no 'outroNivel', o nível escolhido. */
export interface ConfigPlano3D {
  modo: ModoPlano3D;
  /** 'outroNivel': o nível escolhido. 'livre': o nível em que os elementos desenhados no plano são gravados. */
  nivelId?: Id;
  /** 'livre': o plano criado (em pé, 3 pontos, eixo ou face fixada). Sem ele, o modo livre vale como o nível ativo. */
  livre?: PlanoLivre3D;
  /** Passo da grade do plano livre, em metros (0 ou ausente: sem grade e sem encaixe). */
  gradeM?: number;
  /** Planos livres guardados pelo usuário nesta sessão, para voltar a eles. */
  guardados?: readonly PlanoLivre3D[];
}

export const CONFIG_PLANO_PADRAO: ConfigPlano3D = { modo: 'nivel' };

export interface PlanoTrabalho3D {
  /** Modo efetivo (a 'face' sem superfície sob o cursor cai em 'nivel'; `semFace` marca isso). */
  modo: ModoPlano3D;
  semFace?: boolean;
  /** Nível em que o elemento será gravado. */
  nivelId: Id;
  /** Elevação absoluta (m) do nível do plano. */
  elevacao: number;
  /** Ponto de apoio do plano (absoluto) e normal unitária (aponta para o lado do raio). */
  ponto: V3p;
  normal: V3p;
  /** Elemento da face (modo 'face'); porta/janela entram como a parede que as hospeda. */
  elementoId?: Id;
  face?: Face3D;
  /** Modo 'livre': o plano de origem (tipo e eixo, para o rótulo) e o passo da grade (m). */
  livre?: PlanoLivre3D;
  gradeM?: number;
}

/** Ponteiro mínimo que o plano entende (compatível com `PointerInfo`). */
export interface EntradaPlano3D {
  ray3d?: Raio3DInfo;
  superficies3d?: readonly Superficie3DInfo[];
  hitZ?: number;
  raw: { x: number; y: number };
}

const EPS = 1e-9;
const TOL_NIVEL = 0.2;

const normalizar = (d: readonly number[]): V3p => {
  const n = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0) || 1;
  return [(d[0] ?? 0) / n, (d[1] ?? 0) / n, (d[2] ?? 0) / n];
};
const dot = (a: readonly number[], b: readonly number[]): number => (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);

/** Níveis do projeto por elevação crescente. */
export function niveisOrdenados(p: Project): Level[] {
  return [...p.levels].sort((a, b) => a.elevation - b.elevation);
}

/** Nível anterior (-1) ou seguinte (+1) a `atual`, ciclando; usado pela tecla "outro nível". */
export function nivelVizinho(p: Project, atual: Id, delta: 1 | -1): Id {
  const lista = niveisOrdenados(p);
  if (lista.length === 0) return atual;
  const i = lista.findIndex((l) => l.id === atual);
  const j = (Math.max(i, 0) + delta + lista.length) % lista.length;
  return lista[j]!.id;
}

/** Nível cuja elevação está a até `TOL_NIVEL` de `z`; se nenhum, o mais alto abaixo de `z` (ou o térreo). */
export function nivelDaCota(p: Project, z: number): Id | null {
  const lista = niveisOrdenados(p);
  if (lista.length === 0) return null;
  let perto: Level | null = null;
  for (const l of lista) {
    if (Math.abs(l.elevation - z) <= TOL_NIVEL && (!perto || Math.abs(l.elevation - z) < Math.abs(perto.elevation - z))) perto = l;
  }
  if (perto) return perto.id;
  let abaixo = lista[0]!;
  for (const l of lista) if (l.elevation <= z) abaixo = l;
  return abaixo.id;
}

/**
 * Nível a que a superfície `elementId` (tocada em `zAbs`) pertence. Laje e piso: o nível cuja cota casa com a face (a laje que
 * é o piso do pavimento 2 pertence ao pavimento 2); parede, forro, telhado e demais: o nível do próprio elemento; porta/janela:
 * o da parede hospedeira. `null` se o elemento não existe.
 */
export function nivelDaSuperficie(p: Project, elementId: Id, zAbs: number): Id | null {
  const e = p.elements[elementId];
  if (!e) return null;
  if (isOpening(e)) {
    const w = p.elements[e.hostId];
    return isWall(w) ? w.levelId : null;
  }
  if (isSlab(e) || isFloor(e)) {
    const perto = niveisOrdenados(p).find((l) => Math.abs(l.elevation - zAbs) <= TOL_NIVEL);
    return perto ? perto.id : e.levelId;
  }
  const lv = (e as { levelId?: Id }).levelId;
  return lv ?? null;
}

/** Classifica uma superfície como face de plano de trabalho (porta/janela viram a parede hospedeira; telhado vira face horizontal aproximada). */
export function faceDeTrabalho(p: Project, hit: Superficie3DInfo): { face: Face3D; elementoId: Id } | null {
  const e = p.elements[hit.elementId];
  if (!e) return null;
  if (isOpening(e)) {
    const w = p.elements[e.hostId];
    if (!isWall(w)) return null;
    const f = faceDaSuperficie(p, { elementId: w.id, ponto: hit.ponto, distancia: hit.distancia });
    return f ? { face: f, elementoId: w.id } : null;
  }
  if (isRoof(e)) {
    // Telhado: plano horizontal na cota do ponto tocado (a inclinação exata fica para a ferramenta de telhado).
    return { face: { elementId: e.id, tipo: 'laje', ponto: [hit.ponto[0], hit.ponto[1], hit.ponto[2]], normal: [0, 0, 1] }, elementoId: e.id };
  }
  const f = faceDaSuperficie(p, hit);
  return f ? { face: f, elementoId: hit.elementId } : null;
}

function planoDeNivel(p: Project, modo: ModoPlano3D, nivelId: Id, ray?: Raio3DInfo, xy?: { x: number; y: number }): PlanoTrabalho3D {
  const elevacao = levelElevation(p, nivelId);
  const ponto: V3p = ray ? (intersecaoRaioPlano(ray, [0, 0, elevacao], [0, 0, 1]) ?? [xy?.x ?? ray.origem[0], xy?.y ?? ray.origem[1], elevacao]) : [xy?.x ?? 0, xy?.y ?? 0, elevacao];
  return { modo, nivelId, elevacao, ponto, normal: [0, 0, 1] };
}

/**
 * Resolve o plano de trabalho para o ponteiro atual.
 * `nivelAtivo` é o nível da planta; `permitido` filtra superfícies ocultas/bloqueadas.
 */
export function resolverPlanoTrabalho(
  p: Project,
  cfg: ConfigPlano3D,
  nivelAtivo: Id,
  ptr: EntradaPlano3D,
  permitido: (id: Id) => boolean = () => true,
): PlanoTrabalho3D {
  if (cfg.modo === 'nivel') return planoDeNivel(p, 'nivel', nivelAtivo, ptr.ray3d, ptr.raw);
  if (cfg.modo === 'livre' && cfg.livre) {
    const l = cfg.livre;
    const alvo = cfg.nivelId && p.levels.some((lv) => lv.id === cfg.nivelId) ? cfg.nivelId : (nivelDaCota(p, l.ponto[2]) ?? nivelAtivo);
    const normal = ptr.ray3d ? normalParaQuemOlha(l.normal, ptr.ray3d.direcao) : l.normal;
    return {
      modo: 'livre',
      nivelId: alvo,
      elevacao: levelElevation(p, alvo),
      ponto: [l.ponto[0], l.ponto[1], l.ponto[2]],
      normal,
      livre: l,
      ...(cfg.gradeM && cfg.gradeM > 0 ? { gradeM: cfg.gradeM } : {}),
    };
  }
  if (cfg.modo === 'livre') return planoDeNivel(p, 'nivel', nivelAtivo, ptr.ray3d, ptr.raw);
  if (cfg.modo === 'outroNivel') {
    const alvo = cfg.nivelId && p.levels.some((l) => l.id === cfg.nivelId) ? cfg.nivelId : nivelAtivo;
    return planoDeNivel(p, 'outroNivel', alvo, ptr.ray3d, ptr.raw);
  }
  const candidatas = [...(ptr.superficies3d ?? [])].filter((s) => permitido(s.elementId)).sort((a, b) => a.distancia - b.distancia);
  for (const hit of candidatas) {
    const r = faceDeTrabalho(p, hit);
    if (!r) continue;
    const nivelId = nivelDaSuperficie(p, r.elementoId, hit.ponto[2]) ?? nivelAtivo;
    let normal = normalizar(r.face.normal);
    // A normal aponta para o lado de quem olha (raio entrando na face).
    if (ptr.ray3d && dot(normal, ptr.ray3d.direcao) > 0) normal = [-normal[0], -normal[1], -normal[2]];
    return {
      modo: 'face',
      nivelId,
      elevacao: levelElevation(p, nivelId),
      ponto: [hit.ponto[0], hit.ponto[1], hit.ponto[2]],
      normal,
      elementoId: r.elementoId,
      face: r.face,
    };
  }
  return { ...planoDeNivel(p, 'nivel', nivelAtivo, ptr.ray3d, ptr.raw), semFace: true };
}

/** Interseção do raio com o plano (ponto, normal); `null` se paralelo ou atrás da origem. */
export function intersecaoRaioPlano(raio: Raio3DInfo, ponto: readonly number[], normal: readonly number[]): V3p | null {
  const d = normalizar(raio.direcao);
  const den = dot(normal, d);
  if (Math.abs(den) < EPS) return null;
  const t = dot(normal, [ponto[0]! - raio.origem[0], ponto[1]! - raio.origem[1], ponto[2]! - raio.origem[2]]) / den;
  if (t < 0) return null;
  return [raio.origem[0] + d[0] * t, raio.origem[1] + d[1] * t, raio.origem[2] + d[2] * t];
}

/** Ponto do raio sobre o plano de trabalho (absoluto); `null` se o raio não o encontra. */
export function pontoNoPlanoDeTrabalho(plano: PlanoTrabalho3D, raio: Raio3DInfo): V3p | null {
  return intersecaoRaioPlano(raio, plano.ponto, plano.normal);
}

/**
 * Regra de nível: o elemento nasce no nível do plano, com z relativo a ele.
 * Ex.: ponto em z = 3,00 sobre a laje do pavimento 2 (elevação 3,00) -> { levelId: pav. 2, z: 0 }; nunca nível ativo com z = 3.
 */
export function registrarNoPlano(p: Project, plano: PlanoTrabalho3D, xyzAbs: readonly number[]): { levelId: Id; x: number; y: number; z: number } {
  return { levelId: plano.nivelId, x: xyzAbs[0] ?? 0, y: xyzAbs[1] ?? 0, z: (xyzAbs[2] ?? 0) - levelElevation(p, plano.nivelId) };
}

/** Rótulo do indicador do plano: "Nível: Pav. 2 (+3,00 m)" ou "Face (parede) · Pav. 2". */
export function rotuloDoPlano(p: Project, plano: PlanoTrabalho3D, lang: Lang = 'pt'): string {
  const nome = p.levels.find((l) => l.id === plano.nivelId)?.name ?? plano.nivelId;
  const cota = `${plano.elevacao >= 0 ? '+' : '-'}${formatQuantity(unitsOf(p), 'length', Math.abs(plano.elevacao), { decimals: 2 })}`;
  if (plano.modo === 'livre' && plano.livre) {
    const l = plano.livre;
    const tipo = l.nome
      ? l.nome
      : translate(lang, l.origem === 'emPe' ? 'tl_plano_livre_empe' : l.origem === 'tresPontos' ? 'tl_plano_livre_3p' : l.origem === 'face' ? 'tl_plano_livre_face' : 'tl_plano_livre_eixo');
    const eixo = l.eixo ? ` ${l.eixo.toUpperCase()}` : '';
    const inc = Math.round(inclinacaoGraus(plano.normal));
    return translate(lang, 'tl_plano_rotulo_livre', { tipo: `${tipo}${eixo}`, inclinacao: String(inc), nivel: nome });
  }
  if (plano.modo === 'face' && plano.face) {
    const chave = plano.face.tipo === 'parede'
      ? 'tl_3d_face_wall'
      : plano.face.tipo === 'laje'
        ? 'tl_3d_face_slab'
        : plano.face.tipo === 'forro'
          ? 'tl_3d_face_ceiling'
          : plano.face.tipo === 'componente'
            ? 'tl_3d_face_component'
            : plano.face.tipo === 'movei'
              ? 'tl_3d_face_furniture'
              : 'tl_3d_face_floor';
    return translate(lang, 'tl_plano_rotulo_face', { face: translate(lang, chave), nivel: nome });
  }
  return translate(lang, plano.modo === 'outroNivel' ? 'tl_plano_rotulo_outro' : 'tl_plano_rotulo_nivel', { nivel: nome, cota });
}

/** Eixos tangentes (u, v) do plano, unitários e ortogonais; no plano horizontal são X e Y do mundo. */
export function eixosDoPlano(normal: readonly number[]): { u: V3p; v: V3p } {
  const n = normalizar(normal);
  if (Math.abs(n[2]) > 0.9) return { u: [1, 0, 0], v: [0, 1, 0] };
  const u = normalizar([-n[1], n[0], 0]);
  const v: V3p = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { u, v };
}

/**
 * Segmentos da grade discreta do plano ao redor de `centro` (absoluto), mais o indicador (rótulo) no ponto.
 * `celulas` células por lado; `passo` em metros. Os pontos da grade ficam ancorados em múltiplos de `passo` (a grade não "desliza").
 */
export function segmentosDaGrade(plano: PlanoTrabalho3D, centro: readonly number[], passo: number, celulas: number, rotulo?: string): SegmentoPrevia3D[] {
  const { u, v } = eixosDoPlano(plano.normal);
  const o = plano.ponto;
  const rel = [(centro[0] ?? 0) - o[0], (centro[1] ?? 0) - o[1], (centro[2] ?? 0) - o[2]];
  const cu = Math.round(dot(rel, u) / passo) * passo;
  const cv = Math.round(dot(rel, v) / passo) * passo;
  const pt = (a: number, b: number): V3p => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
  const meia = celulas * passo;
  const out: SegmentoPrevia3D[] = [];
  for (let k = -celulas; k <= celulas; k++) {
    const d = k * passo;
    out.push({ a: pt(cu - meia, cv + d), b: pt(cu + meia, cv + d), grade: true });
    out.push({ a: pt(cu + d, cv - meia), b: pt(cu + d, cv + meia), grade: true });
  }
  if (rotulo) {
    const c = pt(cu, cv);
    out.push({ a: c, b: c, point: c, label: rotulo });
  }
  return out;
}

/**
 * Ponteiro 3D sintético que cai exatamente sobre `ponto` (absoluto) no plano de trabalho: o raio entra pela normal do plano.
 * É como "clicar e digitar" (cota editada) vira o mesmo clique que a ferramenta já entende.
 */
export function ponteiroSobrePonto3d(plano: PlanoTrabalho3D, ponto: readonly number[], mods: { shift: boolean; ctrl: boolean; alt: boolean } = { shift: false, ctrl: false, alt: false }): PointerInfo {
  const n = plano.normal;
  const p0 = ponto[0] ?? 0;
  const p1 = ponto[1] ?? 0;
  const p2 = ponto[2] ?? 0;
  return {
    raw: { x: p0, y: p1 },
    ...mods,
    ray3d: { origem: [p0 + n[0] * 10, p1 + n[1] * 10, p2 + n[2] * 10], direcao: [-n[0], -n[1], -n[2]] },
    hitZ: p2,
    ...(plano.modo === 'face' && plano.elementoId
      ? { hit3d: plano.elementoId, superficies3d: [{ elementId: plano.elementoId, ponto: [p0, p1, p2] as const, distancia: 10 }] }
      : { superficies3d: [] }),
  };
}
