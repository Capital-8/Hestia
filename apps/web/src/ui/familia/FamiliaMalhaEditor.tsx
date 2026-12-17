import { ehCategoriaDeMovel, materialDaFace, NIVEL_MAX_SUBDIVISAO, numeroDeVertices, type Corpo, type EixoSimetria, type MalhaControle, type ModoSelecaoMalha } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, Dica, LinhaCampo, Secao, Segmentado } from '../kit/index.ts';
import { FamiliaCorpoMaterial } from './FamiliaCorpoMaterial.tsx';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { FamiliaCorpoMedidasMalha } from './FamiliaCorpoMedidasMalha.tsx';
import {
  apagarFacesSelecao,
  centroDaSelecaoLocalMm,
  chanfrarSelecao,
  definirPosicaoSelecao,
  dissolverSelecao,
  inserirLacoSelecao,
  insetSelecao,
  materialDasFaces,
  mesclarSelecao,
  definirSubdivisao,
  extrudarSelecao,
  malhaDoCorpoId,
  quadroDoCorpo,
  useMalhaSel,
  vincarSelecao,
} from './malhaEditorEstado.ts';

/*
 * Painel do corpo de malha editável (etapa C). O trabalho é no 3D (clicar, arrastar, E extrudar); aqui ficam o que precisa de
 * número: posição da seleção (digitável, ao vivo com o arrasto), distância da extrusão, subdivisão e medidas do corpo.
 */

const EIXOS = ['X', 'Y', 'Z'] as const;

