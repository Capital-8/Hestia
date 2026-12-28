/**
 * Montagem da geometria da cena do render fora da thread principal.
 *
 * Este arquivo serve aos dois lados, como `editor/resolveWorker.ts`: na thread principal, `ClienteCena` pede a extração e
 * devolve as malhas prontas; dentro do worker (aberto por este mesmo módulo, com `new URL(..., import.meta.url)`), o bloco
 * do fim instala o servidor.
 *
 * O que atravessa e o que não atravessa. A `ModelScene` (objetos do three.js) e o cache por entidade ficam DENTRO do
 * worker, que também guarda a última versão do projeto: só o projeto (dado puro, clonável), a lista de ocultos e a de
 * hashes de malha que a thread principal já tem entram; só as malhas que ela ainda não tem saem. Cada malha nova viaja
 * em buffers tipados TRANSFERIDOS (posições e UV em `Float64Array`, para o resultado ser exatamente o do caminho
 * síncrono, e índices em `Uint32Array`): zero cópia no `postMessage`. A thread principal as reidrata como `SceneMesh`
 * (a forma do contrato, `number[]`) uma vez por hash e reaproveita o objeto nas cenas seguintes.
 *
 * A parte da cena que precisa do estado da thread principal (texturas do app, blocos, luzes, materiais, visibilidade)
 * continua nela: `buildSceneContent` recebe as malhas prontas (`meshesProntas`).
 *
 * Pedido novo substitui o antigo (a resposta antiga é ignorada e o worker descarta o que ainda não começou). Se o
 * worker não existir, cair ou responder erro, `disponivel` fica falso ou o pedido rejeita e quem chama monta no caminho
 * síncrono, com o mesmo resultado.
 */

import { aguardarKernel, iniciarDespachoKernel, KernelPendente, type ConfigDespacho } from '@hestia/engine';
import { baixarAssetDoWasm, KernelV1Pendente } from '@hestia/geom';
import type { Project } from '@hestia/model';
import type { SceneMesh } from '@hestia/plugin-api';
import { colherBuffers, ResolucaoCancelada, type MotivoCancelamento } from '@hestia/engine/src/worker/protocolo.ts';
import type { WorkerLike } from '@hestia/engine/src/worker/cliente.ts';
import { configDoDespacho } from '../../editor/preferenciasKernel.ts';
import { projetoIgualSemRender } from './cacheCena.ts';
import { ExtratorDeGeometria, type VegetacaoDaCena } from './geometriaCena.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Protocolo

/** Pedido de extração. `projeto` ausente: é o mesmo (mesma `versao`) do último pedido que o trouxe. */
export interface PedidoCena {
  id: number;
  tipo: 'cena';
  versao: number;
  projeto?: Project;
  ocultos: string[];
  /** Hashes de malha que a thread principal já tem (o worker não os reenvia). */
  conhecidos: string[];
  kernelV2?: ConfigDespacho;
}

export interface CancelamentoCena {
  id: number;
  tipo: 'cancelar';
}

export type MensagemCena = PedidoCena | CancelamentoCena;

export interface MalhaDaResposta {
  vertexCount: number;
  indexCount: number;
  groups: SceneMesh['groups'];
  hash: string;
  temUv: boolean;
}

export interface BuffersDaMalha {
  hash: string;
  positions: Float64Array;
  uvs: Float64Array | null;
  indices: Uint32Array;
}

export interface RespostaCena {
  id: number;
  erro: string | null;
  entidades?: Array<[string, MalhaDaResposta]>;
  /** Só as malhas cujo hash não estava em `conhecidos`; os buffers vão na lista de transferência. */
  buffers?: BuffersDaMalha[];
  /** Matrizes local→mundo dos componentes deduplicados em espaço local. */
  transforms?: Array<[string, number[]]>;
  /** Vegetação já extraída dentro do worker (0.3.0), opcional para manter compatibilidade com executores de teste. */
  vegetacao?: VegetacaoDaCena;
  /** Tempo de extração dentro do worker (ms). */
  ms?: number;
}

export const ERRO_CENA_PROJETO_AUSENTE = 'projeto-ausente';

