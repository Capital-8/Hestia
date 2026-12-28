import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactElement, type RefObject } from 'react';
import { FACES_DA_CAIXA, centroDaFace, eixosDaCaixa, formatQuantity, type CaixaCorte, type Id } from '@hestia/model';
import type { ModelScene } from '@hestia/render';
import { useProject } from '../editor/controller.ts';
import { ajustarCaixaASelecao, arrastarCaixa, caixaEmUso, soltarCaixa, useCaixaCorte } from '../editor/caixaCorte3d.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { view3dViewIdAtivo } from '../editor/vista3dSalva.ts';
import { arestasNaTela, giroDoArrasto, moverCaixa, pontaNaTela, deslocamentoDaFace, type PontoTela } from './caixaCorteTela.ts';
import { useUnits } from './useUnits.ts';

const COR = 'var(--accent, #3a6ea5)';
const HALO = 'var(--sheet, #fff)';
/** Seta fina de dois sentidos e pontas abertas (~26 px), na direção +x. */
const SETA = 'M-13 0 L13 0 M8 -5 L13 0 L8 5 M-8 -5 L-13 0 L-8 5';
/** Cruz de mover, pontas abertas. */
const CRUZ = 'M-11 0 L11 0 M0 -11 L0 11 M7 -3.5 L11 0 L7 3.5 M-7 -3.5 L-11 0 L-7 3.5 M-3.5 7 L0 11 L3.5 7 M-3.5 -7 L0 -11 L3.5 -7';
const GIRO = 'M6.5 -2.5 A7 7 0 1 0 6.5 2.5 M3 -4 L6.8 -2.2 L8.4 -6';
/** Raio da área de clique das alças (px). */
const ALVO = 16;
/** Afastamento (px) da alça de mover para não cobrir a do topo. */
const DESVIO_MOVER = 36;

type Alvo = number | 'mover' | 'giro';

/** Símbolo de linha com contorno claro por baixo, para aparecer sobre qualquer fundo. */
function Simbolo({ d, destaque, transform }: { d: string; destaque: boolean; transform: string }): ReactElement {
  return (
    <g transform={transform} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke={HALO} strokeWidth={destaque ? 5.5 : 4.5} opacity={0.9} />
      <path d={d} stroke={COR} strokeWidth={destaque ? 2.2 : 1.5} />
    </g>
  );
}

interface Gesto {
  alvo: Alvo;
  caixa: CaixaCorte;
  viewId: Id | null;
  inicio: PontoTela;
  andou: boolean;
}

/**
 * A caixa de corte na tela: arestas finas e, com ela selecionada, uma alça aberta por face (com a medida) e a do giro.
 * Fica em HTML sobre o 3D, então não é cortada nem entra no clique do modelo.
 */
