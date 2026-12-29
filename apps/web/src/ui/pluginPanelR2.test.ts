import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const painel = readFileSync(new URL('./PluginPanel.css', import.meta.url), 'utf8');
const toast = readFileSync(new URL('./PluginErrorToast.css', import.meta.url), 'utf8');

function regra(css: string, seletor: string): string {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

describe('D26: painel lateral reserva a área à direita e o aviso não cobre as barras', () => {
  it('a vista é empurrada pela largura do painel mais a margem, sem cobrir os ícones do topo', () => {
    const host = regra(painel, '.pp-host');
    const largura = Number(host.match(/width:\s*min\((\d+)px/)?.[1]);
    const direita = Number(host.match(/right:\s*(\d+)px/)?.[1]);
    expect(largura).toBe(300);
    expect(direita).toBe(48);
    const reserva = regra(painel, '.app:has(.pp-host) .workspace');
    expect(reserva).toContain(`margin-right: ${largura + direita}px`);
  });

  it('o aviso de falha fica acima da barra de status/vista e sobe quando o guia está visível', () => {
    const base = regra(toast, '.sup-toast');
    const bottom = Number(base.match(/bottom:\s*(\d+)px/)?.[1]);
    expect(bottom).toBeGreaterThanOrEqual(64);
    expect(regra(toast, '.app:has(.pp-barra) .sup-toast')).toContain('bottom: 92px');
  });
});
