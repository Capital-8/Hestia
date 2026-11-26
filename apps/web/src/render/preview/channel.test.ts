/**
 * Testes do canal de prévia (F1.9): parsing do slot `HSPV`, fallback WS anunciado e contadores
 * de `preview_tearing`/`ws_preview_bytes` (`ARQUITETURA-RUST §3.8`, `§3.5` #8).
 */

import { describe, expect, it } from 'vitest';

import {
  CanalPreviaWebview,
  HSPV_HEADER_BYTES,
  lerCabecalho,
  lerQuadroWs,
  lerSlot,
  nomeSegmentoPrevia,
  nonceDe128Bits,
  strideDe,
  type QuadroPrevia,
  WS_HEADER_BYTES,
} from './channel.ts';

const NOME = nomeSegmentoPrevia(1234, '0123456789abcdef0123456789abcdef');

interface Slot {
  frameId: number;
  writeSeq: number;
  width?: number;
  height?: number;
  magic?: string;
  stride?: number;
}

function slotBytes({ frameId, writeSeq, width = 8, height = 2, magic = 'HSPV', stride = strideDe(width) }: Slot): Uint8Array {
  const bytes = new Uint8Array(HSPV_HEADER_BYTES + stride * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = magic.charCodeAt(i);
  bytes[4] = 1;
  bytes[5] = 0;
  bytes[6] = 0;
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  view.setUint32(16, stride, true);
  view.setUint32(20, writeSeq, true);
  view.setBigUint64(24, BigInt(frameId), true);
  view.setBigUint64(32, BigInt(frameId) * 1_000_000n, true);
  view.setUint16(40, 0, true);
  for (let y = 0; y < height; y += 1) {
    for (let i = 0; i < width * 4; i += 1) bytes[HSPV_HEADER_BYTES + y * stride + i] = y + 1;
  }
  return bytes;
}

/** Slot como `render_preview_frame` devolve: cabeçalho com `stride` + linhas compactas. */
function slotCompacto({ frameId, writeSeq, width = 8, height = 2 }: Omit<Slot, 'magic' | 'stride'>): Uint8Array {
  const bytes = new Uint8Array(HSPV_HEADER_BYTES + width * 4 * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = 'HSPV'.charCodeAt(i);
  bytes[4] = 1;
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  view.setUint32(16, strideDe(width), true);
  view.setUint32(20, writeSeq, true);
  view.setBigUint64(24, BigInt(frameId), true);
  for (let i = 0; i < width * 4 * height; i += 1) bytes[HSPV_HEADER_BYTES + i] = (i + frameId) % 251;
  return bytes;
}

function quadroWsBytes(frameId: number, width = 8, height = 2): Uint8Array {
  const bytes = new Uint8Array(WS_HEADER_BYTES + width * 4 * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = 'HSR1'.charCodeAt(i);
  bytes[4] = 1;
  bytes[5] = 2;
  view.setUint16(6, 1, true);
  view.setUint32(8, 0, true);
  view.setUint32(12, frameId, true);
  view.setUint32(16, 0, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, width * 4 * height, true);
  for (let i = 0; i < width * 4 * height; i += 1) bytes[WS_HEADER_BYTES + i] = (i + frameId) % 251;
  return bytes;
}

/** Quadro binário fatiado em `partes` chunks (`PROTOCOLO §1.4`). */
function chunksWs(frameId: number, partes: number, width = 8, height = 2): Uint8Array[] {
  const total = width * 4 * height;
  const pixels = quadroWsBytes(frameId, width, height).subarray(WS_HEADER_BYTES);
  const tamanho = Math.ceil(total / partes);
  const saida: Uint8Array[] = [];
  for (let indice = 0; indice * tamanho < total; indice += 1) {
    const inicio = indice * tamanho;
    const parte = pixels.subarray(inicio, Math.min(total, inicio + tamanho));
    const bytes = new Uint8Array(WS_HEADER_BYTES + parte.length);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < 4; i += 1) bytes[i] = 'HSR1'.charCodeAt(i);
    bytes[4] = 1;
    bytes[5] = 2;
    view.setUint16(6, indice + 1 === partes ? 1 : 0, true);
    view.setUint32(12, frameId, true);
    view.setUint32(16, indice, true);
    view.setUint32(20, partes, true);
    view.setUint32(24, parte.length, true);
    bytes.set(parte, WS_HEADER_BYTES);
    saida.push(bytes);
  }
  return saida;
}

function agendaManual() {
  let proximo = 0;
  const fila = new Map<number, () => void>();
  return {
    agendar(fn: () => void): number {
      proximo += 1;
      fila.set(proximo, fn);
      return proximo;
    },
    cancelar(id: number): void {
      fila.delete(id);
    },
    rodar(): void {
      const pendentes = [...fila.values()];
      fila.clear();
      for (const fn of pendentes) fn();
    },
    pendentes(): number {
      return fila.size;
    },
  };
}

describe('stride e nome do segmento', () => {
  it('arredonda o stride para 256 como o Rust', () => {
    expect(strideDe(1920)).toBe(7680);
    expect(strideDe(1366)).toBe(5632);
    expect(strideDe(1000)).toBe(4096);
  });

  it('gera nome no padrão aceito e nonce de 128 bits', () => {
    expect(NOME).toBe('hestia-render-preview-1234-0123456789abcdef0123456789abcdef');
    expect(nonceDe128Bits()).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('parsing do slot HSPV', () => {
  it('lê cabeçalho e pixels compactos', () => {
    const lido = lerSlot(slotBytes({ frameId: 7, writeSeq: 4 }));
    expect(lido).not.toBeNull();
    expect(lido!.rasgado).toBe(false);
    expect(lido!.quadro.frameId).toBe(7);
    expect(lido!.quadro.stride).toBe(256);
    expect(lido!.quadro.pixels).toHaveLength(8 * 4 * 2);
    // R2: a remoção de padding é por linha; a primeira amostra de cada linha continua na linha certa.
    expect(lido!.quadro.pixels[0]).toBe(1);
    expect(lido!.quadro.pixels[8 * 4]).toBe(2);
    expect(lido!.quadro.format).toBe('rgba8');
    expect(lido!.quadro.colorSpace).toBe('srgb');
  });

  it('recusa magic, versão, stride e tamanho ruins', () => {
    expect(lerSlot(slotBytes({ frameId: 1, writeSeq: 0, magic: 'XSPV' }))).toBeNull();
    expect(lerSlot(slotBytes({ frameId: 1, writeSeq: 0, stride: 512 }))).toBeNull();
    expect(lerCabecalho(new Uint8Array(HSPV_HEADER_BYTES))).toBeNull();
    expect(lerSlot(slotBytes({ frameId: 1, writeSeq: 0 }).subarray(0, 100))).toBeNull();
  });

  it('marca writeSeq ímpar como frame rasgado', () => {
    expect(lerSlot(slotBytes({ frameId: 3, writeSeq: 5 }))!.rasgado).toBe(true);
  });

  it('aceita o payload compacto do Rust fora de 1920 (1366 e 1000)', () => {
    for (const largura of [1366, 1000]) {
      const lido = lerSlot(slotCompacto({ frameId: 11, writeSeq: 0, width: largura, height: 2 }));
      expect(lido).not.toBeNull();
      expect(lido!.quadro.width).toBe(largura);
      expect(lido!.quadro.pixels).toHaveLength(largura * 4 * 2);
      expect(lido!.quadro.pixels[0]).toBe(11 % 251);
    }
    // Abaixo do compacto continua inválido (não é "payload sem padding").
    expect(lerSlot(slotCompacto({ frameId: 1, writeSeq: 0 }).subarray(0, HSPV_HEADER_BYTES + 8))).toBeNull();
  });
});

describe('parsing do fallback WS', () => {
  it('lê o cabeçalho de protocolo e os pixels compactos', () => {
    const quadro = lerQuadroWs(quadroWsBytes(9), 8, 2);
    expect(quadro).not.toBeNull();
    expect(quadro!.frameId).toBe(9);
    expect(quadro!.pixels).toHaveLength(8 * 4 * 2);
    expect(quadro!.stride).toBe(32);
  });

  it('reconhece a meia resolução da W33a pelo payloadLen', () => {
    const metade = lerQuadroWs(quadroWsBytes(9, 4, 1), 8, 2);
    expect(metade).not.toBeNull();
    expect(metade!.width).toBe(4);
    expect(metade!.height).toBe(1);
    expect(metade!.stride).toBe(16);
    expect(metade!.pixels).toHaveLength(4 * 4 * 1);
  });

  it('recusa kind/tamanho divergentes', () => {
    const bytes = quadroWsBytes(1);
    bytes[5] = 1;
    expect(lerQuadroWs(bytes, 8, 2)).toBeNull();
    expect(lerQuadroWs(quadroWsBytes(1), 16, 2)).toBeNull();
    expect(lerQuadroWs(new Uint8Array(10), 8, 2)).toBeNull();
  });
});

describe('canal shm', () => {
  it('entrega só quando o frameId muda e não usa o WebSocket', async () => {
    const agenda = agendaManual();
    const entregues: QuadroPrevia[] = [];
    let slot = slotBytes({ frameId: 1, writeSeq: 0 });
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => slot,
      aoQuadro: (quadro) => entregues.push(quadro),
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => 0,
    });
    canal.iniciar();
    agenda.rodar();
    await canal.quandoOcioso();
    agenda.rodar();
    await canal.quandoOcioso();
    expect(entregues).toHaveLength(1);
    expect(entregues[0]?.frameId).toBe(1);

    slot = slotBytes({ frameId: 2, writeSeq: 0 });
    agenda.rodar();
    await canal.quandoOcioso();
    expect(entregues).toHaveLength(2);
    expect(entregues[1]?.frameId).toBe(2);
    expect(entregues[1]?.pixels).toHaveLength(8 * 4 * 2);

    const stats = canal.stats();
    expect(stats.canal).toBe('shm');
    expect(stats.previewTearing).toBe(0);
    expect(stats.wsPreviewBytes).toBe(0);
    expect(stats.descartados).toBe(1);
    canal.parar();
  });

  it('aceita frameId de volta a 0 quando o sidecar reinicia (geração nova)', async () => {
    const agenda = agendaManual();
    const entregues: QuadroPrevia[] = [];
    let slot = slotBytes({ frameId: 5, writeSeq: 0 });
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => slot,
      aoQuadro: (quadro) => entregues.push(quadro),
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => 0,
    });
    canal.iniciar();
    agenda.rodar();
    await canal.quandoOcioso();

    slot = slotBytes({ frameId: 0, writeSeq: 0 });
    agenda.rodar();
    await canal.quandoOcioso();
    expect(entregues.map((quadro) => quadro.frameId)).toEqual([5, 0]);
    expect(entregues[1]?.geracao).toBe(1);
    expect(canal.stats().geracao).toBe(1);
    expect(canal.canal()).toBe('shm');

    // O mesmo 0 repetido continua sendo descartado.
    agenda.rodar();
    await canal.quandoOcioso();
    expect(entregues).toHaveLength(2);
    canal.parar();
  });

  it('cai para ws quando o primeiro frame não chega em 2 s', async () => {
    const agenda = agendaManual();
    const mudancas: Array<{ canal: string; motivo: string | null }> = [];
    let agora = 0;
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => null,
      aoQuadro: () => {},
      aoMudancaCanal: (canalAtual, motivo) => mudancas.push({ canal: canalAtual, motivo }),
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => agora,
    });
    canal.iniciar();
    agenda.rodar();
    await canal.quandoOcioso();
    expect(canal.canal()).toBe('shm');
    agora = 2_100;
    agenda.rodar();
    await canal.quandoOcioso();
    expect(canal.canal()).toBe('ws');
    expect(canal.stats().previewFallback).toBe('shm_sem_primeiro_frame');
    expect(mudancas).toEqual([{ canal: 'ws', motivo: 'shm_sem_primeiro_frame' }]);
    expect(agenda.pendentes()).toBe(0);
  });

  it('trata buffer vazio como "sem frame novo", não como segmento inválido', async () => {
    const agenda = agendaManual();
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => new Uint8Array(0),
      aoQuadro: () => {},
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => 0,
    });
    canal.iniciar();
    agenda.rodar();
    await canal.quandoOcioso();
    expect(canal.canal()).toBe('shm');
    expect(canal.stats().previewFallback).toBeNull();
  });

  it('cai para ws imediatamente com segmento inválido (shm_invalid)', async () => {
    const agenda = agendaManual();
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => new Uint8Array(10),
      aoQuadro: () => {},
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => 0,
    });
    canal.iniciar();
    agenda.rodar();
    await canal.quandoOcioso();
    expect(canal.canal()).toBe('ws');
    expect(canal.stats().previewFallback).toBe('shm_invalid');
  });

  it('conta rasgos e cai para ws com 3 em 5 s', async () => {
    let agora = 0;
    const agenda = agendaManual();
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      quadroPrevia: async () => slotBytes({ frameId: 1, writeSeq: 3 }),
      aoQuadro: () => {},
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      agora: () => agora,
    });
    canal.iniciar();
    for (let i = 0; i < 3; i += 1) {
      agenda.rodar();
      await canal.quandoOcioso();
      agora += 500;
    }
    expect(canal.stats().previewTearing).toBe(3);
    expect(canal.canal()).toBe('ws');
    expect(canal.stats().previewFallback).toBe('shm_rasgado');
  });

  it('ignora e conta bytes binários de prévia no canal shm (F1-S3)', () => {
    const canal = new CanalPreviaWebview({
      canal: 'shm',
      nomeShm: NOME,
      aoQuadro: () => {
        throw new Error('não deveria entregar por WS no canal shm');
      },
    });
    canal.aoBinarioWs(quadroWsBytes(1));
    expect(canal.stats().frames).toBe(0);
    expect(canal.stats().wsPreviewBytes).toBeGreaterThan(0);
  });
});

