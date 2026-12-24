import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { penTableOf, projectSheets, ESCALAS_DETALHAMENTO_OPCOES, type EscalaDetalhamentoPeca, type TipoEscalaDetalhamento, projetoComRampas } from '@hestia/model';
import { ajustesDePenas, aplicarPenas, configuracaoEscalasDaPeca, escalasDetalhamentoDaPeca, gruposDePecasIguais, marcasIguaisDoElemento, tituloDeIguais } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { avisoDetalhamento, ehElementoDetalhavel, estadoDetalhe, gerarDetalhe, marcaDoElementoDetalhavel, notificarDetalhamento, tipoDetalhavelDoElemento, type EstadoDetalhe } from '../../editor/detalhamentoEstrutural.ts';
import { colocarDetalheNaPrancha, mostrarNoModelo } from '../../editor/detalhamentoAcoes.ts';
import { definirEscalaDetalhamentoElemento } from '../../editor/detalhamentoEscalasAcoes.ts';
import { gerarVirtual, lerVirtual, rotuloVirtual } from '../../editor/detalhamentoVirtual.ts';
import { categoriaDePrancha, nomeDaPrancha, sincronizarVistasDetalhadas } from '../../editor/pranchaComposicao.ts';
import { criarPranchaDetalhamento } from '../../editor/pranchaDetalhamento.ts';
import { caixaDeFocoDoDesenho, layoutDetalheEmPapel, type AlcaNoPapel, type DesenhoNoPapel, type DetalheEmPapel } from '../../editor/detalheLayout.ts';
import { editarNegativaDoApoio } from '../../editor/vaosApoios.ts';
import { VaosApoiosPanel } from './VaosApoiosPanel.tsx';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { Botao, ListaSuspensa } from '../kit/index.ts';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';
import { useSheetCamera } from '../sheet/useSheetCamera.ts';
import { clampZoom, panBy, viewBoxOf, type SheetCamera, type SheetSize } from '../sheet/sheetCamera.ts';
import './detalheView.css';

const TIPO_CHAVE: Record<string, keyof Dict> = {
  viga: 'det031_tipo_viga',
  pilar: 'det031_tipo_pilar',
  sapata: 'det031_tipo_sapata',
  bloco: 'det031_tipo_bloco',
  estaca: 'det031_tipo_estaca',
  laje: 'det031_tipo_laje',
  escada: 'det031_tipo_escada',
  rampa: 'det031_tipo_rampa',
};

const ESTADO_CHAVE: Record<EstadoDetalhe, keyof Dict> = {
  atualizado: 'det031_atualizado',
  desatualizado: 'det031_desatualizado',
  naoGerado: 'det031_atualizado',
};

const TIPOS_DE_ESCALA: readonly { tipo: TipoEscalaDetalhamento; chave: keyof Dict }[] = [
  { tipo: 'elevacao', chave: 'det031_escala_tipo_elevacao' },
  { tipo: 'corte', chave: 'det031_escala_tipo_corte' },
  { tipo: 'forma', chave: 'det031_escala_tipo_forma' },
  { tipo: 'ganchos', chave: 'det031_escala_tipo_ganchos' },
  { tipo: 'planta', chave: 'det031_escala_tipo_planta' },
];

