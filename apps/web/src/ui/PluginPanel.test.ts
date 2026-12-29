import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./PluginPanel.css', import.meta.url), 'utf8');

describe('painel lateral de suplementos: não cobre a barra inferior nem o zoom', () => {
  it('termina acima da barra de controle da vista + status e reserva a faixa direita da barra de zoom', () => {
    const host = css.match(/\.pp-host\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(host).toContain('right: 48px');
    expect(host).toContain('bottom: 64px');
    expect(host).toContain('width: min(300px, calc(100vw - 72px))');
    // Acima da barra "Próximo passo" quando ela está visível.
    expect(css).toContain('.app:has(.pp-barra) .pp-host { bottom: 92px; }');
    const tab = css.match(/(?:^|\n)\.pp-tab\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(tab).toContain('right: 40px');
  });
});
