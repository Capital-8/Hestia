import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import {
  EMPTY_JOB_SNAPSHOT,
  subscribePluginJobManager,
  getPluginJobManager,
} from '../plugins/jobs.ts';
import type { JobRecord, JobState } from '@hestia/plugin-api/src/jobs.ts';
import './PluginJobs.css';

const STATE_KEYS = {
  queued: 'supjob_state_queued',
  running: 'supjob_state_running',
  cancelling: 'supjob_state_cancelling',
  succeeded: 'supjob_state_succeeded',
  failed: 'supjob_state_failed',
  cancelled: 'supjob_state_cancelled',
} as const satisfies Record<JobState, string>;

const ACTIVE = new Set<JobState>(['queued', 'running', 'cancelling']);
const TERMINAL = new Set<JobState>(['succeeded', 'failed', 'cancelled']);
const RANK: Record<JobState, number> = { running: 0, cancelling: 1, queued: 2, failed: 3, succeeded: 4, cancelled: 5 };

function pctOf(job: JobRecord): number {
  if (job.state === 'succeeded') return 100;
  const f = Number.isFinite(job.progress.fraction) ? job.progress.fraction : 0;
  return Math.min(100, Math.max(0, Math.round(f * 100)));
}

/**
 * Indicador de tarefas em segundo plano de suplementos (`jobs.run`) na barra de status: mostra spinner/contador/barra
 * fina quando há jobs e um popover com nome, plugin, progresso, mensagem e cancelar. Nunca quebra sem gerente (retorna
 * null). Lê o `JobManager` global (`setPluginJobManager`/`getPluginJobManager`) e acompanha por `useSyncExternalStore`.
 */
export function PluginJobs(): ReactElement | null {
  const { t } = useT();
  const manager = useSyncExternalStore(subscribePluginJobManager, getPluginJobManager, getPluginJobManager);
  const subscribe = useCallback(
    (cb: () => void) => (manager ? manager.subscribe(cb) : () => undefined),
    [manager],
  );
  const snapshot = useCallback(() => (manager ? manager.snapshot() : EMPTY_JOB_SNAPSHOT), [manager]);
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const popId = useId();

  const jobs = useMemo(() => {
    const copy = [...snap.jobs];
    copy.sort((a, b) => RANK[a.state] - RANK[b.state] || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    return copy;
  }, [snap]);
  const activeCount = snap.active;
  const activeJobs = useMemo(() => jobs.filter((j) => ACTIVE.has(j.state)), [jobs]);
  const hasCompleted = useMemo(() => jobs.some((j) => TERMINAL.has(j.state)), [jobs]);
  const avgPct = activeJobs.length
    ? Math.round(activeJobs.reduce((sum, j) => sum + pctOf(j), 0) / activeJobs.length)
    : 0;
  const showPop = open && jobs.length > 0;

  useEffect(() => {
    if (jobs.length === 0 && open) setOpen(false);
  }, [jobs.length, open]);

  // Fecha com clique fora e com Esc (capturado antes do atalho global de cancelar ferramenta).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent): void => {
      const target = e.target;
      if (target instanceof Node && anchor.current && !anchor.current.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  // Ao abrir, foca o primeiro botão habilitado do popover (ou o próprio popover).
  useEffect(() => {
    if (!showPop) return;
    const first = pop.current?.querySelector<HTMLButtonElement>('button:not([disabled])');
    (first ?? pop.current)?.focus();
  }, [showPop]);

  if (!manager || jobs.length === 0) return null;

  const cancel = (id: string): void => {
    try {
      manager.cancel(id);
    } catch {
      /* o gerenciador nunca lança, mas o clique não pode derrubar a UI */
    }
  };
  const clearCompleted = (): void => {
    try {
      manager.clearCompleted();
    } catch {
      /* idem */
    }
  };
  const ariaLabel = t('supjob_indicator_aria', { n: activeCount });

  return (
    <div className="pj-anchor" ref={anchor} aria-live="off">
      <button
        ref={trigger}
        type="button"
        className={`pj-btn${activeCount > 0 ? ' active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={showPop}
        aria-controls={showPop ? popId : undefined}
        aria-label={ariaLabel}
        title={t('supjob_title')}
        onClick={() => setOpen((o) => !o)}
      >
        {activeCount > 0 ? <span className="pj-spin" aria-hidden="true" /> : null}
        <span>{t('supjob_indicator', { n: activeCount })}</span>
        {activeCount > 0 ? (
          <span className="pj-mini-bar" aria-hidden="true">
            <span style={{ width: `${avgPct}%` }} />
          </span>
        ) : null}
      </button>
      {showPop && (
        <div id={popId} ref={pop} role="dialog" aria-label={t('supjob_title')} className="pj-pop" tabIndex={-1}>
          <div className="pj-head">
            <h3>{t('supjob_title')}</h3>
            <button type="button" className="pj-clear" disabled={!hasCompleted} onClick={clearCompleted}>
              {t('supjob_clear')}
            </button>
          </div>
          <ul className="pj-list">
            {jobs.map((job) => {
              const pct = pctOf(job);
              const canCancel = job.state === 'running' || job.state === 'queued';
              return (
                <li key={job.id} className={`pj-item ${job.state}`}>
                  <div className="pj-row">
                    <span className="pj-name" title={job.name}>{job.name}</span>
                    <span className="pj-state">{t(STATE_KEYS[job.state])}</span>
                  </div>
                  <div className="pj-owner">{t('supjob_owner', { name: job.pluginId })}</div>
                  <div
                    className="pj-track"
                    role="progressbar"
                    aria-label={t('supjob_progress_aria', { name: job.name, pct })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                  >
                    <div className="pj-fill" style={{ width: `${pct}%` }} />
                  </div>
                  {job.progress.message ? <div className="pj-msg">{job.progress.message}</div> : null}
                  {job.state === 'failed' && job.error ? <div className="pj-err" role="alert">{job.error}</div> : null}
                  {canCancel ? (
                    <div className="pj-actions">
                      <button
                        type="button"
                        className="pj-cancel"
                        aria-label={t('supjob_cancel_aria', { name: job.name })}
                        onClick={() => cancel(job.id)}
                      >
                        {t('supjob_cancel')}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
