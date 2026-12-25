/**
 * Linhas ocultas da vista 3D vetorial fora da thread principal (padrão `resolveWorker.ts` / `cenaWorker.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aguardarKernel, iniciarDespachoKernel, type ResolvedLevel } from '@hestia/engine';
import { baixarAssetDoWasm, garantirVista3dWasmUrl, vista3dPartesWasmDisponivel, vista3dWasmCarregado } from '@hestia/geom';
import type { Id, Project, SheetViewport } from '@hestia/model';
import {
  acrescentarRedes,
  assinaturaCenaVista3d,
  caixasAlteradasVista3d,
  construirVetoresVista3d,
  estimarBytesViewportParts,
  MotorPartesVista3d,
  redesDaCenaVista3d,
  type RedeNoPapel,
  emPranchaDeInstalacoes,
  guardarPartesVista3dCache,
  liberarCenaVetorial,
  prepararCenaVetorial,
  segmentosDeCenaVista3d,
  segmentosParaParts,
  type CenaVetorial,
  type ViewportParts,
} from '@hestia/render';
import * as THREE from 'three';
import { configDoDespacho } from '../../editor/preferenciasKernel.ts';

const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

interface DiagVista3d {
  recvMs: number; wasmMs: number; atualizarMs: number; hlrMs: number; postMs: number; caixasLen: number;
  stats: { partes: number; partesReap: number; arestasReap: number; arestasRecalc: number } | null;
}

interface MensagemCalcular {
  tipo?: 'calcular'; id: number; versao: number; sig3d?: string; projeto?: Project;
  caixasAlteradas?: Float32Array | null; resetResolvidos?: boolean; limparResolvidos?: Id[];
  viewports: SheetViewport[]; resolvedPorNivel?: Record<Id, ResolvedLevel>;
  urlWasm?: string; kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean };
}
type MensagemVista3d =
  | { tipo: 'aquecer'; urlWasm?: string; kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean } }
  | MensagemCalcular;

interface ItemRespostaVista3d { viewportId: string; chave: string; sig3d: string; segs: Float32Array; redes: RedeNoPapel[]; }
interface RespostaVista3d { id: number; versao: number; itens: ItemRespostaVista3d[]; erro: string | null; diag?: DiagVista3d; }

function chaveViewport3d(vp: SheetViewport): string {
  return JSON.stringify([vp.id, vp.view, vp.at.x, vp.at.y, vp.size.w, vp.size.h, vp.scale]);
}

function instalarServidorVista3d(): void {
  const escopo = globalThis as unknown as {
    onmessage: ((ev: MessageEvent<MensagemVista3d>) => void) | null;
    postMessage(msg: unknown, transfer?: Transferable[]): void;
  };
  let ultimoProjeto: Project | null = null;
  let ultimaVersao = -1;
  let ultimaSig3d = '';
  let cenaAtual: CenaVetorial | null = null;
  let cenaIsometrica = false;
  let cenaSig3d = '';
  const resolvidosCache = new Map<Id, ResolvedLevel>();
  const motorPartes = new MotorPartesVista3d();
  const relogio = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const round1 = (v: number): number => Math.round(v * 10) / 10;
  /** Cena da vista pedida: reaproveita se a assinatura 3D e o modo isométrico forem iguais. */
  const cenaPara = (projeto: Project, isometrico: boolean, sig3d: string, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): CenaVetorial | null => {
    if (cenaAtual && cenaIsometrica === isometrico && cenaSig3d === sig3d) return cenaAtual;
    if (cenaAtual) liberarCenaVetorial(cenaAtual);
    const vetores = construirVetoresVista3d(projeto, isometrico, resolvidos) ?? {
      trianglePositions: new Float32Array(0),
      triangleIndices: new Uint32Array(0),
      edges: new Float32Array(0),
      box: new THREE.Box3(),
    };
    cenaAtual = prepararCenaVetorial(vetores);
    cenaIsometrica = isometrico;
    cenaSig3d = sig3d;
    return cenaAtual;
  };
  let ultimoId = 0;

  const prepararWasm = async (
    kernelV2: { fatiaA: boolean; fatiaB: boolean; sombra: boolean },
    urlWasm: string | undefined,
  ): Promise<void> => {
    if (kernelV2?.fatiaA === true || kernelV2?.fatiaB === true) {
      void iniciarDespachoKernel(kernelV2, urlWasm ? () => baixarAssetDoWasm(urlWasm) : undefined);
      await aguardarKernel();
    }
    if (!vista3dWasmCarregado() && urlWasm) {
      await garantirVista3dWasmUrl(urlWasm);
    }
  };

  let pendenteCaixas: Float32Array | null | undefined = undefined;
  const ingerirPedido = (pedido: MensagemCalcular): void => {
    if (pedido.projeto) {
      ultimoProjeto = pedido.projeto;
      ultimaVersao = pedido.versao;
      ultimaSig3d = pedido.sig3d ?? '';
    }
    if (pedido.resetResolvidos) resolvidosCache.clear();
    if (pedido.limparResolvidos) for (const id of pedido.limparResolvidos) resolvidosCache.delete(id);
    if (pedido.resolvedPorNivel) for (const [id, rn] of Object.entries(pedido.resolvedPorNivel)) resolvidosCache.set(id, rn);
    if (pedido.caixasAlteradas === null) pendenteCaixas = null;
    else if (pedido.caixasAlteradas && pendenteCaixas !== null) {
      pendenteCaixas = pendenteCaixas ? Float32Array.of(...pendenteCaixas, ...pedido.caixasAlteradas) : pedido.caixasAlteradas;
    }
  };

  const processar = async (pedido: Extract<MensagemVista3d, { id: number }>): Promise<void> => {
    if (pedido.id < ultimoId) return;
    const tIni = relogio();
    try {
      await prepararWasm(pedido.kernelV2, pedido.urlWasm);
      const tWasm = relogio();
      if (pedido.id < ultimoId) return;
      if (!ultimoProjeto || (!pedido.projeto && (pedido.sig3d ? ultimaSig3d !== pedido.sig3d : ultimaVersao !== pedido.versao))) {
        escopo.postMessage({ id: pedido.id, versao: pedido.versao, itens: [], erro: 'projeto-ausente' } satisfies RespostaVista3d);
        return;
      }
      const resolvidos = resolvidosCache.size > 0 ? resolvidosCache : undefined;
      const itens: ItemRespostaVista3d[] = [];
      const transfer: Transferable[] = [];
      let atualizarMs = 0, hlrMs = 0;
      let stats: DiagVista3d['stats'] = null;
      const caixasExt = pendenteCaixas;
      pendenteCaixas = undefined;
      for (const vp of pedido.viewports) {
        if (pedido.id < ultimoId) return;
        const iso = emPranchaDeInstalacoes(ultimoProjeto, vp.id);
        const sig = assinaturaCenaVista3d(ultimoProjeto, iso);
        let segs: Float32Array, redes: RedeNoPapel[] = [];
        const usarPartes = !iso && vista3dPartesWasmDisponivel();
        if (usarPartes) {
          const tA0 = relogio();
          const ok = motorPartes.atualizarProjeto(ultimoProjeto, resolvidos, caixasExt);
          const tA1 = relogio();
          atualizarMs += tA1 - tA0;
          if (ok) {
            segs = motorPartes.linhasOcultas(ultimoProjeto, vp) ?? new Float32Array(0);
            hlrMs += relogio() - tA1;
            stats = motorPartes.stats();
          } else {
            const cena = cenaPara(ultimoProjeto, iso, sig, resolvidos);
            segs = cena ? segmentosDeCenaVista3d(cena, ultimoProjeto, vp) : new Float32Array(0);
            redes = cena ? redesDaCenaVista3d(cena, ultimoProjeto, vp) : [];
          }
        } else {
          const cena = cenaPara(ultimoProjeto, iso, sig, resolvidos);
          segs = cena ? segmentosDeCenaVista3d(cena, ultimoProjeto, vp) : new Float32Array(0);
          redes = cena ? redesDaCenaVista3d(cena, ultimoProjeto, vp) : [];
        }
        itens.push({ viewportId: vp.id, chave: chaveViewport3d(vp), sig3d: sig, segs, redes });
        transfer.push(segs.buffer);
      }
      const diag: DiagVista3d = {
        recvMs: round1(tIni), wasmMs: round1(tWasm - tIni),
        atualizarMs: round1(atualizarMs), hlrMs: round1(hlrMs), postMs: round1(relogio()),
        caixasLen: caixasExt ? caixasExt.length : caixasExt === null ? -1 : -2, stats,
      };
      escopo.postMessage({ id: pedido.id, versao: pedido.versao, itens, erro: null, diag } satisfies RespostaVista3d, transfer);
    } catch (e) {
      escopo.postMessage({ id: pedido.id, versao: pedido.versao, itens: [], erro: e instanceof Error ? e.message : String(e) } satisfies RespostaVista3d);
    }
  };

  escopo.onmessage = (ev) => {
    const msg = ev.data;
    if (!msg) return;
    if (msg.tipo === 'aquecer') {
      void prepararWasm(msg.kernelV2, msg.urlWasm);
      return;
    }
    ultimoId = Math.max(ultimoId, msg.id);
    ingerirPedido(msg);
    void processar(msg);
  };
}

