import {
  cortesDaFachada,
  parteNaPosicao,
  type CorteDaFachada,
  type Familia,
  type RetanguloMm,
} from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { foiClique, pontoComSnap, posicaoDoCorte, retanguloDoArrasto, type GradeFachadaMm } from './fachadaDesenho.ts';
import {
  contextoDaFachada,
  corteSobPonto,
  ehModoDeDesenho,
  eixoDoCorteNovo,
  opcoesDaGaveta,
  opcoesDaPorta,
  opcoesDoGesto,
  receitaCriarCorte,
  receitaDesenharGavetas,
  receitaDesenharPorta,
  receitaMoverCorte,
  receitaRemoverCorte,
  retanguloDaGavetaNoGesto,
  retanguloDaPortaNoGesto,
  textoCotaCorte,
  textoCotaGavetas,
  textoCotaPorta,
  type ContextoFachada,
} from './fachadaGestoNucleo.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Gestos da fachada no 3D, nas ferramentas "Dividir frente", "Desenhar porta" e "Desenhar gaveta(s)". Tudo em mm no plano da frente.
 * - Desenhar porta: arrastar um retângulo (fantasma verde com cotas; vermelho se não vale); soltar cria os cortes que
 *   faltam e a porta, num passo de desfazer. Um clique sem arrastar põe a porta na parte da frente sob o clique.
 * - Desenhar gaveta(s): o mesmo arraste; o retângulo vira N gavetas empilhadas, cada uma com caixa e corrediça.
 * - Dividir frente: a guia segue o mouse com snap; clicar cria o corte (horizontal ou vertical; Shift inverte); arrastar
 *   um corte existente (de qualquer eixo) o move; Delete apaga o corte sob o mouse. Alt desliga o snap; Shift (no
 *   desenho) usa 1 mm. Esc cancela o gesto. A órbita fica travada só durante o gesto; botão direito move a câmera.
 */

type Chave = keyof Dict;

interface Gesto {
  tipo: 'porta' | 'criar' | 'mover';
  pid: number;
  inicio: { xMm: number; zMm: number };
  tela: { x: number; y: number };
  corte?: CorteDaFachada;
  eixo?: 'x' | 'z';
}

export interface EstadoGesto {
  /** Texto da cota ao vivo (ou `null`). */
  texto: string | null;
  /** O gesto atual não vale (fantasma vermelho): o texto é o motivo. */
  invalido: boolean;
}

const SEM_GESTO: EstadoGesto = { texto: null, invalido: false };

