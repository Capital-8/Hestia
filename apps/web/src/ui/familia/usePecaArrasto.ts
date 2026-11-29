import type { PecaResolvida } from '@hestia/engine';
import type { VaoResolvido } from '@hestia/model';
import { mmParaMetros, lerIdDaAlca, type CaixaVisual, type GuiaVisual, type IdAlcaPeca, type VisualizadorFamilia } from '@hestia/render';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import { EIXO_MUNDO, projetarNoEixoM } from './aninhadoArrasto.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia } from './familiaStore.ts';
import { chaveDoEixoDaPeca } from './FamiliaPecaMedidas.tsx';
import {
  GRADE_MM,
  alvosDeSnap,
  calcularArrasto,
  calcularMover,
  ehDivisaoMovel,
  eixoDaEspessura,
  faixaDaPeca,
  interpretarMedidaDigitada,
  pecaPodeSerArrastada,
  type AlvoSnap,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import {
  contextoDaDivisao,
  gravarEspacoDaDivisao,
  gravarFaceDaPeca,
  gravarMedidaDaPeca,
  limitarEspacoDoContexto,
  type ContextoDivisao,
} from './pecaArrastoGravar.ts';

/*
 * Redimensionar peça arrastando uma face (estilo empurrar/puxar do SketchUp) e mover prateleira/divisória arrastando a seta
 * dupla. As setas aparecem só com UMA peça da caixaria selecionada, na vista 3D, no modo Selecionar e sem explodir.
 * Arraste: a face anda com a grade de 10 mm (Shift: 1 mm) e gruda em faces, meios e bordas de espaço (Alt desliga o
 * encaixe), com a cota ao vivo "+37 mm, total 600 mm". Digitar um número e Enter aplica a medida exata (estilo VCB);
 * `+50`/`-20` somam ou tiram. O gesto só mostra prévia: soltar grava UM passo de desfazer; Esc ou cancelar do ponteiro
 * desfaz a prévia. Enquanto arrasta, a órbita fica travada e o clique não seleciona.
 */

interface Ponto3 { x: number; y: number; z: number }

interface ResultadoVivo {
  /** Quanto a face andou (+eixo, mm) ou o espaço final da divisão (mm). */
  valorMm: number;
  /** Medida total da peça (face) ou espaço antes da chapa (mover), em mm. */
  totalMm: number;
  variacaoMm: number;
  alvo: AlvoSnap | null;
  faceDoAlvo: FaceDoArrasto | null;
}

interface Arrasto {
  pecaId: string;
  indice: number;
  eixo: EixoPeca3;
  face: FaceDoArrasto;
  mover: boolean;
  pid: number;
  centro: Ponto3;
  p0: Ponto3;
  extensaoMm: number;
  faceMm: number;
  box: { min: [number, number, number]; max: [number, number, number] };
  moverEixo: EixoPeca3 | null;
  alvos: AlvoSnap[];
  ctx: ContextoDivisao | null;
  digitado: string;
  /** Último deslocamento bruto do ponteiro no eixo (mm): a prévia segue ele enquanto o usuário digita. */
  brutoMm: number;
  vivo: ResultadoVivo;
}

export interface UltimaCota {
  pecaId: string;
  texto: string;
  valorMm: number;
}

export interface EstadoArrastoPeca {
  /** Texto da cota ao vivo durante o arraste (ou null). */
  texto: string | null;
  /** Última medida arrastada, clicável para digitar depois (ou null). */
  ultima: UltimaCota | null;
  /** Aplica a medida digitada à última peça arrastada (total em mm, ou `+n`/`-n`). */
  aplicarUltima: (texto: string) => string | null;
}

const arredonda1 = (v: number): number => Math.round(v * 10) / 10;

function chaveSnap(a: AlvoSnap): { chave: keyof Dict; nome?: string } {
  if (a.tipo === 'face') return { chave: 'famf_snap_face', nome: a.nome ?? '' };
  if (a.tipo === 'meio') return { chave: 'famf_snap_meio', nome: a.nome ?? '' };
  return { chave: a.tipo === 'espaco_borda' ? 'famf_snap_borda' : 'famf_snap_meio_espaco' };
}

/** Alças ativas: uma peça da caixaria selecionada, vista 3D, modo Selecionar, sem explodir e sem módulo aninhado selecionado. */
function pecaAtiva(
  pecas: readonly PecaResolvida[],
  sel: string | null,
  desvinculadas: readonly string[] | undefined,
): PecaResolvida | null {
  if (sel === null || !pecaPodeSerArrastada(sel, pecas, desvinculadas)) return null;
  return pecas.find((p) => p.id === sel) ?? null;
}

function uniao(a: CaixaVisual, b: CaixaVisual): CaixaVisual {
  return {
    min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])],
    max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])],
  };
}

