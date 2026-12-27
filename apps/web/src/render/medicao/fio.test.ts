import { describe, expect, it } from 'vitest';
import { lerQuadroWs } from '../preview/channel.ts';
import { anexarMedida, BYTES_SUFIXO, type TemposMotor } from './fio.ts';

function quadro(rev: number, comSufixo: boolean): Uint8Array {
  const bytes = new Uint8Array(36 + (comSufixo ? BYTES_SUFIXO : 0));
  const v = new DataView(bytes.buffer);
  v.setUint32(28, rev, true);
  if (comSufixo) {
    bytes.set([0x48, 0x4d, 0x44, 0x31], 36);
    v.setUint32(40, 3_000, true);
    v.setUint32(44, 20_000, true);
    v.setUint32(48, 1_500, true);
    bytes.set([2, 67], 52);
  }
  return bytes;
}

const ler = (bytes: Uint8Array): { cameraRev?: number; motor?: TemposMotor } => {
  const q: { cameraRev?: number; motor?: TemposMotor } = {};
  anexarMedida(q, bytes, 36);
  return q;
};

describe('campos opcionais do quadro', () => {
  it('lê revisão e durações', () => {
    expect(ler(quadro(7, true))).toEqual({ cameraRev: 7, motor: { esperaMs: 3, desenhoMs: 20, publicaMs: 1.5, nivel: 2, escalaPct: 67 } });
  });

  it('motor antigo (sem revisão ou sem sufixo) continua valendo', () => {
    expect(ler(quadro(0, false))).toEqual({});
    expect(ler(quadro(7, false))).toEqual({ cameraRev: 7 });
  });

  it('sem a variável do app de teste a leitura do quadro não muda', () => {
    const bytes = new Uint8Array(32 + 16 + BYTES_SUFIXO);
    bytes.set([0x48, 0x53, 0x52, 0x31, 1, 2]);
    const v = new DataView(bytes.buffer);
    v.setUint32(20, 1, true);
    v.setUint32(24, 16, true);
    v.setUint32(28, 9, true);
    const lido = lerQuadroWs(bytes, 2, 2);
    expect(lido?.pixels).toHaveLength(16);
    expect(lido && 'cameraRev' in lido).toBe(false);
  });
});
