import { useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { aplicarLocalizacao, formDaLocalizacao, formMudou, problemaDoForm, type FormLocalizacao } from './localizacaoForm.ts';
import { fecharLocalizacao, useLocalizacaoAberta } from './localizacaoAberta.ts';

/**
 * Diálogo "Localização" (aba Gerenciar › Gerenciar projeto): leste, norte, altitude da cota zero, norte verdadeiro (graus) e
 * sistema de referência. Aplicar grava `setLocalizacao` (um passo de desfazer). A lógica está em `localizacaoForm.ts`.
 */
export function LocalizacaoDialog(): ReactElement | null {
  return useLocalizacaoAberta() ? <LocalizacaoCorpo /> : null;
}

function LocalizacaoCorpo(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const [f, setF] = useState<FormLocalizacao>(() => formDaLocalizacao(p));
  const [erro, setErro] = useState<string | null>(null);
  const mude = (patch: Partial<FormLocalizacao>): void => {
    setF((a) => ({ ...a, ...patch }));
    setErro(null);
  };
  const problema = problemaDoForm(f, lang) ?? erro;
  const aplicar = (): void => {
    const r = aplicarLocalizacao(editor.store, f, t('ui_loc_rotulo_undo'), lang);
    if (r) {
      setErro(r);
      return;
    }
    fecharLocalizacao();
    useUi.setState({ status: { key: 'ui_loc_status' } });
  };
  return (
    <Dialog
      title={t('ui_loc_titulo')}
      sub={t('ui_loc_sub')}
      onClose={fecharLocalizacao}
      onSubmit={aplicar}
      footer={
        <Rodape
          esquerda={<Botao onClick={() => setF({ origemE: 0, origemN: 0, cotaZero: 0, norteGraus: 0, sistema: '' })}>{t('ui_loc_zerar')}</Botao>}
          onCancelar={fecharLocalizacao}
          onAplicar={aplicar}
          aplicarDesabilitado={problema !== null || !formMudou(f, p)}
        />
      }
    >
      <LinhaCampo rotulo={t('ui_loc_leste')} id="loc-e">
        {(id) => <CampoNumero id={id} quantity="length" value={f.origemE} onCommit={(v) => mude({ origemE: v })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('ui_loc_norte')} id="loc-n">
        {(id) => <CampoNumero id={id} quantity="length" value={f.origemN} onCommit={(v) => mude({ origemN: v })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('ui_loc_cota_zero')} id="loc-z">
        {(id) => <CampoNumero id={id} quantity="length" value={f.cotaZero} onCommit={(v) => mude({ cotaZero: v })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('ui_loc_norte_verdadeiro')} id="loc-nv">
        {(id) => <CampoNumero id={id} suffix="°" decimals={4} value={f.norteGraus} onCommit={(v) => mude({ norteGraus: v })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('ui_loc_sistema')} id="loc-sis">
        {(id) => <CampoTexto id={id} value={f.sistema} placeholder={t('ui_loc_sistema_ex')} onCommit={(v) => mude({ sistema: v })} />}
      </LinhaCampo>
      <Dica>{t('ui_loc_ajuda')}</Dica>
      {problema ? <Aviso nivel="erro">{problema}</Aviso> : null}
    </Dialog>
  );
}