/** Escala dos desenhos da peça por tipo, com a opção de voltar ao padrão do projeto (um passo de desfazer). */
function EscalasDaPeca({ elementId, config }: { elementId: string; config: EscalaDetalhamentoPeca }): ReactElement {
  const { t } = useT();
  return (
    <div className="detalhe-escalas" role="group" aria-label={t('det031_escalas_titulo')}>
      <span className="detalhe-escalas-rotulo">{t('det031_escalas_titulo')}</span>
      {TIPOS_DE_ESCALA.map(({ tipo, chave }) => {
        const valor = config[tipo];
        const opcoes = [
          { valor: 'padrao', rotulo: t('det031_escala_usar_padrao') },
          ...(valor !== undefined && !(ESCALAS_DETALHAMENTO_OPCOES as readonly number[]).includes(valor)
            ? [{ valor: String(valor), rotulo: `1:${valor}` }]
            : []),
          ...ESCALAS_DETALHAMENTO_OPCOES.map((k) => ({ valor: String(k), rotulo: `1:${k}` })),
        ];
        return (
          <label key={tipo} className="detalhe-escala">
            <span>{t(chave)}</span>
            <ListaSuspensa
              className="detalhe-select"
              ariaLabel={`${t('det031_escalas_titulo')} · ${t(chave)}`}
              value={valor !== undefined ? String(valor) : 'padrao'}
              opcoes={opcoes}
              onChange={(v) => { definirEscalaDetalhamentoElemento(editor.store, elementId, tipo, v === 'padrao' ? undefined : Number(v)); }}
            />
          </label>
        );
      })}
    </div>
  );
}

/** Zoom mínimo (px por mm de papel) da primeira abertura: abaixo disso o texto do desenho não se lê. */
const ZOOM_DE_LEITURA = 2.6;

/** Primeira abertura: a largura toda (ou o zoom de leitura, o que for maior), a partir do canto superior esquerdo. */
export function cameraDeLeitura(paper: SheetSize, view: SheetSize): SheetCamera {
  const zoom = clampZoom(Math.max((view.w - 32) / Math.max(1, paper.w), ZOOM_DE_LEITURA));
  // y para cima: o topo da folha é paper.h
  return { cx: Math.min(paper.w / 2, view.w / (2 * zoom)), cy: Math.max(paper.h / 2, paper.h - view.h / (2 * zoom)), zoom };
}

type Parte = keyof Dict;

/** Parte do detalhamento a que um desenho pertence (a ordem das partes segue a da composição). */
export function parteDoDesenho(d: Pick<DesenhoNoPapel, 'id' | 'tipo'>): Parte {
  if (d.id.startsWith('planta') || d.id.startsWith('vista') || d.id.startsWith('nivel-')) return 'det031_parte_planta';
  if (d.id.startsWith('resumo')) return 'det031_resumo_titulo';
  switch (d.tipo) {
    case 'elevacao': return 'det031_parte_elevacao';
    case 'planta': return 'det031_parte_planta';
    case 'corte': return 'det031_parte_corte';
    case 'forma': return 'det031_parte_forma';
    case 'ganchos': return 'det031_parte_ganchos';
    case 'simbologia': return 'det031_parte_simbologia';
    case 'tabela': return 'det031_parte_tabela';
  }
}

