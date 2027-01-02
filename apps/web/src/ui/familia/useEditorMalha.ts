import type { CorpoResolvido } from '@hestia/engine';
import { anelDeArestas, faixaDeFaces, lacoDeArestas, moverComSimetria, normalUnitariaDaFace, verticesDaSelecao, type MalhaControle, type ModoSelecaoMalha, type Vec3 } from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useCorpoSel } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';
import { desenhoDoPlanoCriador, planoDoCriador, pontoNoPlanoDoCriador, usePlanoCriador } from './planoTrabalhoCriador.ts';
import { pontoNoPlanoSemSalto, type ApoioPlano } from '@hestia/tools';
import {
  arredondarM,
  centroNaFamilia,
  deltaParaNormalizado,
  escolherElemento,
  pontosNaFamilia,
  quadroDoCorpoResolvido,
  type PontoTela,
  type QuadroMalha,
} from './malhaEditorGeo.ts';
import {
  apagarFacesSelecao,
  chanfrarSelecao,
  definirPrevia,
  dissolverSelecao,
  extrudarSelecao,
  inserirLacoSelecao,
  insetSelecao,
  mesclarSelecao,
  gravarArrasto,
  malhaDoCorpoId,
  proximaSelecao,
  useMalhaSel,
  vincarSelecao,
} from './malhaEditorEstado.ts';

/*
 * Editor de malha direto no 3D (etapa C). Com um corpo de malha editável selecionado (lista de corpos ou "Converter para
 * editável"), a gaiola aparece sobre o sólido: clicar escolhe vértice, aresta ou face (1, 2, 3 trocam o modo; Shift soma),
 * arrastar move a seleção — a face anda sobre a própria normal, o resto no plano da vista; segurar X, Y ou Z trava o eixo.
 * O arrasto só mostra prévia; soltar grava UM passo de desfazer, Esc cancela. E extruda a face, K vinca a aresta, Esc limpa.
 *
 * Plano de trabalho (proposta/plano-trabalho-3d): com um plano escolhido (chão, frente, lado, em pé ou face fixada), o arrasto
 * livre anda nele, encaixando de 10 em 10 mm (Shift: 1 mm) nas medidas do próprio plano; o plano aparece na cena.
 */

const EIXOS: Record<'x' | 'y' | 'z', Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const LIMIAR_ARRASTO_PX = 4;
const IDENTIDADE = [1, 0, 0, 0, 1, 0, 0, 0, 1];

interface Arrasto {
  corpoId: string;
  pid: number;
  base: MalhaControle;
  vertices: number[];
  quadro: QuadroMalha;
  centro: Vec3;
  p0: Vec3;
  x0: number;
  y0: number;
  normal: Vec3 | null;
  /** Plano de trabalho do arrasto livre, fixado no início do gesto (null = plano da tela). */
  plano: ApoioPlano | null;
  moveu: boolean;
  malha: MalhaControle;
}

const PLANO = new THREE.Plane();
const RAIO = new THREE.Raycaster();
const ALVO = new THREE.Vector3();

function raioDaCamera(camera: THREE.Camera, ndc: { x: number; y: number }): { origem: [number, number, number]; direcao: [number, number, number] } {
  RAIO.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const o = RAIO.ray.origin;
  const d = RAIO.ray.direction;
  return { origem: [o.x, o.y, o.z], direcao: [d.x, d.y, d.z] };
}

function direcaoDaCamera(camera: THREE.Camera): [number, number, number] {
  const d = camera.getWorldDirection(new THREE.Vector3());
  return [d.x, d.y, d.z];
}

function pontoNoPlanoDaVista(camera: THREE.Camera, ndc: { x: number; y: number }, centro: Vec3): Vec3 | null {
  const dir = camera.getWorldDirection(new THREE.Vector3());
  PLANO.setFromNormalAndCoplanarPoint(dir, new THREE.Vector3(centro[0], centro[1], centro[2]));
  RAIO.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  if (!RAIO.ray.intersectPlane(PLANO, ALVO)) return null;
  return [ALVO.x, ALVO.y, ALVO.z];
}

function digitando(alvo: EventTarget | null): boolean {
  if (!(alvo instanceof HTMLElement)) return false;
  return alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable;
}

