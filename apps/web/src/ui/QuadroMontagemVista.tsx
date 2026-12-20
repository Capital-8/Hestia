import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type SVGProps } from 'react';
import {
  limitesVerticaisDoTrilho,
  prefixoDoBarramento,
  pontos2dDaRota,
  rotuloDoModulo,
  vistaDoInteriorQuadro,
  vistaFrontalDoQuadro,
  type BarramentoQuadro,
  type Component,
  type ModuloQuadro,
  type PontoLigacaoQuadro,
  type Project,
  type RotaLigacaoQuadro,
} from '@hestia/model';
import { useT } from '../editor/i18n.ts';

/*
 * Vista frontal 2D da montagem do quadro (fichas elet-quadro-montagem e elet-quadro-trilhos): trilhos configuráveis,
 * barramento pente, barramentos N/PE/fase, condutores internos, módulos com alavanca, janela de identificação, botão de
 * teste do DR, janela do DPS e bornes. Arrasto de trilhos e barramentos com prévia ao vivo, seleção e setas do teclado
 * para mover módulos, e pontos de ligação clicáveis (ou arrastáveis). Sem estilo solto: tudo por classes em
 * `quadroPropriedades.css`.
 */

export interface QuadroMontagemVistaProps {
  projeto: Project;
  componente: Component;
  selecionadoId?: string | null;
  /** Módulo destacado pelo fluxo do circuito selecionado (mesmo realce da seleção local). */
  moduloDestaqueId?: string | null;
  origemLigacao?: string | null;
  onSelecionar?: (moduloId: string) => void;
  onSoltarCatalogo?: (catalogoId: string, trilho: number, slot: number) => void;
  onSoltarModulo?: (moduloId: string, trilho: number, slot: number) => void;
  onPontoClick?: (pontoId: string) => void;
  onMoverTrilho?: (trilhoId: string, z: number) => void;
  onMoverBarramento?: (barramentoId: string, patch: Partial<Omit<BarramentoQuadro, 'id' | 'funcao' | 'terminais'>>) => void;
  onMoverModuloTeclado?: (moduloId: string, dTrilho: number, dSlot: number) => void;
}

export const TIPO_DRAG_MODULO = 'application/x-hestia-modulo';
export const TIPO_DRAG_CATALOGO = 'application/x-hestia-catalogo';
export const TIPO_DRAG_PONTO = 'application/x-hestia-ponto';

const ARRASTO_SVG = { draggable: true } as unknown as SVGProps<SVGGElement>;
const ARRASTO_CIRCULO = { draggable: true } as unknown as SVGProps<SVGCircleElement>;

/** Retângulo no SVG (y cresce para baixo; o modelo usa z a partir da base). */
function retangulo(x: number, zBase: number, largura: number, altura: number, A: number): { x: number; y: number; width: number; height: number } {
  return { x, y: A - (zBase + altura), width: largura, height: altura };
}

function coordenadasDoEvento(svg: SVGSVGElement | null, clientX: number, clientY: number, L: number, A: number): { x: number; y: number } {
  if (svg) {
    try {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const m = svg.getScreenCTM();
      if (m) {
        const p = pt.matrixTransform(m.inverse());
        return { x: Math.max(0, Math.min(L, p.x)), y: Math.max(0, Math.min(A, p.y)) };
      }
    } catch {
      // Ambiente sem SVG real (teste): cai no cálculo pela caixa.
    }
    const r = svg.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: ((clientX - r.left) / r.width) * L, y: ((clientY - r.top) / r.height) * A };
    }
  }
  return { x: L / 2, y: A / 2 };
}

