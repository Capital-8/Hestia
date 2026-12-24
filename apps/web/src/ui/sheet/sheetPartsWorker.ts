/**
 * Cálculo fora da thread principal das vistas `plan` e `section` da prancha (`ViewportParts`).
 *
 * Mesmo padrão de `vista3dWorker.ts` e `resolveWorker.ts`:
 * - O worker recebe o projeto uma vez por versão, inicializa o kernel Wasm e calcula uma vista por vez (`plan` antes de `section`).
 * - Níveis já resolvidos no editor são reaproveitados diretamente via `resolvedPorNivel`.
 * - Cada vista volta empacotada em `ArrayBuffer`s transferíveis (zero cópia) e semeia o `partsCache` na thread principal.
 * - O `buildSheetDrawList` (exportação PDF/DXF/captura) permanece 100% síncrono e inalterado.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { aguardarKernel, iniciarDespachoKernel, type ResolvedLevel, type SectionResult } from '@hestia/engine';
import { baixarAssetDoWasm } from '@hestia/geom';
import { sectionLineOf, type Id, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import {
  assinaturaDoKernelDoDesenho,
  ehFolhaPreventiva,
  planPartsOf,
  sectionPartsOf,
  semearSectionCache,
  semearViewportParts,
  temViewportPartsCached,
  viewportPartsKey,
  type Lang,
  type ViewportParts,
} from '@hestia/render';
import { configDoDespacho } from '../../editor/preferenciasKernel.ts';
import { packViewportParts, unpackViewportParts, type PackedViewportParts } from './sheetPartsPack.ts';

const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

type MensagemSheetParts =
  | { tipo: 'aquecer'; urlWasm?: string; kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean } }
  | {
      tipo?: 'calcular';
      id: number;
      versao: number;
      lang: Lang;
      projeto?: Project;
      viewports: SheetViewport[];
      folhaPreventiva?: boolean;
      resolvedPorNivel?: Record<Id, ResolvedLevel>;
      secoesPorId?: Record<Id, SectionResult>;
      urlWasm?: string;
      kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean };
    };

type RespostaSheetParts =
  | { id: number; versao: number; tipo: 'vista'; vpId: string; kernelSig: string; packed: PackedViewportParts }
  | { id: number; versao: number; tipo: 'fim'; erro: string | null };

/** Calcula uma vista `plan` ou `section` no worker, reaproveitando nível/corte já resolvidos e carimbando o estado do kernel. */
export function calcularViewportNoWorker(
  projeto: Project,
  vp: SheetViewport,
  lang: Lang,
  opcoes: {
    manterPreventivo?: boolean;
    resolvedPorNivel?: Record<Id, ResolvedLevel>;
    secoesPorId?: Record<Id, SectionResult>;
  } = {},
): { parts: ViewportParts; kernelSig: string } | null {
  let parts: ViewportParts | null = null;
  if (vp.view.kind === 'plan') {
    const rn = opcoes.resolvedPorNivel?.[vp.view.levelId];
    parts = planPartsOf(projeto, vp.view.levelId, vp, lang, vp.view.planId, undefined, rn, opcoes.manterPreventivo === true);
  } else if (vp.view.kind === 'section') {
    const secId = vp.view.sectionId;
    const secRes = opcoes.secoesPorId?.[secId];
    const secView = secRes ? projeto.views.find((x) => x.id === secId) : undefined;
    if (secRes && secView) {
      semearSectionCache(projeto, sectionLineOf(projeto, secView), secRes);
    }
    parts = sectionPartsOf(projeto, secId, vp, lang);
  }
  return parts ? { parts, kernelSig: assinaturaDoKernelDoDesenho() } : null;
}

