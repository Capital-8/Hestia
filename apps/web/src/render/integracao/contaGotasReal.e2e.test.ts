/**
 * E2E opt-in: CONTA-GOTAS COM DESTAQUE no render REAL (sidecar + `IntegracaoRenderView` + casa de teste), sem a janela do app.
 * Clica (render.pick), liga o destaque no motor, captura os quadros da prévia em PNG e confere verde só no material, contorno,
 * tornar único / substituir / desfazer e desligar. Reaproveita o esquema de `aberturaReal.e2e.test.ts`.
 *
 * Roda só com HESTIA_SIDECAR=<hestia-renderer> (GPU em uso: janela de validação). HESTIA_SHOTS=<pasta> grava os PNG.
 * (Texto original do arquivo copiado:)
 *
 * Simula os comandos Tauri (`render_spawn`, `render_auth_proof`, `render_gravar_textura`...) apontando para o binário
 * do sidecar e roda a mesma `IntegracaoRenderView` do app. O `RenderStage` (React/canvas) não existe aqui: quando chega
 * o primeiro quadro binário o teste avisa a store, como o palco faz depois de pintar.
 *
 * Pegou o travamento de 60 s da B3.6: a primeira cena ia com textura procedural PROVISÓRIA (`proc:...`), o sidecar a
 * recusava inteira (`bad_request`, não fatal) e o primeiro frame nunca chegava. Hoje a cena enviada é saneada
 * (`cenaEnviavel`) e a abertura leva ~1 s.
 *
 * W10 mede as duas aberturas: fria (sem pré-aquecimento) e com o sidecar/cena pré-aquecidos no ocioso. Metas do dono:
 * ≤ 1500 ms sem (caminho frio: oscila com a carga da máquina; medido 870–960 ms) e ≤ 400 ms com (a meta; medido 266 ms).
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
import { deflateSync } from 'node:zlib';
import { base64ToBytes, baseMaterialIdDe, formaMiniaturaDoMaterial, hashMiniaturaMaterial, type Material } from '@hestia/model';
import { converterMaterialParaScene } from '../materiais/paraSceneMaterial.ts';
import { acaoSubstituir, acaoTornarUnico, resumoDoConta } from '../../ui/materiais/contaGotasAcoes.ts';
import { editor } from '../../editor/controller.ts';
import { useRenderView } from '../../editor/renderView.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

const BIN = process.env.HESTIA_SIDECAR ?? '';
const SHOTS = process.env.HESTIA_SHOTS ?? '';
const WS_DETALHE = process.env.HESTIA_DIAG_WS === '1';
const LIMITE_MS = 15_000;
const inicio = Date.now();
const log = (m: string): void => console.log(`[+${((Date.now() - inicio) / 1000).toFixed(2)}s] ${m}`);
/** `WebSocket`/Tauri reais, guardados antes de qualquer troca: cada cenário restaura no fim (sem dublê aninhado). */
const WS_REAL = globalThis.WebSocket;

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

/** Cena montada para um teste: comandos Tauri simulados, sidecar e `apresentar` do primeiro quadro. */
interface Cenario {
  integ: IntegracaoRenderView;
  sidecar: () => Sidecar | null;
  erros: string[];
  quadros: () => number;
  quadro: () => ArrayBuffer | null;
  /** Fecha o que sobrou e mata o processo (sem depender do supervisor). */
  encerrar(): void;
}

function prepararCenario(): Cenario {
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
        const bytes = base64ToBytes(String(args.dados));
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
  let ultimoQuadro: ArrayBuffer | null = null;
  const WsOriginal = WS_REAL as unknown as new (url: string, init?: unknown) => object;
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
          ultimoQuadro = e.data;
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

  editor.newProject('house2');
  const integ = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
  apresentar = () => (integ as unknown as { store: { primeiroFrameApresentado(): void } }).store.primeiroFrameApresentado();
  return {
    integ,
    sidecar: () => sidecar,
    erros,
    quadros: () => quadros,
    quadro: () => ultimoQuadro,
    encerrar: () => {
      integ.destruir();
      (sidecar as Sidecar | null)?.filho.kill();
      // Sem dublê aninhado entre os dois testes: o próximo cenário parte do `WebSocket`/Tauri reais.
      (globalThis as { WebSocket?: unknown }).WebSocket = WS_REAL;
      delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    },
  };
}

/** Abre e espera o estado terminal (`preview`/`error`), devolvendo o tempo e o estado. */
async function abrirEMedir(cenario: Cenario): Promise<{ estado: string; ms: number }> {
  const t0 = Date.now();
  cenario.integ.abrir();
  let estado = '';
  while (Date.now() - t0 < LIMITE_MS) {
    await new Promise((r) => setTimeout(r, 25));
    estado = String((useRenderView.getState() as unknown as { state: unknown }).state);
    if (estado === 'preview' || estado === 'error') break;
  }
  return { estado, ms: Date.now() - t0 };
}