function caminhoSuave(rota: RotaLigacaoQuadro | undefined, A: number): string {
  if (!rota) return '';
  const pts = pontos2dDaRota(rota).map(([x, z]) => ({ x, y: A - z }));
  if (pts.length < 2) return '';
  if (pts.length === 2) return `M ${pts[0]!.x} ${pts[0]!.y} L ${pts[1]!.x} ${pts[1]!.y}`;
  const raio = 4;
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const v1x = b.x - a.x, v1y = b.y - a.y;
    const v2x = c.x - b.x, v2y = c.y - b.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) { d += ` L ${b.x} ${b.y}`; continue; }
    const r = Math.min(raio, l1 / 2, l2 / 2);
    const p1 = { x: b.x - (v1x / l1) * r, y: b.y - (v1y / l1) * r };
    const p2 = { x: b.x + (v2x / l2) * r, y: b.y + (v2y / l2) * r };
    d += ` L ${p1.x} ${p1.y} Q ${b.x} ${b.y} ${p2.x} ${p2.y}`;
  }
  const ultimo = pts[pts.length - 1]!;
  d += ` L ${ultimo.x} ${ultimo.y}`;
  return d;
}

type Arrasto =
  | { tipo: 'trilho'; id: string; z: number }
  | { tipo: 'barramento'; id: string; xCentro: number; zCentro: number }
  | null;

