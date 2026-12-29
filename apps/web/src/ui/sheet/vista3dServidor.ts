/**
 * Lado do worker da vista 3D vetorial: recebe o projeto, mantém o motor por partes e devolve os traços.
 */
import { aguardarKernel, iniciarDespachoKernel, type ResolvedLevel } from '@hestia/engine';
import { baixarAssetDoWasm, garantirVista3dWasmUrl, vista3dPartesWasmDisponivel, vista3dWasmCarregado } from '@hestia/geom';
import type { Id, Project } from '@hestia/model';
import {
  construirVetoresVista3d,
  liberarCenaVetorial,
  MotorPartesVista3d,
  prepararCenaVetorial,
  type CenaVetorial,
} from '@hestia/render';
import * as THREE from 'three';
import { calcularItemVista3d, type PorPartes } from './vista3dItem.ts';
import {
  CHAVE_VISTA3D,
  chaveViewport3d,
  type DiagVista3d,
  type ItemRespostaVista3d,
  type KernelV2Vista3d,
  type MensagemCalcular,
  type MensagemVista3d,
  type RespostaVista3d,
} from './vista3dTipos.ts';

export function instalarServidorVista3d(): void {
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
    // Se a montagem abaixo falhar, a cena já liberada não pode ser reaproveitada.
    cenaAtual = null;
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
    kernelV2: KernelV2Vista3d,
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

  const ingerirPedido = (pedido: MensagemCalcular): void => {
    if (pedido.projeto) {
      ultimoProjeto = pedido.projeto;
      ultimaVersao = pedido.versao;
      ultimaSig3d = pedido.sig3d ?? '';
    }
    if (pedido.resetResolvidos) resolvidosCache.clear();
    if (pedido.limparResolvidos) for (const id of pedido.limparResolvidos) resolvidosCache.delete(id);
    if (pedido.resolvedPorNivel) for (const [id, rn] of Object.entries(pedido.resolvedPorNivel)) resolvidosCache.set(id, rn);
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
      let atualizarMs = 0;
      let hlrMs = 0;
      let stats: DiagVista3d['stats'] = null;
      // Motor por pavimento (atrás de `CHAVE_VISTA3D`); desligado, ou se o Wasm recusar, a cena inteira (`cenaPara`).
      const porPartes: PorPartes = (projeto, vp, niveis) => {
        if (!CHAVE_VISTA3D.incremental || !vista3dPartesWasmDisponivel()) return null;
        const t0 = relogio();
        const ok = motorPartes.atualizarProjeto(projeto, niveis);
        const t1 = relogio();
        atualizarMs += t1 - t0;
        if (!ok) return null;
        const segs = motorPartes.linhasOcultas(projeto, vp) ?? new Float32Array(0);
        hlrMs += relogio() - t1;
        stats = motorPartes.stats();
        return segs;
      };
      for (const vp of pedido.viewports) {
        if (pedido.id < ultimoId) return;
        const item = calcularItemVista3d(ultimoProjeto, vp, cenaPara, resolvidos, porPartes);
        itens.push({ ...item, viewportId: vp.id, chave: chaveViewport3d(vp) });
        transfer.push(item.segs.buffer);
      }
      const diag: DiagVista3d = {
        recvMs: round1(tIni),
        wasmMs: round1(tWasm - tIni),
        atualizarMs: round1(atualizarMs),
        hlrMs: round1(hlrMs),
        postMs: round1(relogio()),
        stats,
      };
      escopo.postMessage({ id: pedido.id, versao: pedido.versao, itens, erro: null, diag } satisfies RespostaVista3d, transfer);
    } catch (e) {
      // Falha no meio de uma atualização: nada do que o motor guarda é confiável.
      motorPartes.limpar();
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
