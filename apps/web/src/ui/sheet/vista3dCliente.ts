/**
 * Lado da thread principal da vista 3D vetorial: um worker compartilhado, o que já foi enviado a ele e o cache de partes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ResolvedLevel } from '@hestia/engine';
import type { Id, Project, SheetViewport } from '@hestia/model';
import {
  assinaturaCenaVista3d,
  emPranchaDeInstalacoes,
  estimarBytesViewportParts,
  guardarPartesVista3dCache,
  projetoDaVista3d,
  type ViewportParts,
} from '@hestia/render';
import { configDoDespacho } from '../../editor/preferenciasKernel.ts';
import { partesDoItemVista3d } from './vista3dItem.ts';
import { chaveViewport3d, type MensagemVista3d, type RespostaVista3d } from './vista3dTipos.ts';

let workerCompartilhado: Worker | null = null;
let workerFalhou = false;
let sigEnviada = '';
let versaoEnviada = -1;
let projetoEnviado: WeakRef<Project> | null = null;
const ultimosResolvidosEnviados = new Map<Id, WeakRef<ResolvedLevel>>();
let proximoPedidoId = 1;
let geracaoAtual = 0;
const esperaPorId = new Map<number, (resp: RespostaVista3d) => void>();
const cachePartes = new Map<string, { partes: ViewportParts; bytes: number }>();
let bytesCachePartes = 0;
const TETO_CACHE_PARTES = 16;
const TETO_CACHE_PARTES_BYTES = 32 * 1024 * 1024;
const TEMPO_OCIOSO_WORKER_MS = 45_000;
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
    if (esperaPorId.size === 0) encerrarVista3dWorker();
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
    const w = new Worker(new URL('./vista3dWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<RespostaVista3d>) => {
      const resp = ev.data;
      if (!resp) return;
      const fn = esperaPorId.get(resp.id);
      esperaPorId.delete(resp.id);
      if (fn) fn(resp);
      agendarEncerramentoOcioso();
    };
    w.onerror = () => {
      workerFalhou = true;
      encerrarVista3dWorker();
    };
    workerCompartilhado = w;
    versaoEnviada = -1;
    projetoEnviado = null;
    ultimosResolvidosEnviados.clear();
    return w;
  } catch {
    workerFalhou = true;
    return null;
  }
}

/** Pré-aquece o worker (carrega e compila os módulos Wasm sem clonar o projeto). */
export function aquecerVista3dWorker(): void {
  const w = obterWorker();
  if (!w) return;
  cancelarTimerOcioso();
  w.postMessage({ tipo: 'aquecer', urlWasm: urlDoWasm(), kernelV2: configDoDespacho() } satisfies MensagemVista3d);
}

function encerrar(): void {
  try {
    workerCompartilhado?.terminate();
  } catch {
    /* ignora */
  }
  workerCompartilhado = null;
}

/** Encerra o worker de vista 3D e libera a memória do cache (ao trocar/fechar projeto ou poupar RAM). */
export function encerrarVista3dWorker(): void {
  geracaoAtual++;
  cancelarTimerOcioso();
  if (workerCompartilhado) encerrar();
  esperaPorId.clear();
  versaoEnviada = -1;
  sigEnviada = '';
  projetoEnviado = null;
  ultimosResolvidosEnviados.clear();
}

export function limparCacheVista3dWorker(): void {
  geracaoAtual++;
  cachePartes.clear();
  bytesCachePartes = 0;
}

function guardarNoCache(chave: string, partes: ViewportParts): void {
  const prev = cachePartes.get(chave);
  if (prev) {
    bytesCachePartes -= prev.bytes;
    cachePartes.delete(chave);
  }
  const bytes = estimarBytesViewportParts(partes);
  cachePartes.set(chave, { partes, bytes });
  bytesCachePartes += bytes;
  while (cachePartes.size > TETO_CACHE_PARTES || (cachePartes.size > 1 && bytesCachePartes > TETO_CACHE_PARTES_BYTES)) {
    const primeira = cachePartes.keys().next().value;
    if (primeira === undefined) break;
    const rem = cachePartes.get(primeira);
    if (rem) bytesCachePartes -= rem.bytes;
    cachePartes.delete(primeira);
  }
}

/**
 * Hook para `SheetStage`: resolve vistas 3D da prancha fora da thread principal.
 * Devolve `resolverVista3d` (síncrono, lê o cache ou retorna `null` enquanto calcula) e `pendente`.
 */