export function FamiliaMalhaEditor({ corpo }: { corpo: Corpo }): ReactElement {
  const { t } = useT();
  const modo = useMalhaSel((s) => s.modo);
  const ids = useMalhaSel((s) => s.ids);
  const distancia = useMalhaSel((s) => s.distanciaExtrusao);
  const distanciaInset = useMalhaSel((s) => s.distanciaInset);
  const larguraChanfro = useMalhaSel((s) => s.larguraChanfro);
  const segmentosChanfro = useMalhaSel((s) => s.segmentosChanfro);
  const simetria = useMalhaSel((s) => s.simetria);
  const categoria = useFamilia((s) => s.historico.atual.categoria);
  const [erro, setErro] = useState<string | null>(null);
  useResolucao();
  const forma = corpo.forma;
  if (forma.tipo !== 'malhaEditavel') return <></>;
  const malha: MalhaControle | null = malhaDoCorpoId(corpo.id);
  const quadro = quadroDoCorpo(corpo.id);
  const esc: [number, number, number] | null = quadro === null ? null : [quadro.dimensoes[0] * 1000, quadro.dimensoes[1] * 1000, quadro.dimensoes[2] * 1000];
  const centro = malha !== null && esc !== null && ids.length > 0 ? centroDaSelecaoLocalMm(malha, { modo, ids }, esc) : null;
  const nivel = forma.subdivisao ?? 0;
  const aplicar = (motivo: string | null): void => setErro(motivo);

  return (
    <>
      <Secao titulo={t('fam_me_titulo')}>
        <Segmentado<ModoSelecaoMalha>
          ariaLabel={t('fam_me_modo')}
          value={modo}
          opcoes={[
            { valor: 'vertice', rotulo: t('fam_me_vertice') },
            { valor: 'aresta', rotulo: t('fam_me_aresta') },
            { valor: 'face', rotulo: t('fam_me_face') },
          ]}
          onChange={(m) => useMalhaSel.getState().definirModo(m)}
        />
        <Segmentado<string>
          ariaLabel={t('fam_me_simetria')}
          value={simetria ?? 'n'}
          opcoes={[
            { valor: 'n', rotulo: t('fam_me_sim_nenhuma'), titulo: t('fam_me_simetria_dica') },
            { valor: 'x', rotulo: t('fam_me_sim_x'), titulo: t('fam_me_simetria_dica') },
            { valor: 'y', rotulo: t('fam_me_sim_y'), titulo: t('fam_me_simetria_dica') },
            { valor: 'z', rotulo: t('fam_me_sim_z'), titulo: t('fam_me_simetria_dica') },
          ]}
          onChange={(v) => useMalhaSel.getState().definirSimetria(v === 'n' ? null : (v as EixoSimetria))}
        />
      </Secao>
      {modo === 'face' && ids.length > 0 && malha !== null && (
        <Secao titulo={t('fam_me_material_face')}>
          <FamiliaCorpoMaterial
            key={`mf:${ids.join(',')}:${materialDaFace(malha, Number(ids[0]))}`}
            corpo={{ ...corpo, material: materialDaFace(malha, Number(ids[0])) || undefined }}
            movel={ehCategoriaDeMovel(categoria)}
            aplicar={(material) => aplicar(materialDasFaces(corpo.id, material ?? null))}
          />
          <Dica>{t('fam_me_material_face_dica')}</Dica>
        </Secao>
      )}
      <Secao titulo={t('fam_me_subdivisao')}>
        <Segmentado
          ariaLabel={t('fam_me_subdivisao')}
          value={String(nivel)}
          opcoes={Array.from({ length: NIVEL_MAX_SUBDIVISAO + 1 }, (_, n) => ({ valor: String(n), rotulo: String(n) }))}
          onChange={(v) => aplicar(definirSubdivisao(corpo.id, Number(v)))}
        />
        <Dica>{t('fam_me_subdivisao_dica')}</Dica>
      </Secao>
      <Secao titulo={t('fam_me_ferramentas')}>
        <Dica>{t('fam_me_dica')}</Dica>
        {modo !== 'vertice' && <Dica>{t('fam_me_laco_sel')}</Dica>}
        {malha !== null && <Dica>{t('fam_me_resumo', { v: String(numeroDeVertices(malha)), f: String(malha.faces.length) })}</Dica>}
        <Dica>{ids.length === 0 ? t('fam_me_nada') : t('fam_me_selecao', { n: String(ids.length) })}</Dica>
        {centro !== null && (
          <>
            <Dica>{t('fam_me_posicao')}</Dica>
            {EIXOS.map((nome, i) => (
              <LinhaCampo key={nome} rotulo={nome}>
                {(lid, desc) => (
                  <CampoNumero
                    id={lid}
                    describedBy={desc}
                    decimals={1}
                    value={Math.round(centro[i]! * 10) / 10}
                    onCommit={(v) => aplicar(definirPosicaoSelecao(corpo.id, i as 0 | 1 | 2, v))}
                  />
                )}
              </LinhaCampo>
            ))}
          </>
        )}
        {modo === 'face' && (
          <>
            <LinhaCampo rotulo={t('fam_me_distancia')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} value={distancia} onCommit={(v) => useMalhaSel.getState().definirDistancia(v)} />}
            </LinhaCampo>
            <Botao variante="primary" title={t('fam_me_extrudar_dica')} disabled={ids.length === 0} onClick={() => aplicar(extrudarSelecao(corpo.id, distancia))}>
              {t('fam_me_extrudar')}
            </Botao>
            <LinhaCampo rotulo={t('fam_me_inset_dist')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={0.1} value={distanciaInset} onCommit={(v) => useMalhaSel.getState().definirParametro('distanciaInset', v)} />}
            </LinhaCampo>
            <Botao title={t('fam_me_inset_dica')} disabled={ids.length === 0} onClick={() => aplicar(insetSelecao(corpo.id, distanciaInset))}>{t('fam_me_inset')}</Botao>
            <Botao variante="danger" disabled={ids.length === 0} onClick={() => aplicar(apagarFacesSelecao(corpo.id))}>{t('fam_me_apagar')}</Botao>
          </>
        )}
        {modo === 'aresta' && (
          <>
            <LinhaCampo rotulo={t('fam_me_chanfro_larg')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} min={0.1} value={larguraChanfro} onCommit={(v) => useMalhaSel.getState().definirParametro('larguraChanfro', v)} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_me_chanfro_seg')}>
              {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={0} min={1} max={8} strictRange value={segmentosChanfro} onCommit={(v) => useMalhaSel.getState().definirParametro('segmentosChanfro', Math.round(v))} />}
            </LinhaCampo>
            <Botao variante="primary" title={t('fam_me_chanfro_dica')} disabled={ids.length === 0} onClick={() => aplicar(chanfrarSelecao(corpo.id, larguraChanfro, segmentosChanfro))}>{t('fam_me_chanfrar')}</Botao>
            <Botao title={t('fam_me_laco_dica')} disabled={ids.length === 0} onClick={() => aplicar(inserirLacoSelecao(corpo.id))}>{t('fam_me_laco')}</Botao>
            <Botao title={t('fam_me_vincar_dica')} disabled={ids.length === 0} onClick={() => aplicar(vincarSelecao(corpo.id, true))}>{t('fam_me_vincar')}</Botao>
            <Botao disabled={ids.length === 0} onClick={() => aplicar(vincarSelecao(corpo.id, false))}>{t('fam_me_soltar')}</Botao>
          </>
        )}
        {modo === 'vertice' && (
          <>
            <Botao title={t('fam_me_mesclar_dica')} disabled={ids.length < 2} onClick={() => aplicar(mesclarSelecao(corpo.id))}>{t('fam_me_mesclar')}</Botao>
            <Botao title={t('fam_me_dissolver_dica')} disabled={ids.length === 0} onClick={() => aplicar(dissolverSelecao(corpo.id))}>{t('fam_me_dissolver')}</Botao>
          </>
        )}
        {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
      </Secao>
      <Secao titulo={t('fam_me_medidas')}>
        <FamiliaCorpoMedidasMalha corpo={corpo} />
      </Secao>
    </>
  );
}
