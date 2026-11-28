/**
 * Pedido de still e progresso (F1.12): pins, allowlist sem pixels, progresso monotônico ≤10 Hz.
 */

import { describe, expect, it } from 'vitest';
import { renderSettingsHash, validateMessageShape, type JobProgressMsg } from '@hestia/plugin-api';
import {
  basenamePadrao,
  conferirDone,
  contemPixel,
  montarOutputSpec,
  montarPedidoStill,
  novoJobId,
  RastreadorProgresso,
  PROGRESSO_INTERVALO_MS,
} from './job.ts';
import { CAMERA_TESTE, SETTINGS_TESTE } from './testkit.ts';
import pixelsFixture from '../../../../../tests/render/fixtures/protocol.pixels.json';

const RASCUNHO = { width: 1920, height: 1080, formats: ['png' as const], samples: 32 as const, alpha: false, dir: '/tmp/render', basename: 'teste' };

function pins() {
  return {
    sceneRevision: 3,
    cameraRev: 7,
    settingsRev: 2,
    settingsHash: renderSettingsHash(SETTINGS_TESTE),
    camera: CAMERA_TESTE,
    settings: SETTINGS_TESTE,
    output: montarOutputSpec(RASCUNHO),
  };
}

const progresso = (phase: string, extra: Partial<JobProgressMsg> = {}): JobProgressMsg => ({
  t: 'render.job.progress',
  jobId: 'j-1',
  phase,
  ...extra,
});

describe('montarOutputSpec', () => {
  it('usa a combinação válida sem layers e exige pasta no desktop', () => {
    const spec = montarOutputSpec(RASCUNHO);
    expect(spec).toMatchObject({ width: 1920, height: 1080, formats: ['png'], samples: 32, layers: [], layerFormat: 'exr', objectIdMap: false, dir: '/tmp/render' });
    expect(() => montarOutputSpec({ ...RASCUNHO, dir: undefined })).toThrowError(/pasta de saída/);
    expect(() => montarOutputSpec({ ...RASCUNHO, width: 100 })).toThrowError(/320/);
    expect(() => montarOutputSpec({ ...RASCUNHO, width: 9000 })).toThrowError(/8192/);
    expect(() => montarOutputSpec({ ...RASCUNHO, formats: [] })).toThrowError(/formato/);
  });

  it('no perfil web não exige dir e recusa acima de 4096 px', () => {
    expect(montarOutputSpec({ ...RASCUNHO, dir: undefined }, 'web').dir).toBeUndefined();
    expect(() => montarOutputSpec({ ...RASCUNHO, width: 5000 }, 'web')).toThrowError(/limite web/);
  });
});

describe('montarPedidoStill', () => {
  it('monta o request pinado e passa na forma do fio', () => {
    const pedido = montarPedidoStill('j-1', pins());
    const issues = validateMessageShape('render.still.request', { ...pedido }, 'desktop', pedido.settingsHash);
    expect(issues).toEqual([]);
    expect(pedido).toMatchObject({
      t: 'render.still.request',
      jobId: 'j-1',
      sceneRevision: 3,
      cameraRev: 7,
      settingsRev: 2,
      deterministic: true,
      seed: 42,
      deadlineMs: 300_000,
    });
    expect(pedido.settingsHash).toBe(renderSettingsHash(SETTINGS_TESTE));
  });

  it('não carrega pixel nem `data:image` (T-V1-010)', () => {
    const pedido = montarPedidoStill('j-1', pins());
    const texto = JSON.stringify(pedido);
    for (const proibido of ['data:image', '"png":', '"pixels"', '"frame":', '"bitmap"', '"screenshot"', '"image":']) {
      expect(texto).not.toContain(proibido);
    }
    expect(Object.keys(pedido.output)).not.toContain('pixels');
  });

  it('recusa jobId inválido, deadline fora de faixa e hash que não casa', () => {
    expect(() => montarPedidoStill('id com espaço', pins())).toThrowError(/jobId/);
    expect(() => montarPedidoStill('j-1', { ...pins(), deadlineMs: 0 })).toThrowError(/deadlineMs/);
    expect(() => montarPedidoStill('j-1', { ...pins(), settingsHash: `blake3:${'b'.repeat(64)}` })).toThrowError(/settingsHash/);
  });

  it('novoJobId respeita o padrão do protocolo', () => {
    const id = novoJobId(1_763_000_000_000, 42);
    expect(id).toMatch(/^[A-Za-z0-9._:-]{1,64}$/);
    expect(id.startsWith('still-')).toBe(true);
  });
});

