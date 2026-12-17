import { dimensoesEstofado, ehCategoriaDeMovel, inflarEstofado } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Segmentado } from '../kit/index.ts';
import { FamiliaCorpoMaterial } from './FamiliaCorpoMaterial.tsx';
import { FamiliaEstofadoPrevia } from './FamiliaEstofadoPrevia.tsx';
import { Janela } from './FamiliaJanela.tsx';
import {
  criarEstofadoNoEditor,
  materialPadraoDaFamilia,
  normalizarDivisoes,
  opcoesDeEstofado,
  PARAMETROS_ESTOFADO_PADRAO,
  PRESETS_ESTOFADO,
  type ParametrosEstofado,
  type PresetEstofadoId,
} from './familiaEstofado.ts';
import { useFamilia } from './familiaStore.ts';
import './familiaEstofado.css';

/*
 * Painel do gerador de ESTOFADO (0.3.0): predefinições, os parâmetros da malha inflada, a prévia 3D e o material da
 * mesma biblioteca dos outros corpos. "Criar" grava o corpo em UM passo de desfazer e fecha o painel.
 */
export function FamiliaEstofadoDialogo(): ReactElement {
  const { t } = useT();
  const categoria = useFamilia((s) => s.historico.atual.categoria);
  const movel = ehCategoriaDeMovel(categoria);
  const [presetId, setPresetId] = useState<PresetEstofadoId>(PRESETS_ESTOFADO[0]!.id);
  const [params, setParams] = useState<ParametrosEstofado>({ ...PARAMETROS_ESTOFADO_PADRAO });
  const [nome, setNome] = useState<string>(() => t(PRESETS_ESTOFADO[0]!.rotulo));
  const [material, setMaterial] = useState<string | undefined>(() => materialPadraoDaFamilia(categoria));
  const [erro, setErro] = useState<string | null>(null);

  const opcoes = useMemo(() => opcoesDeEstofado(params), [params]);
  const malha = useMemo(() => inflarEstofado(opcoes), [opcoes]);
  const dimensoes = useMemo(() => dimensoesEstofado(opcoes), [opcoes]);

  const mudar = (patch: Partial<ParametrosEstofado>): void => {
    setParams((atual) => ({ ...atual, ...patch }));
    setErro(null);
  };

  const escolherPreset = (id: string): void => {
    const preset = PRESETS_ESTOFADO.find((p) => p.id === id);
    if (preset === undefined) return;
    setPresetId(preset.id);
    setParams({ ...preset.parametros });
    setNome(t(preset.rotulo));
    setErro(null);
  };

  const criar = (): void => {
    const motivo = criarEstofadoNoEditor(params, nome, material);
    if (motivo !== null) {
      setErro(motivo);
      return;
    }
    useFamilia.getState().set({ dialogo: null });
  };

  return (
    <Janela id="fam-estofado" titulo={t('fam_est_titulo')} aoOk={criar} rotuloOk={t('fam_est_criar')}>
      <div className="fam-estofado">
        <div className="fam-estofado-form">
          <Secao titulo={t('fam_est_predefinicao')}>
            <LinhaCampo rotulo={t('fam_est_predefinicao')}>
              {(lid) => (
                <Lista
                  id={lid}
                  value={presetId}
                  opcoes={PRESETS_ESTOFADO.map((p) => ({ valor: p.id, rotulo: t(p.rotulo) }))}
                  onChange={escolherPreset}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_nome')}>
              {(lid) => <CampoTexto id={lid} value={nome} onCommit={(v) => setNome(v.trim() === '' ? nome : v)} />}
            </LinhaCampo>
            <FamiliaCorpoMaterial corpo={{ id: 'estofado-novo', material }} movel={movel} aplicar={(m) => { setMaterial(m); setErro(null); }} />
          </Secao>

          <Secao titulo={t('fam_est_contorno')}>
            <LinhaCampo rotulo={t('fam_est_contorno')} dica={t('fam_est_contorno_dica')}>
              {() => (
                <Segmentado
                  ariaLabel={t('fam_est_contorno')}
                  value={params.contorno}
                  opcoes={[
                    { valor: 'retangulo', rotulo: t('fam_est_contorno_retangulo') },
                    { valor: 'circulo', rotulo: t('fam_est_contorno_circulo') },
                  ]}
                  onChange={(v) => mudar({ contorno: v === 'circulo' ? 'circulo' : 'retangulo' })}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_largura')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} value={params.larguraMm} onCommit={(v) => mudar({ larguraMm: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_profundidade')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} value={params.profundidadeMm} onCommit={(v) => mudar({ profundidadeMm: v })} />}
            </LinhaCampo>
            {params.contorno === 'retangulo' && (
              <LinhaCampo rotulo={t('fam_est_raio_canto')}>
                {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} value={params.raioCantoMm} onCommit={(v) => mudar({ raioCantoMm: v })} />}
              </LinhaCampo>
            )}
          </Secao>

          <Secao titulo={t('fam_est_ajustes')}>
            <LinhaCampo rotulo={t('fam_est_espessura_borda')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} value={params.espessuraBordaMm} onCommit={(v) => mudar({ espessuraBordaMm: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_pressao')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} value={params.pressaoMm} onCommit={(v) => mudar({ pressaoMm: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_pressao_base')} dica={t('fam_est_pressao_base_dica')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} value={params.pressaoBaseMm} onCommit={(v) => mudar({ pressaoBaseMm: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_vinco')} dica={t('fam_est_vinco_dica')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={2} min={0} max={1} value={params.vincoBorda} onCommit={(v) => mudar({ vincoBorda: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_divisoes')} dica={t('fam_est_divisoes_dica')}>
              {(lid, desc) => (
                <CampoNumero
                  id={lid}
                  describedBy={desc}
                  decimals={0}
                  min={4}
                  max={44}
                  value={params.divisoes}
                  onCommit={(v) => mudar({ divisoes: normalizarDivisoes(v) })}
                />
              )}
            </LinhaCampo>
          </Secao>

          <Dica>{t('fam_est_dica')}</Dica>
          {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
        </div>

        <div className="fam-estofado-previa-box">
          <div className="fam-gh">{t('fam_est_previa_titulo')}</div>
          <FamiliaEstofadoPrevia malha={malha} dimensoes={dimensoes} />
        </div>
      </div>
    </Janela>
  );
}
