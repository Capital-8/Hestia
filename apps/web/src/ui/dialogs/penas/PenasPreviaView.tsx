import { useMemo, useState, type ReactElement } from 'react';
import { PEN_FUNCTIONS, PEN_KEYS, PEN_LAYERED, functionLabels, type PenKey, type PenTable } from '@hestia/model';
import { fmtNum, useT, type Dict } from '../../../editor/i18n.ts';
import { Botao, Dica, Segmentado } from '../../kit/index.ts';
import { PEN_ALL_ROWS, PEN_PREVIEW_SCALES, type PenCol } from './penasModel.ts';
import { PREVIA_PX_POR_MM, folhaDeTesteSvg, previaDeLinhas } from './penasPrevia.ts';
import { categoryLabel } from '../../graphicsLabels.ts';

/** Imprime a folha de teste: um quadro oculto recebe o SVG em mm de papel e chama a impressão do navegador. */
function imprimirSvg(svg: string): void {
  const quadro = document.createElement('iframe');
  quadro.className = 'km-sr-only';
  document.body.appendChild(quadro);
  const doc = quadro.contentDocument;
  if (!doc) { quadro.remove(); return; }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:10mm}body{margin:0}</style></head><body>${svg}</body></html>`);
  doc.close();
  quadro.contentWindow?.focus();
  quadro.contentWindow?.print();
  setTimeout(() => quadro.remove(), 2000);
}

/**
 * Prévia ao vivo (parede com camadas, porta, hachura, eixo, projeção, tracejado e cota) com troca de escala, e a folha de
 * teste de impressão (uma amostra por linha, em mm reais). Usa a mesma conta do desenho: `penMm` e a regra da divisa.
 */
export function PenasPreviaView({ table, escalaInicial }: { table: PenTable; escalaInicial: number }): ReactElement {
  const { t, lang } = useT();
  const [escala, setEscala] = useState<number>(PEN_PREVIEW_SCALES.includes(escalaInicial as never) ? escalaInicial : 100);
  const [folha, setFolha] = useState(false);
  const previa = useMemo(() => previaDeLinhas(table, escala), [table, escala]);
  const nomes = useMemo(() => {
    const out = {} as Record<PenKey, string>;
    for (const r of PEN_ALL_ROWS) {
      const base = r.categoria ? categoryLabel(r.categoria, lang) : t(r.rotulo!);
      for (const [col, k] of Object.entries(r.cells) as Array<[string, PenKey]>) out[k] = r.categoria ? `${base}, ${t(COL_KEY[col as PenCol])}` : base;
    }
    const funcoes = functionLabels(lang);
    for (const e of PEN_LAYERED) for (const f of PEN_FUNCTIONS) out[`${e}.layer.${f}`] = `${categoryLabel(e, lang)}, ${funcoes[f]}`;
    for (const k of PEN_KEYS) out[k] ??= k;
    return out;
  }, [lang, t]);
  const svg = useMemo(() => folhaDeTesteSvg(table, escala, nomes, t('pen_prev_sheet'), (n) => fmtNum(n, 2, lang)), [table, escala, nomes, t, lang]);
  return (
    <div className="pen-previa">
      <div className="km-row">
        <Segmentado
          ariaLabel={t('pen_prev_scale')}
          value={String(escala)}
          onChange={(v) => setEscala(Number(v))}
          opcoes={PEN_PREVIEW_SCALES.map((s) => ({ valor: String(s), rotulo: `1:${s}` }))}
        />
      </div>
      {folha ? (
        <>
          <div className="pen-folha" dangerouslySetInnerHTML={{ __html: svg }} />
          <Dica>{t('pen_prev_sheet_note')}</Dica>
          <div className="km-row">
            <Botao variante="primary" onClick={() => imprimirSvg(svg)}>{t('pen_prev_print')}</Botao>
            <Botao onClick={() => setFolha(false)}>{t('pen_prev_back')}</Botao>
          </div>
        </>
      ) : (
        <>
          <svg className="pen-previa-svg" viewBox={`0 0 ${previa.largura} ${previa.altura}`} role="img" aria-label={t('pen_prev_title')}>
            {previa.linhas.map((l, i) => (
              <path
                key={`${l.key}-${i}`}
                d={l.d}
                fill="none"
                stroke={l.color ?? 'currentColor'}
                strokeWidth={l.mm * PREVIA_PX_POR_MM}
                strokeDasharray={l.dash.length ? l.dash.map((x) => x * PREVIA_PX_POR_MM).join(' ') : undefined}
                data-pen={l.key}
                data-mm={l.mm}
              />
            ))}
          </svg>
          <Dica>{t('pen_prev_note')}</Dica>
          <div className="km-row">
            <Botao onClick={() => setFolha(true)}>{t('pen_prev_sheet')}</Botao>
          </div>
        </>
      )}
    </div>
  );
}

const COL_KEY: Record<PenCol, keyof Dict> = { cut: 'pen_col_cut', inner: 'pen_col_inner', view: 'pen_col_view', elev: 'pen_col_elev', value: 'pen_col_value' };
