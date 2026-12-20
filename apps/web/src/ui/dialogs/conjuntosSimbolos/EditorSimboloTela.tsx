import {
  acertarPrimitivo, adicionarPrimitivoDesenho, aplicarSnap, caixaDoPrimitivoDesenho, definirAncora, indicesDoGrupo,
  moverPrimitivos, pontosDeSnapDoDesenho, polilinhaDePontos, primitivoDeFerramenta, primitivoValido,
  type DesenhoSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo, type TipoAncora,
} from '@hestia/model';
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { FormaSimbolo } from './EditorSimboloForma.tsx';
import type { FerramentaAtiva, SnapAtivo } from './editorSimboloApoio.ts';

/*
 * Tela 2D do editor de símbolos: desenho com as ferramentas (clique/arraste), seleção e arraste do conjunto selecionado,
 * captura em grade/ortogonal/ponto, prévia ao vivo e pontos de ancoragem visíveis. Coordenadas em mm de papel, Y para
 * cima (o SVG inverte o Y). O desenho só é gravado ao soltar (um passo de desfazer).
 */

const X0 = -30;
const Y0 = -30;
const LADO = 60;
const RAIO_PREVIA = 0.45;

interface Props {
  desenho: DesenhoSimbolo;
  selecionados: number[];
  ferramenta: FerramentaAtiva;
  snap: SnapAtivo;
  direcaoAncora: number;
  desabilitado?: boolean;
  aoSelecionar: (indices: number[]) => void;
  aoAplicar: (novo: DesenhoSimbolo) => void;
}

const igual = (a: PontoSimbolo, b: PontoSimbolo): boolean => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

const ehFerramentaAncora = (f: FerramentaAtiva): f is 'ancora-insercao' | 'ancora-ligacao' | 'ancora-etiqueta' => f.startsWith('ancora-');