function instalarServidorSheetParts(): void {
  const escopo = globalThis as unknown as {
    onmessage: ((ev: MessageEvent<MensagemSheetParts>) => void) | null;
    postMessage(msg: unknown, transfer?: Transferable[]): void;
  };
  let ultimoProjeto: Project | null = null;
  let ultimaVersao = -1;
  let ultimaVersaoPedido = -1;
  let fila: Promise<void> = Promise.resolve();

  const prepararKernel = async (
    kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean },
    urlWasm: string | undefined,
  ): Promise<void> => {
    if (kernelV2?.fatiaA === true || kernelV2?.fatiaB === true) {
      void iniciarDespachoKernel(
        kernelV2,
        urlWasm ? () => baixarAssetDoWasm(urlWasm) : undefined,
      );
      await aguardarKernel();
    }
  };

  const processar = async (pedido: Extract<MensagemSheetParts, { id: number }>): Promise<void> => {
    if (pedido.versao < ultimaVersaoPedido) {
      escopo.postMessage({ id: pedido.id, versao: pedido.versao, tipo: 'fim', erro: null } satisfies RespostaSheetParts);
      return;
    }
    try {
      if (pedido.projeto) {
        ultimoProjeto = pedido.projeto;
        ultimaVersao = pedido.versao;
      } else if (!ultimoProjeto || ultimaVersao !== pedido.versao) {
        escopo.postMessage({ id: pedido.id, versao: pedido.versao, tipo: 'fim', erro: 'projeto-ausente' } satisfies RespostaSheetParts);
        return;
      }

      // Garante o kernel Wasm pronto no worker antes de desenhar: terreno, massa, guarda-corpo e cortina o leem diretamente.
      await prepararKernel(pedido.kernelV2, pedido.urlWasm);
      if (pedido.versao < ultimaVersaoPedido) {
        escopo.postMessage({ id: pedido.id, versao: pedido.versao, tipo: 'fim', erro: null } satisfies RespostaSheetParts);
        return;
      }
      const manterPreventivo = pedido.folhaPreventiva === true;
      // Plantas primeiro (resposta rápida), depois cortes/elevações.
      const ordenadas = [...pedido.viewports].sort((a, b) => (a.view.kind === 'plan' ? 0 : 1) - (b.view.kind === 'plan' ? 0 : 1));
      for (const vp of ordenadas) {
        if (pedido.versao < ultimaVersaoPedido) break;
        const calculado = calcularViewportNoWorker(ultimoProjeto, vp, pedido.lang, {
          manterPreventivo,
          resolvedPorNivel: pedido.resolvedPorNivel,
          secoesPorId: pedido.secoesPorId,
        });
        if (!calculado) continue;
        const { payload, transfer } = packViewportParts(calculado.parts);
        escopo.postMessage(
          { id: pedido.id, versao: pedido.versao, tipo: 'vista', vpId: vp.id, kernelSig: calculado.kernelSig, packed: payload } satisfies RespostaSheetParts,
          transfer,
        );
      }
      escopo.postMessage({ id: pedido.id, versao: pedido.versao, tipo: 'fim', erro: null } satisfies RespostaSheetParts);
    } catch (e) {
      escopo.postMessage({
        id: pedido.id,
        versao: pedido.versao,
        tipo: 'fim',
        erro: e instanceof Error ? e.message : String(e),
      } satisfies RespostaSheetParts);
    }
  };

  escopo.onmessage = (ev) => {
    const msg = ev.data;
    if (!msg) return;
    if (msg.tipo === 'aquecer') {
      void prepararKernel(msg.kernelV2, msg.urlWasm);
      return;
    }
    if (msg.versao > ultimaVersaoPedido) ultimaVersaoPedido = msg.versao;
    fila = fila.then(() => processar(msg));
  };
}

if (ehEscopoDeWorker()) {
  instalarServidorSheetParts();
}

// ---------------------------------------------------------------------------------------------------------------------
// Cliente singleton na thread principal

let workerCompartilhado: Worker | null = null;
let workerFalhou = false;
let versaoEnviada = -1;
let projetoEnviado: WeakRef<Project> | null = null;
let proximoPedidoId = 1;
const esperaPorId = new Map<number, (resp: RespostaSheetParts) => void>();
const TEMPO_OCIOSO_WORKER_MS = 15_000;
let timerOcioso: ReturnType<typeof setTimeout> | null = null;

function cancelarTimerOcioso(): void {
  if (timerOcioso !== null) {
    clearTimeout(timerOcioso);
    timerOcioso = null;
  }
}

function agendarEncerramentoOcioso(): void {
  cancelarTimerOcioso();
  if (esperaPorId.size > 0 || !workerCompartilhado) return;
  timerOcioso = setTimeout(() => {
    timerOcioso = null;
    if (esperaPorId.size === 0) encerrarSheetPartsWorker();
  }, TEMPO_OCIOSO_WORKER_MS);
}

