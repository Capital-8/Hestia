/**
 * Cálculo fora da thread principal das vistas `plan` e `section` da prancha (`ViewportParts`).
 *
 * Mesmo padrão de `vista3dWorker.ts` e `resolveWorker.ts`:
 * - O worker recebe o projeto uma vez por versão, inicializa o kernel Wasm e calcula uma vista por vez (`plan` antes de `section`).
 * - Cada vista volta empacotada em `ArrayBuffer`s transferíveis (zero cópia) e semeia o `partsCache` na thread principal.
 * - O `buildSheetDrawList` (exportação PDF/DXF/captura) permanece 100% síncrono e inalterado.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { aguardarKernel, iniciarDespachoKernel } from '@hestia/engine';
import { baixarAssetDoWasm } from '@hestia/geom';
import type { Project, Sheet, SheetViewport } from '@hestia/model';
import {
  planPartsOf,
  sectionPartsOf,
  semearViewportParts,
  temViewportPartsCached,
  viewportPartsKey,
  type Lang,
} from '@hestia/render';
import { configDoDespacho } from '../../editor/preferenciasKernel.ts';
import { packViewportParts, unpackViewportParts, type PackedViewportParts } from './sheetPartsPack.ts';

const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

interface PedidoSheetParts {
  id: number;
  versao: number;
  lang: Lang;
  projeto?: Project;
  viewports: SheetViewport[];
  urlWasm?: string;
  kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean };
}

type RespostaSheetParts =
  | { id: number; versao: number; tipo: 'vista'; vpId: string; packed: PackedViewportParts }
  | { id: number; versao: number; tipo: 'fim'; erro: string | null };

function instalarServidorSheetParts(): void {
  const escopo = globalThis as unknown as {
    onmessage: ((ev: MessageEvent<PedidoSheetParts>) => void) | null;
    postMessage(msg: unknown, transfer?: Transferable[]): void;
  };
  let ultimoProjeto: Project | null = null;
  let ultimaVersao = -1;
  let ultimoId = 0;

  const processar = async (pedido: PedidoSheetParts): Promise<void> => {
    if (pedido.id < ultimoId) return;
    try {
      if (pedido.kernelV2?.fatiaA === true || pedido.kernelV2?.fatiaB === true) {
        void iniciarDespachoKernel(
          pedido.kernelV2,
          pedido.urlWasm ? () => baixarAssetDoWasm(pedido.urlWasm!) : undefined,
        );
        await aguardarKernel();
      }
      if (pedido.id < ultimoId) return;
      if (pedido.projeto) {
        ultimoProjeto = pedido.projeto;
        ultimaVersao = pedido.versao;
      } else if (!ultimoProjeto || ultimaVersao !== pedido.versao) {
        escopo.postMessage({ id: pedido.id, versao: pedido.versao, tipo: 'fim', erro: 'projeto-ausente' } satisfies RespostaSheetParts);
        return;
      }

      // Plantas primeiro (resposta rápida), depois cortes/elevações.
      const ordenadas = [...pedido.viewports].sort((a, b) => (a.view.kind === 'plan' ? 0 : 1) - (b.view.kind === 'plan' ? 0 : 1));
      for (const vp of ordenadas) {
        if (pedido.id < ultimoId) return;
        const parts = vp.view.kind === 'plan'
          ? planPartsOf(ultimoProjeto, vp.view.levelId, vp, pedido.lang, vp.view.planId)
          : vp.view.kind === 'section'
            ? sectionPartsOf(ultimoProjeto, vp.view.sectionId, vp, pedido.lang)
            : null;
        if (!parts) continue;
        const { payload, transfer } = packViewportParts(parts);
        escopo.postMessage(
          { id: pedido.id, versao: pedido.versao, tipo: 'vista', vpId: vp.id, packed: payload } satisfies RespostaSheetParts,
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
    const pedido = ev.data;
    if (!pedido) return;
    ultimoId = Math.max(ultimoId, pedido.id);
    void processar(pedido);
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
): { workerAtivo: boolean; revisao: number; pendente: boolean } {
  const [revisao, setRevisao] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const ativoRef = useRef(true);
  useEffect(() => {
    ativoRef.current = true;
    return () => {
      ativoRef.current = false;
    };
  }, []);

  const pendentes = useMemo(() => {
    if (!sheet || typeof Worker === 'undefined' || workerFalhou) return [];
    const out: SheetViewport[] = [];
    for (const vRaw of sheet.viewports) {
      if (vRaw.view.kind !== 'plan' && vRaw.view.kind !== 'section') continue;
      const v = vRaw.estiloDetalhamento === undefined && sheet.estiloDetalhamento !== undefined
        ? { ...vRaw, estiloDetalhamento: sheet.estiloDetalhamento }
        : vRaw;
      if (!temViewportPartsCached(p, v, lang)) out.push(v);
    }
    return out;
  }, [p, sheet, lang, revisao]);

  const chavePedido = useMemo(() => {
    if (!sheet) return '';
    return `${versao}|${sheet.id}|${lang}|${retryTick}|${sheet.viewports
      .filter((v) => v.view.kind === 'plan' || v.view.kind === 'section')
      .map((v) => viewportPartsKey(v, lang))
      .join('||')}`;
  }, [versao, sheet, lang, retryTick]);

  useEffect(() => {
    if (!sheet || typeof Worker === 'undefined' || workerFalhou) return;
    const faltando: SheetViewport[] = [];
    for (const vRaw of sheet.viewports) {
      if (vRaw.view.kind !== 'plan' && vRaw.view.kind !== 'section') continue;
      const v = vRaw.estiloDetalhamento === undefined && sheet.estiloDetalhamento !== undefined
        ? { ...vRaw, estiloDetalhamento: sheet.estiloDetalhamento }
        : vRaw;
      if (!temViewportPartsCached(p, v, lang)) faltando.push(v);
    }
    if (faltando.length === 0) return;
    const w = obterWorker();
    if (!w) return;
    const id = proximoPedidoId++;
    const porId = new Map(faltando.map((v) => [v.id, v]));
    const precisaProjeto = versaoEnviada !== versao || projetoEnviado?.deref() !== p;
    const pedido: PedidoSheetParts = {
      id,
      versao,
      lang,
      ...(precisaProjeto ? { projeto: p } : {}),
      viewports: faltando,
      urlWasm: urlDoWasm(),
      kernelV2: configDoDespacho(),
    };
    if (precisaProjeto) {
      versaoEnviada = versao;
      projetoEnviado = new WeakRef(p);
    }
    let cancelado = false;
    esperaPorId.set(id, (resp) => {
      if (cancelado) return;
      if (resp.tipo === 'vista') {
        const vp = porId.get(resp.vpId);
        if (vp) {
          const parts = unpackViewportParts(resp.packed);
          semearViewportParts(p, vp, lang, parts);
          if (ativoRef.current) setRevisao((r) => r + 1);
        }
        return;
      }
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
    return () => {
      cancelado = true;
      esperaPorId.delete(id);
      agendarEncerramentoOcioso();
    };
  }, [p, versao, lang, chavePedido]);

  const workerAtivo = typeof Worker !== 'undefined' && !workerFalhou;
  return { workerAtivo, revisao, pendente: pendentes.length > 0 };
}
