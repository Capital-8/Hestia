import { useEffect, useReducer, useRef, useState, type ReactElement, type RefObject } from 'react';
import { MoveTool, SelectTool, type Contorno } from '@hestia/tools';
import { formatQuantity, isComponent, unitsOf } from '@hestia/model';
import type { ModelScene } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { usePanes } from '../../editor/paneStore.ts';
import type { PaneId } from '../../editor/panes.ts';
import { definirModoSelecao, useModoGizmo } from '../../editor/modoGizmo.ts';
import { useUi } from '../../editor/state.ts';
import { encerrarArrastoDaPeca, useArrastoDaPeca } from '../viewport/distanciaDoArrasto.ts';
import { AnelGiro } from './AnelGiro.tsx';
import { Ancoras, marcasDoGesto } from './Ancoras.tsx';
import { BarraSelecao, type Caixa } from './BarraSelecao.tsx';
import { contornosDe, resumoDaSelecao } from './dadosSelecao.ts';
import { conteudoNaTela } from './conteudoNaTela.ts';
import { caminho, Fantasma } from './fantasma.tsx';
import { Medidas } from './Medidas.tsx';
import { Subir } from './Subir.tsx';
import { criarProjetor, type Projetor, type Pt } from './projecao.ts';
import { Tamanho } from './Tamanho.tsx';
import './selecao.css';

/** Retângulo na tela que envolve os prismas. */
export function caixaNaTela(projetor: Projetor, contornos: readonly Contorno[]): Caixa | null {
  const c: Caixa = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const k of contornos) {
    for (const q of k.ring) {
      for (const z of projetor.em3d ? [k.z0, k.z1] : [k.z0]) {
        const s = projetor.tela(q, z);
        if (!s) continue;
        c.x0 = Math.min(c.x0, s.x);
        c.y0 = Math.min(c.y0, s.y);
        c.x1 = Math.max(c.x1, s.x);
        c.y1 = Math.max(c.y1, s.y);
      }
    }
  }
  return Number.isFinite(c.x0) ? c : null;
}

/** Na 3D as saídas de tubo ficam junto da peça: a barra e as medidas guardam distância. */
const folgar = (c: Caixa, f: number): Caixa => ({ x0: c.x0 - f, y0: c.y0 - f, x1: c.x1 + f, y1: c.y1 + f });

/** Tudo o que muda o desenho desta camada; só quando muda ela é refeita. */
function assinatura(model: ModelScene, host: HTMLElement, ponteiro: Pt | null, apertado: boolean): string {
  const ui = useUi.getState();
  const tool = editor.activeTool;
  if (ui.selection.length === 0 && !(tool instanceof MoveTool)) return '';
  const camera = model.orbit.camera;
  const gesto = tool instanceof MoveTool ? JSON.stringify(tool.gesto()) : '';
  const a = useArrastoDaPeca.getState();
  return [
    ui.view, ui.tool, ui.selection.join(), editor.store.version, useModoGizmo.getState().modo, ui.typed,
    ui.view === '3d' ? `${camera.matrixWorld.elements.join()}|${camera.projectionMatrix.elements[0]}|${camera.projectionMatrix.elements[5]}` : JSON.stringify(editor.viewport()),
    host.clientWidth, host.clientHeight, gesto, tool instanceof MoveTool ? `${ponteiro?.x},${ponteiro?.y}` : '',
    apertado, a.digitado, a.delta?.x, a.delta?.y,
  ].join(';');
}

/**
 * Camada da seleção sobre a vista (planta e 3D): barrinha, medidas até os vizinhos, pontos de ancoragem, anel de giro,
 * medidas de tamanho e o lugar antigo durante o arrasto. Não recebe o ponteiro, fora os próprios controles.
 */