interface Imagem {
  w: number;
  h: number;
  rgba: Uint8Array;
}

/** Quadro `HSR1` do fallback por WebSocket: 32 B de cabeçalho + pixels compactos RGBA (16:9; a escala vem do tamanho do payload). */
function decodificar(buf: ArrayBuffer): Imagem {
  const payload = buf.byteLength - 32;
  const px = payload / 4;
  const w = Math.round(Math.sqrt((px * 16) / 9));
  const h = px / w;
  if (!Number.isInteger(h)) throw new Error(`geometria do quadro não é 16:9 (${payload} B)`);
  return { w, h, rgba: new Uint8Array(buf.slice(32)) };
}

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function png(img: Imagem): Buffer {
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) {
    raw[y * (img.w * 4 + 1)] = 0;
    Buffer.from(img.rgba.buffer, y * img.w * 4, img.w * 4).copy(raw, y * (img.w * 4 + 1) + 1);
  }
  const chunk = (tipo: string, dados: Buffer): Buffer => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(dados.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(corpo));
    return Buffer.concat([len, corpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Pixels "verde do destaque": o canal G domina claramente (cena de teste não tem verde forte). */
function verdes(img: Imagem): number {
  let n = 0;
  for (let i = 0; i < img.rgba.length; i += 4) {
    const r = img.rgba[i]!, g = img.rgba[i + 1]!, b = img.rgba[i + 2]!;
    if (g > r + 40 && g > b + 25 && g > 110) n++;
  }
  return n;
}

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!BIN)('conta-gotas com destaque no render real', () => {
  it('clica, destaca, conta, torna único, substitui, desfaz e desliga', async () => {
    const c = prepararCenario();
    const salvar = (nome: string, img: Imagem): void => {
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        writeFileSync(path.join(SHOTS, `${nome}.png`), png(img));
      }
    };
    const quadroNovo = async (ms = 400): Promise<Imagem> => {
      await esperar(ms);
      const q = c.quadro();
      expect(q, 'sem quadro da prévia').not.toBeNull();
      return decodificar(q!);
    };
    const { estado } = await abrirEMedir(c);
    expect(estado).toBe('preview');
    await esperar(1500);
    const base = await quadroNovo(300);
    salvar('render-casa-base', base);
    log(`quadro ${base.w}x${base.h}, verdes na base=${verdes(base)}`);

    // 1. clique de verdade: render.pick numa grade de pontos até achar um material do projeto
    let hit: Awaited<ReturnType<typeof c.integ.escolherMaterialNoPalco>> = null;
    for (let fy = 0.25; fy <= 0.8 && !hit?.materialId; fy += 0.05) {
      for (let fx = 0.2; fx <= 0.8 && !hit?.materialId; fx += 0.05) hit = await c.integ.escolherMaterialNoPalco(fx, fy);
    }
    expect(hit?.materialId, 'o conta-gotas não achou material no palco').toBeTruthy();
    const mat = baseMaterialIdDe(hit!.materialId!);
    const uso = resumoDoConta(editor.project, mat);
    log(`pick: ${hit!.entityId} material=${mat} -> ${uso.faces} faces em ${uso.elementos} elementos, ${uso.pavimentos} pavimentos`);
    expect(uso.elementos).toBeGreaterThan(0);

    // 2. destaque: pulso (verde forte) e depois contorno + tinta
    const q0 = c.quadros();
    const ligou = c.integ.destacarMaterial(mat, 'pulse');
    log(`destacarMaterial -> ${String(ligou)}`);
    expect(ligou, 'o motor não anunciou a feature highlight').toBe(true);
    let pico = 0;
    let imgPulso: Imagem | null = null;
    for (let i = 0; i < 10; i++) {
      const q = await quadroNovo(100);
      const n = verdes(q);
      if (n >= pico || !imgPulso) {
        pico = n;
        imgPulso = q;
      }
    }
    log(`quadros novos durante o pulso: ${c.quadros() - q0}`);
    salvar('render-conta-gotas-pulso', imgPulso!);
    await esperar(1500);
    const contorno = await quadroNovo(300);
    salvar('render-conta-gotas-contorno', contorno);
    const nContorno = verdes(contorno);
    log(`verdes: base=${verdes(base)} pulso(pico)=${pico} contorno=${nContorno}`);
    expect(pico).toBeGreaterThan(verdes(base) + 800);
    expect(nContorno).toBeGreaterThan(verdes(base) + 400);

    // 3. tornar único (só o elemento clicado): o destaque do material original perde esse elemento
    const alvo = { entityId: hit!.entityId, materialId: mat, origem: hit!.origem };
    const antes = resumoDoConta(editor.project, mat).elementos;
    const res = acaoTornarUnico(editor.store, alvo, 'elemento', (n) => `${n} (cópia)`);
    expect(res.materialId).not.toBeNull();
    await esperar(1500);
    c.integ.destacarMaterial(res.materialId!, 'outline');
    await esperar(1200);
    const unico = await quadroNovo(300);
    salvar('render-conta-gotas-tornar-unico', unico);
    const nUnico = verdes(unico);
    log(`tornar único: ${antes} -> ${resumoDoConta(editor.project, mat).elementos} elementos no original; verdes da cópia=${nUnico}`);
    expect(resumoDoConta(editor.project, res.materialId!).elementos).toBe(1);
    expect(nUnico).toBeLessThan(nContorno);
    editor.undo();
    await esperar(800);
    expect(resumoDoConta(editor.project, mat).elementos).toBe(antes);

    // 4. substituir em todos por outro material do projeto
    const outro = Object.values(editor.project.materials).find((m) => m.id !== mat && resumoDoConta(editor.project, m.id).elementos === 0);
    expect(outro).toBeDefined();
    const sub = acaoSubstituir(editor.store, mat, outro!);
    expect(sub.materialId).toBe(outro!.id);
    log(`substituir: afetados=${sub.afetados}; restam em ${mat}: ${resumoDoConta(editor.project, mat).elementos}; ${outro!.id}: ${resumoDoConta(editor.project, outro!.id).elementos}`);
    await esperar(4000);
    log(`erros do sidecar até aqui: ${c.erros.join(' | ') || 'nenhum'}`);
    c.integ.destacarMaterial(outro!.id, 'outline');
    await esperar(1200);
    const subst = await quadroNovo(300);
    salvar('render-conta-gotas-substituir', subst);
    log(`substituir: ${mat} -> ${outro!.id}; verdes=${verdes(subst)}`);
    expect(resumoDoConta(editor.project, mat).elementos).toBe(0);
    expect(verdes(subst)).toBeGreaterThan(verdes(base) + 400);
    editor.undo();
    await esperar(800);
    expect(resumoDoConta(editor.project, mat).elementos).toBe(antes);

    // 5. desligar: o verde some
    c.integ.destacarMaterial(null);
    await esperar(1500);
    const fim = await quadroNovo(300);
    salvar('render-conta-gotas-desligado', fim);
    log(`desligado: verdes=${verdes(fim)}`);
    expect(verdes(fim)).toBeLessThan(verdes(base) + 150);

    c.integ.fechar();
    c.encerrar();
    expect(c.erros, c.erros.join(' | ')).toEqual([]);
  }, 180_000);

  it('miniaturas do motor (esfera, pano, placa) chegam pela fila com o hash da UI', async () => {
    const c = prepararCenario();
    const { estado } = await abrirEMedir(c);
    expect(estado).toBe('preview');
    const fila = c.integ.filaEsferas();
    const ms = editor.project.materials;
    const achar = (re: RegExp) => Object.values(ms).find((m) => re.test(`${m.id} ${m.name}`.toLowerCase()));
    const amostras = [achar(/tinta/), achar(/madeira|carvalho/), achar(/tecido|veludo|linho/) ?? achar(/reboco/)].filter(Boolean) as Material[];
    expect(amostras.length).toBeGreaterThanOrEqual(2);
    const pedidos = amostras.map((m) => {
      const forma = formaMiniaturaDoMaterial(m);
      const hash = hashMiniaturaMaterial(m);
      const bundle = converterMaterialParaScene(editor.project, m)!;
      fila.solicitar({ hash, size: 96, material: bundle.material as unknown as Record<string, unknown>, textures: bundle.textures as unknown as Array<Record<string, unknown>>, ...(forma !== 'sphere' ? { forma } : {}) });
      return { m, hash, forma };
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 30_000 && pedidos.some((p) => !fila.obterUrl(p.hash, 96))) await esperar(200);
    for (const p of pedidos) {
      const url = fila.obterUrl(p.hash, 96);
      log(`miniatura ${p.m.id} (${p.forma}): ${url ? `${url.length} B de data URL` : 'NÃO CHEGOU'}`);
      expect(url, `miniatura de ${p.m.id}`).toMatch(/^data:image\/png;base64,/);
      if (SHOTS && url) {
        mkdirSync(SHOTS, { recursive: true });
        writeFileSync(path.join(SHOTS, `miniatura-motor-${p.forma}-${p.m.id}.png`), Buffer.from(url.split(',')[1]!, 'base64'));
      }
    }
    const urls = new Set(pedidos.map((p) => fila.obterUrl(p.hash, 96)));
    expect(urls.size).toBe(pedidos.length);
    c.integ.fechar();
    c.encerrar();
    expect(c.erros, c.erros.join(' | ')).toEqual([]);
  }, 120_000);
});
