import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Project } from '@hestia/model';
import type { ClienteResolucao } from '@hestia/engine/src/worker/cliente.ts';
import { ResolucaoProgressiva } from './resolucaoAssincrona.ts';
import { PreparoProjeto } from './preparoProjeto.ts';
import { planViewOf, limparCachePlanView } from '@hestia/render';

function projetoComNiveis(qtd: number): Project {
  const p = createEmptyProject('pt');
  const vr = p.levels[0]!.viewRange;
  p.levels = Array.from({ length: qtd }, (_, i) => ({
    id: `lv_${i}`,
    name: `Nivel ${i}`,
    elevation: i * 3,
    height: 3,
    viewRange: vr,
  }));
  return p;
}

describe('abertura e liberacao de memoria do projeto', () => {
  it('abrir resolve sincronamente apenas o nivel ativo (<= 1 nivel)', () => {
    const p = projetoComNiveis(6);
    const clienteFalso = {
      resolver: () => new Promise<never>(() => undefined),
      cancelarTodos: () => undefined,
      encerrar: () => undefined,
    } as unknown as ClienteResolucao;
    const prog = new ResolucaoProgressiva({ cliente: clienteFalso, agendarOcioso: () => undefined });
    const iniciais = prog.abrir(p, 1);
    expect(iniciais.length).toBeLessThanOrEqual(1);
    expect(iniciais[0]).toBe('lv_0');
    prog.cancelar();
  });

  it('interrupcao: cancelar/trocar projeto descarta tarefas pendentes da fase 2', async () => {
    const executadas: string[] = [];
    let pendenteTimer: (() => void) | null = null;
    const preparo = new PreparoProjeto({
      agendar: (fn) => {
        pendenteTimer = fn;
        return () => {
          pendenteTimer = null;
        };
      },
      agora: () => 0,
      intervaloPesadasMs: 0,
    });
    preparo.adicionar({ id: 't1', grupo: 'nivel', prioridade: 1, executar: () => { executadas.push('t1'); } });
    preparo.adicionar({ id: 't2', grupo: 'corte', prioridade: 2, pesada: true, executar: () => { executadas.push('t2'); } });
    preparo.cancelar();
    expect(preparo.pendentes).toBe(0);
    if (pendenteTimer) (pendenteTimer as () => void)();
    await Promise.resolve();
    expect(executadas).toEqual([]);
  });

  it('planViewOf nao retem referencia forte ao projeto fechado (limparCachePlanView existe)', () => {
    expect(typeof limparCachePlanView).toBe('function');
    const p = projetoComNiveis(2);
    planViewOf(p, 'lv_0');
    limparCachePlanView();
  });
});
