import type { PecaResolvida } from '@hestia/engine';
import {
  definirValorParametro,
  type AlcaResolvida,
  type Familia,
  type VaoResolvido,
} from '@hestia/model';
import {
  alvosDeAlcaDoMovel,
  lerIdDaAlca,
  type CaixaMovel,
  type IdAlcaPeca,
  type VisualizadorFamilia,
} from '@hestia/render';
import type { RefObject } from 'react';
import type { Dict } from '../../editor/i18n.ts';
import { EIXO_MUNDO, projetarNoEixoM } from './aninhadoArrasto.ts';
import { pontoNoMelhorPlanoDoEixo } from '../viewport/planoEixo.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia } from './familiaStore.ts';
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
  limiteTotalDaFace,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import { contextoDaDivisao, gravarEspacoDaDivisao, gravarFaceDaPeca } from './pecaArrastoGravar.ts';
import {
  calcularPecaArrasto,
  mostrarPreviaPecaArrasto,
  rotuloPecaArrasto,
  type ArrastoPecaState,
  type Ponto3,
  type ResultadoVivoPeca,
} from './pecaArrastoPrevia.ts';

/*
 * Eventos de ponteiro do arrasto 3D (peças, caixa do móvel e alças dos parâmetros do gerador). Fica fora do hook
 * `usePecaArrasto` só para manter cada arquivo abaixo do limite de linhas; o comportamento é o mesmo.
 */

export interface ArrastoFamilia {
  pid: number;
  id: string;
  parametro: string;
  nome: string;
  centro: Ponto3;
  p0: Ponto3;
  eixo: 0 | 1 | 2;
  valor0: number;
  valor: number;
  ganho: number;
  sentido: 1 | -1;
  passo: number;
  brutoM: number;
}

export const arredonda1 = (v: number): number => Math.round(v * 10) / 10;

/** Faixa e escala de uma alça de parâmetro numérica do gerador. */
export interface FaixaArrastoFamilia {
  valor0: number;
  ganho: number;
  sentido: 1 | -1;
  passo: number;
  min?: number;
  max?: number;
}

/**
 * Valor do parâmetro depois de arrastar `brutoM` metros no eixo da alça (0.2.9): soma ao valor inicial com o ganho e o
 * sentido, limita à faixa do parâmetro e arredonda ao passo. Puro, para o arrasto e os testes.
 */
export function valorDoArrastoFamilia(f: FaixaArrastoFamilia, brutoM: number): number {
  const bruto = f.valor0 + brutoM * f.ganho * f.sentido;
  const limitado = Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, bruto));
  const passo = Number.isFinite(f.passo) && f.passo > 0 ? f.passo : 1;
  return Math.round(limitado / passo) * passo;
}

export interface ContextoEventosArrasto {
  visualizadorRef: RefObject<VisualizadorFamilia | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  tRef: RefObject<(k: keyof Dict, a?: Record<string, string | number>) => string>;
  familiaRef: RefObject<Familia>;
  alcasFamiliaRef: RefObject<AlcaResolvida[]>;
  pecasRef: RefObject<readonly PecaResolvida[]>;
  vaosRef: RefObject<readonly VaoResolvido[]>;
  pecaRef: RefObject<PecaResolvida | null>;
  caixaMovelRef: RefObject<CaixaMovel | null>;
  arrastoRef: RefObject<ArrastoPecaState | null>;
  movelRef: RefObject<ArrastoMovel | null>;
  arrastoFamiliaRef: RefObject<ArrastoFamilia | null>;
  setTexto: (texto: string | null) => void;
  setTravado: (travado: boolean) => void;
  setUltimaSel: (u: { pecaId: string; eixo: EixoPeca3; face: FaceDoArrasto; mover: boolean } | null) => void;
}

