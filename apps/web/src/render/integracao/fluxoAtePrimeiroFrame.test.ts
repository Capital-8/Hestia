/**
 * Fluxo completo da abertura do Render SEM GPU, nos dois modos: pré-aquecimento → abrir a vista → cena → settings →
 * primeiro frame reconhecido → estado `preview`. Cobre o bug do app de teste 0.2.8 ("cena preta e, aos 60 s, timeout:
 * o primeiro frame de prévia não chegou a tempo" com a opção nativa ligada).
 *
 * Tudo é real (IntegracaoRenderView, supervisor, transporte, sessão, controlador de apresentação, ponte de eventos
 * nativos); só as bordas são dublês:
 * - `__TAURI_INTERNALS__.invoke` simula os comandos do host (`render_spawn` devolve `previa`/`nativo`);
 * - `WebSocket` global é um sidecar falso que faz hello → auth e, ao receber cena + settings, "apresenta" o primeiro
 *   quadro: no modo ws como quadro binário `HSR1` no fio; no nativo como o evento Tauri `render:state` (não há pixels
 *   no fio no nativo);
 * - o palco React não monta aqui (sem DOM): `montarPalco` repete a decisão do `RenderStage` (canvas/controlador no ws,
 *   ponte `render:state`/`render:stats` no nativo) com as MESMAS peças exportadas por ele.
 *
 * O relógio de `setTimeout` é falso: o tempo que o teste mede é o dos timers do front (esperas/polls fixos). Qualquer
 * espera ≥ 2 s no caminho de um projeto pequeno reprova `ATE_PRIMEIRO_FRAME_MAX_MS`.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base64ToBytes, createEmptyProject, makeWall } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { assinarRenderNativo, definirRenderNativoParaTeste, renderNativo } from '../../editor/recursos.ts';
import { capacidadesPadrao, useRenderView } from '../../editor/renderView.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { alvoQuadroNativo, criarPonteEventosNativos } from '../../ui/render/RenderStage.tsx';
import { esquecerSupervisor } from '../supervisor.ts';
import { criarApresentacaoDesktop } from '../present/desktop.ts';
import type { ApresentadorPrevia } from '../present/frame.ts';
import { ATRASO_PREAQUECIMENTO_MS } from './preAquecimento.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

/** Meta do dono: projeto pequeno chega ao primeiro frame em menos de 2 s (tempo dos timers do front). */
const ATE_PRIMEIRO_FRAME_MAX_MS = 2_000;

type Ouvinte = (evento: unknown) => void;

interface Registro {
  /** Mensagens JSON que o front mandou ao sidecar (na ordem). */
  enviadas: Record<string, unknown>[];
  /** Comandos Tauri chamados. */
  comandos: string[];
  /** Quantas conexões WebSocket o sidecar falso recebeu. */
  conexoes: number;
}

interface Modo {
  /** O `render_spawn` devolve `nativo: true` (host com janela nativa) e `previa: 'none'`; senão sidecar `ws`. */
  hostNativo: boolean;
  /** O sidecar falso "apresenta" o primeiro quadro assim que recebe cena + settings. */
  apresentarQuadro: boolean;
}

