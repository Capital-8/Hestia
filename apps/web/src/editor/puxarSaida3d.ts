import type { Camera } from 'three';
import { conferirDentroDaConstrucao, lajeAcima } from '@hestia/engine';
import { isComponent, levelElevation, type Id } from '@hestia/model';
import { alvoNaPeca, alvosDaPuxada, aplicarPlanoTrecho, comQuedaPrimeiro, embutidasPrimeiro, extremosDaPuxada, ligacoesAbertas, opcoesEletroduto, planejarLigacao, sobeContraOFluxo, textoDaFerramenta, type AlternativaLigacao, type LigacaoAberta, type PointerInfo, type SegmentoPrevia3D, type Tool } from '@hestia/tools';
import { editor } from './controller.ts';
import { publicarCotas3d } from './cotas3d.ts';
import { useI18n } from './i18n.ts';
import { pontoNaTela } from './saidas3dTela.ts';
import { useUi } from './state.ts';
import { iniciarTuboDaLigacao } from './tuboAqui.ts';

/*
 * Puxar uma alça de saída no 3D. No vazio, quem desenha é a ferramenta Tubo/Eletroduto e o trecho termina onde se solta; sobre a
 * saída compatível de outra peça, o caminho é o da ferramenta Ligar (dentro da laje quando há como) e soltar já liga.
 */

/** Distância (px) da saída compatível em que o arrasto encaixa nela. */
const ENCAIXE_PX = 14;

interface Puxada {
  /** Peça que estava selecionada: volta a ficar selecionada no fim. */
  selecao: Id[];
  origem: LigacaoAberta;
  encaixe: LigacaoAberta | null;
  plano: AlternativaLigacao | null;
  /** O caminho previsto sai da laje ou da parede. */
  fora: boolean;
  /** Esgoto ou pluvial que teria de subir para chegar ao destino. */
  sobe: boolean;
  cursor: { x: number; y: number };
  /** Nota de cada saída de destino já testada (o planejador não roda a cada movimento). */
  notas: Map<string, Nota>;
}

/** 0: a ligação é recusada; 1: só subindo; 2: serve. */
type Nota = 0 | 1 | 2;

let puxada: Puxada | null = null;

export const avisoSemEmbutido = (): string => textoDaFerramenta(useI18n.getState().lang, 'tl_saida_sem_embutido');
export const dicaDeArrasto = (): string => textoDaFerramenta(useI18n.getState().lang, 'tl_saida_arraste');

export const estadoDaPuxada = (): Readonly<Puxada> | null => puxada;

export function cancelarPuxada(): void {
  if (!puxada) return;
  const { selecao } = puxada;
  puxada = null;
  editor.activeTool.cancel?.();
  editor.setTool('select');
  useUi.setState((s) => ({ selection: selecao, previewTick: s.previewTick + 1 }));
}

/** Passou do limiar do arrasto: arma a ferramenta certa (sistema, tipo e diâmetro da saída). `false` se não há de onde sair. */
export function comecarPuxada(componentId: Id, ligacaoId: string): boolean {
  const selecao = [...useUi.getState().selection];
  const origem = ligacoesAbertas(editor.project).find((l) => l.componentId === componentId && l.lig.id === ligacaoId);
  if (!origem || iniciarTuboDaLigacao(editor, componentId, ligacaoId) !== null) return false;
  puxada = { selecao, origem, encaixe: null, plano: null, fora: false, sobe: false, cursor: { x: 0, y: 0 }, notas: new Map() };
  return true;
}

function nivelDaOrigem(q: Puxada): Id {
  const c = editor.project.elements[q.origem.componentId];
  return isComponent(c) ? c.levelId : editor.project.levels[0]!.id;
}

/** Eletroduto que sai de lado de uma caixa na laje segue no plano dela: o cursor sobre o piso lá embaixo não puxa o tubo para fora. */
function noPlanoDaLaje(q: Puxada, info: PointerInfo): PointerInfo {
  const { lig } = q.origem;
  const ray = info.ray3d;
  if (lig.dominio !== 'eletroduto' || Math.abs(lig.direcaoMundo[2]) > 0.7 || !ray) return info;
  const [x, y, zLocal] = lig.posicaoMundo;
  const z = zLocal + levelElevation(editor.project, nivelDaOrigem(q));
  const laje = lajeAcima(editor.project, { x, y }, z - 0.2);
  if (!laje || z < laje.fundo - 1e-3 || Math.abs(ray.direcao[2]) < 1e-6) return info;
  const t = (z - ray.origem[2]) / ray.direcao[2];
  if (t <= 0) return info;
  // `ctrl` trava a cota na da saída: sem isso a ferramenta encaixaria na face de cima da laje.
  return { ...info, ctrl: true, raw: { x: ray.origem[0] + ray.direcao[0] * t, y: ray.origem[1] + ray.direcao[1] * t }, hitZ: z, superficies3d: [] };
}

/** Distância (px) do centro da peça em que o arrasto já vale como "nela" (a caixa na laje não é clicável através do concreto). */
const SOBRE_A_PECA_PX = 26;
/** Distância (px) em que a saída apontada vale mais que a escolha automática da caixa. */
const SAIDA_APONTADA_PX = 4;

