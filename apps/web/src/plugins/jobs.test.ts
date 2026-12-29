import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_JOB_SNAPSHOT,
  JobManager,
  MAX_COMPLETED_JOBS_PER_PLUGIN,
  getPluginJobManager,
  pluginJobSnapshot,
  setPluginJobManager,
  subscribePluginJobManager,
  type JobManagerOptions,
} from './jobs.ts';

function make(over: JobManagerOptions = {}) {
  const cancels: Array<[string, string]> = [];
  const starts: Array<[string, string, string]> = [];
  const logs: string[] = [];
  const mgr = new JobManager({
    sendCancel: (p, j) => { cancels.push([p, j]); },
    sendStart: (p, j, n) => { starts.push([p, j, n]); },
    log: (l, t) => logs.push(`${l}:${t}`),
    progressIntervalMs: 0,
    ...over,
  });
  return { mgr, cancels, starts, logs };
}

afterEach(() => {
  vi.useRealTimers();
  setPluginJobManager(null);
});

describe('JobManager — criação e estados', () => {
  it('cria job já em running quando há vaga, chama sendStart e devolve registro congelado', () => {
    const { mgr, starts } = make();
    const r = mgr.create('dev.a', '  Calcular   áreas ');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job).toMatchObject({ pluginId: 'dev.a', name: 'Calcular áreas', state: 'running', startedAt: expect.any(Number), endedAt: null });
    expect(r.job.progress).toEqual({ fraction: 0 });
    expect(Object.isFrozen(r.job)).toBe(true);
    expect(starts).toEqual([['dev.a', r.job.id, 'Calcular áreas']]);
    expect(mgr.snapshot().active).toBe(1);
    mgr.cleanup();
  });

  it('recusa plugin inválido sem lançar', () => {
    const { mgr } = make();
    expect(mgr.create('', 'x')).toMatchObject({ ok: false });
    expect(mgr.create(undefined as unknown as string, 'x')).toMatchObject({ ok: false });
    expect(mgr.snapshot().jobs).toHaveLength(0);
    mgr.cleanup();
  });

  it('respeita maxJobsPerPlugin e maxJobsGlobal', () => {
    const a = make({ maxJobsPerPlugin: 2, maxJobsGlobal: 3 });
    expect(a.mgr.create('p1', 'a').ok).toBe(true);
    expect(a.mgr.create('p1', 'b').ok).toBe(true);
    const third = a.mgr.create('p1', 'c');
    expect(third).toMatchObject({ ok: false });
    if (!third.ok) expect(third.error).toContain('suplemento');
    expect(a.mgr.create('p2', 'd').ok).toBe(true);
    const global = a.mgr.create('p2', 'e');
    expect(global).toMatchObject({ ok: false });
    if (!global.ok) expect(global.error).toContain('3');
    a.mgr.cleanup();

    // Limites pedidos acima do teto do contrato são limitados ao teto.
    const b = make({ maxJobsPerPlugin: 9999, maxConcurrent: 9999, maxConcurrentPerPlugin: 9999 });
    expect(b.mgr.create('p1', 'ok').ok).toBe(true);
    b.mgr.cleanup();
  });

  it('timeout inválido cai no padrão e o teto é respeitado (via cleanup limpa timers)', () => {
    const { mgr } = make();
    expect(mgr.create('p', 'x', { timeoutMs: -5 }).ok).toBe(true);
    expect(mgr.create('p', 'y', { timeoutMs: 10 ** 9 }).ok).toBe(true);
    mgr.cleanup();
  });
});