/** Normal comum (família) das faces selecionadas, ou `null` se divergem ou não são faces. */
export function normalComum(malha: MalhaControle, ids: readonly string[], quadro: QuadroMalha): Vec3 | null {
  let comum: Vec3 | null = null;
  for (const id of ids) {
    const n = normalUnitariaDaFace(malha, Number(id), quadro.dimensoes);
    const R = (k: number): number => quadro.rotacao[k] ?? IDENTIDADE[k] ?? 0;
    const f: Vec3 = [R(0) * n[0] + R(1) * n[1] + R(2) * n[2], R(3) * n[0] + R(4) * n[1] + R(5) * n[2], R(6) * n[0] + R(7) * n[1] + R(8) * n[2]];
    if (comum === null) comum = f;
    else if (comum[0] * f[0] + comum[1] * f[1] + comum[2] * f[2] < 0.999) return null;
  }
  return comum;
}

/** Metade do lado do quadrado do plano: passa um pouco do corpo, para o plano se ver em volta dele. */
function meioLadoDoPlano(q: QuadroMalha): number {
  return Math.max(0.15, Math.max(q.dimensoes[0], q.dimensoes[1], q.dimensoes[2]) * 0.75);
}

/** Centro da seleção (ou do corpo inteiro, sem seleção), no quadro da família. */
function centroParaPlano(malha: MalhaControle, q: QuadroMalha, modo: ModoSelecaoMalha, ids: readonly string[]): Vec3 {
  const vs = ids.length > 0 ? verticesDaSelecao(malha, { modo, ids: [...ids] }) : Array.from({ length: Math.floor(malha.vertices.length / 3) }, (_, i) => i);
  return centroNaFamilia(malha, q, vs);
}

function rotulo(d: Vec3): string {
  const mm = (v: number): string => String(Math.round(v * 1000));
  return `Δ X ${mm(d[0])}  Y ${mm(d[1])}  Z ${mm(d[2])} mm`;
}