export interface AlvoNaTela {
  alvo: LigacaoAberta;
  x: number;
  y: number;
}

/** Saídas compatíveis agrupadas por peça, com o centro na tela: longe do cursor vale um só marcador por peça. */
export function alvosPorPeca(camera: Camera, rect: { width: number; height: number }): { id: Id; x: number; y: number; saidas: AlvoNaTela[] }[] {
  const q = puxada;
  if (!q) return [];
  camera.updateMatrixWorld();
  const grupos = new Map<Id, AlvoNaTela[]>();
  for (const alvo of alvosDaPuxada(editor.project, { componentId: q.origem.componentId, dominio: q.origem.lig.dominio })) {
    const tela = pontoNaTela(camera, rect, posicaoAbsoluta(alvo));
    if (!tela) continue;
    const lista = grupos.get(alvo.componentId);
    if (lista) lista.push({ alvo, ...tela });
    else grupos.set(alvo.componentId, [{ alvo, ...tela }]);
  }
  return [...grupos].flatMap(([id, saidas]) => {
    const x = saidas.reduce((s, a) => s + a.x, 0) / saidas.length;
    const y = saidas.reduce((s, a) => s + a.y, 0) / saidas.length;
    return x >= 0 && y >= 0 && x <= rect.width && y <= rect.height ? [{ id, x, y, saidas }] : [];
  });
}

/**
 * Saída de destino: a da peça apontada (porta, corpo ou centro dela). Entre as saídas da peça vale a mais perto do cursor que
 * aceita a ligação; se nenhuma aceita, devolve a mais perto para a prévia dizer o motivo antes de soltar.
 */
function alvoSobCursor(q: Puxada, at: { x: number; y: number }, sob: Id | null, camera: Camera, rect: { width: number; height: number }): LigacaoAberta | null {
  const pecas = alvosPorPeca(camera, rect);
  const ate = (x: number, y: number): number => Math.hypot(x - at.x, y - at.y);
  const porta = pecas.flatMap((peca) => peca.saidas).filter((s) => ate(s.x, s.y) <= ENCAIXE_PX).sort((a, b) => ate(a.x, a.y) - ate(b.x, b.y))[0];
  const peca =
    pecas.find((o) => o.id === porta?.alvo.componentId) ??
    pecas.find((o) => o.id === sob) ??
    pecas.filter((o) => ate(o.x, o.y) <= SOBRE_A_PECA_PX).sort((a, b) => ate(a.x, a.y) - ate(b.x, b.y))[0];
  if (!peca) return sob ? alvoNaPeca(editor.project, sob, q.origem) : null;
  if (porta && ate(porta.x, porta.y) <= SAIDA_APONTADA_PX && nota(q, porta.alvo) === 2) return porta.alvo;
  const daCaixa = alvoNaPeca(editor.project, peca.id, q.origem);
  if (daCaixa && nota(q, daCaixa) === 2) return daCaixa;
  const ordem = [...peca.saidas].sort((a, b) => ate(a.x, a.y) - ate(b.x, b.y)).map((s) => s.alvo);
  return ordem.find((alvo) => nota(q, alvo) === 2) ?? ordem.find((alvo) => nota(q, alvo) === 1) ?? ordem[0] ?? null;
}

function nota(q: Puxada, alvo: LigacaoAberta): Nota {
  const chave = `${alvo.componentId}:${alvo.lig.id}`;
  let n = q.notas.get(chave);
  if (n === undefined) {
    const plano = planoAte(q, alvo);
    n = plano === null || plano.bloqueado !== undefined ? 0 : sobeContraOFluxo(editor.project, q.origem, alvo, plano) ? 1 : 2;
    q.notas.set(chave, n);
  }
  return n;
}

/** Aviso de uma linha sobre o caminho previsto, ou `null`. */
export function avisoDaPuxada(q: Readonly<Puxada>): string | null {
  if (q.plano?.bloqueado !== undefined) return q.plano.bloqueado;
  if (q.sobe) return textoDaFerramenta(useI18n.getState().lang, 'tl_saida_sobe');
  return q.fora ? avisoSemEmbutido() : null;
}

export function posicaoAbsoluta(l: LigacaoAberta): [number, number, number] {
  const c = editor.project.elements[l.componentId];
  const elev = isComponent(c) ? levelElevation(editor.project, c.levelId) : 0;
  const [x, y, z] = l.lig.posicaoMundo;
  return [x, y, z + elev];
}

function planoAte(q: Puxada, alvo: LigacaoAberta): AlternativaLigacao | null {
  const p = editor.project;
  const familiaId = q.origem.lig.dominio === 'eletroduto' ? opcoesEletroduto.familiaId : undefined;
  const pontas = extremosDaPuxada(p, q.origem, alvo);
  const alts = planejarLigacao(p, pontas.origem, { tipo: 'porta', alvo: pontas.alvo }, { lang: useI18n.getState().lang, ...(familiaId ? { familiaId } : {}) });
  return comQuedaPrimeiro(p, pontas.origem, pontas.alvo, embutidasPrimeiro(p, pontas.origem, alts))[0] ?? null;
}

