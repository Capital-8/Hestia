import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import type { IoProgress } from '../plugins/ioBridge.ts';
import { usePluginIoProgress } from '../plugins/pluginResult.ts';
import { Dialog } from './dialogs/Dialog.tsx';
import { Rodape } from './kit/index.ts';
import './PluginJobs.css';

/** Só mostra a janela se a operação passar deste tempo, em ms (evita piscar nas rápidas). */
const ESPERA_MS = 500;

/** Janela de andamento de importar/exportar de suplemento: tempo decorrido e Cancelar. */
export function PluginIoProgress(): ReactElement | null {
  const p = usePluginIoProgress((s) => s.progress);
  return p ? <Andamento key={p.startedAt} p={p} /> : null;
}

export function Andamento({ p, agora = Date.now }: { p: IoProgress; agora?: () => number }): ReactElement | null {
  const { t } = useT();
  const [ms, setMs] = useState(() => agora() - p.startedAt);
  useEffect(() => {
    const id = setInterval(() => setMs(agora() - p.startedAt), 250);
    return () => clearInterval(id);
  }, [p, agora]);
  if (ms < ESPERA_MS) return null;
  return (
    <Dialog title={t(p.kind === 'export' ? 'supio_exporting' : 'supio_importing')} sub={p.pluginName} size="narrow" onClose={p.cancel} footer={<Rodape onCancelar={p.cancel} />}>
      <p role="status" className="pj-io"><span className="pj-spin" aria-hidden="true" /> {t('supio_elapsed', { s: Math.floor(ms / 1000) })}</p>
    </Dialog>
  );
}