/** Coluna de partes: cada item leva a câmera ao desenho. */
function ListaDePartes({ desenhos, aoIr, aoAjustar }: { desenhos: readonly DesenhoNoPapel[]; aoIr: (d: DesenhoNoPapel) => void; aoAjustar: () => void }): ReactElement {
  const { t } = useT();
  const partes = new Map<Parte, DesenhoNoPapel[]>();
  for (const d of desenhos) {
    const p = parteDoDesenho(d);
    const g = partes.get(p);
    if (g) g.push(d);
    else partes.set(p, [d]);
  }
  return (
    <nav className="detalhe-partes" aria-label={t('det031_partes')}>
      <button type="button" className="detalhe-ajustar" onClick={aoAjustar}>{t('det031_ajustar')}</button>
      {[...partes].map(([parte, ds]) => (
        <div key={parte} className="detalhe-parte">
          <button type="button" className="detalhe-parte-nome" onClick={() => aoIr(ds[0]!)}>{t(parte)}</button>
          {ds.length > 1 ? (
            <ul>
              {ds.map((d) => (
                <li key={d.id}>
                  <button type="button" data-desenho={d.id} onClick={() => aoIr(d)} title={d.titulo}>{d.titulo}</button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </nav>
  );
}

/** Palco do desenho: câmera de prancha (roda = zoom no cursor, arrastar = pan) e o mesmo renderizador 2D da folha. */
function DetalheStage({ elementId, marca, layout, aoEditarNegativa }: { elementId: string; marca: string; layout: DetalheEmPapel; aoEditarNegativa?: (a: AlcaNoPapel, comprimentoM: number) => void }): ReactElement {
  const { t } = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const papel = useMemo<SheetSize>(() => ({ w: layout.widthMm, h: layout.heightMm }), [layout]);
  const { view, camera, setCamera, fit, zoomTo } = useSheetCamera(`detalhe:${elementId}`, papel, boxRef, cameraDeLeitura);
  // Desenho e câmera têm y para cima (o viewBox é que inverte).
  const irPara = (d: DesenhoNoPapel): void => zoomTo(caixaDeFocoDoDesenho(d));
  const arraste = useRef<{ x: number; y: number } | null>(null);
  // Alça em arraste: comprimento provisório (m) mostrado na hora; só grava ao soltar (um passo de desfazer).
  const [alcaAtiva, setAlcaAtiva] = useState<{ alca: AlcaNoPapel; comprimentoM: number } | null>(null);
  const alcaRef = useRef<{ alca: AlcaNoPapel; x0: number; c0: number; pxPorMm: number } | null>(null);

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

  const onAlcaDown = (e: ReactPointerEvent<SVGCircleElement>, alca: AlcaNoPapel): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    alcaRef.current = { alca, x0: e.clientX, c0: alca.acao.comprimentoM, pxPorMm: camera.zoom };
    setAlcaAtiva({ alca, comprimentoM: alca.acao.comprimentoM });
  };
  const comprimentoDoArraste = (clientX: number): number => {
    const a = alcaRef.current!;
    const dMm = (clientX - a.x0) / Math.max(1e-6, a.pxPorMm);
    const dM = dMm / a.alca.mmPorM;
    const delta = a.alca.acao.lado === 'dir' ? dM : -dM;
    return Math.max(0, Math.round((a.c0 + delta) * 20) / 20);
  };
  const onAlcaMove = (e: ReactPointerEvent<SVGCircleElement>): void => {
    if (!alcaRef.current) return;
    e.stopPropagation();
    setAlcaAtiva({ alca: alcaRef.current.alca, comprimentoM: comprimentoDoArraste(e.clientX) });
  };
  const onAlcaUp = (e: ReactPointerEvent<SVGCircleElement>): void => {
    const a = alcaRef.current;
    if (!a) return;
    e.stopPropagation();
    const c = comprimentoDoArraste(e.clientX);
    alcaRef.current = null;
    setAlcaAtiva(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (Math.abs(c - a.alca.acao.comprimentoM) > 1e-6) aoEditarNegativa?.(a.alca, c);
  };

  const vb = viewBoxOf(camera, papel, view);
  const viewBox = `${vb.x} ${vb.y} ${vb.w} ${vb.h}`;
  return (
    <div className="detalhe-corpo">
    <ListaDePartes desenhos={layout.desenhos} aoIr={irPara} aoAjustar={fit} />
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
        {layout.desenhos.flatMap((d) => d.alcas ?? []).map((a, i) => {
          const ativa = alcaAtiva && alcaAtiva.alca === a ? alcaAtiva : null;
          const dx = ativa ? ((ativa.comprimentoM - a.acao.comprimentoM) * a.mmPorM) * (a.acao.lado === 'dir' ? 1 : -1) : 0;
          return (
            <g key={`${a.acao.apoioId ?? a.acao.s}-${a.acao.lado}-${i}`}>
              <title>{t('det031_alca_dica')}</title>
              <circle
                className="detalhe-alca"
                data-lado={a.acao.lado}
                cx={a.x + dx}
                cy={layout.heightMm - a.y}
                r={Math.max(1.1, 5 / Math.max(0.5, camera.zoom))}
                onPointerDown={(e) => onAlcaDown(e, a)}
                onPointerMove={onAlcaMove}
                onPointerUp={onAlcaUp}
                onPointerCancel={onAlcaUp}
              />
              {ativa ? <text className="detalhe-alca-valor" x={a.x + dx} y={layout.heightMm - a.y - 3}>{Math.round(ativa.comprimentoM * 100)} cm</text> : null}
            </g>
          );
        })}
      </svg>
    </div>
    </div>
  );
}

/**
 * Aba de desenho do detalhamento: de uma peça (ou grupo de peças iguais), de um resumo ou da planta de armação de um
 * pavimento. Gera ao abrir e só de novo no botão "Atualizar": pan, zoom e redesenho reaproveitam a folha virtual.
 */
export function DetalheView({ elementId }: { elementId: string }): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const [refresh, setRefresh] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  // Perfil do desenho: colorido na tela; tinta preta (espessura por pena) para conferir o que sai impresso.
  const [perfil, setPerfil] = useState<'cor' | 'mono'>('cor');
  // "auto" = folha do tipo e do pavimento da peça.
  const [destino, setDestino] = useState<string>('auto');

  const virtual = lerVirtual(elementId);
  // A rampa reta é detalhada como escada: a aba lê a mesma vista do projeto.
  const visto = projetoComRampas(project);
  const el = visto.elements[elementId];
  const detalhavel = !virtual && ehElementoDetalhavel(el) ? el : null;
  const tipo = detalhavel ? tipoDetalhavelDoElemento(visto, detalhavel) : null;
  const marca = virtual ? (rotuloVirtual(project, elementId, lang) ?? elementId) : detalhavel ? marcaDoElementoDetalhavel(detalhavel, visto) : elementId;
  const iguais = detalhavel ? gruposDePecasIguais(project).porId.get(elementId) : undefined;
  const configEscalas = detalhavel ? configuracaoEscalasDaPeca(project, elementId) : undefined;
  const chaveEscalas = detalhavel
    ? JSON.stringify({ tipos: escalasDetalhamentoDaPeca(project, elementId), desenhos: configEscalas?.desenhos ?? null })
    : '';

  // Gera ao abrir (uma vez por idioma/elemento), ao pedir Atualizar e quando a escala da peça muda; nunca depende da câmera.
  const detalhe = useMemo(() => {
    if (lerVirtual(elementId)) {
      const d = gerarVirtual(editor.project, elementId, { lang, perfil });
      return d ? aplicarPenas(d, ajustesDePenas(penTableOf(editor.project), perfil)) : null;
    }
    return gerarDetalhe(editor.store, elementId, { lang, perfil, marcasIguais: marcasIguaisDoElemento(editor.project, elementId) }, refresh > 0);
  }, [elementId, lang, refresh, perfil, chaveEscalas]); // eslint-disable-line react-hooks/exhaustive-deps -- chaveEscalas dispara a regeração quando a escala da peça muda (lida em gerarDetalhe).
  const layout = useMemo(() => (detalhe ? layoutDetalheEmPapel(detalhe) : null), [detalhe]);
  const estado = detalhavel ? estadoDetalhe(project, elementId) : null;
  useEffect(() => {
    notificarDetalhamento();
  }, [detalhe]);

  if (!virtual && (!detalhavel || !tipo)) {
    return (
      <div className="detalhe-view">
        <p className="detalhe-vazio">{t('det031_erro_missing')}</p>
      </div>
    );
  }

  const pecasDaAba = virtual?.tipo === 'nivel'
    ? Object.values(project.elements).filter((e) => e.kind === 'slab' && e.levelId === virtual.levelId).map((e) => e.id)
    : detalhavel ? (iguais?.ids ?? [elementId]) : [];
  const automatica = detalhavel
    ? nomeDaPrancha(project, categoriaDePrancha(detalhavel), (detalhavel as { levelId: string }).levelId, lang)
    : virtual?.tipo === 'nivel' ? nomeDaPrancha(project, 'laje', virtual.levelId, lang) : '';
  const opcoesPrancha = [
    { valor: 'auto', rotulo: t('det031_prancha_auto', { nome: automatica }) },
    ...projectSheets(project).map((s) => ({ valor: s.id, rotulo: `${s.number} — ${s.name}` })),
    { valor: 'nova', rotulo: t('det031_nova_prancha') },
  ];
  const valorPrancha = opcoesPrancha.some((o) => o.valor === destino) ? destino : 'auto';

  const atualizar = (): void => {
    setErro(null);
    sincronizarVistasDetalhadas(editor.store, lang);
    setRefresh((n) => n + 1);
  };
  const colocar = (): void => {
    setErro(null);
    try {
      // A planta de armação vai pela prancha automática das lajes do pavimento.
      if (virtual) {
        const r = criarPranchaDetalhamento(editor.store, { ids: pecasDaAba });
        useUi.setState({ status: r.viewports > 0 ? t('det031_prancha_colocado') : t('det031_ja_na_prancha') });
        activateView({ kind: 'sheet', sheetId: r.sheetId });
        return;
      }
      const r = colocarDetalheNaPrancha(editor.store, elementId, {
        ...(valorPrancha === 'auto' || valorPrancha === 'nova' ? {} : { sheetId: valorPrancha }),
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

  const titulo = virtual ? marca : `${tituloDeIguais(marca, marcasIguaisDoElemento(project, elementId))} · ${t(TIPO_CHAVE[tipo!]!)}`;
  return (
    <div className="detalhe-view">
      <div className="detalhe-barra">
        <span className="detalhe-titulo">{titulo}</span>
        {estado ? <span className="detalhe-estado" data-estado={estado}>{t(ESTADO_CHAVE[estado])}</span> : null}
        <span className="detalhe-espaco" />
        {detalhavel ? (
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
        ) : null}
        <div className="detalhe-escolha">
          <span>{t('det031_perfil')}</span>
          <ListaSuspensa
            className="detalhe-select"
            ariaLabel={t('det031_perfil')}
            value={perfil}
            opcoes={[{ valor: 'cor', rotulo: t('det031_perfil_cor') }, { valor: 'mono', rotulo: t('det031_perfil_mono') }]}
            onChange={(v) => setPerfil(v === 'mono' ? 'mono' : 'cor')}
          />
        </div>
        <Botao variante="secondary" onClick={atualizar}>{t('det031_atualizar')}</Botao>
        {pecasDaAba.length > 0 ? <Botao variante="secondary" onClick={() => { mostrarNoModelo(pecasDaAba); }}>{t('det031_mostrar_modelo')}</Botao> : null}
        {virtual?.tipo === 'resumo' ? null : <Botao variante="primary" onClick={colocar}>{t('det031_colocar_prancha')}</Botao>}
      </div>
      {detalhavel && configEscalas ? <EscalasDaPeca elementId={elementId} config={configEscalas} /> : null}
      {detalhe && detalhe.avisos.length > 0 ? (
        <div className="detalhe-avisos" role="status" data-avisos={detalhe.avisos.join(',')}>
          {detalhe.avisos.map((a) => avisoDetalhamento(a, (k) => t(k))).join(' · ')}
        </div>
      ) : null}
      {erro ? <div className="detalhe-erro" role="alert">{erro}</div> : null}
      {tipo === 'viga' ? <VaosApoiosPanel beamId={elementId} onMudou={atualizar} /> : null}
      {layout && detalhe && detalhe.desenhos.length > 0 ? (
        <DetalheStage
          key={elementId}
          elementId={elementId}
          marca={marca}
          layout={layout}
          aoEditarNegativa={(a, c) => {
            const apoio = a.acao.apoioId ? { id: a.acao.apoioId, s: a.acao.s } : null;
            if (!apoio) return;
            editarNegativaDoApoio(editor.store, elementId, apoio, a.acao.lado === 'dir' ? { direitaM: c } : { esquerdaM: c }, t('det031_undo_negativa'));
            atualizar();
          }}
        />
      ) : (
        <p className="detalhe-vazio">{t('det031_sem_desenho')}</p>
      )}
    </div>
  );
}
