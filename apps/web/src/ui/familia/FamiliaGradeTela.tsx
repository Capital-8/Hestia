import type { PlanoGrade, PontoTela } from './gradeArrasto.ts';
import { deltaDoArrasto, eixosDoPlano, pontoMaisProximo, pontosDaCamada, posicaoNaTela } from './gradeArrasto.ts';
import { useEffect, useRef, useState, type PointerEvent as PointerEventReact, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';

/*
 * Editor direto da grade FFD na tela (0.2.9). Um canvas pequeno mostra os pontos da camada escolhida; arrastar um ponto
 * escreve o deslocamento em mm no modelo (o componente só avisa `aoArrastar` no fim do gesto). O desenho é uma vista
 * auxiliar, como o 3D: os controles de formulário continuam sendo os do kit.
 */

export interface FamiliaGradeTelaProps {
  divisoes: readonly [number, number, number];
  camada: number;
  plano: PlanoGrade;
  /** Deslocamentos em mm (fórmulas) por ponto, x mais rápido. */
  pontos: ReadonlyArray<readonly [string, string, string]>;
  /** `delta` em mm nos três eixos da família. */
  aoArrastar: (indice: number, delta: [number, number, number]) => void;
}

const LADO = 200;
const MARGEM = 14;
const RAIO_PICK = 12;
/** Escala de leitura da tela: 1 px = 2 mm (só para o desenho e o arrasto). */
const MM_POR_PX = 2;

/** Cor do tema para o canvas (que não aceita `var(--...)`): lê o valor calculado do token, com reserva segura. */
function corDoToken(canvas: HTMLCanvasElement, nome: string, reserva: string): string {
  if (typeof window === 'undefined') return reserva;
  const v = getComputedStyle(canvas).getPropertyValue(nome).trim();
  return v || reserva;
}

function numeroDaFormula(v: string | undefined): number {
  if (v === undefined) return 0;
  const limpo = v.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(limpo)) return 0;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

function desenhar(
  canvas: HTMLCanvasElement,
  divisoes: readonly [number, number, number],
  camada: number,
  plano: PlanoGrade,
  pontos: ReadonlyArray<readonly [string, string, string]>,
  selecionado: number | null,
  arrasto: { indice: number; dx: number; dy: number } | null,
): Array<{ ponto: PontoTela; x: number; y: number }> {
  const ctx = canvas.getContext('2d');
  if (ctx === null) return [];
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = LADO * dpr;
  canvas.height = LADO * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, LADO, LADO);
  const [coluna, linha] = eixosDoPlano(plano);
  const util = LADO - 2 * MARGEM;

  const corAcento = corDoToken(canvas, '--accent', 'blue');
  const corFundo = corDoToken(canvas, '--sheet', 'white');
  const corMoldura = corDoToken(canvas, '--line-strong', 'gray');
  const corGrade = corDoToken(canvas, '--line', 'gray');

  // Moldura e linhas da grade.
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = corMoldura;
  ctx.lineWidth = 1;
  ctx.strokeRect(MARGEM, MARGEM, util, util);
  const [dx, dy] = divisoes;
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = corGrade;
  for (let i = 1; i < dx - 1; i++) {
    const x = MARGEM + (i / (dx - 1)) * util;
    ctx.beginPath();
    ctx.moveTo(x, MARGEM);
    ctx.lineTo(x, MARGEM + util);
    ctx.stroke();
  }
  for (let j = 1; j < dy - 1; j++) {
    const y = MARGEM + (j / (dy - 1)) * util;
    ctx.beginPath();
    ctx.moveTo(MARGEM, y);
    ctx.lineTo(MARGEM + util, y);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  const visiveis = pontosDaCamada(divisoes, camada);
  const posicoes: Array<{ ponto: PontoTela; x: number; y: number }> = [];
  for (const ponto of visiveis) {
    const [baseX, baseY] = posicaoNaTela(ponto, divisoes, util, MARGEM);
    const p = pontos[ponto.indice] ?? ['0', '0', '0'];
    const desloc: [number, number, number] = [numeroDaFormula(p[0]), numeroDaFormula(p[1]), numeroDaFormula(p[2])];
    const emArrasto = arrasto?.indice === ponto.indice ? arrasto : null;
    const x = baseX + desloc[coluna] / MM_POR_PX + (emArrasto?.dx ?? 0);
    const y = baseY - desloc[linha] / MM_POR_PX + (emArrasto?.dy ?? 0);
    posicoes.push({ ponto, x, y });
    const ativo = ponto.indice === selecionado;
    ctx.beginPath();
    ctx.fillStyle = ativo ? corAcento : corFundo;
    ctx.strokeStyle = corAcento;
    ctx.lineWidth = 1.5;
    ctx.arc(x, y, ativo ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  return posicoes;
}

export function FamiliaGradeTela({ divisoes, camada, plano, pontos, aoArrastar }: FamiliaGradeTelaProps): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const posicoes = useRef<Array<{ ponto: PontoTela; x: number; y: number }>>([]);
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [arrasto, setArrasto] = useState<{ indice: number; dx: number; dy: number; x0: number; y0: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    posicoes.current = desenhar(canvas, divisoes, camada, plano, pontos, selecionado, arrasto);
  }, [divisoes, camada, plano, pontos, selecionado, arrasto]);

  const coords = (e: PointerEventReact<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const aoBaixar = (e: PointerEventReact<HTMLCanvasElement>): void => {
    const [x, y] = coords(e);
    const achado = pontoMaisProximo(x, y, posicoes.current, RAIO_PICK);
    if (achado === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelecionado(achado.indice);
    setArrasto({ indice: achado.indice, dx: 0, dy: 0, x0: x, y0: y });
  };

  const aoMover = (e: PointerEventReact<HTMLCanvasElement>): void => {
    if (arrasto === null) return;
    const [x, y] = coords(e);
    setArrasto({ ...arrasto, dx: x - arrasto.x0, dy: y - arrasto.y0 });
  };

  const aoSoltar = (e: PointerEventReact<HTMLCanvasElement>): void => {
    if (arrasto === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (Math.abs(arrasto.dx) >= 0.5 || Math.abs(arrasto.dy) >= 0.5) {
      aoArrastar(arrasto.indice, deltaDoArrasto(plano, arrasto.dx, arrasto.dy, MM_POR_PX));
    }
    setArrasto(null);
  };

  return (
    <canvas
      ref={ref}
      className="fam-tr-grade-tela"
      width={LADO}
      height={LADO}
      role="application"
      aria-label={t('fam_tr_grade_dica')}
      onPointerDown={aoBaixar}
      onPointerMove={aoMover}
      onPointerUp={aoSoltar}
      onPointerCancel={() => setArrasto(null)}
    />
  );
}