export function CaixaCorteOverlay({ host, model }: { host: RefObject<HTMLDivElement | null>; model: ModelScene }): ReactElement | null {
  const { t } = useT();
  const units = useUnits();
  const p = useProject();
  const viewId = useUi((s) => view3dViewIdAtivo(s));
  const selecionada = useCaixaCorte((s) => s.selecionada);
  useCaixaCorte((s) => s.arrasto);
  const selecao = useUi((s) => s.selection);
  const [sobre, setSobre] = useState<Alvo | null>(null);
  const caixa = caixaEmUso(p, viewId);
  const [, setQuadro] = useState(0);
  const gesto = useRef<Gesto | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const ligada = caixa !== null;

  // Acompanha a câmera: só redesenha quando ela (ou o tamanho) muda.
  useEffect(() => {
    if (!ligada) return;
    let pedido = 0;
    let visto = '';
    const olhar = (): void => {
      const c = model.orbit.camera;
      const r = host.current?.getBoundingClientRect();
      const agora = `${c.matrixWorld.elements.join()}|${c.projectionMatrix.elements.join()}|${r?.width}|${r?.height}`;
      if (agora !== visto) {
        visto = agora;
        setQuadro((n) => n + 1);
      }
      pedido = requestAnimationFrame(olhar);
    };
    pedido = requestAnimationFrame(olhar);
    return () => cancelAnimationFrame(pedido);
  }, [ligada, model, host]);

  // Clique em outro lugar da vista (ou Esc) tira a seleção da caixa.
  useEffect(() => {
    if (!selecionada) return;
    const fora = (e: Event): void => {
      const alvo = e.target as Node;
      if (host.current?.contains(alvo) && !svg.current?.contains(alvo) && !(alvo as Element).closest?.('[data-caixa-chip]')) useCaixaCorte.setState({ selecionada: false });
    };
    const tecla = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') useCaixaCorte.setState({ selecionada: false });
    };
    window.addEventListener('pointerdown', fora, true);
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('pointerdown', fora, true);
      window.removeEventListener('keydown', tecla);
    };
  }, [selecionada, host]);

  const rect = host.current?.getBoundingClientRect();
  if (!caixa || !rect || rect.width <= 0) return null;
  const camera = model.orbit.camera;
  const local = (e: RPointerEvent): PontoTela => {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const comecar = (alvo: Alvo) => (e: RPointerEvent<SVGElement>): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    gesto.current = { alvo, caixa, viewId, inicio: local(e), andou: false };
  };
  const mover = (e: RPointerEvent): void => {
    const g = gesto.current;
    if (!g) return;
    e.stopPropagation();
    const agora = local(e);
    if (!g.andou && Math.hypot(agora.x - g.inicio.x, agora.y - g.inicio.y) < 3) return;
    g.andou = true;
    const q = g.alvo;
    const { options, gridStep } = useUi.getState();
    const grade = options.snap && options.snap.enabled !== false && options.snap.grid ? gridStep || 0.1 : null;
    const nova =
      q === 'giro'
        ? giroDoArrasto(g.caixa, camera, rect, g.inicio, agora, e.shiftKey)
        : q === 'mover'
          ? moverCaixa(g.caixa, camera, rect, g.inicio, agora, e.altKey, grade)
          : deslocamentoDaFace(g.caixa, FACES_DA_CAIXA[q]!, camera, rect, g.inicio, agora, e.altKey, grade);
    arrastarCaixa(g.viewId, nova, typeof q === 'number' ? q : null);
  };
  const soltar = (e: RPointerEvent): void => {
    if (!gesto.current) return;
    e.stopPropagation();
    gesto.current = null;
    soltarCaixa();
  };
  const alca = (alvo: Alvo) => ({
    onPointerDown: comecar(alvo),
    onPointerMove: mover,
    onPointerUp: soltar,
    onPointerCancel: soltar,
    onPointerEnter: () => setSobre(alvo),
    onPointerLeave: () => setSobre(null),
  });
  const area = (alvo: Alvo, p: PontoTela, testid: string, titulo: string): ReactElement => (
    <circle data-testid={testid} cx={p.x} cy={p.y} r={ALVO} fill="transparent" style={{ pointerEvents: 'all', cursor: alvo === 'mover' ? 'move' : 'grab' }} {...alca(alvo)}>
      <title>{titulo}</title>
    </circle>
  );
  const arestas = arestasNaTela(caixa, camera, rect);
  const noGiro = pontaNaTela(pontoDoGiro(caixa), camera, rect);
  const topo = pontaNaTela(centroDaFace(caixa, 'zMax'), camera, rect);
  const noMover = topo && { x: topo.x - DESVIO_MOVER, y: topo.y };
  const realcada = selecionada && typeof sobre === 'number' ? cantosDaFace(caixa, sobre).map((c) => pontaNaTela(c, camera, rect)) : [];

  return (
    <>
      <svg ref={svg} data-testid="section-box" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'hidden' }}>
        {realcada.length === 4 && realcada.every(Boolean) && <polygon points={realcada.map((q) => `${q!.x},${q!.y}`).join(' ')} fill={COR} opacity={0.12} />}
        {arestas.map(([a, b], i) => (
          <g key={i}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COR} strokeWidth={selecionada ? 1.5 : 1} opacity={selecionada ? 0.95 : 0.6} />
            <line
              x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={8} style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); useCaixaCorte.setState({ selecionada: true }); }}
              onPointerUp={(e) => e.stopPropagation()}
            />
          </g>
        ))}
        {selecionada &&
          FACES_DA_CAIXA.map((face, i) => {
            const c = centroDaFace(caixa, face);
            const centro = pontaNaTela(c, camera, rect);
            const fora = pontaNaTela(afastado(caixa, i, c), camera, rect);
            if (!centro || !fora) return null;
            const ang = (Math.atan2(fora.y - centro.y, fora.x - centro.x) * 180) / Math.PI;
            const eixo = face[0] as 'x' | 'y' | 'z';
            const medida = eixo === 'z' ? c.z : caixa.tam[eixo];
            return (
              <g key={face}>
                <Simbolo d={SETA} destaque={sobre === i} transform={`translate(${centro.x} ${centro.y}) rotate(${ang})`} />
                {area(i, centro, `section-box-${face}`, t('cc_drag_face'))}
                <text x={centro.x + 15} y={centro.y - 10} fontSize={11} fill="var(--ink, #2f2d2a)" stroke={HALO} strokeWidth={3} paintOrder="stroke">
                  {formatQuantity(units, 'length', medida)}
                </text>
              </g>
            );
          })}
        {selecionada && noMover && (
          <g>
            <Simbolo d={CRUZ} destaque={sobre === 'mover'} transform={`translate(${noMover.x} ${noMover.y})`} />
            {area('mover', noMover, 'section-box-move', t('cc_drag_move'))}
          </g>
        )}
        {selecionada && noGiro && (
          <g>
            <Simbolo d={GIRO} destaque={sobre === 'giro'} transform={`translate(${noGiro.x} ${noGiro.y})`} />
            {area('giro', noGiro, 'section-box-rotate', t('cc_drag_rotate'))}
          </g>
        )}
      </svg>
      {selecao.length > 0 && (
        <button
          type="button" className="btn small" data-caixa-chip data-testid="section-box-fit"
          style={{ position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)' }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={() => ajustarCaixaASelecao(viewId, selecao)}
        >
          {t('cc_fit_selection')}
        </button>
      )}
    </>
  );
}

