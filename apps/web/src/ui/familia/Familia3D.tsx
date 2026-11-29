import { diagnosticoDeGeometria, type PecaResolvida } from '@hestia/engine';
import {
  cortesDaFachada,
  definirTampoCaixaria,
  encontrarVao,
  parteNaPosicao,
  retanguloDaParteMm,
  definirTamponamentosCaixaria,
  dividirVao,
  dividirVaoNaCota,
  dividirVaoEmIguais,
  gradeDaCaixaria,
  preencherVao,
  resolverVaosCaixaria,
  type Familia,
} from '@hestia/model';
import { VisualizadorFamilia, type CliqueFace3D, type CliqueVao3D } from '@hestia/render';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import { Familia3DControles } from './Familia3DControles.tsx';
import { indiceDaPeca, limitesDaFamilia, limitarPosicao, type Vista3D } from './familia3d.ts';
import { dadosAuxiliarLuz, luzDaFamilia } from './familiaLuz.ts';
import { acaoDoClique, indicesDoGrupo } from './familiaAninhadoSel.ts';
import { tratarCliqueFrente } from './frente3dClique.ts';
import { temFrentesNaFamilia, tratarCliquePortaGavetas } from './frente3dTipo.ts';
import { medidasParaGrade } from './frentesTela.ts';
import { avisoDaMarcacao } from './frenteMarcas.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, type Corte, type DetalheFamilia } from './familiaStore.ts';
import { useGizmoAninhado } from './useGizmoAninhado.ts';
import { useFachadaGesto } from './useFachadaGesto.ts';
import { decidirSelecao } from './selecaoClique.ts';
import { usePecaArrasto } from './usePecaArrasto.ts';
import { Familia3DCota } from './Familia3DCota.tsx';
import type { AlvoSelecao3D } from '@hestia/render';
import './familia3d.css';
import './familiaCaixaria.css';

/*
 * Vista 3D real da família: envolve o `VisualizadorFamilia` de `@hestia/render` (three.js) e o mantém vivo entre
 * renders; o React só repassa as mudanças do editor. Sem WebGL, mostra um aviso e as vistas 2D continuam funcionando.
 */

