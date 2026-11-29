import type { PecaResolvida } from '@hestia/engine';
import { transladar, type CaixaMm } from '@hestia/model';
import { mmParaMetros, type CaixaVisual, type GuiaVisual, type VisualizadorFamilia } from '@hestia/render';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import { pontoNoPlanoHorizontal } from '../viewport/planoHorizontal.ts';
import {
  EIXO_MUNDO,
  arredondarDeltaMm,
  eixoDaAlca,
  eixosDoModo,
  passoMm,
  projetarNoEixoM,
  rotuloDoArrasto,
  rotuloDoPlano,
  textoDoDeslocamento,
  vetorDoEixo,
  type AlcaArrasto,
} from './aninhadoArrasto.ts';
import { INDICE_DO_EIXO, aplicarEncaixe, rotuloComEncaixe, type EncaixeDoArrasto } from './aninhadoEncaixe.ts';
import { caixaMmDoAninhado } from './aninhadoCaixa.ts';
import { alvoGizmoDoAninhado } from './aninhadoGizmo.ts';
import { moverAninhado } from './aninhadoMover.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { indicesDoGrupo } from './familiaAninhadoSel.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Gizmo de mover do módulo aninhado selecionado (D1c). O gizmo aparece só com UM módulo selecionado, na vista 3D, no modo
 * Selecionar e sem explodir: com a caixaria explodida a posição do módulo deixa de ser a da origem.
 * Arrasto: a seta move num eixo (X ou Y); o pad central (`mover_xy`, D1e) move no plano XY, na altura do centro da caixa.
 * Encaixe (D1e): o módulo encosta ou alinha nos outros módulos aninhados a até 20 mm, com guias na tela; Alt desliga.
 * O movimento só mostra prévia (sem histórico); soltar grava UM passo de desfazer; Esc ou cancelar o ponteiro desfaz a
 * prévia sem gravar. Enquanto arrasta, a órbita fica travada e o clique não seleciona. Devolve o texto da faixa (ou null).
 */

interface Ponto3 {
  x: number;
  y: number;
  z: number;
}

interface Arrasto {
  id: string;
  modo: AlcaArrasto;
  pid: number;
  centro: Ponto3;
  p0: Ponto3;
  /** Caixa do módulo antes do arrasto (mm): base do encaixe. */
  caixa: CaixaMm;
  /** Caixas (mm) dos outros módulos aninhados da família: alvos do encaixe. */
  vizinhos: CaixaMm[];
  /** Deslocamento atual (mm), já com o encaixe: é o mesmo vetor que vai para o commit. */
  atual: [number, number, number];
}

/** Centro da caixa do aninhado, em metros (a referência dos planos do arrasto). */
function centroEmMetros(caixa: CaixaMm): Ponto3 {
  const [x0, y0, z0] = caixa.min;
  const [x1, y1, z1] = caixa.max;
  return { x: (x0 + x1) / 2000, y: (y0 + y1) / 2000, z: (z0 + z1) / 2000 };
}

/** Caixas (mm) dos outros aninhados da família: vizinhos do encaixe. `quando` falso → sem peças → ignorado. */
function vizinhosDoAninhado(id: string, pecas: readonly PecaResolvida[]): CaixaMm[] {
  const familia = useFamilia.getState().familia();
  const lista = Array.isArray(familia.aninhados) ? familia.aninhados : [];
  const vizinhos: CaixaMm[] = [];
  for (const a of lista) {
    if (a.id === id) continue;
    const caixa = caixaMmDoAninhado(pecas, a.id);
    if (caixa !== null) vizinhos.push(caixa);
  }
  return vizinhos;
}

/** Nome do aninhado para a faixa (cai no id se não achar). */
function nomeDoAninhado(id: string): string {
  const familia = useFamilia.getState().familia();
  const alvo = Array.isArray(familia.aninhados) ? familia.aninhados.find((a) => a.id === id) : undefined;
  return alvo?.nome ?? id;
}

/** Guias e caixa do módulo já deslocado, em metros (o visualizador trabalha em metros; mm → m só aqui). */
function visualDoEncaixe(guias: EncaixeDoArrasto['guias'], movel: CaixaMm): { guias: GuiaVisual[]; caixa: CaixaVisual } {
  const [x0, y0, z0] = movel.min;
  const [x1, y1, z1] = movel.max;
  return {
    guias: guias.map((g) => ({ eixo: INDICE_DO_EIXO[g.eixo], tipo: g.tipo, posicaoM: mmParaMetros(g.posicao) })),
    caixa: {
      min: [mmParaMetros(x0), mmParaMetros(y0), mmParaMetros(z0)],
      max: [mmParaMetros(x1), mmParaMetros(y1), mmParaMetros(z1)],
    },
  };
}

