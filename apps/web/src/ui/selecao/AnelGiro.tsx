import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { Contorno, RotateTool } from '@hestia/tools';
import { useUi } from '../../editor/state.ts';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { caminho, Fantasma } from './fantasma.tsx';
import type { Projetor, Pt } from './projecao.ts';
import { Valor } from './Valor.tsx';

const PASSO = Math.PI / 12;
/** Raio mínimo do anel na tela (px). */
const RAIO_MINIMO = 45;
/** Posição de repouso da alça no anel. */
const REPOUSO = -Math.PI / 4;

/** Ângulo do gesto: diferença em (-π, π], presa a 15° (Alt solta). */
export function anguloDoGiro(de: number, ate: number, livre: boolean): number {
  const d = Math.atan2(Math.sin(ate - de), Math.cos(ate - de));
  return livre ? d : Math.round(d / PASSO) * PASSO;
}

function girar(centro: Pt, rad: number): (p: Pt) => Pt {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return (p) => ({ x: centro.x + (p.x - centro.x) * c - (p.y - centro.y) * s, y: centro.y + (p.x - centro.x) * s + (p.y - centro.y) * c });
}

/** Grava o giro num passo de desfazer, pela mesma regra da ferramenta Girar (ligações e paredes vizinhas). */
function aplicar(centro: Pt, rad: number): void {
  if (Math.abs(rad) < 1e-6) return;
  editor.setTool('rotate');
  (editor.activeTool as RotateTool).girarEm(centro, rad);
}

export function AnelGiro({ projetor, contornos, host, aoGesto }: {
  projetor: Projetor;
  contornos: readonly Contorno[];
  host: HTMLElement;
  aoGesto: (ativo: boolean) => void;
}): ReactElement | null {
  const { t } = useT();
  const inicio = useRef<number | null>(null);
  const [giro, setGiro] = useState(0);
  const pts = contornos.flatMap((c) => [...c.ring]);
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const centro = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const z = Math.min(...contornos.map((c) => c.z0));
  // Peça pequena ou longe: o anel tem um raio mínimo na tela.
  const o = projetor.tela(centro, z);
  const porMetro = o
    ? Math.max(...[{ x: centro.x + 1, y: centro.y }, { x: centro.x, y: centro.y + 1 }].map((q) => {
        const s = projetor.tela(q, z);
        return s ? Math.hypot(s.x - o.x, s.y - o.y) : 0;
      }))
    : 0;
  const raio = Math.max(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + 0.2, porMetro > 0 ? RAIO_MINIMO / porMetro : 0);
  const noAnel = (a: number): Pt | null => projetor.tela({ x: centro.x + raio * Math.cos(a), y: centro.y + raio * Math.sin(a) }, z);
  const d = caminho(Array.from({ length: 72 }, (_, i) => noAnel((i / 72) * 2 * Math.PI)), true);
  const alca = noAnel(REPOUSO + giro);
  const meio = projetor.tela(centro, z);
  const anguloEm = (e: ReactPointerEvent): number | null => {
    const r = host.getBoundingClientRect();
    const p = projetor.chao({ x: e.clientX - r.left, y: e.clientY - r.top }, z);
    return p ? Math.atan2(p.y - centro.y, p.x - centro.x) : null;
  };
  const pegar = {
    onPointerDown: (e: ReactPointerEvent<SVGElement>): void => {
      e.stopPropagation();
      if (e.button !== 0) return;
      inicio.current = anguloEm(e);
      e.currentTarget.setPointerCapture(e.pointerId);
      useUi.setState({ hover: null });
      aoGesto(true);
    },
    onPointerMove: (e: ReactPointerEvent): void => {
      if (inicio.current !== null) e.stopPropagation();
      const a = anguloEm(e);
      if (inicio.current !== null && a !== null) setGiro(anguloDoGiro(inicio.current, a, e.altKey));
    },
    onPointerUp: (e: ReactPointerEvent): void => {
      e.stopPropagation();
      if (inicio.current === null) return;
      inicio.current = null;
      aoGesto(false);
      setGiro(0);
      aplicar(centro, giro);
    },
  };
  return (
    <>
      <svg className="sel-svg">
        {giro !== 0 && <Fantasma projetor={projetor} contornos={contornos} levar={girar(centro, giro)} classe="sel-novo" />}
        <path className="sel-anel" d={d} />
        <path className="sel-pega" d={d} {...pegar} />
        {meio && alca && <path className="sel-guia" d={caminho([meio, alca], false)} />}
        {alca && <circle className="sel-alca sel-toque" cx={alca.x} cy={alca.y} r={7} {...pegar} />}
      </svg>
      {alca && (
        <Valor
          em={{ x: alca.x + 34, y: alca.y + 18 }}
          texto={`${Math.round((giro * 180) / Math.PI)}°`}
          titulo={t('ui_sel_angulo')}
          aplicar={(txt) => {
            const v = Number(txt.replace('°', '').trim().replace(',', '.'));
            if (Number.isFinite(v)) aplicar(centro, (v * Math.PI) / 180);
          }}
        />
      )}
    </>
  );
}
