/**
 * Teste E2E sem GPU do fluxo de captura em blocos (Stage 5):
 * prévia limpa (sem pathtrace em repouso) → pedido de captura → passada coarse + blocos progressivos →
 * OIDN (`denoising`) → `render.job.done` → quadro final exibido sobre a prévia (`completedCapture`),
 * ações "Salvar" / "Abrir na galeria" / "Voltar à prévia" (some ao mover a câmera) e cancelamento imediato.
 */
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base64ToBytes, createEmptyProject, makeWall } from '@hestia/model';
import { cleanRenderSettings, renderSettingsHash } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { useOptionalComponents } from '../../editor/optionalComponents.ts';
import { definirRenderNativoParaTeste } from '../../editor/recursos.ts';
import {
  abrirGaleriaRender,
  capacidadesPadrao,
  limparCapturaConcluidaRender,
  useRenderView,
} from '../../editor/renderView.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { CaptureProgressBar } from '../../ui/render/CaptureProgressBar.tsx';
import { ResultadoCaptura } from '../../ui/render/ResultadoCaptura.tsx';
import { criarHostGaleria } from '../../ui/render/galeria/host.ts';
import { criarApresentacaoDesktop } from '../present/desktop.ts';
import type { ApresentadorPrevia } from '../present/frame.ts';
import { esquecerSupervisor } from '../supervisor.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

type Ouvinte = (evento: unknown) => void;

const PNG_FAKE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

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

interface RegistroFluxo {
  enviadas: Record<string, unknown>[];
  comandos: { cmd: string; args: Record<string, unknown> }[];
  ultimoSidecar: SidecarCapturaFalso | null;
}

class SidecarCapturaFalso {
  readyState = 0;
  binaryType = 'blob';
  private ouvintes = new Map<string, Ouvinte[]>();
  private cena = false;
  private settings = false;
  private previewEnviado = false;
  private frameSeq = 1;
  settingsHash = 'h-captura-blocos';

