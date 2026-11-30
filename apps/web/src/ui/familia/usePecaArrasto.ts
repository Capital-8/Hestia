import type { PecaResolvida } from '@hestia/engine';
import type { VaoResolvido } from '@hestia/model';
import {
  alvosDeAlcaDoMovel,
  caixaDoMovel,
  lerIdDaAlca,
  type CaixaMovel,
  type IdAlcaPeca,
  type VisualizadorFamilia,
} from '@hestia/render';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import { EIXO_MUNDO, projetarNoEixoM } from './aninhadoArrasto.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia } from './familiaStore.ts';
import { chaveDoEixoDaPeca } from './FamiliaPecaMedidas.tsx';
import {
  calcularMovelArrasto,
  gravarMovelArrasto,
  iniciouArrastoMovel,
  mostrarPreviaMovelArrasto,
  rotuloMovelArrasto,
  type ArrastoMovel,
} from './movelArrasto.ts';
import {
  alvosDeSnap,
  ehDivisaoMovel,
  eixoDaEspessura,
  faixaDaPeca,
  interpretarMedidaDigitada,
  pecaPodeSerArrastada,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import { contextoDaDivisao, gravarEspacoDaDivisao, gravarFaceDaPeca, gravarMedidaDaPeca } from './pecaArrastoGravar.ts';
import {
  calcularPecaArrasto,
  mostrarPreviaPecaArrasto,
  rotuloPecaArrasto,
  type ArrastoPecaState,
  type Ponto3,
  type ResultadoVivoPeca,
} from './pecaArrastoPrevia.ts';

export interface UltimaCota {
  pecaId: string;
  texto: string;
  valorMm: number;
}

export interface EstadoArrastoPeca {
  texto: string | null;
  ultima: UltimaCota | null;
  aplicarUltima: (texto: string) => string | null;
}

const arredonda1 = (v: number): number => Math.round(v * 10) / 10;

function pecaAtiva(pecas: readonly PecaResolvida[], sel: string | null, desvinculadas: readonly string[] | undefined): PecaResolvida | null {
  if (sel === null || !pecaPodeSerArrastada(sel, pecas, desvinculadas)) return null;
  return pecas.find((p) => p.id === sel) ?? null;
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
  const camadaAtiva = useFamilia((s) => s.camadaAtiva);
  const parteSel = useFamilia((s) => s.parteSel);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const temCaixaria = useFamilia((s) => s.historico.atual.caixaria !== undefined);
  const desvinculadas = useFamilia((s) => s.historico.atual.caixaria?.pecasDesvinculadas);

  const ativo = (vista === '3d' || (frontalLado && vista === 'frente')) && modo3d === 'selecionar' && explodir === 0 && aninhadosSel.length === 0;
  const peca = ativo ? pecaAtiva(pecas, sel, desvinculadas) : null;
  const caixaMovel = ativo && peca === null && camadaAtiva === 'caixa' && temCaixaria && parteSel === null && vaoSel === null
    ? caixaDoMovel(pecas)
    : null;

  const [texto, setTexto] = useState<string | null>(null);
  const [ultimaSel, setUltimaSel] = useState<{ pecaId: string; eixo: EixoPeca3; face: FaceDoArrasto; mover: boolean } | null>(null);
  const pecasRef = useRef(pecas);
  const vaosRef = useRef(vaos);
  const pecaRef = useRef<PecaResolvida | null>(null);
  const caixaMovelRef = useRef<CaixaMovel | null>(null);
  const arrastoRef = useRef<ArrastoPecaState | null>(null);
  const movelRef = useRef<ArrastoMovel | null>(null);

  useEffect(() => { tRef.current = t; }, [t]);

  useEffect(() => {
    pecasRef.current = pecas;
    vaosRef.current = vaos;
    pecaRef.current = peca;
    caixaMovelRef.current = caixaMovel;
    const vis = visualizadorRef.current;
    if (vis === null || vis === undefined) return;
    if (peca !== null) {
      vis.definirAlcasPeca({
        min: peca.origem,
        max: [peca.origem[0]! + peca.extensao[0]!, peca.origem[1]! + peca.extensao[1]!, peca.origem[2]! + peca.extensao[2]!],
        moverEixo: ehDivisaoMovel(peca) ? eixoDaEspessura(peca) : null,
      });
      return;
    }
    vis.definirAlcasPeca(alvosDeAlcaDoMovel(caixaMovel));
  }, [visualizadorRef, pecas, vaos, peca, caixaMovel]);

  useEffect(() => { setUltimaSel((u) => (u !== null && u.pecaId === sel ? u : null)); }, [sel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || canvas === undefined) return;
    const tt = (k: keyof Dict, a?: Record<string, string | number>): string => tRef.current(k, a);
    const pontoDoAlvo = (v: VisualizadorFamilia, x: number, y: number, centro: Ponto3, eixo: EixoPeca3): Ponto3 | null =>
      pontoNoMelhorPlanoDoEixo(v.camera(), v.ndcDoPonteiro(x, y), centro, EIXO_MUNDO[eixo]);

    const encerrar = (pid: number | null, desfazerPrevia: boolean): void => {
      arrastoRef.current = null;
      movelRef.current = null;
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
        } else if (desfazerPrevia && caixaMovelRef.current !== null) {
          v.definirAlcasPeca(alvosDeAlcaDoMovel(caixaMovelRef.current));
        }
      }
      canvas.style.cursor = '';
      setTexto(null);
    };

    const gravar = (arr: ArrastoPecaState, r: ResultadoVivoPeca): void => {
      const erro = arr.mover && arr.ctx !== null
        ? gravarEspacoDaDivisao(arr.ctx, r.valorMm)
        : gravarFaceDaPeca(arr.pecaId, arr.eixo, arr.face, r.valorMm, arr.extensaoMm);
      if (erro !== null) { visualizadorRef.current?.limparPreviewPeca(); return; }
      setUltimaSel({ pecaId: arr.pecaId, eixo: arr.eixo, face: arr.face, mover: arr.mover });
      const sinal = r.variacaoMm > 0 ? '+' : '';
      const cota = arr.mover ? `${sinal}${arredonda1(r.variacaoMm)} mm` : tt('famf_cota', { var: `${sinal}${arredonda1(r.variacaoMm)}`, total: arredonda1(r.totalMm) });
      useAvisoDesfazer.getState().mostrar(tt(arr.mover ? 'famf_aviso_mover' : 'famf_aviso_arrasto', { cota }), () => useFamilia.getState().desfazer());
    };

    const aoDescer = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined || e.button !== 0 || e.altKey) return;
      const p = pecaRef.current;
      const id: IdAlcaPeca | null = v.pickAlcaPeca(e.clientX, e.clientY);
      if (id === null) return;
      if (p === null) {
        const lido = lerIdDaAlca(id);
        if (lido === null || caixaMovelRef.current === null) return;
        const arrM = iniciouArrastoMovel(v, caixaMovelRef.current, lido.eixo, lido.face, e.pointerId, pontoDoAlvo, e.clientX, e.clientY);
        if (arrM === null) return;
        e.stopImmediatePropagation();
        movelRef.current = arrM;
        v.bloquearOrbita(true);
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
        setTexto(rotuloMovelArrasto(arrM, tt));
        return;
      }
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
      const c = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
      c[eixo] = mover ? c[eixo]! : (face === 'max' ? box.max[eixo]! : box.min[eixo]!);
      const origem: Ponto3 = { x: c[0]!, y: c[1]!, z: c[2]! };
      const p0 = pontoDoAlvo(v, e.clientX, e.clientY, origem, eixo);
      if (p0 === null) return;
      const familia = useFamilia.getState().familia();
      const ctx = mover ? contextoDaDivisao(familia, p.id, p, vaosRef.current) : null;
      if (mover && ctx === null) return;
      arrastoRef.current = {
        pecaId: p.id, indice: pecasRef.current.indexOf(p), eixo, face, mover, pid: e.pointerId, centro: origem, p0,
        extensaoMm: faixa.extensaoMm, faceMm: face === 'max' ? faixa.maxMm : faixa.minMm, box,
        moverEixo: mover ? eixo : null, alvos: alvosDeSnap(pecasRef.current, vaosRef.current, eixo, p.id), ctx,
        digitado: '', brutoMm: 0,
        vivo: { valorMm: 0, totalMm: mover ? (ctx?.espacoMm ?? 0) : faixa.extensaoMm, variacaoMm: 0, alvo: null, faceDoAlvo: null },
      };
      v.bloquearOrbita(true);
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      setTexto(rotuloPecaArrasto(arrastoRef.current, p, arrastoRef.current.vivo, true, tt));
    };

    const aoMover = (e: PointerEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined) return;
      const arrM = movelRef.current;
      if (arrM !== null) {
        const pt = pontoDoAlvo(v, e.clientX, e.clientY, arrM.centro, arrM.eixo);
        if (pt === null) return;
        const bruto = projetarNoEixoM(arrM.p0, pt, EIXO_MUNDO[arrM.eixo]) * 1000;
        arrM.brutoMm = bruto;
        const r = calcularMovelArrasto(arrM, bruto, e);
        arrM.totalMm = r.totalMm; arrM.variacaoMm = r.variacaoMm;
        mostrarPreviaMovelArrasto(v, arrM);
        setTexto(rotuloMovelArrasto(arrM, tt));
        return;
      }
      const arr = arrastoRef.current;
      if (arr === null) {
        if ((pecaRef.current !== null || caixaMovelRef.current !== null) && e.buttons === 0) {
          canvas.style.cursor = v.hoverAlcaPeca(e.clientX, e.clientY) === null ? '' : 'grab';
        }
        return;
      }
      const p = pontoDoAlvo(v, e.clientX, e.clientY, arr.centro, arr.eixo);
      if (p === null) return;
      const bruto = projetarNoEixoM(arr.p0, p, EIXO_MUNDO[arr.eixo]) * 1000;
      arr.brutoMm = bruto;
      const r = calcularPecaArrasto(arr, bruto, e);
      arr.vivo = r;
      mostrarPreviaPecaArrasto(v, arr, r);
      setTexto(rotuloPecaArrasto(arr, pecaRef.current, r, !e.altKey, tt));
    };

    const aoSoltar = (e: PointerEvent): void => {
      const arrM = movelRef.current;
      if (arrM !== null) {
        e.stopImmediatePropagation();
        const finalM = { ...arrM };
        encerrar(finalM.pid, true);
        gravarMovelArrasto(finalM, tt);
        return;
      }
      const arr = arrastoRef.current;
      if (arr === null) return;
      e.stopImmediatePropagation();
      encerrar(arr.pid, arr.vivo.variacaoMm === 0);
      if (arr.vivo.variacaoMm !== 0) gravar(arr, arr.vivo);
    };

    const aoCancelarPonteiro = (e: PointerEvent): void => {
      if (arrastoRef.current !== null || movelRef.current !== null) encerrar(e.pointerId, true);
    };

    const aoSair = (e: PointerEvent): void => {
      if (arrastoRef.current === null && movelRef.current === null && (pecaRef.current !== null || caixaMovelRef.current !== null)) {
        visualizadorRef.current?.hoverAlcaPeca(e.clientX, e.clientY);
        canvas.style.cursor = '';
      }
    };

    const aoTeclar = (e: KeyboardEvent): void => {
      const v = visualizadorRef.current;
      if (v === null || v === undefined) return;
      const arrM = movelRef.current;
      if (arrM !== null) {
        if (e.key === 'Escape') { e.stopImmediatePropagation(); encerrar(arrM.pid, true); return; }
        if (e.key === 'Enter') {
          e.stopImmediatePropagation(); e.preventDefault();
          const r = arrM.digitado === '' ? { totalMm: arrM.totalMm, variacaoMm: arrM.variacaoMm } : calcularMovelArrasto(arrM, 0, e);
          const finalM = { ...arrM, ...r };
          encerrar(arrM.pid, true);
          gravarMovelArrasto(finalM, tt);
          return;
        }
        let proximo = arrM.digitado;
        if (e.key === 'Backspace') proximo = proximo.slice(0, -1);
        else if (/^[0-9.,+-]$/.test(e.key) && !e.ctrlKey && !e.metaKey) proximo += e.key;
        else return;
        e.stopImmediatePropagation(); e.preventDefault();
        arrM.digitado = proximo;
        const r = calcularMovelArrasto(arrM, arrM.brutoMm, e);
        arrM.totalMm = r.totalMm; arrM.variacaoMm = r.variacaoMm;
        mostrarPreviaMovelArrasto(v, arrM);
        setTexto(rotuloMovelArrasto(arrM, tt));
        return;
      }
      const arr = arrastoRef.current;
      if (arr === null) return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); encerrar(arr.pid, true); return; }
      if (e.key === 'Enter') {
        e.stopImmediatePropagation(); e.preventDefault();
        const r = arr.digitado === '' ? arr.vivo : calcularPecaArrasto(arr, 0, e);
        encerrar(arr.pid, r.variacaoMm === 0);
        if (r.variacaoMm !== 0) gravar(arr, r);
        return;
      }
      let proximo = arr.digitado;
      if (e.key === 'Backspace') proximo = proximo.slice(0, -1);
      else if (/^[0-9.,+-]$/.test(e.key) && !e.ctrlKey && !e.metaKey) proximo += e.key;
      else return;
      e.stopImmediatePropagation(); e.preventDefault();
      arr.digitado = proximo;
      const r = calcularPecaArrasto(arr, arr.brutoMm, e);
      arr.vivo = r;
      mostrarPreviaPecaArrasto(v, arr, r);
      setTexto(rotuloPecaArrasto(arr, pecaRef.current, r, !e.altKey, tt));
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
