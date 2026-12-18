import { describe, expect, it } from 'vitest';
import {
  CAP_JOBS_RUN,
  DEFAULT_JOB_TIMEOUT_MS,
  JOB_LIMITS,
  MAX_CONCURRENT_JOBS,
  MAX_CONCURRENT_JOBS_PER_PLUGIN,
  MAX_JOB_TIMEOUT_MS,
  MAX_JOBS_PER_PLUGIN,
  MAX_PROGRESS_BYTES,
  MAX_PROGRESS_MESSAGE_CHARS,
  clampJobTimeout,
  isActiveJobState,
  isJobLateralMessage,
  isTerminalJobState,
  mergeJobProgress,
  normalizeJobProgress,
  sanitizeJobError,
  sanitizeJobName,
  validateJobMessage,
  validateJobProgressPayload,
  type JobHostToWorker,
  type JobProgressReporter,
  type JobSpec,
  type JobWorkerToHost,
  type JobsContext,
} from './jobs.ts';

describe('limites de jobs', () => {
  it('exporta constantes coerentes entre si', () => {
    expect(MAX_JOBS_PER_PLUGIN).toBeGreaterThan(0);
    expect(MAX_CONCURRENT_JOBS).toBeGreaterThan(0);
    expect(MAX_CONCURRENT_JOBS_PER_PLUGIN).toBeGreaterThan(0);
    expect(MAX_CURRENT_LEQ_GLOBAL()).toBe(true);
    expect(JOB_LIMITS.maxJobsPerPlugin).toBe(MAX_JOBS_PER_PLUGIN);
    expect(JOB_LIMITS.maxConcurrent).toBe(MAX_CONCURRENT_JOBS);
    expect(JOB_LIMITS.maxProgressMsgChars).toBe(MAX_PROGRESS_MESSAGE_CHARS);
    expect(JOB_LIMITS.defaultTimeoutMs).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(JOB_LIMITS.maxTimeoutMs).toBe(MAX_JOB_TIMEOUT_MS);
    expect(MAX_PROGRESS_BYTES).toBeGreaterThan(MAX_PROGRESS_MESSAGE_CHARS);
    expect(CAP_JOBS_RUN).toBe('jobs.run');
  });

  it('clampJobTimeout usa padrão para inválido e respeita mínimo/teto', () => {
    expect(clampJobTimeout(undefined)).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(clampJobTimeout('x')).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(clampJobTimeout(Number.NaN)).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(clampJobTimeout(-10)).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(clampJobTimeout(1)).toBe(JOB_LIMITS.minTimeoutMs);
    expect(clampJobTimeout(5000)).toBe(5000);
    expect(clampJobTimeout(MAX_JOB_TIMEOUT_MS * 10)).toBe(MAX_JOB_TIMEOUT_MS);
  });
});

function MAX_CURRENT_LEQ_GLOBAL(): boolean {
  return MAX_CONCURRENT_JOBS_PER_PLUGIN <= MAX_CONCURRENT_JOBS;
}

describe('estados', () => {
  it('distingue ativos e terminais', () => {
    expect(isActiveJobState('queued')).toBe(true);
    expect(isActiveJobState('running')).toBe(true);
    expect(isActiveJobState('cancelling')).toBe(true);
    expect(isActiveJobState('succeeded')).toBe(false);
    expect(isActiveJobState('failed')).toBe(false);
    expect(isActiveJobState('cancelled')).toBe(false);
    for (const s of ['succeeded', 'failed', 'cancelled'] as const) expect(isTerminalJobState(s)).toBe(true);
    for (const s of ['queued', 'running', 'cancelling'] as const) expect(isTerminalJobState(s)).toBe(false);
  });
});