export function useVista3dAsync(
  p: Project,
  versao: number,
  viewports: readonly SheetViewport[],
  obterNivelResolvido?: (levelId: Id) => ResolvedLevel | null,
): { resolverVista3d: ((vp: SheetViewport) => ViewportParts | null) | undefined; pendente: boolean } {
  const [revisao, setRevisao] = useState(0);
  const viewports3d = useMemo(() => viewports.filter((v) => v.view.kind === '3d'), [viewports]);
  const chaveDaViewport = useCallback((vp: SheetViewport) => `${assinaturaCenaVista3d(p, emPranchaDeInstalacoes(p, vp.id))}|${chaveViewport3d(vp)}`, [p]);
  const sigPrincipal = useMemo(() => (viewports3d[0] ? assinaturaCenaVista3d(p, emPranchaDeInstalacoes(p, viewports3d[0].id)) : ''), [p, viewports3d]);
  const chaveLista = useMemo(() => viewports3d.map((v) => chaveDaViewport(v)).join('||'), [viewports3d, chaveDaViewport]);
  const ativoRef = useRef(true);
  useEffect(() => {
    ativoRef.current = true;
    return () => {
      ativoRef.current = false;
    };
  }, []);
  const faltando = useMemo(
    () => (revisao < 0 || typeof Worker === 'undefined' || workerFalhou ? [] : viewports3d.filter((v) => !cachePartes.has(chaveDaViewport(v)))),
    [viewports3d, revisao, chaveDaViewport],
  );

  useEffect(() => {
    if (faltando.length === 0) return;
    const w = obterWorker();
    if (!w) return;
    const id = proximoPedidoId++;
    const prevProj = projetoEnviado?.deref() ?? null;
    const precisaProjeto = (sigPrincipal !== '' ? sigEnviada !== sigPrincipal : versaoEnviada !== versao) || prevProj !== p;
    // Sem o projeto anterior (primeiro envio, ou já coletado) o worker esquece os níveis resolvidos que tinha.
    const resetResolvidos = precisaProjeto && !prevProj;
    const resolvedPorNivel: Record<Id, ResolvedLevel> = {};
    const limparResolvidos: Id[] = [];
    let temResolvido = false;
    if (precisaProjeto) {
      // A presença no mapa diz o que o worker guarda; o `deref` pode já ter sido coletado aqui e continuar em uso lá.
      const noWorker = new Set(resetResolvidos ? [] : ultimosResolvidosEnviados.keys());
      for (const l of p.levels) {
        const rn = obterNivelResolvido?.(l.id) ?? null;
        if (!rn) continue;
        const jaTem = !resetResolvidos && ultimosResolvidosEnviados.get(l.id)?.deref() === rn;
        noWorker.delete(l.id);
        if (!jaTem) {
          resolvedPorNivel[l.id] = rn;
          temResolvido = true;
        }
      }
      // Sobraram os níveis sem resolução pronta agora e os que saíram do projeto.
      limparResolvidos.push(...noWorker);
    }
    const pedido: MensagemVista3d = {
      tipo: 'calcular',
      id,
      versao,
      sig3d: sigPrincipal,
      ...(precisaProjeto ? { projeto: p } : {}),
      ...(resetResolvidos ? { resetResolvidos: true } : {}),
      ...(limparResolvidos.length > 0 ? { limparResolvidos } : {}),
      ...(temResolvido ? { resolvedPorNivel } : {}),
      viewports: faltando,
      urlWasm: urlDoWasm(),
      kernelV2: configDoDespacho(),
    };
    let cancelado = false;
    const geracaoPedido = geracaoAtual;
    const aoResponder = (resp: RespostaVista3d): void => {
      if (geracaoPedido !== geracaoAtual || cancelado) return;
      if (resp.erro === 'projeto-ausente') {
        versaoEnviada = -1;
        sigEnviada = '';
        projetoEnviado = null;
        ultimosResolvidosEnviados.clear();
        if (ativoRef.current) setRevisao((r) => r + 1);
        return;
      }
      if (resp.erro === null) {
        for (const it of resp.itens) {
          const vp = faltando.find((v) => v.id === it.viewportId);
          if (!vp) continue;
          const finais = partesDoItemVista3d(it, vp);
          guardarNoCache(`${it.sig3d}|${it.chave}`, finais);
          // O cache do caminho síncrono (PDF/DXF) é chaveado pelo projeto já recortado para a vista.
          guardarPartesVista3dCache(`${assinaturaCenaVista3d(projetoDaVista3d(p, vp), emPranchaDeInstalacoes(p, vp.id))}|${it.chave}`, finais);
        }
        if (ativoRef.current) setRevisao((r) => r + 1);
      }
    };
    cancelarTimerOcioso();
    if (precisaProjeto) {
      versaoEnviada = versao;
      sigEnviada = sigPrincipal;
      projetoEnviado = new WeakRef(p);
      if (resetResolvidos) ultimosResolvidosEnviados.clear();
      for (const lId of limparResolvidos) ultimosResolvidosEnviados.delete(lId);
      for (const [lId, rn] of Object.entries(resolvedPorNivel)) ultimosResolvidosEnviados.set(lId, new WeakRef(rn));
    }
    esperaPorId.set(id, aoResponder);
    w.postMessage(pedido);
    return () => {
      cancelado = true;
      esperaPorId.delete(id);
      agendarEncerramentoOcioso();
    };
  }, [p, versao, sigPrincipal, chaveLista, faltando, obterNivelResolvido]);

  const resolverVista3d = useCallback(
    (vp: SheetViewport) => (revisao < 0 ? null : cachePartes.get(chaveDaViewport(vp))?.partes ?? null),
    [revisao, chaveDaViewport],
  );

  // Se não há Worker (ex.: testes/SSR) ou falhou, volta para o caminho síncrono original.
  if (typeof Worker === 'undefined' || workerFalhou) {
    return { resolverVista3d: undefined, pendente: false };
  }

  return {
    resolverVista3d,
    pendente: faltando.length > 0,
  };
}
