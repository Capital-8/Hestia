import {
  isComponent,
  isOpening,
  isWall,
  levelElevation,
  type Id,
  type Project,
} from '@hestia/model';
import { podeUsarNoPlano } from './visibilidade.ts';
import { pontoDoTresD, type ResultadoPonto3D } from './planoTresD.ts';
import {
  CONFIG_PLANO_PADRAO,
  faceDeTrabalho,
  nivelDaSuperficie,
  registrarNoPlano,
  resolverPlanoTrabalho,
  type ConfigPlano3D,
  type PlanoTrabalho3D,
} from './planoTrabalho3d.ts';
import type { PointerInfo, Superficie3DInfo, ToolEnv } from './types.ts';

/*
 * CALCULADOR ÚNICO de posição no 3D (0.2.9). Toda ferramenta que posiciona algo no 3D chama `calcularPonto3d` UMA vez por evento
 * (movimento ou clique) e usa o mesmo resultado na prévia e na gravação: o que se vê na prévia é o que fica.
 *
 *   plano de trabalho (nível ativo | face sob o cursor | outro nível | livre)  ->  snaps e superfície do plano  ->  { nível, x, y, z relativo }
 *
 * Tudo em z ABSOLUTO até a última linha; `levelId`/`z` (relativo) do resultado são os valores a gravar (`quadroZ.ts`).
 */

export type V3c = [number, number, number];

export interface OpcoesCalculo3D {
  /** Modo do plano de trabalho (padrão: nível ativo). */
  plano?: ConfigPlano3D;
  /**
   * Plano já resolvido pela ferramenta (piso/laje/forro/telhado na cota do tipo/deslocamento). Quando presente, substitui
   * `plano` e o nível ativo: o ponto, o nível e o z relativo saem deste plano.
   */
  planoFixo?: PlanoTrabalho3D;
  /** Último ponto (absoluto), usado só com `travarZ` (Ctrl trava a cota). */
  ultimoPonto?: readonly [number, number, number];
  /** Sem snaps de portas, tubos e aparelhos (só superfície/plano). */
  semSnaps?: boolean;
  /** Ignora as superfícies sob o cursor: o ponto fica no plano (usado pelo contorno na cota do tipo). */
  semSuperficies?: boolean;
  excluirCompId?: Id;
}

export interface PontoCalculado3D {
  plano: PlanoTrabalho3D;
  /** Ponto absoluto resolvido. */
  ponto: V3c;
  /** O que definiu o ponto (porta, tubo, aparelho, superfície do plano ou o próprio plano). */
  origem: ResultadoPonto3D['origem'];
  elementId?: Id;
  /** Nível em que gravar e posição a gravar (z relativo a esse nível). */
  levelId: Id;
  x: number;
  y: number;
  z: number;
  resultado: ResultadoPonto3D;
}

/** Nível do elemento `id` (componente, parede...), ou null. */
function nivelDoElemento(p: Project, id: Id | undefined): Id | null {
  const e = id ? p.elements[id] : undefined;
  if (!e) return null;
  const lv = (e as { levelId?: Id }).levelId;
  return lv ?? null;
}

/**
 * Ponto sob o cursor no plano de trabalho (o cálculo único). No modo 'face' a superfície clicada define o plano e o nível; nos modos
 * 'nivel' e 'outroNivel' só valem superfícies do nível do plano (uma laje de OUTRO pavimento não rouba o ponto: o raio segue até o plano).
 */