/** Os quatro cantos de uma face, em ordem, para o realce ao passar o mouse. */
function cantosDaFace(c: CaixaCorte, face: number): { x: number; y: number; z: number }[] {
  const { u, v } = eixosDaCaixa(c.giro);
  const eixo = face >> 1;
  const lado = face % 2 ? 1 : -1;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([p, q]) => {
    const [i, j, k] = eixo === 0 ? [lado, p, q] : eixo === 1 ? [p, lado, q] : [p, q, lado];
    const a = (i * c.tam.x) / 2;
    const b = (j * c.tam.y) / 2;
    return { x: c.centro.x + u.x * a + v.x * b, y: c.centro.y + u.y * a + v.y * b, z: c.centro.z + (k * c.tam.z) / 2 };
  });
}

/** Um ponto para fora da face, só para saber a direção da alça na tela. */
function afastado(c: CaixaCorte, face: number, centro: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const { u, v } = eixosDaCaixa(c.giro);
  const s = face % 2 === 1 ? 0.5 : -0.5;
  if (face < 2) return { x: centro.x + u.x * s, y: centro.y + u.y * s, z: centro.z };
  if (face < 4) return { x: centro.x + v.x * s, y: centro.y + v.y * s, z: centro.z };
  return { x: centro.x, y: centro.y, z: centro.z + s };
}

/** A alça do giro fica no topo, entre o centro e o canto. */
function pontoDoGiro(c: CaixaCorte): { x: number; y: number; z: number } {
  const { u, v } = eixosDaCaixa(c.giro);
  const a = c.tam.x * 0.3;
  const b = c.tam.y * 0.3;
  return { x: c.centro.x + u.x * a + v.x * b, y: c.centro.y + u.y * a + v.y * b, z: c.centro.z + c.tam.z / 2 };
}