export function EditorSimboloTela({ desenho, selecionados, ferramenta, snap, direcaoAncora, desabilitado, aoSelecionar, aoAplicar }: Props): ReactElement {
  const { t } = useT();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [arraste, setArraste] = useState<{ inicio: PontoSimbolo; atual: PontoSimbolo } | null>(null);
  const [polilinha, setPolilinha] = useState<PontoSimbolo[]>([]);
  const [cursor, setCursor] = useState<PontoSimbolo | null>(null);

  const referencias = useMemo(() => pontosDeSnapDoDesenho(desenho), [desenho]);
  const capturar = (raw: PontoSimbolo, origem?: PontoSimbolo): PontoSimbolo =>
    aplicarSnap(raw, {
      grade: snap.grade, passoGrade: snap.passoMm, ortogonal: snap.ortogonal, ponto: snap.ponto,
      origem, referencias, toleranciaPonto: 0.8,
    });

  const mmDoEvento = (e: { clientX: number; clientY: number }): PontoSimbolo | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    return [X0 + fx * LADO, Y0 + LADO - fy * LADO];
  };

  const concluirPolilinha = (): void => {
    if (polilinha.length < 2) { setPolilinha([]); return; }
    const pts = polilinha.length > 2 && igual(polilinha[polilinha.length - 1]!, polilinha[polilinha.length - 2]!)
      ? polilinha.slice(0, -1)
      : polilinha;
    const p = polilinhaDePontos(pts);
    const valido = p ? primitivoValido(p) : null;
    setPolilinha([]);
    if (!valido) return;
    const novo = adicionarPrimitivoDesenho(desenho, valido);
    if (novo === desenho) return;
    aoAplicar(novo);
    aoSelecionar([novo.primitivos.length - 1]);
  };

  const aoDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (desabilitado || e.button !== 0) return;
    const raw = mmDoEvento(e);
    if (!raw) return;
    if (ehFerramentaAncora(ferramenta)) {
      const tipo = ferramenta.slice('ancora-'.length) as TipoAncora;
      aoAplicar(definirAncora(desenho, tipo, capturar(raw), direcaoAncora));
      return;
    }
    if (ferramenta === 'polilinha') {
      const p = capturar(raw, polilinha[polilinha.length - 1]);
      if (e.detail >= 2 && polilinha.length > 0) {
        setPolilinha((atual) => [...atual, p]);
        return;
      }
      setPolilinha((atual) => [...atual, p]);
      return;
    }
    if (ferramenta === 'selecionar') {
      const idx = acertarPrimitivo(desenho.primitivos, raw, 0.6);
      if (idx < 0) {
        if (!e.shiftKey && !e.ctrlKey && !e.metaKey) aoSelecionar([]);
        return;
      }
      const doGrupo = indicesDoGrupo(desenho.primitivos, idx);
      let novos: number[];
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        const set = new Set(selecionados);
        const todos = doGrupo.every((i) => set.has(i));
        for (const i of doGrupo) { if (todos) set.delete(i); else set.add(i); }
        novos = [...set].sort((a, b) => a - b);
      } else {
        novos = doGrupo;
      }
      aoSelecionar(novos);
      const inicio = capturar(raw);
      setArraste({ inicio, atual: inicio });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    const inicio = capturar(raw);
    setArraste({ inicio, atual: inicio });
    setCursor(inicio);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const aoMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const raw = mmDoEvento(e);
    if (!raw) return;
    if (ferramenta === 'polilinha' && polilinha.length > 0) {
      setCursor(capturar(raw, polilinha[polilinha.length - 1]));
      return;
    }
    if (!arraste) return;
    const atual = capturar(raw, ferramenta === 'selecionar' ? undefined : arraste.inicio);
    setArraste({ inicio: arraste.inicio, atual });
    setCursor(atual);
  };

  const aoUp = (e: ReactPointerEvent<SVGSVGElement>): void => {
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!arraste) return;
    const { inicio, atual } = arraste;
    setArraste(null);
    if (ferramenta === 'selecionar') {
      const dx = atual[0] - inicio[0];
      const dy = atual[1] - inicio[1];
      if (Math.hypot(dx, dy) < 0.02 || selecionados.length === 0) return;
      aoAplicar(moverPrimitivos(desenho, selecionados, dx, dy));
      return;
    }
    if (ehFerramentaAncora(ferramenta)) return;
    const final = Math.hypot(atual[0] - inicio[0], atual[1] - inicio[1]) < 0.02 ? [inicio[0] + 5, inicio[1] + 5] as PontoSimbolo : atual;
    const p = primitivoDeFerramenta(ferramenta, inicio, final);
    const valido = primitivoValido(p);
    if (!valido) return;
    const novo = adicionarPrimitivoDesenho(desenho, valido);
    if (novo === desenho) return;
    aoAplicar(novo);
    aoSelecionar([novo.primitivos.length - 1]);
  };

  const aoTeclar = (e: ReactKeyboardEvent<SVGSVGElement>): void => {
    if (polilinha.length > 0 && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      concluirPolilinha();
    } else if (e.key === 'Escape' && polilinha.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setPolilinha([]);
    }
  };

  const primitivosVista = useMemo((): readonly PrimitivoDesenhoSimbolo[] => {
    if (arraste && ferramenta === 'selecionar' && selecionados.length > 0) {
      return moverPrimitivos(desenho, selecionados, arraste.atual[0] - arraste.inicio[0], arraste.atual[1] - arraste.inicio[1]).primitivos;
    }
    return desenho.primitivos;
  }, [arraste, desenho, ferramenta, selecionados]);

  const previaForma = arraste && ferramenta !== 'selecionar' && !ehFerramentaAncora(ferramenta) && ferramenta !== 'polilinha'
    ? primitivoDeFerramenta(ferramenta, arraste.inicio, arraste.atual)
    : null;

  const lancamentos: ReactElement[] = [];
  for (let i = -30; i <= 30; i++) {
    lancamentos.push(<line key={`gx${i}`} className={i === 0 ? 'ed-eixo' : 'ed-grade-linha'} x1={i} y1={Y0} x2={i} y2={Y0 + LADO} />);
    lancamentos.push(<line key={`gy${i}`} className={i === 0 ? 'ed-eixo' : 'ed-grade-linha'} x1={X0} y1={i} x2={X0 + LADO} y2={i} />);
  }

  const ancoras = desenho.ancoras;
  const ponta = (p: PontoSimbolo, graus: number, comprimento: number): PontoSimbolo => {
    const a = (graus * Math.PI) / 180;
    return [p[0] + Math.cos(a) * comprimento, p[1] + Math.sin(a) * comprimento];
  };

  return (
    <svg
      ref={svgRef}
      className="ed-tela"
      viewBox={`${X0} ${Y0} ${LADO} ${LADO}`}
      role="application"
      aria-label={t('es_desenho')}
      data-ferramenta={ferramenta}
      tabIndex={0}
      onPointerDown={aoDown}
      onPointerMove={aoMove}
      onPointerUp={aoUp}
      onPointerCancel={aoUp}
      onDoubleClick={() => { if (ferramenta === 'polilinha' && polilinha.length > 1) concluirPolilinha(); }}
      onKeyDown={aoTeclar}
    >
      <rect className="ed-tela-fundo" x={X0} y={Y0} width={LADO} height={LADO} />
      <g className="ed-grade">{lancamentos}</g>
      {primitivosVista.map((p, i) => (
        <FormaSimbolo key={`p${i}`} primitivo={p} chave={`p${i}`} classeExtra={selecionados.includes(i) ? 'ed-sel' : ''} />
      ))}
      {selecionados.map((i) => {
        const p = desenho.primitivos[i];
        if (!p) return null;
        const b = caixaDoPrimitivoDesenho(p);
        if (!Number.isFinite(b.minX)) return null;
        return (
          <rect key={`sel${i}`} className="ed-sel-caixa" x={b.minX - 0.35} y={-b.maxY - 0.35}
            width={Math.max(0.2, b.maxX - b.minX + 0.7)} height={Math.max(0.2, b.maxY - b.minY + 0.7)} />
        );
      })}
      {previaForma && <FormaSimbolo primitivo={previaForma} classeExtra="ed-previa-forma" />}
      {ferramenta === 'polilinha' && polilinha.length > 0 && (
        <g className="ed-polilinha-pendente">
          <polyline className="ed-stroke ed-stroke-previa"
            points={[...polilinha, ...(cursor ? [cursor] : [])].map(([x, y]) => `${x},${-y}`).join(' ')} />
          {polilinha.map(([x, y], i) => <circle key={i} className="ed-ponto-pendente" cx={x} cy={-y} r={RAIO_PREVIA} />)}
        </g>
      )}
      {ancoras?.insercao && (
        <g className="ed-ancora ed-ancora-insercao" data-ancora="insercao">
          <line x1={ancoras.insercao[0] - 0.7} y1={-ancoras.insercao[1]} x2={ancoras.insercao[0] + 0.7} y2={-ancoras.insercao[1]} />
          <line x1={ancoras.insercao[0]} y1={-ancoras.insercao[1] - 0.7} x2={ancoras.insercao[0]} y2={-ancoras.insercao[1] + 0.7} />
          <circle cx={ancoras.insercao[0]} cy={-ancoras.insercao[1]} r={0.35} />
        </g>
      )}
      {ancoras?.ligacao && (() => {
        const [x, y] = ancoras.ligacao.ponto;
        const [px, py] = ponta([x, y], ancoras.ligacao.direcaoGraus, 3);
        return (
          <g className="ed-ancora ed-ancora-ligacao" data-ancora="ligacao">
            <line x1={x} y1={-y} x2={px} y2={-py} />
            <circle cx={x} cy={-y} r={0.42} />
            <circle cx={px} cy={-py} r={0.3} />
          </g>
        );
      })()}
      {ancoras?.etiqueta && (
        <g className="ed-ancora ed-ancora-etiqueta" data-ancora="etiqueta">
          <polygon points={`${ancoras.etiqueta[0]},${-ancoras.etiqueta[1] - 0.65} ${ancoras.etiqueta[0] + 0.65},${-ancoras.etiqueta[1]} ${ancoras.etiqueta[0]},${-ancoras.etiqueta[1] + 0.65} ${ancoras.etiqueta[0] - 0.65},${-ancoras.etiqueta[1]}`} />
        </g>
      )}
    </svg>
  );
}
