/**
 * E2E opt-in: abre o render com o SIDECAR REAL e um projeto REAL, sem a janela do app.
 *
 * Simula os comandos Tauri (`render_spawn`, `render_auth_proof`, `render_gravar_textura`...) apontando para o binário
 * do sidecar e roda a mesma `IntegracaoRenderView` do app. O `RenderStage` (React/canvas) não existe aqui: quando chega
 * o primeiro quadro binário o teste avisa a store, como o palco faz depois de pintar.
 *
 * Pegou o travamento de 60 s da B3.6: a primeira cena ia com textura procedural PROVISÓRIA (`proc:...`), o sidecar a
 * recusava inteira (`bad_request`, não fatal) e o primeiro frame nunca chegava. Hoje a cena enviada é saneada
 * (`cenaEnviavel`) e a abertura leva ~1 s.
 *
 * Roda só com as variáveis: HESTIA_SIDECAR=<binário hestia-renderer> HESTIA_PROJETO_JSON=<projeto .json> (GPU em uso:
 * é teste da janela de validação). Opcional: HESTIA_DIAG_WS=1 registra cada mensagem do WebSocket.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateProject } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useRenderView } from '../../editor/renderView.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

const BIN = process.env.HESTIA_SIDECAR ?? '';
const PROJETO = process.env.HESTIA_PROJETO_JSON ?? '';
const WS_DETALHE = process.env.HESTIA_DIAG_WS === '1';
const LIMITE_MS = 15_000;
const inicio = Date.now();
const log = (m: string): void => console.log(`[+${((Date.now() - inicio) / 1000).toFixed(2)}s] ${m}`);

interface Sidecar {
  filho: ChildProcess;
  porta: number;
  pid: number;
  pronto: Record<string, unknown>;
}

function subirSidecar(texturas: string, tokenArquivo: string, aoLinha: (t: string, v: Record<string, unknown>) => void): Promise<Sidecar> {
  return new Promise((resolve, reject) => {
    const filho = spawn(BIN, ['--port', '0', '--parent-pid', String(process.pid), '--log-level', 'info', '--allow-origin', 'tauri://localhost'], {
      env: { ...process.env, HESTIA_TEXTURE_ROOTS: texturas, HESTIA_RENDERER_TOKEN_FILE: tokenArquivo },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    filho.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const linha = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const v = JSON.parse(linha) as Record<string, unknown>;
          aoLinha(String(v.t), v);
          if (v.t === 'ready') resolve({ filho, porta: Number(v.port), pid: Number(v.pid), pronto: v });
          if (v.t === 'fatal') reject(new Error(String(v.message)));
        } catch {
          // linha que não é JSON
        }
      }
    });
    filho.stderr?.on('data', (d: Buffer) => log(`sidecar-stderr ${d.toString().trim().slice(0, 240)}`));
    setTimeout(() => reject(new Error('o sidecar não publicou `ready` em 10 s')), 10_000).unref();
  });
}

describe.skipIf(!BIN || !PROJETO)('abertura real do render (sidecar e projeto reais)', () => {
  it('chega ao primeiro frame de prévia sem travar', async () => {
    const base = mkdtempSync(path.join(tmpdir(), 'hestia-e2e-'));
    const texturas = path.join(base, 'texturas');
    mkdirSync(texturas, { recursive: true });
    const tokenArquivo = path.join(base, 'token');
    let tokenCaminho = tokenArquivo;
    let sidecar: Sidecar | null = null;
    const erros: string[] = [];

    const invoke = async (cmd: string, args: Record<string, unknown> = {}): Promise<unknown> => {
      switch (cmd) {
        case 'render_spawn': {
          sidecar = await subirSidecar(texturas, tokenArquivo, (t, v) => {
            if (t === 'token_created' && typeof v.path === 'string') tokenCaminho = v.path;
            if (t === 'refused') erros.push(`sidecar recusou a conexão: ${JSON.stringify(v)}`);
          });
          const { pid, porta, pronto } = sidecar;
          return { pid, porta, protocolo: String(pronto.protocol ?? '1.2'), contrato: String(pronto.contract ?? 'render-scene/1.2'), previa: String(pronto.preview ?? 'none') };
        }
        case 'render_auth_proof': {
          const token = readFileSync(tokenCaminho, 'utf8').trim();
          return createHmac('sha256', token).update(`${String(args.rotulo)}|${String(args.noncePlugin)}|${String(args.nonceHost)}`).digest('base64');
        }
        case 'render_status': {
          const s = sidecar as Sidecar | null;
          return { rodando: s !== null && s.filho.exitCode === null, porta: s?.porta ?? null, saida: s?.filho.exitCode ?? null, stderr: [] };
        }
        case 'render_stop':
          (sidecar as Sidecar | null)?.filho.kill();
          return undefined;
        case 'render_pasta_saida_padrao':
          return base;
        case 'render_gravar_textura': {
          const bytes = Uint8Array.from(args.bytes as number[]);
          writeFileSync(path.join(texturas, String(args.nome)), bytes);
          return { caminho: String(args.nome), blake3: createHash('sha256').update(bytes).digest('hex') };
        }
        case 'render_diag':
          log(`FRONT ${String(args.linha)}`);
          return undefined;
        default:
          throw new Error(`comando Tauri não simulado: ${cmd}`);
      }
    };

    let apresentar: (() => void) | null = null;
    let quadros = 0;
    const WsOriginal = globalThis.WebSocket as unknown as new (url: string, init?: unknown) => object;
    // O webview real manda `Origin: tauri://localhost`; o WebSocket do Node não manda nada por padrão.
    (globalThis as { WebSocket?: unknown }).WebSocket = class extends WsOriginal {
      constructor(url: string, protocolos?: string | string[]) {
        super(url, { protocols: protocolos, headers: { Origin: 'tauri://localhost' } });
        const self = this as unknown as { addEventListener(t: string, f: (e: { data?: unknown }) => void): void; send(d: unknown): void };
        self.addEventListener('message', (e) => {
          const texto = typeof e.data === 'string' ? e.data : '';
          if (texto.includes('"t":"error"')) erros.push(`sidecar respondeu erro: ${texto.slice(0, 300)}`);
          if (WS_DETALHE) log(`WS<- ${texto ? texto.slice(0, 220) : '<binário>'}`);
          if (e.data instanceof ArrayBuffer && e.data.byteLength > 1_000_000) {
            quadros += 1;
            if (quadros === 1) queueMicrotask(() => apresentar?.());
          }
        });
        if (WS_DETALHE) {
          const envio = self.send.bind(self);
          self.send = (d: unknown): void => {
            log(`WS-> ${String(d).slice(0, 220)}`);
            envio(d);
          };
        }
      }
    };
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };

    editor.load(migrateProject(JSON.parse(readFileSync(PROJETO, 'utf8'))), 'real.hestia.json');
    const integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    apresentar = () => (integ as unknown as { store: { primeiroFrameApresentado(): void } }).store.primeiroFrameApresentado();
    const t0 = Date.now();
    integ.abrir();
    let estado = '';
    while (Date.now() - t0 < LIMITE_MS) {
      await new Promise((r) => setTimeout(r, 25));
      estado = String((useRenderView.getState() as unknown as { state: unknown }).state);
      if (estado === 'preview' || estado === 'error') break;
    }
    const ms = Date.now() - t0;
    log(`abertura: estado=${estado} em ${ms} ms, quadros recebidos=${quadros}`);
    integ.fechar();
    (sidecar as Sidecar | null)?.filho.kill();
    expect(erros, erros.join(' | ')).toEqual([]);
    expect(estado).toBe('preview');
    expect(ms).toBeLessThan(LIMITE_MS);
  }, 60_000);
});
