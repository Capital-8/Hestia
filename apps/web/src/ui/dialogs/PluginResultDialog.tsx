import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { usePluginResult } from '../../plugins/pluginResult.ts';
import { Aviso, Botao, Rodape } from '../kit/index.ts';
import { txt } from '../ribbon/model.ts';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });

/**
 * Resultado de uma ação de suplemento (`DialogKind` 'pluginResult'): o texto que o handler devolveu. É dado não
 * confiável, por isso só aparece como texto simples (o React escapa; nada de HTML do suplemento).
 */
export function PluginResultDialog(): ReactElement | null {
  const { t, lang } = useT();
  const r = usePluginResult((s) => s.result);
  const [falha, setFalha] = useState<string | null>(null);
  if (!r) return null;
  const { saved } = r;
  const abrirPasta = saved?.reveal
    ? (): void => { setFalha(null); saved.reveal!().catch((e: unknown) => setFalha(e instanceof Error ? e.message : String(e))); }
    : null;
  return (
    <Dialog title={r.title ? txt(r.title, lang) : t('sup_result_title')} sub={r.pluginName} size="narrow" onClose={fechar} footer={<Rodape extras={abrirPasta ? <Botao onClick={abrirPasta}>{t('supio_open_folder')}</Botao> : undefined} onFechar={fechar} />}>
      <p className="km-pre">{txt(r.message, lang)}</p>
      {saved?.path ? <p className="km-caminho">{saved.path}</p> : null}
      {falha ? <Aviso nivel="erro">{falha}</Aviso> : null}
    </Dialog>
  );
}
