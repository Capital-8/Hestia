/**
 * Testes do controlador de apresentação (F1.14) — primeiro frame só quando desenha, dedupe por
 * `frameId`, fps medido, fallback anunciado do canal e pausa/retomada sem recriar o canal.
 */

import { describe, expect, it, vi } from 'vitest';

import { HSPV_HEADER_BYTES, strideDe, type QuadroPrevia } from '../preview/channel.ts';
import { ControladorApresentacao, esquecerUltimoQuadro } from './controlador.ts';
import type { ApresentadorPrevia, QuadroApresentavel } from './frame.ts';

function agendaManual() {
  let proximo = 0;
  const fila = new Map<number, () => void>();
  return {
    agendar(fn: () => void): number {
      proximo += 1;
      fila.set(proximo, fn);
      return proximo;
    },
    cancelar(id: number): void {
      fila.delete(id);
    },
    rodar(): void {
      const pendentes = [...fila.values()];
      fila.clear();
      for (const fn of pendentes) fn();
    },
    pendentes(): number {
      return fila.size;
    },
  };
}

function agendaHud(): { agendarHud: (fn: () => void, ms: number) => number; cancelarHud: (id: number) => void } {
  const agenda = agendaManual();
  return { agendarHud: agenda.agendar, cancelarHud: agenda.cancelar };
}

function slotBytes(frameId: number, width = 8, height = 2): Uint8Array {
  const bytes = new Uint8Array(HSPV_HEADER_BYTES + strideDe(width) * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = 'HSPV'.charCodeAt(i);
  bytes[4] = 1;
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  view.setUint32(16, strideDe(width), true);
  view.setUint32(20, 0, true);
  view.setBigUint64(24, BigInt(frameId), true);
  return bytes;
}

function quadro(frameId: number, width = 8, height = 2, geracao?: number): QuadroPrevia {
  return {
    frameId,
    timestampNs: 0,
    width,
    height,
    stride: width * 4,
    format: 'rgba8',
    colorSpace: 'srgb',
    flags: 0,
    writeSeq: 0,
    pixels: new Uint8Array(width * height * 4),
    ...(geracao === undefined ? {} : { geracao }),
  };
}

function quadroWsBytes(frameId: number, width = 8, height = 2): Uint8Array {
  const bytes = new Uint8Array(32 + width * 4 * height);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i += 1) bytes[i] = 'HSR1'.charCodeAt(i);
  bytes[4] = 1;
  bytes[5] = 2;
  view.setUint32(12, frameId, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, width * 4 * height, true);
  return bytes;
}

function apresentador(ok = true): ApresentadorPrevia & { desenhar: ReturnType<typeof vi.fn> } {
  return {
    descricao: 'duble',
    desenhar: vi.fn((_quadro: QuadroApresentavel) => ok),
    redimensionar: vi.fn(),
    destruir: vi.fn(),
  } as unknown as ApresentadorPrevia & { desenhar: ReturnType<typeof vi.fn> };
}

const sessao = () => ({ primeiroFrameApresentado: vi.fn() });