function urlDoWasm(): string | undefined {
  try {
    return new URL('geom_wasm.wasm', location.href).href;
  } catch {
    return undefined;
  }
}

function obterWorker(): Worker | null {
  if (workerFalhou || typeof Worker === 'undefined') return null;
  if (workerCompartilhado) return workerCompartilhado;
  try {
    const w = new Worker(new URL('./sheetPartsWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<RespostaSheetParts>) => {
      const resp = ev.data;
      if (!resp) return;
      const fn = esperaPorId.get(resp.id);
      if (resp.tipo === 'fim') esperaPorId.delete(resp.id);
      if (fn) fn(resp);
      if (resp.tipo === 'fim') agendarEncerramentoOcioso();
    };
    w.onerror = () => {
      workerFalhou = true;
      encerrarSheetPartsWorker();
    };
    workerCompartilhado = w;
    versaoEnviada = -1;
    projetoEnviado = null;
    return w;
  } catch {
    workerFalhou = true;
    return null;
  }
}

/** Pré-aquece o worker e o kernel Wasm (sem clonar o projeto), garantindo terreno/massa/guarda-corpo/cortina prontos. */
export function aquecerSheetPartsWorker(): void {
  const w = obterWorker();
  if (!w) return;
  cancelarTimerOcioso();
  w.postMessage({ tipo: 'aquecer', urlWasm: urlDoWasm(), kernelV2: configDoDespacho() } satisfies MensagemSheetParts);
}

export function encerrarSheetPartsWorker(): void {
  cancelarTimerOcioso();
  if (workerCompartilhado) {
    try {
      workerCompartilhado.terminate();
    } catch {
      // ignora
    }
    workerCompartilhado = null;
  }
  esperaPorId.clear();
  versaoEnviada = -1;
  projetoEnviado = null;
}

/**
 * Hook para `SheetStage`: calcula vistas `plan` e `section` não cacheadas fora da thread principal,
 * semeando o `partsCache` à medida que cada vista chega empacotada (zero cópia).
 */
export function useSheetPartsAsync(
  p: Project,
  versao: number,
  sheet: Sheet | null,
  lang: Lang,
  obterNivelResolvido?: (levelId: Id) => ResolvedLevel | null,
  obterSecaoPronta?: (sectionId: Id) => SectionResult | null,
  sectionTick = 0,
): { workerAtivo: boolean; revisao: number; pendente: boolean } {
  const [revisao, setRevisao] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const ativoRef = useRef(true);
  const emVooRef = useRef<Set<string>>(new Set());
  const contextoRef = useRef<{ versao: number; projeto: Project | null }>({ versao: -1, projeto: null });
  useEffect(() => {
    ativoRef.current = true;
    return () => {
      ativoRef.current = false;
    };
  }, []);

  if (contextoRef.current.versao !== versao || contextoRef.current.projeto !== p) {
    contextoRef.current = { versao, projeto: p };
    emVooRef.current.clear();
  }

  const manterPreventivo = useMemo(() => (sheet ? ehFolhaPreventiva(sheet) : false), [sheet]);

  const pendentes = useMemo(() => {
    if (revisao < 0 || !sheet || typeof Worker === 'undefined' || workerFalhou) return [];
    const out: SheetViewport[] = [];
    for (const vRaw of sheet.viewports) {
      if (vRaw.view.kind !== 'plan' && vRaw.view.kind !== 'section') continue;
      const v = vRaw.estiloDetalhamento === undefined && sheet.estiloDetalhamento !== undefined
        ? { ...vRaw, estiloDetalhamento: sheet.estiloDetalhamento }
        : vRaw;
      if (!temViewportPartsCached(p, v, lang, undefined, manterPreventivo)) out.push(v);
    }
    return out;
  }, [p, sheet, lang, manterPreventivo, revisao]);

  const chavePedido = useMemo(() => {
    if (!sheet) return '';
    return `${versao}|${sheet.id}|${lang}|${manterPreventivo ? 1 : 0}|${retryTick}|${sectionTick}|${sheet.viewports
      .filter((v) => v.view.kind === 'plan' || v.view.kind === 'section')
      .map((v) => viewportPartsKey(v, lang))
      .join('||')}`;
  }, [versao, sheet, lang, manterPreventivo, retryTick, sectionTick]);

  useEffect(() => {
    if (!chavePedido || !sheet || typeof Worker === 'undefined' || workerFalhou) return;
    const faltando: SheetViewport[] = [];
    const chavesLote = new Map<string, string>();
    const secoesPorId: Record<Id, SectionResult> = {};
    let temSecao = false;
    for (const vRaw of sheet.viewports) {
      if (vRaw.view.kind !== 'plan' && vRaw.view.kind !== 'section') continue;
      const v = vRaw.estiloDetalhamento === undefined && sheet.estiloDetalhamento !== undefined
        ? { ...vRaw, estiloDetalhamento: sheet.estiloDetalhamento }
        : vRaw;
      if (temViewportPartsCached(p, v, lang, undefined, manterPreventivo)) continue;
      const chaveVp = `${versao}|${manterPreventivo ? 1 : 0}|${viewportPartsKey(v, lang)}`;
      if (emVooRef.current.has(chaveVp)) continue;
      if (v.view.kind === 'section' && obterSecaoPronta) {
        const sec = obterSecaoPronta(v.view.sectionId);
        if (!sec) continue;
        secoesPorId[v.view.sectionId] = sec;
        temSecao = true;
      }
      faltando.push(v);
      chavesLote.set(v.id, chaveVp);
    }
    if (faltando.length === 0) return;
    const w = obterWorker();
    if (!w) return;
    const id = proximoPedidoId++;
    const porId = new Map(faltando.map((v) => [v.id, v]));
    const precisaProjeto = versaoEnviada !== versao || projetoEnviado?.deref() !== p;
    const resolvedPorNivel: Record<Id, ResolvedLevel> = {};
    let temResolvido = false;
    if (obterNivelResolvido) {
      for (const v of faltando) {
        if (v.view.kind === 'plan') {
          const rn = obterNivelResolvido(v.view.levelId);
          if (rn) {
            resolvedPorNivel[v.view.levelId] = rn;
            temResolvido = true;
          }
        }
      }
    }
    for (const chaveVp of chavesLote.values()) emVooRef.current.add(chaveVp);
    const pedido: MensagemSheetParts = {
      tipo: 'calcular',
      id,
      versao,
      lang,
      folhaPreventiva: manterPreventivo,
      ...(precisaProjeto ? { projeto: p } : {}),
      ...(temResolvido ? { resolvedPorNivel } : {}),
      ...(temSecao ? { secoesPorId } : {}),
      viewports: faltando,
      urlWasm: urlDoWasm(),
      kernelV2: configDoDespacho(),
    };
    if (precisaProjeto) {
      versaoEnviada = versao;
      projetoEnviado = new WeakRef(p);
    }
    esperaPorId.set(id, (resp) => {
      if (resp.tipo === 'vista') {
        const chaveVp = chavesLote.get(resp.vpId);
        if (chaveVp) emVooRef.current.delete(chaveVp);
        if (contextoRef.current.versao !== resp.versao || contextoRef.current.projeto !== p) return;
        const vp = porId.get(resp.vpId);
        if (vp) {
          const parts = unpackViewportParts(resp.packed);
          const semeou = semearViewportParts(p, vp, lang, parts, undefined, manterPreventivo, resp.kernelSig);
          if (!semeou) workerFalhou = true;
          if (ativoRef.current) setRevisao((r) => r + 1);
        }
        return;
      }
      for (const chaveVp of chavesLote.values()) emVooRef.current.delete(chaveVp);
      if (contextoRef.current.versao !== resp.versao || contextoRef.current.projeto !== p) return;
      if (resp.erro === 'projeto-ausente') {
        versaoEnviada = -1;
        projetoEnviado = null;
        if (ativoRef.current) setRetryTick((r) => r + 1);
      } else if (resp.erro !== null) {
        workerFalhou = true;
        if (ativoRef.current) setRevisao((r) => r + 1);
      }
    });
    cancelarTimerOcioso();
    w.postMessage(pedido);
  }, [p, versao, sheet, lang, manterPreventivo, chavePedido, obterNivelResolvido, obterSecaoPronta]);

  const workerAtivo = typeof Worker !== 'undefined' && !workerFalhou;
  return { workerAtivo, revisao, pendente: pendentes.length > 0 };
}
