import { useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { Id } from '@hestia/model';
import { marcasIguaisDoElemento } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { abrirDetalheEstrutural, colocarDetalheNaPrancha, mostrarNoModelo } from '../../editor/detalhamentoAcoes.ts';
import { assinarDetalhamento, gerarDetalhe, notificarDetalhamento, versaoDetalhamento, type TipoDetalhamento } from '../../editor/detalhamentoEstrutural.ts';
import { dragDetalhe } from './arraste.ts';
import { atualizarEmLote, type Lote } from '../../editor/detalhamentoLote.ts';
import { arvoreDeDetalhamento, type CategoriaDetalhamento, type GrupoCategoria, type LinhaDetalhamento } from '../../editor/detalhamentoNavegador.ts';
import { idDoNivel, idDoResumo, RESUMOS } from '../../editor/detalhamentoVirtual.ts';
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
  escada: 'det031_tipo_escada',
  rampa: 'det031_tipo_rampa',
};

const ICONE: Record<TipoDetalhamento, string> = {
  viga: 'beam',
  pilar: 'column',
  sapata: 'footing',
  bloco: 'footing',
  estaca: 'footing',
  laje: 'slab',
  escada: 'detail',
  rampa: 'detail',
};

const GRUPO_CHAVE: Record<CategoriaDetalhamento, keyof Dict> = {
  fundacao: 'det031_grupo_fundacao',
  pilar: 'det031_grupo_pilar',
  viga: 'det031_grupo_viga',
  laje: 'det031_grupo_laje',
  escada: 'det031_grupo_escada',
  rampa: 'det031_grupo_rampa',
};

const ICONE_GRUPO: Record<CategoriaDetalhamento, string> = { fundacao: 'footing', pilar: 'column', viga: 'beam', laje: 'slab', escada: 'detail', rampa: 'detail' };

const RESUMO_CHAVE = { ferros: 'det031_resumo_ferros', pesos: 'det031_resumo_pesos', pilares: 'det031_resumo_pilares' } as const satisfies Record<string, keyof Dict>;

/** Acima disto os grupos começam fechados: a árvore não monta centenas de linhas de uma vez. */
const LINHAS_ABERTAS = 40;

/** Coloca na prancha e abre a folha; o erro (nada a desenhar, sem lugar) vai para a barra de estado. */
function colocarEAbrir(id: Id): void {
  try {
    const r = colocarDetalheNaPrancha(editor.store, id);
    activateView({ kind: 'sheet', sheetId: r.sheetId });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : String(e) });
  }
}

/** Uma linha: a peça (ou o grupo de peças iguais), com o estado do desenho e se já está numa prancha. */
function LinhaNode({ linha }: { linha: LinhaDetalhamento }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const ativo = useUi((s) => s.view === 'detalhe' && s.detalheElementId !== null && linha.ids.includes(s.detalheElementId));
  const abrir = (): void => abrirDetalheEstrutural(linha.id);
  const atualizar = (): void => {
    gerarDetalhe(editor.store, linha.id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDoElemento(editor.project, linha.id) }, true);
    notificarDetalhamento();
  };
  const estado = t(linha.estado === 'desatualizado' ? 'det031_desatualizado' : 'det031_atualizado');
  const label = (
    <span className="det031-item">
      <span className="det031-marca">{linha.rotulo}</span>
      {linha.categoria === 'fundacao' ? <span className="det031-tipo">{t(TIPO_CHAVE[linha.tipo])}</span> : null}
      {linha.semPrancha ? <span className="det031-semprancha" title={t('det031_sem_prancha')} aria-label={t('det031_sem_prancha')} /> : null}
      {linha.estado === 'naoGerado' ? null : <span className="det031-estado" data-estado={linha.estado} title={estado} aria-label={estado}>{linha.estado === 'atualizado' ? '✓' : '↻'}</span>}
    </span>
  );
  return (
    <Node
      id={`det:${linha.id}`}
      label={label}
      icon={ICONE[linha.tipo]}
      bold={ativo}
      mark={marcaDaDisciplina(p, 'estrutura')}
      title={linha.marcas.join(', ')}
      onOpen={abrir}
      drag={dragDetalhe(linha.id, linha.rotulo)}
      menu={[
        { label: t('btn_open'), run: abrir },
        { label: t('det031_mostrar_modelo'), run: () => { mostrarNoModelo(linha.ids); } },
        { label: t('det031_colocar_prancha'), run: () => colocarEAbrir(linha.id) },
        { label: t('det031_atualizar'), run: atualizar },
      ]}
    />
  );
}

