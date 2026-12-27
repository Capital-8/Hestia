import { describe, expect, it } from 'vitest';
import { MedidorAtraso, VALIDADE_PENDENTE_MS } from './medidor.ts';
import type { TemposMotor } from './fio.ts';

function banco() {
  let t = 1_000;
  const fila: Array<() => void> = [];
  const m = new MedidorAtraso({ agora: () => t, proximoQuadro: (fn) => fila.push(fn) });
  const api = {
    m,
    fila,
    em: (instante: number) => {
      t = instante;
    },
    /** Uma entrada seguida do envio da revisão. */
    comando: (rev: number, entrada: number, envio: number) => {
      t = entrada;
      m.entrada({ type: 'pointermove', buttons: 1, timeStamp: entrada });
      m.mudouCamera();
      t = envio;
      m.enviada(rev);
    },
    chega: (rev: number, instante: number, motor?: TemposMotor) => {
      t = instante;
      m.desenhado({ width: 640, height: 360, cameraRev: rev, ...(motor ? { motor } : {}) }, m.chegou());
    },
    tela: (instante: number) => {
      t = instante;
      fila.splice(0).forEach((fn) => fn());
    },
  };
  return api;
}

const motor: TemposMotor = { esperaMs: 3, desenhoMs: 20, publicaMs: 2, nivel: 1, escalaPct: 67 };
const todas = (m: MedidorAtraso) => m.amostrasEntre(0, Number.POSITIVE_INFINITY);

describe('MedidorAtraso', () => {
  it('fecha a revisão no quadro seguinte ao desenho e separa as etapas', () => {
    const b = banco();
    b.comando(1, 1_000, 1_010);
    b.chega(1, 1_060, motor);
    expect(todas(b.m)).toHaveLength(0);
    b.tela(1_070);
    const [a] = todas(b.m);
    expect(a).toMatchObject({ total: 70, envio: 10, espera: 3, desenho: 20, publica: 2, transporte: 25, exibicao: 10, nivel: 1, escala: 67, largura: 640 });
    expect(a!.envio + a!.transporte + a!.espera + a!.desenho + a!.publica + a!.exibicao).toBe(a!.total);
  });

  it('quadro posterior fecha as revisões puladas, sem etapas inventadas para elas', () => {
    const b = banco();
    b.comando(1, 1_000, 1_001);
    b.comando(2, 1_016, 1_017);
    b.comando(3, 1_032, 1_033);
    b.chega(2, 1_080, motor);
    b.tela(1_090);
    expect(todas(b.m).map((a) => a.total)).toEqual([90, 74]);
    expect(Number.isNaN(todas(b.m)[0]!.desenho)).toBe(true);
    expect(todas(b.m)[1]!.desenho).toBe(20);
    b.chega(3, 1_100, motor);
    b.tela(1_110);
    expect(todas(b.m).map((a) => a.total)).toEqual([90, 74, 78]);
  });

  it('quadro antigo que chega atrasado não fecha revisão nova', () => {
    const b = banco();
    b.comando(5, 1_000, 1_001);
    b.chega(4, 1_030);
    b.tela(1_040);
    expect(todas(b.m)).toHaveLength(0);
    // Novo e antigo antes do mesmo quadro do navegador: vale o mais novo.
    b.chega(5, 1_050);
    b.chega(4, 1_051);
    b.tela(1_060);
    expect(todas(b.m).map((a) => a.total)).toEqual([60]);
    expect(b.m.quadrosEntre(0, 2_000)).toBe(2);
  });

  it('entradas agrupadas numa revisão contam desde a primeira', () => {
    const b = banco();
    b.em(1_000);
    b.m.entrada({ type: 'pointermove', buttons: 1, timeStamp: 1_000 });
    b.m.mudouCamera();
    b.em(1_008);
    b.m.entrada({ type: 'pointermove', buttons: 1, timeStamp: 1_008 });
    b.m.mudouCamera();
    b.em(1_016);
    b.m.enviada(1);
    b.chega(1, 1_050);
    b.tela(1_060);
    expect(todas(b.m)[0]).toMatchObject({ total: 60, envio: 16 });
  });

  it('mouse solto e tecla repetida não viram comando; tecla segurada mede a partir da pose nova', () => {
    const b = banco();
    b.em(1_000);
    b.m.entrada({ type: 'pointermove', buttons: 0, timeStamp: 900 });
    b.m.entrada({ type: 'keydown', key: 'w', repeat: true, timeStamp: 900 });
    b.m.entrada({ type: 'keydown', key: 'x', timeStamp: 900 });
    b.m.mudouCamera();
    b.m.enviada(1);
    b.chega(1, 1_020);
    b.tela(1_030);
    expect(todas(b.m)[0]!.total).toBe(30);
  });

  it('avisa só em evento da pessoa', () => {
    const b = banco();
    let vezes = 0;
    b.m.aoMexer = () => (vezes += 1);
    b.m.entrada({ type: 'pointerdown', isTrusted: false });
    b.m.entrada({ type: 'pointerdown', isTrusted: true });
    expect(vezes).toBe(1);
  });

  it('descarta pendente velha e recomeça quando a sessão reinicia a contagem', () => {
    const b = banco();
    b.comando(9, 1_000, 1_001);
    const depois = 1_000 + VALIDADE_PENDENTE_MS + 5;
    b.chega(9, depois);
    b.tela(depois);
    expect(todas(b.m)).toHaveLength(0);
    b.comando(10, depois, depois);
    b.comando(1, depois + 10, depois + 11);
    b.chega(1, depois + 20);
    b.tela(depois + 30);
    expect(todas(b.m).map((a) => a.total)).toEqual([20]);
  });

  it('o painel vê qps, atraso atual e o pior da janela', () => {
    const b = banco();
    b.comando(1, 1_000, 1_001);
    b.chega(1, 1_100);
    b.tela(1_100);
    b.comando(2, 1_200, 1_201);
    b.chega(2, 1_230);
    b.tela(1_230);
    expect(b.m.aoVivo()).toEqual({ qps: 2, atual: 30, pior: 100 });
    b.em(9_000);
    expect(b.m.aoVivo()).toEqual({ qps: 0, atual: Number.NaN, pior: Number.NaN });
  });
});