export function QuadroMontagemVista({
  projeto,
  componente,
  selecionadoId = null,
  moduloDestaqueId = null,
  origemLigacao = null,
  onSelecionar,
  onSoltarCatalogo,
  onSoltarModulo,
  onPontoClick,
  onMoverTrilho,
  onMoverBarramento,
  onMoverModuloTeclado,
}: QuadroMontagemVistaProps): ReactElement {
  const { t } = useT();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [arrasto, setArrasto] = useState<Arrasto>(null);
  const vista = useMemo(() => vistaDoInteriorQuadro(projeto, componente), [projeto, componente]);
  const legado = useMemo(
    () => (componente.barramentosQuadro === undefined ? vistaFrontalDoQuadro(projeto, componente) : null),
    [projeto, componente],
  );
  const modulos = useMemo(() => componente.modulos ?? [], [componente]);
  const porId = useMemo(() => new Map(modulos.map((m) => [m.id, m] as const)), [modulos]);
  const pontos = vista.pontos;

  const soltar = (e: DragEvent<SVGGElement>, trilhoNumero: number, comprimentoModulos: number, xInicio: number, larguraMm: number): void => {
    e.preventDefault();
    const svg = svgRef.current;
    const local = coordenadasDoEvento(svg, e.clientX, e.clientY, vista.L, vista.A);
    const rel = larguraMm > 0 ? Math.max(0, Math.min(0.9999, (local.x - xInicio) / larguraMm)) : 0;
    const slot = Math.max(0, Math.min(Math.max(0, comprimentoModulos - 1), Math.round(rel * comprimentoModulos)));
    const moduloId = e.dataTransfer?.getData(TIPO_DRAG_MODULO) || e.dataTransfer?.getData('text/plain');
    const catalogoId = e.dataTransfer?.getData(TIPO_DRAG_CATALOGO);
    if (moduloId && modulos.some((m) => m.id === moduloId)) {
      onSoltarModulo?.(moduloId, trilhoNumero, slot);
      return;
    }
    if (catalogoId) onSoltarCatalogo?.(catalogoId, trilhoNumero, slot);
  };

  const iniciarArrastoTrilho = (e: ReactPointerEvent<SVGGElement>, trilhoId: string, z: number): void => {
    e.stopPropagation();
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setArrasto({ tipo: 'trilho', id: trilhoId, z });
  };

  const iniciarArrastoBarramento = (e: ReactPointerEvent<SVGGElement>, id: string, xCentro: number, zCentro: number): void => {
    e.stopPropagation();
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setArrasto({ tipo: 'barramento', id, xCentro, zCentro });
  };

  const moverPonteiro = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (!arrasto) return;
    const local = coordenadasDoEvento(svgRef.current, e.clientX, e.clientY, vista.L, vista.A);
    setArrasto((atual) => {
      if (!atual) return null;
      if (atual.tipo === 'trilho') {
        const z = vista.A - local.y;
        const limites = limitesVerticaisDoTrilho(vista.trilhosNaVista.map((tr) => tr.trilho), atual.id, { A: vista.A });
        return { ...atual, z: Math.max(limites.min, Math.min(limites.max, z)) };
      }
      return { ...atual, xCentro: Math.max(0, Math.min(vista.L, local.x)), zCentro: Math.max(0, Math.min(vista.A, vista.A - local.y)) };
    });
  };

  const soltarPonteiro = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (!arrasto) return;
    try { svgRef.current?.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    if (arrasto.tipo === 'trilho') {
      onMoverTrilho?.(arrasto.id, Math.round(arrasto.z * 10) / 10);
    } else {
      const bar = vista.barramentos.find((b) => b.id === arrasto.id);
      if (bar) {
        if (bar.montagem === 'trilho') {
          const candidato = vista.trilhosNaVista.reduce((melhor, tr) => (
            Math.abs(tr.trilho.z - arrasto.zCentro) < Math.abs(melhor.trilho.z - arrasto.zCentro) ? tr : melhor
          ), vista.trilhosNaVista[0]!);
          if (candidato) {
            const modulosBar = Math.max(1, Math.ceil(bar.info.comprimentoMm / 18));
            const slot = Math.max(0, Math.round((arrasto.xCentro - bar.info.larguraMm / 2 - candidato.trilho.recuoEsquerdo) / 18));
            onMoverBarramento?.(arrasto.id, { montagem: 'trilho', trilho: candidato.numero, slot: Math.min(Math.max(0, candidato.trilho.comprimentoModulos - modulosBar), slot) });
          }
        } else {
          onMoverBarramento?.(arrasto.id, { lado: 'livre', xMm: Math.round(arrasto.xCentro * 10) / 10, zMm: Math.round(arrasto.zCentro * 10) / 10 });
        }
      }
    }
    setArrasto(null);
  };

  const ligarPonto = (pt: PontoLigacaoQuadro): void => {
    onPontoClick?.(pt.id);
  };

  const teclaNoModulo = (e: KeyboardEvent<SVGGElement>, m: ModuloQuadro): void => {
    if (!onMoverModuloTeclado) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); onMoverModuloTeclado(m.id, 0, -1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); onMoverModuloTeclado(m.id, 0, 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); onMoverModuloTeclado(m.id, -1, 0); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); onMoverModuloTeclado(m.id, 1, 0); }
  };

  return (
    <svg
      ref={svgRef}
      className="qp-vista"
      viewBox={`0 0 ${vista.L} ${vista.A}`}
      role="img"
      aria-label={t('qx_vista_frontal')}
      data-vista-frontal="quadro"
      onPointerMove={moverPonteiro}
      onPointerUp={soltarPonteiro}
      onPointerCancel={soltarPonteiro}
    >
      <title>{t('qx_barras_n_pe')}</title>
      <title>{t('qx_pente')}</title>
      <rect className="qm-fundo" x="0" y="0" width={vista.L} height={vista.A} rx="8" />
      {vista.trilhosNaVista.map((tr) => {
        const arrastando = arrasto?.tipo === 'trilho' && arrasto.id === tr.id;
        const zCentro = arrastando ? arrasto.z : tr.trilho.z;
        const alturaMm = tr.rect.altura;
        const r = retangulo(tr.rect.x, zCentro - alturaMm / 2, tr.rect.largura, alturaMm, vista.A);
        return (
          <g
            key={`trilho-${tr.id}`}
            className="qm-trilho-grupo"
            data-trilho={tr.numero}
            data-trilho-id={tr.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => soltar(e, tr.numero, tr.trilho.comprimentoModulos, tr.rect.x, tr.rect.largura)}
          >
            <rect className="qm-trilho" x={r.x} y={r.y} width={r.width} height={r.height} rx="3" />
            <g
              className="qtr-trilho-arrasto"
              role="slider"
              aria-label={`${t('qtr_trilho', { n: tr.numero })} — ${t('qtr_z')}`}
              aria-valuemin={0}
              aria-valuemax={Math.round(vista.A)}
              aria-valuenow={Math.round(zCentro)}
              tabIndex={0}
              onPointerDown={(e) => iniciarArrastoTrilho(e, tr.id, tr.trilho.z)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  const limites = limitesVerticaisDoTrilho(vista.trilhosNaVista.map((x) => x.trilho), tr.id, { A: vista.A });
                  const alvo = tr.trilho.z + (e.key === 'ArrowUp' ? 5 : -5);
                  onMoverTrilho?.(tr.id, Math.max(limites.min, Math.min(limites.max, alvo)));
                }
              }}
            >
              <text className="qm-trilho-rotulo" x={r.x + 2} y={r.y - 3}>{tr.rotulo.trim() || t('qx_trilho', { n: tr.numero })}</text>
            </g>
          </g>
        );
      })}
      {vista.pentesNaVista.map((p) => {
        const r = retangulo(p.rect.x, p.rect.z, p.rect.largura, p.rect.altura, vista.A);
        return <rect key={`pente-${p.trilho}`} className="qm-pente" data-pente={p.trilho} x={r.x} y={r.y} width={r.width} height={r.height} rx="2" />;
      })}
      {vista.barramentos.length === 0 && legado && (
        <>
          <rect className="qm-barra-neutro" x={legado.barramentoNeutro.x} y={legado.A - (legado.barramentoNeutro.z + legado.barramentoNeutro.altura)} width={legado.barramentoNeutro.largura} height={legado.barramentoNeutro.altura} rx="1" />
          <text className="qm-barra-rotulo" x={legado.barramentoNeutro.x + 4} y={legado.A - legado.barramentoNeutro.z - 4}>N</text>
          <rect className="qm-barra-terra" x={legado.barramentoTerra.x} y={legado.A - (legado.barramentoTerra.z + legado.barramentoNeutro.altura)} width={legado.barramentoTerra.largura} height={legado.barramentoTerra.altura} rx="1" />
          <text className="qm-barra-rotulo" x={legado.barramentoTerra.x + 4} y={legado.A - legado.barramentoTerra.z - 4}>PE</text>
        </>
      )}
      {vista.barramentos.map((b) => {
        const arrastando = arrasto?.tipo === 'barramento' && arrasto.id === b.id;
        const xCentro = arrastando ? arrasto.xCentro : b.rect.x + b.rect.largura / 2;
        const zCentro = arrastando ? arrasto.zCentro : b.rect.z + b.rect.altura / 2;
        const r = retangulo(xCentro - b.rect.largura / 2, zCentro - b.rect.altura / 2, b.rect.largura, b.rect.altura, vista.A);
        const classe = `qm-barra-${b.funcao === 'equipotencial' ? 'ponte' : b.funcao === 'fase' ? 'faseR' : b.funcao}`;
        return (
          <g
            key={`barra-${b.id}`}
            className="qtr-barra-grupo"
            data-barramento-id={b.id}
            data-funcao={b.funcao}
            data-montagem={b.montagem}
            onPointerDown={(e) => iniciarArrastoBarramento(e, b.id, xCentro, zCentro)}
          >
            <title>{`${b.rotulo} · ${b.funcao} · ${b.info.comprimentoMm} mm`}</title>
            <rect className={classe} x={r.x} y={r.y} width={r.width} height={r.height} rx="1.5" />
            <text className="qm-barra-rotulo" x={r.x + 2} y={r.y - 3}>{prefixoDoBarramento(b.funcao)}</text>
          </g>
        );
      })}
      {vista.ligacoes.map((l) => {
        const d = caminhoSuave(l.rota, vista.A);
        if (d === '') return null;
        return <path key={`fio-${l.ligacao.id}`} className={`qm-fio ${l.classeCor}`} data-ligacao-id={l.ligacao.id} d={d} fill="none" />;
      })}
      {vista.modulos.map((d) => {
        const m = porId.get(d.moduloId);
        if (!m) return null;
        const r = retangulo(d.xInicioMm, d.zCentroMm - d.alturaMm / 2, d.larguraMm, d.alturaMm, vista.A);
        const etiqueta = rotuloDoModulo(projeto, m);
        const selecionado = selecionadoId === m.id || moduloDestaqueId === m.id;
        const classe = `qm-modulo qm-tipo-${m.tipo}${selecionado ? ' sel' : ''} qm-curva-${d.curva} ${d.ligado ? 'on' : 'off'}${d.fase ? ` qm-fase-${d.fase}` : ''}`;
        const larAlav = Math.max(4, d.larguraMm - 6);
        const top = r.y;
        const tall = r.height;
        const custom = ['CAIXA_MOLDADA', 'GUARDA_MOTOR', 'FUSIVEL', 'MEDIDOR', 'TEMPORIZADOR', 'SINALIZADOR', 'VOLTIMETRO', 'AMPERIMETRO', 'RELE_FALTA_FASE', 'BORNE_PASSAGEM'].includes(m.tipo);
        return (
          <g
            key={m.id}
            className={classe}
            data-modulo-id={m.id}
            data-tipo={m.tipo}
            data-corrente={m.corrente}
            data-curva={d.curva}
            data-ligado={d.ligado ? 'true' : 'false'}
            data-fase={d.fase ?? ''}
            tabIndex={0}
            aria-label={`${etiqueta || m.id} · ${m.tipo}`}
            data-cor={m.cor ?? ''}
            {...ARRASTO_SVG}
            onDragStart={(e) => {
              e.dataTransfer?.setData(TIPO_DRAG_MODULO, m.id);
              e.dataTransfer?.setData('text/plain', m.id);
            }}
            onClick={() => onSelecionar?.(m.id)}
            onKeyDown={(e) => teclaNoModulo(e, m)}
          >
            <title>{`${etiqueta || m.id} · ${m.tipo} · ${m.corrente} A · ${d.curva}`}</title>
            <rect className="qm-corpo" x={r.x + 0.5} y={r.y + 0.5} width={Math.max(1, r.width - 1)} height={Math.max(1, r.height - 1)} rx="2" />
            {!custom && <rect className="qm-alavanca" x={r.x + (r.width - larAlav) / 2} y={top + tall * 0.30} width={larAlav} height={tall * 0.14} rx="1.5" />}
            {m.tipo === 'CAIXA_MOLDADA' && (
              <>
                <rect className="qm-alavanca qm-ccb-alavanca" x={r.x + r.width * 0.33} y={top + tall * 0.39} width={Math.max(4, r.width * 0.34)} height={tall * 0.18} rx="1.5" />
                <circle className="qm-teste" cx={r.x + r.width * 0.78} cy={top + tall * 0.68} r="2.5" />
                <circle className="qm-borne" cx={r.x + r.width * 0.2} cy={top + 4} r="1.8" />
                <circle className="qm-borne" cx={r.x + r.width * 0.5} cy={top + 4} r="1.8" />
                <circle className="qm-borne" cx={r.x + r.width * 0.8} cy={top + 4} r="1.8" />
                <circle className="qm-borne" cx={r.x + r.width * 0.2} cy={top + tall - 4} r="1.8" />
                <circle className="qm-borne" cx={r.x + r.width * 0.5} cy={top + tall - 4} r="1.8" />
                <circle className="qm-borne" cx={r.x + r.width * 0.8} cy={top + tall - 4} r="1.8" />
              </>
            )}
            {m.tipo === 'GUARDA_MOTOR' && (
              <>
                <circle className="qm-knob" cx={r.x + r.width / 2} cy={top + tall * 0.48} r={Math.max(3, Math.min(r.width * 0.22, tall * 0.14))} />
                <circle className="qm-teste" cx={r.x + r.width * 0.3} cy={top + tall * 0.78} r="2" />
                <circle className="qm-led" cx={r.x + r.width * 0.7} cy={top + tall * 0.78} r="2" />
              </>
            )}
            {m.tipo === 'FUSIVEL' && <rect className="qm-fusivel" x={r.x + r.width * 0.3} y={top + tall * 0.24} width={Math.max(2, r.width * 0.4)} height={tall * 0.46} rx="1" />}
            {(m.tipo === 'MEDIDOR' || m.tipo === 'VOLTIMETRO' || m.tipo === 'AMPERIMETRO') && (
              <rect className="qm-lcd" x={r.x + r.width * 0.14} y={top + tall * 0.24} width={Math.max(3, r.width * 0.72)} height={tall * 0.26} rx="1" />
            )}
            {m.tipo === 'TEMPORIZADOR' && <circle className="qm-knob" cx={r.x + r.width / 2} cy={top + tall * 0.48} r={Math.max(3, r.width * 0.24)} />}
            {m.tipo === 'SINALIZADOR' && <circle className={`qm-lente qm-cor-${m.cor ?? 'verde'}`} cx={r.x + r.width / 2} cy={top + tall * 0.48} r={Math.max(3, r.width * 0.3)} />}
            {m.tipo === 'RELE_FALTA_FASE' && (
              <>
                <circle className="qm-led" cx={r.x + r.width * 0.22} cy={top + tall * 0.34} r="2" />
                <circle className="qm-led qm-led-2" cx={r.x + r.width * 0.5} cy={top + tall * 0.34} r="2" />
                <circle className="qm-led qm-led-3" cx={r.x + r.width * 0.78} cy={top + tall * 0.34} r="2" />
              </>
            )}
            {m.tipo === 'BORNE_PASSAGEM' && <rect className={`qm-borne-canal qm-cor-${m.cor ?? 'fase'}`} x={r.x + r.width * 0.36} y={top + tall * 0.2} width={Math.max(2, r.width * 0.28)} height={tall * 0.6} rx="1" />}
            <rect className="qm-etiqueta" x={r.x + 2} y={top + tall * (m.tipo === 'CAIXA_MOLDADA' ? 0.72 : 0.54)} width={Math.max(1, r.width - 4)} height={tall * 0.16} rx="1" />
            {etiqueta !== '' && (
              <text className="qm-etiqueta-txt" x={r.x + r.width / 2} y={top + tall * (m.tipo === 'CAIXA_MOLDADA' ? 0.83 : 0.65)} textAnchor="middle">{etiqueta.length > 8 ? `${etiqueta.slice(0, 7)}…` : etiqueta}</text>
            )}
            {(m.tipo === 'DR2P' || m.tipo === 'DR4P') && <circle className="qm-teste" cx={r.x + r.width - 4.5} cy={top + tall * 0.18} r="2.5" />}
            {m.tipo === 'DPS' && <rect className="qm-janela" x={r.x + r.width / 2 - r.width * 0.25} y={top + tall * 0.20} width={Math.max(2, r.width * 0.5)} height={tall * 0.18} rx="1" />}
            <circle className="qm-borne" cx={r.x + r.width / 2} cy={top + 3} r="2" />
            <circle className="qm-borne" cx={r.x + r.width / 2} cy={top + tall - 3} r="2" />
            {d.fase && <rect className="qm-fase-marca" x={r.x + 0.5} y={top + 0.5} width="2.5" height={Math.min(8, tall * 0.2)} />}
          </g>
        );
      })}
      {pontos.length > 0 && (
        <g className="qint-pontos">
          {pontos.map((pt) => {
            const cx = pt.posicao[0];
            const cy = vista.A - pt.posicao[2];
            const ativo = origemLigacao === pt.id;
            return (
              <circle
                key={pt.id}
                className={`qm-ponto qm-ponto-${pt.papel}${ativo ? ' sel' : ''}`}
                data-ponto-id={pt.id}
                data-papel={pt.papel}
                cx={cx}
                cy={cy}
                r={ativo ? 3 : 1.8}
                role="button"
                tabIndex={0}
                aria-label={pt.nome}
                {...ARRASTO_CIRCULO}
                onDragStart={(e) => {
                  e.dataTransfer?.setData(TIPO_DRAG_PONTO, pt.id);
                  e.dataTransfer?.setData('text/plain', pt.id);
                  ligarPonto(pt);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const origem = e.dataTransfer?.getData(TIPO_DRAG_PONTO);
                  if (origem && origem !== pt.id) ligarPonto(pt);
                }}
                onClick={(e) => { e.stopPropagation(); ligarPonto(pt); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    ligarPonto(pt);
                  }
                }}
              >
                <title>{pt.nome}</title>
              </circle>
            );
          })}
        </g>
      )}
    </svg>
  );
}
