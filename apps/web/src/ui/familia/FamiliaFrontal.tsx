/* eslint-disable max-lines -- vista frontal única: desenho, gestos, corte arrastável e ferramentas de conteúdo do Interior. */
import type { PecaResolvida } from '@hestia/engine';
import {
  cortesDaFachada,
  definirTipoNoVao,
  preencherVao,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  tipoDeFrenteDoModo,
  type CorteDaFachada,
  type Familia,
  type RetanguloMm,
} from '@hestia/model';
import { useEffect, useMemo, useRef, useState, type PointerEvent as PointerEventReact, type ReactElement, type SVGProps } from 'react';
import { useT } from '../../editor/i18n.ts';
import { cotasDoRetangulo, foiClique, posicaoDoCorte } from './fachadaDesenho.ts';
import { contextoDaFachada, corteSobPonto, opcoesDoGesto, receitaMoverCorte, textoCotaCorte, type ContextoFachada, type Tradutor } from './fachadaGestoNucleo.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { semOcultas } from './familiaOcultar.ts';
import { useFamilia } from './familiaStore.ts';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { medidasParaGrade } from './frentesTela.ts';
import {
  ControleFrontal,
  VISUAL_VAZIO,
  chaveDaDicaFrontal,
  decidirCliqueFrontal,
  divisaoMovelNoPonto,
  ferramentaDoModo,
  type EfeitoFrontal,
  type EntradaFrontal,
  type TeclasFrontal,
  type VisualFrontal,
} from './frontalGesto.ts';
import {
  cotasDoChao,
  cortesDoFrontal,
  limitesDoFrontal,
  mmParaTela,
  partesDoFrontal,
  pecasDoFrontal,
  quadroDoFrontal,
  retanguloDaParteSelecionada,
  retanguloDoVao,
  retanguloEmTela,
  telaParaMm,
  toleranciaEmMm,
  vaoFolhaNoPonto,
  type PecaFrontal,
  type QuadroFrontal,
} from './frontalVista.ts';
import { gravarEspacoDaDivisao } from './pecaArrastoGravar.ts';
import { aplicarDecisaoSelecao } from './selecaoAplicar.ts';
import './familiaFrontal.css';

/*
 * VISTA FRONTAL 2D editável (E5). Desenha, em SVG, a caixa, o interior (prateleiras e divisórias, como referência) e a
 * fachada (linhas de corte, portas, gavetas), com cotas do chão, e entrega o ponteiro a `ControleFrontal` (puro). O que se
 * grava passa pelos mesmos caminhos do 3D (`executarPeca`, mesmas receitas), então o desfazer e a seleção são comuns às
 * duas vistas. O SVG usa pixels reais (sem viewBox): o ponto do mouse vira mm pelo quadro, sem matriz de tela.
 */

export interface FamiliaFrontalProps {
  familia: Familia;
  env: Record<string, unknown>;
  pecas: readonly PecaResolvida[];
  /** Mostra as portas e frentes de gaveta (o mesmo interruptor do 3D). */
  portas: boolean;
  /** Peças ocultas no editor (só visualização). */
  ocultas?: readonly string[];
}

const TOL_PX = 6;
const COR_OK = 'var(--ok)';
const COR_ERRO = 'var(--danger)';
const COR_CORTE = 'var(--warn)';

const r0 = (v: number): number => Math.round(v);

/** Ferramentas de conteúdo do Interior que também agem na vista frontal (clique em um espaço). */
export type ModoConteudoFrontal = 'gavetas' | 'gaveta_interna' | 'cabideiro' | 'ripado' | 'sapateira';

export function modoConteudoFrontal(modo: string): ModoConteudoFrontal | null {
  return modo === 'gavetas' || modo === 'gaveta_interna' || modo === 'cabideiro' || modo === 'ripado' || modo === 'sapateira' ? modo : null;
}

