import type { PecaResolvida } from '@hestia/engine';
import type { CaixaMm } from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { pontoNoPlanoHorizontal } from '../viewport/planoHorizontal.ts';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import {
  EIXO_MUNDO,
  arredondarDeltaMm,
  eixoDaAlca,
  passoMm,
  projetarNoEixoM,
  rotuloDoArrasto,
  rotuloDoPlano,
  textoDoDeslocamento,
  vetorDoEixo,
  type AlcaArrasto,
} from './aninhadoArrasto.ts';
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
  /** Deslocamento atual já arredondado (mm): é o mesmo vetor que vai para o commit. */
  atual: [number, number, number];
}

/** Centro da caixa do aninhado, em metros (a referência dos planos do arrasto). */
function centroEmMetros(caixa: CaixaMm): Ponto3 {
  const [x0, y0, z0] = caixa.min;
  const [x1, y1, z1] = caixa.max;
  return { x: (x0 + x1) / 2000, y: (y0 + y1) / 2000, z: (z0 + z1) / 2000 };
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

    /** Delta do ponteiro desde o início (mm, arredondado ao passo): no eixo, a projeção; no pad, (dx, dy) em XY. */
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
      arrastoRef.current = { id: idAtual, modo, pid: e.pointerId, centro, p0, atual: [0, 0, 0] };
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
      if (bruto.every((d, i) => d === arr.atual[i])) return;
      const [a0, a1, a2] = arr.atual;
      v.transladarGrupoPreview(indicesDoGrupo(pecasRef.current, arr.id), [(bruto[0] - a0) / 1000, (bruto[1] - a1) / 1000, (bruto[2] - a2) / 1000]);
      arr.atual = bruto;
      setTexto(arr.modo.tipo === 'eixo' ? rotuloDoArrasto(arr.modo.eixo, bruto[arr.modo.eixo]) : rotuloDoPlano(bruto));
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