describe('JobManager — progresso', () => {
  it('normaliza número/patch, limita e ignora job inexistente/terminal', () => {
    const { mgr } = make();
    const r = mgr.create('p', 'T');
    if (!r.ok) return;
    const id = r.job.id;
    expect(mgr.updateProgress(id, 1.5)).toBe(true);
    expect(mgr.get(id)?.progress.fraction).toBe(1);
    expect(mgr.updateProgress(id, { done: 2, total: 4, message: '  lendo  ' })).toBe(true);
    expect(mgr.get(id)?.progress).toMatchObject({ fraction: 0.5, done: 2, total: 4, message: 'lendo' });
    expect(mgr.updateProgress(id, { fraction: -1, message: 'x'.repeat(500) })).toBe(true);
    const p = mgr.get(id)!.progress;
    expect(p.fraction).toBe(0);
    expect(p.message!.length).toBeLessThanOrEqual(160);
    // inválido não altera
    const before = mgr.snapshot();
    expect(mgr.updateProgress(id, { foo: 1 })).toBe(false);
    expect(mgr.updateProgress(id, Number.NaN)).toBe(false);
    expect(mgr.snapshot()).toBe(before);
    expect(mgr.updateProgress('nao-existe', 0.5)).toBe(false);
    mgr.finish(id, true);
    expect(mgr.updateProgress(id, 0.9)).toBe(false);
    mgr.cleanup();
  });

  it('coalesce publicações de progresso no intervalo e flush publica na hora', () => {
    vi.useFakeTimers();
    let t = 1000;
    const { mgr } = make({ progressIntervalMs: 50, now: () => t });
    const r = mgr.create('p', 'T');
    if (!r.ok) return;
    const id = r.job.id;
    const sub = vi.fn();
    mgr.subscribe(sub);
    // Primeiro update publica imediatamente.
    mgr.updateProgress(id, { fraction: 0.1, message: 'a' });
    expect(sub).toHaveBeenCalledTimes(1);
    const rev1 = mgr.snapshot().revision;
    // Segundos no mesmo intervalo apenas acumulam.
    t = 1010;
    mgr.updateProgress(id, { fraction: 0.2, message: 'b' });
    t = 1020;
    mgr.updateProgress(id, { fraction: 0.3 });
    expect(sub).toHaveBeenCalledTimes(1);
    expect(mgr.snapshot().revision).toBe(rev1);
    // Avança o relógio e o timer: uma única publicação com o último estado.
    t = 1050;
    vi.advanceTimersByTime(50);
    expect(sub).toHaveBeenCalledTimes(2);
    expect(mgr.get(id)?.progress).toMatchObject({ fraction: 0.3, message: 'b' });
    // prune/cleanup limpa timers pendentes
    t = 1060;
    mgr.updateProgress(id, 0.4);
    mgr.flush();
    expect(mgr.get(id)?.progress.fraction).toBe(0.4);
    mgr.cleanup();
  });
});

