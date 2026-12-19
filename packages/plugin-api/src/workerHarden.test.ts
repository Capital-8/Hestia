import { describe, expect, it } from 'vitest';
import { hardenWorkerScope } from './workerRuntime.ts';

describe('hardenWorkerScope', () => {
  it('neutraliza a rede na instância e nos protótipos do escopo (fetch via protótipo)', () => {
    const avo = { fetch: () => 'rede-avo', XMLHttpRequest: class {}, util: 1 };
    const pai = Object.create(avo, { WebSocket: { value: class {}, configurable: true }, outro: { value: 2 } }) as Record<string, unknown>;
    const escopo = Object.create(pai) as Record<string, unknown>;
    escopo.fetch = () => 'rede-instancia';
    hardenWorkerScope(escopo);
    expect(escopo.fetch).toBeUndefined();
    expect(Object.getPrototypeOf(escopo).fetch).toBeUndefined();
    expect(Object.getPrototypeOf(Object.getPrototypeOf(escopo)).fetch).toBeUndefined();
    expect(escopo.XMLHttpRequest).toBeUndefined();
    expect(escopo.WebSocket).toBeUndefined();
    // o que não é rede continua disponível
    expect(escopo.util).toBe(1);
    expect(escopo.outro).toBe(2);
  });

  it('não mexe em Object.prototype e não quebra se o nome não existe', () => {
    const escopo = {} as Record<string, unknown>;
    expect(() => hardenWorkerScope(escopo)).not.toThrow();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'fetch')).toBe(false);
  });
});

import { validateContributes } from './contributes.ts';
import { isBlockedOutputExtension } from './outputExt.ts';

describe('extensões de saída bloqueadas', () => {
  it('reconhece nome completo ou só a extensão', () => {
    expect(isBlockedOutputExtension('x.EXE')).toBe(true);
    expect(isBlockedOutputExtension('sh')).toBe(true);
    expect(isBlockedOutputExtension('igz')).toBe(false);
    expect(isBlockedOutputExtension('semextensao')).toBe(false);
  });

  it('o exportador do manifesto não pode declarar extensão executável', () => {
    const chk = { runtime: 'script' as const, capabilities: ['io.export', 'model.read'], i18n: {} };
    const exp = (extension: string) => ({ exporters: [{ id: 'e1', title: 'Exportar', extension, mime: 'application/octet-stream', handler: 'h' }] });
    expect(validateContributes(exp('igz'), chk).issues).toEqual([]);
    expect(validateContributes(exp('bat'), chk).issues.length).toBeGreaterThan(0);
    expect(validateContributes(exp('sh'), chk).issues.length).toBeGreaterThan(0);
  });
});