function instalar(ctx: ContextoEventosArrasto): () => void {
  const {
    visualizadorRef, canvasRef, tRef, familiaRef, alcasFamiliaRef, pecasRef, vaosRef, pecaRef, caixaMovelRef,
    arrastoRef, movelRef, arrastoFamiliaRef, setTexto, setTravado, setUltimaSel,
  } = ctx;
  const canvas = canvasRef.current;
  if (canvas === null || canvas === undefined) return () => {};
  const tt = (k: keyof Dict, a?: Record<string, string | number>): string => tRef.current(k, a);
  const pontoDoAlvo = (v: VisualizadorFamilia, x: number, y: number, centro: Ponto3, eixo: EixoPeca3): Ponto3 | null =>
    pontoNoMelhorPlanoDoEixo(v.camera(), v.ndcDoPonteiro(x, y), centro, EIXO_MUNDO[eixo]);

  const encerrar = (pid: number | null, desfazerPrevia: boolean): void => {
    arrastoRef.current = null;
    movelRef.current = null;
    arrastoFamiliaRef.current = null;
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
      } else if (desfazerPrevia && alcasFamiliaRef.current.length > 0) {
        v.definirAlcasFamilia(alcasFamiliaRef.current.map((a) => ({ id: a.id, posicao: a.posicao, eixo: a.eixo, sentido: a.sentido })));
      } else if (desfazerPrevia && caixaMovelRef.current !== null) {
        v.definirAlcasPeca(alvosDeAlcaDoMovel(caixaMovelRef.current));
      }
    }
    canvas.style.cursor = '';
    setTexto(null);
    setTravado(false);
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
    if (p === null) {
      const idFam = v.pickAlcaFamilia(e.clientX, e.clientY);
      const alca = idFam === null ? undefined : alcasFamiliaRef.current.find((a) => a.id === idFam);
      if (alca !== undefined) {
        e.stopImmediatePropagation();
        const centro: Ponto3 = { x: alca.posicao[0], y: alca.posicao[1], z: alca.posicao[2] };
        const p0 = pontoDoAlvo(v, e.clientX, e.clientY, centro, alca.eixo);
        if (p0 === null) return;
        arrastoFamiliaRef.current = {
          pid: e.pointerId, id: alca.id, parametro: alca.parametro,
          nome: familiaRef.current.parametros.find((q) => q.id === alca.parametro)?.nome ?? alca.parametro,
          centro, p0, eixo: alca.eixo, valor0: alca.valor, valor: alca.valor,
          ganho: alca.ganho, sentido: alca.sentido, passo: alca.passo, brutoM: 0,
        };
        v.bloquearOrbita(true);
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
        setTexto(tt('fam_ger_alca', { nome: arrastoFamiliaRef.current.nome, valor: arredonda1(alca.valor) }));
        return;
      }
    }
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
    const limiteTotalMm = mover ? undefined : limiteTotalDaFace(pecasRef.current, p.id, eixo, face);
    arrastoRef.current = {
      pecaId: p.id, indice: pecasRef.current.indexOf(p), eixo, face, mover, pid: e.pointerId, centro: origem, p0,
      extensaoMm: faixa.extensaoMm, faceMm: face === 'max' ? faixa.maxMm : faixa.minMm, box,
      moverEixo: mover ? eixo : null, alvos: alvosDeSnap(pecasRef.current, vaosRef.current, eixo, p.id), ctx,
      ...(limiteTotalMm === undefined ? {} : { limiteTotalMm }),
      digitado: '', brutoMm: 0,
      vivo: { valorMm: 0, totalMm: mover ? (ctx?.espacoMm ?? 0) : faixa.extensaoMm, variacaoMm: 0, alvo: null, faceDoAlvo: null },
    };
    setTravado(false);
    v.bloquearOrbita(true);
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
    setTexto(rotuloPecaArrasto(arrastoRef.current, p, arrastoRef.current.vivo, true, tt));
  };

  const aoMover = (e: PointerEvent): void => {
    const v = visualizadorRef.current;
    if (v === null || v === undefined) return;
    const arrF = arrastoFamiliaRef.current;
    if (arrF !== null) {
      const pt = pontoDoAlvo(v, e.clientX, e.clientY, arrF.centro, arrF.eixo);
      if (pt === null) return;
      const bruto = projetarNoEixoM(arrF.p0, pt, EIXO_MUNDO[arrF.eixo]);
      arrF.brutoM = bruto;
      const param = familiaRef.current.parametros.find((q) => q.id === arrF.parametro);
      arrF.valor = valorDoArrastoFamilia({
        valor0: arrF.valor0,
        ganho: arrF.ganho,
        sentido: arrF.sentido,
        passo: arrF.passo,
        ...(param?.min === undefined ? {} : { min: param.min }),
        ...(param?.max === undefined ? {} : { max: param.max }),
      }, bruto);
      setTexto(tt('fam_ger_alca', { nome: arrF.nome, valor: arredonda1(arrF.valor) }));
      return;
    }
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
      if (e.buttons === 0) {
        const fam = alcasFamiliaRef.current.length > 0 ? v.hoverAlcaFamilia(e.clientX, e.clientY) : null;
        if (fam !== null) { canvas.style.cursor = 'grab'; return; }
        if (pecaRef.current !== null || caixaMovelRef.current !== null) {
          canvas.style.cursor = v.hoverAlcaPeca(e.clientX, e.clientY) === null ? '' : 'grab';
        }
      }
      return;
    }
    const p = pontoDoAlvo(v, e.clientX, e.clientY, arr.centro, arr.eixo);
    if (p === null) return;
    const bruto = projetarNoEixoM(arr.p0, p, EIXO_MUNDO[arr.eixo]) * 1000;
    arr.brutoMm = bruto;
    const r = calcularPecaArrasto(arr, bruto, e);
    arr.vivo = r;
    setTravado(r.travado === true);
    mostrarPreviaPecaArrasto(v, arr, r);
    setTexto(rotuloPecaArrasto(arr, pecaRef.current, r, !e.altKey, tt));
  };

  const aoSoltar = (e: PointerEvent): void => {
    const arrF = arrastoFamiliaRef.current;
    if (arrF !== null) {
      e.stopImmediatePropagation();
      const final = { ...arrF };
      encerrar(final.pid, true);
      if (Math.abs(final.valor - final.valor0) > 1e-9) {
        const rotulo = tt('fam_ger_alca', { nome: final.nome, valor: arredonda1(final.valor) });
        const erro = useFamilia.getState().executar(rotulo, (f) => definirValorParametro(f, final.parametro, final.valor));
        if (erro === null) useAvisoDesfazer.getState().mostrar(rotulo, () => useFamilia.getState().desfazer());
      }
      return;
    }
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
    if (arrastoRef.current !== null || movelRef.current !== null || arrastoFamiliaRef.current !== null) encerrar(e.pointerId, true);
  };

  const aoSair = (e: PointerEvent): void => {
    if (arrastoRef.current === null && movelRef.current === null && arrastoFamiliaRef.current === null && (pecaRef.current !== null || caixaMovelRef.current !== null || alcasFamiliaRef.current.length > 0)) {
      visualizadorRef.current?.hoverAlcaPeca(e.clientX, e.clientY);
      visualizadorRef.current?.hoverAlcaFamilia(e.clientX, e.clientY);
      canvas.style.cursor = '';
    }
  };

  const aoTeclar = (e: KeyboardEvent): void => {
    const v = visualizadorRef.current;
    if (v === null || v === undefined) return;
    const arrF = arrastoFamiliaRef.current;
    if (arrF !== null) {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); encerrar(arrF.pid, true); return; }
      if (e.key === 'Enter') {
        e.stopImmediatePropagation(); e.preventDefault();
        const final = { ...arrF };
        encerrar(final.pid, true);
        const rotulo = tt('fam_ger_alca', { nome: final.nome, valor: arredonda1(final.valor) });
        const erro = useFamilia.getState().executar(rotulo, (f) => definirValorParametro(f, final.parametro, final.valor));
        if (erro === null) useAvisoDesfazer.getState().mostrar(rotulo, () => useFamilia.getState().desfazer());
        return;
      }
      return;
    }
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
    setTravado(r.travado === true);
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
}

export function instalarEventosArrasto(ctx: ContextoEventosArrasto): () => void {
  return instalar(ctx);
}