describe('JobManager — finish, cancelamento e falhas', () => {
  it('finish é idempotente e guarda resultado/erro', () => {
    const { mgr } = make();
    const a = mgr.create('p', 'ok');
    const b = mgr.create('p', 'erro');
    if (!a.ok || !b.ok) return;
    const sub = vi.fn();
    mgr.subscribe(sub);
    expect(mgr.finish(a.job.id, true, { total: 42 })).toBe(true);
    expect(mgr.finish(a.job.id, true, { total: 99 })).toBe(false);
    expect(mgr.finish(a.job.id, false, 'outra')).toBe(false);
    expect(mgr.get(a.job.id)).toMatchObject({ state: 'succeeded', result: { total: 42 } });
    expect(mgr.get(a.job.id)?.endedAt).toEqual(expect.any(Number));
    expect(sub).toHaveBeenCalledTimes(1);
    expect(mgr.finish(b.job.id, false, new Error('boom'))).toBe(true);
    expect(mgr.get(b.job.id)).toMatchObject({ state: 'failed', error: 'boom' });
    expect(mgr.finish(b.job.id, false, 'de novo')).toBe(false);
    expect(mgr.finish('desconhecido', true)).toBe(false);
    expect(sub).toHaveBeenCalledTimes(2);
    mgr.cleanup();
  });

  it('cancelar job em execução envia sendCancel, vira cancelling e só termina com finish; cancelar de novo é no-op', () => {
    const { mgr, cancels } = make();
    const r = mgr.create('p', 'T');
    if (!r.ok) return;
    const id = r.job.id;
    expect(mgr.cancel(id)).toBe(true);
    expect(cancels).toEqual([['p', id]]);
    expect(mgr.get(id)?.state).toBe('cancelling');
    expect(mgr.snapshot().active).toBe(1);
    expect(mgr.cancel(id)).toBe(false);
    // Resultado do Worker depois do pedido: vira cancelled (não succeeded/failed).
    expect(mgr.finish(id, true, 'tarde')).toBe(true);
    expect(mgr.get(id)).toMatchObject({ state: 'cancelled', endedAt: expect.any(Number) });
    expect(mgr.get(id)?.result).toBeUndefined();
    expect(mgr.snapshot().active).toBe(0);
    expect(mgr.cancel(id)).toBe(false);
    mgr.cleanup();
  });

  it('cancelar na fila marca cancelled na hora e avisa o Worker', () => {
    const { mgr, cancels } = make({ maxConcurrentPerPlugin: 1 });
    const a = mgr.create('p', 'a');
    const b = mgr.create('p', 'b');
    if (!a.ok || !b.ok) return;
    expect(b.job.state).toBe('queued');
    expect(mgr.cancel(b.job.id)).toBe(true);
    expect(mgr.get(b.job.id)?.state).toBe('cancelled');
    expect(cancels).toEqual([['p', b.job.id]]);
    mgr.cleanup();
  });

  it('sem sendCancel, cancelar em execução conclui na hora; sendCancel que lança não escapa', () => {
    const { mgr } = make({ sendCancel: undefined });
    const r = mgr.create('p', 'T');
    if (!r.ok) return;
    expect(mgr.cancel(r.job.id)).toBe(true);
    expect(mgr.get(r.job.id)?.state).toBe('cancelled');
    mgr.cleanup();

    const boom = make({ sendCancel: () => { throw new Error('worker sumiu'); } });
    const r2 = boom.mgr.create('p', 'T');
    if (!r2.ok) return;
    expect(() => boom.mgr.cancel(r2.job.id)).not.toThrow();
    expect(boom.mgr.get(r2.job.id)?.state).toBe('cancelled');
    expect(boom.logs.some((l) => l.includes('sendCancel'))).toBe(true);
    boom.mgr.cleanup();
  });

  it('cancelAllOfPlugin e failAllOfPlugin encerram só os jobs do plugin', () => {
    const { mgr, cancels } = make();
    const a1 = mgr.create('a', '1');
    const a2 = mgr.create('a', '2');
    const b1 = mgr.create('b', '1');
    if (!a1.ok || !a2.ok || !b1.ok) return;
    expect(mgr.cancelAllOfPlugin('a')).toBe(2);
    expect(mgr.get(a1.job.id)?.state).toBe('cancelling');
    expect(mgr.get(a2.job.id)?.state).toBe('cancelling');
    expect(mgr.get(b1.job.id)?.state).toBe('running');
    expect(cancels).toHaveLength(2);
    expect(mgr.cancelAllOfPlugin('a')).toBe(0);
    expect(mgr.failAllOfPlugin('a', 'desativado')).toBe(2);
    expect(mgr.get(a1.job.id)).toMatchObject({ state: 'failed', error: 'desativado' });
    expect(mgr.get(a2.job.id)).toMatchObject({ state: 'failed', error: 'desativado' });
    expect(mgr.get(b1.job.id)?.state).toBe('running');
    // Já terminais não são tocados.
    expect(mgr.failAllOfPlugin('a')).toBe(0);
    mgr.cleanup();
  });

  it('sendStart que lança marca o job como failed sem lançar', () => {
    const { mgr } = make({ sendStart: () => { throw new Error('sem worker'); } });
    const r = mgr.create('p', 'T');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(mgr.get(r.job.id)).toMatchObject({ state: 'failed', error: 'falha ao iniciar tarefa' });
    expect(mgr.snapshot().active).toBe(0);
    mgr.cleanup();
  });
});