export function usePecaArrasto(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  pecas: readonly PecaResolvida[],
  vaos: readonly VaoResolvido[],
  explodir: number,
): EstadoArrastoPeca {
  const { t } = useT();
  const tRef = useRef(t);
  const sel = useFamilia((s) => s.sel);
  const modo3d = useFamilia((s) => s.modo3d);
  const vista = useFamilia((s) => s.vista);
  const frontalLado = useFamilia((s) => s.frontalLado);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const desvinculadas = useFamilia((s) => s.historico.atual.caixaria?.pecasDesvinculadas);
  const ativo = (vista === '3d' || (frontalLado && vista === 'frente')) && modo3d === 'selecionar' && explodir === 0 && aninhadosSel.length === 0;
  const peca = ativo ? pecaAtiva(pecas, sel, desvinculadas) : null;
  const [texto, setTexto] = useState<string | null>(null);
  const [ultimaSel, setUltimaSel] = useState<{ pecaId: string; eixo: EixoPeca3; face: FaceDoArrasto; mover: boolean } | null>(null);
  const pecasRef = useRef(pecas);
  const vaosRef = useRef(vaos);
  const pecaRef = useRef<PecaResolvida | null>(null);
  const arrastoRef = useRef<Arrasto | null>(null);

  useEffect(() => { tRef.current = t; }, [t]);

  useEffect(() => {
    pecasRef.current = pecas;
    vaosRef.current = vaos;
    pecaRef.current = peca;
    const vis = visualizadorRef.current;
    if (vis === null || vis === undefined) return;
    if (peca === null) {
      vis.definirAlcasPeca(null);
      return;
    }
    vis.definirAlcasPeca({
      min: peca.origem,
      max: [peca.origem[0]! + peca.extensao[0]!, peca.origem[1]! + peca.extensao[1]!, peca.origem[2]! + peca.extensao[2]!],
      moverEixo: ehDivisaoMovel(peca) ? eixoDaEspessura(peca) : null,
    });
  }, [visualizadorRef, pecas, vaos, peca]);

  // A última medida só vale para a peça ainda selecionada.
  useEffect(() => {
    setUltimaSel((u) => (u !== null && u.pecaId === sel ? u : null));
  }, [sel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || canvas === undefined) return;

    const tt = (k: keyof Dict, a?: Record<string, string | number>): string => tRef.current(k, a);

    const pontoDoAlvo = (v: VisualizadorFamilia, x: number, y: number, centro: Ponto3, eixo: EixoPeca3): Ponto3 | null =>
      pontoNoMelhorPlanoDoEixo(v.camera(), v.ndcDoPonteiro(x, y), centro, EIXO_MUNDO[eixo]);

    /** Resultado do arraste para o deslocamento bruto do ponteiro e a medida digitada (que vence o ponteiro). */
    const calcular = (arr: Arrasto, brutoMm: number, e: { shiftKey: boolean; altKey: boolean }): ResultadoVivo => {
      const grade = e.shiftKey ? 1 : GRADE_MM;
      const snapAtivo = !e.altKey;
      if (arr.mover && arr.ctx !== null) {
        const ctx = arr.ctx;
        const digitado = arr.digitado === '' ? null : interpretarMedidaDigitada(arr.digitado, ctx.espacoMm);
        const r = calcularMover({
          inicioMm: ctx.inicioMm, espacoMm: ctx.espacoMm, espessuraMm: ctx.espessuraMm,
          brutoMm: digitado === null ? brutoMm : digitado - ctx.espacoMm,
          alvos: arr.alvos, limitar: (v) => limitarEspacoDoContexto(ctx, v), grade: digitado === null ? grade : 0.001,
          snapAtivo: digitado === null && snapAtivo,
        });
        return { valorMm: r.espacoMm, totalMm: r.espacoMm, variacaoMm: r.deltaMm, alvo: r.alvo, faceDoAlvo: r.faceDoAlvo };
      }
      const digitado = arr.digitado === '' ? null : interpretarMedidaDigitada(arr.digitado, arr.extensaoMm);
      const sinal = arr.face === 'max' ? 1 : -1;
      const r = calcularArrasto({
        eixo: arr.eixo, face: arr.face, extensaoMm: arr.extensaoMm, faceMm: arr.faceMm,
        brutoMm: digitado === null ? brutoMm : sinal * (digitado - arr.extensaoMm),
        alvos: arr.alvos, grade: digitado === null ? grade : 0.001, snapAtivo: digitado === null && snapAtivo,
      });
      return { valorMm: r.deltaMm, totalMm: r.totalMm, variacaoMm: r.variacaoMm, alvo: r.alvo, faceDoAlvo: null };
    };

    const rotulo = (arr: Arrasto, r: ResultadoVivo, snapAtivo: boolean): string => {
      const partes: string[] = [];
      if (arr.mover && arr.ctx !== null) {
        const sinal = r.variacaoMm > 0 ? '+' : '';
        const delta = `${sinal}${arredonda1(r.variacaoMm)}`;
        partes.push(tt(arr.ctx.eixo === 'z' ? 'famf_mover_cota_z' : 'famf_mover_cota_x', { mm: arredonda1(r.totalMm), delta }));
      } else {
        const peca = pecaRef.current;
        const nome = peca === null ? '' : `${tt(chaveDoEixoDaPeca(peca, arr.eixo))}: `;
        const sinal = r.variacaoMm > 0 ? '+' : '';
        partes.push(`${nome}${tt('famf_cota', { var: `${sinal}${arredonda1(r.variacaoMm)}`, total: arredonda1(r.totalMm) })}`);
      }
      if (r.alvo !== null) {
        const s = chaveSnap(r.alvo);
        partes.push(tt(s.chave, s.nome === undefined ? undefined : { nome: s.nome }));
      } else if (!snapAtivo) partes.push(tt('famf_snap_off'));
      partes.push(arr.digitado === '' ? tt('famf_digite_dica') : `⌨ ${arr.digitado}`);
      return partes.join(' · ');
    };

    /** Prévia no visualizador: peça esticada/movida, alças acompanhando e guia do encaixe. */
    const mostrar = (v: VisualizadorFamilia, arr: Arrasto, r: ResultadoVivo): void => {
      const min = [...arr.box.min] as [number, number, number];
      const max = [...arr.box.max] as [number, number, number];
      let guias: GuiaVisual[] = [];
      let caixaGuia: CaixaVisual | null = null;
      if (arr.mover) {
        const d = mmParaMetros(r.variacaoMm);
        min[arr.eixo] += d;
        max[arr.eixo] += d;
        const vec: [number, number, number] = [0, 0, 0];
        vec[arr.eixo] = d;
        v.previewMoverPeca(arr.indice, vec);
        if (r.alvo !== null && arr.ctx !== null) {
          // A face de baixo (min) ou a de cima (max) da chapa fica sobre o alvo.
          const pos = arr.ctx.inicioMm + r.totalMm + (r.faceDoAlvo === 'max' ? arr.ctx.espessuraMm : 0);
          guias = [{ eixo: arr.eixo, tipo: r.alvo.tipo === 'face' || r.alvo.tipo === 'espaco_borda' ? 'encosta' : 'alinha', posicaoM: mmParaMetros(pos) }];
          caixaGuia = uniao({ min, max }, r.alvo.caixaM);
        }
      } else {
        const novoMin = arr.face === 'min' ? max[arr.eixo]! - mmParaMetros(r.totalMm) : min[arr.eixo]!;
        const novoMax = arr.face === 'max' ? min[arr.eixo]! + mmParaMetros(r.totalMm) : max[arr.eixo]!;
        min[arr.eixo] = novoMin;
        max[arr.eixo] = novoMax;
        v.previewFacePeca(arr.indice, arr.eixo, novoMin, novoMax);
        if (r.alvo !== null) {
          const pos = arr.face === 'max' ? novoMax : novoMin;
          guias = [{ eixo: arr.eixo, tipo: r.alvo.tipo === 'face' || r.alvo.tipo === 'espaco_borda' ? 'encosta' : 'alinha', posicaoM: pos }];
          caixaGuia = uniao({ min, max }, r.alvo.caixaM);
        }
      }
      v.definirGuiasEncaixe(guias, caixaGuia);
      v.definirAlcasPeca({ min, max, moverEixo: arr.moverEixo });
    };

    const encerrar = (pid: number | null, desfazerPrevia: boolean): void => {
      arrastoRef.current = null;
      if (pid !== null && canvas.hasPointerCapture(pid)) canvas.releasePointerCapture(pid);
      const v = visualizadorRef.current;
      if (v !== null && v !== undefined) {
        if (desfazerPrevia) v.limparPreviewPeca();
        v.definirGuiasEncaixe([], null);
        v.bloquearOrbita(false);
        const p = pecaRef.current;
        if (desfazerPrevia && p !== null) {
          v.definirAlcasPeca({
            min: p.origem,
            max: [p.origem[0]! + p.extensao[0]!, p.origem[1]! + p.extensao[1]!, p.origem[2]! + p.extensao[2]!],
            moverEixo: ehDivisaoMovel(p) ? eixoDaEspessura(p) : null,
          });
        }
      }
      canvas.style.cursor = '';
      setTexto(null);
    };

    /** Grava o resultado do arraste (um passo de desfazer) e deixa a medida clicável para digitar depois. */
    const gravar = (arr: Arrasto, r: ResultadoVivo): void => {
      const erro = arr.mover && arr.ctx !== null
        ? gravarEspacoDaDivisao(arr.ctx, r.valorMm)
        : gravarFaceDaPeca(arr.pecaId, arr.eixo, arr.face, r.valorMm, arr.extensaoMm);
      if (erro !== null) {
        visualizadorRef.current?.limparPreviewPeca();
        return;
      }
      setUltimaSel({ pecaId: arr.pecaId, eixo: arr.eixo, face: arr.face, mover: arr.mover });
      const sinal = r.variacaoMm > 0 ? '+' : '';
      const cota = arr.mover ? `${sinal}${arredonda1(r.variacaoMm)} mm` : tt('famf_cota', { var: `${sinal}${arredonda1(r.variacaoMm)}`, total: arredonda1(r.totalMm) });
      useAvisoDesfazer.getState().mostrar(tt(arr.mover ? 'famf_aviso_mover' : 'famf_aviso_arrasto', { cota }), () => useFamilia.getState().desfazer());
    };

    const aoDescer = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      const p = pecaRef.current;
      if (v === null || v === undefined || p === null || e.button !== 0 || e.altKey) return;
      const id: IdAlcaPeca | null = v.pickAlcaPeca(e.clientX, e.clientY);
      if (id === null) return;
      e.stopImmediatePropagation();
      const mover = id === 'mover';
      const lido = lerIdDaAlca(id);
      const eixo: EixoPeca3 = mover ? eixoDaEspessura(p) : lido!.eixo;
      const face: FaceDoArrasto = mover ? 'max' : lido!.face;
      const faixa = faixaDaPeca(p, eixo);
      const box = {
        min: [p.origem[0]!, p.origem[1]!, p.origem[2]!] as [number, number, number],
        max: [p.origem[0]! + p.extensao[0]!, p.origem[1]! + p.extensao[1]!, p.origem[2]! + p.extensao[2]!] as [number, number, number],
      };
      const centro: Ponto3 = { x: (box.min[0] + box.max[0]) / 2, y: (box.min[1] + box.max[1]) / 2, z: (box.min[2] + box.max[2]) / 2 };
      const c = [centro.x, centro.y, centro.z];
      c[eixo] = mover ? c[eixo]! : (face === 'max' ? box.max[eixo]! : box.min[eixo]!);
      const origem: Ponto3 = { x: c[0]!, y: c[1]!, z: c[2]! };
      const p0 = pontoDoAlvo(v, e.clientX, e.clientY, origem, eixo);
      if (p0 === null) return;
      const familia = useFamilia.getState().familia();
      const ctx = mover ? contextoDaDivisao(familia, p.id, p, vaosRef.current) : null;
      if (mover && ctx === null) return;
      const indice = pecasRef.current.indexOf(p);
      arrastoRef.current = {
        pecaId: p.id, indice, eixo, face, mover, pid: e.pointerId, centro: origem, p0,
        extensaoMm: faixa.extensaoMm, faceMm: face === 'max' ? faixa.maxMm : faixa.minMm, box,
        moverEixo: mover ? eixo : null,
        alvos: alvosDeSnap(pecasRef.current, vaosRef.current, eixo, p.id), ctx, digitado: '', brutoMm: 0,
        vivo: { valorMm: 0, totalMm: mover ? (ctx?.espacoMm ?? 0) : faixa.extensaoMm, variacaoMm: 0, alvo: null, faceDoAlvo: null },
      };
      v.bloquearOrbita(true);
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      setTexto(rotulo(arrastoRef.current, arrastoRef.current.vivo, true));
    };

    const aoMover = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined) return;
      const arr = arrastoRef.current;
      if (arr === null) {
        if (pecaRef.current !== null && e.buttons === 0) canvas.style.cursor = v.hoverAlcaPeca(e.clientX, e.clientY) === null ? '' : 'grab';
        return;
      }
      const p = pontoDoAlvo(v, e.clientX, e.clientY, arr.centro, arr.eixo);
      if (p === null) return;
      const bruto = projetarNoEixoM(arr.p0, p, EIXO_MUNDO[arr.eixo]) * 1000;
      arr.brutoMm = bruto;
      const r = calcular(arr, bruto, e);
      arr.vivo = r;
      mostrar(v, arr, r);
      setTexto(rotulo(arr, r, !e.altKey));
    };

    const aoSoltar = (e: PointerEvent): void => {
      const arr = arrastoRef.current;
      if (arr === null) return;
      e.stopImmediatePropagation();
      encerrar(arr.pid, arr.vivo.variacaoMm === 0);
      if (arr.vivo.variacaoMm !== 0) gravar(arr, arr.vivo);
    };

    const aoCancelarPonteiro = (e: PointerEvent): void => {
      if (arrastoRef.current !== null) encerrar(e.pointerId, true);
    };

    const aoSair = (e: PointerEvent): void => {
      if (arrastoRef.current === null && pecaRef.current !== null) {
        visualizadorRef.current?.hoverAlcaPeca(e.clientX, e.clientY);
        canvas.style.cursor = '';
      }
    };

    // Captura no window: Esc cancela a prévia; números, Enter e Backspace vão para a medida digitada.
    const aoTeclar = (e: KeyboardEvent): void => {
      const arr = arrastoRef.current;
      const v = visualizadorRef.current;
      if (arr === null || v === null || v === undefined) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        encerrar(arr.pid, true);
        return;
      }
      if (e.key === 'Enter') {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (arr.digitado === '') {
          encerrar(arr.pid, arr.vivo.variacaoMm === 0);
          if (arr.vivo.variacaoMm !== 0) gravar(arr, arr.vivo);
          return;
        }
        const r = calcular(arr, 0, e);
        encerrar(arr.pid, r.variacaoMm === 0);
        if (r.variacaoMm !== 0) gravar(arr, r);
        return;
      }
      let proximo = arr.digitado;
      if (e.key === 'Backspace') proximo = proximo.slice(0, -1);
      else if (/^[0-9.,+-]$/.test(e.key) && !e.ctrlKey && !e.metaKey) proximo += e.key;
      else return;
      e.stopImmediatePropagation();
      e.preventDefault();
      arr.digitado = proximo;
      const r = calcular(arr, arr.brutoMm, e);
      arr.vivo = r;
      mostrar(v, arr, r);
      setTexto(rotulo(arr, r, !e.altKey));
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

  const aplicarUltima = useCallback((digitado: string): string | null => {
    const u = ultimaSel;
    if (u === null) return null;
    const familia = useFamilia.getState().familia();
    const resolvida = pecasRef.current.find((p) => p.id === u.pecaId);
    if (resolvida === undefined) return null;
    if (u.mover) {
      const ctx = contextoDaDivisao(familia, u.pecaId, resolvida, vaosRef.current);
      if (ctx === null) return null;
      const total = interpretarMedidaDigitada(digitado, ctx.espacoMm);
      return total === null ? t('famf_cota_digitar') : gravarEspacoDaDivisao(ctx, total);
    }
    const ext = faixaDaPeca(resolvida, u.eixo).extensaoMm;
    const total = interpretarMedidaDigitada(digitado, ext);
    return total === null ? t('famf_cota_digitar') : gravarMedidaDaPeca(u.pecaId, u.eixo, u.face, total, ext);
  }, [ultimaSel, t]);

  let ultima: UltimaCota | null = null;
  if (ultimaSel !== null && peca !== null && peca.id === ultimaSel.pecaId && texto === null) {
    if (ultimaSel.mover) {
      const ctx = contextoDaDivisao(useFamilia.getState().familia(), peca.id, peca, vaos);
      if (ctx !== null) {
        ultima = {
          pecaId: peca.id,
          valorMm: arredonda1(ctx.espacoMm),
          texto: t('famf_ultima_cota', { eixo: t(ctx.eixo === 'z' ? 'famf_espaco_abaixo' : 'famf_espaco_esquerda').replace(/ \(mm\)$/, ''), mm: arredonda1(ctx.espacoMm) }),
        };
      }
    } else {
      const ext = faixaDaPeca(peca, ultimaSel.eixo).extensaoMm;
      ultima = { pecaId: peca.id, valorMm: arredonda1(ext), texto: t('famf_ultima_cota', { eixo: t(chaveDoEixoDaPeca(peca, ultimaSel.eixo)), mm: arredonda1(ext) }) };
    }
  }
  return { texto, ultima, aplicarUltima };
}

