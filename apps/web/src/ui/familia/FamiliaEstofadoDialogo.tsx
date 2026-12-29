import { dimensoesEstofado, ehCategoriaDeMovel, inflarEstofado, OPCOES_MATERIAL_CORPO, OPCOES_MATERIAL_MOVEL } from '@hestia/model';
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
export interface FamiliaEstofadoDialogoProps {
  presetInicial?: PresetEstofadoId;
}

export function FamiliaEstofadoDialogo({ presetInicial }: FamiliaEstofadoDialogoProps): ReactElement {
  const { t } = useT();
  const categoria = useFamilia((s) => s.historico.atual.categoria);
  const movel = ehCategoriaDeMovel(categoria);
  const inicial = PRESETS_ESTOFADO.find((p) => p.id === presetInicial) ?? PRESETS_ESTOFADO[0]!;
  const [presetId, setPresetId] = useState<PresetEstofadoId>(inicial.id);
  const [params, setParams] = useState<ParametrosEstofado>({ ...inicial.parametros });
  const [nome, setNome] = useState<string>(() => t(inicial.rotulo));
  const [material, setMaterial] = useState<string | undefined>(() => materialPadraoDaFamilia(categoria));
  const [erro, setErro] = useState<string | null>(null);

  const opcoes = useMemo(() => opcoesDeEstofado(params), [params]);
  const malha = useMemo(() => inflarEstofado(opcoes), [opcoes]);
  const dimensoes = useMemo(() => dimensoesEstofado(opcoes), [opcoes]);
  const materiais = useMemo(
    () => (movel ? OPCOES_MATERIAL_MOVEL : OPCOES_MATERIAL_CORPO).map((o) => ({ valor: o.apelido, rotulo: o.nome })),
    [movel],
  );
  const opcoesMaterial = (atual: string | undefined): Array<{ valor: string; rotulo: string }> => {
    const valor = atual ?? '';
    const base = [{ valor: '', rotulo: t('fam_est_segue_corpo') }, ...materiais];
    if (valor !== '' && !materiais.some((o) => o.valor === valor)) base.push({ valor, rotulo: valor });
    return base;
  };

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

          <Secao titulo={t('fam_est_simulacao')}>
            <Dica>{t('fam_est_simulacao_dica')}</Dica>
            <LinhaCampo rotulo={t('fam_est_semente')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} max={99999} value={params.semente} onCommit={(v) => mudar({ semente: Math.max(0, Math.round(v)) })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_limite_triangulos')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={32} max={8000} value={params.limiteTriangulos} onCommit={(v) => mudar({ limiteTriangulos: Math.max(32, Math.min(8000, Math.round(v))) })} />}
            </LinhaCampo>
            {params.simulacao === 'travesseiro' && (
              <LinhaCampo rotulo={t('fam_est_vincos')}>
                {() => (
                  <Segmentado
                    ariaLabel={t('fam_est_vincos')}
                    value={params.vincos === 2 ? 'dois' : 'um'}
                    opcoes={[
                      { valor: 'um', rotulo: t('fam_est_um_vinco') },
                      { valor: 'dois', rotulo: t('fam_est_dois_vincos') },
                    ]}
                    onChange={(v) => mudar({ vincos: v === 'dois' ? 2 : 1 })}
                  />
                )}
              </LinhaCampo>
            )}
            {params.simulacao === 'colcha' && (
              <>
                <LinhaCampo rotulo={t('fam_est_queda')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} max={200} value={params.quedaCm} onCommit={(v) => mudar({ quedaCm: Math.max(0, Math.min(200, v)) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_altura_colchao')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={10} max={1000} value={params.alturaColchaoMm} onCommit={(v) => mudar({ alturaColchaoMm: Math.max(10, v) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_dobra_cabeca')}>
                  {() => (
                    <Segmentado
                      ariaLabel={t('fam_est_dobra_cabeca')}
                      value={params.dobraCabeca ? 'ligado' : 'desligado'}
                      opcoes={[
                        { valor: 'desligado', rotulo: t('fam_est_desligado') },
                        { valor: 'ligado', rotulo: t('fam_est_ligado') },
                      ]}
                      onChange={(v) => mudar({ dobraCabeca: v === 'ligado' })}
                    />
                  )}
                </LinhaCampo>
              </>
            )}
          </Secao>

          <Secao titulo={t('fam_est_acabamentos')}>
            <LinhaCampo rotulo={t('fam_est_vivo')} dica={t('fam_est_vivo_dica')}>
              {() => (
                <Segmentado
                  ariaLabel={t('fam_est_vivo')}
                  value={params.vivo ? 'ligado' : 'desligado'}
                  opcoes={[
                    { valor: 'desligado', rotulo: t('fam_est_desligado') },
                    { valor: 'ligado', rotulo: t('fam_est_ligado') },
                  ]}
                  onChange={(v) => mudar({ vivo: v === 'ligado' })}
                />
              )}
            </LinhaCampo>
            {params.vivo && (
              <>
                <LinhaCampo rotulo={t('fam_est_vivo_diametro')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={0.5} max={60} value={params.vivoDiametroMm} onCommit={(v) => mudar({ vivoDiametroMm: v })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_vivo_material')}>
                  {(lid) => (
                    <Lista
                      id={lid}
                      ariaLabel={t('fam_est_vivo_material')}
                      value={params.vivoMaterial ?? ''}
                      opcoes={opcoesMaterial(params.vivoMaterial)}
                      onChange={(v) => mudar({ vivoMaterial: v === '' ? undefined : v })}
                    />
                  )}
                </LinhaCampo>
              </>
            )}
            <LinhaCampo rotulo={t('fam_est_costura_rebaixada')} dica={t('fam_est_costura_rebaixada_dica')}>
              {() => (
                <Segmentado
                  ariaLabel={t('fam_est_costura_rebaixada')}
                  value={params.costuraRebaixada ? 'ligado' : 'desligado'}
                  opcoes={[
                    { valor: 'desligado', rotulo: t('fam_est_desligado') },
                    { valor: 'ligado', rotulo: t('fam_est_ligado') },
                  ]}
                  onChange={(v) => mudar({ costuraRebaixada: v === 'ligado' })}
                />
              )}
            </LinhaCampo>
            {params.costuraRebaixada && (
              <LinhaCampo rotulo={t('fam_est_costura_rebaixada_profundidade')}>
                {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={0.1} max={60} value={params.costuraRebaixadaMm} onCommit={(v) => mudar({ costuraRebaixadaMm: v })} />}
              </LinhaCampo>
            )}
            <LinhaCampo rotulo={t('fam_est_gomos_comprimento')} dica={t('fam_est_gomos_dica')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} max={24} value={params.gomosComprimento} onCommit={(v) => mudar({ gomosComprimento: Math.max(0, Math.min(24, Math.round(v))) })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_gomos_largura')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} max={24} value={params.gomosLargura} onCommit={(v) => mudar({ gomosLargura: Math.max(0, Math.min(24, Math.round(v))) })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_gomos_profundidade')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={0} max={60} value={params.gomosProfundidadeMm} onCommit={(v) => mudar({ gomosProfundidadeMm: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_est_pesponto')} dica={t('fam_est_pesponto_dica')}>
              {() => (
                <Segmentado
                  ariaLabel={t('fam_est_pesponto')}
                  value={params.pesponto ? 'ligado' : 'desligado'}
                  opcoes={[
                    { valor: 'desligado', rotulo: t('fam_est_desligado') },
                    { valor: 'ligado', rotulo: t('fam_est_ligado') },
                  ]}
                  onChange={(v) => mudar({ pesponto: v === 'ligado' })}
                />
              )}
            </LinhaCampo>
            {params.pesponto && (
              <>
                <LinhaCampo rotulo={t('fam_est_pesponto_passo')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={1} max={100} value={params.pespontoPassoMm} onCommit={(v) => mudar({ pespontoPassoMm: v })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_pesponto_material')}>
                  {(lid) => (
                    <Lista
                      id={lid}
                      ariaLabel={t('fam_est_pesponto_material')}
                      value={params.pespontoMaterial ?? ''}
                      opcoes={opcoesMaterial(params.pespontoMaterial)}
                      onChange={(v) => mudar({ pespontoMaterial: v === '' ? undefined : v })}
                    />
                  )}
                </LinhaCampo>
              </>
            )}
          </Secao>

          <Secao titulo={t('fam_est_capitone')}>
            <LinhaCampo rotulo={t('fam_est_capitone')} dica={t('fam_est_capitone_dica')}>
              {() => (
                <Segmentado
                  ariaLabel={t('fam_est_capitone')}
                  value={params.capitone ? 'ligado' : 'desligado'}
                  opcoes={[
                    { valor: 'desligado', rotulo: t('fam_est_desligado') },
                    { valor: 'ligado', rotulo: t('fam_est_ligado') },
                  ]}
                  onChange={(v) => mudar({ capitone: v === 'ligado' })}
                />
              )}
            </LinhaCampo>
            {params.capitone && (
              <>
                <LinhaCampo rotulo={t('fam_est_capitone_face')}>
                  {() => (
                    <Segmentado
                      ariaLabel={t('fam_est_capitone_face')}
                      value={params.capitoneFace}
                      opcoes={[
                        { valor: 'topo', rotulo: t('fam_est_capitone_topo') },
                        { valor: 'frente', rotulo: t('fam_est_capitone_frente') },
                      ]}
                      onChange={(v) => mudar({ capitoneFace: v === 'frente' ? 'frente' : 'topo' })}
                    />
                  )}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_padrao')}>
                  {() => (
                    <Segmentado
                      ariaLabel={t('fam_est_capitone_padrao')}
                      value={params.capitonePadrao}
                      opcoes={[
                        { valor: 'alinhado', rotulo: t('fam_est_capitone_alinhado') },
                        { valor: 'losango', rotulo: t('fam_est_capitone_losango') },
                      ]}
                      onChange={(v) => mudar({ capitonePadrao: v === 'losango' ? 'losango' : 'alinhado' })}
                    />
                  )}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_linhas')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} max={20} value={params.capitoneLinhas} onCommit={(v) => mudar({ capitoneLinhas: Math.max(1, Math.min(20, Math.round(v))) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_colunas')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} max={20} value={params.capitoneColunas} onCommit={(v) => mudar({ capitoneColunas: Math.max(1, Math.min(20, Math.round(v))) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_margem')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} value={params.capitoneMargemMm} onCommit={(v) => mudar({ capitoneMargemMm: Math.max(0, v) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_puxao')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={0} value={params.capitonePuxaoMm} onCommit={(v) => mudar({ capitonePuxaoMm: Math.max(0, v) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_raio')}>
                  {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} value={params.capitoneRaioMm} onCommit={(v) => mudar({ capitoneRaioMm: Math.max(1, v) })} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_est_capitone_botoes')} dica={t('fam_est_capitone_botoes_dica')}>
                  {() => (
                    <Segmentado
                      ariaLabel={t('fam_est_capitone_botoes')}
                      value={params.capitoneBotoes ? 'ligado' : 'desligado'}
                      opcoes={[
                        { valor: 'desligado', rotulo: t('fam_est_desligado') },
                        { valor: 'ligado', rotulo: t('fam_est_ligado') },
                      ]}
                      onChange={(v) => mudar({ capitoneBotoes: v === 'ligado' })}
                    />
                  )}
                </LinhaCampo>
                {params.capitoneBotoes && (
                  <LinhaCampo rotulo={t('fam_est_capitone_botao_material')}>
                    {(lid) => (
                      <Lista
                        id={lid}
                        ariaLabel={t('fam_est_capitone_botao_material')}
                        value={params.capitoneBotaoMaterial ?? ''}
                        opcoes={opcoesMaterial(params.capitoneBotaoMaterial)}
                        onChange={(v) => mudar({ capitoneBotaoMaterial: v === '' ? undefined : v })}
                      />
                    )}
                  </LinhaCampo>
                )}
              </>
            )}
          </Secao>

          <Dica>{t('fam_est_dica')}</Dica>
          {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
        </div>

        <div className="fam-estofado-previa-box">
          <div className="fam-gh">{t('fam_est_previa_titulo')}</div>
          <FamiliaEstofadoPrevia malha={malha} dimensoes={dimensoes} material={material} />
        </div>
      </div>
    </Janela>
  );
}