describe('canal ws', () => {
  it('entrega quadros binários e ignora frameId repetido', () => {
    const entregues: QuadroPrevia[] = [];
    const canal = new CanalPreviaWebview({
      canal: 'ws',
      largura: 8,
      altura: 2,
      aoQuadro: (quadro) => entregues.push(quadro),
    });
    canal.iniciar();
    canal.aoBinarioWs(quadroWsBytes(1));
    canal.aoBinarioWs(quadroWsBytes(1));
    canal.aoBinarioWs(quadroWsBytes(2));
    expect(entregues.map((quadro) => quadro.frameId)).toEqual([1, 2]);
    const stats = canal.stats();
    expect(stats.canal).toBe('ws');
    expect(stats.wsPreviewBytes).toBe(quadroWsBytes(1).length * 3);
    expect(stats.descartados).toBe(1);
    expect(stats.previewTearing).toBe(0);
  });

  it('no-op no canal none e sem agendador manual', () => {
    const canal = new CanalPreviaWebview({ canal: 'none', aoQuadro: () => {} });
    canal.iniciar();
    canal.aoBinarioWs(quadroWsBytes(1));
    expect(canal.stats().frames).toBe(0);
    expect(canal.stats().wsPreviewBytes).toBe(0);
    canal.parar();
  });

  it('remonta um quadro de prévia fatiado em vários chunks (PROTOCOLO §1.4)', () => {
    const entregues: QuadroPrevia[] = [];
    const canal = new CanalPreviaWebview({
      canal: 'ws',
      largura: 8,
      altura: 2,
      aoQuadro: (quadro) => entregues.push(quadro),
    });
    canal.iniciar();
    const partes = chunksWs(7, 2);
    expect(partes).toHaveLength(2);
    canal.aoBinarioWs(partes[0]!);
    expect(entregues).toHaveLength(0); // parcial não entrega nem conta descarte
    expect(canal.stats().descartados).toBe(0);
    canal.aoBinarioWs(partes[1]!);
    expect(entregues).toHaveLength(1);
    expect(entregues[0]?.frameId).toBe(7);
    expect(entregues[0]?.pixels).toHaveLength(8 * 4 * 2);
    expect(entregues[0]?.pixels[0]).toBe(7 % 251);
    canal.parar();
  });
});
