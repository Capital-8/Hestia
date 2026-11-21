import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assinadorWebCrypto,
  comparacaoTempoConstante,
  conectar,
  ErroTransporte,
  gerarNonce,
  type Assinador,
  type SocketLike,
} from './transport.ts';

type Ouvinte = (evento: unknown) => void;

/** WebSocket de mentira: o teste entrega `hello`/`auth.ok` e confere o que saiu. */
class SocketFalso {
  readyState = 0;
  binaryType = 'blob';
  enviados: string[] = [];
  fechamento: { codigo: number; motivo: string } | null = null;
  private ouvintes = new Map<string, Ouvinte[]>();

  addEventListener(tipo: string, ouvinte: Ouvinte): void {
    const lista = this.ouvintes.get(tipo) ?? [];
    lista.push(ouvinte);
    this.ouvintes.set(tipo, lista);
  }

  removeEventListener(tipo: string, ouvinte: Ouvinte): void {
    this.ouvintes.set(tipo, (this.ouvintes.get(tipo) ?? []).filter((f) => f !== ouvinte));
  }

  send(dados: string): void {
    if (this.readyState !== 1) throw new Error('socket não aberto');
    this.enviados.push(dados);
  }

  close(codigo = 1000, motivo = ''): void {
    if (this.fechamento) return;
    this.readyState = 3;
    this.fechamento = { codigo, motivo };
    this.emitir('close', { code: codigo, reason: motivo });
  }

  abrir(): void {
    this.readyState = 1;
    this.emitir('open', {});
  }

  entregar(mensagem: unknown): void {
    this.emitir('message', { data: typeof mensagem === 'string' ? mensagem : JSON.stringify(mensagem) });
  }

  /** Quadro binário cru (prévia de fallback, `kind=2`). */
  entregarBinario(bytes: Uint8Array): void {
    this.emitir('message', { data: bytes });
  }

  private emitir(tipo: string, evento: unknown): void {
    for (const ouvinte of this.ouvintes.get(tipo) ?? []) ouvinte(evento);
  }
}

const HELLO = {
  t: 'hello',
  seq: 1,
  protocol: { min: '1.1', max: '1.2' },
  manifest: { version: '0.1.0' },
  auth: { nonce: 'nonce-do-plugin' },
  render: { protocol: '1.2', contract: 'render-scene/1.2', preview: 'none' },
};

function assinadorFalso(chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }>): Assinador {
  return async (rotulo, noncePlugin, nonceHost) => {
    chamadas.push({ rotulo, noncePlugin, nonceHost });
    return rotulo === 'hestia-host' ? 'prova:hestia-host' : 'prova:hestia-plugin';
  };
}