/** Faixa de desfazer depois de gravar. Aninhado com `repetir` (diferente de '1') move todas as cópias. */
function avisarGravacao(id: string, deltaMm: [number, number, number]): void {
  const familia = useFamilia.getState().familia();
  const alvo = Array.isArray(familia.aninhados) ? familia.aninhados.find((a) => a.id === id) : undefined;
  const repetir = alvo?.repetir?.trim();
  const repetido = repetir !== undefined && repetir !== '' && repetir !== '1';
  const nota = repetido ? '; módulo repetido: todas as cópias foram movidas' : '';
  useAvisoDesfazer.getState().mostrar(`Módulo movido ${textoDoDeslocamento(deltaMm)}${nota}. Ctrl+Z desfaz`, () =>
    useFamilia.getState().desfazer(),
  );
}

export function useGizmoAninhado(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  pecas: readonly PecaResolvida[],
  explodir: number,
): string | null {
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const modo3d = useFamilia((s) => s.modo3d);
  const vista = useFamilia((s) => s.vista);
  const ativo = vista === '3d' && modo3d === 'selecionar' && explodir === 0 && aninhadosSel.length === 1;
  const id = ativo ? aninhadosSel[0] : undefined;
  const [texto, setTexto] = useState<string | null>(null);
  const idRef = useRef<string | null>(null);
  const pecasRef = useRef(pecas);
  const arrastoRef = useRef<Arrasto | null>(null);

  useEffect(() => {
    pecasRef.current = pecas;
    idRef.current = id ?? null;
    const vis = visualizadorRef.current;
    if (vis === null || vis === undefined) return;
    const caixa = id === undefined ? null : caixaMmDoAninhado(pecas, id);
    vis.definirGizmoAninhado(caixa === null ? null : alvoGizmoDoAninhado(caixa));
  }, [visualizadorRef, pecas, id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || canvas === undefined) return;

    /** Ponto do arrasto: no eixo (mais perto do raio) ou no plano horizontal da altura do centro (pad XY). */
    const pontoDoModo = (v: VisualizadorFamilia, x: number, y: number, centro: Ponto3, modo: AlcaArrasto): Ponto3 | null => {
      if (modo.tipo === 'eixo') return pontoNoMelhorPlanoDoEixo(v.camera(), v.ndcDoPonteiro(x, y), centro, EIXO_MUNDO[modo.eixo]);
      const p = pontoNoPlanoHorizontal(v.camera(), v.ndcDoPonteiro(x, y), centro.z);
      return p === null ? null : { x: p.x, y: p.y, z: centro.z };
    };

    /** Delta bruto do ponteiro desde o início (mm, arredondado ao passo), antes do encaixe. */
    const brutoDoPonteiro = (v: VisualizadorFamilia, e: PointerEvent, arr: Arrasto): [number, number, number] | null => {
      const p = pontoDoModo(v, e.clientX, e.clientY, arr.centro, arr.modo);
      if (p === null) return null;
      const passo = passoMm(e.shiftKey);
      if (arr.modo.tipo === 'eixo') {
        const eixo = arr.modo.eixo;
        return vetorDoEixo(eixo, arredondarDeltaMm(projetarNoEixoM(arr.p0, p, EIXO_MUNDO[eixo]), passo));
      }
      return [arredondarDeltaMm(p.x - arr.p0.x, passo), arredondarDeltaMm(p.y - arr.p0.y, passo), 0];
    };

    // Solta a prévia e destrava a órbita. Com `pid`, libera a captura do ponteiro.
    const encerrar = (pid: number | null): void => {
      arrastoRef.current = null;
      if (pid !== null && canvas.hasPointerCapture(pid)) canvas.releasePointerCapture(pid);
      visualizadorRef.current?.limparPreview();
      visualizadorRef.current?.definirGuiasEncaixe([], null);
      visualizadorRef.current?.bloquearOrbita(false);
      setTexto(null);
    };

    // Captura: roda antes do clique de seleção e da órbita do visualizador (que escutam o mesmo canvas).
    const aoDescer = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined || e.button !== 0 || e.altKey) return;
      const alca = v.pickGizmo(e.clientX, e.clientY);
      if (alca === null) return;
      e.stopImmediatePropagation();
      const modo = eixoDaAlca(alca);
      const idAtual = idRef.current;
      const caixa = idAtual === null ? null : caixaMmDoAninhado(pecasRef.current, idAtual);
      if (modo === null || idAtual === null || caixa === null) return;
      const centro = centroEmMetros(caixa);
      const p0 = pontoDoModo(v, e.clientX, e.clientY, centro, modo);
      if (p0 === null) return;
      arrastoRef.current = {
        id: idAtual,
        modo,
        pid: e.pointerId,
        centro,
        p0,
        caixa,
        vizinhos: vizinhosDoAninhado(idAtual, pecasRef.current),
        atual: [0, 0, 0],
      };
      v.bloquearOrbita(true);
      canvas.setPointerCapture(e.pointerId);
      setTexto(modo.tipo === 'eixo' ? rotuloDoArrasto(modo.eixo, 0) : rotuloDoPlano([0, 0, 0]));
    };

    const aoMover = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined) return;
      const arr = arrastoRef.current;
      if (arr === null) {
        v.hoverGizmo(e.clientX, e.clientY);
        return;
      }
      const bruto = brutoDoPonteiro(v, e, arr);
      if (bruto === null) return;
      const enc = aplicarEncaixe(arr.caixa, bruto, arr.vizinhos, !e.altKey, eixosDoModo(arr.modo));
      const [a0, a1, a2] = arr.atual;
      const [d0, d1, d2] = enc.deltaMm;
      if (d0 !== a0 || d1 !== a1 || d2 !== a2) {
        v.transladarGrupoPreview(indicesDoGrupo(pecasRef.current, arr.id), [(d0 - a0) / 1000, (d1 - a1) / 1000, (d2 - a2) / 1000]);
        arr.atual = enc.deltaMm;
      }
      const visual = visualDoEncaixe(enc.guias, transladar(arr.caixa, arr.atual));
      v.definirGuiasEncaixe(visual.guias, visual.caixa);
      const base = arr.modo.tipo === 'eixo' ? rotuloDoArrasto(arr.modo.eixo, arr.atual[arr.modo.eixo]) : rotuloDoPlano(arr.atual);
      setTexto(rotuloComEncaixe(base, enc.guias, nomeDoAninhado, !e.altKey));
    };

    // Captura: o soltar não pode virar seleção do visualizador.
    const aoSoltar = (e: PointerEvent): void => {
      const arr = arrastoRef.current;
      if (arr === null) return;
      e.stopImmediatePropagation();
      encerrar(arr.pid);
      if (arr.atual.every((d) => d === 0)) return;
      const erro = moverAninhado(arr.id, arr.atual);
      if (erro === null) avisarGravacao(arr.id, arr.atual);
    };

    const aoCancelarPonteiro = (e: PointerEvent): void => {
      if (arrastoRef.current !== null) encerrar(e.pointerId);
    };

    const aoSair = (e: PointerEvent): void => {
      if (arrastoRef.current === null) visualizadorRef.current?.hoverGizmo(e.clientX, e.clientY);
    };

    // Captura no window: Esc durante o arrasto só cancela a prévia (o editor não limpa a seleção).
    const aoTeclar = (e: KeyboardEvent): void => {
      const arr = arrastoRef.current;
      if (arr === null || e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      encerrar(arr.pid);
    };

    canvas.addEventListener('pointerdown', aoDescer, true);
    canvas.addEventListener('pointermove', aoMover);
    canvas.addEventListener('pointerup', aoSoltar, true);
    canvas.addEventListener('pointercancel', aoCancelarPonteiro);
    canvas.addEventListener('pointerleave', aoSair);
    window.addEventListener('keydown', aoTeclar, true);
    return () => {
      canvas.removeEventListener('pointerdown', aoDescer, true);
      canvas.removeEventListener('pointermove', aoMover);
      canvas.removeEventListener('pointerup', aoSoltar, true);
      canvas.removeEventListener('pointercancel', aoCancelarPonteiro);
      canvas.removeEventListener('pointerleave', aoSair);
      window.removeEventListener('keydown', aoTeclar, true);
    };
  }, [visualizadorRef, canvasRef]);

  return texto;
}
