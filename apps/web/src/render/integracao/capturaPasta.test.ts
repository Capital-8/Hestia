/** W71: a pasta de saída é criada/decidida antes do still; fallback avisa e nunca trava a captura. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { capturarComPasta, PRAZO_DAS_TEXTURAS_MS, type ContextoCaptura } from './capturaPasta.ts';

function contexto(extra: Partial<ContextoCaptura> = {}): ContextoCaptura & { pedidos: string[]; avisos: Array<string | null> } {
  const pedidos: string[] = [];
  const avisos: Array<string | null> = [];
  const ctx: ContextoCaptura = {
    perfil: 'desktop',
    prepararPastaSaida: async (dir) => ({ dir: dir ?? '/tmp/padrao', fallback: false }),
    store: {
      estado: () => 'preview',
      pastaDeCaptura: () => '/tmp/projeto/Renders',
      pastaDeCapturaPermitida: (dir) => dir.startsWith('/tmp/projeto/Renders'),
      iniciarStill: (patch) => {
        pedidos.push(patch?.dir ?? '(sem dir)');
        return 'job-1';
      },
    },
    aberto: () => true,
    avisar: (aviso) => avisos.push(aviso),
    rascunho: { width: 1920, height: 1080, samples: 32, alpha: false, dir: '/tmp/projeto/Renders' },
    formats: ['png'],
    ...extra,
  };
  return Object.assign(ctx, { pedidos, avisos });
}

describe('W71 — pasta antes do still', () => {
  it('usa o caminho canonicalizado pelo host quando ele está dentro da raiz', async () => {
    const ctx = contexto({ prepararPastaSaida: async () => ({ dir: '/tmp/projeto/Renders/sub', fallback: false }) });
    expect(await capturarComPasta(ctx)).toBe(true);
    expect(ctx.pedidos).toEqual(['/tmp/projeto/Renders/sub']);
    expect(ctx.avisos).toEqual([null]);
  });

  it('fallback do host usa a pasta atual e avisa com o caminho novo', async () => {
    const ctx = contexto({ prepararPastaSaida: async () => ({ dir: '/tmp/padrao/Hestia/Renderizacoes', fallback: true }) });
    expect(await capturarComPasta(ctx)).toBe(true);
    expect(ctx.pedidos).toEqual(['/tmp/projeto/Renders']);
    expect(ctx.avisos).toEqual(['A pasta de saída escolhida não pôde ser usada; as capturas serão salvas em /tmp/projeto/Renders.']);
  });

  it('sem host, mantém a pasta da sessão; no web não prepara nada', async () => {
    const semHost = contexto({ prepararPastaSaida: async () => null });
    expect(await capturarComPasta(semHost)).toBe(true);
    expect(semHost.pedidos).toEqual(['/tmp/projeto/Renders']);

    let chamou = false;
    const web = contexto({
      perfil: 'web',
      prepararPastaSaida: async () => {
        chamou = true;
        return null;
      },
    });
    expect(await capturarComPasta(web)).toBe(true);
    expect(chamou).toBe(false);
    expect(web.pedidos).toEqual(['/tmp/projeto/Renders']);
  });

  it('view fechada durante a preparação não envia still', async () => {
    let aberto = true;
    const ctx = contexto({
      prepararPastaSaida: async () => {
        aberto = false;
        return { dir: '/tmp/projeto/Renders', fallback: false };
      },
      aberto: () => aberto,
    });
    expect(await capturarComPasta(ctx)).toBe(false);
    expect(ctx.pedidos).toEqual([]);
  });
});

describe('captura espera as texturas da cena', () => {
  afterEach(() => vi.useRealTimers());

  it('só pede o still quando a preparação termina, inclusive a que a substituiu', async () => {
    const fim: Array<() => void> = [];
    const nova = (): Promise<void> => new Promise((r) => fim.push(r));
    let atual: Promise<void> | null = nova();
    const ctx = contexto({ texturasPendentes: () => atual, avisoDeTexturas: 'preparando' });
    const feito = capturarComPasta(ctx);
    await vi.waitFor(() => expect(ctx.avisos).toEqual(['preparando']));
    expect(ctx.pedidos).toEqual([]);
    atual = nova();
    fim[0]!();
    await new Promise((r) => setTimeout(r, 0));
    expect(ctx.pedidos).toEqual([]);
    atual = null;
    fim[1]!();
    expect(await feito).toBe(true);
    expect(ctx.pedidos).toHaveLength(1);
    expect(ctx.avisos).toEqual(['preparando', null]);
  });

  it('preparação que falha ou não termina não prende a captura', async () => {
    const falha = contexto();
    let vez = 0;
    falha.texturasPendentes = () => (vez++ === 0 ? Promise.reject(new Error('x')) : null);
    expect(await capturarComPasta(falha)).toBe(true);
    vi.useFakeTimers();
    const presa = new Promise<void>(() => undefined);
    const lenta = contexto({ texturasPendentes: () => presa });
    const feito = capturarComPasta(lenta);
    await vi.advanceTimersByTimeAsync(PRAZO_DAS_TEXTURAS_MS);
    expect(await feito).toBe(true);
    expect(lenta.pedidos).toHaveLength(1);
  });

  it('fechar a view durante a espera não envia still', async () => {
    let aberto = true;
    let soltar = (): void => undefined;
    const p = new Promise<void>((r) => { soltar = r; });
    const ctx = contexto({ texturasPendentes: () => p, aberto: () => aberto });
    const feito = capturarComPasta(ctx);
    aberto = false;
    soltar();
    expect(await feito).toBe(false);
    expect(ctx.pedidos).toEqual([]);
  });
});