interface LoteAtivo {
  grupo: string;
  feitos: number;
  total: number;
}

interface ControleDeLote {
  lote: LoteAtivo | null;
  atualizarTodos: (grupo: string, linhas: readonly LinhaDetalhamento[]) => void;
  parar: () => void;
}

interface PropsGrupo {
  id: string;
  nome: string;
  icone: string;
  linhas: readonly LinhaDetalhamento[];
  aberto: boolean;
  controle: ControleDeLote;
  children: ReactNode;
}

/** Grupo com contador ("12 · 3 desatualizados") e "Atualizar todos" (com progresso e parada). */
function GrupoNode({ id, nome, icone, linhas, aberto, controle, children }: PropsGrupo): ReactElement {
  const { t } = useT();
  const total = linhas.reduce((n, l) => n + l.ids.length, 0);
  const desatualizados = linhas.reduce((n, l) => n + (l.estado === 'desatualizado' ? l.ids.length : 0), 0);
  const { lote } = controle;
  const meu = lote?.grupo === id ? lote : null;
  const todos = (): void => controle.atualizarTodos(id, linhas);
  const botao = (rotulo: string, titulo: string, acao: () => void): ReactElement => (
    <button
      type="button"
      className="det031-acao"
      title={titulo}
      aria-label={titulo}
      onClick={(e) => { e.stopPropagation(); acao(); }}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {rotulo}
    </button>
  );
  const label = (
    <span className="det031-grupo">
      <span className="det031-grupo-nome">{nome}</span>
      <span className="det031-cont" data-desat={desatualizados > 0} title={desatualizados > 0 ? t('det031_contagem_desat', { n: total, d: desatualizados }) : undefined}>
        {desatualizados > 0 ? `${total} · ${desatualizados} ↻` : t('det031_contagem', { n: total })}
      </span>
      {meu
        ? botao(`${t('det031_parar')} ${meu.feitos}/${meu.total}`, t('det031_atualizando', { feitos: meu.feitos, total: meu.total }), controle.parar)
        : desatualizados > 0 && !lote
          ? botao('↻', t('det031_atualizar_todos'), todos)
          : null}
    </span>
  );
  return (
    <Node id={id} label={label} icon={icone} group open={aberto} {...(desatualizados > 0 && !lote ? { menu: [{ label: t('det031_atualizar_todos'), run: todos }] } : {})}>
      {children}
    </Node>
  );
}

/** Resumos e plantas de armação: abas de desenho que não são de uma peça só. */
function NodeVirtual({ id, rotulo, icone }: { id: Id; rotulo: string; icone: string }): ReactElement {
  const { t } = useT();
  const ativo = useUi((s) => s.view === 'detalhe' && s.detalheElementId === id);
  const abrir = (): void => abrirDetalheEstrutural(id);
  return <Node id={`det:${id}`} label={rotulo} icon={icone} bold={ativo} onOpen={abrir} drag={dragDetalhe(id, rotulo)} menu={[{ label: t('btn_open'), run: abrir }]} />;
}

function CategoriaNode({ grupo, filtrando, controle }: { grupo: GrupoCategoria; filtrando: boolean; controle: ControleDeLote }): ReactElement {
  const { t } = useT();
  const { categoria } = grupo;
  // Filtrando, os grupos abrem (outro id: não altera o que o usuário deixou aberto sem filtro).
  const sufixo = filtrando ? ':f' : '';
  const curto = filtrando || grupo.linhas.length <= LINHAS_ABERTAS;
  return (
    <GrupoNode
      id={`g:det:${categoria}${sufixo}`}
      nome={t(GRUPO_CHAVE[categoria])}
      icone={ICONE_GRUPO[categoria]}
      linhas={grupo.linhas}
      aberto={categoria !== 'fundacao' || curto}
      controle={controle}
    >
      {categoria === 'fundacao'
        ? grupo.linhas.map((l) => <LinhaNode key={l.id} linha={l} />)
        : grupo.niveis.map((n) => (
          <GrupoNode key={n.levelId} id={`g:det:${categoria}:${n.levelId}${sufixo}`} nome={n.nome} icone="level" linhas={n.linhas} aberto={curto} controle={controle}>
            {categoria === 'laje' && !filtrando ? <NodeVirtual id={idDoNivel(n.levelId)} rotulo={t('det031_planta_armacao', { nivel: n.nome })} icone="detail" /> : null}
            {n.linhas.map((l) => <LinhaNode key={l.id} linha={l} />)}
          </GrupoNode>
        ))}
    </GrupoNode>
  );
}