/** Trechos (z absoluto) que saem da construção; só o eletroduto tem de ficar embutido. */
function saiDaConstrucao(q: Puxada, trechos: readonly { a: readonly number[]; b: readonly number[] }[]): boolean {
  if (q.origem.lig.dominio !== 'eletroduto') return false;
  const nivel = nivelDaOrigem(q);
  const elev = levelElevation(editor.project, nivel);
  const rel = (v: readonly number[]): [number, number, number] => [v[0]!, v[1]!, v[2]! - elev];
  return conferirDentroDaConstrucao(editor.project, nivel, trechos.map((s) => ({ a: rel(s.a), b: rel(s.b) })), q.origem.lig.diametro / 2) !== null;
}

const SEM_PREVIA = {} as Tool;

/** Durante o arrasto a prévia da ferramenta é filtrada aqui; a vista não a desenha direto. */
export const ferramentaDaPrevia = (ativa: Tool): Tool => (puxada ? SEM_PREVIA : ativa);

/** Trechos da ferramenta sem as guias de eixo, a grade e os anéis de porta (as saídas compatíveis já têm marcador próprio). */
function trechosDaFerramenta(): SegmentoPrevia3D[] {
  return (editor.activeTool.preview3d?.() ?? []).filter((s) => !s.portKind && !s.grade && !s.eixo);
}

/** Segmentos da prévia enquanto se puxa uma alça; `null` fora do arrasto. */
export function segmentosDaPuxada(): SegmentoPrevia3D[] | null {
  const q = puxada;
  if (!q) return null;
  const plano = q.plano;
  if (!plano) return trechosDaFerramenta().map((s) => (q.fora ? { ...s, invalid: true } : s));
  const elev = levelElevation(editor.project, nivelDaOrigem(q));
  const abs = (v: readonly number[]): [number, number, number] => [v[0]!, v[1]!, v[2]! + elev];
  if (plano.bloqueado !== undefined) return plano.trechoBloqueado ? [{ a: abs(plano.trechoBloqueado.a), b: abs(plano.trechoBloqueado.b), dashed: true, invalid: true }] : [];
  return [...plano.esticados, ...plano.fantasmas].map((s) => ({ a: abs(s.a), b: abs(s.b), dashed: true, invalid: q.fora }));
}

export function moverPuxada(at: { x: number; y: number }, info: PointerInfo, sob: Id | null, camera: Camera, rect: { width: number; height: number }): void {
  const q = puxada;
  if (!q) return;
  q.cursor = at;
  const alvo = alvoSobCursor(q, at, sob, camera, rect);
  if (alvo) {
    if (editor.activeTool.id !== 'select') {
      editor.activeTool.cancel?.();
      editor.setTool('select');
      useUi.setState({ selection: [] });
    }
    if (q.encaixe?.componentId !== alvo.componentId || q.encaixe.lig.id !== alvo.lig.id) {
      q.encaixe = alvo;
      q.plano = planoAte(q, alvo);
      q.sobe = q.plano !== null && sobeContraOFluxo(editor.project, q.origem, alvo, q.plano);
      const elev = levelElevation(editor.project, nivelDaOrigem(q));
      q.fora = q.plano !== null && q.plano.bloqueado === undefined && saiDaConstrucao(q, q.plano.fantasmas.map((s) => ({ a: [s.a[0], s.a[1], s.a[2] + elev], b: [s.b[0], s.b[1], s.b[2] + elev] })));
      useUi.setState({ status: avisoDaPuxada(q) ?? '' });
    }
  } else {
    q.encaixe = null;
    q.plano = null;
    q.sobe = false;
    if (editor.activeTool.id === 'select') iniciarTuboDaLigacao(editor, q.origem.componentId, q.origem.lig.id);
    editor.pointer('move', noPlanoDaLaje(q, info));
    const trechos = trechosDaFerramenta().filter((s) => !s.invalid && Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]) > 1e-3);
    q.fora = saiDaConstrucao(q, trechos);
    if (q.fora) useUi.setState({ status: avisoSemEmbutido() });
  }
  // As cotas do plano de trabalho cobririam o aviso e as saídas: durante o arrasto ficam de fora.
  publicarCotas3d(null);
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
}

/** Solta: liga na saída encaixada ou termina o trecho onde o cursor está. */
export function soltarPuxada(info: PointerInfo): void {
  const q = puxada;
  if (!q) return;
  let status = avisoDaPuxada(q) ?? '';
  if (q.plano) {
    const res = q.plano.bloqueado === undefined ? aplicarPlanoTrecho(editor.ambiente, q.plano, 'Ligar pontos') : { ok: false as const, motivo: q.plano.bloqueado };
    if (!res.ok) status = res.motivo;
  } else {
    const no = noPlanoDaLaje(q, info);
    editor.pointer('move', no);
    editor.pointer('click', no);
  }
  cancelarPuxada();
  if (status) useUi.setState({ status });
}