describe('JobManager — fila e concorrência', () => {
  it('respeita a concorrência por plugin e começa o próximo ao concluir', () => {
    const { mgr, starts } = make();
    const a = mgr.create('p', 'a');
    const b = mgr.create('p', 'b');
    const c = mgr.create('p', 'c');
    if (!a.ok || !b.ok || !c.ok) return;
    expect([a.job.state, b.job.state, c.job.state]).toEqual(['running', 'running', 'queued']);
    expect(starts.map((s) => s[2])).toEqual(['a', 'b']);
    mgr.finish(a.job.id, true);
    expect(mgr.get(c.job.id)?.state).toBe('running');
    expect(starts.map((s) => s[2])).toEqual(['a', 'b', 'c']);
    mgr.cleanup();
  });

  it('respeita a concorrência global e libera vaga por outro plugin', () => {
    const { mgr } = make({ maxConcurrent: 2 });
    const p1 = mgr.create('p1', '1');
    const p2 = mgr.create('p2', '2');
    const p3 = mgr.create('p3', '3');
    if (!p1.ok || !p2.ok || !p3.ok) return;
    expect(p1.job.state).toBe('running');
    expect(p2.job.state).toBe('running');
    expect(p3.job.state).toBe('queued');
    expect(mgr.finish(p2.job.id, false, 'x')).toBe(true);
    expect(mgr.get(p3.job.id)?.state).toBe('running');
    mgr.cleanup();

    // Um plugin bloqueado no limite próprio não impede outro de usar vaga global.
    const fair = make({ maxConcurrent: 2, maxConcurrentPerPlugin: 1 });
    const x1 = fair.mgr.create('p1', 'x1');
    const x2 = fair.mgr.create('p1', 'x2');
    const y1 = fair.mgr.create('p2', 'y1');
    const z1 = fair.mgr.create('p3', 'z1');
    if (!x1.ok || !x2.ok || !y1.ok || !z1.ok) return;
    expect([x1.job.state, x2.job.state, y1.job.state, z1.job.state]).toEqual(['running', 'queued', 'running', 'queued']);
    fair.mgr.finish(y1.job.id, true);
    // x2 continua bloqueado pelo limite do plugin; z1 aproveita a vaga global.
    expect(fair.mgr.get(x2.job.id)?.state).toBe('queued');
    expect(fair.mgr.get(z1.job.id)?.state).toBe('running');
    fair.mgr.cleanup();
  });

  it('timeout do job marca failed e avisa sendCancel; cleanup limpa timers', () => {
    vi.useFakeTimers();
    const { mgr, cancels } = make();
    const r = mgr.create('p', 'longo', { timeoutMs: 1000 });
    if (!r.ok) return;
    vi.advanceTimersByTime(999);
    expect(mgr.get(r.job.id)?.state).toBe('running');
    vi.advanceTimersByTime(1);
    expect(mgr.get(r.job.id)).toMatchObject({ state: 'failed', error: 'tempo esgotado' });
    expect(cancels).toEqual([['p', r.job.id]]);
    // Timer pendente de outro job é descartado no cleanup (não dispara depois).
    const r2 = mgr.create('p', 'outro', { timeoutMs: 1000 });
    if (!r2.ok) return;
    mgr.cleanup();
    vi.advanceTimersByTime(5000);
    expect(mgr.snapshot().jobs).toHaveLength(0);
  });

  it('timeout durante cancelling conclui como cancelled', () => {
    vi.useFakeTimers();
    const { mgr } = make();
    const r = mgr.create('p', 'T', { timeoutMs: 1000 });
    if (!r.ok) return;
    mgr.cancel(r.job.id);
    expect(mgr.get(r.job.id)?.state).toBe('cancelling');
    vi.advanceTimersByTime(1000);
    expect(mgr.get(r.job.id)?.state).toBe('cancelled');
    mgr.cleanup();
  });
});

