import type { ReactElement } from 'react';
import { compositionCells, openingCompositionOf, type CellContent, type OpeningFamilyId, type OpeningGlassKind, type OpeningType } from '@hestia/model';
import { useT, type Dict } from '../../../../editor/i18n.ts';
import { Alternar, CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { GLASS_KINDS } from '../openingTypeControls.ts';
import {
  comFamilia,
  defineConteudo,
  defineLuz,
  familiasDoTipo,
  tamanhoDaCelula,
  conteudoPadrao,
  type LeafContent,
  type TipoConteudo,
} from './compositionControls.ts';

const TIPOS: ReadonlyArray<readonly [TipoConteudo, keyof Dict]> = [
  ['leaf', 'dlo_o_content_leaf'],
  ['glass', 'dlo_o_content_glass'],
  ['panel', 'dlo_o_cell_panel'],
  ['louver', 'dlo_o_content_louver'],
];

interface Props {
  d: OpeningType;
  onChange: (next: OpeningType) => void;
  cellId: string;
}

/** Editor da célula selecionada: conteúdo, luz (ou preenche) e as opções do conteúdo. A validação fica no painel. */
export function CellEditor({ d, onChange, cellId }: Props): ReactElement | null {
  const { t } = useT();
  const c = openingCompositionOf(d);
  const cell = compositionCells(c).find((x) => x.id === cellId);
  if (!cell) return null;
  const conteudo: CellContent = cell.content;
  const medida = tamanhoDaCelula(c, cell.id);

  return (
    <>
      <LinhaCampo rotulo={t('dlo_cell_content')} id="cel-conteudo">
        <Lista id="cel-conteudo" value={conteudo.kind} onChange={(v) => onChange(defineConteudo(d, cell.id, conteudoPadrao(d, v as TipoConteudo)))} opcoes={TIPOS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
      </LinhaCampo>
      {medida ? (
        <>
          <LinhaCampo rotulo={t('dlo_cell_size')} id="cel-medida">
            <Lista id="cel-medida" value={medida.mode} onChange={(v) => onChange(defineLuz(d, cell.id, v === 'fill' ? { mode: 'fill' } : { mode: 'fixed', value: 0.4 }))} opcoes={[
              { valor: 'fixed', rotulo: t('dlo_o_cell_size_fixed') },
              { valor: 'fill', rotulo: t('dlo_o_cell_size_fill') },
            ]} />
          </LinhaCampo>
          {medida.mode === 'fixed' ? (
            <LinhaCampo rotulo={t('dlo_cell_width')} id="cel-luz">
              <CampoNumero id="cel-luz" value={medida.value} quantity="smallLength" min={0.01} onCommit={(v) => onChange(defineLuz(d, cell.id, { mode: 'fixed', value: v }))} />
            </LinhaCampo>
          ) : null}
        </>
      ) : null}
      {conteudo.kind === 'leaf' ? <LeafRows d={d} onChange={onChange} cellId={cell.id} content={conteudo} /> : null}
      {conteudo.kind === 'glass' ? (
        <LinhaCampo rotulo={t('dlo_f_glass_kind')} id="cel-vidro">
          <Lista
            id="cel-vidro"
            value={conteudo.glass.kind}
            onChange={(v) => onChange(defineConteudo(d, cell.id, { ...conteudo, glass: { ...conteudo.glass, kind: v as OpeningGlassKind } }))}
            opcoes={GLASS_KINDS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))}
          />
        </LinhaCampo>
      ) : null}
      {conteudo.kind === 'panel' ? (
        <LinhaCampo rotulo={t('dlo_cell_panel_thickness')} id="cel-painel">
          <CampoNumero id="cel-painel" value={conteudo.thickness} quantity="smallLength" min={0.001} onCommit={(v) => onChange(defineConteudo(d, cell.id, { ...conteudo, thickness: v }))} />
        </LinhaCampo>
      ) : null}
    </>
  );
}

/** Folha: tipo de abertura (família) e espelhamento da dobradiça. As demais opções de folha ficam no painel Folha do tipo. */
function LeafRows({ d, onChange, cellId, content }: { d: OpeningType; onChange: (next: OpeningType) => void; cellId: string; content: LeafContent }): ReactElement {
  const { t, lang } = useT();
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_opening_type')} id="cel-familia">
        <Lista
          id="cel-familia"
          value={content.family}
          onChange={(v) => onChange(defineConteudo(d, cellId, comFamilia(content, v as OpeningFamilyId)))}
          opcoes={familiasDoTipo(d.kind, lang).map((f) => ({ valor: f.id, rotulo: f.name }))}
        />
      </LinhaCampo>
      <Alternar id="cel-espelho" checked={!!content.mirror} onChange={(v) => onChange(defineConteudo(d, cellId, { ...content, mirror: v }))}>
        {t('dlo_cell_mirror')}
      </Alternar>
    </>
  );
}
