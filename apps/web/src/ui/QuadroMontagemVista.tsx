import { useMemo, type DragEvent, type ReactElement, type SVGProps } from 'react';
import { rotuloDoModulo, vistaFrontalDoQuadro, type Component, type ModuloQuadro, type Project } from '@hestia/model';
import { useT } from '../editor/i18n.ts';

/*
 * Vista frontal 2D da montagem do quadro (ficha elet-quadro-montagem): trilhos, barramento pente em cobre,
 * barramentos N e PE e módulos com alavanca, janela de identificação (nome do circuito), botão de teste do DR,
 * janela do DPS e bornes de parafuso. Só desenha o layout puro de `vistaFrontalDoQuadro`; a interação (arrastar,
 * soltar, selecionar) é repassada ao painel. Sem estilo solto: tudo por classes em `quadroPropriedades.css`.
 */

export interface QuadroMontagemVistaProps {
  projeto: Project;
  componente: Component;
  selecionadoId?: string | null;
  onSelecionar?: (moduloId: string) => void;
  onSoltarCatalogo?: (catalogoId: string, trilho: number, slot: number) => void;
  onSoltarModulo?: (moduloId: string, trilho: number, slot: number) => void;
}

export const TIPO_DRAG_MODULO = 'application/x-hestia-modulo';
export const TIPO_DRAG_CATALOGO = 'application/x-hestia-catalogo';

const ARRASTO_SVG = { draggable: true } as unknown as SVGProps<SVGGElement>;

function slotDoEvento(e: DragEvent<SVGGElement>, posicoesPorTrilho: number): number {
  const r = e.currentTarget.getBoundingClientRect();
  if (!(r.width > 0)) return 0;
  const rel = Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width));
  return Math.max(0, Math.min(posicoesPorTrilho - 1, Math.floor(rel * posicoesPorTrilho)));
}

/** Retângulo de um módulo no SVG (y cresce para baixo; o modelo usa z a partir da base). */
function retangulo(x: number, zBase: number, largura: number, altura: number, A: number): { x: number; y: number; width: number; height: number } {
  return { x, y: A - (zBase + altura), width: largura, height: altura };
}

export function QuadroMontagemVista({ projeto, componente, selecionadoId = null, onSelecionar, onSoltarCatalogo, onSoltarModulo }: QuadroMontagemVistaProps): ReactElement {
  const { t } = useT();
  const vista = useMemo(() => vistaFrontalDoQuadro(projeto, componente), [projeto, componente]);
  const modulos = useMemo(() => componente.modulos ?? [], [componente]);
  const porId = useMemo(() => new Map(modulos.map((m) => [m.id, m] as const)), [modulos]);
  const trilhos = vista.trilhosGeo;

  const soltar = (e: DragEvent<SVGGElement>, trilho: number): void => {
    e.preventDefault();
    const slot = slotDoEvento(e, vista.posicoesPorTrilho);
    const moduloId = e.dataTransfer?.getData(TIPO_DRAG_MODULO) || e.dataTransfer?.getData('text/plain');
    const catalogoId = e.dataTransfer?.getData(TIPO_DRAG_CATALOGO);
    if (moduloId && modulos.some((m) => m.id === moduloId)) {
      onSoltarModulo?.(moduloId, trilho, slot);
      return;
    }
    if (catalogoId) onSoltarCatalogo?.(catalogoId, trilho, slot);
  };

  const rotulo = (m: ModuloQuadro): string => rotuloDoModulo(projeto, m);

  return (
    <svg className="qp-vista" viewBox={`0 0 ${vista.L} ${vista.A}`} role="img" aria-label={t('qx_vista_frontal')} data-vista-frontal="quadro">
      <title>{t('qx_barras_n_pe')}</title>
      <title>{t('qx_pente')}</title>
      <rect className="qm-fundo" x="0" y="0" width={vista.L} height={vista.A} rx="8" />
      {trilhos.map((tgeo) => {
        const r = retangulo(tgeo.x, tgeo.z, tgeo.largura, tgeo.altura, vista.A);
        return (
          <g
            key={`trilho-${tgeo.trilho}`}
            className="qm-trilho-grupo"
            data-trilho={tgeo.trilho}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => soltar(e, tgeo.trilho)}
          >
            <rect className="qm-trilho" x={r.x} y={r.y} width={r.width} height={r.height} rx="3" />
            <text className="qm-trilho-rotulo" x={r.x + 2} y={r.y - 3}>{t('qx_trilho', { n: tgeo.trilho })}</text>
          </g>
        );
      })}
      {vista.pentes.map((p) => {
        const r = retangulo(p.x, p.z, p.largura, p.altura, vista.A);
        return <rect key={`pente-${p.trilho}`} className="qm-pente" data-pente={p.trilho} x={r.x} y={r.y} width={r.width} height={r.height} rx="2" />;
      })}
      <rect className="qm-barra-neutro" x={vista.barramentoNeutro.x} y={vista.A - (vista.barramentoNeutro.z + vista.barramentoNeutro.altura)} width={vista.barramentoNeutro.largura} height={vista.barramentoNeutro.altura} rx="1" />
      <text className="qm-barra-rotulo" x={vista.barramentoNeutro.x + 4} y={vista.A - vista.barramentoNeutro.z - 4}>N</text>
      <rect className="qm-barra-terra" x={vista.barramentoTerra.x} y={vista.A - (vista.barramentoTerra.z + vista.barramentoTerra.altura)} width={vista.barramentoTerra.largura} height={vista.barramentoTerra.altura} rx="1" />
      <text className="qm-barra-rotulo" x={vista.barramentoTerra.x + 4} y={vista.A - vista.barramentoTerra.z - 4}>PE</text>
      {vista.modulos.map((d) => {
        const m = porId.get(d.moduloId);
        if (!m) return null;
        const r = retangulo(d.xInicioMm, d.zCentroMm - d.alturaMm / 2, d.larguraMm, d.alturaMm, vista.A);
        const etiqueta = rotulo(m);
        const selecionado = selecionadoId === m.id;
        const classe = `qm-modulo qm-tipo-${m.tipo}${selecionado ? ' sel' : ''} qm-curva-${d.curva} ${d.ligado ? 'on' : 'off'}${d.fase ? ` qm-fase-${d.fase}` : ''}`;
        const largAlav = Math.max(4, d.larguraMm - 6);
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
            data-cor={m.cor ?? ''}
            {...ARRASTO_SVG}
            onDragStart={(e) => {
              e.dataTransfer?.setData(TIPO_DRAG_MODULO, m.id);
              e.dataTransfer?.setData('text/plain', m.id);
            }}
            onClick={() => onSelecionar?.(m.id)}
          >
            <title>{`${etiqueta || m.id} · ${m.tipo} · ${m.corrente} A · ${d.curva}`}</title>
            <rect className="qm-corpo" x={r.x + 0.5} y={r.y + 0.5} width={Math.max(1, r.width - 1)} height={Math.max(1, r.height - 1)} rx="2" />
            {!custom && <rect className="qm-alavanca" x={r.x + (r.width - largAlav) / 2} y={top + tall * 0.30} width={largAlav} height={tall * 0.14} rx="1.5" />}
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
    </svg>
  );
}
