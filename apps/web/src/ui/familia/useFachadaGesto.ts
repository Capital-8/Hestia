import {
  cortesDaFachada,
  desenharPortaNaFachada,
  dividirFachada,
  gradeDaCaixaria,
  moverCorteFachada,
  parteNaPosicao,
  removerCorteFachada,
  sincronizarCaixaria,
  type CorteDaFachada,
  type Familia,
  type RetanguloMm,
} from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { corteSobPonteiro, cotaDoCorte, cotasDoRetangulo, foiClique, pontoComSnap, posicaoDoCorte, retanguloDoArrasto, type GradeFachadaMm } from './fachadaDesenho.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { medidasParaGrade } from './frentesTela.ts';

/*
 * Gestos da fachada no 3D, nas ferramentas "Dividir frente" e "Desenhar porta". Tudo em mm no plano da frente.
 * - Desenhar porta: arrastar um retângulo (fantasma verde com cotas; vermelho se não vale); soltar cria os cortes que
 *   faltam e a porta, num passo de desfazer. Um clique sem arrastar põe a porta na parte da frente sob o clique.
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

const n1 = (v: number): number => Math.round(v * 10) / 10;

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
    const modo = (): 'fachada_porta' | 'fachada_dividir' | null => {
      const m = useFamilia.getState().modo3d;
      return m === 'fachada_porta' || m === 'fachada_dividir' ? m : null;
    };
    const contexto = (): { cx: NonNullable<Familia['caixaria']>; medidas: { L: number; A: number; esp: number }; grade: GradeFachadaMm } | null => {
      const f = familiaRef.current;
      const cx = f.caixaria;
      if (cx === undefined) return null;
      const m = medidasParaGrade(envRef.current, f.parametros ?? []);
      const g = gradeDaCaixaria(cx, m.L, m.A, m.P, m.esp);
      return { cx, medidas: { L: m.L, A: m.A, esp: m.esp }, grade: g };
    };
    const opcoesDoEvento = (e: { altKey: boolean; shiftKey: boolean }, m: 'fachada_porta' | 'fachada_dividir') =>
      ({ snap: !e.altKey, fino: m === 'fachada_porta' && e.shiftKey });
    const opcoesDaPorta = () => {
      const s = useFamilia.getState();
      return {
        folhas: s.folhasDesenho,
        abre: s.ladoDesenho,
        ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
        ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
      };
    };

    /** Retângulo (mm) que a porta vai ocupar para o gesto atual, e o motivo se não vale. */
    const retanguloDaPorta = (g: Gesto, fim: { xMm: number; zMm: number }, e: { altKey: boolean; shiftKey: boolean }): { ret: RetanguloMm; erro: string | null } | null => {
      const c = contexto();
      if (c === null) return null;
      const ret = retanguloDoArrasto(g.inicio, fim, c.grade, opcoesDoEvento(e, 'fachada_porta'));
      const copia = structuredClone(c.cx);
      const r = desenharPortaNaFachada(copia, ret, opcoesDaPorta(), c.medidas);
      return { ret, erro: r.erro };
    };

    const limparVisual = (): void => {
      const v = visualizadorRef.current;
      v?.definirFantasmaFachada(null);
      v?.definirGuiaFachada(null, null);
      v?.bloquearOrbita(false);
      canvas.style.cursor = '';
      setEstado(SEM_GESTO);
    };

    const textoRetangulo = (ret: RetanguloMm, grade: GradeFachadaMm): string => {
      const c = cotasDoRetangulo(ret, grade);
      return tt('famf_fach_cota_porta', { l: n1(c.larguraMm), a: n1(c.alturaMm), x: n1(c.daEsquerdaMm), z: n1(c.daBaseMm), d: n1(c.daDireitaMm), tp: n1(c.doTopoMm) });
    };

    const mostrarGuia = (eixo: 'x' | 'z', pos: number, grade: GradeFachadaMm, existente: boolean): void => {
      visualizadorRef.current?.definirGuiaFachada(eixo, pos);
      const c = cotaDoCorte(eixo, pos, grade);
      setEstado({
        texto: tt(eixo === 'z' ? 'famf_fach_cota_corte_z' : 'famf_fach_cota_corte_x', { pos: n1(c.posMm), a: n1(c.antesMm), b: n1(c.depoisMm) })
          + (existente ? ` · ${tt('famf_fach_arraste_mover')}` : ''),
        invalido: false,
      });
    };

    const corteSob = (cortes: readonly CorteDaFachada[], p: { xMm: number; zMm: number }): CorteDaFachada | null => {
      const cx = corteSobPonteiro(cortes.filter((c) => c.eixo === 'x'), p.xMm);
      const cz = corteSobPonteiro(cortes.filter((c) => c.eixo === 'z'), p.zMm);
      if (cx !== null && cz !== null) return Math.abs(cx.posMm - p.xMm) <= Math.abs(cz.posMm - p.zMm) ? cx : cz;
      return cx ?? cz;
    };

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
      if (m === 'fachada_porta') {
        const sn = pontoComSnap(p, c.grade, opcoesDoEvento(e, m));
        gesto = { tipo: 'porta', ...base, inicio: { xMm: sn.xMm, zMm: sn.zMm } };
        return;
      }
      const sob = corteSob(cortesDaFachada(c.cx, c.medidas), p);
      if (sob !== null) {
        gesto = { tipo: 'mover', ...base, inicio: p, corte: sob, eixo: sob.eixo };
        canvas.style.cursor = 'grabbing';
      } else {
        const eixo = useFamilia.getState().eixoCorte === 'z' ? (e.shiftKey ? 'x' : 'z') : (e.shiftKey ? 'z' : 'x');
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
      if (m === 'fachada_porta') {
        if (gesto !== null) {
          const r = retanguloDaPorta(gesto, p, e);
          if (r === null) return;
          const pequeno = foiClique(gesto.tela, { x: e.clientX, y: e.clientY });
          if (pequeno) {
            const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
            v.definirFantasmaFachada(parte?.retangulo ?? null, parte !== null);
            setEstado({ texto: tt('famf_fach_clique_parte'), invalido: false });
            return;
          }
          v.definirFantasmaFachada(r.ret, r.erro === null);
          setEstado({ texto: r.erro ?? textoRetangulo(r.ret, c.grade), invalido: r.erro !== null });
        } else {
          const parte = parteNaPosicao(c.cx, p.xMm, p.zMm, c.medidas);
          v.definirFantasmaFachada(parte?.retangulo ?? null, true);
          setEstado({ texto: tt('famf_fach_dica_porta'), invalido: false });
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
      const eixo = useFamilia.getState().eixoCorte === 'z' ? (e.shiftKey ? 'x' : 'z') : (e.shiftKey ? 'z' : 'x');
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
        const erro = executarPeca(tt('famf_fach_acao_porta'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const r = desenharPortaNaFachada(f.caixaria, retFinal, opcoesDaPorta(), c.medidas);
          if (r.erro !== null) return r.erro;
          id = r.id;
          sincronizarCaixaria(f);
          return null;
        });
        if (erro === null && id !== undefined) useFamilia.getState().set({ parteSel: id });
        return;
      }
      const eixo = g.eixo!;
      const pos = posicaoDoCorte(eixo, p, c.grade, opcoesDoEvento(e, m));
      if (g.tipo === 'mover' && g.corte !== undefined) {
        const corte = g.corte;
        if (Math.abs(pos - corte.posMm) < 0.05) return;
        executarPeca(tt('famf_fach_acao_mover'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const erro = moverCorteFachada(f.caixaria, corte.id, pos, c.medidas);
          if (erro === null) sincronizarCaixaria(f);
          return erro;
        });
        return;
      }
      executarPeca(tt('famf_fach_acao_dividir'), (f) => {
        if (f.caixaria === undefined) return 'família sem caixaria';
        const r = dividirFachada(f.caixaria, eixo, pos, c.medidas);
        if (r.erro === null) sincronizarCaixaria(f);
        return r.erro;
      });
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
        executarPeca(tt('famf_fach_acao_remover_corte'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const erro = removerCorteFachada(f.caixaria, corte.id, c.medidas);
          if (erro === null) sincronizarCaixaria(f);
          return erro;
        });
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
    if (modo3d === 'fachada_porta' || modo3d === 'fachada_dividir') return;
    visualizadorRef.current?.definirFantasmaFachada(null);
    visualizadorRef.current?.definirGuiaFachada(null, null);
    setEstado(SEM_GESTO);
  }, [modo3d, visualizadorRef]);

  return estado;
}
