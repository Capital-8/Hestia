import type { ReactElement } from 'react';
import type { VistaFrontalFiacao } from '@hestia/model';
import { useT } from '../editor/i18n.ts';

/*
 * Vista frontal 2D da fiação (fichas elet-quadro-fiacao e quadro-ligacoes-visiveis): tocos de eletroduto, módulos,
 * barramentos e TODOS os fios com a MESMA rota do 3D, com o número do circuito nas duas pontas. Escolher um condutor
 * destaca o caminho inteiro e esmaece os outros. Só SVG com classes do CSS do painel; sem estilo solto.
 */

interface Props {
  vista: VistaFrontalFiacao;
  destaque?: ReadonlySet<string>;
  onSelecionarFio?: (fioId: string) => void;
  onSelecionarModulo?: (moduloId: string) => void;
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

/** Nome do módulo quando cabe; no módulo estreito, o número do circuito. */
function rotuloNoModulo(etiqueta: string, cabe: number): string {
  return etiqueta.length <= cabe ? etiqueta : (/\d+/.exec(etiqueta)?.[0] ?? etiqueta.slice(0, cabe));
}

export function QuadroFiacaoVista({ vista, destaque, onSelecionarFio, onSelecionarModulo }: Props): ReactElement {
  const { t } = useT();
  const A = vista.A;
  const temDestaque = !!destaque && destaque.size > 0;
  return (
    <svg
      className="qp-vista qf-vista"
      viewBox={`-8 -8 ${vista.L + 16} ${A + 16}`}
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
      {vista.tocos.map((toco) => {
        const vertical = toco.face === 'cima' || toco.face === 'baixo';
        const x = vertical ? toco.x - toco.largura / 2 : toco.face === 'esquerda' ? toco.x - 6 : toco.x;
        const y = A - (vertical ? (toco.face === 'cima' ? toco.z + 6 : toco.z) : toco.z + toco.largura / 2);
        return (
          <g key={`toco-${toco.id}`} data-toco={toco.id}>
            <rect
              className={toco.alimentacao ? 'qf-toco qf-toco-alimentacao' : 'qf-toco'}
              x={x}
              y={y}
              width={vertical ? toco.largura : 6}
              height={vertical ? 6 : toco.largura}
              rx="1"
            />
            <title>{toco.alimentacao ? t('qfi_toco_alimentacao') : toco.texto}</title>
          </g>
        );
      })}
      {vista.modulos.map((m) => (
        <g key={`mod-${m.moduloId}`} className={`qf-modulo qf-modulo-${m.tipo}`} data-modulo-id={m.moduloId} onClick={() => onSelecionarModulo?.(m.moduloId)}>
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
            y={A - m.zCentroMm}
            textAnchor="middle"
          >{rotuloNoModulo(m.etiqueta, Math.max(2, Math.floor(m.larguraMm / 2.8)))}</text>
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
            data-destaque={destacado ? 'sim' : apagado ? 'nao' : undefined}
            onClick={() => onSelecionarFio?.(f.fio.id)}
          >
            <title>{`${f.etiqueta} · ${f.deRotulo} → ${f.paraRotulo}`}</title>
            <path className={classe} d={d} fill="none" />
            <circle className={`qf-ponteira qf-ponteira-${f.fio.ponteira?.cor ?? f.cor}`} cx={f.rotuloDe.x} cy={A - f.rotuloDe.z} r="1.4" />
            <circle className={`qf-ponteira qf-ponteira-${f.fio.ponteira?.cor ?? f.cor}`} cx={f.rotuloPara.x} cy={A - f.rotuloPara.z} r="1.4" />
          </g>
        );
      })}
      {vista.pentes.map((b) => {
        const apagado = temDestaque && !destaque!.has(b.id);
        const destacado = temDestaque && destaque!.has(b.id);
        return (
          <g
            key={b.id}
            className={`qf-pente qm-fio-cor-${b.cor}${destacado ? ' qf-pente-destacado' : ''}${apagado ? ' qf-fio-apagado' : ''}`}
            data-pente-id={b.id}
            data-destaque={destacado ? 'sim' : apagado ? 'nao' : undefined}
            onClick={() => onSelecionarFio?.(b.alimentador)}
          >
            <line className="qf-pente-barra" x1={b.x0} y1={A - b.z} x2={b.x1} y2={A - b.z} />
            {b.dentes.map((q) => <line key={q.fioId} className="qf-pente-dente" x1={q.x} y1={A - b.z} x2={q.x} y2={A - q.z} />)}
          </g>
        );
      })}
      {vista.anilhas.map((a, i) => {
        const apagado = temDestaque && !destaque!.has(a.fioId);
        const largura = a.texto.length * 2.6 + 1.6;
        return (
          <g
            key={`anilha-${a.fioId}-${i}`}
            className={apagado ? 'qf-anilha qf-anilha-apagada' : 'qf-anilha'}
            data-anilha={a.fioId}
            onClick={() => onSelecionarFio?.(a.fioId)}
          >
            <rect className="qf-anilha-fundo" x={a.x - largura / 2} y={A - a.z - 2.6} width={largura} height={5.2} rx="1" />
            <text className="qf-anilha-numero" x={a.x} y={A - a.z + 1.5} textAnchor="middle">{a.texto}</text>
          </g>
        );
      })}
      {vista.tocos.map((toco) => {
        const rotulo = toco.alimentacao ? t('qfi_toco_alimentacao') : toco.texto;
        if (rotulo === '') return null;
        const x = toco.face === 'esquerda' ? toco.x - 3 : toco.face === 'direita' ? toco.x + 3 : toco.x;
        const z = toco.face === 'cima' ? toco.z + 8 : toco.face === 'baixo' ? toco.z - 5 : toco.z + toco.largura / 2 + 2;
        return (
          <text key={`toco-rotulo-${toco.id}`} className="qf-toco-rotulo" x={x} y={A - z} textAnchor="middle">{rotulo}</text>
        );
      })}
    </svg>
  );
}
