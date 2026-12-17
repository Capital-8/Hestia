import { diagnosticoDeGeometria, type CorpoResolvido, type LigacaoResolvida, type PecaResolvida } from '@hestia/engine';
import {
  cortesDaFachada,
  gradeDaCaixaria,
  resolverVaosCaixaria,
  retanguloDaParteMm,
  type Familia,
} from '@hestia/model';
import type { VisualizadorFamilia, AlvoSelecao3D } from '@hestia/render';
import { useEffect, useMemo, useRef, useState, type MouseEvent as MouseEventReact, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { calcularPartes, indicesDaParte, type PartesDoMovel } from './partesMovel.ts';
import { tratarSondaParte, tratarSobrevooParte } from './parteSonda.ts';
import { PopupMenu } from '../PopupMenu.tsx';
import { Familia3DControles } from './Familia3DControles.tsx';
import { Familia3DAlcasValor } from './Familia3DAlcasValor.tsx';
import { Familia3DCota } from './Familia3DCota.tsx';
import { indicesDasPecas, limitesDaFamilia, limitarPosicao, type Vista3D } from './familia3d.ts';
import { tratarCliqueFace3D, tratarCliqueVao3D, tratarSonda3D } from './familia3dSonda.ts';
import { indicesDoGrupo } from './familiaAninhadoSel.ts';
import { dadosAuxiliarLuz, luzDaFamilia } from './familiaLuz.ts';
import { texturas3d } from '../../editor/texturas3d.ts';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { useLigacaoSel } from './FamiliaLigacoesPainel.tsx';
import { menuDaPeca } from './familiaMenuPeca.ts';
import { menuDaPecaCriador } from './criadorMenuPeca.ts';
import { criarVariacao } from './criadorMoveis.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { armazenamentoDoNavegador, guardarModelo, lerMeusModelos, removerModelo } from './meusModelos.ts';
import { useFamilia, type Corte, type DetalheFamilia } from './familiaStore.ts';
import { liberarVisualizadorFamilia, obterVisualizadorFamilia } from './visualizadorCompartilhado.ts';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { avisoDaMarcacao } from './frenteMarcas.ts';
import { medidasParaGrade } from './frentesTela.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import { useFachadaGesto } from './useFachadaGesto.ts';
import { useGizmoAninhado } from './useGizmoAninhado.ts';
import { usePecaArrasto } from './usePecaArrasto.ts';
import { useEditorMalha } from './useEditorMalha.ts';
import { converterPecaSelecionadaComAviso } from './malhaEditorEstado.ts';
import './familia3d.css';
import './familiaCaixaria.css';

/*
 * Vista 3D real da família: envolve o `VisualizadorFamilia` de `@hestia/render` (three.js) e repassa mudanças de peças,
 * materiais (E9), luz, fachada e alças de redimensionamento. Cliques e sondas vivem em `familia3dSonda.ts`.
 */

/** Sem corpos: lista fixa, para o efeito de corpos não rodar a cada render. */
const SEM_CORPOS: readonly CorpoResolvido[] = [];
/** Sem ligações: lista fixa, para o efeito das ligações não rodar a cada render. */
const SEM_LIGACOES: readonly LigacaoResolvida[] = [];

export interface Familia3DProps {
  familia: Familia;
  env: Record<string, unknown>;
  pecas: readonly PecaResolvida[];
  /** Corpos resolvidos (`res.corpos`); ausente = nenhum corpo. */
  corpos?: readonly CorpoResolvido[];
  /** Ligações resolvidas (`res.ligacoes`, ficha C2b); ausente = nenhuma. */
  ligacoes?: readonly LigacaoResolvida[];
  sel: string | null;
  onSel: (id: string | null) => void;
  explodir: number;
  opacidade: number;
  corte: Corte;
  portas: boolean;
  detalhe: DetalheFamilia;
}

export function Familia3D({
  familia,
  env,
  pecas,
  corpos = SEM_CORPOS,
  ligacoes = SEM_LIGACOES,
  sel,
  onSel,
  explodir,
  opacidade,
  corte,
  portas,
  detalhe,
}: Familia3DProps): ReactElement {
  const { t } = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizadorRef = useRef<VisualizadorFamilia | null>(null);
  const pecasRef = useRef(pecas);
  const envRef = useRef(env);
  const onSelRef = useRef(onSel);
  const corposRef = useRef(corpos);
  const partesRef = useRef<PartesDoMovel | null>(null);
  const [indisponivel, setIndisponivel] = useState(false);

  const materiais = useMateriaisFamilia();
  const catalogo = useFamilia((s) => s.catalogo);
  const fitas = useMemo(
    () => Object.fromEntries(catalogo.fitas.map((f) => [f.id, { cor: f.cor, espessura: f.espessura }])),
    [catalogo],
  );
  const fitasRef = useRef(fitas);
  fitasRef.current = fitas;
  const modo3d = useFamilia((s) => s.modo3d);
  const ligacaoSel = useLigacaoSel((s) => s.id);
  const alvoPorta = useFamilia((s) => s.alvoPorta);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const hoverVao = useFamilia((s) => s.hoverVao);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const mostrarPlanos = useFamilia((s) => s.mostrarPlanos);
  const vaosMarcados = useFamilia((s) => s.vaosMarcados);
  const temFrentes = useFamilia((s) => temFrentesNaFamilia(s.historico.atual));
  const alvoSelecao = useFamilia((s) => s.alvoSelecao);
  const parteSel = useFamilia((s) => s.parteSel);
  const pecasSel = useFamilia((s) => s.pecasSel);
  const raioX = useFamilia((s) => s.raioX);
  const isolarPeca = useFamilia((s) => s.isolarPeca);
  const pecasOcultas = useFamilia((s) => s.pecasOcultas);
  const [menuPeca, setMenuPeca] = useState<{ x: number; y: number } | null>(null);

  const partes = useMemo(() => calcularPartes(familia, corpos, pecas), [familia, corpos, pecas]);
  partesRef.current = partes;
  const parteMovelSel = useFamilia((s) => s.parteMovelSel);
  const parteMovelHover = useFamilia((s) => s.parteMovelHover);
  const hoverParteId = parteMovelHover?.parteId ?? null;
  const hoverItemId = parteMovelHover?.itemId ?? null;
  const temCaixaria = familia.caixaria !== undefined;
  const limites = useMemo(() => limitesDaFamilia(pecas), [pecas]);
  const indicesSelecionados = useMemo(() => {
    const ids = new Set(pecasSel);
    if (sel !== null) ids.add(sel);
    return indicesDasPecas(pecas, [...ids]);
  }, [pecas, pecasSel, sel]);
  /** Itens da parte clicada e da parte sob o mouse: o 3D realça todos de uma vez (corpos e peças). */
  const realceDaParte = useMemo(() => {
    const dela = indicesDaParte(partes.partes.find((p) => p.id === parteMovelSel), corpos, pecas);
    const hoverParte = partes.partes.find((p) => p.id === hoverParteId);
    const hover = temCaixaria && hoverItemId !== null
      ? { corpos: [], pecas: pecas.flatMap((p, i) => (p.id === hoverItemId ? [i] : [])) }
      : indicesDaParte(hoverParte, corpos, pecas);
    return { sel: dela, hover };
  }, [partes, parteMovelSel, hoverParteId, hoverItemId, corpos, pecas, temCaixaria]);
  const corteEfetivo = useMemo(
    () => ({ ...corte, posicao: limitarPosicao(corte.posicao, limites[corte.eixo]) }),
    [corte, limites],
  );
  const vaos = useMemo(() => (familia.caixaria ? resolverVaosCaixaria(familia, env) : []), [familia, env]);
  const espessuraPadrao = useMemo(() => {
    const bruto = env['esp'];
    return typeof bruto === 'number' && Number.isFinite(bruto) && bruto > 0 ? bruto : 18;
  }, [env]);
  const auxiliarLuz = useMemo(() => {
    const comprimento = (['x', 'y', 'z'] as const).reduce((soma, eixo) => {
      const faixa = limites[eixo];
      return faixa === null ? soma : soma + (faixa.max - faixa.min) ** 2;
    }, 0);
    const alcancePadrao = Math.max(0.6, Math.sqrt(comprimento) * 0.8);
    return dadosAuxiliarLuz(luzDaFamilia(familia), env, alcancePadrao);
  }, [familia, env, limites]);
  const gradeFrentes = useMemo(() => {
    const cx = familia.caixaria;
    if (cx === undefined) return null;
    const medidas = medidasParaGrade(env, familia.parametros ?? []);
    return gradeDaCaixaria(cx, medidas.L, medidas.A, medidas.P, medidas.esp);
  }, [familia, env]);
  const avisoMarcas = useMemo(
    () => (gradeFrentes === null ? null : avisoDaMarcacao(vaosMarcados, vaos, gradeFrentes)),
    [vaosMarcados, vaos, gradeFrentes],
  );

  useEffect(() => { pecasRef.current = pecas; }, [pecas]);
  useEffect(() => { envRef.current = env; }, [env]);
  useEffect(() => { onSelRef.current = onSel; }, [onSel]);
  useEffect(() => { corposRef.current = corpos; }, [corpos]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    let compartilhado: ReturnType<typeof obterVisualizadorFamilia>;
    try {
      compartilhado = obterVisualizadorFamilia();
    } catch {
      setIndisponivel(true);
      return;
    }
    const { canvas, visualizador } = compartilhado;
    canvasRef.current = canvas;
    container.insertBefore(canvas, container.firstChild);
    visualizador.reiniciarEnquadramento();
    visualizador.redimensionar(container.clientWidth || 1, container.clientHeight || 1);
    visualizadorRef.current = visualizador;
    const cancelarSelecao = visualizador.aoSondar((sonda) => {
      if (partesRef.current !== null && tratarSondaParte(sonda, partesRef.current.partes, corposRef.current, pecasRef.current)) return;
      tratarSonda3D(sonda, pecasRef.current, envRef.current, (id) => onSelRef.current(id), tRef.current);
    });
    const cancelarSobrevoo = visualizador.aoSobrevoar((sobrevoo) => {
      if (partesRef.current === null) return;
      const ret = container.getBoundingClientRect();
      tratarSobrevooParte(sobrevoo, partesRef.current.partes, corposRef.current, pecasRef.current, ret, tRef.current);
    });
    const cancelarHoverVao = visualizador.aoPassarVao((hover) => {
      useFamilia.getState().set({ hoverVao: hover });
    });
    const cancelarCliqueVao = visualizador.aoClicarVao((clique) => tratarCliqueVao3D(clique, envRef.current));
    const cancelarCliqueFace = visualizador.aoClicarFaceExterna(tratarCliqueFace3D);
    const observador = new ResizeObserver((entradas) => {
      const entrada = entradas[0];
      if (entrada === undefined) return;
      visualizador.redimensionar(entrada.contentRect.width, entrada.contentRect.height);
    });
    observador.observe(container);
    return () => {
      cancelarSelecao();
      cancelarSobrevoo();
      useFamilia.setState({ parteMovelHover: null });
      cancelarHoverVao();
      cancelarCliqueVao();
      cancelarCliqueFace();
      observador.disconnect();
      visualizadorRef.current = null;
      useFamilia.getState().set({ hoverVao: null });
      if (canvas.parentElement === container) container.removeChild(canvas);
      canvasRef.current = null;
      liberarVisualizadorFamilia();
    };
  }, []);

  useEffect(() => { visualizadorRef.current?.definirMateriais(materiais.cores); }, [materiais]);
  useEffect(() => { visualizadorRef.current?.definirMateriaisVisuais(materiais.porId, texturas3d); }, [materiais]);
  useEffect(() => texturas3d.aoMudar(() => visualizadorRef.current?.atualizarAparencia()), []);
  useEffect(() => { visualizadorRef.current?.definirFitas(fitas); }, [fitas]);
  useEffect(() => { visualizadorRef.current?.definirPecas(pecas); }, [pecas]);
  // Conta-gotas: destaque verde em todas as peças que usam o material capturado (some ao sair da ferramenta).
  const contaGotas = useFamilia((s) => s.contaGotas);
  const modoMaterial = useFamilia((s) => s.modo3d === 'material_conta_gotas');
  useEffect(() => {
    const v = visualizadorRef.current;
    if (!v) return;
    if (!contaGotas || !modoMaterial) {
      v.definirDestaqueMaterial([]);
      return;
    }
    v.definirDestaqueMaterial(indicesDasPecas(pecas, contaGotas.pecas.map((u) => u.pecaId)));
  }, [contaGotas, modoMaterial, pecas]);
  useEffect(() => { visualizadorRef.current?.definirVaos(vaos); }, [vaos]);
  useEffect(() => { visualizadorRef.current?.definirAuxiliarLuz(auxiliarLuz); }, [auxiliarLuz]);
  useEffect(() => { visualizadorRef.current?.definirModoInteracao(modo3d, espessuraPadrao); }, [modo3d, espessuraPadrao]);
  useEffect(() => { visualizadorRef.current?.definirGradeFrentes(gradeFrentes); }, [gradeFrentes]);
  useEffect(() => { visualizadorRef.current?.definirVaosMarcados(vaosMarcados); }, [vaosMarcados]);
  useEffect(() => { visualizadorRef.current?.definirAlvoSelecao(alvoSelecao); }, [alvoSelecao]);

  useEffect(() => {
    const cx = familia.caixaria;
    if (cx === undefined || gradeFrentes === null) {
      visualizadorRef.current?.definirGradeFachada(null);
      return;
    }
    const medidas = medidasParaGrade(env, familia.parametros ?? []);
    const cortes = cortesDaFachada(cx, medidas);
    visualizadorRef.current?.definirGradeFachada({
      xs: gradeFrentes.xs,
      zs: gradeFrentes.zs,
      cortesX: cortes.filter((c) => c.eixo === 'x').map((c) => c.posMm),
      cortesZ: cortes.filter((c) => c.eixo === 'z').map((c) => c.posMm),
    });
  }, [familia, env, gradeFrentes]);

  useEffect(() => {
    visualizadorRef.current?.definirCorpos(corpos);
  }, [corpos]);

  useEffect(() => {
    visualizadorRef.current?.definirSubstituirPecasPorCorpos(familia.corposSubstituemPecas3d === true);
  }, [familia.corposSubstituemPecas3d]);

  useEffect(() => {
    const lista = familia.planos.map((p) => ({
      id: p.id,
      eixo: p.eixo,
      posM: typeof env[p.id] === 'number' ? Number(env[p.id]) / 1000 : 0,
    }));
    visualizadorRef.current?.definirPlanos(lista, mostrarPlanos);
  }, [familia.planos, env, mostrarPlanos]);

  useEffect(() => {
    visualizadorRef.current?.definirLigacoes(ligacoes, ligacaoSel);
  }, [ligacoes, ligacaoSel]);

  useEffect(() => {
    const cx = familia.caixaria;
    if (cx === undefined || parteSel === null) {
      visualizadorRef.current?.definirParteFachadaSelecionada(null);
      return;
    }
    const celula = /^area-c(\d+)-r(\d+)$/.exec(parteSel);
    const area = cx.frentes?.frentes.find((f) => f.id === parteSel)?.area
      ?? (celula === null ? null : { id: parteSel, c0: Number(celula[1]), c1: Number(celula[1]), r0: Number(celula[2]), r1: Number(celula[2]) });
    const ret = area === null ? null : retanguloDaParteMm(cx, area, medidasParaGrade(env, familia.parametros ?? []));
    visualizadorRef.current?.definirParteFachadaSelecionada(ret);
  }, [familia, env, parteSel]);

  useEffect(() => {
    if (modo3d === 'frente') return;
    if (useFamilia.getState().vaosMarcados.length > 0) useFamilia.getState().limparMarcados();
  }, [modo3d]);

  useEffect(() => {
    visualizadorRef.current?.definirAlvoPorta(temFrentes ? 'vao' : alvoPorta);
  }, [alvoPorta, temFrentes]);

  useEffect(() => { visualizadorRef.current?.selecionarVao(vaoSel); }, [vaoSel]);
  useEffect(() => {
    const juntos = [...new Set([...indicesSelecionados, ...realceDaParte.sel.pecas])];
    visualizadorRef.current?.definirSelecionadas(juntos);
  }, [indicesSelecionados, realceDaParte]);
  useEffect(() => {
    visualizadorRef.current?.definirRealceCorpos(realceDaParte.sel.corpos, realceDaParte.hover.corpos);
    visualizadorRef.current?.definirRealcePecasSobrevoadas(realceDaParte.hover.pecas);
  }, [realceDaParte, corpos]);
  useEffect(() => { visualizadorRef.current?.definirRaioX(raioX); }, [raioX]);
  useEffect(() => { visualizadorRef.current?.definirIsolar(isolarPeca); }, [isolarPeca]);
  useEffect(() => { visualizadorRef.current?.definirOcultas(pecasOcultas); }, [pecasOcultas]);

  const indicesAlerta = useMemo(() => diagnosticoDeGeometria(pecas, env).indices, [pecas, env]);
  useEffect(() => { visualizadorRef.current?.definirAlertaPecas(indicesAlerta); }, [indicesAlerta]);

  useEffect(() => {
    const indices = Array.from(new Set(aninhadosSel.flatMap((id) => indicesDoGrupo(pecas, id))));
    visualizadorRef.current?.definirRealceGrupo(indices);
  }, [pecas, aninhadosSel]);

  useEffect(() => { visualizadorRef.current?.definirExplodir(explodir); }, [explodir]);
  useEffect(() => { visualizadorRef.current?.definirOpacidade(opacidade); }, [opacidade]);
  useEffect(() => { visualizadorRef.current?.definirDetalhe(detalhe, portas); }, [detalhe, portas]);
  useEffect(() => { visualizadorRef.current?.definirCorte(corteEfetivo); }, [corteEfetivo]);

  const arrastoGizmo = useGizmoAninhado(visualizadorRef, canvasRef, pecas, explodir);
  const cotaPeca = usePecaArrasto(visualizadorRef, canvasRef, familia, env, pecas, vaos, explodir);
  const gesto = useFachadaGesto(visualizadorRef, canvasRef, familia, env);
  const textoMalha = useEditorMalha(visualizadorRef, canvasRef, corpos);

  const aoVista = (nome: Vista3D): void => {
    visualizadorRef.current?.vista(nome);
  };

  const aoMenuContexto = (e: MouseEventReact<HTMLDivElement>): void => {
    // Só o canvas abre o menu da peça; a barra de controles por cima mantém o comportamento normal.
    if (!(e.target instanceof HTMLCanvasElement)) return;
    e.preventDefault();
    const id = visualizadorRef.current?.idPecaNoPonto(e.clientX, e.clientY) ?? null;
    if (id === null) { setMenuPeca(null); return; }
    const st = useFamilia.getState();
    if (!st.pecasSel.includes(id)) st.selecionarPeca(id);
    setMenuPeca({ x: e.clientX, y: e.clientY });
  };

  /** Guarda uma cópia do móvel inteiro em "Meus modelos" com id novo; a faixa de aviso desfaz em 8 s. */
  const salvarVariacao = (): void => {
    const storage = armazenamentoDoNavegador();
    const aviso = useAvisoDesfazer.getState();
    if (storage === null) {
      aviso.mostrar(t('cr_variacao_erro'), () => undefined, 5000);
      return;
    }
    const variacao = criarVariacao(familia, lerMeusModelos(storage).map((f) => f.id));
    guardarModelo(storage, variacao);
    aviso.mostrar(t('cr_variacao_salva', { nome: variacao.nome }), () => { removerModelo(storage, variacao.id); }, 8000);
  };

  const escolherNoMenu = (id: string): void => {
    const st = useFamilia.getState();
    if (id === 'ocultarPeca') st.ocultarPecas();
    else if (id === 'ocultarOutrasPecas') st.ocultarOutrasPecas();
    else if (id === 'mostrarTodasPecas') st.mostrarTodasPecas();
    else if (id === 'trocarPeca') st.set({ dialogo: 'trocarPeca' });
    else if (id === 'salvarVariacao') salvarVariacao();
    else if (id === 'converterEditavel') converterPecaSelecionadaComAviso();
    setMenuPeca(null);
  };

  const itensMenuPeca = [
    ...menuDaPeca({
      ocultar: t('famf_ocultar'),
      ocultarDica: t('famf_ocultar_dica'),
      ocultarOutras: t('famf_ocultar_outras'),
      ocultarOutrasDica: t('famf_ocultar_outras_dica'),
      mostrarTudo: t('famf_mostrar_tudo'),
      mostrarTudoDica: t('famf_mostrar_tudo_dica'),
      nadaOculto: t('famf_nada_oculto'),
    }, pecasOcultas.length > 0),
    ...menuDaPecaCriador({
      trocar: t('cr_menu_trocar'),
      trocarDica: t('cr_menu_trocar_dica'),
      variacao: t('cr_menu_variacao'),
      variacaoDica: t('cr_menu_variacao_dica'),
    }, pecasSel.length > 0),
    { id: 'converterEditavel', label: t('fam_me_convertido'), disabled: sel === null, hint: t('fam_me_converter_dica') },
  ];

  return (
    <div ref={containerRef} className="fam3d-root" data-ligacoes={ligacoes.length} onContextMenu={aoMenuContexto}>
      {indisponivel ? (
        <p className="fam3d-aviso" role="alert">3D indisponível neste navegador (WebGL)</p>
      ) : (
        <>
          {menuPeca !== null && (
            <PopupMenu x={menuPeca.x} y={menuPeca.y} items={itensMenuPeca} onPick={escolherNoMenu} onClose={() => setMenuPeca(null)} />
          )}
          <Familia3DControles
            aoVista={aoVista}
            explodir={explodir}
            aoExplodir={(valor) => useFamilia.getState().set({ explodir: valor })}
            opacidade={opacidade}
            aoOpacidade={(valor) => useFamilia.getState().set({ opacidade: valor })}
            corte={corte}
            aoCorte={(patch) => useFamilia.setState((s) => ({ corte: { ...s.corte, ...patch } }))}
            limites={limites}
            raioX={raioX}
            aoRaioX={(v) => useFamilia.getState().set({ raioX: v })}
            isolar={isolarPeca}
            sel={sel}
            aoIsolar={(id) => useFamilia.getState().set({ isolarPeca: id })}
          />
          {arrastoGizmo !== null && (
            <div className="fam3d-badge" role="status" aria-live="polite">
              <span className="fam3d-badge-medida">{arrastoGizmo}</span>
            </div>
          )}
          <Familia3DCota estado={cotaPeca} />
          {textoMalha !== null && (
            <div className="fam3d-badge" role="status" aria-live="polite">
              <span className="fam3d-badge-medida">{textoMalha}</span>
            </div>
          )}
          {sel === null && <Familia3DAlcasValor visualizadorRef={visualizadorRef} familia={familia} env={env} />}
          {gesto.texto !== null && (
            <div className={`fam3d-badge fam3d-badge-cota${gesto.invalido ? ' fam3d-badge-aviso' : ''}`} role="status" aria-live="polite">
              <span className="fam3d-badge-medida">{gesto.texto}</span>
            </div>
          )}
          {modo3d === 'selecionar' && temCaixaria && (
            <div className="fam3d-alvo" role="group" aria-label={t('famf_sel_alvo')}>
              <span>{t('famf_sel_alvo')}</span>
              {(['peca', 'espaco', 'fachada'] as AlvoSelecao3D[]).map((a) => (
                <button key={a} type="button" className={alvoSelecao === a ? 'on' : ''} aria-pressed={alvoSelecao === a}
                  title={t(`famf_sel_alvo_${a}_dica` as keyof Dict)}
                  onClick={() => useFamilia.getState().set({ alvoSelecao: a })}>{t(`famf_sel_alvo_${a}` as keyof Dict)}</button>
              ))}
            </div>
          )}
          {parteMovelHover !== null && (
            <div className="fam3d-parte-nome" data-testid="fam-parte-nome" role="status" style={{ left: parteMovelHover.x + 14, top: parteMovelHover.y + 14 }}>
              {parteMovelHover.nome}
            </div>
          )}
          {avisoMarcas !== null && (
            <div className="fam3d-badge fam3d-badge-aviso" role="alert">
              <span className="fam3d-badge-medida">{avisoMarcas}</span>
            </div>
          )}
          {hoverVao !== null && (
            <div className="fam3d-badge" role="status" aria-live="polite">
              <span className="fam3d-badge-modo">{t(chaveDoModo3d(modo3d) ?? 'famf_rb_selecionar')}</span>
              <span className="fam3d-badge-medida">
                {Math.round(hoverVao.medidaInicioMm)} mm | {Math.round(hoverVao.medidaFimMm)} mm
              </span>
              {modo3d === 'porta' && !temFrentes && (
                <button
                  type="button"
                  className="fam3d-badge-voltar"
                  onClick={() => useFamilia.getState().set({ alvoPorta: alvoPorta === 'inteiro' ? 'vao' : 'inteiro' })}
                >
                  {alvoPorta === 'inteiro' ? `${t('famf_onde_porta')}: ${t('famf_movel_inteiro')}` : `${t('famf_onde_porta')}: ${t('famf_so_este_espaco')}`}
                </button>
              )}
              {modo3d !== 'selecionar' && (
                <button
                  type="button"
                  className="fam3d-badge-voltar"
                  onClick={() => useFamilia.getState().set({ modo3d: 'selecionar' })}
                >
                  {t('famf_rb_selecionar')}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