function quadroWsBytes(frameId: number, width = 8, height = 2): Uint8Array {
  const bytes = new Uint8Array(32 + width * 4 * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = 'HSR1'.charCodeAt(i);
  bytes[4] = 1;
  bytes[5] = 2;
  view.setUint32(12, frameId, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, width * 4 * height, true);
  return bytes;
}

/** Instala os dublês globais (Tauri + WebSocket) e devolve o que registraram. */
function instalarBordas(modo: Modo): { registro: Registro; emitirTauri(evento: string, payload: unknown): void; limpar(): void } {
  const registro: Registro = { enviadas: [], comandos: [], conexoes: 0 };
  const ouvintesTauri = new Map<string, Set<Ouvinte>>();
  const emitirTauri = (evento: string, payload: unknown): void => {
    for (const ouvinte of [...(ouvintesTauri.get(evento) ?? [])]) ouvinte({ event: evento, id: 1, payload });
  };

  const invoke = async (comando: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    registro.comandos.push(comando);
    switch (comando) {
      case 'render_spawn':
        return {
          pid: 4242,
          porta: 43283,
          protocolo: '1.2',
          contrato: 'render-scene/1.2',
          previa: modo.hostNativo ? 'none' : 'ws',
          nativo: modo.hostNativo,
        };
      case 'render_auth_proof':
        return `prova:${String(args.rotulo)}`;
      case 'render_status':
        return { rodando: true, porta: 43283, saida: null, stderr: [] };
      case 'render_gravar_textura': {
        const bytes = base64ToBytes(String(args.dados));
        return { caminho: String(args.nome), blake3: createHash('sha256').update(bytes).digest('hex') };
      }
      default:
        return null;
    }
  };

  class SidecarFalso {
    readyState = 0;
    binaryType = 'blob';
    private ouvintes = new Map<string, Ouvinte[]>();
    private cena = false;
    private settings = false;
    private apresentado = false;

    constructor(_url: string) {
      registro.conexoes += 1;
      setTimeout(() => {
        this.readyState = 1;
        this.emitir('open', {});
        this.entregar({
          t: 'hello',
          seq: 1,
          protocol: { min: '1.1', max: '1.2' },
          manifest: { version: '0.1.0' },
          auth: { nonce: 'nonce-do-plugin' },
          render: { protocol: '1.2', contract: 'render-scene/1.2', preview: modo.hostNativo ? 'none' : 'ws', features: [] },
        });
      }, 0);
    }

    addEventListener(tipo: string, ouvinte: Ouvinte): void {
      this.ouvintes.set(tipo, [...(this.ouvintes.get(tipo) ?? []), ouvinte]);
    }

    removeEventListener(tipo: string, ouvinte: Ouvinte): void {
      this.ouvintes.set(tipo, (this.ouvintes.get(tipo) ?? []).filter((f) => f !== ouvinte));
    }

    close(codigo = 1000, motivo = ''): void {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emitir('close', { code: codigo, reason: motivo });
    }

    send(dados: unknown): void {
      if (typeof dados !== 'string') return;
      const mensagem = JSON.parse(dados) as Record<string, unknown>;
      registro.enviadas.push(mensagem);
      if (mensagem.t === 'auth') {
        setTimeout(() => this.entregar({ t: 'auth.ok', proof: 'prova:hestia-plugin' }), 0);
        return;
      }
      if (mensagem.t === 'scene.snapshot') this.cena = true;
      if (mensagem.t === 'render.settings.set') this.settings = true;
      if (!modo.apresentarQuadro || this.apresentado || !this.cena || !this.settings) return;
      this.apresentado = true;
      // O primeiro quadro sai depois de a cena/settings entrarem (aqui, um tique do laço do sidecar).
      setTimeout(() => {
        if (modo.hostNativo) {
          emitirTauri('render:state', { mode: 'interactive', samples: 1, targetSamples: 64 });
        } else {
          this.emitir('message', { data: quadroWsBytes(1) });
        }
      }, 5);
    }

    private entregar(mensagem: unknown): void {
      this.emitir('message', { data: JSON.stringify(mensagem) });
    }

    private emitir(tipo: string, evento: unknown): void {
      for (const ouvinte of this.ouvintes.get(tipo) ?? []) ouvinte(evento);
    }
  }

  const g = globalThis as Record<string, unknown>;
  const anteriores = { ws: g.WebSocket, internals: g.__TAURI_INTERNALS__, tauri: g.__TAURI__ };
  g.WebSocket = SidecarFalso;
  g.__TAURI_INTERNALS__ = { invoke };
  g.__TAURI__ = {
    event: {
      listen: async (evento: string, ouvinte: Ouvinte): Promise<() => void> => {
        const set = ouvintesTauri.get(evento) ?? new Set();
        set.add(ouvinte);
        ouvintesTauri.set(evento, set);
        return () => {
          set.delete(ouvinte);
        };
      },
    },
  };
  return {
    registro,
    emitirTauri,
    limpar: () => {
      g.WebSocket = anteriores.ws;
      g.__TAURI_INTERNALS__ = anteriores.internals;
      g.__TAURI__ = anteriores.tauri;
    },
  };
}

function apresentadorFalso(): ApresentadorPrevia & { quadros: number } {
  const falso = {
    quadros: 0,
    descricao: 'falso',
    desenhar() {
      falso.quadros += 1;
      return true;
    },
    redimensionar: () => undefined,
    destruir: () => undefined,
  };
  return falso as unknown as ApresentadorPrevia & { quadros: number };
}

/**
 * O que o `RenderStage` faz ao montar, sem React: `renderNativo()` decide entre a ponte dos eventos do host (nativo) e o
 * controlador sobre o canvas (ws). Se o host responder depois (`assinarRenderNativo`), o efeito roda de novo.
 */
function montarPalco(integ: IntegracaoRenderView): { desmontar(): void; quadrosDesenhados(): number } {
  const sessao = integ.sessao();
  const tela = apresentadorFalso();
  let desfazer: () => void = () => undefined;
  const montar = (): void => {
    desfazer();
    if (renderNativo()) {
      desfazer = criarPonteEventosNativos({
        entrada: () => null,
        retangulo: () => null,
        aoEstado: () => undefined,
        aoStats: () => undefined,
        ...alvoQuadroNativo(() => sessao),
      });
      return;
    }
    const controlador = criarApresentacaoDesktop({
      canal: 'ws',
      largura: 8,
      altura: 2,
      apresentador: tela,
      sessao,
      aoFps: () => undefined,
      viewId: 'render',
    });
    controlador.iniciar();
    desfazer = () => controlador.parar();
  };
  montar();
  const parar = assinarRenderNativo(montar);
  return {
    desmontar: () => {
      parar();
      desfazer();
    },
    quadrosDesenhados: () => tela.quadros,
  };
}

/** Avança o relógio falso em passos de 10 ms até `cond` (devolve o tempo simulado gasto). */
async function avancarAte(cond: () => boolean, limiteMs: number): Promise<number> {
  let gasto = 0;
  await vi.advanceTimersByTimeAsync(0);
  while (!cond() && gasto < limiteMs) {
    await vi.advanceTimersByTimeAsync(10);
    gasto += 10;
  }
  return gasto;
}

function reiniciarProjeto(): void {
  useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
  editor.load(createEmptyProject(), 'fluxo.hestia.json');
  editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  useRenderView.setState({
    gallery: false,
    navMode: 'orbit',
    paused: false,
    state: 'idle',
    backend: 'absent',
    message: null,
    elements: null,
    capacidades: capacidadesPadrao('desktop'),
    actions: null,
  });
}

let integ: IntegracaoRenderView | null = null;
let bordas: ReturnType<typeof instalarBordas> | null = null;
let palco: ReturnType<typeof montarPalco> | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  esquecerSupervisor('render');
  reiniciarProjeto();
});

