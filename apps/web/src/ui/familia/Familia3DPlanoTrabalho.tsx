import type { CorpoResolvido } from '@hestia/engine';
import type { VisualizadorFamilia } from '@hestia/render';
import type { ReactElement, RefObject } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao, Segmentado } from '../kit/index.ts';
import { useCorpoSel } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';
import { centroNaFamilia, quadroDoCorpoResolvido } from './malhaEditorGeo.ts';
import { malhaDoCorpoId, useMalhaSel } from './malhaEditorEstado.ts';
import { definirModoPlanoCriador, fixarFacePlanoCriador, planoDoCriador, usePlanoCriador, type ModoPlanoCriador } from './planoTrabalhoCriador.ts';
import { normalComum } from './useEditorMalha.ts';
import { verticesDaSelecao } from '@hestia/model';

/*
 * Barra do plano de trabalho no criador de móveis (proposta/plano-trabalho-3d). Aparece com o editor de malha ativo (corpo
 * editável selecionado, no 3D, em Selecionar) e escolhe em que plano o arrasto livre de vértices e arestas anda.
 */

export function Familia3DPlanoTrabalho({ visualizadorRef, corpos }: { visualizadorRef: RefObject<VisualizadorFamilia | null>; corpos: readonly CorpoResolvido[] }): ReactElement | null {
  const { t } = useT();
  const corpoId = useCorpoSel((s) => s.id);
  const vista = useFamilia((s) => s.vista);
  const modo3d = useFamilia((s) => s.modo3d);
  const familia = useFamilia((s) => s.historico.atual);
  const modoSel = useMalhaSel((s) => s.modo);
  const ids = useMalhaSel((s) => s.ids);
  const modo = usePlanoCriador((s) => s.modo);
  const normalFace = usePlanoCriador((s) => s.normalFace);
  const corpo = corpoId === null ? undefined : familia.corpos?.find((c) => c.id === corpoId);
  const ativo = vista === '3d' && modo3d === 'selecionar' && corpo?.forma.tipo === 'malhaEditavel';
  if (!ativo || corpoId === null) return null;
  const quadro = quadroDoCorpoResolvido(corpos.find((c) => c.id === corpoId));
  const malha = malhaDoCorpoId(corpoId);
  const normalSel = quadro !== null && malha !== null && modoSel === 'face' && ids.length > 0 ? normalComum(malha, ids, quadro) : null;

  const deFrente = (): void => {
    const v = visualizadorRef.current;
    if (!v || quadro === null || malha === null) return;
    const vs = ids.length > 0 ? verticesDaSelecao(malha, { modo: modoSel, ids }) : Array.from({ length: Math.floor(malha.vertices.length / 3) }, (_, i) => i);
    const centro = centroNaFamilia(malha, quadro, vs);
    const cam = v.camera();
    const dir = cam.getWorldDirection(cam.position.clone());
    const plano = planoDoCriador(modo, centro, [dir.x, dir.y, dir.z], normalFace);
    if (!plano) return;
    // A câmera vai para o lado de onde já se olhava.
    const n = plano.normal;
    const [nx = 0, ny = 0, nz = 0] = n;
    const lado = nx * dir.x + ny * dir.y + nz * dir.z > 0 ? -1 : 1;
    v.olharDeFrente([nx * lado, ny * lado, nz * lado], centro);
  };

  const opcoes: { valor: ModoPlanoCriador; rotulo: string; titulo: string; desabilitada?: boolean }[] = [
    { valor: 'vista', rotulo: t('fam_pt_tela'), titulo: t('fam_pt_tela_t') },
    { valor: 'chao', rotulo: t('fam_pt_chao'), titulo: t('fam_pt_chao_t') },
    { valor: 'frente', rotulo: t('fam_pt_frente'), titulo: t('fam_pt_frente_t') },
    { valor: 'lado', rotulo: t('fam_pt_lado'), titulo: t('fam_pt_lado_t') },
    { valor: 'emPe', rotulo: t('fam_pt_empe'), titulo: t('fam_pt_empe_t') },
    { valor: 'face', rotulo: t('fam_pt_face'), titulo: t('fam_pt_face_t'), desabilitada: normalFace === null },
  ];
  return (
    <div className="fam3d-plano" data-testid="fam3d-plano" onPointerDown={(e) => e.stopPropagation()}>
      <Segmentado<ModoPlanoCriador> ariaLabel={t('fam_pt_aria')} value={modo} opcoes={opcoes} onChange={definirModoPlanoCriador} />
      <Botao variante="small" title={t('fam_pt_fixar_t')} data-testid="fam3d-plano-fixar" disabled={normalSel === null} onClick={() => { if (normalSel) fixarFacePlanoCriador(normalSel); }}>
        {t('fam_pt_fixar')}
      </Botao>
      <Botao variante="small" title={t('fam_pt_de_frente_t')} data-testid="fam3d-plano-frente" disabled={modo === 'vista'} onClick={deFrente}>
        {t('fam_pt_de_frente')}
      </Botao>
    </div>
  );
}
