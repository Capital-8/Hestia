import { useMemo, useState, type ReactElement } from 'react';
import {
  centroEmPlanta,
  idsComMarcasEstruturaisDuplicadas,
  isColumn,
  isElementoEstrutural,
  prefixoMarcaEstrutural,
  renumerarMarcasEstruturais as calcularRenumeracaoMarcas,
  type DirecaoEixoRenumeracao,
  type ElementoEstrutural,
  type EscopoRenumeracaoMarcas,
  type Id,
  type OrdemRenumeracaoMarcas,
  type Project,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { renumerarMarcasEstruturais, rotuloElementoMarca } from '../../editor/marcasEstruturais.ts';
import { useUi } from '../../editor/state.ts';
import { Alternar, Dica, Lista, Rodape, Segmentado, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import './renumerarMarcas.css';

const ESCOPOS: readonly EscopoRenumeracaoMarcas[] = [
  'selecao', 'columns', 'beams', 'footings', 'piles', 'walls', 'floors', 'slabs', 'todaEstrutura',
];

const RANK_TIPO: Record<string, number> = { column: 0, beam: 1, footing: 2, pile: 3, wall: 4, floor: 5, slab: 6 };

const ESCOPO_CHAVE = {
  selecao: 'rnm_escopo_selecao',
  columns: 'rnm_escopo_columns',
  beams: 'rnm_escopo_beams',
  footings: 'rnm_escopo_footings',
  piles: 'rnm_escopo_piles',
  walls: 'rnm_escopo_walls',
  floors: 'rnm_escopo_floors',
  slabs: 'rnm_escopo_slabs',
  todaEstrutura: 'rnm_escopo_all',
} as const;

function chaveTipo(p: Project | null | undefined, e: ElementoEstrutural): string {
  const pref = prefixoMarcaEstrutural(e, p);
  return `${e.kind}:${pref}`;
}

function rotuloTipo(t: ReturnType<typeof useT>['t'], p: Project | null | undefined, e: ElementoEstrutural): string {
  if (isColumn(e)) return t('rnm_tipo_column');
  switch (e.kind) {
    case 'beam': return t('rnm_tipo_beam');
    case 'footing': return prefixoMarcaEstrutural(e, p) === 'B' ? t('rnm_tipo_bloco') : t('rnm_tipo_footing');
    case 'pile': return t('rnm_tipo_pile');
    case 'wall': return t('rnm_tipo_wall');
    case 'floor': return t('rnm_tipo_floor');
    case 'slab': return t('rnm_tipo_slab');
  }
}

/** Diálogo "Renumerar marcas": escopo, formato, ordem de leitura, marcas fixas e prévia antes de aplicar. */
export function RenumerarMarcasDialog(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const selection = useUi((s) => s.selection);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const [escopo, setEscopo] = useState<EscopoRenumeracaoMarcas>(() => (
    selection.some((id) => isElementoEstrutural(editor.project.elements[id])) ? 'selecao' : 'todaEstrutura'
  ));
  const [formato, setFormato] = useState<'simples' | 'por-pavimento'>('simples');
  const [ordem, setOrdem] = useState<OrdemRenumeracaoMarcas>('horizontal');
  const [dirX, setDirX] = useState<DirecaoEixoRenumeracao>('crescente');
  const [dirY, setDirY] = useState<DirecaoEixoRenumeracao>('decrescente');
  const [fixas, setFixas] = useState(true);
  const [seguePilar, setSeguePilar] = useState(true);

  const atribuicoes = useMemo(
    () => calcularRenumeracaoMarcas(p, {
      escopo,
      selecao: selection,
      formato,
      ordem,
      direcaoX: dirX,
      direcaoY: dirY,
      fundacaoSeguePilar: seguePilar,
      respeitarMarcasFixas: fixas,
    }),
    [p, escopo, selection, formato, ordem, dirX, dirY, seguePilar, fixas],
  );
  const conflitos = useMemo(() => idsComMarcasEstruturaisDuplicadas(p), [p]);

  const linhas = useMemo(() => {
    const out = atribuicoes
      .map((a) => {
        const e = p.elements[a.id];
        return e && isElementoEstrutural(e) ? { ...a, e } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    out.sort((x, y) => {
      const catX = chaveTipo(p, x.e);
      const catY = chaveTipo(p, y.e);
      const rx = RANK_TIPO[x.e.kind] ?? 9;
      const ry = RANK_TIPO[y.e.kind] ?? 9;
      return rx - ry || catX.localeCompare(catY) || (x.e.order ?? 0) - (y.e.order ?? 0) || centroEmPlanta(x.e).x - centroEmPlanta(y.e).x;
    });
    return out;
  }, [atribuicoes, p]);

  const muda = (a: { id: Id; e: ElementoEstrutural; marcaAtual: string; marcaNova: string }): boolean =>
    a.e.marcaFixa !== true && a.marcaAtual !== a.marcaNova;
  const totalMudam = linhas.reduce((n, a) => n + (muda(a) ? 1 : 0), 0);

  const aplicar = (): void => {
    const n = renumerarMarcasEstruturais(
      { escopo, selecao: selection, formato, ordem, direcaoX: dirX, direcaoY: dirY, fundacaoSeguePilar: seguePilar, respeitarMarcasFixas: fixas },
      p,
      selection,
    );
    if (n > 0) {
      useUi.setState({ status: { key: n === 1 ? 'rnm_status_one' : 'rnm_status_many', args: { n } } });
    }
    close();
  };

  const opcoesEscopo = ESCOPOS.map((valor) => ({ valor, rotulo: t(ESCOPO_CHAVE[valor as keyof typeof ESCOPO_CHAVE]) }));
  const opcoesFormato: ReadonlyArray<{ valor: 'simples' | 'por-pavimento'; rotulo: string }> = [
    { valor: 'simples', rotulo: t('rnm_formato_simples') },
    { valor: 'por-pavimento', rotulo: t('rnm_formato_pavimento') },
  ];
  const opcoesOrdem: ReadonlyArray<{ valor: OrdemRenumeracaoMarcas; rotulo: string }> = [
    { valor: 'horizontal', rotulo: t('rnm_ordem_horizontal') },
    { valor: 'vertical', rotulo: t('rnm_ordem_vertical') },
  ];
  const opcoesDirecao: ReadonlyArray<{ valor: DirecaoEixoRenumeracao; rotulo: string }> = [
    { valor: 'crescente', rotulo: t('rnm_dir_crescente') },
    { valor: 'decrescente', rotulo: t('rnm_dir_decrescente') },
  ];

  return (
    <Dialog
      id="renumerar-marcas"
      title={t('rnm_title')}
      sub={t('rnm_sub')}
      size="G"
      onClose={close}
      onSubmit={totalMudam > 0 ? aplicar : undefined}
      footer={<Rodape
        onCancelar={close}
        onOk={aplicar}
        rotuloOk={t('rnm_apply')}
        okDesabilitado={totalMudam === 0}
      />}
    >
      <div className="rnm-col">
        <div className="rnm-opcoes">
          <div className="rnm-campo">
            <span className="rnm-rotulo">{t('rnm_escopo')}</span>
            <Lista
              ariaLabel={t('rnm_escopo')}
              value={escopo}
              opcoes={opcoesEscopo}
              onChange={(v) => setEscopo(v as EscopoRenumeracaoMarcas)}
            />
          </div>
          <div className="rnm-campo">
            <span className="rnm-rotulo">{t('rnm_formato')}</span>
            <Segmentado
              ariaLabel={t('rnm_formato')}
              value={formato}
              opcoes={opcoesFormato.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
              onChange={(v) => setFormato(v as 'simples' | 'por-pavimento')}
            />
          </div>
          <div className="rnm-campo rnm-campo-largo">
            <span className="rnm-rotulo">{t('rnm_ordem')}</span>
            <Segmentado
              ariaLabel={t('rnm_ordem')}
              value={ordem}
              opcoes={opcoesOrdem.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
              onChange={(v) => setOrdem(v as OrdemRenumeracaoMarcas)}
            />
          </div>
          <div className="rnm-campo">
            <span className="rnm-rotulo">{t('rnm_dir_x')}</span>
            <Lista
              ariaLabel={t('rnm_dir_x')}
              value={dirX}
              opcoes={opcoesDirecao.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
              onChange={(v) => setDirX(v as DirecaoEixoRenumeracao)}
            />
          </div>
          <div className="rnm-campo">
            <span className="rnm-rotulo">{t('rnm_dir_y')}</span>
            <Lista
              ariaLabel={t('rnm_dir_y')}
              value={dirY}
              opcoes={opcoesDirecao.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
              onChange={(v) => setDirY(v as DirecaoEixoRenumeracao)}
            />
          </div>
          <div className="rnm-campo rnm-campo-largo rnm-caixas">
            <Alternar checked={fixas} onChange={setFixas}>{t('rnm_respeitar_fixas')}</Alternar>
            <Alternar checked={seguePilar} onChange={setSeguePilar}>{t('rnm_fundacao_segue')}</Alternar>
          </div>
        </div>
        <Dica>{t('rnm_fixas_dica')}</Dica>

        <div className="rnm-preview-head">{t('rnm_preview')}</div>
        {linhas.length === 0 ? (
          <Vazio>{t('rnm_vazio')}</Vazio>
        ) : (
          <div className="rnm-scroll">
            <table className="rnm-table">
              <thead>
                <tr>
                  <th>{t('rnm_col_tipo')}</th>
                  <th>{t('rnm_col_elemento')}</th>
                  <th>{t('rnm_col_atual')}</th>
                  <th>{t('rnm_col_nova')}</th>
                  <th>{t('rnm_col_situacao')}</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((a) => {
                  const conflito = conflitos.has(a.id);
                  const fixa = a.e.marcaFixa === true;
                  const mudou = muda(a);
                  const classes = ['rnm-row'];
                  if (conflito) classes.push('rnm-conflito');
                  else if (fixa) classes.push('rnm-fixa');
                  else if (mudou) classes.push('rnm-mudou');
                  const situacao = conflito
                    ? t('rnm_situacao_conflito')
                    : fixa
                      ? t('rnm_situacao_fixa')
                      : mudou ? t('rnm_situacao_muda') : t('rnm_situacao_igual');
                  return (
                    <tr key={a.id} className={classes.join(' ')} data-id={a.id}>
                      <td>{rotuloTipo(t, p, a.e)}</td>
                      <td>{rotuloElementoMarca(p, a.e)}</td>
                      <td className="rnm-mono">{a.marcaAtual || '—'}</td>
                      <td className="rnm-mono rnm-nova">{a.marcaNova || '—'}</td>
                      <td>{situacao}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}
