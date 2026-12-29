/**
 * Preparação da sessão: supervisor → `hello`/`welcome` → snapshot/settings/câmera → primeiro frame
 * (F1.12; `FLUXO §2.2 #3`, `§3.2`, `§4.4`).
 *
 * O snapshot enviado é **o mesmo** `SceneSnapshot` de `packages/plugin-api/src/scene.ts` projetado
 * pelo host (`sceneSync`); não existe segunda forma de cena nesta pasta. O transporte e o token são
 * do supervisor (F1.8) — aqui só se usa `enviar`/`aoMensagem`/`aoFechar`.
 *
 * O primeiro frame é um sinal explícito de quem apresenta o canvas (F1.9/F1.14): a sessão não
 * adivinha “já desenhou” ao enviar o `welcome`.
 */

import {
  RENDER_CONTRACT,
  encodeSceneSnapshotBinaryAsync,
  patchBlobHeaderSeq,
  projectRenderMessage,
  validateMessageShape,
  type PreviewChannel,
  type RenderCamera,
  type RenderSettings,
  type RenderWelcomeMsg,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import type { SupervisorRender } from '../supervisor.ts';
import { snapshotParaOFio } from './malhasCompartilhadas.ts';
import { esperarReconexao } from './retomadaSilencio.ts';
import { ErroSessaoRender, falhaFatalDeMensagem, type RenderHelloResumo, type RenderPrepareStep } from './types.ts';

/** Relógio injetável (testes usam um relógio manual; o store compartilha o mesmo). */
export interface RelogioSessao {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  agora(): number;
}

export const relogioSessaoPadrao: RelogioSessao = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  agora: () => Date.now(),
};

/** O mínimo de backend que a sessão conhece (sidecar via supervisor ou worker WASM no web). */
export interface BackendRender {
  iniciar(): Promise<void>;
  enviar(mensagem: Record<string, unknown>): number | void;
  enviarBinario?(dados: Uint8Array): void;
  aoMensagem(ouvinte: (mensagem: Record<string, unknown>) => void): () => void;
  aoFechar(ouvinte: (motivo: string) => void): () => void;
  hello(): RenderHelloResumo | null;
  /** `bye` + encerramento do processo/worker. */
  fechar(motivo?: string): void | Promise<void>;
  /** Salvaguarda: `true` se o renderizador respondeu a um `ping` em `ms`; `false` se travou. */
  pingar?(ms: number): Promise<boolean>;
  /** Salvaguarda: derruba o renderizador travado e sobe outro (a sessão reenvia a cena). */
  reiniciarProcesso?(motivo: string): Promise<void>;
  /** Queda por silêncio: resolve `true` quando a conexão for refeita; `false` se o renderizador não voltou. */
  aguardarReconexao?(): Promise<boolean>;
}

/**
 * Adapta o supervisor (F1.8) à porta da sessão. O `bye`/terminate são do supervisor; aqui só se
 * repassa `parar()`. O `hello` vem do estado que o supervisor guardou depois do handshake.
 *
 * A sessão pede `iniciar` uma vez por abertura: o supervisor conta referências para o StrictMode e
 * uma segunda chamada sem `parar` deixaria o processo vivo para sempre. O adaptador guarda essa
 * referência e usa `reiniciar` (que não conta) quando o estado é `falha`.
 */