describe('normalizeJobProgress / validação de progresso', () => {
  it('aceita número como fração e limita a 0..1', () => {
    expect(normalizeJobProgress(0)).toEqual({ fraction: 0 });
    expect(normalizeJobProgress(0.25)).toEqual({ fraction: 0.25 });
    expect(normalizeJobProgress(3)).toEqual({ fraction: 1 });
    expect(normalizeJobProgress(-2)).toEqual({ fraction: 0 });
    expect(normalizeJobProgress(Number.NaN)).toBeNull();
    expect(normalizeJobProgress(Infinity)).toBeNull();
  });

  it('deriva fraction de done/total, inteiros e corta mensagem', () => {
    expect(normalizeJobProgress({ done: 1, total: 4 })).toEqual({ done: 1, total: 4, fraction: 0.25 });
    expect(normalizeJobProgress({ fraction: 0.9, done: 1, total: 4, message: 'lendo…' })).toEqual({
      fraction: 0.9,
      done: 1,
      total: 4,
      message: 'lendo…',
    });
    expect(normalizeJobProgress({ done: 2, total: 3.9 })).toMatchObject({ done: 2, total: 3 });
    expect(normalizeJobProgress({ total: 0, done: 0 })).toEqual({ done: 0, total: 0 });
    const long = normalizeJobProgress({ message: 'x'.repeat(MAX_PROGRESS_MESSAGE_CHARS + 50) });
    expect(long?.message).toHaveLength(MAX_PROGRESS_MESSAGE_CHARS);
  });

  it('rejeita tipos, valores negativos, chaves desconhecidas e payload grande', () => {
    expect(normalizeJobProgress(null)).toBeNull();
    expect(normalizeJobProgress([])).toBeNull();
    expect(normalizeJobProgress('50%')).toBeNull();
    expect(normalizeJobProgress({ fraction: 'x' })).toBeNull();
    expect(normalizeJobProgress({ done: -1, total: 2 })).toBeNull();
    expect(normalizeJobProgress({ total: Number.POSITIVE_INFINITY })).toBeNull();
    expect(normalizeJobProgress({ message: 42 })).toBeNull();
    expect(normalizeJobProgress({ porcentagem: 0.5 })).toBeNull();
    expect(normalizeJobProgress({ message: 'x'.repeat(MAX_PROGRESS_BYTES) })).toBeNull();
  });

  it('validateJobProgressPayload devolve problema legível ou null', () => {
    expect(validateJobProgressPayload(0.5)).toBeNull();
    expect(validateJobProgressPayload({ done: 1, total: 2, message: 'ok' })).toBeNull();
    expect(validateJobProgressPayload(Number.NaN)).toContain('finito');
    expect(validateJobProgressPayload('x')).toContain('número ou objeto');
    expect(validateJobProgressPayload({ foo: 1 })).toContain('desconhecido');
    expect(validateJobProgressPayload({ done: -1 })).toContain('>= 0');
    expect(validateJobProgressPayload({ message: 1 })).toContain('texto');
    expect(validateJobProgressPayload({ message: 'x'.repeat(MAX_PROGRESS_MESSAGE_CHARS * 4 + 1) })).toContain('longa');
  });

  it('mergeJobProgress mistura patch com anterior sem perder contagem/mensagem', () => {
    const a = mergeJobProgress(undefined, { fraction: 0.2, message: 'início' });
    expect(a).toEqual({ fraction: 0.2, message: 'início' });
    const b = mergeJobProgress(a, { done: 2, total: 4, fraction: 0.5 });
    expect(b).toEqual({ fraction: 0.5, done: 2, total: 4, message: 'início' });
    const c = mergeJobProgress(b, { message: 'fim' });
    expect(c).toEqual({ fraction: 0.5, done: 2, total: 4, message: 'fim' });
    // Mensagem vazia (trim) não apaga a anterior.
    expect(mergeJobProgress(c, { message: '' }).message).toBe('fim');
  });
});

describe('sanitização de texto', () => {
  it('nome nunca vazio e limitado', () => {
    expect(sanitizeJobName('  Calcular   Áreas  ')).toBe('Calcular Áreas');
    expect(sanitizeJobName('')).toBe('Tarefa');
    expect(sanitizeJobName(undefined)).toBe('Tarefa');
    expect(sanitizeJobName('a'.repeat(500))).toHaveLength(JOB_LIMITS.maxNameChars);
  });

  it('erro extrai Error/string/valor e nunca lança', () => {
    expect(sanitizeJobError(new Error('boom'))).toBe('boom');
    expect(sanitizeJobError('falhou')).toBe('falhou');
    expect(sanitizeJobError('')).toBe('falha na tarefa');
    const hostile = { toString: () => { throw new Error('não'); } };
    expect(sanitizeJobError(hostile)).toBe('falha na tarefa');
    expect(sanitizeJobError(new Error('x'.repeat(2000)))).toHaveLength(JOB_LIMITS.maxErrorChars);
  });
});

