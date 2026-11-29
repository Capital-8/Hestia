import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATRASO_NOTIFICACAO_ESFERAS_MS,
  ATRASO_RETOMADA_ESFERAS_MS,
  ATRASO_ROLAGEM_ESFERAS_MS,
  CHAVE_ESFERA,
  FilaEsferasMaterial,
  INTERVALO_ESFERA_EDITOR_MS,
  criarLimitadorEsferaEditor,
  type PedidoEsferaMaterial,
} from './filaEsferas.ts';

const pedido = (hash: string, size: 96 | 256): PedidoEsferaMaterial => ({
  hash,
  size,
  material: { id: `m_${hash}`, name: hash, color: '#ffffff', gloss: 0.4, opacity: 1 },
});

const flushMicrotasks = async (cycles = 8): Promise<void> => {
  for (let i = 0; i < cycles; i++) await Promise.resolve();
};

afterEach(() => {
  vi.useRealTimers();
});

describe('FilaEsferasMaterial (96/256 px, prioridade, pausa em movimento e cache)', () => {
  it('pausa quando a câmera se move e retoma automaticamente após 250 ms em repouso', async () => {
    vi.useFakeTimers();
    const renderizar = vi.fn(async (p: PedidoEsferaMaterial) => `data:image/png;base64,ok_${p.hash}_${p.size}`);
    const fila = new FilaEsferasMaterial({ renderizar });

    fila.notificarMovimentoCamera();
    expect(fila.pausada()).toBe(true);

    fila.solicitar(pedido('aaa111', 96));
    await flushMicrotasks();
    expect(renderizar).not.toHaveBeenCalled();

    vi.advanceTimersByTime(ATRASO_RETOMADA_ESFERAS_MS - 1);
    await flushMicrotasks();
    expect(renderizar).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await flushMicrotasks();
    expect(fila.pausada()).toBe(false);
    expect(renderizar).toHaveBeenCalledTimes(1);
    expect(fila.obterUrl('aaa111', 96)).toBe('data:image/png;base64,ok_aaa111_96');
  });

  it('prioriza esferas 256 px do editor na frente da grade 96 px', async () => {
    const ordem: string[] = [];
    const fila = new FilaEsferasMaterial({
      renderizar: async (p) => {
        ordem.push(CHAVE_ESFERA(p.hash, p.size));
        return `data:image/png;base64,${p.hash}`;
      },
    });

    fila.definirCameraEmMovimento(true);
    fila.solicitar(pedido('grade1', 96));
    fila.solicitar(pedido('grade2', 96));
    fila.solicitar(pedido('editor', 256));
    fila.definirCameraEmMovimento(false);

    await flushMicrotasks(12);
    expect(ordem[0]).toBe('editor_256');
    expect(ordem).toContain('grade1_96');
    expect(ordem).toContain('grade2_96');
  });

  it('reaproveita cache em disco sem chamar renderização e deduplica pedidos', async () => {
    const lerDisco = vi.fn(async () => 'data:image/png;base64,from_disk');
    const gravarDisco = vi.fn(async () => true);
    const renderizar = vi.fn(async () => 'data:image/png;base64,should_not_run');
    const fila = new FilaEsferasMaterial({ lerDisco, gravarDisco, renderizar });

    fila.solicitar(pedido('disk1', 96));
    fila.solicitar(pedido('disk1', 96));
    await flushMicrotasks();

    expect(lerDisco).toHaveBeenCalledTimes(1);
    expect(renderizar).not.toHaveBeenCalled();
    expect(gravarDisco).not.toHaveBeenCalled();
    expect(fila.obterUrl('disk1', 96)).toBe('data:image/png;base64,from_disk');
  });

  it('limpar() descarta fila pendente e cancela timer de retomada', () => {
    vi.useFakeTimers();
    const renderizar = vi.fn(async () => 'data:image/png;base64,x');
    const fila = new FilaEsferasMaterial({ renderizar });

    fila.notificarMovimentoCamera();
    fila.solicitar(pedido('q1', 96));
    expect(fila.tamanhoFila()).toBe(1);

    fila.limpar();
    expect(fila.tamanhoFila()).toBe(0);
    vi.advanceTimersByTime(ATRASO_RETOMADA_ESFERAS_MS + 50);
    expect(renderizar).not.toHaveBeenCalled();
  });

  it('limitador de esfera do editor agrupa arraste (~5 Hz) e envia último estado ao soltar', () => {
    vi.useFakeTimers();
    const enviado: string[] = [];
    const lim = criarLimitadorEsferaEditor((p) => enviado.push(p.hash));

    lim.empurrar(pedido('p1', 256));
    lim.empurrar(pedido('p2', 256));
    lim.empurrar(pedido('p3', 256));
    // O primeiro sai imediato na janela aberta; os seguintes dentro de 200 ms coalescem no último.
    expect(enviado).toEqual(['p1']);

    vi.advanceTimersByTime(INTERVALO_ESFERA_EDITOR_MS);
    expect(enviado).toEqual(['p1', 'p3']);

    lim.empurrar(pedido('p4', 256));
    lim.finalizar();
    expect(enviado).toEqual(['p1', 'p3', 'p4']);
    lim.descartar();
  });

  it('notificarRolagem pausa drenagem durante rolagem e coalescimento agrupa múltiplas esferas', async () => {
    vi.useFakeTimers();
    const ouvinte = vi.fn();
    const renderizar = vi.fn(async (p: PedidoEsferaMaterial) => `data:image/png;base64,${p.hash}`);
    const fila = new FilaEsferasMaterial({ renderizar });
    fila.assinar(ouvinte);

    fila.notificarRolagem();
    expect(fila.pausada()).toBe(true);
    fila.solicitar(pedido('s1', 96));
    fila.solicitar(pedido('s2', 96));
    await flushMicrotasks();
    expect(renderizar).not.toHaveBeenCalled();

    vi.advanceTimersByTime(ATRASO_ROLAGEM_ESFERAS_MS);
    await flushMicrotasks();
    expect(fila.pausada()).toBe(false);
    expect(renderizar).toHaveBeenCalledTimes(2);
    // Ambas as notificações são coalescidas em no máximo 1 rajada após a janela
    vi.advanceTimersByTime(ATRASO_NOTIFICACAO_ESFERAS_MS);
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });
});