export function backendDoSupervisor(supervisor: SupervisorRender): BackendRender {
  let iniciado = false;
  // `PROTOCOLO §1.2`: welcome/snapshot/delta/settings/câmera/still/cancel/resync são numerados;
  // sem `seq` o sidecar recusa e a sessão não sai de `preparing`.
  let sequencia = 0;
  const enviar = (mensagem: Record<string, unknown>): number => {
    const tipo = String(mensagem.t);
    const transiente = tipo === 'ack' || tipo === 'pong' || tipo === 'bye' || tipo === 'ping';
    const fio = transiente || mensagem.seq !== undefined ? mensagem : { ...mensagem, seq: ++sequencia };
    const seq = typeof fio.seq === 'number' ? fio.seq : 0;
    supervisor.enviar(fio);
    return seq;
  };
  // Cada processo/conexão nova do sidecar começa a numeração em 1 (`Sequencer::last_rx = 0`): sem zerar aqui, reabrir
  // a view depois de um `bye` mandava `seq 1022` a um sidecar novo e a sessão morria com `out_of_order`.
  let cancelarReinicio: (() => void) | null = null;
  const vigiarReinicio = (): void => {
    cancelarReinicio ??= supervisor.aoMudar((estado) => {
      if (estado.fase === 'iniciando' || estado.fase === 'conectando') sequencia = 0;
    });
  };
  const hello = (): RenderHelloResumo | null => {
    const estado = supervisor.estado();
    if (!estado.protocolo) return null;
    return {
      protocolo: estado.protocolo,
      contrato: estado.contrato,
      previa: estado.previa === 'shm' || estado.previa === 'ws' ? estado.previa : 'none',
      features: [...estado.features],
      largura: estado.largura,
      altura: estado.altura,
      webgpu: estado.webgpu,
    };
  };
  return {
    iniciar: async () => {
      const fase = supervisor.estado().fase;
      if (iniciado && (fase === 'pronta' || fase === 'iniciando' || fase === 'conectando' || fase === 'reconectando')) return;
      iniciado = true;
      // W10: com o sidecar mantido vivo (pré-aquecimento), reabrir reaproveita a MESMA conexão. O sidecar guarda
      // `last_rx` por conexão e um `seq` repetido é descartado como duplicata (a cena nunca chegaria); por isso a
      // numeração só zera quando uma conexão/processo novo vai abrir.
      if (fase !== 'pronta') sequencia = 0;
      vigiarReinicio();
      if (fase === 'falha') await supervisor.reiniciar();
      else await supervisor.iniciar();
    },
    enviar,
    enviarBinario: (dados: Uint8Array) => supervisor.enviarBinario(dados),
    aoMensagem: (ouvinte) => supervisor.aoMensagem(ouvinte),
    aoFechar: (ouvinte) => {
      let avisado = false;
      return supervisor.aoMudar((estado) => {
        if (avisado || estado.fase !== 'falha') return;
        avisado = true;
        ouvinte(estado.diagnostico?.mensagem ?? 'o renderizador nativo falhou');
      });
    },
    hello,
    pingar: (ms) => supervisor.pingar(ms),
    aguardarReconexao: () => esperarReconexao(supervisor),
    reiniciarProcesso: async (motivo) => {
      sequencia = 0;
      await supervisor.reiniciarProcesso(motivo);
    },
    fechar: async () => {
      if (!iniciado) return;
      iniciado = false;
      cancelarReinicio?.();
      cancelarReinicio = null;
      await supervisor.parar();
    },
  };
}

export interface OpcoesPreparo {
  backend: BackendRender;
  cena: SceneSnapshot;
  camera: RenderCamera;
  settings: RenderSettings;
  /** Revisões dos pins; defaults 1 (o store mantém os contadores reais). */
  settingsRev?: number;
  cameraRev?: number;
  /** Allowlist de saída que vai no `welcome.render.outputRoots` (F1.8/F1.16). */
  outputRoots?: string[];
  /** Identificador da sessão no `welcome`; defaults a um id local único por tentativa. */
  sessionId?: string;
  /** Resolve quando o primeiro frame de prévia foi apresentado (F1.14). */
  primeiroFrame: Promise<void>;
  /** Teto por etapa (handshake e primeiro frame). */
  timeoutMs?: number;
  relogio?: RelogioSessao;
  perfil?: 'desktop' | 'web';
  aoEtapa?: (etapa: RenderPrepareStep) => void;
}

export interface ResultadoPreparo {
  hello: RenderHelloResumo;
  welcome: RenderWelcomeMsg | null;
  canalPrevia: 'shm' | 'ws' | 'none';
  settingsRev: number;
  cameraRev: number;
  /** Verdadeiro quando `hello.render.features` habilitou envio binário (`HSR1`). */
  binarioAtivo?: boolean;
  /** Hashes (`mesh.hash`) já enviados nesta conexão. */
  hashesEnviados?: string[];
}