/** Empacota as malhas para a resposta: metadados por entidade e buffers só das malhas que o cliente não tem. */
export function empacotarMalhas(malhas: ReadonlyMap<string, SceneMesh>, conhecidos: ReadonlySet<string>): Pick<RespostaCena, 'entidades' | 'buffers'> {
  const entidades: Array<[string, MalhaDaResposta]> = [];
  const buffers: BuffersDaMalha[] = [];
  const enviados = new Set<string>();
  // Ordem canônica por ID: saída determinística independente da ordem de extração ou número de núcleos.
  const idsOrdenados = [...malhas.keys()].sort();
  for (const id of idsOrdenados) {
    const m = malhas.get(id)!;
    entidades.push([id, { vertexCount: m.vertexCount, indexCount: m.indexCount, groups: m.groups, hash: m.hash, temUv: m.uvs !== undefined }]);
    if (conhecidos.has(m.hash) || enviados.has(m.hash)) continue;
    enviados.add(m.hash);
    buffers.push({
      hash: m.hash,
      positions: Float64Array.from(m.positions),
      uvs: m.uvs ? Float64Array.from(m.uvs) : null,
      indices: Uint32Array.from(m.indices),
    });
  }
  buffers.sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
  return { entidades, buffers };
}

/** Reidrata uma malha do contrato a partir dos buffers recebidos. */
export function reidratarMalha(meta: MalhaDaResposta, b: BuffersDaMalha): SceneMesh {
  return {
    vertexCount: meta.vertexCount,
    indexCount: meta.indexCount,
    positions: Array.from(b.positions),
    ...(b.uvs ? { uvs: Array.from(b.uvs) } : {}),
    indices: Array.from(b.indices),
    groups: meta.groups,
    hash: meta.hash,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Servidor (dentro do worker)

export interface EscopoServidorCena {
  postMessage(mensagem: unknown, transferencia?: Transferable[]): void;
  onmessage: ((evento: { data: unknown }) => void) | null;
}

/** Quem extrai: no worker é o `ExtratorDeGeometria`; nos testes pode ser outro. */
export interface ExecutorCena {
  extrair(p: Project, ocultos: readonly string[]): Map<string, SceneMesh>;
  extrairVegetacao?(p: Project, ocultos: readonly string[]): VegetacaoDaCena;
  readonly ultimosTransforms?: ReadonlyMap<string, number[]>;
}

const agora = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function instalarServidorCena(escopo: EscopoServidorCena, executor: ExecutorCena = new ExtratorDeGeometria()): () => void {
  const fila: Array<PedidoCena & { projeto: Project }> = [];
  let agendado = false;
  let ultimo: { versao: number; projeto: Project } | null = null;

  const executar = (pedido: PedidoCena & { projeto: Project }, jaEsperou = false): void => {
    try {
      const ini = agora();
      const malhas = executor.extrair(pedido.projeto, pedido.ocultos);
      const pacote = empacotarMalhas(malhas, new Set(pedido.conhecidos));
      const transforms = executor.ultimosTransforms && executor.ultimosTransforms.size > 0
        ? [...executor.ultimosTransforms.entries()]
        : undefined;
      const vegetacao = executor.extrairVegetacao ? executor.extrairVegetacao(pedido.projeto, pedido.ocultos) : undefined;
      const resposta: RespostaCena = {
        id: pedido.id,
        erro: null,
        ...pacote,
        ...(transforms ? { transforms } : {}),
        ...(vegetacao ? { vegetacao } : {}),
        ms: agora() - ini,
      };
      escopo.postMessage(resposta, colherBuffers(pacote.buffers));
    } catch (e) {
      // Kernel pendente (wasm ainda carregando): o pedido espera o wasm e roda de novo (uma vez), como na resolução de níveis.
      if ((e instanceof KernelPendente || e instanceof KernelV1Pendente) && !jaEsperou) {
        void aguardarKernel().then(() => executar(pedido, true));
        return;
      }
      escopo.postMessage({ id: pedido.id, erro: textoDoErro(e) } satisfies RespostaCena);
    }
  };

  const processar = (): void => {
    agendado = false;
    const pedido = fila.shift();
    if (pedido) executar(pedido);
    agendar();
  };
  const agendar = (): void => {
    if (agendado || fila.length === 0) return;
    agendado = true;
    setTimeout(processar, 0);
  };

  escopo.onmessage = (evento) => {
    const mensagem = evento.data as MensagemCena;
    if (mensagem.tipo === 'cancelar') {
      const i = fila.findIndex((p) => p.id === mensagem.id);
      if (i >= 0) fila.splice(i, 1);
      return;
    }
    if (mensagem.kernelV2?.fatiaA === true || mensagem.kernelV2?.fatiaB === true) {
      void iniciarDespachoKernel(mensagem.kernelV2, mensagem.kernelV2.urlWasm ? () => baixarAssetDoWasm(mensagem.kernelV2!.urlWasm!) : undefined);
    }
    if (mensagem.projeto) ultimo = { versao: mensagem.versao, projeto: mensagem.projeto };
    else if (!ultimo || ultimo.versao !== mensagem.versao) {
      escopo.postMessage({ id: mensagem.id, erro: ERRO_CENA_PROJETO_AUSENTE } satisfies RespostaCena);
      return;
    }
    // Só o pedido mais recente interessa: os que ainda não começaram saem da fila.
    fila.length = 0;
    fila.push({ ...mensagem, projeto: ultimo!.projeto });
    agendar();
  };

  return () => {
    escopo.onmessage = null;
    fila.length = 0;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cliente (thread principal)

interface PendenteCena {
  id: number;
  resolver: (m: Map<string, SceneMesh>) => void;
  rejeitar: (e: unknown) => void;
  /** Se a resposta vier sem buffers de um hash que o cliente achava ter, refaz o pedido uma vez sem `conhecidos`. */
  refeito: boolean;
  ocultos: string[];
  projeto: Project;
}

export interface OpcoesClienteCena {
  criarWorker?: () => WorkerLike;
  kernelV2?: () => ConfigDespacho;
}

/**
 * Cliente da extração de geometria. `extrair` devolve as malhas por id (as mesmas de `extractElementMeshes`) ou rejeita:
 * com `ResolucaoCancelada` quando o pedido foi substituído/cancelado (quem chama descarta o resultado) e com `Error`
 * quando o worker falhou (quem chama monta no caminho síncrono; o cliente já ficou indisponível).
 */
export class ClienteCena {
  private worker: WorkerLike | null = null;
  private proximoId = 1;
  private pendente: PendenteCena | null = null;
  private enviado: { projeto: Project; versao: number } | null = null;
  private versao = 0;
  /** Malhas do contrato já reidratadas, por hash. */
  private readonly malhas = new Map<string, SceneMesh>();

  constructor(private readonly opcoes: OpcoesClienteCena = {}) {
    if (opcoes.criarWorker) {
      try {
        const w = opcoes.criarWorker();
        w.onmessage = (ev) => this.receber(ev.data as RespostaCena);
        w.onerror = () => this.quebrou(new Error('worker de cena caiu'));
        this.worker = w;
      } catch {
        this.worker = null;
      }
    }
  }

  get disponivel(): boolean {
    return this.worker !== null;
  }

  /** Tempo de extração dentro do worker no último pedido concluído, em ms (diagnóstico). */
  ultimaExtracaoMs = 0;

  /** Quantas malhas reidratadas o cliente guarda (testes e diagnóstico). */
  get malhasGuardadas(): number {
    return this.malhas.size;
  }

  /** Última vegetação recebida do worker (quando fornecida). */
  ultimaVegetacao: VegetacaoDaCena | null = null;
  /** Últimas matrizes local→mundo dos componentes recebidas do worker. */
  ultimosTransforms: Map<string, number[]> | null = null;

  extrair(projeto: Project, ocultos: readonly string[]): Promise<Map<string, SceneMesh>> {
    if (!this.worker) return Promise.reject(new Error('worker de cena indisponível'));
    if (this.pendente) this.encerrar(this.pendente, 'substituido');
    const id = this.proximoId++;
    return new Promise((resolver, rejeitar) => {
      const pendente: PendenteCena = { id, resolver, rejeitar, refeito: false, ocultos: [...ocultos], projeto };
      this.pendente = pendente;
      this.enviar(pendente, false);
    });
  }

  /** Cancela o pedido em curso (a promessa rejeita com `ResolucaoCancelada('cancelado')`). */
  cancelar(): void {
    if (this.pendente) this.encerrar(this.pendente, 'cancelado');
  }

  /** Cancela e desliga o worker. Depois disso `disponivel` é falso. */
  desligar(): void {
    this.cancelar();
    try {
      this.worker?.terminate();
    } catch {
      /* sem worker, nada a fazer */
    }
    this.worker = null;
  }

  private enviar(p: PendenteCena, semConhecidos: boolean): void {
    if (!this.worker) return;
    // Mesmo conteúdo de cena (só `render` mudou): o worker reaproveita o projeto e a `ModelScene`.
    const reaproveita = this.enviado !== null && projetoIgualSemRender(this.enviado.projeto, p.projeto);
    if (!reaproveita) this.enviado = { projeto: p.projeto, versao: ++this.versao };
    const mensagem: PedidoCena = {
      id: p.id,
      tipo: 'cena',
      versao: this.enviado!.versao,
      ...(reaproveita ? {} : { projeto: p.projeto }),
      ocultos: p.ocultos,
      conhecidos: semConhecidos ? [] : [...this.malhas.keys()],
      ...(this.opcoes.kernelV2 ? { kernelV2: this.opcoes.kernelV2() } : {}),
    };
    try {
      this.worker.postMessage(mensagem);
    } catch (e) {
      this.quebrou(e);
    }
  }

  private encerrar(p: PendenteCena, motivo: MotivoCancelamento): void {
    if (this.pendente !== p) return;
    this.pendente = null;
    try {
      this.worker?.postMessage({ id: p.id, tipo: 'cancelar' } satisfies CancelamentoCena);
    } catch {
      /* worker caiu: o `onerror` cuida */
    }
    p.rejeitar(new ResolucaoCancelada(motivo));
  }

  private quebrou(erro: unknown): void {
    const p = this.pendente;
    this.pendente = null;
    try {
      this.worker?.terminate();
    } catch {
      /* já caiu */
    }
    this.worker = null;
    p?.rejeitar(erro instanceof Error ? erro : new Error(String(erro)));
  }

  private receber(r: RespostaCena): void {
    const p = this.pendente;
    // Resposta de pedido substituído/cancelado: ignorada.
    if (!p || p.id !== r.id) return;
    if (r.erro === ERRO_CENA_PROJETO_AUSENTE) {
      this.enviado = null;
      this.enviar(p, true);
      return;
    }
    if (r.erro !== null) {
      this.pendente = null;
      p.rejeitar(new Error(r.erro));
      return;
    }
    this.ultimaExtracaoMs = r.ms ?? 0;
    this.ultimaVegetacao = r.vegetacao ?? null;
    this.ultimosTransforms = r.transforms ? new Map(r.transforms) : null;
    const porHash = new Map((r.buffers ?? []).map((b) => [b.hash, b] as const));
    const saida = new Map<string, SceneMesh>();
    const entidadesResp = r.entidades ?? [];
    const agoraMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const finalizar = (mapa: Map<string, SceneMesh>): void => {
      if (this.pendente !== p) return;
      this.pendente = null;
      const usados = new Set([...mapa.values()].map((m) => m.hash));
      for (const h of [...this.malhas.keys()]) if (!usados.has(h)) this.malhas.delete(h);
      p.resolver(mapa);
    };
    const processarFatia = (inicio: number): void => {
      if (this.pendente !== p) return;
      const t0 = agoraMs();
      for (let i = inicio; i < entidadesResp.length; i++) {
        const [id, meta] = entidadesResp[i]!;
        let m = this.malhas.get(meta.hash);
        if (!m) {
          const b = porHash.get(meta.hash);
          if (!b) {
            if (!p.refeito) {
              p.refeito = true;
              this.enviar(p, true);
            } else {
              this.pendente = null;
              p.rejeitar(new Error('malha sem buffers na resposta'));
            }
            return;
          }
          m = reidratarMalha(meta, b);
          this.malhas.set(meta.hash, m);
        }
        saida.set(id, m);
        if (i + 1 < entidadesResp.length && agoraMs() - t0 >= 8) {
          setTimeout(() => processarFatia(i + 1), 0);
          return;
        }
      }
      finalizar(saida);
    };
    processarFatia(0);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Entrada do worker e fábrica do cliente

/** Verdadeiro dentro de um worker dedicado do navegador (não na janela). */
const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

/** URL absoluta do wasm do kernel, relativa à página (o worker não a deduz do próprio endereço). */
const urlDoWasmDaPagina = (): string | undefined => {
  try {
    return new URL('geom_wasm.wasm', location.href).href;
  } catch {
    return undefined;
  }
};

/** Cria o cliente do app. Sem `Worker` (testes, navegador sem suporte) o cliente nasce indisponível e quem chama monta no caminho síncrono. */
export function criarClienteCena(): ClienteCena {
  if (typeof Worker === 'undefined') return new ClienteCena();
  return new ClienteCena({
    kernelV2: () => ({ ...configDoDespacho(), urlWasm: urlDoWasmDaPagina() }),
    criarWorker: () => new Worker(new URL('./cenaWorker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
  });
}

if (ehEscopoDeWorker()) {
  instalarServidorCena(globalThis as unknown as EscopoServidorCena);
}