/** Texto de ajuda de cada ferramenta de conteúdo do Interior (as mesmas chaves da faixa, nos sete idiomas). */
function chaveDaDicaConteudo(modo: ModoConteudoFrontal): 'famf_rb_gavetas_dica' | 'famg_rb_interna_dica' | 'famf_rb_cabideiro_dica' | 'famf_rb_ripado_dica' | 'famf_rb_sapateira_dica' {
  switch (modo) {
    case 'gavetas': return 'famf_rb_gavetas_dica';
    case 'gaveta_interna': return 'famg_rb_interna_dica';
    case 'cabideiro': return 'famf_rb_cabideiro_dica';
    case 'ripado': return 'famf_rb_ripado_dica';
    default: return 'famf_rb_sapateira_dica';
  }
}

/**
 * Aplica a ferramenta de conteúdo do Interior no espaço `vaoId`, com a MESMA receita e opções da faixa usadas no 3D
 * (gavetas completas do vão ou frente do sistema de frentes, gaveta interna, cabideiro, ripado e sapateira). Um passo de
 * desfazer; devolve o motivo ou `null`.
 */
export function aplicarFerramentaConteudoFrontal(modo: ModoConteudoFrontal, vaoId: string, env: Record<string, unknown>): string | null {
  const s = useFamilia.getState();
  if (modo === 'gavetas') {
    if (temFrentesNaFamilia(s.familia())) {
      const dados = tipoDeFrenteDoModo('gavetas', { quantidade: s.qtdGavetas });
      const erro = executarPeca('Definir gavetas', (f) => {
        if (f.caixaria === undefined) return 'família sem caixaria';
        const motivo = definirTipoNoVao(f.caixaria, vaoId, 'esquerda', medidasParaGrade(env, f.parametros ?? []), dados);
        if (motivo !== null) return motivo;
        sincronizarCaixaria(f);
        return null;
      });
      if (erro === null) s.set({ vaoSel: vaoId });
      return erro;
    }
    const erro = executarPeca('Inserir gavetas no vão', (f) => preencherVao(f, vaoId, {
      tipo: 'gavetas',
      quantidade: s.qtdGavetas,
      montagem: s.montagemFrente,
    }));
    if (erro === null) s.set({ vaoSel: vaoId });
    return erro;
  }
  if (modo === 'gaveta_interna') {
    const erro = executarPeca('Inserir gaveta interna no vão', (f) => preencherVao(f, vaoId, {
      tipo: 'gavetas',
      quantidade: s.qtdGavetas,
      montagem: 'embutida',
      interna: { recuo: s.recuoGavetaInterna, frenteBaixa: s.frenteInternaBaixa },
    }));
    if (erro === null) s.set({ vaoSel: vaoId });
    return erro;
  }
  if (modo === 'cabideiro') {
    const erro = executarPeca('Inserir cabideiro no vão', (f) => preencherVao(f, vaoId, { tipo: 'cabideiro' }));
    if (erro === null) s.set({ vaoSel: vaoId });
    return erro;
  }
  if (modo === 'ripado') {
    const erro = executarPeca('Inserir ripado no vão', (f) => preencherVao(f, vaoId, {
      tipo: 'ripado',
      direcao: 'vertical',
      larguraRipa: 30,
      espacamento: 20,
    }));
    if (erro === null) s.set({ vaoSel: vaoId });
    return erro;
  }
  const erro = executarPeca('Inserir sapateira no vão', (f) => preencherVao(f, vaoId, { tipo: 'sapateira', quantidade: 3 }));
  if (erro === null) s.set({ vaoSel: vaoId });
  return erro;
}

/**
 * Arrasto direto de uma linha de corte da fachada na vista frontal, inclusive com a ferramenta Selecionar (o mesmo gesto
 * de "Dividir frente"): prévia ao vivo sem gravar, e ao soltar um único passo de desfazer com a receita compartilhada com
 * o 3D (`receitaMoverCorte`). Um clique sem arrastar não move nada (segue para a seleção).
 */
export class ControleCorteFrontal {
  private gesto: { corte: CorteDaFachada; ctx: ContextoFachada; tela: { x: number; y: number } } | null = null;

  get emGesto(): boolean {
    return this.gesto !== null;
  }

  /** Tenta pegar um corte sob o ponto. `null` quando não há corte ao alcance (o pointer segue para o selecionar). */
  descer(familia: Familia, env: Record<string, unknown>, p: { xMm: number; zMm: number }, x: number, y: number, tolMm: number): VisualFrontal | null {
    const ctx = contextoDaFachada(familia, env);
    if (ctx === null) return null;
    const corte = corteSobPonto(cortesDaFachada(ctx.cx, ctx.medidas), p, Math.max(3, tolMm));
    if (corte === null) return null;
    this.gesto = { corte, ctx, tela: { x, y } };
    return { ...VISUAL_VAZIO, cursor: 'grabbing' };
  }