function comPrazo<T>(promessa: Promise<T>, ms: number, falha: () => ErroSessaoRender, relogio: RelogioSessao): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = relogio.setTimeout(() => reject(falha()), ms);
    promessa.then(
      (valor) => {
        relogio.clearTimeout(id);
        resolve(valor);
      },
      (erro: unknown) => {
        relogio.clearTimeout(id);
        reject(erro);
      },
    );
  });
}

function enviarConferindo(
  backend: BackendRender,
  mensagem: Record<string, unknown>,
  perfil: 'desktop' | 'web',
  settingsHash?: string,
): number | undefined {
  const tipo = String(mensagem.t);
  const fio = projectRenderMessage(mensagem);
  const issues = validateMessageShape(tipo, fio, perfil, settingsHash);
  if (issues.length > 0) {
    const primeiro = issues[0]!;
    throw new ErroSessaoRender('invalid_settings', `mensagem ${tipo} recusada: ${primeiro.message}`, false, {
      field: primeiro.field,
    });
  }
  const seq = backend.enviar(fio);
  return typeof seq === 'number' ? seq : undefined;
}

function backendSuportaBinario(hello: RenderHelloResumo, backend: BackendRender): boolean {
  if (!backend.enviarBinario) return false;
  const features = hello.features ?? [];
  return features.includes('mesh.blob') && (features.includes('scene.binary') || features.includes('mesh.binary'));
}

async function enviarCenaInicialAsync(
  backend: BackendRender,
  hello: RenderHelloResumo,
  cena: SceneSnapshot,
  perfil: 'desktop' | 'web',
): Promise<{ binarioAtivo: boolean; hashesEnviados: string[] }> {
  if (!backendSuportaBinario(hello, backend)) {
    enviarConferindo(backend, { t: 'scene.snapshot', snapshot: snapshotParaOFio(cena) }, perfil);
    return { binarioAtivo: false, hashesEnviados: [] };
  }
  try {
    const codificado = await encodeSceneSnapshotBinaryAsync(cena);
    if (codificado.frames.length === 0) {
      enviarConferindo(backend, codificado.message as unknown as Record<string, unknown>, perfil);
      return { binarioAtivo: true, hashesEnviados: codificado.packedHashes };
    }
    const seqMsg = enviarConferindo(backend, codificado.message as unknown as Record<string, unknown>, perfil);
    const effectiveSeq = typeof seqMsg === 'number' && seqMsg > 0 ? seqMsg : 2;
    for (const frame of codificado.frames) {
      patchBlobHeaderSeq(frame, effectiveSeq);
      backend.enviarBinario!(frame);
    }
    return { binarioAtivo: true, hashesEnviados: codificado.packedHashes };
  } catch {
    enviarConferindo(backend, { t: 'scene.snapshot', snapshot: snapshotParaOFio(cena) }, perfil);
    return { binarioAtivo: false, hashesEnviados: [] };
  }
}

let sequenciaSessao = 0;

function novoSessionId(): string {
  sequenciaSessao += 1;
  return `sess-${Date.now().toString(36)}-${sequenciaSessao.toString(36)}`;
}

/** Capacidades que a sessão usa (`PROTOCOLO §2.3`). `render.preview` só no fallback `ws`. */
function capacidadesDaSessao(previa: PreviewChannel): string[] {
  const capacidades = [
    'scene.read',
    'events.subscribe',
    'camera.read',
    'camera.write',
    'overrides.write',
    'render.control',
    'render.still',
    'render.video',
  ];
  if (previa === 'ws') capacidades.push('render.preview');
  return capacidades;
}

/**
 * Executa a preparação inteira. Em falha, desfaz as assinaturas e propaga `ErroSessaoRender`; quem
 * decide `error`/`idle` é o store (a máquina está em `machine.ts`).
 *
 * `welcome` é **host→plugin** (`PROTOCOLO §2.2`): depois do `hello`/`auth.ok`, o host envia o
 * `welcome`; o backend apenas o recebe (`render-service/src/session.rs`). Nada aqui espera um
 * `welcome` vindo do sidecar — só o primeiro frame segura a preparação.
 */