describe('RastreadorProgresso', () => {
  it('notifica no máximo 10 Hz e mantém a fração monotônica', () => {
    const rastreador = new RastreadorProgresso();
    let avisos = 0;
    let ultima = 0;
    for (let i = 0; i < 200; i += 1) {
      const agora = i * 5; // 200 mensagens em 1 s
      if (rastreador.atualizar(progresso('rendering', { fraction: 0.2 + i * 0.001 }), agora)) {
        avisos += 1;
        const valor = rastreador.valor()!;
        expect(valor.fraction).toBeGreaterThanOrEqual(ultima);
        ultima = valor.fraction;
      }
    }
    expect(avisos).toBeLessThanOrEqual(11);
    expect(ultima).toBeCloseTo(0.38, 2);
  });

  it('fração para trás e fase anterior são ignoradas', () => {
    const rastreador = new RastreadorProgresso();
    rastreador.atualizar(progresso('rendering', { fraction: 0.6 }), 0);
    expect(rastreador.atualizar(progresso('rendering', { fraction: 0.4 }), 1000)).toBe(false);
    expect(rastreador.valor()!.fraction).toBe(0.6);
    expect(rastreador.atualizar(progresso('preparing', { fraction: 0.7 }), 2000)).toBe(false);
    expect(rastreador.atualizar(progresso('encoding', { fraction: 0.95 }), 2100)).toBe(true);
    expect(rastreador.valor()!.fraction).toBe(0.95);
  });

  it('deriva a fração de done/total pelos pesos das fases', () => {
    const rastreador = new RastreadorProgresso();
    expect(rastreador.atualizar(progresso('rendering', { done: 1, total: 2 }), 0)).toBe(true);
    expect(rastreador.valor()!.fraction).toBeCloseTo(0.53, 2); // 0,20 + 0,66/2
    expect(rastreador.atualizar(progresso('done'), 1)).toBe(true);
    expect(rastreador.valor()!.fraction).toBe(1);
  });

  it('W75 — etapa da preparação é propagada e a troca de etapa fura o limite de 10 Hz', () => {
    const rastreador = new RastreadorProgresso();
    expect(rastreador.atualizar(progresso('preparing', { fraction: 0.08 }), 0)).toBe(true);
    expect(rastreador.valor()!.stage).toBeNull();
    // Mesma fração, etapa nova: é mudança visível.
    expect(rastreador.atualizar(progresso('preparing', { fraction: 0.08, stage: 'pipelines' }), 10)).toBe(true);
    expect(rastreador.valor()).toMatchObject({ stage: 'pipelines', fraction: 0.08 });
    // Repetição da mesma etapa e fração dentro de 100 ms não redesenha.
    expect(rastreador.atualizar(progresso('preparing', { fraction: 0.08, stage: 'pipelines' }), 20)).toBe(false);
    // Nuvens chegam em 30 ms (antes dos 100 ms): a troca de etapa notifica mesmo assim.
    expect(rastreador.atualizar(progresso('preparing', { fraction: 0.10, stage: 'clouds' }), 30)).toBe(true);
    expect(rastreador.valor()!.stage).toBe('clouds');
    // A 1ª amostra limpa a etapa; a UI volta a "Amostras N/M".
    expect(rastreador.atualizar(progresso('rendering', { fraction: 0.53, samplesDone: 1 }), 40)).toBe(true);
    expect(rastreador.valor()).toMatchObject({ phase: 'rendering', stage: null, samplesDone: 1 });
  });

  it('ignora fase desconhecida sem progresso anterior', () => {
    const rastreador = new RastreadorProgresso();
    expect(rastreador.atualizar(progresso('fase-nova', {}), 0)).toBe(false);
    expect(rastreador.valor()).toBeNull();
    expect(PROGRESSO_INTERVALO_MS).toBe(100);
  });
});

describe('conferirDone', () => {
  const hash = renderSettingsHash(SETTINGS_TESTE);
  const arquivo = { kind: 'image', format: 'png', path: '/tmp/render/a.png', width: 1920, height: 1080, bytes: 10, hash: `blake3:${'a'.repeat(64)}` };

  it('aceita done com path/hash/bytes e recusa outputs vazio', () => {
    const base = { t: 'render.job.done', jobId: 'j-1', kind: 'still', sceneRevision: 3, settingsHash: hash, seed: 42, frameIndex: 0, outputs: [arquivo], stats: { ms: 10, backend: 'vulkan' } };
    expect(conferirDone(base, hash)).toEqual([]);
    expect(conferirDone({ ...base, outputs: [] }, hash).length).toBeGreaterThan(0);
    expect(conferirDone({ ...base, outputs: [{ ...arquivo, hash: 'md5:abc' }] }, hash).length).toBeGreaterThan(0);
  });
});

describe('protocol.pixels.json (T-V1-010)', () => {
  it('recusa todo payload de pixel/data:image do fixture', () => {
    expect(pixelsFixture.payloads.length).toBeGreaterThan(0);
    for (const payload of pixelsFixture.payloads) {
      expect(contemPixel(payload)).not.toBeNull();
    }
    expect(contemPixel({ output: montarOutputSpec(RASCUNHO) })).toBeNull();
  });

  it('a allowlist projeta o request sem nenhum campo proibido', () => {
    const pedido = montarPedidoStill('j-1', pins());
    const cru = JSON.parse(JSON.stringify(pedido)) as Record<string, unknown>;
    expect(contemPixel(cru)).toBeNull();
    expect(validateMessageShape('render.still.request', cru, 'desktop', renderSettingsHash(SETTINGS_TESTE))).toEqual([]);
  });
});

describe('basenamePadrao', () => {
  it('gera nome único por segundo, aceito pelo sidecar ([A-Za-z0-9._-])', () => {
    expect(basenamePadrao(new Date(2026, 10, 22, 18, 57, 7))).toBe('render-20261122-185707');
    expect(basenamePadrao(new Date(2026, 10, 22, 18, 57, 8))).not.toBe(basenamePadrao(new Date(2026, 10, 22, 18, 57, 7)));
    expect(/^[A-Za-z0-9._-]{1,120}$/.test(basenamePadrao())).toBe(true);
  });
  it('sem basename no rascunho, o pedido usa o nome padrão e não o fixo "render"', () => {
    expect(montarOutputSpec({ ...RASCUNHO, basename: undefined }).basename).toMatch(/^render-\d{8}-\d{6}$/);
  });
});