describe('mensagens laterais job.*', () => {
  const progress: JobWorkerToHost = { t: 'job.progress', id: 'j1', progress: { fraction: 0.5, message: 'ok' } };
  const result: JobWorkerToHost = { t: 'job.result', id: 'j1', ok: true, value: { n: 1 } };
  const cancel: JobHostToWorker = { t: 'job.cancel', id: 'j1' };
  const start: JobWorkerToHost = { t: 'job.start', reqId: 1, name: 'Calcular' };
  const started: JobHostToWorker = { t: 'job.started', reqId: 1, ok: true, id: 'j1' };

  it('aceita mensagens válidas e identifica prefixo job.', () => {
    for (const m of [progress, result, cancel, start, started]) {
      expect(validateJobMessage(m)).toBeNull();
      expect(isJobLateralMessage(m)).toBe(true);
    }
    expect(isJobLateralMessage({ t: 'port' })).toBe(false);
    expect(isJobLateralMessage(null)).toBe(false);
  });

  it('recusa payloads inválidos com motivo', () => {
    expect(validateJobMessage(null)).toContain('objeto');
    expect(validateJobMessage({ t: 'job.outro' })).toContain('desconhecido');
    expect(validateJobMessage({ ...start, name: '' })).toContain('name');
    expect(validateJobMessage({ ...start, name: 'a'.repeat(200) })).toContain('name');
    expect(validateJobMessage({ ...start, reqId: -1 })).toContain('reqId');
    expect(validateJobMessage({ ...start, timeoutMs: 0 })).toContain('timeoutMs');
    expect(validateJobMessage({ ...start, extra: 1 })).toContain('desconhecido');
    expect(validateJobMessage({ ...progress, id: '' })).toContain('id');
    expect(validateJobMessage({ ...progress, progress: { fraction: 'x' } })).toContain('fraction');
    expect(validateJobMessage({ ...progress, mensagem: 'x' })).toContain('desconhecido');
    expect(validateJobMessage({ ...result, ok: 'sim' })).toContain('ok');
    expect(validateJobMessage({ ...result, error: 42 })).toContain('error');
    expect(validateJobMessage({ ...cancel, id: 'x'.repeat(65) })).toContain('id');
    expect(validateJobMessage({ t: 'job.started', reqId: 1, ok: true })).toContain('id');
    expect(validateJobMessage({ ...started, ok: false, error: 'sem vaga' })).toBeNull();
  });

  it('recusa mensagem de progresso acima de MAX_PROGRESS_BYTES', () => {
    const huge = { t: 'job.progress', id: 'j1', progress: { message: 'x'.repeat(MAX_PROGRESS_BYTES) } };
    expect(validateJobMessage(huge)).toContain('acima de');
    const hugeResult = { t: 'job.result', id: 'j1', ok: true, value: 'x'.repeat(JOB_LIMITS.maxResultBytes + 10) };
    expect(validateJobMessage(hugeResult)).toContain('resultado');
  });
});

describe('tipos do contrato ctx.jobs', () => {
  it('JobSpec/JobsContext/JobProgressReporter compilam e descrevem run({ name, run(signal, progress) })', async () => {
    const reporter: JobProgressReporter = (p, m) => {
      if (typeof p === 'number' && m === undefined) return;
    };
    const spec: JobSpec<string> = {
      name: 'Teste',
      run: (signal, progress) => {
        expect(signal.aborted).toBe(false);
        progress(0.5, 'meio');
        reporter({ fraction: 0.5 });
        return Promise.resolve('ok');
      },
    };
    expect(typeof spec.run).toBe('function');
    // Contrato mínimo que a integração no Worker deve satisfazer.
    const ctx: JobsContext = {
      run: async (s) => ({ id: 'j1', done: Promise.resolve(s.run(new AbortController().signal, reporter)) }),
    };
    const h = await ctx.run(spec);
    expect(h.id).toBe('j1');
    expect(await h.done).toBe('ok');
  });
});