export async function prepararSessao(opcoes: OpcoesPreparo): Promise<ResultadoPreparo> {
  const {
    backend,
    cena,
    camera,
    settings,
    primeiroFrame,
    perfil = 'desktop',
    aoEtapa,
    relogio = relogioSessaoPadrao,
  } = opcoes;
  const timeoutMs = opcoes.timeoutMs ?? 60_000;
  const settingsRev = opcoes.settingsRev ?? 1;
  const cameraRev = opcoes.cameraRev ?? 1;

  let falhaBackend: ErroSessaoRender | null = null;
  let rejeitar: ((erro: ErroSessaoRender) => void) | null = null;
  const falhaPromessa = new Promise<never>((_, reject) => {
    rejeitar = reject;
  });
  falhaPromessa.catch(() => undefined);
  const falhar = (erro: ErroSessaoRender): void => {
    falhaBackend = erro;
    rejeitar?.(erro);
  };

  const pararMensagens = backend.aoMensagem((mensagem) => {
    if (mensagem.t !== 'error') return;
    const falha = falhaFatalDeMensagem(mensagem);
    if (falha) {
      falhar(new ErroSessaoRender(falha.code, falha.message, falha.retryable));
      return;
    }
    // Cena inicial recusada pelo sidecar (`bad_request`, não fatal): sem cena não haverá primeiro quadro. Falha na hora
    // com o motivo, em vez de esperar o teto de 60 s para dizer só "o primeiro frame não chegou a tempo".
    const erro = mensagem.error as { code?: unknown; message?: unknown } | null | undefined;
    if (erro?.code === 'bad_request' && typeof erro.message === 'string' && erro.message.startsWith('invalid scene')) {
      falhar(new ErroSessaoRender('scene_invalid', `o renderizador recusou a cena: ${erro.message}`, false));
    }
  });
  const pararFechamento = backend.aoFechar((motivo) => falhar(new ErroSessaoRender('backend_crash', motivo)));

  try {
    aoEtapa?.('backend');
    await backend.iniciar();

    aoEtapa?.('handshake');
    const hello = backend.hello();
    if (!hello) throw new ErroSessaoRender('backend_unavailable', 'o renderizador não anunciou o hello depois do handshake');

    // Sem raiz de saída o host não confirma `shm` (`PROTOCOLO §2.2`); cai no fallback `ws`.
    const outputRoots = opcoes.outputRoots ?? [];
    const previa: PreviewChannel = hello.previa === 'shm' && outputRoots.length === 0 ? 'ws' : hello.previa;
    const welcome: RenderWelcomeMsg = {
      t: 'welcome',
      protocol: hello.protocolo,
      api: '1.0',
      sessionId: opcoes.sessionId ?? novoSessionId(),
      granted: capacidadesDaSessao(previa),
      denied: [],
      heartbeatMs: 5_000,
      cameraMode: 'follow-hestia',
      resumed: false,
      render: {
        contract: hello.contrato ?? RENDER_CONTRACT,
        sceneRevision: cena.revision,
        settingsRev,
        outputRoots,
        preview: previa,
      },
    };
    enviarConferindo(backend, welcome as unknown as Record<string, unknown>, perfil);

    aoEtapa?.('cena');
    const cenaInicial = await enviarCenaInicialAsync(backend, hello, cena, perfil);

    aoEtapa?.('settings');
    enviarConferindo(backend, { t: 'render.settings.set', settingsRev, settings }, perfil);

    enviarConferindo(backend, { t: 'camera.update', camera, cameraRev, origin: 'hestia' }, perfil);

    aoEtapa?.('primeiro-frame');
    await comPrazo(
      Promise.race([primeiroFrame, falhaPromessa]),
      timeoutMs,
      () => falhaBackend ?? new ErroSessaoRender('timeout', 'o primeiro frame de prévia não chegou a tempo'),
      relogio,
    );

    return {
      hello,
      welcome,
      canalPrevia: previa,
      settingsRev,
      cameraRev,
      binarioAtivo: cenaInicial.binarioAtivo,
      hashesEnviados: cenaInicial.hashesEnviados,
    };
  } finally {
    pararMensagens();
    pararFechamento();
  }
}
