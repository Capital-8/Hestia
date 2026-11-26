/**
 * Atalhos de céu (W16c): conversões px → hora/data/norte e o gesto com teto de 30 Hz e um único
 * passo de desfazer. Valores literais calculados da ficha (1000 px = 24 h / 365 dias / 360°) e do
 * calendário.
 */

import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, renderOf } from '@hestia/model';
import {
  aplicarPatchCeu,
  atalhoCeuDoEvento,
  atalhoDoTipo,
  ATALHOS_CEU,
  CEU_INTERVALO_MIN_MS,
  dataDoArrasto,
  dataMaisDias,
  formatarHoraCeu,
  formatarValorCeu,
  GestoCeu,
  horaDoArrasto,
  norteDoArrasto,
  patchDoCeu,
  valorDoCeu,
  type AcoesGestoCeu,
  type PatchCeu,
} from './atalhosCeu.ts';

const BASE = { timeOfDay: 14, date: '2026-03-12', trueNorthOffset: 0 } as const;

describe('ATALHOS_CEU — combinações canônicas', () => {
  it('define as três combinações uma única vez (direito + Shift, +Ctrl, +Alt)', () => {
    expect(ATALHOS_CEU.map((a) => [a.tipo, a.botao, a.shift, a.ctrl, a.alt, a.pxPorVolta])).toEqual([
      ['hora', 2, true, false, false, 4000],
      ['data', 2, true, true, false, 4000],
      ['norte', 2, true, false, true, 1000],
    ]);
    expect(ATALHOS_CEU.map((a) => a.desfazer)).toEqual([
      'render.undo.sunTime',
      'render.undo.sunDate',
      'render.undo.sunNorth',
    ]);
  });

  it('resolve a combinação pelo evento e ignora o botão direito sozinho', () => {
    expect(atalhoCeuDoEvento({ button: 2, shiftKey: true })?.tipo).toBe('hora');
    expect(atalhoCeuDoEvento({ button: 2, shiftKey: true, ctrlKey: true })?.tipo).toBe('data');
    expect(atalhoCeuDoEvento({ button: 2, shiftKey: true, altKey: true })?.tipo).toBe('norte');
    expect(atalhoCeuDoEvento({ button: 2 })).toBe(null);
    expect(atalhoCeuDoEvento({ button: 0, shiftKey: true })).toBe(null);
    expect(atalhoCeuDoEvento({ button: 2, shiftKey: true, ctrlKey: true, altKey: true })).toBe(null);
    expect(atalhoDoTipo('norte')?.rotulo).toBe('rv_ceu_north');
  });
});

describe('hora — 4000 px = 24 h com volta', () => {
  it('+250 px = +6 h', () => {
    expect(horaDoArrasto(14, 250 * 4)).toBe(20);
  });

  it('23:00 + 2 h = 01:00 (volta circular)', () => {
    // 2 h em pixels = 2000/24; o resultado é o literal 1 (25 h → 01:00).
    expect(horaDoArrasto(23, 2000 / 24 * 4)).toBeCloseTo(1, 12);
    expect(horaDoArrasto(23, 250 * 4)).toBe(5);
  });

  it('uma volta completa volta à mesma hora', () => {
    expect(horaDoArrasto(14, 1000 * 4)).toBe(14);
    expect(horaDoArrasto(14, -1000 * 4)).toBe(14);
    expect(horaDoArrasto(0, 500 * 4)).toBe(12);
  });
});