export function calcularPonto3d(env: ToolEnv, ptr: PointerInfo, opcoes: OpcoesCalculo3D = {}): PontoCalculado3D {
  const proj = env.project();
  const cfg = opcoes.plano ?? CONFIG_PLANO_PADRAO;
  const permitido = (id: Id): boolean => podeUsarNoPlano(env, id);
  const plano = opcoes.planoFixo ?? resolverPlanoTrabalho(proj, cfg, env.levelId(), ptr, permitido);
  const raio = ptr.ray3d ?? { origem: [ptr.raw.x, ptr.raw.y, (ptr.hitZ ?? plano.elevacao) + 10] as const, direcao: [0, 0, -1] as const };

  const todas = ptr.superficies3d ?? [];
  // Plano livre (em pé, inclinado, 3 pontos): o ponto é do plano, não da parede ou laje que aparece atrás dele.
  const livre = plano.modo === 'livre';
  const candidatas = opcoes.semSuperficies || livre ? [] : plano.modo === 'face'
    ? todas.filter((s) => s.elementId === plano.elementoId || p_ehHospedeiro(proj, s.elementId, plano.elementoId))
    : todas.filter((s) => {
      // Desenhando num plano horizontal (nível ativo/outro nível), a face VERTICAL de uma parede sob o cursor não é o ponto do
      // usuário: ele aponta o piso por trás dela. Sem isto o ponto cairia na face (a ~9 cm do eixo, a 20 cm do piso).
      if (faceVertical(proj, s)) return false;
      const nivelDela = nivelDaSuperficie(proj, s.elementId, s.ponto[2]);
      return nivelDela === null || nivelDela === plano.nivelId; // elemento desconhecido (malha sintética) não é julgado
    });

  const resultado = pontoDoTresD(env, raio, {
    candidatosSuperficie: candidatas,
    travarZ: ptr.ctrl,
    ...(ptr.ctrl && opcoes.ultimoPonto ? { ultimoPonto: opcoes.ultimoPonto } : {}),
    cotaPadrao: plano.ponto[2],
    ...(opcoes.semSuperficies || candidatas.length === 0 ? { semSuperficies: true } : {}),
    ...(livre ? { planoApoio: { ponto: plano.ponto, normal: plano.normal }, ...(plano.gradeM ? { gradeM: plano.gradeM } : {}) } : {}),
    ...(opcoes.semSnaps ? { semSnaps: true } : {}),
    ...(opcoes.excluirCompId ? { excluirCompId: opcoes.excluirCompId } : {}),
  });

  const ponto: V3c = [resultado.ponto[0], resultado.ponto[1], resultado.ponto[2]];
  // Nível a gravar: o do plano; um snap em peça de outro pavimento vale o pavimento dela (z relativo coerente).
  const donoDoSnap = resultado.origem === 'porta' || resultado.origem === 'tubo' || resultado.origem === 'aparelho' ? nivelDoElemento(proj, resultado.elementId) : null;
  const nivel = donoDoSnap ?? plano.nivelId;
  const reg = registrarNoPlano(proj, { ...plano, nivelId: nivel }, ponto);
  return { plano, ponto, origem: resultado.origem, ...(resultado.elementId ? { elementId: resultado.elementId } : {}), levelId: reg.levelId, x: reg.x, y: reg.y, z: reg.z, resultado };
}

/** A superfície é a face vertical de uma parede (ou de uma porta/janela dela)? O topo da parede é horizontal e segue valendo. */
function faceVertical(p: Project, s: Superficie3DInfo): boolean {
  const e = p.elements[s.elementId];
  if (!e || !(isWall(e) || isOpening(e))) return false;
  const f = faceDeTrabalho(p, s);
  return !!f && Math.abs(f.face.normal[2] ?? 0) < 0.5;
}

function p_ehHospedeiro(p: Project, id: Id, hospedeiro: Id | undefined): boolean {
  const e = p.elements[id];
  return Boolean(hospedeiro && e && isOpening(e) && e.hostId === hospedeiro);
}

/** Parede sob o ponteiro 3D: a primeira superfície que é parede, ou a parede que hospeda a porta/janela atingida. */
export interface ParedeSobPonteiro3D {
  paredeId: Id;
  nivelId: Id;
  /** Ponto absoluto tocado. */
  ponto: V3c;
  /** O raio acertou uma porta/janela da parede (a hospedagem usa a parede, não o vão). */
  viaAbertura: boolean;
}

/**
 * Hospedagem em parede no 3D. Corrige o caso em que o raio acerta janela/porta: a parede hospedeira é a da abertura, não a parede
 * mais próxima do ponto no piso. Considera só superfícies liberadas pela visibilidade; ignora paredes curvas/inclinadas (o motor recusa).
 */
export function paredeSobPonteiro3d(env: ToolEnv, ptr: Pick<PointerInfo, 'superficies3d'>): ParedeSobPonteiro3D | null {
  const proj = env.project();
  const lista = [...(ptr.superficies3d ?? [])].filter((s) => podeUsarNoPlano(env, s.elementId)).sort((a, b) => a.distancia - b.distancia);
  for (const s of lista) {
    const e = proj.elements[s.elementId];
    if (isWall(e)) return { paredeId: e.id, nivelId: e.levelId, ponto: [s.ponto[0], s.ponto[1], s.ponto[2]], viaAbertura: false };
    if (isOpening(e)) {
      const w = proj.elements[e.hostId];
      if (isWall(w)) return { paredeId: w.id, nivelId: w.levelId, ponto: [s.ponto[0], s.ponto[1], s.ponto[2]], viaAbertura: true };
    }
    if (isComponent(e)) continue; // peça em frente à parede não bloqueia a hospedagem
    // Outra superfície (laje, piso...) na frente da parede: o cursor não está na parede.
    return null;
  }
  return null;
}

/** Elevação do nível `levelId` (atalho para quem monta prévia a partir do resultado). */
export function elevacaoDe(p: Project, levelId: Id): number {
  return levelElevation(p, levelId);
}