/** Categoria "Detalhamentos" do navegador: fundação, pilares, vigas, lajes (por pavimento) e resumos, com filtros. */
export function DetalhamentosTree(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const versao = useSyncExternalStore(assinarDetalhamento, versaoDetalhamento, versaoDetalhamento);
  const [busca, setBusca] = useState('');
  const [soDesatualizados, setSoDesatualizados] = useState(false);
  const [soSemPrancha, setSoSemPrancha] = useState(false);
  const [lote, setLote] = useState<LoteAtivo | null>(null);
  const loteRef = useRef<Lote | null>(null);
  const filtrando = busca.trim() !== '' || soDesatualizados || soSemPrancha;
  // `versao` muda quando um desenho é gerado: o estado das linhas é relido.
  const grupos = useMemo(
    () => arvoreDeDetalhamento(p, { marca: busca, soDesatualizados, soSemPrancha }, lang),
    [p, busca, soDesatualizados, soSemPrancha, lang, versao],
  );
  const comLinhas = grupos.filter((g) => g.linhas.length > 0);

  const controle: ControleDeLote = {
    lote,
    atualizarTodos: (grupo, linhas) => {
      loteRef.current?.cancelar();
      const porId = new Map(linhas.map((l) => [l.id, l.rotulo]));
      const ids = linhas.filter((l) => l.estado === 'desatualizado').map((l) => l.id);
      setLote({ grupo, feitos: 0, total: ids.length });
      const novo = atualizarEmLote(editor.store, ids, lang, (feitos, total) => {
        if (loteRef.current === novo) setLote({ grupo, feitos, total });
      });
      loteRef.current = novo;
      void novo.fim.then(() => {
        if (loteRef.current !== novo) return;
        loteRef.current = null;
        setLote(null);
        if (novo.falhas.length > 0) {
          const marcas = novo.falhas.map((id) => porId.get(id) ?? id).join(', ');
          useUi.setState({ status: { key: 'det031_lote_falhas', args: { marcas } } });
        }
      });
    },
    parar: () => {
      loteRef.current?.cancelar();
      loteRef.current = null;
      setLote(null);
    },
  };

  return (
    <Node id="g:detalhamentos" label={t('det031_categoria')} icon="detail" group open empty={t('det031_vazio')}>
      {comLinhas.length > 0 || filtrando ? (
        <>
          <div className="det031-filtros" onKeyDown={(e) => e.stopPropagation()}>
            <input
              type="search"
              className="det031-busca"
              value={busca}
              placeholder={t('det031_filtro_marca')}
              aria-label={t('det031_filtro_marca')}
              onChange={(e) => setBusca(e.target.value)}
            />
            <button type="button" className="det031-filtro" aria-pressed={soDesatualizados} onClick={() => setSoDesatualizados((v) => !v)}>{t('det031_so_desatualizados')}</button>
            <button type="button" className="det031-filtro" aria-pressed={soSemPrancha} onClick={() => setSoSemPrancha((v) => !v)}>{t('det031_so_sem_prancha')}</button>
          </div>
          {comLinhas.map((g) => <CategoriaNode key={g.categoria} grupo={g} filtrando={filtrando} controle={controle} />)}
          {comLinhas.length === 0 ? <p className="btree-empty">{t('det031_sem_resultado')}</p> : null}
          {!filtrando ? (
            <Node id="g:det:resumos" label={t('det031_grupo_resumos')} icon="schedule" group open={false}>
              {RESUMOS.map((r) => <NodeVirtual key={r} id={idDoResumo(r)} rotulo={t(RESUMO_CHAVE[r])} icone="schedule" />)}
            </Node>
          ) : null}
        </>
      ) : undefined}
    </Node>
  );
}
