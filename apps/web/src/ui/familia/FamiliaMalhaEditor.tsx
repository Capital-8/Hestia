import { NIVEL_MAX_SUBDIVISAO, numeroDeVertices, type Corpo, type MalhaControle, type ModoSelecaoMalha } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, Dica, LinhaCampo, Secao, Segmentado } from '../kit/index.ts';
import { useResolucao } from './familiaStore.ts';
import { FamiliaCorpoMedidasMalha } from './FamiliaCorpoMedidasMalha.tsx';
import {
  centroDaSelecaoLocalMm,
  definirPosicaoSelecao,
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
        <Dica>{t('fam_me_dica')}</Dica>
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
        <LinhaCampo rotulo={t('fam_me_distancia')}>
          {(lid, desc) => <CampoNumero id={lid} describedBy={desc} decimals={1} value={distancia} onCommit={(v) => useMalhaSel.getState().definirDistancia(v)} />}
        </LinhaCampo>
        <Botao variante="primary" title={t('fam_me_extrudar_dica')} disabled={modo !== 'face' || ids.length === 0} onClick={() => aplicar(extrudarSelecao(corpo.id, distancia))}>
          {t('fam_me_extrudar')}
        </Botao>
        <Botao title={t('fam_me_vincar_dica')} disabled={modo !== 'aresta' || ids.length === 0} onClick={() => aplicar(vincarSelecao(corpo.id, true))}>
          {t('fam_me_vincar')}
        </Botao>
        <Botao disabled={modo !== 'aresta' || ids.length === 0} onClick={() => aplicar(vincarSelecao(corpo.id, false))}>
          {t('fam_me_soltar')}
        </Botao>
        {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
      </Secao>
      <Secao titulo={t('fam_me_subdivisao')}>
        <Segmentado
          ariaLabel={t('fam_me_subdivisao')}
          value={String(nivel)}
          opcoes={Array.from({ length: NIVEL_MAX_SUBDIVISAO + 1 }, (_, n) => ({ valor: String(n), rotulo: String(n) }))}
          onChange={(v) => aplicar(definirSubdivisao(corpo.id, Number(v)))}
        />
        <Dica>{t('fam_me_subdivisao_dica')}</Dica>
      </Secao>
      <Secao titulo={t('fam_me_medidas')}>
        <FamiliaCorpoMedidasMalha corpo={corpo} />
      </Secao>
    </>
  );
}