  /** Guia e cota ao vivo do corte, com o snap da frente; não recalcula o móvel. */
  mover(p: { xMm: number; zMm: number }, tecIn: TeclasFrontal, tt: Tradutor): VisualFrontal {
    const g = this.gesto;
    if (g === null) return VISUAL_VAZIO;
    const tec = { altKey: tecIn.altKey === true, shiftKey: tecIn.shiftKey === true };
    const pos = posicaoDoCorte(g.corte.eixo, p, g.ctx.grade, opcoesDoGesto(tec, 'fachada_dividir'));
    return {
      ...VISUAL_VAZIO,
      guia: { eixo: g.corte.eixo, posMm: pos, existente: true },
      texto: textoCotaCorte(tt, g.corte.eixo, pos, g.ctx.grade, true),
      cursor: 'grabbing',
    };
  }

  /** Soltar: clique devolve `clique: true` sem efeito; arrasto devolve um passo de desfazer (ou `null` se parado). */
  soltar(p: { xMm: number; zMm: number }, x: number, y: number, tecIn: TeclasFrontal, tt: Tradutor): { visual: VisualFrontal; efeito: EfeitoFrontal | null; clique: boolean } {
    const g = this.gesto;
    this.gesto = null;
    if (g === null) return { visual: VISUAL_VAZIO, efeito: null, clique: false };
    if (foiClique(g.tela, { x, y })) return { visual: VISUAL_VAZIO, efeito: null, clique: true };
    const tec = { altKey: tecIn.altKey === true, shiftKey: tecIn.shiftKey === true };
    const pos = posicaoDoCorte(g.corte.eixo, p, g.ctx.grade, opcoesDoGesto(tec, 'fachada_dividir'));
    if (Math.abs(pos - g.corte.posMm) < 0.05) return { visual: VISUAL_VAZIO, efeito: null, clique: false };
    return {
      visual: VISUAL_VAZIO,
      efeito: { tipo: 'receita', rotulo: tt('famf_fach_acao_mover'), receita: receitaMoverCorte(g.corte.id, pos, g.ctx.medidas) },
      clique: false,
    };
  }

  cancelar(): VisualFrontal {
    this.gesto = null;
    return VISUAL_VAZIO;
  }
}

function CotaLinha({ x1, y1, x2, y2, texto }: { x1: number; y1: number; x2: number; y2: number; texto: string }): ReactElement {
  const vertical = Math.abs(x1 - x2) < 0.5;
  return (
    <g stroke="var(--fg-soft)" fill="var(--fg-soft)" strokeWidth={1} className="famv-cota">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <line x1={x1 - 4} y1={y1 - 4} x2={x1 + 4} y2={y1 + 4} />
      <line x1={x2 - 4} y1={y2 - 4} x2={x2 + 4} y2={y2 + 4} />
      <text x={(x1 + x2) / 2 + (vertical ? -8 : 0)} y={(y1 + y2) / 2 + (vertical ? 0 : -6)} textAnchor={vertical ? 'end' : 'middle'} stroke="none" fontSize={11}>{texto}</text>
    </g>
  );
}

function estiloDaPeca(p: PecaFrontal, camada: string, selecionada: boolean): { fill: string; fillOpacity: number; stroke: string; strokeWidth: number; dash?: string } {
  const sel = selecionada ? { stroke: 'var(--accent)', strokeWidth: 2.5 } : null;
  if (p.classe === 'fachada') {
    return { fill: 'var(--fam-porta)', fillOpacity: camada === 'fachada' ? 0.55 : 0.35, stroke: 'var(--accent)', strokeWidth: 1.2, ...sel };
  }
  if (p.classe === 'interior') {
    if (camada === 'interior') return { fill: 'var(--fam-corpo)', fillOpacity: 0.95, stroke: 'var(--line-strong)', strokeWidth: 1, ...sel };
    return { fill: 'var(--fam-corpo)', fillOpacity: 0.28, stroke: 'var(--fg-faint)', strokeWidth: 1, dash: '4 3', ...sel };
  }
  const fill = p.papel === 'fundo' ? 'var(--fam-fundo)' : p.papel === 'tampo' ? 'var(--fam-tampo)' : 'var(--fam-corpo)';
  return { fill, fillOpacity: p.papel === 'fundo' ? 0.7 : 1, stroke: 'var(--line-strong)', strokeWidth: 0.8, ...sel };
}