export function useEditorMalha(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  corpos: readonly CorpoResolvido[],
): string | null {
  const corpoId = useCorpoSel((s) => s.id);
  const vista = useFamilia((s) => s.vista);
  const modo3d = useFamilia((s) => s.modo3d);
  const familia = useFamilia((s) => s.historico.atual);
  const previa = useFamilia((s) => s.previaMalha);
  const modo = useMalhaSel((s) => s.modo);
  const realce = useMalhaSel((s) => s.realce);
  const ids = useMalhaSel((s) => s.ids);
  const corpo = corpoId === null ? undefined : familia.corpos?.find((c) => c.id === corpoId);
  const ativo = vista === '3d' && modo3d === 'selecionar' && corpo?.forma.tipo === 'malhaEditavel';
  const resolvido = ativo ? corpos.find((c) => c.id === corpoId) : undefined;
  const [texto, setTexto] = useState<string | null>(null);
  const arrastoRef = useRef<Arrasto | null>(null);
  const eixoTecla = useRef<'x' | 'y' | 'z' | null>(null);
  const quadroRef = useRef<QuadroMalha | null>(null);
  quadroRef.current = quadroDoCorpoResolvido(resolvido);

  // A seleção é de um corpo só: trocar de corpo zera o que estava escolhido.
  useEffect(() => {
    const s = useMalhaSel.getState();
    if (s.corpoId !== corpoId) s.definirSelecao(corpoId, s.modo, []);
  }, [corpoId]);

  // Gaiola na cena.
  useEffect(() => {
    const v = visualizadorRef.current;
    if (v === null || v === undefined) return;
    const quadro = quadroDoCorpoResolvido(resolvido);
    const malha = ativo && corpoId !== null ? malhaDoCorpoId(corpoId) : null;
    if (!ativo || quadro === null || malha === null) {
      v.definirEditorMalha(null);
      return;
    }
    v.definirEditorMalha({ pontos: pontosNaFamilia(malha, quadro), faces: malha.faces, modo, selecionados: ids, realce });
  }, [visualizadorRef, ativo, corpoId, resolvido, familia, previa, modo, ids, realce]);

  useEffect(() => () => visualizadorRef.current?.definirEditorMalha(null), [visualizadorRef]);

  // Plano de trabalho na cena: passa pela seleção (ou pelo corpo) enquanto um plano que não é o da tela estiver escolhido.
  const modoPlano = usePlanoCriador((s) => s.modo);
  const normalFace = usePlanoCriador((s) => s.normalFace);
  useEffect(() => {
    const v = visualizadorRef.current;
    if (v === null || v === undefined) return;
    const quadro = quadroDoCorpoResolvido(resolvido);
    const malha = ativo && corpoId !== null ? malhaDoCorpoId(corpoId) : null;
    if (!ativo || quadro === null || malha === null || modoPlano === 'vista') {
      v.definirPlanoTrabalho(null);
      return;
    }
    const plano = planoDoCriador(modoPlano, centroParaPlano(malha, quadro, modo, ids), direcaoDaCamera(v.camera()), normalFace);
    v.definirPlanoTrabalho(plano === null ? null : desenhoDoPlanoCriador(plano, meioLadoDoPlano(quadro), 0.05));
  }, [visualizadorRef, ativo, corpoId, resolvido, familia, previa, modo, ids, modoPlano, normalFace]);

  useEffect(() => () => visualizadorRef.current?.definirPlanoTrabalho(null), [visualizadorRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || canvas === undefined || !ativo || corpoId === null) return;
    const id = corpoId;

    const telas = (v: VisualizadorFamilia, malha: MalhaControle, q: QuadroMalha): Array<PontoTela | null> => {
      const todos = pontosNaFamilia(malha, q);
      const saida: Array<PontoTela | null> = [];
      for (let i = 0; i + 2 < todos.length; i += 3) saida.push(v.projetarPontoComProfundidade([todos[i]!, todos[i + 1]!, todos[i + 2]!]));
      return saida;
    };

    const pontoDoArrasto = (v: VisualizadorFamilia, e: PointerEvent, arr: Arrasto): Vec3 | null => {
      const ndc = v.ndcDoPonteiro(e.clientX, e.clientY);
      const eixo = eixoTecla.current !== null ? EIXOS[eixoTecla.current] : arr.normal;
      if (eixo !== null) {
        const p = pontoNoMelhorPlanoDoEixo(v.camera(), ndc, { x: arr.centro[0], y: arr.centro[1], z: arr.centro[2] }, { x: eixo[0], y: eixo[1], z: eixo[2] });
        return p === null ? null : [p.x, p.y, p.z];
      }
      if (arr.plano !== null) return pontoNoPlanoSemSalto(raioDaCamera(v.camera(), ndc), arr.plano).ponto;
      return pontoNoPlanoDaVista(v.camera(), ndc, arr.centro);
    };

    const deltaDoPonteiro = (v: VisualizadorFamilia, e: PointerEvent, arr: Arrasto): Vec3 | null => {
      const p = pontoDoArrasto(v, e, arr);
      if (p === null) return null;
      const passo = e.shiftKey ? 1 : 10;
      const eixo = eixoTecla.current !== null ? EIXOS[eixoTecla.current] : arr.normal;
      if (eixo === null && arr.plano !== null) {
        // No plano de trabalho: o passo vale nas medidas do plano (inclinado ou não), e o ponto não sai dele.
        const q = pontoNoPlanoDoCriador(raioDaCamera(v.camera(), v.ndcDoPonteiro(e.clientX, e.clientY)), arr.plano, arr.p0, passo / 1000);
        return [q[0] - arr.p0[0], q[1] - arr.p0[1], q[2] - arr.p0[2]];
      }
      const d: Vec3 = [p[0] - arr.p0[0], p[1] - arr.p0[1], p[2] - arr.p0[2]];
      if (eixo !== null) {
        const s = arredondarM(d[0] * eixo[0] + d[1] * eixo[1] + d[2] * eixo[2], passo);
        return [eixo[0] * s, eixo[1] * s, eixo[2] * s];
      }
      return [arredondarM(d[0], passo), arredondarM(d[1], passo), arredondarM(d[2], passo)];
    };

    const encerrar = (cancelar: boolean): void => {
      const arr = arrastoRef.current;
      arrastoRef.current = null;
      if (arr === null) return;
      if (canvas.hasPointerCapture(arr.pid)) canvas.releasePointerCapture(arr.pid);
      visualizadorRef.current?.bloquearOrbita(false);
      setTexto(null);
      if (cancelar || !arr.moveu) {
        definirPrevia(arr.corpoId, null);
        return;
      }
      const motivo = gravarArrasto(arr.corpoId, arr.malha);
      if (motivo !== null) useAvisoDesfazer.getState().mostrar(motivo, () => undefined);
    };

    /** Alt+clique ou duplo clique: laço/anel de arestas ou faixa de faces (Shift no Alt: anel em vez de laço). */
    const selecionarLaco = (e: MouseEvent): boolean => {
      const v = visualizadorRef.current;
      const q = quadroRef.current;
      const malha = malhaDoCorpoId(id);
      if (v === null || v === undefined || q === null || malha === null) return false;
      const s = useMalhaSel.getState();
      if (s.modo === 'vertice') return false;
      const tl = telas(v, malha, q);
      const alvo = escolherElemento(malha, s.modo, tl, e.clientX, e.clientY);
      if (alvo === null) return false;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (s.modo === 'aresta') s.definirSelecao(id, 'aresta', e.shiftKey && e.altKey ? anelDeArestas(malha, alvo) : lacoDeArestas(malha, alvo));
      else {
        const perto = escolherElemento(malha, 'aresta', tl, e.clientX, e.clientY);
        s.definirSelecao(id, 'face', faixaDeFaces(malha, Number(alvo), perto ?? undefined).map(String));
      }
      return true;
    };

    const aoDescer = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined || e.button !== 0) return;
      const q = quadroRef.current;
      const malha = malhaDoCorpoId(id);
      if (q === null || malha === null) return;
      const s = useMalhaSel.getState();
      if (e.altKey && selecionarLaco(e)) return;
      if (e.altKey) return;
      const achado = escolherElemento(malha, s.modo, telas(v, malha, q), e.clientX, e.clientY);
      const somar = e.shiftKey || e.ctrlKey || e.metaKey;
      if (achado === null) {
        if (!somar && s.ids.length > 0) s.limpar();
        return;
      }
      e.stopImmediatePropagation();
      const ja = s.ids.includes(achado);
      const novos = ja && !somar ? s.ids : proximaSelecao(s.ids, achado, somar);
      s.definirSelecao(id, s.modo, novos);
      if (novos.length === 0) return;
      const vertices = verticesDaSelecao(malha, { modo: s.modo, ids: novos });
      const centro = centroNaFamilia(malha, q, vertices);
      const arr: Arrasto = {
        corpoId: id,
        pid: e.pointerId,
        base: malha,
        vertices,
        quadro: q,
        centro,
        p0: centro,
        x0: e.clientX,
        y0: e.clientY,
        normal: s.modo === 'face' ? normalComum(malha, novos, q) : null,
        plano: null,
        moveu: false,
        malha,
      };
      if (arr.normal === null) {
        const pc = usePlanoCriador.getState();
        arr.plano = planoDoCriador(pc.modo, centro, direcaoDaCamera(v.camera()), pc.normalFace);
        if (arr.plano !== null) v.definirPlanoTrabalho(desenhoDoPlanoCriador(arr.plano, meioLadoDoPlano(q), 0.05));
      }
      const p0 = pontoDoArrasto(v, e, arr);
      if (p0 === null) return;
      arr.p0 = p0;
      arrastoRef.current = arr;
      v.bloquearOrbita(true);
      canvas.setPointerCapture(e.pointerId);
    };

    const aoMover = (e: PointerEvent): void => {
      const arr = arrastoRef.current;
      const v = visualizadorRef.current;
      if (v === null || v === undefined) return;
      if (arr === null) {
        // Realce ao passar o mouse: mostra o que o clique pegaria.
        const q = quadroRef.current;
        const malha = malhaDoCorpoId(id);
        if (q === null || malha === null) return;
        const s = useMalhaSel.getState();
        const achado = escolherElemento(malha, s.modo, telas(v, malha, q), e.clientX, e.clientY);
        if (achado !== s.realce) s.definirRealce(achado);
        return;
      }
      if (!arr.moveu && Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) < LIMIAR_ARRASTO_PX) return;
      const d = deltaDoPonteiro(v, e, arr);
      if (d === null) return;
      arr.moveu = true;
      arr.malha = moverComSimetria(arr.base, arr.vertices, deltaParaNormalizado(arr.quadro, d), useMalhaSel.getState().simetria);
      definirPrevia(arr.corpoId, arr.malha);
      setTexto(rotulo(d));
    };

    const aoSoltar = (e: PointerEvent): void => {
      if (arrastoRef.current === null) return;
      e.stopImmediatePropagation();
      encerrar(false);
    };

    const aoTeclar = (e: KeyboardEvent): void => {
      if (digitando(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'x' || k === 'y' || k === 'z') {
        eixoTecla.current = k;
        e.stopImmediatePropagation();
        return;
      }
      if (k === 'escape') {
        if (arrastoRef.current !== null) {
          e.stopImmediatePropagation();
          encerrar(true);
        } else if (useMalhaSel.getState().ids.length > 0) {
          e.stopImmediatePropagation();
          useMalhaSel.getState().limpar();
        }
        return;
      }
      if (arrastoRef.current !== null) return;
      const s = useMalhaSel.getState();
      if (k === '1' || k === '2' || k === '3') {
        e.stopImmediatePropagation();
        s.definirModo(k === '1' ? 'vertice' : k === '2' ? 'aresta' : 'face');
      } else if (k === 'e') {
        e.stopImmediatePropagation();
        const motivo = extrudarSelecao(id, s.distanciaExtrusao);
        useAvisoDesfazer.getState().mostrar(
          motivo ?? `Face extrudada ${s.distanciaExtrusao} mm. Arraste a face ou digite a posição; Ctrl+Z desfaz`,
          () => useFamilia.getState().desfazer(),
        );
      } else if (k === 'i') {
        e.stopImmediatePropagation();
        avisar(insetSelecao(id, s.distanciaInset), `Inset de ${s.distanciaInset} mm aplicado`);
      } else if (k === 'b') {
        e.stopImmediatePropagation();
        avisar(chanfrarSelecao(id, s.larguraChanfro, s.segmentosChanfro), `Chanfro de ${s.larguraChanfro} mm aplicado`);
      } else if (k === 'l') {
        e.stopImmediatePropagation();
        avisar(inserirLacoSelecao(id), 'Laço de aresta inserido');
      } else if (k === 'm') {
        e.stopImmediatePropagation();
        avisar(mesclarSelecao(id), 'Vértices mesclados');
      } else if (k === 'delete' || k === 'backspace') {
        if (s.ids.length === 0 || s.modo === 'aresta') return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (s.modo === 'face') avisar(apagarFacesSelecao(id), 'Face apagada');
        else avisar(dissolverSelecao(id), 'Vértice dissolvido');
      } else if (k === 'k') {
        e.stopImmediatePropagation();
        const motivo = vincarSelecao(id, !e.shiftKey);
        if (motivo !== null) useAvisoDesfazer.getState().mostrar(motivo, () => undefined);
      }
    };

    const avisar = (motivo: string | null, ok: string): void => {
      useAvisoDesfazer.getState().mostrar(motivo ?? `${ok}; Ctrl+Z desfaz`, motivo === null ? () => useFamilia.getState().desfazer() : () => undefined);
    };

    const aoSoltarTecla = (e: KeyboardEvent): void => {
      const k = e.key.toLowerCase();
      if (k === eixoTecla.current) eixoTecla.current = null;
    };

    const aoCancelar = (): void => encerrar(true);

    canvas.addEventListener('pointerdown', aoDescer, true);
    canvas.addEventListener('pointermove', aoMover);
    canvas.addEventListener('pointerup', aoSoltar, true);
    canvas.addEventListener('pointercancel', aoCancelar);
    const aoSair = (): void => useMalhaSel.getState().definirRealce(null);
    canvas.addEventListener('pointerleave', aoSair);
    canvas.addEventListener('dblclick', selecionarLaco, true);
    window.addEventListener('keydown', aoTeclar, true);
    window.addEventListener('keyup', aoSoltarTecla, true);
    return () => {
      canvas.removeEventListener('pointerdown', aoDescer, true);
      canvas.removeEventListener('pointermove', aoMover);
      canvas.removeEventListener('pointerup', aoSoltar, true);
      canvas.removeEventListener('pointercancel', aoCancelar);
      canvas.removeEventListener('pointerleave', aoSair);
      canvas.removeEventListener('dblclick', selecionarLaco, true);
      useMalhaSel.getState().definirRealce(null);
      window.removeEventListener('keydown', aoTeclar, true);
      window.removeEventListener('keyup', aoSoltarTecla, true);
      encerrar(true);
      eixoTecla.current = null;
    };
  }, [visualizadorRef, canvasRef, ativo, corpoId]);

  return texto;
}