describe('data — 4000 px = 365 dias com calendário', () => {
  it('31/12 + 1 dia = 01/01 e +1000 px volta ao mesmo dia do ano seguinte', () => {
    expect(dataMaisDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(dataDoArrasto('2026-12-31', 1000 * 4)).toBe('2027-12-31');
    expect(dataDoArrasto('2026-01-01', -1000 * 4)).toBe('2025-01-01');
  });

  it('ano bissexto correto: 29/02 existe e 28/02 → 29/02 → 01/03', () => {
    expect(dataMaisDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(dataMaisDias('2028-02-29', 1)).toBe('2028-03-01');
    expect(dataMaisDias('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('meia volta anda ~182 dias', () => {
    // 182,5 dias arredonda para 183: 12/03/2026 + 183 = 11/09/2026.
    expect(dataDoArrasto('2026-03-12', 500 * 4)).toBe('2026-09-11');
  });
});

describe('norte — 1000 px = 360° em [−180, 180]', () => {
  it('+500 px = +180° lido como −180°', () => {
    expect(norteDoArrasto(0, 500)).toBe(-180);
    expect(norteDoArrasto(35, 1000)).toBe(35);
    expect(norteDoArrasto(0, 250)).toBe(90);
    expect(norteDoArrasto(0, -250)).toBe(-90);
    expect(norteDoArrasto(90, 250)).toBe(-180);
  });
});

describe('valorDoCeu / patchDoCeu — forma exata enviada ao projeto', () => {
  it('cada tipo devolve só a sua atmosfera', () => {
    expect(valorDoCeu('hora', BASE, 250 * 4)).toBe(20);
    expect(valorDoCeu('data', BASE, 1000 * 4)).toBe('2027-03-12');
    expect(valorDoCeu('norte', BASE, 250)).toBe(90);
    expect(patchDoCeu('hora', 20)).toEqual({ atmosphere: { timeOfDay: 20 } });
    expect(patchDoCeu('data', '2027-03-12')).toEqual({ atmosphere: { date: '2027-03-12' } });
    expect(patchDoCeu('norte', 90)).toEqual({ atmosphere: { trueNorthOffset: 90 } });
  });

  it('formata o aviso: 14:30, data por extenso e azimute inteiro', () => {
    expect(formatarHoraCeu(14.5)).toBe('14:30');
    expect(formatarHoraCeu(24)).toBe('00:00');
    expect(formatarValorCeu('hora', 20, 'pt')).toBe('20:00');
    expect(formatarValorCeu('data', '2026-03-12', 'pt')).toBe('12 de março');
    expect(formatarValorCeu('data', '2026-03-12', 'en')).toBe('March 12');
    expect(formatarValorCeu('norte', 35.4, 'pt')).toBe('35');
  });
});

describe('GestoCeu — teto de 30 Hz e sessão única', () => {
  function dublê(): { acoes: AcoesGestoCeu; aplicados: Array<{ patch: PatchCeu; rotulo: string; sessao: object }>; relogio: { agora: number } } {
    const aplicados: Array<{ patch: PatchCeu; rotulo: string; sessao: object }> = [];
    const relogio = { agora: 0 };
    return {
      aplicados,
      relogio,
      acoes: {
        estado: () => BASE,
        aplicar: (patch, rotulo, sessao) => aplicados.push({ patch, rotulo, sessao }),
        agora: () => relogio.agora,
      },
    };
  }

  it('aplica no máximo uma vez por 33,3 ms e sempre o valor final', () => {
    const { acoes, aplicados, relogio } = dublê();
    const gesto = new GestoCeu(acoes);
    expect(CEU_INTERVALO_MIN_MS).toBeCloseTo(33.333333, 5);
    gesto.iniciar('hora');
    gesto.ajustar(250 * 4); // t=0 → 20 (14 + 6)
    relogio.agora = 10;
    gesto.ajustar(500 * 4); // t=10 → 26 → 02:00, abaixo do teto: não envia
    relogio.agora = 40;
    gesto.ajustar(750 * 4); // t=40 → 08:00, envia
    relogio.agora = 50;
    gesto.encerrar(1000 * 4); // t=50 → 14:00, encerra com o valor final
    expect(aplicados.map((a) => a.patch)).toEqual([
      { atmosphere: { timeOfDay: 20 } },
      { atmosphere: { timeOfDay: 8 } },
      { atmosphere: { timeOfDay: 14 } },
    ]);
    expect(aplicados.map((a) => a.rotulo)).toEqual([
      'render.undo.sunTime',
      'render.undo.sunTime',
      'render.undo.sunTime',
    ]);
    expect(new Set(aplicados.map((a) => a.sessao)).size).toBe(1);
    expect(gesto.ativo()).toBe(null);
  });

  it('data e norte usam a mesma sessão e o rótulo do painel', () => {
    const { acoes, aplicados } = dublê();
    const gesto = new GestoCeu(acoes);
    gesto.iniciar('data');
    gesto.encerrar(1000 * 4);
    gesto.iniciar('norte');
    gesto.encerrar(250);
    expect(aplicados.map((a) => [a.patch, a.rotulo])).toEqual([
      [{ atmosphere: { date: '2027-03-12' } }, 'render.undo.sunDate'],
      [{ atmosphere: { trueNorthOffset: 90 } }, 'render.undo.sunNorth'],
    ]);
    expect(new Set(aplicados.map((a) => a.sessao)).size).toBe(2);
  });

  it('um gesto inteiro vira UMA entrada de desfazer no store real', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'setRender', patch: { atmosphere: { date: '2026-03-12', timeOfDay: 9 } } }, 'setup');
    const relogio = { agora: 0 };
    const gesto = new GestoCeu({
      estado: () => renderOf(store.project).atmosphere,
      aplicar: (patch, rotulo, sessao) => aplicarPatchCeu(store, patch, rotulo, sessao),
      agora: () => relogio.agora,
    });
    gesto.iniciar('hora');
    gesto.ajustar(250 * 4); // 09:00 + 6 h = 15:00
    relogio.agora = 100;
    gesto.ajustar(500 * 4); // 21:00
    relogio.agora = 200;
    gesto.encerrar(750 * 4); // 09:00 + 18 h = 27 h → 03:00
    expect(renderOf(store.project).atmosphere.timeOfDay).toBe(3);
    expect(store.undoLabel).toBe('render.undo.sunTime');
    store.undo();
    // Um único desfazer volta à base do gesto (se fossem três passos, cairia em 21 h).
    expect(renderOf(store.project).atmosphere.timeOfDay).toBe(9);
    expect(store.undoLabel).toBe('setup');
  });
});
