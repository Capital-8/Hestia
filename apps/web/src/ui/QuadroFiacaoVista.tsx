import type { ReactElement } from 'react';
import type { VistaFrontalFiacao } from '@hestia/model';
import { useT } from '../editor/i18n.ts';

/*
 * Vista frontal 2D da fiação (ficha elet-quadro-fiacao): desenha os módulos, os barramentos e TODOS os fios com a
 * MESMA rota do 3D, cada fio com número/etiqueta nas duas pontas. Só SVG com classes do CSS do painel; sem estilo solto.
 */

interface Props {
  vista: VistaFrontalFiacao;
  destaque?: ReadonlySet<string>;
  onSelecionarFio?: (fioId: string) => void;
}

function caminhoDoFio(pts: ReadonlyArray<readonly [number, number]>, raios: readonly number[], A: number): string {
  if (pts.length === 0) return '';
  const p2 = pts.map(([x, z]) => ({ x, y: A - z }));
  if (p2.length === 1) return `M ${p2[0]!.x} ${p2[0]!.y}`;
  if (p2.length === 2) return `M ${p2[0]!.x} ${p2[0]!.y} L ${p2[1]!.x} ${p2[1]!.y}`;
  let d = `M ${p2[0]!.x} ${p2[0]!.y}`;
  for (let i = 1; i < p2.length - 1; i++) {
    const a = p2[i - 1]!;
    const b = p2[i]!;
    const c = p2[i + 1]!;
    const v1x = b.x - a.x, v1y = b.y - a.y;
    const v2x = c.x - b.x, v2y = c.y - b.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) { d += ` L ${b.x} ${b.y}`; continue; }
    const r = Math.min(Math.max(0, raios[i - 1] ?? 0), l1 * 0.45, l2 * 0.45);
    if (r <= 0.05) { d += ` L ${b.x} ${b.y}`; continue; }
    const p1 = { x: b.x - (v1x / l1) * r, y: b.y - (v1y / l1) * r };
    const p3 = { x: b.x + (v2x / l2) * r, y: b.y + (v2y / l2) * r };
    d += ` L ${p1.x} ${p1.y} Q ${b.x} ${b.y} ${p3.x} ${p3.y}`;
  }
  const u = p2[p2.length - 1]!;
  d += ` L ${u.x} ${u.y}`;
  return d;
}

export function QuadroFiacaoVista({ vista, destaque, onSelecionarFio }: Props): ReactElement {
  const { t } = useT();
  const A = vista.A;
  const temDestaque = !!destaque && destaque.size > 0;
  return (
    <svg
      className="qp-vista qf-vista"
      viewBox={`0 0 ${vista.L} ${A}`}
      role="img"
      aria-label={t('qfi_vista')}
      data-vista-fiacao="quadro"
    >
      <rect className="qf-fundo" x="0" y="0" width={vista.L} height={A} rx="6" />
      {vista.trilhos.map((tr) => (
        <rect
          key={`trilho-${tr.id}`}
          className="qf-trilho"
          x={tr.rect.x}
          y={A - (tr.rect.z + tr.rect.altura)}
          width={tr.rect.largura}
          height={tr.rect.altura}
          rx="2"
        />
      ))}
      {vista.barramentos.map((b) => (
        <g key={`barra-${b.id}`}>
          <rect
            className={`qf-barra qf-barra-${b.funcao === 'equipotencial' ? 'ponte' : b.funcao === 'fase' ? 'faseR' : b.funcao}`}
            x={b.rect.x}
            y={A - (b.rect.z + b.rect.altura)}
            width={b.rect.largura}
            height={b.rect.altura}
            rx="1.5"
          />
          <title>{b.rotulo}</title>
        </g>
      ))}
      {vista.fios.map((f) => {
        const d = caminhoDoFio(f.rota.pontos2d, f.rota.raios, A);
        const apagado = temDestaque && !destaque!.has(f.fio.id);
        const destacado = temDestaque && destaque!.has(f.fio.id);
        const classe = `qf-fio ${f.classeCor}${destacado ? ' qf-fio-destacado' : ''}${apagado ? ' qf-fio-apagado' : ''}`;
        if (d === '') return null;
        return (
          <g
            key={`fio-${f.fio.id}`}
            className="qf-fio-grupo"
            data-fio-id={f.fio.id}
            data-funcao={f.funcao}
            data-secao={f.secaoMm2}
            onClick={() => onSelecionarFio?.(f.fio.id)}
          >
            <title>{`${f.etiqueta} · ${f.deRotulo} → ${f.paraRotulo}`}</title>
            <path className={classe} d={d} fill="none" />
            <circle className={`qf-ponteira qf-ponteira-${f.ponteira.cor}`} cx={f.rotuloDe.x} cy={A - f.rotuloDe.z} r="1.4" />
            <circle className={`qf-ponteira qf-ponteira-${f.ponteira.cor}`} cx={f.rotuloPara.x} cy={A - f.rotuloPara.z} r="1.4" />
            <text
              className="qf-fio-rotulo"
              x={f.rotuloDe.x}
              y={A - f.rotuloDe.z - 1.8}
              textAnchor="middle"
            >{f.etiqueta}</text>
            <text
              className="qf-fio-rotulo"
              x={f.rotuloPara.x}
              y={A - f.rotuloPara.z - 1.8}
              textAnchor="middle"
            >{f.etiqueta}</text>
          </g>
        );
      })}
      {vista.modulos.map((m) => (
        <g key={`mod-${m.moduloId}`} className={`qf-modulo qf-modulo-${m.tipo}`} data-modulo-id={m.moduloId}>
          <rect
            className="qf-modulo-corpo"
            x={m.xInicioMm}
            y={A - (m.zCentroMm + m.alturaMm / 2)}
            width={m.larguraMm}
            height={m.alturaMm}
            rx="1.5"
          />
          <text
            className="qf-modulo-rotulo"
            x={m.xCentroMm}
            y={A - (m.zCentroMm + m.alturaMm / 2) + 6}
            textAnchor="middle"
          >{m.etiqueta.length > 8 ? m.etiqueta.slice(0, 7) : m.etiqueta}</text>
        </g>
      ))}
    </svg>
  );
}