export function useFachadaGesto(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  familia: Familia,
  env: Record<string, unknown>,
): EstadoGesto {
  const { t } = useT();
  const tRef = useRef(t);
  const familiaRef = useRef(familia);
  const envRef = useRef(env);
  const [estado, setEstado] = useState<EstadoGesto>(SEM_GESTO);
  useEffect(() => { tRef.current = t; familiaRef.current = familia; envRef.current = env; }, [t, familia, env]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || canvas === undefined) return;
    let gesto: Gesto | null = null;
    let ultimoCorteSob: CorteDaFachada | null = null;

    const tt = (k: Chave, a?: Record<string, string | number>): string => tRef.current(k, a);
    const modo = (): 'fachada_porta' | 'fachada_gaveta' | 'fachada_dividir' | null => {
      const m = useFamilia.getState().modo3d;
      return m === 'fachada_porta' || m === 'fachada_gaveta' || m === 'fachada_dividir' ? m : null;
    };
    const contexto = (): ContextoFachada | null => contextoDaFachada(familiaRef.current, envRef.current);
    const opcoesDoEvento = opcoesDoGesto;
    const opcoesDaPortaAtual = () => opcoesDaPorta(useFamilia.getState());
    const opcoesDaGavetaAtual = () => opcoesDaGaveta(useFamilia.getState());

    /** Retângulo (mm) que a porta (ou as gavetas) vai ocupar para o gesto atual, e o motivo se não vale. */
    const retanguloDaPorta = (g: Gesto, fim: { xMm: number; zMm: number }, e: { altKey: boolean; shiftKey: boolean }, m: 'fachada_porta' | 'fachada_gaveta'): { ret: RetanguloMm; erro: string | null } | null => {
      const c = contexto();
      if (c === null) return null;
      return m === 'fachada_gaveta'
        ? retanguloDaGavetaNoGesto(c, g.inicio, fim, e, opcoesDaGavetaAtual())
        : retanguloDaPortaNoGesto(c, g.inicio, fim, e, opcoesDaPortaAtual());
    };

    const limparVisual = (): void => {
      const v = visualizadorRef.current;
      v?.definirFantasmaFachada(null);
      v?.definirGuiaFachada(null, null);
      v?.bloquearOrbita(false);
      canvas.style.cursor = '';
      setEstado(SEM_GESTO);
    };

    const textoRetangulo = (ret: RetanguloMm, grade: GradeFachadaMm, m: 'fachada_porta' | 'fachada_gaveta'): string =>
      m === 'fachada_gaveta' ? textoCotaGavetas(tt, ret, grade, opcoesDaGavetaAtual().quantidade ?? 1) : textoCotaPorta(tt, ret, grade);

    const mostrarGuia = (eixo: 'x' | 'z', pos: number, grade: GradeFachadaMm, existente: boolean): void => {
      visualizadorRef.current?.definirGuiaFachada(eixo, pos);
      setEstado({ texto: textoCotaCorte(tt, eixo, pos, grade, existente), invalido: false });
    };

    const corteSob = (cortes: readonly CorteDaFachada[], p: { xMm: number; zMm: number }): CorteDaFachada | null => corteSobPonto(cortes, p);

    const aoDescer = (e: PointerEvent): void => {
      const m = modo();
      const v = visualizadorRef.current;
      if (m === null || v === null || v === undefined || e.button !== 0) return;
      const p = v.pontoNaFachada(e.clientX, e.clientY);
      const c = contexto();
      if (p === null || c === null) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      v.bloquearOrbita(true);
      const base = { pid: e.pointerId, tela: { x: e.clientX, y: e.clientY } };
      if (ehModoDeDesenho(m)) {
        const sn = pontoComSnap(p, c.grade, opcoesDoEvento(e, m));
        gesto = { tipo: 'porta', ...base, inicio: { xMm: sn.xMm, zMm: sn.zMm } };
        return;
      }
      const sob = corteSob(cortesDaFachada(c.cx, c.medidas), p);
      if (sob !== null) {
        gesto = { tipo: 'mover', ...base, inicio: p, corte: sob, eixo: sob.eixo };
        canvas.style.cursor = 'grabbing';
      } else {
        const eixo = eixoDoCorteNovo(useFamilia.getState().eixoCorte, e.shiftKey);
        gesto = { tipo: 'criar', ...base, inicio: p, eixo };
      }
      aoMover(e);
    };

    const aoMover = (e: PointerEvent): void => {
      const m = modo();
      const v = visualizadorRef.current;
      if (m === null || v === null || v === undefined) return;
      const c = contexto();
      if (c === null) return;
      const p = v.pontoNaFachada(e.clientX, e.clientY);
      if (p === null) return;
      if (ehModoDeDesenho(m)) {
        if (gesto !== null) {
          const r = retanguloDaPorta(gesto, p, e, m);
          if (r === null) return;
          const pequeno = foiClique(gesto.tela, { x: e.clientX, y: e.clientY });
          if (pequeno) {
            const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
            v.definirFantasmaFachada(parte?.retangulo ?? null, parte !== null);
            setEstado({ texto: tt(m === 'fachada_gaveta' ? 'famg_clique_parte' : 'famf_fach_clique_parte'), invalido: false });
            return;
          }
          v.definirFantasmaFachada(r.ret, r.erro === null);
          setEstado({ texto: r.erro ?? textoRetangulo(r.ret, c.grade, m), invalido: r.erro !== null });
        } else {
          const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
          v.definirFantasmaFachada(parte?.retangulo ?? null, true);
          setEstado({ texto: tt(m === 'fachada_gaveta' ? 'famg_dica_desenhar' : 'famf_fach_dica_porta'), invalido: false });
        }
        return;
      }
      // Dividir frente.
      if (gesto !== null && gesto.eixo !== undefined) {
        const eixo = gesto.eixo;
        mostrarGuia(eixo, posicaoDoCorte(eixo, p, c.grade, opcoesDoEvento(e, m)), c.grade, gesto.tipo === 'mover');
        return;
      }
      const sob = corteSob(cortesDaFachada(c.cx, c.medidas), p);
      ultimoCorteSob = sob;
      canvas.style.cursor = sob !== null ? 'grab' : 'crosshair';
      if (sob !== null) {
        mostrarGuia(sob.eixo, sob.posMm, c.grade, true);
        return;
      }
      const eixo = eixoDoCorteNovo(useFamilia.getState().eixoCorte, e.shiftKey);
      mostrarGuia(eixo, posicaoDoCorte(eixo, p, c.grade, opcoesDoEvento(e, m)), c.grade, false);
    };

    const aoSoltar = (e: PointerEvent): void => {
      const g = gesto;
      const m = modo();
      const v = visualizadorRef.current;
      if (g === null || m === null || v === null || v === undefined) return;
      gesto = null;
      e.stopImmediatePropagation();
      if (canvas.hasPointerCapture(g.pid)) canvas.releasePointerCapture(g.pid);
      const c = contexto();
      const p = v.pontoNaFachada(e.clientX, e.clientY);
      limparVisual();
      if (c === null || p === null) return;
      if (g.tipo === 'porta') {
        let ret: RetanguloMm | null;
        if (foiClique(g.tela, { x: e.clientX, y: e.clientY })) ret = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas)?.retangulo ?? null;
        else ret = retanguloDoArrasto(g.inicio, p, c.grade, opcoesDoEvento(e, m));
        if (ret === null) return;
        const retFinal = ret;
        let id: string | undefined;
        const capturar = (novo: string): void => { id = novo; };
        const erro = m === 'fachada_gaveta'
          ? executarPeca(tt('famg_acao_gavetas'), receitaDesenharGavetas(retFinal, opcoesDaGavetaAtual(), c.medidas, capturar))
          : executarPeca(tt('famf_fach_acao_porta'), receitaDesenharPorta(retFinal, opcoesDaPortaAtual(), c.medidas, capturar));
        if (erro === null && id !== undefined) useFamilia.getState().set({ parteSel: id });
        return;
      }
      const eixo = g.eixo!;
      const pos = posicaoDoCorte(eixo, p, c.grade, opcoesDoEvento(e, m));
      if (g.tipo === 'mover' && g.corte !== undefined) {
        const corte = g.corte;
        if (Math.abs(pos - corte.posMm) < 0.05) return;
        executarPeca(tt('famf_fach_acao_mover'), receitaMoverCorte(corte.id, pos, c.medidas));
        return;
      }
      executarPeca(tt('famf_fach_acao_dividir'), receitaCriarCorte(eixo, pos, c.medidas));
    };

    const aoCancelar = (): void => {
      gesto = null;
      limparVisual();
    };

    const aoSair = (): void => {
      if (gesto === null && modo() !== null) {
        visualizadorRef.current?.definirFantasmaFachada(null);
        visualizadorRef.current?.definirGuiaFachada(null, null);
        setEstado(SEM_GESTO);
      }
    };

    const aoTeclar = (e: KeyboardEvent): void => {
      const m = modo();
      if (m === null) return;
      if (e.key === 'Escape' && gesto !== null) {
        e.stopImmediatePropagation();
        if (canvas.hasPointerCapture(gesto.pid)) canvas.releasePointerCapture(gesto.pid);
        aoCancelar();
        return;
      }
      const alvo = e.target as HTMLElement | null;
      if (alvo !== null && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
      if (m === 'fachada_dividir' && (e.key === 'Delete' || e.key === 'Backspace') && ultimoCorteSob !== null && gesto === null) {
        const corte = ultimoCorteSob;
        const c = contexto();
        if (c === null) return;
        e.preventDefault();
        ultimoCorteSob = null;
        executarPeca(tt('famf_fach_acao_remover_corte'), receitaRemoverCorte(corte.id, c.medidas));
        visualizadorRef.current?.definirGuiaFachada(null, null);
        setEstado(SEM_GESTO);
      }
    };

    canvas.addEventListener('pointerdown', aoDescer, true);
    canvas.addEventListener('pointermove', aoMover);
    canvas.addEventListener('pointerup', aoSoltar, true);
    canvas.addEventListener('pointercancel', aoCancelar);
    canvas.addEventListener('pointerleave', aoSair);
    window.addEventListener('keydown', aoTeclar, true);
    return () => {
      canvas.removeEventListener('pointerdown', aoDescer, true);
      canvas.removeEventListener('pointermove', aoMover);
      canvas.removeEventListener('pointerup', aoSoltar, true);
      canvas.removeEventListener('pointercancel', aoCancelar);
      canvas.removeEventListener('pointerleave', aoSair);
      window.removeEventListener('keydown', aoTeclar, true);
    };
  }, [visualizadorRef, canvasRef]);

  // Trocar de ferramenta limpa o que sobrou na tela.
  const modo3d = useFamilia((s) => s.modo3d);
  useEffect(() => {
    if (modo3d === 'fachada_porta' || modo3d === 'fachada_gaveta' || modo3d === 'fachada_dividir') return;
    visualizadorRef.current?.definirFantasmaFachada(null);
    visualizadorRef.current?.definirGuiaFachada(null, null);
    setEstado(SEM_GESTO);
  }, [modo3d, visualizadorRef]);

  return estado;
}
