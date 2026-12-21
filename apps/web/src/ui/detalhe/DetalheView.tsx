import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { projectSheets } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { avisoDetalhamento, ehElementoDetalhavel, estadoDetalhe, gerarDetalhe, marcaDoElementoDetalhavel, notificarDetalhamento, tipoDetalhavelDoElemento, type EstadoDetalhe } from '../../editor/detalhamentoEstrutural.ts';
import { colocarDetalheNaPrancha } from '../../editor/detalhamentoAcoes.ts';
import { layoutDetalheEmPapel, type DetalheEmPapel } from '../../editor/detalheLayout.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { Botao, ListaSuspensa } from '../kit/index.ts';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';
import { useSheetCamera } from '../sheet/useSheetCamera.ts';
import { panBy, viewBoxOf, type SheetSize } from '../sheet/sheetCamera.ts';
import './detalheView.css';

const TIPO_CHAVE: Record<string, keyof Dict> = {
  viga: 'det031_tipo_viga',
  pilar: 'det031_tipo_pilar',
  sapata: 'det031_tipo_sapata',
  bloco: 'det031_tipo_bloco',
  estaca: 'det031_tipo_estaca',
  laje: 'det031_tipo_laje',
};

const ESTADO_CHAVE: Record<EstadoDetalhe, keyof Dict> = {
  atualizado: 'det031_atualizado',
  desatualizado: 'det031_desatualizado',
};

/** Palco do desenho: câmera de prancha (roda = zoom no cursor, arrastar = pan) e o mesmo renderizador 2D da folha. */
function DetalheStage({ elementId, marca, layout }: { elementId: string; marca: string; layout: DetalheEmPapel }): ReactElement {
  const { t } = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const papel = useMemo<SheetSize>(() => ({ w: layout.widthMm, h: layout.heightMm }), [layout]);
  const { view, camera, setCamera, fit } = useSheetCamera(`detalhe:${elementId}`, papel, boxRef);
  const arraste = useRef<{ x: number; y: number } | null>(null);

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    arraste.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const a = arraste.current;
    if (!a) return;
    const dx = e.clientX - a.x;
    const dy = e.clientY - a.y;
    a.x = e.clientX;
    a.y = e.clientY;
    setCamera((c) => panBy(c, dx, dy));
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>): void => {
    arraste.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const vb = viewBoxOf(camera, papel, view);
  const viewBox = `${vb.x} ${vb.y} ${vb.w} ${vb.h}`;
  return (
    <div className="detalhe-stage" ref={boxRef}>
      <svg
        className="detalhe-svg"
        viewBox={viewBox}
        role="application"
        aria-label={t('det031_canvas_aria', { marca })}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={fit}
      >
        <rect className="detalhe-papel" x={0} y={0} width={layout.widthMm} height={layout.heightMm} />
        <GroupContent g={layout.partes} h={layout.heightMm} zoomPxPorMm={camera.zoom} />
      </svg>
    </div>
  );
}

/**
 * Aba de desenho do detalhamento estrutural de um elemento. Gera o detalhe ao abrir e só de novo no botão "Atualizar":
 * pan, zoom e qualquer redesenho reaproveitam o detalhe e a folha virtual montados. O botão "Colocar na prancha"
 * reutiliza a vista "Detalhe de armadura" da prancha, com as escalas próprias de cada parte.
 */
export function DetalheView({ elementId }: { elementId: string }): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const [refresh, setRefresh] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [destino, setDestino] = useState<string>(() => projectSheets(editor.project).at(-1)?.id ?? 'nova');

  const el = project.elements[elementId];
  const detalhavel = ehElementoDetalhavel(el) ? el : null;
  const tipo = detalhavel ? tipoDetalhavelDoElemento(project, detalhavel) : null;
  const marca = detalhavel ? marcaDoElementoDetalhavel(detalhavel) : elementId;

  // Gera ao abrir (uma vez por idioma/elemento) e ao pedir Atualizar; nunca depende do projeto nem da câmera.
  const detalhe = useMemo(() => gerarDetalhe(editor.store, elementId, { lang, perfil: 'cor' }, refresh > 0), [elementId, lang, refresh]);
  const layout = useMemo(() => (detalhe ? layoutDetalheEmPapel(detalhe) : null), [detalhe]);
  const estado = estadoDetalhe(project, elementId);
  useEffect(() => {
    notificarDetalhamento();
  }, [detalhe]);

  if (!detalhavel || !tipo) {
    return (
      <div className="detalhe-view">
        <p className="detalhe-vazio">{t('det031_erro_missing')}</p>
      </div>
    );
  }

  const pranchas = projectSheets(project);
  const opcoesPrancha = [
    ...pranchas.map((s) => ({ valor: s.id, rotulo: `${s.number} — ${s.name}` })),
    { valor: 'nova', rotulo: t('det031_nova_prancha') },
  ];
  const valorPrancha = opcoesPrancha.some((o) => o.valor === destino) ? destino : opcoesPrancha[0]!.valor;

  const atualizar = (): void => {
    setErro(null);
    setRefresh((n) => n + 1);
  };
  const colocar = (): void => {
    setErro(null);
    try {
      const r = colocarDetalheNaPrancha(editor.store, elementId, {
        sheetId: valorPrancha === 'nova' ? null : valorPrancha,
        nova: valorPrancha === 'nova',
      });
      const varias = (r.sheetIds?.length ?? 1) > 1;
      useUi.setState({
        status: varias
          ? t('det031_pranchas_criadas', { n: r.sheetIds!.length })
          : t(r.criouPrancha ? 'det031_prancha_criada' : 'det031_prancha_colocado'),
      });
      activateView({ kind: 'sheet', sheetId: r.sheetId });
    } catch (e) {
      setErro(e instanceof Error ? e.message : t('det031_erro_sem_prancha'));
    }
  };

  return (
    <div className="detalhe-view">
      <div className="detalhe-barra">
        <span className="detalhe-titulo">{marca} · {t(TIPO_CHAVE[tipo]!)}</span>
        <span className="detalhe-estado" data-estado={estado}>{t(ESTADO_CHAVE[estado])}</span>
        <span className="detalhe-espaco" />
        <div className="detalhe-escolha">
          <span>{t('det031_prancha')}</span>
          <ListaSuspensa
            className="detalhe-select"
            ariaLabel={t('det031_prancha')}
            value={valorPrancha}
            opcoes={opcoesPrancha}
            onChange={(v) => { setDestino(v); setErro(null); }}
          />
        </div>
        <Botao variante="secondary" onClick={atualizar}>{t('det031_atualizar')}</Botao>
        <Botao variante="primary" onClick={colocar}>{t('det031_colocar_prancha')}</Botao>
      </div>
      {detalhe && detalhe.avisos.length > 0 ? (
        <div className="detalhe-avisos" role="status" data-avisos={detalhe.avisos.join(',')}>
          {detalhe.avisos.map((a) => avisoDetalhamento(a, (k) => t(k))).join(' · ')}
        </div>
      ) : null}
      {erro ? <div className="detalhe-erro" role="alert">{erro}</div> : null}
      {layout && detalhe && detalhe.desenhos.length > 0 ? (
        <DetalheStage elementId={elementId} marca={marca} layout={layout} />
      ) : (
        <p className="detalhe-vazio">{t('det031_sem_desenho')}</p>
      )}
    </div>
  );
}