export function SelecaoOverlay({ host, model, paneId }: { host: RefObject<HTMLDivElement | null>; model: ModelScene; paneId?: PaneId }): ReactElement | null {
  const { t, lang } = useT();
  const ativa = usePanes((s) => paneId === undefined || s.layout.activeId === paneId);
  const [, refazer] = useReducer((n: number) => n + 1, 0);
  const ponteiro = useRef<Pt | null>(null);
  const apertado = useRef<{ de: Pt; andou: boolean } | null>(null);
  const ultima = useRef('');
  // Arrasto de alça ou do anel: a barra sai da frente.
  const [puxando, setPuxando] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el || !ativa) return;
    const local = (e: PointerEvent): Pt => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    // Captura: a âncora sob o cursor é informada antes de a vista entregar o movimento ou o clique à ferramenta.
    const apontar = (e: PointerEvent): void => {
      const s = local(e);
      ponteiro.current = s;
      const a = apertado.current;
      if (a && !a.andou && Math.hypot(s.x - a.de.x, s.y - a.de.y) > 4) a.andou = true;
      const tool = editor.activeTool;
      if (!(tool instanceof MoveTool)) return;
      const projetor = criarProjetor(useUi.getState().view, el, model);
      tool.definirAncoraSob(projetor ? (marcasDoGesto(projetor, tool, s).sob?.a ?? null) : null);
    };
    const descer = (e: PointerEvent): void => {
      if ((e.target as HTMLElement).closest('.sel-camada')) return;
      apertado.current = e.button === 0 ? { de: local(e), andou: false } : null;
      apontar(e);
    };
    const soltar = (): void => {
      apertado.current = null;
      encerrarArrastoDaPeca();
    };
    // Número digitado durante o arrasto na 3D fixa a distância.
    const tecla = (e: KeyboardEvent): void => {
      const a = useArrastoDaPeca.getState();
      if (!a.originais) return;
      const digitado = /^[0-9.,]$/.test(e.key) ? a.digitado + e.key : e.key === 'Backspace' ? a.digitado.slice(0, -1) : e.key === 'Enter' ? a.digitado : null;
      if (digitado === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      useArrastoDaPeca.setState({ digitado });
      a.reaplicar?.();
    };
    el.addEventListener('pointermove', apontar, true);
    el.addEventListener('pointerdown', descer, true);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('keydown', tecla, true);
    let quadro = 0;
    const olhar = (): void => {
      const agora = assinatura(model, el, ponteiro.current, apertado.current?.andou === true);
      if (agora !== ultima.current) {
        ultima.current = agora;
        refazer();
      }
      quadro = requestAnimationFrame(olhar);
    };
    quadro = requestAnimationFrame(olhar);
    return () => {
      cancelAnimationFrame(quadro);
      el.removeEventListener('pointermove', apontar, true);
      el.removeEventListener('pointerdown', descer, true);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('keydown', tecla, true);
    };
  }, [host, model, ativa]);

  // Outra seleção volta ao começo: sem alças nem anel herdados.
  const chave = useUi((s) => s.selection.join());
  useEffect(() => {
    // O pedido de número da ferramenta acompanha a seleção (sem texto da peça anterior).
    editor.bump();
    const { id, modo } = useModoGizmo.getState();
    if (modo !== 'mover' && id !== chave) definirModoSelecao('mover', null);
  }, [chave]);

  const el = host.current;
  const ui = useUi.getState();
  if (!el || !ativa || (ui.view !== '3d' && ui.view !== 'plan') || ui.pastePreview) return null;
  const projetor = criarProjetor(ui.view, el, model);
  if (!projetor) return null;
  const tool = editor.activeTool;
  const projeto = editor.project;
  if (tool instanceof MoveTool) {
    // Peça sozinha, antes do ponto base: a seta vertical ajusta a elevação.
    const [so, outra] = ui.selection;
    const sobe = so && !outra && tool.id === 'move' && !tool.gesto().base && isComponent(projeto.elements[so]) ? contornosDe(projeto, [so])[0] : undefined;
    return (
      <div className="sel-camada">
        <Ancoras projetor={projetor} tool={tool} ponteiro={ponteiro.current} />
        {projetor.em3d && sobe && <Subir projetor={projetor} id={sobe.id} contorno={sobe} />}
      </div>
    );
  }
  if (tool.id !== 'select' || ui.selection.length === 0 || editor.perimetro.ativo) return null;
  const resumo = resumoDaSelecao(projeto, ui.selection);
  if (resumo.ids.length === 0) return null;
  const contornos = contornosDe(projeto, resumo.ids);

  // Arrasto na 3D: lugar antigo apagado e a distância percorrida (digitável).
  const arrasto = useArrastoDaPeca.getState();
  if (arrasto.originais && arrasto.delta && apertado.current?.andou) {
    const k = arrasto.originais[0];
    const meio = k && { x: k.ring.reduce((s, q) => s + q.x, 0) / k.ring.length, y: k.ring.reduce((s, q) => s + q.y, 0) / k.ring.length };
    const agora = contornos[0];
    const novo = agora && { x: agora.ring.reduce((s, q) => s + q.x, 0) / agora.ring.length, y: agora.ring.reduce((s, q) => s + q.y, 0) / agora.ring.length };
    const de = meio && projetor.tela(meio, k.z0);
    const ate = novo && projetor.tela(novo, agora.z0);
    const andado = meio && novo ? Math.hypot(novo.x - meio.x, novo.y - meio.y) : 0;
    return (
      <div className="sel-camada">
        <svg className="sel-svg">
          <Fantasma projetor={projetor} contornos={arrasto.originais} classe="sel-antigo" />
          {de && ate && <path className="sel-guia" d={caminho([de, ate], false)} />}
        </svg>
        {de && ate && (
          <span className="sel-valor sel-valor--fixo" style={{ left: (de.x + ate.x) / 2, top: (de.y + ate.y) / 2 }} title={t('ui_sel_distancia')}>
            {arrasto.digitado || formatQuantity(unitsOf(projeto), 'length', andado, { lang })}
          </span>
        )}
      </div>
    );
  }
  // Arrasto na planta: o desenho ainda está no lugar antigo; ele é apagado enquanto o destino aparece.
  if (tool instanceof SelectTool && tool.emArrasto()) {
    return (
      <div className="sel-camada">
        <svg className="sel-svg">
          <Fantasma projetor={projetor} contornos={contornos} classe="sel-velado" />
        </svg>
      </div>
    );
  }
  if (apertado.current?.andou) return null;

  const modo = useModoGizmo.getState().modo;
  const caixa = caixaNaTela(projetor, contornos);
  const unico = ui.selection.length === 1 && isComponent(projeto.elements[ui.selection[0]!]) ? ui.selection[0]! : null;
  const naTela = caixa && caixa.x1 > 0 && caixa.y1 > 0 && caixa.x0 < el.clientWidth && caixa.y0 < el.clientHeight;
  return (
    <div className="sel-camada">
      {unico && modo === 'mover' && caixa && <Medidas projetor={projetor} id={unico} peca={folgar(caixa, projetor.em3d ? 34 : 6)} />}
      {modo === 'girar' && resumo.girar && <AnelGiro projetor={projetor} contornos={contornos} host={el} aoGesto={setPuxando} />}
      {modo === 'redimensionar' && resumo.tamanho && contornos[0] && <Tamanho projetor={projetor} alvo={resumo.tamanho} contorno={contornos[0]} host={el} lang={lang} aoGesto={setPuxando} />}
      {naTela && !puxando && <BarraSelecao peca={projetor.em3d ? folgar(caixa, 34) : caixa} tela={{ w: el.clientWidth, h: el.clientHeight }} resumo={resumo} modo={modo} conteudo={projetor.em3d ? [] : conteudoNaTela(projetor, projeto, ui.levelId, resumo.ids, { w: el.clientWidth, h: el.clientHeight })} />}
    </div>
  );
}
