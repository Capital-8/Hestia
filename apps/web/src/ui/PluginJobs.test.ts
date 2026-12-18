import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { JobManager, setPluginJobManager } from '../plugins/jobs.ts';
import { PluginJobs } from './PluginJobs.tsx';

afterEach(() => {
  setPluginJobManager(null);
});

describe('PluginJobs (indicador na barra de status)', () => {
  it('sem gerente global retorna null sem quebrar', () => {
    expect(renderToStaticMarkup(createElement(PluginJobs))).toBe('');
  });

  it('sem jobs retorna null; com job ativo mostra indicador acessível', () => {
    const mgr = new JobManager();
    setPluginJobManager(mgr);
    expect(renderToStaticMarkup(createElement(PluginJobs))).toBe('');
    const r = mgr.create('dev.exemplo.calc', 'Calcular áreas');
    if (r.ok) mgr.updateProgress(r.job.id, { fraction: 0.4, message: 'lendo' });
    const html = renderToStaticMarkup(createElement(PluginJobs));
    expect(html).toContain('aria-label="Tarefas em segundo plano: 1 ativa(s)"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Tarefas 1');
    expect(html).toContain('pj-spin');
    mgr.cleanup();
  });

  it('com apenas jobs concluídos ainda mostra o indicador (para limpar concluídas)', () => {
    const mgr = new JobManager();
    setPluginJobManager(mgr);
    const r = mgr.create('dev.exemplo.calc', 'Calcular áreas');
    if (r.ok) mgr.finish(r.job.id, true);
    const html = renderToStaticMarkup(createElement(PluginJobs));
    expect(html).toContain('Tarefas 0');
    expect(html).not.toContain('pj-spin');
    mgr.cleanup();
  });
});
