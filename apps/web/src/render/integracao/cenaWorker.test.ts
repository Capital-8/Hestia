/**
 * Worker de cena: protocolo (buffers transferidos, hashes já conhecidos não reenviados), cancelamento de pedido velho,
 * caminho de reserva síncrono e igualdade com a montagem síncrona.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makeWall, type Project } from '@hestia/model';
import { ResolucaoCancelada } from '@hestia/engine/src/worker/protocolo.ts';
import type { SceneMesh, SceneSnapshot } from '@hestia/plugin-api';
import { cameraInicial } from '../camera/orbit.ts';
import { limparCacheCenaHost, montarCenaDoProjeto, montarCenaDoProjetoAsync } from './cenaHost.ts';
import { ClienteCena, criarClienteCena, empacotarMalhas, reidratarMalha, type ExecutorCena } from './cenaWorker.ts';
import { criarWorkerCenaSimulado } from './cenaWorkerSimulado.helper.ts';

const CAMERA = cameraInicial(null);
const opcoes = (revision = 1) => ({ camera: CAMERA, revision });

function projeto(paredes = 6): Project {
  const p = createEmptyProject();
  for (let i = 0; i < paredes; i++) {
    const id = `w${i}`;
    p.elements[id] = { ...makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: i * 4, y: 0 }, b: { x: i * 4 + 4, y: 0 } }), order: i + 1 };
  }
  return p;
}

const sem = (c: SceneSnapshot): string => JSON.stringify(c);

describe('worker de cena', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sem Worker no ambiente o cliente nasce indisponível e a montagem é a síncrona', async () => {
    expect(criarClienteCena().disponivel).toBe(false);
    const p = projeto();
    limparCacheCenaHost();
    const sincrona = montarCenaDoProjeto(p, opcoes());
    limparCacheCenaHost();
    expect(sem(await montarCenaDoProjetoAsync(p, opcoes(), new ClienteCena()))).toBe(sem(sincrona));
  });

  it('cena pelo worker é igual à síncrona; buffers vão transferidos e só os de malha nova', async () => {
    const p = projeto();
    limparCacheCenaHost();
    const sincrona = montarCenaDoProjeto(p, opcoes());
    const worker = criarWorkerCenaSimulado();
    const cliente = new ClienteCena({ criarWorker: () => worker });
    const viaWorker = await montarCenaDoProjetoAsync(p, opcoes(), cliente);
    expect(sem(viaWorker)).toBe(sem(sincrona));
    expect(worker.respostas[0]!.buffers!.length).toBeGreaterThan(0);
    // Zero cópia: todos os buffers da resposta estavam na lista de transferência.
    expect(worker.transferidos[0]).toBeGreaterThanOrEqual(worker.respostas[0]!.buffers!.length * 2);

    // Mesmo projeto de novo: nada de malha nova atravessa; o projeto também não é reenviado.
    const denovo = await montarCenaDoProjetoAsync(p, opcoes(2), cliente);
    expect(worker.respostas[1]!.buffers).toEqual([]);
    expect(worker.enviadas[1]!.projeto).toBeUndefined();
    expect(sem({ ...denovo, revision: 1 })).toBe(sem(viaWorker));

    // Editar uma parede: só a malha dela (e dependentes) volta.
    const editado: Project = { ...p, elements: { ...p.elements, w2: { ...p.elements.w2!, b: { x: 12, y: 3 } } as never } };
    const comEdicao = await montarCenaDoProjetoAsync(editado, opcoes(3), cliente);
    expect(worker.respostas[2]!.buffers!.length).toBeLessThan(worker.respostas[0]!.buffers!.length);
    limparCacheCenaHost();
    expect(sem(comEdicao)).toBe(sem(montarCenaDoProjeto(editado, opcoes(3))));
  });

  it('as malhas reidratadas são exatamente as extraídas (Float64 preserva os doubles)', () => {
    const malha: SceneMesh = {
      vertexCount: 3,
      indexCount: 3,
      positions: [0.1, 1 / 3, Math.PI, 1, 0, 0, 0, 1, 0],
      uvs: [0, 0, 1, 0, 0, 1],
      indices: [0, 1, 2],
      groups: [{ start: 0, count: 3, materialId: 'm' }],
      hash: 'blake3:x',
    };
    const pacote = empacotarMalhas(new Map([['a', malha], ['b', malha]]), new Set());
    expect(pacote.buffers).toHaveLength(1);
    expect(reidratarMalha(pacote.entidades![0]![1], pacote.buffers![0]!)).toEqual(malha);
    expect(empacotarMalhas(new Map([['a', malha]]), new Set(['blake3:x'])).buffers).toEqual([]);
  });

  it('pedido novo cancela o antigo (rejeita como substituído) e só o novo vale', async () => {
    // Relógio simulado: com o real, uma pausa da máquina entre os dois pedidos deixava o velho rodar antes do cancelamento.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p1 = projeto(4);
    const p2 = projeto(5);
    const worker = criarWorkerCenaSimulado({ latenciaMs: 5 });
    const cliente = new ClienteCena({ criarWorker: () => worker });
    const velho = cliente.extrair(p1, []);
    const novo = cliente.extrair(p2, []);
    await expect(velho).rejects.toBeInstanceOf(ResolucaoCancelada);
    let respondeu = false;
    const marcar = (): void => {
      respondeu = true;
    };
    novo.then(marcar, marcar);
    while (!respondeu) await vi.advanceTimersByTimeAsync(5);
    const malhas = await novo;
    expect([...malhas.keys()].sort()).toEqual(['w0', 'w1', 'w2', 'w3', 'w4']);
    expect(worker.enviadas.some((m) => m.tipo === 'cancelar')).toBe(true);
    // O pedido velho não chegou a rodar: o worker só respondeu uma vez.
    expect(worker.respostas).toHaveLength(1);
    // Cancelamento explícito.
    const outro = cliente.extrair(p1, []);
    cliente.cancelar();
    await expect(outro).rejects.toMatchObject({ motivo: 'cancelado' });
  });

  it('worker que cai ou responde erro: o cliente fica indisponível e a montagem cai no caminho síncrono, com o mesmo resultado', async () => {
    const p = projeto();
    limparCacheCenaHost();
    const sincrona = montarCenaDoProjeto(p, opcoes());

    const quebrado = criarWorkerCenaSimulado({ latenciaMs: 5 });
    const c1 = new ClienteCena({ criarWorker: () => quebrado });
    const emAndamento = montarCenaDoProjetoAsync(p, opcoes(), c1);
    quebrado.quebrar();
    limparCacheCenaHost();
    expect(sem(await emAndamento)).toBe(sem(sincrona));
    expect(c1.disponivel).toBe(false);

    const falho: ExecutorCena = {
      extrair: () => {
        throw new Error('falha de teste');
      },
    };
    const c2 = new ClienteCena({ criarWorker: () => criarWorkerCenaSimulado({ executor: falho }) });
    limparCacheCenaHost();
    expect(sem(await montarCenaDoProjetoAsync(p, opcoes(), c2))).toBe(sem(sincrona));
    // Erro do extrator não derruba o worker: o próximo pedido ainda tenta nele.
    expect(c2.disponivel).toBe(true);

    const semWorker = new ClienteCena({
      criarWorker: () => {
        throw new Error('sem Worker');
      },
    });
    expect(semWorker.disponivel).toBe(false);
  });

  it('resposta sem os buffers de uma malha que o cliente achava ter refaz o pedido sem `conhecidos`', async () => {
    const p = projeto(3);
    const worker = criarWorkerCenaSimulado();
    const cliente = new ClienteCena({ criarWorker: () => worker });
    await cliente.extrair(p, []);
    // Simula poda no cliente com o pedido em voo: o worker assume malhas conhecidas que o cliente já não tem.
    const original = worker.postMessage.bind(worker);
    let primeira = true;
    worker.postMessage = (m: unknown): void => {
      const msg = m as { conhecidos?: string[]; tipo: string };
      if (primeira && msg.tipo === 'cena') {
        primeira = false;
        msg.conhecidos = ['*'];
        // o worker usa a lista enviada: marcamos todas as malhas como conhecidas
        const todos = (worker.respostas[0]!.entidades ?? []).map(([, mm]) => mm.hash);
        msg.conhecidos = todos;
      }
      original(msg);
    };
    (cliente as unknown as { malhas: Map<string, SceneMesh> }).malhas.clear();
    const malhas = await cliente.extrair({ ...p }, []);
    expect(malhas.size).toBe(3);
    const cenas = worker.enviadas.filter((m) => m.tipo === 'cena');
    expect(cenas[cenas.length - 1]!.conhecidos).toEqual([]);
  });
});