function criado(socket: SocketFalso): (url: string) => SocketLike {
  return () => socket as unknown as SocketLike;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('transporte do sidecar', () => {
  it('faz hello → auth → auth.ok com nonce novo e prova do host', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:50123', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });

    socket.abrir();
    socket.entregar(HELLO);
    // O `hello` é numerado: o cliente confirma com `ack` antes de qualquer outra mensagem.
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(2));
    expect(JSON.parse(socket.enviados[0] ?? '{}')).toEqual({ t: 'ack', ack: 1 });

    const auth = JSON.parse(socket.enviados[1] ?? '{}') as { t: string; nonce: string; proof: string };
    expect(auth.t).toBe('auth');
    expect(auth.nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toEqual({ rotulo: 'hestia-host', noncePlugin: 'nonce-do-plugin', nonceHost: auth.nonce });
    expect(auth.proof).toBe('prova:hestia-host');

    socket.entregar({ t: 'auth.ok', proof: 'prova:hestia-plugin' });
    const transporte = await pendente;
    expect(transporte.hello.protocolo).toBe('1.2');
    expect(transporte.hello.contrato).toBe('render-scene/1.2');
    expect(transporte.hello.previa).toBe('none');
    expect(transporte.hello.nonce).toBe('nonce-do-plugin');
    expect(transporte.aberto).toBe(true);
    // A prova do plugin é conferida com o mesmo token e os mesmos nonces (pareamento mútuo).
    expect(chamadas[1]).toEqual({ rotulo: 'hestia-plugin', noncePlugin: 'nonce-do-plugin', nonceHost: auth.nonce });
  });

  it('falha fechado quando o hello não anuncia auth (padrão de produção)', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar({ ...HELLO, auth: undefined });

    await expect(pendente).rejects.toMatchObject({ codigo: 'auth_ausente' });
    expect(chamadas).toHaveLength(0);
    expect(socket.fechamento?.codigo).toBe(1002);
    expect(socket.fechamento?.motivo).toBe('handshake');
  });

  it('falha fechado quando o nonce do hello é vazio', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar({ ...HELLO, auth: { nonce: '' } });

    await expect(pendente).rejects.toMatchObject({ codigo: 'auth_ausente' });
    expect(chamadas).toHaveLength(0);
  });

  it('aceita hello sem auth só com permitirSemToken explícito (desenvolvimento)', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({
      url: 'ws://127.0.0.1:1',
      assinar: assinadorFalso(chamadas),
      criarSocket: criado(socket),
      permitirSemToken: true,
    });
    socket.abrir();
    socket.entregar({ ...HELLO, auth: undefined });
    const transporte = await pendente;
    expect(chamadas).toHaveLength(0);
    expect(transporte.hello.nonce).toBe('');
  });

  it('rejeita auth.ok sem a prova do plugin', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar(HELLO);
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(1));
    socket.entregar({ t: 'auth.ok' });

    await expect(pendente).rejects.toMatchObject({ codigo: 'auth_falhou' });
  });

  it('rejeita auth.ok com prova de plugin que não confere', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar(HELLO);
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(1));
    socket.entregar({ t: 'auth.ok', proof: 'prova:de-outro-processo' });

    await expect(pendente).rejects.toMatchObject({ codigo: 'auth_falhou' });
    expect(chamadas.at(-1)?.rotulo).toBe('hestia-plugin');
  });

  it('responde ping com pong sem consumir o estágio do handshake', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar(HELLO);
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(2));
    socket.entregar({ t: 'ping', n: 3 });
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(3));
    expect(JSON.parse(socket.enviados[2] ?? '{}')).toEqual({ t: 'pong', n: 3 });
    socket.entregar({ t: 'auth.ok', proof: 'prova:hestia-plugin' });
    await expect(pendente).resolves.toBeTruthy();
  });

  it('propaga o erro do sidecar no auth com código estável', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket) });
    socket.abrir();
    socket.entregar(HELLO);
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(1));
    socket.entregar({ t: 'error', error: { code: 'auth_failed', message: 'prova inválida', fatal: true } });

    await expect(pendente).rejects.toMatchObject({ codigo: 'auth_failed' });
    expect(socket.fechamento?.codigo).toBe(1002);
  });

  it('handshake sem resposta expira e fecha o socket', async () => {
    vi.useFakeTimers();
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    const pendente = conectar({ url: 'ws://127.0.0.1:1', assinar: assinadorFalso(chamadas), criarSocket: criado(socket), timeoutHandshakeMs: 5_000 });
    const checagem = expect(pendente).rejects.toBeInstanceOf(ErroTransporte);
    await vi.advanceTimersByTimeAsync(5_000);
    await checagem;
    expect(socket.fechamento?.motivo).toBe('handshake');
  });

  it('bye manda a mensagem do protocolo e fecha limpo', async () => {
    const socket = new SocketFalso();
    const chamadas: Array<{ rotulo: string; noncePlugin: string; nonceHost: string }> = [];
    let fechamento: { limpo: boolean } | null = null;
    const pendente = conectar({
      url: 'ws://127.0.0.1:1',
      assinar: assinadorFalso(chamadas),
      criarSocket: criado(socket),
      aoFechar: (f) => {
        fechamento = f;
      },
    });
    socket.abrir();
    socket.entregar(HELLO);
    await vi.waitFor(() => expect(socket.enviados).toHaveLength(1));
    socket.entregar({ t: 'auth.ok', proof: 'prova:hestia-plugin' });
    const transporte = await pendente;

    transporte.bye('view_closed');
    expect(socket.enviados.at(-1)).toBe(JSON.stringify({ t: 'bye', reason: 'view_closed' }));
    expect(fechamento).toEqual({ codigo: 1000, motivo: 'bye', limpo: true });
  });

  it('nonce do host tem 16 bytes aleatórios', () => {
    const a = gerarNonce();
    const b = gerarNonce();
    expect(a).not.toBe(b);
    expect(atob(a)).toHaveLength(16);
  });

  it('a prova WebCrypto é HMAC-SHA256 do rótulo e dos nonces', async () => {
    const token = 'a'.repeat(64);
    const assinar = await assinadorWebCrypto(token);
    const prova = await assinar('hestia-host', 'np', 'nh');
    const esperado = createHmac('sha256', token).update('hestia-host|np|nh').digest('base64');
    expect(prova).toBe(esperado);
    const doPlugin = await assinar('hestia-plugin', 'np', 'nh');
    expect(doPlugin).not.toBe(prova);
  });

  it('a comparação de provas é por conteúdo, sem curto-circuito', () => {
    const base = 'A'.repeat(43) + '=';
    expect(comparacaoTempoConstante(base, base)).toBe(true);
    expect(comparacaoTempoConstante(base, `${'A'.repeat(42)}B=`)).toBe(false);
    expect(comparacaoTempoConstante(base, `${'A'.repeat(42)}B`)).toBe(false);
    expect(comparacaoTempoConstante('', '')).toBe(true);
  });
});

describe('quadros binários de prévia (F1.9)', () => {
  it('pede arraybuffer e encaminha binário cru sem JSON, com preview ws no hello', async () => {
    const socket = new SocketFalso();
    const binarios: Uint8Array[] = [];
    const pendente = conectar({
      url: 'ws://127.0.0.1:1',
      assinar: assinadorFalso([]),
      criarSocket: criado(socket),
      aoBinario: (bytes) => binarios.push(bytes),
      permitirSemToken: true,
    });
    socket.abrir();
    socket.entregar({ ...HELLO, auth: undefined, render: { ...HELLO.render, preview: 'ws' } });
    const transporte = await pendente;

    expect(transporte.hello.previa).toBe('ws');
    expect(socket.binaryType).toBe('arraybuffer');

    const quadro = new Uint8Array([1, 2, 3, 4, 5]);
    socket.entregarBinario(quadro);
    expect(binarios).toHaveLength(1);
    expect(Array.from(binarios[0] ?? [])).toEqual([1, 2, 3, 4, 5]);

    // Texto continua no caminho de sempre (o binário não engole o JSON).
    transporte.enviar({ t: 'ping', n: 1 });
    expect(JSON.parse(socket.enviados.at(-1) ?? '{}')).toEqual({ t: 'ping', n: 1 });
  });
});