afterEach(async () => {
  palco?.desmontar();
  palco = null;
  integ?.destruir();
  integ = null;
  await vi.advanceTimersByTimeAsync(50);
  esquecerSupervisor('render');
  bordas?.limpar();
  bordas = null;
  definirRenderNativoParaTeste(null);
  vi.useRealTimers();
});

describe('fluxo até o primeiro frame (sem GPU)', () => {
  /** Pré-aquece como o app (após abrir o projeto) e deixa o sidecar pronto antes de abrir a aba. */
  async function preaquecer(): Promise<void> {
    integ!.agendarPreAquecimento();
    await vi.advanceTimersByTimeAsync(ATRASO_PREAQUECIMENTO_MS + 20);
    await avancarAte(() => integ!.estadoPreAquecimento() === 'pronto', 1_000);
    expect(integ!.estadoPreAquecimento()).toBe('pronto');
  }

  it('modo ws (sidecar): pré-aquece → abre → cena e settings → quadro binário → preview em < 2 s', async () => {
    definirRenderNativoParaTeste(false);
    bordas = instalarBordas({ hostNativo: false, apresentarQuadro: true });
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    await preaquecer();
    expect(bordas.registro.comandos.filter((c) => c === 'render_spawn')).toHaveLength(1);

    integ.abrir();
    palco = montarPalco(integ);
    const gasto = await avancarAte(() => useRenderView.getState().state === 'preview' || useRenderView.getState().state === 'error', 5_000);

    const tipos = bordas.registro.enviadas.map((m) => String(m.t));
    expect(tipos).toContain('welcome');
    expect(tipos).toContain('scene.snapshot');
    expect(tipos).toContain('render.settings.set');
    expect(tipos.indexOf('welcome')).toBeLessThan(tipos.indexOf('scene.snapshot'));
    expect(useRenderView.getState().message).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    expect(integ.sessao()).toBeDefined();
    expect(palco.quadrosDesenhados()).toBeGreaterThanOrEqual(1);
    expect(gasto).toBeLessThan(ATE_PRIMEIRO_FRAME_MAX_MS);
    // O pré-aquecimento foi reaproveitado: uma única conexão e um único spawn.
    expect(bordas.registro.conexoes).toBe(1);
    expect(bordas.registro.comandos.filter((c) => c === 'render_spawn')).toHaveLength(1);
  });

  it('modo nativo (host com janela): sem canvas, o primeiro render:state reconhece o frame → preview em < 2 s', async () => {
    definirRenderNativoParaTeste(true);
    bordas = instalarBordas({ hostNativo: true, apresentarQuadro: true });
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    await preaquecer();
    expect(renderNativo()).toBe(true);

    integ.abrir();
    palco = montarPalco(integ);
    const gasto = await avancarAte(() => useRenderView.getState().state === 'preview' || useRenderView.getState().state === 'error', 5_000);

    const tipos = bordas.registro.enviadas.map((m) => String(m.t));
    expect(tipos).toContain('scene.snapshot');
    expect(tipos).toContain('render.settings.set');
    expect(useRenderView.getState().message).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    // Nenhum pixel no fio, nenhum canvas: o único sinal de frame é o evento do host.
    expect(palco.quadrosDesenhados()).toBe(0);
    expect(gasto).toBeLessThan(ATE_PRIMEIRO_FRAME_MAX_MS);
  });

  it('regressão do app de teste: interface pede nativo mas o host sobe o sidecar (ws) → volta ao canvas e o frame chega', async () => {
    definirRenderNativoParaTeste(true);
    bordas = instalarBordas({ hostNativo: false, apresentarQuadro: true });
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    await preaquecer();
    // O `render_spawn` já disse `nativo: false`: a opção da interface deixa de valer.
    expect(renderNativo()).toBe(false);

    integ.abrir();
    palco = montarPalco(integ);
    const gasto = await avancarAte(() => useRenderView.getState().state === 'preview' || useRenderView.getState().state === 'error', 5_000);

    expect(useRenderView.getState().message).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    expect(palco.quadrosDesenhados()).toBeGreaterThanOrEqual(1);
    expect(gasto).toBeLessThan(ATE_PRIMEIRO_FRAME_MAX_MS);
  });

  it('sem pré-aquecimento e nativo pedido com host em ws: o palco monta nativo, o host responde e o palco troca para o canvas', async () => {
    definirRenderNativoParaTeste(true);
    bordas = instalarBordas({ hostNativo: false, apresentarQuadro: true });
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    expect(renderNativo()).toBe(true);

    integ.abrir();
    palco = montarPalco(integ);
    const gasto = await avancarAte(() => useRenderView.getState().state === 'preview' || useRenderView.getState().state === 'error', 5_000);

    expect(renderNativo()).toBe(false);
    expect(useRenderView.getState().message).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    expect(gasto).toBeLessThan(ATE_PRIMEIRO_FRAME_MAX_MS);
  });

  it('o host que nunca apresenta quadro continua em preparing e só falha no teto de 60 s (o teste de timeout não some)', async () => {
    definirRenderNativoParaTeste(true);
    bordas = instalarBordas({ hostNativo: true, apresentarQuadro: false });
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    await preaquecer();
    integ.abrir();
    palco = montarPalco(integ);
    await avancarAte(() => false, 59_000);
    expect(useRenderView.getState().state).toBe('preparing');
    await avancarAte(() => useRenderView.getState().state === 'error', 3_000);
    expect(useRenderView.getState().state).toBe('error');
    expect(String(useRenderView.getState().message)).toContain('primeiro frame');
    // Salvaguarda: o host mudo (sem `pong`) foi reiniciado UMA vez (a ~24 s) e o reinício não estendeu o teto de 60 s.
    expect(bordas.registro.comandos.filter((c) => c === 'render_stop')).toHaveLength(1);
    expect(bordas.registro.comandos.filter((c) => c === 'render_spawn')).toHaveLength(2);
  });
});