  constructor(private readonly reg: RegistroFluxo, public readonly autoConcluirStill: boolean) {
    reg.ultimoSidecar = this;
    setTimeout(() => {
      this.readyState = 1;
      this.emitir('open', {});
      this.entregar({
        t: 'hello',
        seq: 1,
        protocol: { min: '1.1', max: '1.2' },
        manifest: { version: '0.1.0' },
        auth: { nonce: 'nonce-cb' },
        render: { protocol: '1.2', contract: 'render-scene/1.2', preview: 'ws', features: ['ai-denoise'] },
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
    const msg = JSON.parse(dados) as Record<string, unknown>;
    this.reg.enviadas.push(msg);
    if (msg.t === 'auth') {
      setTimeout(() => this.entregar({ t: 'auth.ok', proof: 'prova:hestia-plugin' }), 0);
      return;
    }
    if (msg.t === 'scene.snapshot') this.cena = true;
    if (msg.t === 'render.settings.set') {
      this.settings = true;
      this.settingsHash = renderSettingsHash(cleanRenderSettings(msg.settings as Parameters<typeof cleanRenderSettings>[0]));
    }
    if (!this.previewEnviado && this.cena && this.settings) {
      this.previewEnviado = true;
      setTimeout(() => this.emitirQuadro(), 5);
    }
    if (msg.t === 'render.still.request') {
      const jobId = String(msg.jobId);
      const rev = typeof msg.sceneRevision === 'number' ? msg.sceneRevision : 1;
      const hash = typeof msg.settingsHash === 'string' ? msg.settingsHash : this.settingsHash;
      setTimeout(() => {
        this.entregar({ t: 'render.job.accepted', jobId, kind: 'still', sceneRevision: rev });
      }, 5);
      if (this.autoConcluirStill) {
        setTimeout(() => {
          this.emitirQuadro(); // Pass 0 coarse
          this.entregar({ t: 'render.job.progress', jobId, phase: 'rendering', fraction: 0.25, done: 16, total: 64 });
        }, 15);
        setTimeout(() => {
          this.emitirQuadro(); // Bloco centro
          this.entregar({ t: 'render.job.progress', jobId, phase: 'rendering', fraction: 0.65, done: 42, total: 64 });
        }, 25);
        setTimeout(() => {
          this.emitirQuadro(); // Último bloco
          this.entregar({ t: 'render.job.progress', jobId, phase: 'denoising', fraction: 0.92, done: 64, total: 64 });
        }, 150);
        setTimeout(() => {
          this.entregar({
            t: 'render.job.done',
            jobId,
            kind: 'still',
            sceneRevision: rev,
            settingsHash: hash,
            seed: 42,
            frameIndex: 0,
            outputs: [
              {
                kind: 'final',
                format: 'png',
                path: '/renders/captura_blocos_01.png',
                width: 1920,
                height: 1080,
                bytes: PNG_FAKE.byteLength,
                hash: `blake3:${'a'.repeat(64)}`,
              },
            ],
            stats: { ms: 8400, wallMs: 8400, oidnMs: 420, samples: 16, backend: 'vulkan' },
          });
        }, 250);
      } else {
        setTimeout(() => {
          this.emitirQuadro();
          this.entregar({ t: 'render.job.progress', jobId, phase: 'rendering', fraction: 0.2, done: 12, total: 64 });
        }, 15);
      }
      return;
    }
    if (msg.t === 'render.cancel') {
      const jobId = String(msg.jobId);
      setTimeout(() => {
        this.entregar({ t: 'render.job.error', jobId, code: 'cancelled', message: 'cancelado pelo usuario', retryable: false });
      }, 5);
    }
  }

  emitirQuadro(): void {
    this.frameSeq += 1;
    this.emitir('message', { data: quadroWsBytes(this.frameSeq) });
  }

  private entregar(mensagem: Record<string, unknown>): void {
    this.emitir('message', { data: JSON.stringify(mensagem) });
  }

  private emitir(tipo: string, evento: unknown): void {
    for (const ouvinte of this.ouvintes.get(tipo) ?? []) ouvinte(evento);
  }
}

function instalarAmbiente(autoConcluirStill = true): { reg: RegistroFluxo; limpar(): void } {
  const reg: RegistroFluxo = { enviadas: [], comandos: [], ultimoSidecar: null };
  const invoke = async (cmd: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    reg.comandos.push({ cmd, args });
    switch (cmd) {
      case 'render_spawn':
        return { pid: 9001, porta: 44100, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'ws', nativo: false };
      case 'render_auth_proof':
        return `prova:${String(args.rotulo)}`;
      case 'render_status':
        return { rodando: true, porta: 44100, saida: null, stderr: [] };
      case 'render_preparar_pasta_saida':
        return { dir: '/renders', fallback: false };
      case 'render_pasta_saida_padrao':
      case 'render_pasta_capturas':
        return '/renders';
      case 'render_ler_captura':
        return PNG_FAKE;
      case 'render_salvar_captura_como':
        return `/export/${String(args.imagem)}`;
      case 'render_gravar_metadados':
        return null;
      case 'render_gravar_textura': {
        const bytes = base64ToBytes(String(args.dados));
        return { caminho: String(args.nome), blake3: createHash('sha256').update(bytes).digest('hex') };
      }
      case 'optional_components_list':
        return [
          {
            id: 'oidn',
            supported: true,
            installed: true,
            bundled: true,
            busy: false,
            version: '2.3.3',
            sizeEstimateMb: 48,
            license: 'Apache-2.0',
            phase: 'installed',
            downloadedBytes: 0,
            totalBytes: null,
            percent: 100,
            libDir: '/app/resources/oidn',
            licensePresent: true,
            error: null,
          },
        ];
      default:
        return null;
    }
  };

  class WsMock extends SidecarCapturaFalso {
    constructor(_url: string) {
      super(reg, autoConcluirStill);
    }
  }

  const g = globalThis as Record<string, unknown>;
  const prev = { ws: g.WebSocket, internals: g.__TAURI_INTERNALS__, tauri: g.__TAURI__, fetch: g.fetch };
  // Sem rede: a captura espera as texturas, e o relógio simulado gasta o limite em dezenas de ms reais. Um download de
  // verdade (catálogo no GitHub Pages) fazia o teste depender da velocidade da internet da máquina.
  g.fetch = async () => {
    throw new TypeError('sem rede no teste');
  };
  g.WebSocket = WsMock;
  g.__TAURI_INTERNALS__ = { invoke };
  g.__TAURI__ = { event: { listen: async () => () => undefined } };
  return {
    reg,
    limpar: () => {
      g.WebSocket = prev.ws;
      g.__TAURI_INTERNALS__ = prev.internals;
      g.__TAURI__ = prev.tauri;
      g.fetch = prev.fetch;
    },
  };
}

function montarPalcoWs(integ: IntegracaoRenderView): { desmontar(): void; quadrosDesenhados(): number } {
  const sessao = integ.sessao();
  const falso = {
    quadros: 0,
    descricao: 'falso-blocos',
    desenhar() {
      falso.quadros += 1;
      return true;
    },
    redimensionar: () => undefined,
    destruir: () => undefined,
  };
  const controlador = criarApresentacaoDesktop({
    canal: 'ws',
    largura: 8,
    altura: 2,
    apresentador: falso as unknown as ApresentadorPrevia,
    sessao,
    aoFps: () => undefined,
    viewId: 'render',
  });
  controlador.iniciar();
  return { desmontar: () => controlador.parar(), quadrosDesenhados: () => falso.quadros };
}

async function avancarAte(cond: () => boolean, limiteMs = 5_000): Promise<void> {
  let t = 0;
  await vi.advanceTimersByTimeAsync(0);
  while (!cond() && t < limiteMs) {
    await vi.advanceTimersByTimeAsync(10);
    t += 10;
  }
  if (!cond()) {
    const { state, capture, captureError } = useRenderView.getState();
    throw new Error(`condição não atingida em ${limiteMs} ms simulados: ${JSON.stringify({ state, fase: capture?.phase ?? null, captureError })}`);
  }
}

describe('fluxo de captura em blocos com OIDN empacotado (sem GPU)', () => {
  let amb: ReturnType<typeof instalarAmbiente> | null = null;
  let integ: IntegracaoRenderView | null = null;
  let palco: ReturnType<typeof montarPalcoWs> | null = null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    esquecerSupervisor('render');
    definirRenderNativoParaTeste(false);
    useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
    editor.load(createEmptyProject(), 'captura-blocos.hestia.json');
    editor.store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }),
    });
    useRenderView.setState({
      gallery: false,
      navMode: 'orbit',
      paused: false,
      state: 'idle',
      backend: 'absent',
      message: null,
      capture: null,
      completedCapture: null,
      elements: null,
      capacidades: capacidadesPadrao('desktop'),
      actions: null,
    });
  });

  afterEach(async () => {
    useRenderView.getState().registrarAcoes(null);
    palco?.desmontar();
    palco = null;
    integ?.destruir();
    integ = null;
    await vi.advanceTimersByTimeAsync(50);
    esquecerSupervisor('render');
    amb?.limpar();
    amb = null;
    definirRenderNativoParaTeste(null);
    vi.useRealTimers();
  });

  it('prévia limpa → captura → blocos progressivos → denoising → resultado sobre prévia → ações e dismiss por câmera', async () => {
    amb = instalarAmbiente(true);
    await useOptionalComponents.getState().refresh();
    expect(useOptionalComponents.getState().oidn.installed).toBe(true);
    expect(useOptionalComponents.getState().oidn.bundled).toBe(true);

    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    integ.abrir();
    useRenderView.getState().registrarAcoes(integ.acoes());
    palco = montarPalcoWs(integ);
    await avancarAte(() => useRenderView.getState().state === 'preview' || useRenderView.getState().state === 'error');
    expect(useRenderView.getState().message).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    expect(useRenderView.getState().completedCapture).toBeNull();

    const quadrosAntes = palco.quadrosDesenhados();
    useRenderView.getState().actions?.capturar();
    await avancarAte(() => useRenderView.getState().state === 'rendering-still');
    await avancarAte(() => useRenderView.getState().capture?.phase === 'denoising');
    expect(useRenderView.getState().capture?.phase).toBe('denoising');

    await avancarAte(() => useRenderView.getState().completedCapture !== null);
    expect(palco.quadrosDesenhados()).toBeGreaterThan(quadrosAntes);

    const concluida = useRenderView.getState().completedCapture!;
    expect(concluida.fileName).toBe('captura_blocos_01.png');
    expect(concluida.width).toBe(1920);
    expect(concluida.height).toBe(1080);
    expect(concluida.elapsedMs).toBe(8400);

    // Painel ResultadoCaptura renderiza os três controles sem depender de DOM pesado.
    const html = renderToStaticMarkup(createElement(ResultadoCaptura, { capture: concluida }));
    expect(html).toContain('rv-capture-result');
    expect(html).toContain('Salvar');
    expect(html).toContain('Abrir na galeria');
    expect(html).toContain('Voltar à prévia');

    const host = criarHostGaleria();
    const bytes = await host.ler(concluida.fileName);
    expect(bytes).toEqual(PNG_FAKE);
    const destino = await host.salvarComo?.(concluida.fileName);
    expect(destino).toBe('/export/captura_blocos_01.png');

    // Mover a câmera limpa o resultado exibido e volta à prévia.
    useRenderView.getState().actions?.enquadrar();
    expect(useRenderView.getState().completedCapture).toBeNull();

    // Se reabrir por outra ação ou antes de abrir galeria, "Abrir na galeria" e "Voltar à prévia" também limpam.
    useRenderView.setState({ completedCapture: concluida });
    abrirGaleriaRender();
    expect(useRenderView.getState().gallery).toBe(true);
    expect(useRenderView.getState().completedCapture).toBeNull();

    useRenderView.setState({ gallery: false, completedCapture: concluida });
    limparCapturaConcluidaRender();
    expect(useRenderView.getState().completedCapture).toBeNull();
  });

  it('cancelar no meio dos blocos aborta de imediato sem abrir resultado final', async () => {
    amb = instalarAmbiente(false);
    integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    integ.abrir();
    useRenderView.getState().registrarAcoes(integ.acoes());
    palco = montarPalcoWs(integ);
    await avancarAte(() => useRenderView.getState().state === 'preview');

    useRenderView.getState().actions?.capturar();
    await avancarAte(() => useRenderView.getState().capture?.phase === 'rendering');
    // 0.2.8: durante os blocos há UM indicador ("Refinando… NN %", da fração do evento de progresso) e
    // nenhuma linha de amostras acumuladas na faixa.
    const emCurso = useRenderView.getState().capture!;
    const faixa = renderToStaticMarkup(
      createElement(CaptureProgressBar, { captura: emCurso, onCancel: () => undefined, onStopAndSave: () => undefined }),
    );
    expect(faixa).toContain(`Refinando… ${Math.round(emCurso.fraction * 100)} %`);
    expect(faixa.match(/data-testid="capture-refining"/g)).toHaveLength(1);
    expect(faixa).not.toContain('data-testid="capture-samples"');
    useRenderView.getState().actions?.cancelarCaptura?.();
    await avancarAte(() => useRenderView.getState().state === 'preview');

    expect(amb.reg.enviadas.some((m) => m.t === 'render.cancel')).toBe(true);
    expect(useRenderView.getState().completedCapture).toBeNull();
  });
});
