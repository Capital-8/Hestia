import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@hestia/model';
import {
  atualizarModeloVitrine,
  carregarModeloVitrine,
  escolherMaisNova,
  validarModelo,
  type VitrineDeps,
} from './modeloVitrine.ts';

const OFICIAL = readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8');
const comRevisao = (rev: number, nome: string): string => JSON.stringify({ ...JSON.parse(OFICIAL), modeloRevisao: rev, name: nome });

function deps(over: Partial<VitrineDeps> & { remoto?: string | 'erro' | 'lento'; cache?: { v: string | null } } = {}): VitrineDeps & { cacheRef: { v: string | null } } {
  const cacheRef = over.cache ?? { v: null };
  return {
    cacheRef,
    appVersao: '1.0.0',
    urlEmbutida: 'local://vitrine',
    urlRemota: 'remoto://vitrine',
    timeoutMs: 30,
    lerCache: () => cacheRef.v,
    gravarCache: (v) => { cacheRef.v = v; },
    fetchFn: async (url, init) => {
      if (url === 'local://vitrine') return { ok: true, text: async () => OFICIAL };
      if (over.remoto === 'erro') throw new Error('offline');
      if (over.remoto === 'lento') return new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('abort'))));
      return { ok: true, text: async () => over.remoto ?? OFICIAL };
    },
    ...over,
  };
}
const entrada = (texto: string, appVersao = '1.0.0'): string => JSON.stringify({ texto, appVersao });

describe('modelo Casa vitrine', () => {
  it('o arquivo oficial é válido neste app', () => {
    expect(validarModelo(OFICIAL)?.schema).toBeLessThanOrEqual(SCHEMA_VERSION);
  });

  it('rejeita JSON inválido, formato mais novo e arquivo que não migra', () => {
    expect(validarModelo('{nao e json')).toBeNull();
    expect(validarModelo('[]')).toBeNull();
    expect(validarModelo(JSON.stringify({ ...JSON.parse(OFICIAL), schemaVersion: SCHEMA_VERSION + 1 }))).toBeNull();
    expect(validarModelo(JSON.stringify({ schemaVersion: 1 }))).toBeNull();
  });

  it('atualização guarda no cache só o que é aceitável', async () => {
    const ok = deps({ remoto: comRevisao((JSON.parse(OFICIAL).modeloRevisao ?? 0) + 1, 'Nova') });
    expect(await atualizarModeloVitrine(ok)).toBe(true);
    expect(JSON.parse(ok.cacheRef.v!).appVersao).toBe('1.0.0');
    for (const remoto of ['{lixo', JSON.stringify({ ...JSON.parse(OFICIAL), schemaVersion: SCHEMA_VERSION + 1 })]) {
      const d = deps({ remoto });
      expect(await atualizarModeloVitrine(d)).toBe(false);
      expect(d.cacheRef.v).toBeNull();
    }
  });

  it('offline ou lento: usa a embutida sem lançar e sem tocar no cache', async () => {
    for (const remoto of ['erro', 'lento'] as const) {
      const d = deps({ remoto });
      expect(await atualizarModeloVitrine(d)).toBe(false);
      expect(d.cacheRef.v).toBeNull();
      expect((await carregarModeloVitrine(d)).name).toBe(JSON.parse(OFICIAL).name);
    }
  });

  it('usa a mais nova entre embutida e cache', async () => {
    const maior = deps({ cache: { v: entrada(comRevisao((JSON.parse(OFICIAL).modeloRevisao ?? 0) + 2, 'Do cache')) } });
    expect((await carregarModeloVitrine(maior)).name).toBe('Do cache');
    const menor = deps({ cache: { v: entrada(comRevisao(-1, 'Velha')) } });
    expect((await carregarModeloVitrine(menor)).name).toBe(JSON.parse(OFICIAL).name);
  });

  it('empate: o cache de outra versão do app perde para a embutida; o da mesma versão vale', () => {
    const emb = validarModelo(OFICIAL)!;
    const c = validarModelo(comRevisao(JSON.parse(OFICIAL).modeloRevisao ?? 0, 'Cache'))!;
    expect(escolherMaisNova(emb, { v: c, appVersao: '0.9' }, '1.0.0')?.name).toBe(JSON.parse(OFICIAL).name);
    expect(escolherMaisNova(emb, { v: c, appVersao: '1.0.0' }, '1.0.0')?.name).toBe('Cache');
  });

  it('o modelo embutido ganha do baixado antigo (revisão 2 da 0.2.9), mesmo gravado por esta versão do app', async () => {
    expect(validarModelo(OFICIAL)!.revisao).toBeGreaterThanOrEqual(3);
    const d = deps({ remoto: comRevisao(2, 'Antiga do GitHub') });
    expect(await atualizarModeloVitrine(d)).toBe(true);
    expect((await carregarModeloVitrine(d)).name).toBe(JSON.parse(OFICIAL).name);
  });

  it('cache corrompido ou incompatível é ignorado', async () => {
    for (const v of ['{x', entrada('{x'), entrada(JSON.stringify({ ...JSON.parse(OFICIAL), schemaVersion: SCHEMA_VERSION + 5 }))]) {
      expect((await carregarModeloVitrine(deps({ cache: { v } }))).name).toBe(JSON.parse(OFICIAL).name);
    }
  });
});
