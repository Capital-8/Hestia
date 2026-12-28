import type { ReactElement } from 'react';
import { penMm, type LayerFunction, type PenKey, type PenLayered, type PenTable } from '@hestia/model';
import { fmtNum, useT } from '../../../editor/i18n.ts';
import { categoryLabel } from '../../graphicsLabels.ts';
import { COLUNAS, LINHAS, chaveDa, segue, type TipoEmCamadas } from './penasGrade.ts';

/** 1 mm de papel no desenho. */
const PX = 8;
const L = 500;
const A = 505;

interface Props {
  tabela: PenTable;
  escala: number;
  col: number;
  escolhidas: ReadonlySet<number>;
  tipos: Partial<Record<PenLayered, TipoEmCamadas>>;
  materiais: Readonly<Record<string, { name: string } | undefined>>;
  /** Texto em digitação na linha escolhida. */
  texto: string;
  onEscolher: (col: number, linha: number, estender: boolean) => void;
}

interface Faixa { funcao: LayerFunction; materialId: string; de: number; tam: number }

/** Camadas em pixels: proporção suavizada, para a pintura de milímetros continuar visível ao lado do bloco. */
export function faixasDoTipo(t: TipoEmCamadas, total: number): Faixa[] {
  const pesos = t.layers.map((l) => (l.thickness > 0 ? 0.35 + Math.sqrt(l.thickness * 10) : 0.25));
  const soma = pesos.reduce((s, x) => s + x, 0) || 1;
  let de = 0;
  return t.layers.map((l, i) => {
    const tam = (pesos[i]! / soma) * total;
    const f = { funcao: l.function, materialId: l.materialId, de, tam };
    de += tam;
    return f;
  });
}

const linhaDaFuncao = (f: LayerFunction): number => LINHAS.indexOf(`all.layer.${f}`);
const CONTORNO = LINHAS.indexOf('all.cut');

/** Corte ao lado da grade: um elemento com as camadas do tipo escolhido e os valores, ou todos juntos na coluna "Todos". */
export function PenasCorte(props: Props): ReactElement {
  const { lang } = useT();
  const { col } = props;
  const e = COLUNAS[col]!;
  if (e !== 'all') return <Quadro rotulo={categoryLabel(e, lang)}><Detalhe {...props} elemento={e} /></Quadro>;
  const pecas: Array<{ e: PenLayered; x: number; y: number; comp: number; total: number; giro?: number; tx: number; ty: number }> = [
    { e: 'roof', x: 30, y: 128, comp: 380, total: 86, giro: -13, tx: 330, ty: 26 },
    { e: 'ceiling', x: 162, y: 190, comp: 300, total: 36, tx: 330, ty: 246 },
    { e: 'floor', x: 162, y: 308, comp: 300, total: 60, tx: 330, ty: 298 },
    { e: 'slab', x: 162, y: 368, comp: 300, total: 92, tx: 330, ty: 480 },
    { e: 'wall', x: 42, y: 190, comp: 270, total: 120, tx: 60, ty: 480 },
  ];
  return (
    <Quadro rotulo={pecas.map((x) => categoryLabel(x.e, lang)).join(', ')}>
      {pecas.map((q) => {
        const tipo = props.tipos[q.e];
        if (!tipo) return null;
        return (
          <g key={q.e}>
            <g transform={`${q.giro ? `rotate(${q.giro} ${q.x} ${q.y}) ` : ''}translate(${q.x} ${q.y})`}>
              <Peca {...props} elemento={q.e} tipo={tipo} comp={q.comp} total={q.total} vertical={q.e === 'wall'} naTodos />
            </g>
            <text className="pen-corte-nome" x={q.tx} y={q.ty}>{categoryLabel(q.e, lang)}</text>
          </g>
        );
      })}
    </Quadro>
  );
}

function Quadro({ rotulo, children }: { rotulo: string; children: React.ReactNode }): ReactElement {
  return <svg className="pen-corte" viewBox={`0 0 ${L} ${A}`} role="img" aria-label={rotulo}>{children}</svg>;
}

type PecaProps = Props & { elemento: PenLayered; tipo: TipoEmCamadas; comp: number; total: number; vertical: boolean; naTodos?: boolean };