describe('ControladorApresentacao', () => {
  it('chama primeiroFrameApresentado uma única vez, no quadro realmente desenhado', () => {
    const alvo = sessao();
    const tela = apresentador();
    let agora = 0;
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => agora,
      ...agendaHud(),
    });
    controlador.iniciar();

    expect(alvo.primeiroFrameApresentado).not.toHaveBeenCalled();
    expect(controlador.apresentar(quadro(4))).toBe(true);
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);

    agora = 20;
    expect(controlador.apresentar(quadro(5))).toBe(true);
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    controlador.parar();
    expect(controlador.apresentar(quadro(6))).toBe(false);
  });

  it('descarta frameId repetido/antigo (latest-wins), sem chamar o apresentador', () => {
    const tela = apresentador();
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: tela,
      sessao: sessao(),
      aoFps: () => {},
      agora: () => 0,
    });
    controlador.iniciar();
    expect(controlador.apresentar(quadro(7))).toBe(true);
    expect(controlador.apresentar(quadro(7))).toBe(false);
    expect(controlador.apresentar(quadro(6))).toBe(false);
    expect(tela.desenhar).toHaveBeenCalledTimes(1);
    controlador.parar();
  });

  it('aceita frameId menor quando a fonte abre geração nova (restart do sidecar)', () => {
    const tela = apresentador();
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: tela,
      sessao: sessao(),
      aoFps: () => {},
      agora: () => 0,
    });
    controlador.iniciar();
    expect(controlador.apresentar(quadro(9))).toBe(true);
    // `geracao` 1 vem do canal quando o contador voltou a 0; o frame não é "velho".
    expect(controlador.apresentar(quadro(0, 8, 2, 1))).toBe(true);
    expect(controlador.apresentar(quadro(0, 8, 2, 1))).toBe(false);
    expect(tela.desenhar).toHaveBeenCalledTimes(2);
    controlador.parar();
  });

  it('não repete primeiroFrameApresentado ao recriar o controlador para a mesma sessão', () => {
    const alvo = sessao();
    const primeiro = new ControladorApresentacao({
      canal: 'none',
      apresentador: apresentador(),
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
    });
    primeiro.iniciar();
    expect(primeiro.apresentar(quadro(1))).toBe(true);
    primeiro.parar();

    const segundo = new ControladorApresentacao({
      canal: 'none',
      apresentador: apresentador(),
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
    });
    segundo.iniciar();
    expect(segundo.apresentar(quadro(2))).toBe(true);
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    segundo.parar();
  });

  it('não propaga exceção do hook de primeiro frame', () => {
    const alvo = {
      primeiroFrameApresentado: vi.fn(() => {
        throw new Error('sessão indisponível');
      }),
    };
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: apresentador(),
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
    });
    controlador.iniciar();
    expect(() => controlador.apresentar(quadro(1))).not.toThrow();
    expect(controlador.apresentar(quadro(2))).toBe(true);
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    controlador.parar();
  });

  it('só resolve o primeiro frame quando o desenho dá certo', () => {
    const alvo = sessao();
    const tela = apresentador(false);
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
    });
    controlador.iniciar();
    expect(controlador.apresentar(quadro(1))).toBe(false);
    expect(alvo.primeiroFrameApresentado).not.toHaveBeenCalled();
    controlador.parar();
  });

  it('entrega fps medido a ≤10 Hz pelo agendador do HUD', () => {
    const agenda = agendaManual();
    const valores: number[] = [];
    let agora = 0;
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: apresentador(),
      sessao: sessao(),
      aoFps: (fps) => valores.push(fps),
      agora: () => agora,
      agendarHud: agenda.agendar,
      cancelarHud: agenda.cancelar,
    });
    controlador.iniciar();
    for (let i = 0; i <= 30; i += 1) {
      agora = i * (1_000 / 30);
      controlador.apresentar(quadro(i + 1));
    }
    agenda.rodar();
    expect(valores).toHaveLength(1);
    expect(valores[0]).toBeCloseTo(30, 0);
    controlador.parar();
  });

  it('abre o shm e desenha o primeiro quadro', async () => {
    const agenda = agendaManual();
    const tela = apresentador();
    const alvo = sessao();
    const controlador = new ControladorApresentacao({
      canal: 'shm',
      nomeShm: 'hestia-render-preview-1-0123456789abcdef0123456789abcdef',
      quadroPrevia: async () => slotBytes(1),
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      ...agendaHud(),
    });
    controlador.iniciar();
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(controlador.canal()).toBe('shm');
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    expect(tela.desenhar).toHaveBeenCalledTimes(1);
    controlador.parar();
  });

  it('volta a desenhar quando o sidecar reinicia o frameId em 0 (A2)', async () => {
    const agenda = agendaManual();
    let slot = slotBytes(7);
    const tela = apresentador();
    const controlador = new ControladorApresentacao({
      canal: 'shm',
      nomeShm: 'segmento',
      quadroPrevia: async () => slot,
      apresentador: tela,
      sessao: sessao(),
      aoFps: () => {},
      agora: () => 0,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      ...agendaHud(),
    });
    controlador.iniciar();
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(tela.desenhar).toHaveBeenCalledTimes(1);

    slot = slotBytes(0);
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(tela.desenhar).toHaveBeenCalledTimes(2);
    controlador.parar();
  });

  it('anuncia a queda para ws quando o primeiro frame não chega em 2 s', async () => {    const agenda = agendaManual();
    const mudancas: Array<{ canal: string; motivo: string | null }> = [];
    let agora = 0;
    const tela = apresentador();
    const alvo = sessao();
    const controlador = new ControladorApresentacao({
      canal: 'shm',
      nomeShm: 'segmento',
      quadroPrevia: async () => null,
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      aoCanal: (canal, motivo) => mudancas.push({ canal, motivo }),
      agora: () => agora,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      ...agendaHud(),
    });
    controlador.iniciar();
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(controlador.canal()).toBe('shm');

    agora = 2_100;
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(controlador.canal()).toBe('ws');
    expect(mudancas).toEqual([{ canal: 'ws', motivo: 'shm_sem_primeiro_frame' }]);
    expect(alvo.primeiroFrameApresentado).not.toHaveBeenCalled();
    controlador.parar();
  });

  it('pausar/retomar não recria o canal e mantém o primeiro frame resolvido', async () => {
    const agenda = agendaManual();
    let chamadas = 0;
    const tela = apresentador();
    const alvo = sessao();
    const controlador = new ControladorApresentacao({
      canal: 'shm',
      nomeShm: 'segmento',
      quadroPrevia: async () => {
        chamadas += 1;
        return slotBytes(chamadas);
      },
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
      ...agendaHud(),
    });
    controlador.iniciar();
    agenda.rodar();
    await controlador.quandoOcioso();
    controlador.pausar();
    expect(agenda.pendentes()).toBe(0);
    controlador.retomar();
    expect(agenda.pendentes()).toBe(1);
    agenda.rodar();
    await controlador.quandoOcioso();
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    expect(tela.desenhar).toHaveBeenCalledTimes(2);
    controlador.parar();
  });

  it('M8: quadro que chega com a prévia pausada não é desenhado; retomar aceita o próximo novo', () => {
    let entregar: ((bytes: Uint8Array) => void) | null = null;
    const tela = apresentador();
    const alvo = sessao();
    const controlador = new ControladorApresentacao({
      canal: 'ws',
      largura: 8,
      altura: 2,
      assinarBinario: (ouvinte) => {
        entregar = ouvinte;
        return () => {
          entregar = null;
        };
      },
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
      ...agendaHud(),
    });
    controlador.iniciar();
    entregar!(quadroWsBytes(1));
    expect(tela.desenhar).toHaveBeenCalledTimes(1);

    // Aba oculta/pausa manual: o `ws` continua empurrando, mas nada vira upload de pixel.
    controlador.pausar();
    entregar!(quadroWsBytes(2));
    entregar!(quadroWsBytes(3));
    expect(tela.desenhar).toHaveBeenCalledTimes(1);
    expect(controlador.apresentar(quadro(9))).toBe(false);

    // Ao voltar, o primeiro quadro novo aparece; nada de quadro velho represado.
    controlador.retomar();
    entregar!(quadroWsBytes(4));
    expect(tela.desenhar).toHaveBeenCalledTimes(2);
    expect((tela.desenhar.mock.calls[1]?.[0] as QuadroApresentavel | undefined)?.frameId).toBe(4);
    controlador.parar();
  });

  it('no fallback ws desenha os quadros binários recebidos pela assinatura', () => {
    let entregar: ((bytes: Uint8Array) => void) | null = null;
    const tela = apresentador();
    const alvo = sessao();
    const controlador = new ControladorApresentacao({
      canal: 'ws',
      largura: 8,
      altura: 2,
      assinarBinario: (ouvinte) => {
        entregar = ouvinte;
        return () => {
          entregar = null;
        };
      },
      apresentador: tela,
      sessao: alvo,
      aoFps: () => {},
      agora: () => 0,
      ...agendaHud(),
    });
    controlador.iniciar();
    entregar!(quadroWsBytes(1));
    entregar!(quadroWsBytes(1));
    entregar!(quadroWsBytes(2));
    expect(tela.desenhar).toHaveBeenCalledTimes(2);
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);
    expect(controlador.canal()).toBe('ws');
    controlador.parar();
    expect(entregar).toBeNull();
  });

  it('apresenta sem canal nenhum (web/F1.17) e expõe o caminho efetivo nos stats', () => {
    const tela = apresentador();
    const controlador = new ControladorApresentacao({
      canal: 'none',
      apresentador: tela,
      sessao: sessao(),
      aoFps: () => {},
      agora: () => 0,
    });
    controlador.iniciar();
    expect(controlador.apresentar(quadro(1))).toBe(true);
    expect(controlador.stats()).toMatchObject({ canal: 'none', apresentador: 'duble', frames: 0 });
    controlador.parar();
  });
});

