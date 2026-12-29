import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(import.meta.dirname, '../../../..');
const HTML = readFileSync(path.join(RAIZ, 'apps/web/index.html'), 'utf8');

describe('CSP do build web (S2)', () => {
  it('tem CSP restritiva sem unsafe-eval e com worker/iframe/painel em blob:', () => {
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(HTML);
    expect(meta?.[1]).toBeTruthy();
    const csp = meta![1]!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("frame-src blob:");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/(?:^|[\s;])'unsafe-eval'(?:$|[\s;])/);
    // script-src não pode liberar hosts remotos (o import() dinâmico do plugin fica em blob:/self).
    const scriptSrc = /(?:^|;\s*)script-src ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(scriptSrc).not.toMatch(/https?:|\*/);
    // A CSP precisa vir antes dos scripts da página.
    expect(meta!.index).toBeLessThan(HTML.indexOf('<script'));
  });
});