function tratarCliqueVao(clique: CliqueVao3D, env: Record<string, unknown>): void {
  const s = useFamilia.getState();
  const fam = s.familia();

  if (s.modo3d === 'selecionar') {
    if (fam.caixaria) s.set({ vaoSel: clique.vaoId });
    return;
  }

  if (s.modo3d === 'frente') {
    tratarCliqueFrente(clique, env);
    return;
  }

  if (s.modo3d === 'prateleira' || s.modo3d === 'divisoria') {
    const eixo = s.modo3d === 'divisoria' ? 'x' : 'z';
    if (s.partesDivisao >= 2) {
      executarPeca(`Dividir vão em ${s.partesDivisao} partes`, (f) =>
        dividirVaoEmIguais(f, clique.vaoId, eixo, s.partesDivisao, s.recuoFrentePadrao),
      );
    } else {
      const rotulo = s.modo3d === 'divisoria' ? 'Inserir divisória' : 'Inserir prateleira';
      executarPeca(rotulo, (f) => dividirNoClique(f, clique, eixo, env, s.recuoFrentePadrao));
    }
    return;
  }

  if (s.modo3d === 'porta' || s.modo3d === 'gavetas') {
    tratarCliquePortaGavetas(clique, env, s.modo3d);
    return;
  }

  if (s.modo3d === 'cabideiro') {
    const erro = executarPeca('Inserir cabideiro no vão', (f) =>
      preencherVao(f, clique.vaoId, { tipo: 'cabideiro' }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }

  if (s.modo3d === 'ripado') {
    const erro = executarPeca('Inserir ripado no vão', (f) =>
      preencherVao(f, clique.vaoId, {
        tipo: 'ripado',
        direcao: 'vertical',
        larguraRipa: 30,
        espacamento: 20,
      }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }

  if (s.modo3d === 'sapateira') {
    const erro = executarPeca('Inserir sapateira no vão', (f) =>
      preencherVao(f, clique.vaoId, { tipo: 'sapateira', quantidade: 3 }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
  }
}

/**
 * Prateleira ou divisória no clique: a cota do início já vem arredondada a 10 mm (ou no meio, pelo imã) e é gravada exata
 * em mm. Sem as medidas do espaço (caso raro), cai na posição proporcional do clique.
 */
function dividirNoClique(f: Familia, clique: CliqueVao3D, eixo: 'x' | 'z', env: Record<string, unknown>, recuo: number): string | null {
  const vao = resolverVaosCaixaria(f, env).find((v) => v.id === clique.vaoId);
  const esp = typeof env['esp'] === 'number' && Number.isFinite(env['esp']) && env['esp'] > 0 ? env['esp'] : 18;
  if (vao === undefined) return dividirVao(f, clique.vaoId, eixo, 'proporcional', clique.posicaoNormalizada, recuo);
  const idx = eixo === 'x' ? 0 : 2;
  const spanMm = Math.round((vao.max[idx]! - vao.min[idx]!) * 1e6) / 1e3;
  return dividirVaoNaCota(f, clique.vaoId, eixo, clique.medidaInicioMm, spanMm, esp, recuo);
}

function tratarCliqueFace(clique: CliqueFace3D): void {
  const s = useFamilia.getState();

  if (s.modo3d === 'tampo') {
    executarPeca('Alternar tampo da caixaria', (f) => {
      if (f.caixaria?.tampo) return definirTampoCaixaria(f, null);
      return definirTampoCaixaria(f, {
        espessura: 25,
        avancoFrente: 20,
        avancoEsq: 0,
        avancoDir: 0,
        avancoFundo: 0,
      });
    });
    return;
  }

  if (s.modo3d === 'recorte') {
    executarPeca('Alternar recorte do tampo', (f) => {
      const tampo = f.caixaria?.tampo;
      if (!tampo) return 'Ative um tampo antes de inserir recorte';
      const proximo = { ...tampo };
      if (proximo.recorte) delete proximo.recorte;
      else proximo.recorte = { largura: 500, profundidade: 400 };
      return definirTampoCaixaria(f, proximo);
    });
    return;
  }

  if (s.modo3d === 'tamponamento') {
    const face = clique.face;
    if (face !== 'esquerda' && face !== 'direita' && face !== 'topo' && face !== 'base') return;
    executarPeca(`Alternar tamponamento (${face})`, (f) => {
      const atual = f.caixaria?.tamponamentos ?? {};
      const proximo = { ...atual, [face]: !atual[face] };
      const algum = Boolean(proximo.esquerda || proximo.direita || proximo.topo || proximo.base);
      return definirTamponamentosCaixaria(f, algum ? proximo : null);
    });
  }
}

export interface Familia3DProps {
  familia: Familia;
  env: Record<string, unknown>;
  pecas: readonly PecaResolvida[];
  sel: string | null;
  onSel: (id: string | null) => void;
  /** 0..1: quanto a caixaria aparece explodida. */
  explodir: number;
  /** 0,1..1: opacidade das peças sólidas. */
  opacidade: number;
  corte: Corte;
  portas: boolean;
  detalhe: DetalheFamilia;
}

export function Familia3D({
  familia,
  env,
  pecas,
  sel,
  onSel,
  explodir,
  opacidade,
  corte,
  portas,
  detalhe,
}: Familia3DProps): ReactElement {
  const { t } = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizadorRef = useRef<VisualizadorFamilia | null>(null);
  const pecasRef = useRef(pecas);
  const envRef = useRef(env);
  const onSelRef = useRef(onSel);
  const [indisponivel, setIndisponivel] = useState(false);

  const modo3d = useFamilia((s) => s.modo3d);
  const alvoPorta = useFamilia((s) => s.alvoPorta);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const hoverVao = useFamilia((s) => s.hoverVao);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const vaosMarcados = useFamilia((s) => s.vaosMarcados);
  const temFrentes = useFamilia((s) => temFrentesNaFamilia(s.historico.atual));
  const alvoSelecao = useFamilia((s) => s.alvoSelecao);
  const parteSel = useFamilia((s) => s.parteSel);

  const limites = useMemo(() => limitesDaFamilia(pecas), [pecas]);
  const indiceSel = useMemo(() => indiceDaPeca(pecas, sel), [pecas, sel]);
  const corteEfetivo = useMemo(
    () => ({ ...corte, posicao: limitarPosicao(corte.posicao, limites[corte.eixo]) }),
    [corte, limites],
  );
  const vaos = useMemo(
    () => (familia.caixaria ? resolverVaosCaixaria(familia, env) : []),
    [familia, env],
  );
  const espessuraPadrao = useMemo(() => {
    const bruto = env['esp'];
    return typeof bruto === 'number' && Number.isFinite(bruto) && bruto > 0 ? bruto : 18;
  }, [env]);
  // Auxiliar da fonte de luz: só do editor. O alcance padrão acompanha o tamanho da família para o cone ficar visível.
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
  /** Aviso quando os vãos marcados no modo Frente não formam retângulo (o fantasma fica vermelho). */
  const avisoMarcas = useMemo(
    () => (gradeFrentes === null ? null : avisoDaMarcacao(vaosMarcados, vaos, gradeFrentes)),
    [vaosMarcados, vaos, gradeFrentes],
  );

  useEffect(() => {
    pecasRef.current = pecas;
  }, [pecas]);

  useEffect(() => {
    envRef.current = env;
  }, [env]);

  useEffect(() => {
    onSelRef.current = onSel;
  }, [onSel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (canvas === null || container === null) return;
    let visualizador: VisualizadorFamilia;
    try {
      visualizador = new VisualizadorFamilia(canvas, { materiais: {} });
    } catch {
      setIndisponivel(true);
      return;
    }
    visualizadorRef.current = visualizador;
    const cancelarSelecao = visualizador.aoSondar((sonda) => {
      const st = useFamilia.getState();
      const fam = st.familia();
      const cx = fam.caixaria;
      const medidas = medidasParaGrade(envRef.current, fam.parametros ?? []);
      const peca = sonda.indicePeca === null ? undefined : pecasRef.current[sonda.indicePeca];
      const decisao = decidirSelecao({
        alvo: st.alvoSelecao,
        peca: peca === undefined ? null : { id: peca.id, papel: peca.papel, grupo: peca.grupo ?? undefined, distanciaM: sonda.distanciaPeca ?? 0 },
        espaco: sonda.espaco === null ? null : { vaoId: sonda.espaco.vaoId, distanciaM: sonda.espaco.distancia ?? 0 },
        fachada: sonda.fachada,
        alt: sonda.alt,
        vaoSelecionado: st.vaoSel,
        paiDoEspaco: (id) => (cx === undefined ? null : encontrarVao(cx.raiz, id)?.pai?.id ?? null),
        parteNoPonto: (x, z) => {
          if (cx === undefined) return null;
          const parte = parteNaPosicao(cx, x, z, medidas);
          return parte === null ? null : (parte.frente?.id ?? parte.area.id);
        },
      });
      const vaoClique = sonda.espaco?.vaoId ?? null;
      if (decisao.tipo === 'peca' && peca !== undefined) {
        const acao = acaoDoClique(peca, sonda.somar);
        if (acao.tipo === 'aninhado') st.selecionarAninhado(acao.id, acao.somar);
        else onSelRef.current(acao.id);
        st.set({ vaoSel: null, parteSel: decisao.parteId, vaoDoUltimoClique: vaoClique });
      } else if (decisao.tipo === 'espaco') {
        onSelRef.current(null);
        st.selecionarAninhado(null);
        st.set({ vaoSel: decisao.vaoId, parteSel: null, vaoDoUltimoClique: vaoClique });
      } else if (decisao.tipo === 'parte') {
        onSelRef.current(null);
        st.selecionarAninhado(null);
        st.set({ vaoSel: null, parteSel: decisao.id, vaoDoUltimoClique: null });
      } else {
        onSelRef.current(null);
        st.selecionarAninhado(null);
        st.set({ vaoSel: null, parteSel: null, vaoDoUltimoClique: null });
      }
    });
    const cancelarHoverVao = visualizador.aoPassarVao((hover) => {
      useFamilia.getState().set({ hoverVao: hover });
    });
    const cancelarCliqueVao = visualizador.aoClicarVao((clique) => tratarCliqueVao(clique, envRef.current));
    const cancelarCliqueFace = visualizador.aoClicarFaceExterna(tratarCliqueFace);
    const observador = new ResizeObserver((entradas) => {
      const entrada = entradas[0];
      if (entrada === undefined) return;
      visualizador.redimensionar(entrada.contentRect.width, entrada.contentRect.height);
    });
    observador.observe(container);
    return () => {
      cancelarSelecao();
      cancelarHoverVao();
      cancelarCliqueVao();
      cancelarCliqueFace();
      observador.disconnect();
      visualizador.destruir();
      visualizadorRef.current = null;
      useFamilia.getState().set({ hoverVao: null });
    };
  }, []);

  useEffect(() => {
    visualizadorRef.current?.definirPecas(pecas);
  }, [pecas]);

  useEffect(() => {
    visualizadorRef.current?.definirVaos(vaos);
  }, [vaos]);

  useEffect(() => {
    visualizadorRef.current?.definirAuxiliarLuz(auxiliarLuz);
  }, [auxiliarLuz]);

  useEffect(() => {
    visualizadorRef.current?.definirModoInteracao(modo3d, espessuraPadrao);
  }, [modo3d, espessuraPadrao]);

  useEffect(() => {
    visualizadorRef.current?.definirGradeFrentes(gradeFrentes);
  }, [gradeFrentes]);

  useEffect(() => {
    visualizadorRef.current?.definirVaosMarcados(vaosMarcados);
  }, [vaosMarcados]);

  useEffect(() => {
    visualizadorRef.current?.definirAlvoSelecao(alvoSelecao);
  }, [alvoSelecao]);

  // Linhas da fachada (grade e cortes) e a parte selecionada: do mesmo registro de frentes.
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

  // Sair do modo Frente limpa a marcação (ela só existe nesse modo).
  useEffect(() => {
    if (modo3d === 'frente') return;
    if (useFamilia.getState().vaosMarcados.length > 0) useFamilia.getState().limparMarcados();
  }, [modo3d]);

  useEffect(() => {
    // Com frentes, o alvo fica no vão (folha): o 'módulo inteiro' pegaria o vão maior, não a folha clicada.
    visualizadorRef.current?.definirAlvoPorta(temFrentes ? 'vao' : alvoPorta);
  }, [alvoPorta, temFrentes]);

  useEffect(() => {
    visualizadorRef.current?.selecionarVao(vaoSel);
  }, [vaoSel]);

  // Também com `aninhadosSel`: clicar num módulo deixa a peça clicada marcada no visualizador; aqui volta a `null`.
  useEffect(() => {
    visualizadorRef.current?.selecionar(indiceSel);
  }, [indiceSel, aninhadosSel]);

  // Alerta de geometria: peça fora do móvel ou atravessando outra fica em vermelho (o painel explica).
  const indicesAlerta = useMemo(() => diagnosticoDeGeometria(pecas, env).indices, [pecas, env]);
  useEffect(() => {
    visualizadorRef.current?.definirAlertaPecas(indicesAlerta);
  }, [indicesAlerta]);

  useEffect(() => {
    const indices = Array.from(new Set(aninhadosSel.flatMap((id) => indicesDoGrupo(pecas, id))));
    visualizadorRef.current?.definirRealceGrupo(indices);
  }, [pecas, aninhadosSel]);

  useEffect(() => {
    visualizadorRef.current?.definirExplodir(explodir);
  }, [explodir]);

  useEffect(() => {
    visualizadorRef.current?.definirOpacidade(opacidade);
  }, [opacidade]);

  useEffect(() => {
    visualizadorRef.current?.definirDetalhe(detalhe, portas);
  }, [detalhe, portas]);

  useEffect(() => {
    visualizadorRef.current?.definirCorte(corteEfetivo);
  }, [corteEfetivo]);

  const arrastoGizmo = useGizmoAninhado(visualizadorRef, canvasRef, pecas, explodir);
  const cotaPeca = usePecaArrasto(visualizadorRef, canvasRef, pecas, vaos, explodir);
  const gesto = useFachadaGesto(visualizadorRef, canvasRef, familia, env);

  const aoVista = (nome: Vista3D): void => {
    visualizadorRef.current?.vista(nome);
  };

  return (
    <div ref={containerRef} className="fam3d-root">
      {indisponivel ? (
        <p className="fam3d-aviso" role="alert">3D indisponível neste navegador (WebGL)</p>
      ) : (
        <>
          <canvas ref={canvasRef} className="fam3d-canvas" aria-label="Família, vista 3D" />
          <Familia3DControles
            aoVista={aoVista}
            explodir={explodir}
            aoExplodir={(valor) => useFamilia.getState().set({ explodir: valor })}
            opacidade={opacidade}
            aoOpacidade={(valor) => useFamilia.getState().set({ opacidade: valor })}
            corte={corte}
            aoCorte={(patch) => useFamilia.setState((s) => ({ corte: { ...s.corte, ...patch } }))}
            limites={limites}
          />
          {arrastoGizmo !== null && (
            <div className="fam3d-badge" role="status" aria-live="polite">
              <span className="fam3d-badge-medida">{arrastoGizmo}</span>
            </div>
          )}
          <Familia3DCota estado={cotaPeca} />
          {gesto.texto !== null && (
            <div className={`fam3d-badge fam3d-badge-cota${gesto.invalido ? ' fam3d-badge-aviso' : ''}`} role="status" aria-live="polite">
              <span className="fam3d-badge-medida">{gesto.texto}</span>
            </div>
          )}
          {modo3d === 'selecionar' && (
            <div className="fam3d-alvo" role="group" aria-label={t('famf_sel_alvo')}>
              <span>{t('famf_sel_alvo')}</span>
              {(['peca', 'espaco', 'fachada'] as AlvoSelecao3D[]).map((a) => (
                <button key={a} type="button" className={alvoSelecao === a ? 'on' : ''} aria-pressed={alvoSelecao === a}
                  title={t(`famf_sel_alvo_${a}_dica` as keyof Dict)}
                  onClick={() => useFamilia.getState().set({ alvoSelecao: a })}>{t(`famf_sel_alvo_${a}` as keyof Dict)}</button>
              ))}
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
