// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { blurDaJanelaFecha, ehItemDeLista, fecharNoBlurDaJanela, focoEmSeletor, instalarSelectedSemEscritaRedundante, teclaOperaSeletor } from './seletorNativo.ts';

/** Elemento simulado: `closest` casa se alguma das tags/papéis dele estiver no seletor. */
const el = (tag: string, role?: string) => ({
  tagName: tag.toUpperCase(),
  closest: (sel: string) => {
    const parts = sel.split(',').map((p) => p.trim());
    return parts.some((p) => p === tag.toLowerCase() || (role !== undefined && p === `[role="${role}"]`)) ? {} : null;
  },
});

describe('ehItemDeLista (fechadores de clique-fora ignoram a lista nativa)', () => {
  it('option, optgroup e papéis listbox/option contam', () => {
    expect(ehItemDeLista(el('option'))).toBe(true);
    expect(ehItemDeLista(el('optgroup'))).toBe(true);
    expect(ehItemDeLista(el('div', 'listbox'))).toBe(true);
    expect(ehItemDeLista(el('li', 'option'))).toBe(true);
  });
  it('div comum, botão, null e alvo sem closest não contam', () => {
    expect(ehItemDeLista(el('div'))).toBe(false);
    expect(ehItemDeLista(el('button'))).toBe(false);
    expect(ehItemDeLista(null)).toBe(false);
    expect(ehItemDeLista({})).toBe(false);
  });
});

describe('blur da janela causado pela lista nativa', () => {
  it('com foco num <select> o blur não fecha o menu', () => {
    expect(focoEmSeletor({ activeElement: el('select') })).toBe(true);
    expect(blurDaJanelaFecha({ activeElement: el('select') })).toBe(false);
  });
  it('com foco em botão/body o blur fecha (troca real de janela)', () => {
    expect(blurDaJanelaFecha({ activeElement: el('button') })).toBe(true);
    expect(blurDaJanelaFecha({ activeElement: null })).toBe(true);
  });
  it('fecharNoBlurDaJanela só chama onClose quando o blur não veio de select', () => {
    const onClose = vi.fn();
    const g = globalThis as { document?: unknown };
    const antes = g.document;
    try {
      g.document = { activeElement: el('select') };
      fecharNoBlurDaJanela(onClose)();
      expect(onClose).not.toHaveBeenCalled();
      g.document = { activeElement: el('body') };
      fecharNoBlurDaJanela(onClose)();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      g.document = antes;
    }
  });
});

describe('teclaOperaSeletor (atalho global não toca no <select> em uso)', () => {
  it('setas, Enter, Espaço, Home/End operam a lista do <select>', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Home', 'End', 'PageDown', 'F4']) expect(teclaOperaSeletor({ key }, { tagName: 'SELECT' })).toBe(true);
  });
  it('letra solta, Ctrl+tecla e alvo que não é select seguem para o atalho global', () => {
    expect(teclaOperaSeletor({ key: 'w' }, { tagName: 'SELECT' })).toBe(false);
    expect(teclaOperaSeletor({ key: 'ArrowDown', ctrlKey: true }, { tagName: 'SELECT' })).toBe(false);
    expect(teclaOperaSeletor({ key: 'ArrowDown' }, { tagName: 'BUTTON' })).toBe(false);
    expect(teclaOperaSeletor({ key: 'Enter' }, null)).toBe(false);
  });
});

describe('instalarSelectedSemEscritaRedundante', () => {
  /** Protótipo falso com o mesmo formato de HTMLOptionElement.prototype (acessor com get/set). */
  function fabrica() {
    const escritas: boolean[] = [];
    class Opcao { _s = false; }
    Object.defineProperty(Opcao.prototype, 'selected', {
      configurable: true,
      get(this: Opcao) { return this._s; },
      set(this: Opcao, v: unknown) { escritas.push(!!v); this._s = !!v; },
    });
    return { Opcao, escritas };
  }
  it('escrita do mesmo valor vira no-op; valor novo passa', () => {
    const { Opcao, escritas } = fabrica();
    expect(instalarSelectedSemEscritaRedundante(Opcao.prototype)).toBe(true);
    const o = new Opcao() as InstanceType<typeof Opcao> & { selected: boolean };
    o.selected = false; // já é false: não escreve
    expect(escritas).toEqual([]);
    o.selected = true;
    expect(escritas).toEqual([true]);
    o.selected = true; // o React reescreve a cada commit: não pode chegar ao navegador
    o.selected = true;
    expect(escritas).toEqual([true]);
    o.selected = false;
    expect(escritas).toEqual([true, false]);
    expect(o.selected).toBe(false);
  });
  it('é idempotente e ignora protótipo sem acessor', () => {
    const { Opcao } = fabrica();
    expect(instalarSelectedSemEscritaRedundante(Opcao.prototype)).toBe(true);
    expect(instalarSelectedSemEscritaRedundante(Opcao.prototype)).toBe(false);
    expect(instalarSelectedSemEscritaRedundante({})).toBe(false);
    expect(instalarSelectedSemEscritaRedundante(null)).toBe(false);
  });
});