if (ehEscopoDeWorker()) {
  instalarServidorVista3d();
}

// ---------------------------------------------------------------------------------------------------------------------
// Cliente singleton na thread principal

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

function cancelarTimerOcioso(): void { if (timerOcioso !== null) { clearTimeout(timerOcioso); timerOcioso = null; } }
function agendarEncerramentoOcioso(): void {
  cancelarTimerOcioso();
  if (esperaPorId.size > 0 || !workerCompartilhado) return;
  timerOcioso = setTimeout(() => { timerOcioso = null; if (esperaPorId.size === 0) encerrarVista3dWorker(); }, TEMPO_OCIOSO_WORKER_MS);
}
function urlDoWasm(): string | undefined { try { return new URL('geom_wasm.wasm', location.href).href; } catch { return undefined; } }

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

function encerrar(): void { try { workerCompartilhado?.terminate(); } catch { /* ignora */ } workerCompartilhado = null; }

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
  useEffect(() => { ativoRef.current = true; return () => { ativoRef.current = false; }; }, []);
  const faltando = useMemo(() => (revisao < 0 || typeof Worker === 'undefined' || workerFalhou ? [] : viewports3d.filter((v) => !cachePartes.has(chaveDaViewport(v)))), [viewports3d, revisao, chaveDaViewport]);

  useEffect(() => {
    if (faltando.length === 0) return;
    const w = obterWorker();
    if (!w) return;
    const id = proximoPedidoId++;
    const prevProj = projetoEnviado?.deref() ?? null;
    const precisaProjeto = (sigPrincipal !== '' ? sigEnviada !== sigPrincipal : versaoEnviada !== versao) || prevProj !== p;
    const caixas = precisaProjeto && prevProj ? (caixasAlteradasVista3d(prevProj, p) ?? null) : null;
    const resetResolvidos = precisaProjeto && caixas === null;
    const resolvedPorNivel: Record<Id, ResolvedLevel> = {};
    const limparResolvidos: Id[] = [];
    let temResolvido = false;
    if (precisaProjeto && obterNivelResolvido) {
      for (const l of p.levels) {
        const rn = obterNivelResolvido(l.id);
        const anterior = resetResolvidos ? undefined : ultimosResolvidosEnviados.get(l.id)?.deref();
        if (rn) {
          if (anterior !== rn) {
            resolvedPorNivel[l.id] = rn;
            temResolvido = true;
          }
        } else if (anterior) {
          limparResolvidos.push(l.id);
        }
      }
    }
    const pedido: MensagemVista3d = {
      tipo: 'calcular', id, versao, sig3d: sigPrincipal,
      ...(precisaProjeto ? { projeto: p, caixasAlteradas: caixas } : {}),
      ...(resetResolvidos ? { resetResolvidos: true } : {}),
      ...(limparResolvidos.length > 0 ? { limparResolvidos } : {}),
      ...(temResolvido ? { resolvedPorNivel } : {}),
      viewports: faltando, urlWasm: urlDoWasm(), kernelV2: configDoDespacho(),
    };
    let cancelado = false;
    const geracaoPedido = geracaoAtual;
    const aoResponder = (resp: RespostaVista3d): void => {
      if (geracaoPedido !== geracaoAtual || cancelado) return;
      if (resp.erro === 'projeto-ausente') {
        versaoEnviada = -1; sigEnviada = ''; projetoEnviado = null; ultimosResolvidosEnviados.clear();
        if (ativoRef.current) setRevisao((r) => r + 1);
        return;
      }
      if (resp.erro === null) {
        for (const it of resp.itens) {
          const vp = faltando.find((v) => v.id === it.viewportId);
          const partes = segmentosParaParts(it.segs);
          const finais = vp ? acrescentarRedes(partes, it.redes, vp) : partes;
          const k = `${it.sig3d}|${it.chave}`;
          guardarNoCache(k, finais);
          guardarPartesVista3dCache(k, finais);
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