type PropsRetangulo = Omit<SVGProps<SVGRectElement>, 'x' | 'y' | 'width' | 'height' | 'r'> & { q: QuadroFrontal; r: RetanguloMm; 'data-id'?: string };

function Retangulo({ q, r, ...resto }: PropsRetangulo): ReactElement {
  const t = retanguloEmTela(q, r);
  return <rect x={t.x} y={t.y} width={Math.max(0.5, t.w)} height={Math.max(0.5, t.h)} {...resto} />;
}

export function FamiliaFrontal({ familia, env, pecas, portas, ocultas = [] }: FamiliaFrontalProps): ReactElement {
  const { t } = useT();
  const raiz = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 760, h: 440 });
  const [controle] = useState(() => new ControleFrontal());
  const [controleCorte] = useState(() => new ControleCorteFrontal());
  const [visual, setVisual] = useState<VisualFrontal>(VISUAL_VAZIO);
  const gestoConteudoRef = useRef<{ vaoId: string; tela: { x: number; y: number } } | null>(null);
  const hoverConteudoRef = useRef<string | null>(null);

  const modo = useFamilia((s) => s.modo3d);
  const camada = useFamilia((s) => s.camadaAtiva);
  const alvoSelecao = useFamilia((s) => s.alvoSelecao);
  const sel = useFamilia((s) => s.sel);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const parteSel = useFamilia((s) => s.parteSel);
  const folhasDesenho = useFamilia((s) => s.folhasDesenho);
  const correrDesenho = useFamilia((s) => s.correrDesenho);
  const ladoDesenho = useFamilia((s) => s.ladoDesenho);
  const sobreposicaoDesenho = useFamilia((s) => s.sobreposicaoDesenho);
  const folgaDesenho = useFamilia((s) => s.folgaDesenho);
  const gavetasDesenho = useFamilia((s) => s.gavetasDesenho);
  const eixoCorte = useFamilia((s) => s.eixoCorte);
  const partesDivisao = useFamilia((s) => s.partesDivisao);
  const recuoFrente = useFamilia((s) => s.recuoFrentePadrao);

  useEffect(() => {
    const el = raiz.current;
    if (el === null) return;
    const obs = new ResizeObserver((entradas) => {
      const e = entradas[0];
      if (e !== undefined) setDim({ w: Math.max(120, e.contentRect.width), h: Math.max(120, e.contentRect.height) });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const pecasF = useMemo(() => pecasDoFrontal(pecas), [pecas]);
  const pecasVisiveis = useMemo(
    () => semOcultas(portas ? pecasF : pecasF.filter((p) => p.classe !== 'fachada'), ocultas),
    [pecasF, portas, ocultas],
  );
  const vaos = useMemo(() => (familia.caixaria ? resolverVaosCaixaria(familia, env) : []), [familia, env]);
  const ctxF = useMemo(() => contextoDaFachada(familia, env), [familia, env]);
  const limites = useMemo(() => limitesDoFrontal(pecasF), [pecasF]);
  const q = useMemo(() => (limites === null ? null : quadroDoFrontal(limites, dim.w, dim.h)), [limites, dim]);
  const partes = useMemo(() => (ctxF === null ? [] : partesDoFrontal(ctxF.cx, ctxF.medidas)), [ctxF]);
  const cortes = useMemo(() => (ctxF === null ? { x: [], z: [] } : cortesDoFrontal(ctxF.cx, ctxF.medidas)), [ctxF]);
  const retParteSel = useMemo(() => (ctxF === null ? null : retanguloDaParteSelecionada(ctxF.cx, parteSel, ctxF.medidas)), [ctxF, parteSel]);
  const retVaoSel = useMemo(() => {
    const v = vaoSel === null ? undefined : vaos.find((x) => x.id === vaoSel);
    return v === undefined ? null : retanguloDoVao(v);
  }, [vaos, vaoSel]);
  const alturasChao = useMemo(() => cotasDoChao(pecasF, retParteSel), [pecasF, retParteSel]);

  const ferramenta = ferramentaDoModo(modo);
  const modoConteudo = modoConteudoFrontal(modo);

  const entrada = (): EntradaFrontal => ({
    familia, env, pecas, pecasF, vaos, modo, camada, alvoSelecao, vaoSel,
    porta: { folhasDesenho, correrDesenho, ladoDesenho, sobreposicaoDesenho, folgaDesenho, gavetasDesenho },
    eixoCorte, partesDivisao, recuoFrente,
    tolMm: q === null ? 5 : toleranciaEmMm(q, TOL_PX),
    tt: t,
  });

  const aplicar = (ef: EfeitoFrontal): void => {
    const st = useFamilia.getState();
    if (ef.tipo === 'receita') {
      const erro = executarPeca(ef.rotulo, ef.receita);
      const id = erro === null ? ef.parteCriada?.() : undefined;
      if (id !== undefined) st.set({ parteSel: id });
      return;
    }
    if (ef.tipo === 'mover') {
      const erro = gravarEspacoDaDivisao(ef.ctx, ef.espacoMm);
      if (erro !== null) return;
      st.selecionarPeca(ef.pecaId);
      const sinal = ef.deltaMm > 0 ? '+' : '';
      useAvisoDesfazer.getState().mostrar(t('famf_aviso_mover', { cota: `${sinal}${Math.round(ef.deltaMm * 10) / 10} mm` }), () => useFamilia.getState().desfazer());
      return;
    }
    aplicarDecisaoSelecao({ selecionarPeca: st.selecionarPeca, selecionarAninhado: st.selecionarAninhado, set: st.set }, ef.decisao, ef.peca, ef.somar, ef.vaoDoClique);
  };

  const ponto = (e: PointerEventReact<SVGSVGElement>): { x: number; y: number; p: { xMm: number; zMm: number } } | null => {
    if (q === null) return null;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return { x, y, p: telaParaMm(q, x, y) };
  };
  const teclas = (e: { altKey: boolean; shiftKey: boolean }): TeclasFrontal => ({ altKey: e.altKey, shiftKey: e.shiftKey });

  const aoDescer = (e: PointerEventReact<SVGSVGElement>): void => {
    const pt = ponto(e);
    if (pt === null || e.button !== 0) return;
    if (modoConteudo !== null) {
      const vao = vaoFolhaNoPonto(vaos, pt.p.xMm, pt.p.zMm);
      if (vao === null) { setVisual(VISUAL_VAZIO); return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      gestoConteudoRef.current = { vaoId: vao.id, tela: { x: pt.x, y: pt.y } };
      setVisual({ ...VISUAL_VAZIO, destaque: retanguloDoVao(vao), cursor: 'crosshair' });
      return;
    }
    if (ferramenta === 'selecionar' && ctxF !== null) {
      // Na camada Interior, uma prateleira/divisória sob o ponteiro continua com o arrasto de mover; fora dela, o corte
      // da frente (entre gavetas, por exemplo) é arrastável direto com o Selecionar (o 3D usa a mesma receita no Dividir frente).
      const temDivisaoMovel = camada === 'interior' && divisaoMovelNoPonto(entrada(), pt.p) !== null;
      if (!temDivisaoMovel) {
        const tol = q === null ? 5 : toleranciaEmMm(q, TOL_PX);
        const v = controleCorte.descer(familia, env, pt.p, pt.x, pt.y, tol);
        if (v !== null) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setVisual(v);
          return;
        }
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setVisual(controle.descer(entrada(), pt.p, pt.x, pt.y, teclas(e)));
  };
  const aoMover = (e: PointerEventReact<SVGSVGElement>): void => {
    const pt = ponto(e);
    if (pt === null) return;
    if (controleCorte.emGesto) {
      setVisual(controleCorte.mover(pt.p, teclas(e), t));
      return;
    }
    if (modoConteudo !== null) {
      const vao = vaoFolhaNoPonto(vaos, pt.p.xMm, pt.p.zMm);
      const id = vao?.id ?? null;
      if (id === hoverConteudoRef.current) return;
      hoverConteudoRef.current = id;
      setVisual(vao === null ? VISUAL_VAZIO : { ...VISUAL_VAZIO, destaque: retanguloDoVao(vao), cursor: 'crosshair' });
      return;
    }
    setVisual(controle.mover(entrada(), pt.p, pt.x, pt.y, teclas(e)));
  };
  const aoSoltar = (e: PointerEventReact<SVGSVGElement>): void => {
    const pt = ponto(e);
    if (pt === null) return;
    if (gestoConteudoRef.current !== null) {
      const g = gestoConteudoRef.current;
      gestoConteudoRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      setVisual(VISUAL_VAZIO);
      if (modoConteudo !== null && foiClique(g.tela, { x: pt.x, y: pt.y })) {
        aplicarFerramentaConteudoFrontal(modoConteudo, g.vaoId, env);
      }
      return;
    }
    if (controleCorte.emGesto) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      const r = controleCorte.soltar(pt.p, pt.x, pt.y, teclas(e), t);
      setVisual(r.visual);
      if (r.clique) {
        const ef = decidirCliqueFrontal(entrada(), pt.p, teclas(e));
        aplicar({ ...ef, somar: e.shiftKey });
      } else if (r.efeito !== null) {
        aplicar(r.efeito);
      }
      return;
    }
    if (!controle.emGesto) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const r = controle.soltar(entrada(), pt.p, pt.x, pt.y, teclas(e));
    setVisual(r.visual);
    if (r.efeito !== null) aplicar(r.efeito);
  };
  const aoCancelar = (): void => {
    gestoConteudoRef.current = null;
    hoverConteudoRef.current = null;
    setVisual(controleCorte.emGesto ? controleCorte.cancelar() : controle.cancelar());
  };
  const aoSair = (): void => {
    hoverConteudoRef.current = null;
    if (controleCorte.emGesto) setVisual(controleCorte.cancelar());
    else setVisual(controle.sair());
  };

  // Esc cancela o gesto; Delete (Dividir frente) apaga o corte sob o mouse. Captura no window, como o 3D.
  const entradaRef = useRef(entrada);
  const aplicarRef = useRef(aplicar);
  useEffect(() => {
    entradaRef.current = entrada;
    aplicarRef.current = aplicar;
  });
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && (controle.emGesto || controleCorte.emGesto || gestoConteudoRef.current !== null)) {
        e.stopImmediatePropagation();
        gestoConteudoRef.current = null;
        setVisual(controleCorte.emGesto ? controleCorte.cancelar() : controle.cancelar());
        return;
      }
      const alvo = e.target as HTMLElement | null;
      if (alvo !== null && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const ef = controle.apagarCorteSob(entradaRef.current());
        if (ef === null) return;
        e.preventDefault();
        aplicarRef.current(ef);
        setVisual(VISUAL_VAZIO);
      }
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => window.removeEventListener('keydown', aoTeclar, true);
  }, [controle, controleCorte]);

  // Trocar de ferramenta descarta a prévia.
  useEffect(() => {
    gestoConteudoRef.current = null;
    hoverConteudoRef.current = null;
    setVisual(controleCorte.cancelar());
    setVisual(controle.cancelar());
  }, [modo, controle, controleCorte]);

  if (q === null || limites === null) {
    return <div className="famv-root" ref={raiz}><p className="famv-vazio" role="alert">{t('famv_sem_pecas')}</p></div>;
  }

  const pos = (x: number, z: number): { x: number; y: number } => mmParaTela(q, x, z);
  const canto0 = pos(limites.x0, limites.z0);
  const canto1 = pos(limites.x1, limites.z1);
  const larguraMm = r0(limites.x1 - limites.x0);
  const alturaMm = r0(limites.z1 - limites.z0);
  const mostrarGrade = camada === 'fachada' || ferramenta === 'porta' || ferramenta === 'gaveta' || ferramenta === 'dividir';
  const g = ctxF?.grade ?? null;
  // Cotas do chão à direita, sem empilhar texto: pula a que ficaria a menos de 12 px da anterior.
  const cotasChao: Array<{ zMm: number; y: number }> = [];
  for (const z of [...alturasChao].sort((a, b) => b - a)) {
    const y = pos(0, z).y;
    const ultimo = cotasChao[cotasChao.length - 1];
    if (ultimo === undefined || ultimo.y - y >= 12) cotasChao.push({ zMm: z, y });
  }
  const frente = visual.fantasma;
  const cotasFantasma = frente !== null && g !== null ? cotasDoRetangulo(frente.ret, g) : null;
  const rotuloDaParte = (tipo: string, folhas: number, qtd: number): string =>
    tipo === 'porta' ? (folhas > 1 ? t('famv_rot_porta_folhas', { n: folhas }) : t('famv_rot_porta')) : tipo === 'gavetas' ? t('famv_rot_gavetas', { n: qtd }) : t('famv_rot_aberto');

  return (
    <div className="famv-root" ref={raiz}>
      <svg
        width={dim.w}
        height={dim.h}
        role="img"
        aria-label={t('famv_aria')}
        cursor={visual.cursor}
        onPointerDown={aoDescer}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoCancelar}
        onPointerLeave={aoSair}
      >
        <line x1={canto0.x - 30} y1={canto0.y} x2={canto1.x + 30} y2={canto0.y} stroke="var(--line-strong)" strokeWidth={1.5} />
        <g strokeLinejoin="round">
          {pecasVisiveis.map((p, i) => {
            const selecionada = p.id === sel || (p.deAninhado !== null && aninhadosSel.includes(p.deAninhado));
            const e = estiloDaPeca(p, camada, selecionada);
            const movendo = visual.movendo?.pecaId === p.id;
            return (
              <Retangulo key={`${p.id}-${i}`} q={q} r={p.ret} data-id={p.id} fill={e.fill} fillOpacity={movendo ? 0.18 : e.fillOpacity} stroke={e.stroke} strokeWidth={e.strokeWidth} strokeDasharray={e.dash} />
            );
          })}
        </g>
        {mostrarGrade && g !== null && (
          <g className="famv-grade" stroke="var(--fg-faint)" strokeWidth={0.7} opacity={0.7} pointerEvents="none">
            {g.xs.map((x) => <line key={`gx${x}`} x1={pos(x, 0).x} y1={canto0.y} x2={pos(x, 0).x} y2={canto1.y} />)}
            {g.zs.map((z) => <line key={`gz${z}`} x1={canto0.x} y1={pos(0, z).y} x2={canto1.x} y2={pos(0, z).y} />)}
          </g>
        )}
        <g className="famv-cortes" stroke={COR_CORTE} strokeWidth={1.4} strokeDasharray="6 3" pointerEvents="none">
          {cortes.x.map((x) => <line key={`cx${x}`} x1={pos(x, 0).x} y1={canto0.y} x2={pos(x, 0).x} y2={canto1.y} />)}
          {cortes.z.map((z) => <line key={`cz${z}`} x1={canto0.x} y1={pos(0, z).y} x2={canto1.x} y2={pos(0, z).y} />)}
        </g>
        {portas && (
          <g className="famv-partes" pointerEvents="none" fontSize={11} fill="var(--fg)" textAnchor="middle">
            {partes.map((pt) => {
              const r = pt.final ?? pt.celulas;
              const c = retanguloEmTela(q, r);
              return <text key={pt.id} x={c.x + c.w / 2} y={c.y + c.h / 2} dominantBaseline="middle" opacity={0.85}>{rotuloDaParte(pt.tipo, pt.folhas, pt.quantidade)}</text>;
            })}
          </g>
        )}
        {retVaoSel !== null && <Retangulo q={q} r={retVaoSel} fill="var(--accent)" fillOpacity={0.1} stroke="var(--accent)" strokeWidth={2} strokeDasharray="6 3" pointerEvents="none" />}
        {retParteSel !== null && <Retangulo q={q} r={retParteSel} fill="var(--accent)" fillOpacity={0.2} stroke="var(--accent)" strokeWidth={2} pointerEvents="none" />}
        {visual.destaque !== null && <Retangulo q={q} r={visual.destaque} fill={COR_OK} fillOpacity={0.12} stroke={COR_OK} strokeWidth={1.5} strokeDasharray="4 3" pointerEvents="none" />}
        {visual.insercao !== null && <Retangulo q={q} r={visual.insercao.ret} fill="var(--accent)" fillOpacity={0.45} stroke="var(--accent)" strokeWidth={1.5} pointerEvents="none" />}
        {visual.movendo !== null && (
          <g pointerEvents="none">
            <Retangulo q={q} r={visual.movendo.ret} fill="var(--accent)" fillOpacity={0.4} stroke="var(--accent)" strokeWidth={2} />
            {visual.movendo.encaixe !== null && (visual.movendo.encaixe.eixo === 'z'
              ? <line x1={canto0.x - 20} x2={canto1.x + 20} y1={pos(0, visual.movendo.encaixe.posMm).y} y2={pos(0, visual.movendo.encaixe.posMm).y} stroke={COR_OK} strokeWidth={1.5} />
              : <line y1={canto1.y - 20} y2={canto0.y + 20} x1={pos(visual.movendo.encaixe.posMm, 0).x} x2={pos(visual.movendo.encaixe.posMm, 0).x} stroke={COR_OK} strokeWidth={1.5} />)}
          </g>
        )}
        {visual.guia !== null && (visual.guia.eixo === 'z'
          ? <line x1={canto0.x - 20} x2={canto1.x + 20} y1={pos(0, visual.guia.posMm).y} y2={pos(0, visual.guia.posMm).y} stroke={COR_CORTE} strokeWidth={visual.guia.existente ? 3 : 2} pointerEvents="none" />
          : <line y1={canto1.y - 20} y2={canto0.y + 20} x1={pos(visual.guia.posMm, 0).x} x2={pos(visual.guia.posMm, 0).x} stroke={COR_CORTE} strokeWidth={visual.guia.existente ? 3 : 2} pointerEvents="none" />)}
        {frente !== null && (
          <g pointerEvents="none">
            <Retangulo q={q} r={frente.ret} fill={frente.valido ? COR_OK : COR_ERRO} fillOpacity={0.3} stroke={frente.valido ? COR_OK : COR_ERRO} strokeWidth={2} />
            {cotasFantasma !== null && (() => {
              const c = retanguloEmTela(q, frente.ret);
              return (
                <g fontSize={11} fill="var(--fg)" textAnchor="middle" stroke="none">
                  <text x={c.x + c.w / 2} y={c.y - 6}>{r0(cotasFantasma.larguraMm)}</text>
                  <text x={c.x + c.w + 6} y={c.y + c.h / 2} textAnchor="start" dominantBaseline="middle">{r0(cotasFantasma.alturaMm)}</text>
                  <text x={c.x - 6} y={c.y + c.h + 14} textAnchor="end">{r0(cotasFantasma.daEsquerdaMm)} | {r0(cotasFantasma.daBaseMm)}</text>
                </g>
              );
            })()}
          </g>
        )}
        <CotaLinha x1={canto0.x} y1={canto0.y + 28} x2={canto1.x} y2={canto0.y + 28} texto={t('famv_cota_l', { mm: larguraMm })} />
        <CotaLinha x1={canto0.x - 30} y1={canto0.y} x2={canto0.x - 30} y2={canto1.y} texto={t('famv_cota_a', { mm: alturaMm })} />
        <g className="famv-chao" fontSize={11} fill="var(--fg-soft)" stroke="var(--fg-soft)" strokeWidth={0.8} pointerEvents="none">
          {cotasChao.map((c) => (
            <g key={`ch${c.zMm}`}>
              <line x1={canto1.x + 6} y1={c.y} x2={canto1.x + 22} y2={c.y} />
              <text x={canto1.x + 26} y={c.y} stroke="none" dominantBaseline="middle">{r0(c.zMm)}</text>
            </g>
          ))}
        </g>
        <text x={10} y={dim.h - 8} fill="var(--fg-faint)" fontSize={11}>{t('famv_legenda')}</text>
      </svg>
      {visual.texto !== null && (
        <div className={`famv-badge${visual.invalido ? ' famv-badge-aviso' : ''}`} role="status" aria-live="polite">{visual.texto}</div>
      )}
      <div className="famv-dica">{t(modoConteudo !== null ? chaveDaDicaConteudo(modoConteudo) : chaveDaDicaFrontal(ferramenta, camada))}</div>
    </div>
  );
}
