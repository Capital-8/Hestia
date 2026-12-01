import { useState, type ReactElement } from 'react';
import {
  defaultUnits,
  quantityUnits,
  type QuantityUnit,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { useUnits } from '../useUnits.ts';
import { Alternar, Aviso, Botao, LinhaCampo, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import {
  QUANTITY_KEYS,
  applyDraft,
  draftFrom,
  exampleLines,
  quantityLabels,
  unitLabels,
  validateDraft,
  type QuantityKey,
  type UnitsDraft,
} from './unitsDialogModel.ts';
import './kitMigrados.css';

const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
const FRACOES = [2, 4, 8, 16, 32, 64] as const;

function rotuloFracao(d: number): string {
  return `1/${d}"`;
}

export function UnitsDialog(): ReactElement {
  const { t, lang } = useT();
  const units = useUnits();
  const labels = quantityLabels(lang);
  const unidades = unitLabels(lang);
  const [draft, setDraft] = useState<UnitsDraft>(() => draftFrom(units));
  const [erro, setErro] = useState('');
  const mudar = (q: QuantityKey, patch: Record<string, unknown>): void =>
    setDraft((d) => ({ ...d, [q]: { ...d[q], ...patch } }) as unknown as UnitsDraft);
  const restaurar = (): void => {
    setDraft(draftFrom(defaultUnits()));
    setErro('');
  };
  const confirmar = (): void => {
    const problema = validateDraft(draft, lang);
    if (problema) {
      setErro(problema);
      return;
    }
    editor.store.exec({ type: 'setSettings', patch: { units: applyDraft(draft) } });
    close();
  };
  return (
    <Dialog
      title={t('dlc_units_title')}
      sub={t('dlc_units_sub')}
      size="mid"
      onClose={close}
      footer={<Rodape
        esquerda={<Botao onClick={restaurar}>{t('dlc_units_restore')}</Botao>}
        onCancelar={close}
        onOk={confirmar}
      />}
    >
      <table className="layers units">
        <thead>
          <tr>
            <th>{t('dlc_units_quantity')}</th>
            <th>{t('dlc_unit')}</th>
            <th>{t('dlc_units_decimals')}</th>
            <th>{t('dlc_units_suppress_zeros')}</th>
          </tr>
        </thead>
        <tbody>
          {QUANTITY_KEYS.map((q) => {
            const f = draft[q];
            const opcoes = quantityUnits(q) as readonly QuantityUnit[];
            return (
              <tr key={q}>
                <td>{labels[q]}</td>
                <td>
                  <Lista
                    id={`un-${q}`}
                    ariaLabel={t('dlc_aria_units_unit', { label: labels[q] })}
                    value={f.unit}
                    opcoes={opcoes.map((u) => ({ valor: u, rotulo: unidades[u] }))}
                    onChange={(v) => mudar(q, { unit: v })}
                  />
                </td>
                <td>
                  {f.unit === 'ft-in' ? (
                    <Lista
                      ariaLabel={t('dlc_aria_units_fraction', { label: labels[q] })}
                      value={String(f.denominator)}
                      opcoes={FRACOES.map((d) => ({ valor: String(d), rotulo: rotuloFracao(d) }))}
                      onChange={(v) => mudar(q, { denominator: Number(v) })}
                    />
                  ) : (
                    <Lista
                      ariaLabel={t('dlc_aria_units_decimals', { label: labels[q] })}
                      value={String(f.decimals)}
                      opcoes={[0, 1, 2, 3, 4, 5].map((n) => ({ valor: String(n), rotulo: String(n) }))}
                      onChange={(v) => mudar(q, { decimals: Number(v) })}
                    />
                  )}
                </td>
                <td>
                  <Alternar
                    checked={f.suppressZeros}
                    onChange={(v) => mudar(q, { suppressZeros: v })}
                  >
                    <span className="km-sr-only">{t('dlc_aria_units_suppress', { label: labels[q] })}</span>
                  </Alternar>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <LinhaCampo rotulo={t('dlc_units_decimal_symbol')} id="un-decimal">
        <Lista
          id="un-decimal"
          ariaLabel={t('dlc_units_decimal_symbol')}
          value={draft.decimalSymbol}
          opcoes={[
            { valor: ',', rotulo: t('dlc_units_comma') },
            { valor: '.', rotulo: t('dlc_units_period') },
          ]}
          onChange={(v) => setDraft((d) => ({ ...d, decimalSymbol: v === '.' ? '.' : ',' }))}
        />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlc_units_currency')} id="un-currency">
        <input
          id="un-currency"
          className="input"
          aria-label={t('dlc_units_currency')}
          maxLength={4}
          value={draft.currency}
          onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value }))}
        />
      </LinhaCampo>
      <Aviso nivel="info">
        <strong>{t('dlc_units_live')}</strong>
        <ul>
          {exampleLines(draft, lang).map((l) => (
            <li key={l.q}><span>{l.label}:</span> {l.text}</li>
          ))}
        </ul>
      </Aviso>
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
    </Dialog>
  );
}