function Peca({ tabela, escala, escolhidas, elemento, tipo, comp, total, vertical, naTodos, onEscolher }: PecaProps): ReactElement {
  const c = COLUNAS.indexOf(elemento);
  const alvo = naTodos ? 0 : c;
  const mm = (k: PenKey): number => penMm(tabela, k, escala);
  const fs = faixasDoTipo(tipo, total);
  const ret = (de: number, tam: number, folga = 0) => (vertical ? { x: de + folga, y: folga, width: Math.max(1, tam - 2 * folga), height: comp - 2 * folga } : { x: folga, y: de + folga, width: comp - 2 * folga, height: Math.max(1, tam - 2 * folga) });
  const reta = (d: number): string => (vertical ? `M${d} 0V${comp}` : `M0 ${d}H${comp}`);
  const contorno = `${reta(0)}${reta(total)}`;
  return (
    <>
      {fs.map((f, i) => <rect key={i} {...ret(f.de, f.tam)} className={`pen-camada pen-f-${f.funcao}`} onClick={(ev) => onEscolher(alvo, linhaDaFuncao(f.funcao), ev.shiftKey)} />)}
      {fs.map((f, i) => (escolhidas.has(linhaDaFuncao(f.funcao)) ? <rect key={i} {...ret(f.de, f.tam, 4)} className="pen-camada-escolhida" /> : null))}
      {/* Entre duas camadas há uma linha só: a mais grossa das duas. */}
      {fs.slice(1).map((f, i) => <path key={i} d={reta(f.de)} className="pen-traco" strokeWidth={Math.max(mm(`${elemento}.layer.${fs[i]!.funcao}`), mm(`${elemento}.layer.${f.funcao}`)) * PX} />)}
      <path d={contorno} className={escolhidas.has(CONTORNO) ? 'pen-traco escolhido' : 'pen-traco'} strokeWidth={mm(`${elemento}.cut`) * PX} />
      <path d={contorno} className="pen-alvo" onClick={(ev) => onEscolher(alvo, CONTORNO, ev.shiftKey)} />
    </>
  );
}

function Detalhe(props: Props & { elemento: PenLayered }): ReactElement | null {
  const { t, lang } = useT();
  const { elemento, tabela, tipos, materiais, col, escolhidas, texto, onEscolher } = props;
  const tipo = tipos[elemento];
  if (!tipo) return <text className="pen-corte-nome" x={L / 2} y={A / 2} textAnchor="middle">{t('pen_cam_no_type')}</text>;
  const vertical = elemento === 'wall';
  const n = tipo.layers.length + 1;
  const total = Math.min(vertical ? 200 : 260, 60 + tipo.layers.length * 36);
  const x0 = 24;
  const y0 = vertical ? 26 : (A - total) / 2;
  const comp = vertical ? 450 : 225;
  const passo = Math.min(58, (A - 60) / n);
  const ye = (i: number): number => A / 2 - ((n - 1) * passo) / 2 + i * passo;
  const fs = faixasDoTipo(tipo, total);
  const itens = [
    ...fs.map((f) => ({ linha: linhaDaFuncao(f.funcao), nome: materiais[f.materialId]?.name ?? t('pen_cam_layer'), meio: f.de + f.tam / 2 })),
    { linha: CONTORNO, nome: t('pen_cam_outline'), meio: total },
  ];
  return (
    <>
      <g transform={`translate(${x0} ${y0})`}><Peca {...props} tipo={tipo} comp={comp} total={total} vertical={vertical} /></g>
      {itens.map((it, i) => {
        const sel = escolhidas.has(it.linha);
        const y = ye(i);
        const [px, py] = vertical ? [x0 + it.meio, y] : [x0 + comp - 10 - (i % 2) * 14, y0 + it.meio];
        const valor = sel && texto !== '' ? `${texto}|` : fmtNum(tabela.rows[chaveDa(col, it.linha)].mm, 2, lang);
        return (
          <g key={i} className="pen-etiqueta" onClick={(ev) => onEscolher(col, it.linha, ev.shiftKey)}>
            <path d={`M${px} ${py}L${288} ${y}`} />
            <circle cx={px} cy={py} r={3} />
            <rect x={288} y={y - 13} width={204} height={26} rx={3} className={sel ? 'escolhida' : undefined} />
            <text x={296} y={y + 4.5}>{it.nome.length > 23 ? `${it.nome.slice(0, 22)}…` : it.nome}<title>{it.nome}</title></text>
            <text x={485} y={y + 4.5} textAnchor="end" className={segue(tabela, col, it.linha) ? 'pen-num' : 'pen-num propria'}>{valor}</text>
          </g>
        );
      })}
    </>
  );
}
