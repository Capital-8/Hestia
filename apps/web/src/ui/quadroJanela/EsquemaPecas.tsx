import { memo, type ReactElement, type PointerEvent as ReactPointerEvent } from 'react';
import { ehTampaCega, fasesDosPolosDoModulo, prefixoDoBarramento, rotuloDoModulo, type ChegadaQuadro, type ModuloQuadro, type Project } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { LARGURA_POSICAO, type BarraEsquema, type Esquema, type ModuloEsquema } from './esquemaTipos.ts';
import { decimais } from './numero.ts';

/* Peças do desenho da janela: trilhos, módulos (cada tipo com a sua aparência), barras, chegada e saídas. */

const DISJUNTORES = new Set(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'GERAL', 'CAIXA_MOLDADA', 'SECCIONADOR']);

export function cortar(texto: string, largura: number, porLetra = 5.6): string {
  const max = Math.max(2, Math.floor(largura / porLetra));
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

/** Nome em até `maxLinhas` linhas curtas; palavra maior que a linha é abreviada com ponto, nunca some no meio. */
export function linhasDoNome(nome: string, largura: number, maxLinhas = 3, porLetra = 5.3): string[] {
  const max = Math.max(4, Math.floor(largura / porLetra));
  const palavras = nome.split(/\s+/).filter(Boolean).map((p) => (p.length > max ? `${p.slice(0, max - 1)}.` : p));
  const linhas: string[] = [];
  for (const p of palavras) {
    const ultima = linhas[linhas.length - 1];
    if (ultima !== undefined && ultima.length + 1 + p.length <= max) linhas[linhas.length - 1] = `${ultima} ${p}`;
    else linhas.push(p);
  }
  if (linhas.length <= maxLinhas) return linhas;
  // O número no fim do nome é o que separa dois iguais: ele fica na última linha.
  return [...linhas.slice(0, maxLinhas - 1), cortar(linhas.slice(maxLinhas - 1).join(' '), largura, porLetra)];
}

/** Linha que passaria da peça é apertada até caber com folga. */
function Nome({ linhas, x, y, classe, largura, porLetra }: { linhas: readonly string[]; x: number; y: number; classe: string; largura: number; porLetra: number }): ReactElement {
  return <text className={classe} x={x} y={y}>{linhas.map((l, i) => <tspan key={i} x={x} dy={i === 0 ? 0 : 11} {...(l.length * porLetra > largura ? { textLength: largura, lengthAdjust: 'spacingAndGlyphs' as const } : {})}>{l}</tspan>)}</text>;
}

/** Desenho que distingue cada tipo de peça, no meio do módulo. */
function Simbolo({ tipo, cx, y, w, cor }: { tipo: string; cx: number; y: number; w: number; cor: string }): ReactElement | null {
  const meia = Math.min(28, w - 16) / 2;
  if (ehTampaCega(tipo)) return null;
  if (tipo === 'DR2P' || tipo === 'DR4P') {
    return (
      <g>
        <rect className="qmj-alavanca" x={cx - meia} y={y} width={meia * 2} height="12" rx="2" />
        <rect className="qmj-teste" x={cx + meia + 4} y={y} width="13" height="12" rx="2" />
        <text className="qmj-teste-t" x={cx + meia + 10.5} y={y + 9.5}>T</text>
      </g>
    );
  }
  if (tipo === 'DPS') return <rect className="qmj-janela-dps" x={cx - meia} y={y - 4} width={meia * 2} height="18" rx="2" />;
  if (tipo === 'TOMADA_DIN') {
    return (
      <g>
        <circle className="qmj-tomada" cx={cx} cy={y + 6} r="14" />
        <circle className="qmj-furo" cx={cx - 5} cy={y + 6} r="2.6" />
        <circle className="qmj-furo" cx={cx + 5} cy={y + 6} r="2.6" />
      </g>
    );
  }
  if (tipo === 'CONTATOR' || tipo === 'RELE_IMPULSO') {
    return (
      <g>
        <rect className="qmj-bobina" x={cx - meia} y={y - 4} width={meia * 2} height="18" />
        <path className="qmj-traco" d={`M ${cx - meia} ${y + 14} L ${cx + meia} ${y - 4}`} />
      </g>
    );
  }
  if (tipo === 'TEMPORIZADOR' || tipo === 'GUARDA_MOTOR') {
    return (
      <g>
        <circle className="qmj-botao" cx={cx} cy={y + 5} r="12" />
        <path className="qmj-ponteiro" d={`M ${cx} ${y + 5} L ${cx + 7} ${y - 3}`} />
      </g>
    );
  }
  if (tipo === 'SINALIZADOR') return <circle className={`qmj-lente qmj-lente-${cor}`} cx={cx} cy={y + 5} r="11" />;
  if (tipo === 'MEDIDOR' || tipo === 'VOLTIMETRO' || tipo === 'AMPERIMETRO') {
    return (
      <g>
        <rect className="qmj-visor" x={cx - meia - 3} y={y - 5} width={meia * 2 + 6} height="20" rx="2" />
        <text className="qmj-visor-t" x={cx} y={y + 9}>{tipo === 'MEDIDOR' ? 'kWh' : tipo === 'VOLTIMETRO' ? 'V' : 'A'}</text>
      </g>
    );
  }
  if (tipo === 'FUSIVEL') {
    return (
      <g>
        <rect className="qmj-fusivel" x={cx - 6} y={y - 9} width="12" height="28" rx="2" />
        <path className="qmj-traco" d={`M ${cx} ${y - 14} V ${y + 24}`} />
      </g>
    );
  }
  if (tipo === 'RELE_FALTA_FASE') {
    return <g>{[-10, 0, 10].map((dx, i) => <circle key={dx} className={`qmj-led qmj-led-${i}`} cx={cx + dx} cy={y + 5} r="3.5" />)}</g>;
  }
  if (tipo === 'BORNE_PASSAGEM') return <rect className="qmj-passagem" x={cx - 7} y={y - 14} width="14" height="42" rx="2" />;
  return <rect className="qmj-alavanca" x={cx - meia} y={y} width={meia * 2} height="12" rx="2" />;
}

export interface ModuloDesenhoProps {
  item: ModuloEsquema;
  modulo: ModuloQuadro;
  projeto: Project;
  selecionado: boolean;
  alerta: boolean;
  /** Número do circuito: o mesmo das etiquetas da porta e do diagrama. */
  numero?: number | undefined;
  onPointerDown: (e: ReactPointerEvent<SVGGElement>, id: string) => void;
}

export const ModuloDesenho = memo(function ModuloDesenho({ item, modulo, projeto, selecionado, alerta, numero, onPointerDown }: ModuloDesenhoProps): ReactElement {
  const { t } = useT();
  const { x, y, w, h, tipo } = item;
  const cx = x + w / 2;
  const tampa = ehTampaCega(tipo);
  const nome = tampa ? (modulo.rotulo?.trim() || t('qx_tipo_CEGO')) : rotuloDoModulo(projeto, modulo);
  const nomeDoTipo = t(`qx_tipo_${tampa ? 'CEGO' : tipo}` as keyof Dict);
  const dr = tipo === 'DR2P' || tipo === 'DR4P';
  const corrente = tampa || tipo === 'BORNE_PASSAGEM' ? '' : DISJUNTORES.has(tipo) ? `${modulo.curva ?? 'C'}${modulo.corrente}` : `${modulo.corrente} ${tipo === 'DPS' ? 'kA' : 'A'}`;
  const fases = tipo === '1P' || tipo === '2P' || tipo === '3P' || tipo === '1P_N' ? fasesDosPolosDoModulo(modulo).filter((f) => f !== 'N').map((f) => `L${'RST'.indexOf(f) + 1}`).join('+') : '';
  const sigla = tipo === 'DR2P' || tipo === 'DR4P' ? 'DR' : tipo === 'DPS' ? 'DPS' : tipo === 'GERAL' || tipo === 'CAIXA_MOLDADA' ? t('qmj_sigla_geral') : '';
  return (
    <g
      className={`qmj-modulo qmj-t-${tipo}${tampa ? ' qmj-tampa' : ''}${selecionado ? ' sel' : ''}${alerta ? ' alerta' : ''}`}
      data-modulo-id={modulo.id}
      data-tipo={tipo}
      onPointerDown={(e) => onPointerDown(e, modulo.id)}
    >
      <title>{`${numero !== undefined ? `${numero} · ` : ''}${nome} · ${nomeDoTipo}${corrente ? ` · ${corrente}` : ''}${fases ? ` · ${fases}` : ''}`}</title>
      <rect className="qmj-corpo" x={x + 1.5} y={y} width={w - 3} height={h} rx="4" />
      {sigla !== '' && <text className="qmj-sigla" x={cx} y={y + 31}>{cortar(sigla, w, 7)}</text>}
      <Simbolo tipo={tipo} cx={cx} y={y + 46} w={w} cor={modulo.cor ?? 'verde'} />
      {corrente !== '' && <text className="qmj-corrente" x={cx} y={y + (dr ? 88 : 76)}>{corrente}</text>}
      <Nome classe="qmj-nome" x={cx} y={tampa ? y + h / 2 : y + (dr ? 102 : 91)} linhas={linhasDoNome(nome, w - 4, dr ? 1 : 3, 4.7)} largura={w - 10} porLetra={4.7} />
      {numero !== undefined && <text className="qmj-numero" x={cx} y={y + 39}>{numero}</text>}
      {dr && <text className="qmj-sensibilidade" x={cx} y={y + 72}>30 mA</text>}
      {fases !== '' && <text className="qmj-fase" x={cx} y={y + h - 21}>{fases}</text>}
    </g>
  );
});

export const Trilhos = memo(function Trilhos({ esquema }: { esquema: Esquema }): ReactElement {
  return (
    <g>
      {esquema.trilhos.map((tr) => (
        <g key={tr.numero} data-trilho={tr.numero}>
          <rect className="qmj-trilho" x={tr.x - 8} y={tr.y + tr.h / 2 - 16} width={tr.w + 16} height="32" rx="3" />
          {Array.from({ length: tr.comprimento }, (_, i) => (
            <rect key={i} className="qmj-vaga" data-vaga={`${tr.numero}:${i}`} x={tr.x + i * LARGURA_POSICAO + 2} y={tr.y + 2} width={LARGURA_POSICAO - 4} height={tr.h - 4} rx="3" />
          ))}
        </g>
      ))}
    </g>
  );
});

export const Barras = memo(function Barras({ barras }: { barras: readonly BarraEsquema[] }): ReactElement {
  return (
    <g>
      {barras.map((b) => (
        <g key={b.id} data-barramento-id={b.id}>
          <rect className={`qmj-barra qmj-barra-${b.funcao === 'neutro' || b.funcao === 'terra' ? b.funcao : 'fase'}`} x={b.x} y={b.y} width={b.w} height={b.h} rx="3" />
        </g>
      ))}
    </g>
  );
});

/** Nomes dos trilhos e das barras, desenhados por cima dos fios para nunca ficarem riscados. */
export const Rotulos = memo(function Rotulos({ esquema }: { esquema: Esquema }): ReactElement {
  const { t } = useT();
  return (
    <g className="qmj-rotulos">
      {esquema.trilhos.map((tr) => (
        <text key={tr.numero} className="qmj-rotulo-faixa" x={tr.x - 12} y={tr.y + 12} textAnchor="end">{t('qx_trilho', { n: tr.numero })}</text>
      ))}
      {esquema.barras.map((b) => (
        <text key={b.id} className="qmj-rotulo-faixa" x={b.x + b.w + 8} y={b.y + 13}>
          {b.rotulo || (b.funcao === 'neutro' ? t('qmj_barra_neutro') : b.funcao === 'terra' ? t('qmj_barra_terra') : `${t('qmj_barra')} ${prefixoDoBarramento(b.funcao)}`)}{b.indice !== undefined ? ` ${b.indice}` : ''}
        </text>
      ))}
    </g>
  );
});

export function Chegada({ esquema, chegada, titulo }: { esquema: Esquema; chegada: ChegadaQuadro; titulo: keyof Dict }): ReactElement {
  const { t } = useT();
  const c = esquema.chegada;
  // Chegando pela direita, o nome fica do lado de dentro para não sair do desenho.
  const dentro = chegada.lado === 'direita';
  const nomeX = dentro ? c.x - 8 : c.x + c.w + 8;
  const ancora = dentro ? 'end' : 'start';
  return (
    <g className="qmj-chegada" data-chegada={chegada.lado}>
      <rect className="qmj-caixa-chegada" x={c.x} y={c.y} width={c.w} height={c.h} rx="6" />
      <text className="qmj-rotulo-faixa" x={nomeX} y={c.y + 20} textAnchor={ancora}>{t(titulo)}</text>
      <text className="qmj-sub" x={nomeX} y={c.y + 36} textAnchor={ancora}>{`${t(`qmj_lado_${chegada.lado}` as keyof Dict)} · ${chegada.fases}F+N+T · ${decimais(chegada.secaoFaseMm2, t)} mm²`}</text>
    </g>
  );
}

export function Saidas({ esquema, projeto, numeros }: { esquema: Esquema; projeto: Project; numeros: ReadonlyMap<string, number> }): ReactElement {
  const { t } = useT();
  return (
    <g>
      {esquema.saidas.map((s) => (
        <g key={s.moduloId} className="qmj-saida" data-saida={s.circuitoId}>
          <rect className="qmj-caixa-saida" x={s.x} y={s.y} width={s.w} height={s.h} rx="6" />
          <title>{`${numeros.get(s.circuitoId) ?? ''} · ${projeto.circuitosEletricos?.[s.circuitoId]?.nome ?? s.circuitoId}`}</title>
          {numeros.has(s.circuitoId) && <text className="qmj-saida-numero" x={s.x + s.w / 2} y={s.y + s.h - 40}>{numeros.get(s.circuitoId)}</text>}
          <Nome classe="qmj-saida-nome" x={s.x + s.w / 2} y={s.y + s.h - 28} linhas={linhasDoNome(projeto.circuitosEletricos?.[s.circuitoId]?.nome ?? s.circuitoId, s.w - 6, 2, 5.9)} largura={s.w - 8} porLetra={5.9} />
          <text className="qmj-sub qmj-meio" x={s.x + s.w / 2} y={s.y + s.h - 6}>{s.eletroduto ? t('qmj_eletroduto_n', { n: s.eletroduto.toUpperCase() }) : t('qmj_eletroduto_sem')}</text>
        </g>
      ))}
    </g>
  );
}