describe('JobManager — snapshot, limpeza e robustez', () => {
  it('snapshot é estável entre leituras e muda só quando o estado muda', () => {
    const { mgr } = make();
    const empty = mgr.snapshot();
    expect(mgr.snapshot()).toBe(empty);
    expect(mgr.list()).toBe(empty.jobs);
    const r = mgr.create('p', 'a');
    if (!r.ok) return;
    const s1 = mgr.snapshot();
    expect(s1).not.toBe(empty);
    expect(mgr.snapshot()).toBe(s1);
    expect(mgr.list('p')).toHaveLength(1);
    expect(mgr.list('outro')).toHaveLength(0);
    mgr.create('outro', 'b');
    expect(mgr.list('p')).toHaveLength(1);
    expect(mgr.snapshot().active).toBe(2);
    expect(mgr.list()).toHaveLength(2);
    expect(Object.isFrozen(s1.jobs)).toBe(true);
    mgr.cleanup();
  });

  it('assinantes com defeito não atrapalham os demais; desinscrição funciona', () => {
    const { mgr } = make();
    const calls: string[] = [];
    const off1 = mgr.subscribe(() => { throw new Error('ruim'); });
    const off2 = mgr.subscribe(() => calls.push('ok'));
    expect(() => mgr.create('p', 'a')).not.toThrow();
    expect(calls).toEqual(['ok']);
    off2();
    mgr.create('p', 'b');
    expect(calls).toEqual(['ok']);
    off1();
    expect(mgr.subscribe(null as unknown as () => void)).toBeTypeOf('function');
    mgr.cleanup();
  });

  it('clearCompleted remove terminais; cleanup por plugin remove registros e libera vaga global', () => {
    const { mgr, starts } = make({ maxConcurrent: 1 });
    const a = mgr.create('a', 'a1');
    const b = mgr.create('b', 'b1');
    if (!a.ok || !b.ok) return;
    expect(b.job.state).toBe('queued');
    expect(mgr.cleanup('a')).toBe(1);
    expect(mgr.get(a.job.id)).toBeNull();
    expect(mgr.get(b.job.id)?.state).toBe('running');
    expect(starts.map((s) => s[2])).toEqual(['a1', 'b1']);
    mgr.finish(b.job.id, true);
    expect(mgr.clearCompleted()).toBe(1);
    expect(mgr.snapshot().jobs).toHaveLength(0);
    expect(mgr.clearCompleted()).toBe(0);
    expect(mgr.cleanup()).toBe(0);
  });

  it('mantém histórico de concluídos limitado por plugin', () => {
    const { mgr } = make({ maxJobsPerPlugin: 64 });
    for (let i = 0; i < MAX_COMPLETED_JOBS_PER_PLUGIN + 5; i++) {
      const r = mgr.create('p', `t${i}`);
      if (r.ok) mgr.finish(r.job.id, true);
    }
    expect(mgr.list('p')).toHaveLength(MAX_COMPLETED_JOBS_PER_PLUGIN);
    mgr.cleanup();
  });

  it('métodos com argumentos inválidos nunca lançam', () => {
    const { mgr } = make();
    expect(() => mgr.updateProgress(null as unknown as string, {})).not.toThrow();
    expect(() => mgr.finish(null as unknown as string, true)).not.toThrow();
    expect(() => mgr.cancel(null as unknown as string)).not.toThrow();
    expect(() => mgr.cancelAllOfPlugin(null as unknown as string)).not.toThrow();
    expect(() => mgr.failAllOfPlugin(null as unknown as string)).not.toThrow();
    expect(() => mgr.cleanup('nada')).not.toThrow();
    expect(() => mgr.flush()).not.toThrow();
    expect(mgr.list('nada')).toEqual([]);
    expect(mgr.get('nada')).toBeNull();
    mgr.cleanup();
  });
});

describe('registro global (UI)', () => {
  it('set/get/subscribe/snapshot; sem gerente devolve snapshot vazio estável', () => {
    expect(getPluginJobManager()).toBeNull();
    expect(pluginJobSnapshot()).toBe(EMPTY_JOB_SNAPSHOT);
    expect(pluginJobSnapshot()).toBe(EMPTY_JOB_SNAPSHOT);
    const listener = vi.fn();
    const off = subscribePluginJobManager(listener);
    const mgr = new JobManager();
    setPluginJobManager(mgr);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPluginJobManager()).toBe(mgr);
    expect(pluginJobSnapshot()).toBe(mgr.snapshot());
    setPluginJobManager(mgr);
    expect(listener).toHaveBeenCalledTimes(1);
    const r = mgr.create('p', 'a');
    if (r.ok) expect(pluginJobSnapshot().jobs).toHaveLength(1);
    setPluginJobManager(null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(pluginJobSnapshot()).toBe(EMPTY_JOB_SNAPSHOT);
    off();
    mgr.cleanup();
  });
});
