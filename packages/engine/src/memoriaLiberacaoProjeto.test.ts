import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Project } from '@hestia/model';
import {
  esvaziarCacheDeJuncao,
  junctionLevel,
  estatisticasCacheJuncaoNivel,
  zerarEstatisticasCacheJuncaoNivel,
} from './junctionLevel.ts';
import { calcularCorteDaVista, limparSecoesIncrementais, tamanhoCacheSecoesIncrementais } from './sectionIncremental.ts';
import { limparCachesDeConteudo } from './cachesDeConteudo.ts';
import { limparCacheSecaoElementos } from './sectionCacheElemento.ts';
import { ClienteResolucao, type WorkerLike } from './worker/cliente.ts';
import { instalarServidor, type EscopoServidor } from './worker/servidor.ts';

function projetoComNivel(levelId: string, viewId: string): Project {
  const p = createEmptyProject('pt');
  const vr = p.levels[0]!.viewRange;
  p.levels = [{ id: levelId, name: levelId, elevation: 0, viewRange: vr }];
  p.views = [
    {
      id: viewId,
      kind: 'section',
      name: viewId,
      a: { x: 0, y: 0 },
      b: { x: 4, y: 0 },
      depth: 4,
    },
  ];
  return p;
}

describe('memoria e liberacao de projeto no motor', () => {
  it('limita o crescimento de cacheConteudoJuncao e levelCache em muitos niveis abertos/fechados', () => {
    esvaziarCacheDeJuncao();
    zerarEstatisticasCacheJuncaoNivel();
    const total = 80;
    const projetos: Project[] = [];
    for (let i = 0; i < total; i++) {
      const id = `lv_mem_${i}`;
      const p = projetoComNivel(id, `sec_mem_${i}`);
      junctionLevel(p, id);
      projetos.push(p);
    }
    // Passa uma copia rasa (identidade nova, mesmo conteudo) para ignorar o WeakMap por projeto
    // e testar diretamente se o cacheConteudoJuncao (Map forte) expulsou a entrada antiga via LRU.
    const antes = estatisticasCacheJuncaoNivel();
    junctionLevel({ ...projetos[0]! }, 'lv_mem_0');
    const depois = estatisticasCacheJuncaoNivel();
    expect(depois.acertos - antes.acertos).toBe(0);
    expect(depois.calculos - antes.calculos).toBe(1);
    esvaziarCacheDeJuncao();
  });

  it('limita o cache de secoes incrementais por vista e permite esvaziar ao fechar projeto', () => {
    expect(typeof limparSecoesIncrementais).toBe('function');
    expect(typeof tamanhoCacheSecoesIncrementais).toBe('function');
    limparSecoesIncrementais();
    for (let i = 0; i < 40; i++) {
      const p = projetoComNivel(`lv_s_${i}`, `sec_s_${i}`);
      calcularCorteDaVista(p, `sec_s_${i}`);
    }
    expect(tamanhoCacheSecoesIncrementais()).toBeLessThanOrEqual(24);
    limparSecoesIncrementais();
    expect(tamanhoCacheSecoesIncrementais()).toBe(0);
  });

  it('limparCachesDeConteudo, limparCacheSecaoElementos e ClienteResolucao.reiniciarWorker liberam retentores e recriam worker', async () => {
    limparCachesDeConteudo();
    limparCacheSecaoElementos();
    let criados = 0;
    let terminados = 0;
    const criarWorker = (): WorkerLike => {
      criados++;
      const w: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage: (msg: unknown) => {
          const id = (msg as { id?: number; tipo?: string }).id;
          if ((msg as { tipo?: string }).tipo === 'cancelar' || id === undefined) return;
          setTimeout(() => w.onmessage?.({ data: { id, resultado: { ok: true }, erro: null } }), 0);
        },
        terminate: () => { terminados++; },
      };
      return w;
    };
    const cli = new ClienteResolucao({ usarWorker: true, criarWorker });
    expect(criados).toBe(1);
    const p = projetoComNivel('lv_r', 'sec_r');
    await cli.resolver('nivel', 'lv_r', p, 1);
    cli.reiniciarWorker();
    expect(terminados).toBe(1);
    expect(cli.pendentesAbertos).toBe(0);
    await cli.resolver('nivel', 'lv_r', p, 2);
    expect(criados).toBe(2);
    cli.encerrar();
    expect(terminados).toBe(2);
  });

  it('ClienteResolucao.limparCachesWorker envia limpar e mantem o worker vivo sem perder aquecimento Wasm', async () => {
    const mensagens: unknown[] = [];
    let criados = 0;
    let terminados = 0;
    const criarWorker = (): WorkerLike => {
      criados++;
      const w: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage: (msg: unknown) => {
          mensagens.push(msg);
          const id = (msg as { id?: number; tipo?: string }).id;
          const tipo = (msg as { tipo?: string }).tipo;
          if (tipo === 'cancelar' || tipo === 'limpar' || id === undefined) return;
          setTimeout(() => w.onmessage?.({ data: { id, resultado: { ok: true }, erro: null } }), 0);
        },
        terminate: () => { terminados++; },
      };
      return w;
    };
    const cli = new ClienteResolucao({ usarWorker: true, criarWorker });
    const p = projetoComNivel('lv_l', 'sec_l');
    await cli.resolver('nivel', 'lv_l', p, 1);
    cli.limparCachesWorker();
    expect(terminados).toBe(0);
    expect(criados).toBe(1);
    expect(mensagens.some((m) => (m as { tipo?: string }).tipo === 'limpar')).toBe(true);
    // Próximo pedido da mesma versão reenvia estrutura completa (enviado foi zerado) e reutiliza o mesmo worker.
    await cli.resolver('nivel', 'lv_l', p, 1);
    expect(criados).toBe(1);
    const ultimo = mensagens[mensagens.length - 1] as { projeto?: { estrutura?: Project } };
    expect(ultimo.projeto?.estrutura).toBe(p);
    cli.encerrar();
  });

  it('instalarServidor solta projeto anterior ao receber limpar e preserva caches por conteudo limitados', async () => {
    limparSecoesIncrementais();
    const respostas: unknown[] = [];
    const escopo: EscopoServidor = {
      onmessage: null,
      postMessage: (m) => { respostas.push(m); },
    };
    const desinstalar = instalarServidor(escopo);
    try {
      const p = projetoComNivel('lv_srv', 'sec_srv');
      escopo.onmessage?.({ data: { id: 1, tipo: 'corte', nivel: 'sec_srv', projeto: { versao: 1, estrutura: p } } });
      await new Promise((r) => setTimeout(r, 20));
      expect(tamanhoCacheSecoesIncrementais()).toBeGreaterThan(0);

      escopo.onmessage?.({ data: { tipo: 'limpar' } });
      expect(tamanhoCacheSecoesIncrementais()).toBeGreaterThan(0);
      // Pedido seguinte sem estrutura deve acusar projeto-ausente porque `ultimo` foi zerado.
      escopo.onmessage?.({ data: { id: 2, tipo: 'corte', nivel: 'sec_srv', projeto: { versao: 1 } } });
      expect(respostas.some((r) => (r as { id?: number; erro?: string }).id === 2 && (r as { erro?: string }).erro === 'projeto-ausente')).toBe(true);
    } finally {
      desinstalar();
      limparSecoesIncrementais();
    }
  });
});
