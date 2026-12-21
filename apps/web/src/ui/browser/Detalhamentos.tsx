import { useMemo, useSyncExternalStore, type ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { assinarDetalhamento, estadoDetalhe, listarDetalhamentos, versaoDetalhamento, type ItemDetalhamento, type TipoDetalhamento } from '../../editor/detalhamentoEstrutural.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { marcaDaDisciplina } from './navModos.ts';
import { Node } from './Tree.tsx';
import './Detalhamentos.css';

const TIPO_CHAVE: Record<TipoDetalhamento, keyof Dict> = {
  viga: 'det031_tipo_viga',
  pilar: 'det031_tipo_pilar',
  sapata: 'det031_tipo_sapata',
  bloco: 'det031_tipo_bloco',
  estaca: 'det031_tipo_estaca',
  laje: 'det031_tipo_laje',
};

const ICONE: Record<TipoDetalhamento, string> = {
  viga: 'beam',
  pilar: 'column',
  sapata: 'footing',
  bloco: 'footing',
  estaca: 'footing',
  laje: 'slab',
};

/** Um item de detalhamento: marca estrutural, tipo, indicador de estado e abertura em aba própria. */
function DetalheNode({ item }: { item: ItemDetalhamento }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const ativo = useUi((s) => s.view === 'detalhe' && s.detalheElementId === item.id);
  const estado = estadoDetalhe(p, item.id);
  const abrir = (): void => {
    activateView({ kind: 'detalhe', elementId: item.id });
  };
  const label = (
    <span className="det031-item">
      <span className="det031-marca">{item.marca}</span>
      <span className="det031-tipo">{t(TIPO_CHAVE[item.tipo])}</span>
      <span className="det031-estado" data-estado={estado}>{t(estado === 'atualizado' ? 'det031_atualizado' : 'det031_desatualizado')}</span>
    </span>
  );
  return (
    <Node
      id={`det:${item.id}`}
      label={label}
      icon={ICONE[item.tipo]}
      bold={ativo}
      mark={marcaDaDisciplina(p, 'estrutura')}
      title={t('det031_abrir_titulo')}
      onOpen={abrir}
      menu={[{ label: t('btn_open'), run: abrir }]}
    />
  );
}

/** Lista os elementos estruturais detalháveis do projeto, sem gerar nenhum desenho ao abrir a categoria. */
export function DetalhamentosNodes({ itens }: { itens: readonly ItemDetalhamento[] }): ReactElement {
  return (
    <>
      {itens.map((item) => (
        <DetalheNode key={item.id} item={item} />
      ))}
    </>
  );
}

/** Categoria "Detalhamentos" do navegador de projeto. */
export function DetalhamentosTree(): ReactElement {
  const { t } = useT();
  const p = useProject();
  useSyncExternalStore(assinarDetalhamento, versaoDetalhamento, versaoDetalhamento);
  const itens = useMemo(() => listarDetalhamentos(p), [p]);
  return (
    <Node id="g:detalhamentos" label={t('det031_categoria')} icon="detail" group open empty={t('det031_vazio')}>
      {itens.length ? <DetalhamentosNodes itens={itens} /> : undefined}
    </Node>
  );
}
