/**
 * Plano de prévia da view Render (F1.13/F1.14, `DV-37/DV-70/DV-71`): `none` nunca chega ao palco e
 * `shm` só com nome válido. Unitário, sem DOM.
 */

import { describe, expect, it } from 'vitest';
import { nomeShmValido, planejarPrevia } from './planoPrevia.ts';

const NOME = 'hestia-render-preview-4242-0123456789abcdef0123456789abcdef';

describe('plano de prévia — shm × ws (nunca none)', () => {
  it('usa shm quando o hello anuncia e o app tem o segmento válido', () => {
    expect(planejarPrevia({ anunciado: 'shm', nomeShm: NOME, desktop: true })).toEqual({ previa: 'shm', nomeShm: NOME, motivo: null });
  });

  it('cai para ws com motivo quando o hello pede shm mas não há nome (DV-71)', () => {
    expect(planejarPrevia({ anunciado: 'shm', nomeShm: null, desktop: true })).toEqual({ previa: 'ws', nomeShm: null, motivo: 'shm_sem_nome' });
  });

  it('nome fora do contrato não vira canal shm', () => {
    expect(planejarPrevia({ anunciado: 'shm', nomeShm: 'segmento', desktop: true }).previa).toBe('ws');
    expect(nomeShmValido('hestia-render-preview-1-abc')).toBe(false);
    expect(nomeShmValido(NOME)).toBe(true);
  });

  it('anúncio none explícito vira ws (nada de none silencioso)', () => {
    expect(planejarPrevia({ anunciado: 'none', desktop: true })).toEqual({ previa: 'ws', nomeShm: null, motivo: 'canal_none' });
  });

  it('antes do hello e no perfil web o canal é ws', () => {
    expect(planejarPrevia({ anunciado: null, desktop: true }).motivo).toBe('hello_pendente');
    expect(planejarPrevia({ anunciado: 'none', desktop: false })).toEqual({ previa: 'ws', nomeShm: null, motivo: 'perfil_web' });
    expect(planejarPrevia({ anunciado: 'ws', desktop: false }).motivo).toBeNull();
  });
});