describe('ControladorApresentacao — voltar para a aba (F1.20/D2)', () => {
  it('o canvas novo da mesma sessão repinta o último quadro, sem depender de quadro novo do sidecar', () => {
    esquecerUltimoQuadro();
    const alvo = sessao();
    const primeira = apresentador();
    const antes = new ControladorApresentacao({ canal: 'none', apresentador: primeira, sessao: alvo, aoFps: () => {}, agora: () => 0 });
    antes.iniciar();
    expect(antes.apresentar(quadro(11))).toBe(true);
    antes.parar();

    // Aba remontada: apresentador (canvas) novo, mesma sessão.
    const segunda = apresentador();
    const depois = new ControladorApresentacao({ canal: 'none', apresentador: segunda, sessao: alvo, aoFps: () => {}, agora: () => 0 });
    depois.iniciar();
    expect(segunda.desenhar).toHaveBeenCalledTimes(1);
    expect(segunda.desenhar.mock.calls[0]![0]).toMatchObject({ frameId: 11 });
    // O quadro repintado vale como "último": repetido não redesenha, o próximo aparece.
    expect(depois.apresentar(quadro(11))).toBe(false);
    expect(depois.apresentar(quadro(12))).toBe(true);
    depois.parar();
  });

  it('outra sessão, ou sessão fechada, não herda o quadro', () => {
    esquecerUltimoQuadro();
    const velho = new ControladorApresentacao({ canal: 'none', apresentador: apresentador(), sessao: sessao(), aoFps: () => {}, agora: () => 0 });
    velho.iniciar();
    velho.apresentar(quadro(3));
    velho.parar();

    const outraTela = apresentador();
    const outra = new ControladorApresentacao({ canal: 'none', apresentador: outraTela, sessao: sessao(), aoFps: () => {}, agora: () => 0 });
    outra.iniciar();
    expect(outraTela.desenhar).not.toHaveBeenCalled();
    outra.parar();

    const mesma = sessao();
    const a = new ControladorApresentacao({ canal: 'none', apresentador: apresentador(), sessao: mesma, aoFps: () => {}, agora: () => 0 });
    a.iniciar();
    a.apresentar(quadro(5));
    a.parar();
    esquecerUltimoQuadro();
    const telaB = apresentador();
    const b = new ControladorApresentacao({ canal: 'none', apresentador: telaB, sessao: mesma, aoFps: () => {}, agora: () => 0 });
    b.iniciar();
    expect(telaB.desenhar).not.toHaveBeenCalled();
    b.parar();
  });

  it('reabrir a sessão (esquecerSessaoPrimeiroFrame) dispara primeiroFrameApresentado 20 vezes seguidas', async () => {
    const mod = await import('./controlador.ts');
    const esquecer = (mod as unknown as { esquecerSessaoPrimeiroFrame?: (s: object) => void }).esquecerSessaoPrimeiroFrame;
    expect(typeof esquecer).toBe('function');

    const alvo = sessao();
    for (let i = 1; i <= 20; i += 1) {
      const tela = apresentador();
      const ctrl = new ControladorApresentacao({ canal: 'none', apresentador: tela, sessao: alvo, aoFps: () => {}, agora: () => i });
      ctrl.iniciar();
      expect(ctrl.apresentar(quadro(i))).toBe(true);
      ctrl.parar();
      esquecerUltimoQuadro();
      esquecer!(alvo);
    }
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(20);
  });
});

