import { useState, type ReactElement } from 'react';
import type { AutoCotaOptions, EspessuraCota, LadoCota } from '@hestia/engine';
import {
  OPENING_DIM_REFS,
  OPENING_DIM_REF_LABELS,
  WALL_DIM_REFS,
  WALL_DIM_REF_LABELS,
  dimensionSettingsOf,
  type OpeningDimRef,
  type WallDimRef,
} from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { Check } from '../fields.tsx';
import { CampoNumero, Dica, LinhaCampo, Lista, Rodape, Secao } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/** Critérios das cotas automáticas, no modelo do ArquiFácil: o que cotar, por onde medir e em quais lados. */
export function AutoCotaDialog(): ReactElement {
  const { t } = useT();
  const [geral, setGeral] = useState(true);
  const [geometria, setGeometria] = useState(true);
  const [paredes, setParedes] = useState(true);
  const [aberturas, setAberturas] = useState(true);
  const padroes = dimensionSettingsOf(editor.project);
  const [modo, setModo] = useState<OpeningDimRef>(padroes.openingRef);
  const [referencia, setReferencia] = useState<WallDimRef>(padroes.wallRef);
  const [lados, setLados] = useState<'todos' | LadoCota>('todos');
  const [somenteExternas, setSomenteExternas] = useState(true);
  // Medidas em mm de PAPEL: valem em qualquer escala (a escala da vista converte para o desenho).
  const [offsetMm, setOffsetMm] = useState(10);
  const [espacamentoMm, setEspacamentoMm] = useState(7);
  const [espessura, setEspessura] = useState<EspessuraCota>('vaoLivre');
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const gerar = (): void => {
    const opts: AutoCotaOptions = {
      lados,
      geral,
      geometria,
      paredes,
      aberturas,
      openingRef: modo,
      wallRef: referencia,
      somenteExternas,
      offsetMm,
      espacamentoMm,
      espessura,
    };
    editor.cotasAutomaticasDaPlanta(opts);
    close();
  };
  return (
    <Dialog
      title={t('dlm_autocota')}
      sub={t('dlm_autocota_sub')}
      onClose={close}
      size="narrow"
      footer={<Rodape onCancelar={close} onOk={gerar} rotuloOk={t('dlm_autocota_generate')} />}
    >
      <Secao titulo={t('dlm_autocota_what')}>
        <div className="dlg-col-4">
          <Check id="ac-geral" checked={geral} onChange={setGeral}>{t('dlm_autocota_total')}</Check>
          <Check id="ac-geometria" checked={geometria} onChange={setGeometria}>{t('dlm_autocota_outline')}</Check>
          <Check id="ac-paredes" checked={paredes} onChange={setParedes}>{t('dlm_autocota_walls')}</Check>
          <Check id="ac-aberturas" checked={aberturas} onChange={setAberturas}>{t('dlm_autocota_openings')}</Check>
        </div>

        <LinhaCampo rotulo={t('dlm_autocota_by')} id="ac-modo">
          {(id) => (
            <Lista
              id={id}
              value={modo}
              onChange={(v) => setModo(v as OpeningDimRef)}
              disabled={!aberturas}
              opcoes={OPENING_DIM_REFS.map((r) => ({ valor: r, rotulo: OPENING_DIM_REF_LABELS[r] }))}
            />
          )}
        </LinhaCampo>
      </Secao>

      <Secao titulo={t('dlm_autocota_wallref')}>
        <LinhaCampo rotulo={t('dlm_autocota_measure_by')} id="ac-referencia">
          {(id) => (
            <Lista
              id={id}
              value={referencia}
              onChange={(v) => setReferencia(v as WallDimRef)}
              opcoes={WALL_DIM_REFS.map((r) => ({ valor: r, rotulo: WALL_DIM_REF_LABELS[r] }))}
            />
          )}
        </LinhaCampo>

        <LinhaCampo rotulo={t('dlm_autocota_thickness')} id="ac-espessura">
          {(id) => (
            <Lista
              id={id}
              value={espessura}
              onChange={(v) => setEspessura(v as EspessuraCota)}
              opcoes={[
                { valor: 'vaoLivre', rotulo: t('dlm_autocota_thick_clear') },
                { valor: 'eixo', rotulo: t('dlm_autocota_thick_axis') },
                { valor: 'completa', rotulo: t('dlm_autocota_thick_full') },
              ]}
            />
          )}
        </LinhaCampo>
      </Secao>

      <Secao titulo={t('dlm_autocota_sides')}>
        <LinhaCampo rotulo={t('dlm_autocota_dimension')} id="ac-lados">
          {(id) => (
            <Lista
              id={id}
              value={lados}
              onChange={(v) => setLados(v as 'todos' | LadoCota)}
              opcoes={[
                { valor: 'todos', rotulo: t('dlm_autocota_side_all') },
                { valor: 'sul', rotulo: t('dlm_autocota_side_south') },
                { valor: 'norte', rotulo: t('dlm_autocota_side_north') },
                { valor: 'oeste', rotulo: t('dlm_autocota_side_west') },
                { valor: 'leste', rotulo: t('dlm_autocota_side_east') },
              ]}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlm_autocota_offset_mm')} id="ac-offset">
          {(id) => (
            /* units-ok: milímetros de papel, não medida do modelo */
            <CampoNumero id={id} value={offsetMm} min={1} decimals={1} unit="mm" onCommit={setOffsetMm} />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlm_autocota_spacing_mm')} id="ac-espaco">
          {(id) => (
            /* units-ok: milímetros de papel, não medida do modelo */
            <CampoNumero id={id} value={espacamentoMm} min={1} decimals={1} unit="mm" onCommit={setEspacamentoMm} />
          )}
        </LinhaCampo>
        <div className="dlg-mb-sm">
          <Check id="ac-externas" checked={somenteExternas} onChange={setSomenteExternas}>{t('dlm_autocota_exterior')}</Check>
        </div>

        <Dica>{t('dlm_autocota_hint')}</Dica>
      </Secao>
    </Dialog>
  );
}
