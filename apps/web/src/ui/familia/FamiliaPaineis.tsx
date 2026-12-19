import { excluirAninhado } from '@hestia/model/src/familia/edicaoAninhados.ts';
import { BIBLIOTECA_BASE, type Caixaria } from '@hestia/model';
import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao, vars } from '../kit/index.ts';
import { familiasParaAninhar, nomeDaFamilia } from './familiaAninhado.ts';
import { montarArvorePecas, type NoPecasArvore } from './arvorePecas.ts';
import { FamiliaCorpoLista } from './FamiliaCorpoLista.tsx';
import { FamiliaCorpoPainel } from './FamiliaCorpoPainel.tsx';
import { FamiliaLigacoesPainel } from './FamiliaLigacoesPainel.tsx';
import { FamiliaDetalhePainel } from './FamiliaDetalhePainel.tsx';
import { FamiliaTransformarPainel } from './FamiliaTransformarPainel.tsx';
import { FamiliaPlanosPainel } from './FamiliaPlanosPainel.tsx';
import { FamiliaSimboloPainel } from './FamiliaSimboloPainel.tsx';
import { useCorpoSel } from './familiaCorpo.ts';
import { AtalhosPeca } from './FamiliaPecaAtalhos.tsx';
import { FamiliaPecaAcoes } from './FamiliaPecaAcoes.tsx';
import { OlhoPeca } from './FamiliaPecaOlho.tsx';
import { nomeDaParteFachada } from './FamiliaFachada.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { executarPeca, useAvisoPeca } from './familiaPecaAviso.ts';
import { mostrarSistemas } from './camadas.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import './familiaPeca.css';

/**
 * Painéis laterais do editor: a lista do móvel (esquerda) e as propriedades contextuais (direita). A lista no Básico é
 * só peças e módulos aninhados; o Avançado reabre parâmetros, planos de referência, ferragens e tipos.
 */

const Li = ({ cls = '', id, children, onClick }: { cls?: string; id?: string; children: ReactNode; onClick?: () => void }): ReactElement => {
  const sel = useFamilia((s) => s.sel);
  const title = typeof children === 'string' ? children : undefined;
  return (
    <li className={`${cls}${id !== undefined && id === sel ? ' sel' : ''}`} title={title} onClick={onClick ?? (id !== undefined ? () => { useCorpoSel.getState().selecionar(null); useFamilia.getState().selecionarPeca(id); } : undefined)}>{children}</li>
  );
};

/** Rótulo humano de um nó de grupo: ferragens, pés ou uma parte da fachada (nunca o id técnico). */
function rotuloDoGrupo(id: string, t: ReturnType<typeof useT>['t'], cx?: Caixaria): string {
  if (id === 'ferragens') return t('famf_arvore_ferragens');
  if (id === 'pes') return t('famf_arvore_pes');
  return nomeDaParteFachada(cx, id, t);
}

interface NoPecasProps {
  no: NoPecasArvore;
  contagem: ReadonlyMap<string, number>;
  comErro: ReadonlyMap<string, readonly string[]>;
  cx?: Caixaria;
}

/** Título da linha da peça: o nome completo (a largura do painel pode cortar o texto) e, havendo erro, o motivo. */
export function tituloDaPeca(nome: string, dica: string, motivos: readonly string[]): string {
  const base = `${nome}\n${dica}`;
  return motivos.length > 0 ? `${base}\n— ${motivos.join('; ')}` : base;
}

/** Uma linha de peça: assina só o próprio estado de seleção, para a lista não redesenhar inteira a cada clique. */
function PecaLi({ peca, nivel, n, motivos }: { peca: { id: string; nome: string }; nivel: number; n: number; motivos: readonly string[] }): ReactElement {
  const { t } = useT();
  const ativa = useFamilia((s) => peca.id === s.sel || s.pecasSel.includes(peca.id));
  const oculta = useFamilia((s) => s.pecasOcultas.includes(peca.id));
  const motivo = motivos.join('; ');
  return (
    <li
      className={`fam-peca-arvore${ativa ? ' sel' : ''}${oculta ? ' oculta' : ''}`}
      style={vars({ '--fam-rec': `${18 + nivel * 12}px` })}
      title={tituloDaPeca(peca.nome, t('famf_peca_dica_multi'), motivos)}
      onClick={(e) => {
        useCorpoSel.getState().selecionar(null);
        useFamilia.getState().selecionarPeca(peca.id, e.shiftKey || e.ctrlKey || e.metaKey);
      }}
    >
      <span className="fam-peca-nome" title={peca.nome}>{peca.nome}</span>
      <span className="fam-mut">{n === 0 ? t('famc_nav_oculta') : `×${n}`}</span>
      {motivos.length > 0 && <span className="fam-err" title={motivo} aria-label={motivo}>!</span>}
      <OlhoPeca id={peca.id} />
    </li>
  );
}

/** Um nó da árvore de peças: o cabeçalho do vão/grupo, as peças dele e os vãos filhos. */
function NoPecas({ no, contagem, comErro, cx }: NoPecasProps): ReactElement {
  const { t } = useT();
  const rotulo = no.tipo === 'vao' ? t('famf_arvore_vao', { n: no.ordem }) : no.tipo === 'grupo' ? rotuloDoGrupo(no.id, t, cx) : null;
  return (
    <>
      {rotulo !== null && (
        <li className="fam-peca-grupo" style={vars({ '--fam-rec': `${12 + no.nivel * 12}px` })}>▾ {rotulo}</li>
      )}
      {no.pecas.map((peca) => (
        <PecaLi key={peca.id} peca={peca} nivel={no.nivel} n={contagem.get(peca.id) ?? 0} motivos={comErro.get(peca.id) ?? []} />
      ))}
      {no.filhos.map((filho) => <NoPecas key={`${filho.tipo}:${filho.id}`} no={filho} contagem={contagem} comErro={comErro} cx={cx} />)}
    </>
  );
}

export function NavegadorFamilia(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const tipoId = useFamilia((s) => s.tipoId);
  const escolherTipo = useFamilia((s) => s.escolherTipo);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const projeto = useProject();
  const res = useResolucao();
  const aninhados = Array.isArray(familia.aninhados) ? familia.aninhados : [];
  const familiasVisiveis = useMemo(() => familiasParaAninhar(BIBLIOTECA_BASE, Object.values(projeto.componentFamilies ?? {}), familia.id), [projeto.componentFamilies, familia.id]);
  const arvore = useMemo(() => montarArvorePecas(familia), [familia]);
  const contagem = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const peca of res.pecas) mapa.set(peca.id, (mapa.get(peca.id) ?? 0) + 1);
    return mapa;
  }, [res.pecas]);
  const comErro = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const erro of res.erros) {
      if (!erro.onde.startsWith('peca:')) continue;
      const id = erro.onde.slice('peca:'.length).split(/[.[]/)[0] ?? '';
      const lista = mapa.get(id) ?? [];
      lista.push(erro.mensagem);
      mapa.set(id, lista);
    }
    return mapa;
  }, [res.erros]);
  const derivados = familia.parametros.filter((p) => p.formula !== undefined).length;
  const nomes = familia.parametros.slice(0, 6).map((p) => p.id).join(' · ');
  const nivel = useFamilia((s) => s.nivel);
  const avancado = nivel === 'avancado';
  const paineisDeSistemas = mostrarSistemas(familia.categoria, nivel);
  const ocultas = useFamilia((s) => s.pecasOcultas.length);
  return (
    <ul className="fam-tree">
      {avancado && (
        <li className="fam-avancado-li">
          <details>
            <summary>{t('famf_avancado')}</summary>
            <ul className="fam-tree">
              <Li cls="h">▾ Parâmetros ({familia.parametros.length})</Li>
              <Li cls="l2">{nomes}{familia.parametros.length > 6 ? '…' : ''}</Li>
              <Li cls="l2"><span className="fam-sig">Σ</span> {derivados} derivados</Li>
              <Li cls="h">▾ Planos de referência ({familia.planos.length})</Li>
              <Li cls="l2">{familia.planos.map((p) => p.nome).join(' · ') || '—'}</Li>
            </ul>
          </details>
        </li>
      )}
      <Li cls="h">▾ {avancado ? `Peças (${familia.pecas.length} definidas, ${res.pecas.length} resolvidas)` : t('famc_nav_pecas', { n: res.pecas.length })}</Li>
      {avancado && <li className="fam-peca-acoes-li"><FamiliaPecaAcoes /></li>}
      {ocultas > 0 && (
        <li className="fam-peca-acoes-li fam-peca-ocultas">
          <span className="fam-mut">{t('famf_ocultas', { n: ocultas })}</span>
          <Botao variante="small" title={t('famf_mostrar_tudo_dica')} onClick={() => useFamilia.getState().mostrarTodasPecas()}>
            {t('famf_mostrar_tudo')}
          </Botao>
        </li>
      )}
      <NoPecas no={arvore} contagem={contagem} comErro={comErro} cx={familia.caixaria} />
      <FamiliaCorpoLista avancado={avancado} />
      {paineisDeSistemas && (
        <>
          <li className="l2 fam-lig-li"><FamiliaPlanosPainel /></li>
          <li className="l2 fam-lig-li"><FamiliaLigacoesPainel /></li>
          <li className="l2 fam-lig-li"><FamiliaDetalhePainel /></li>
          <li className="l2 fam-lig-li"><FamiliaSimboloPainel /></li>
        </>
      )}
      {(avancado || aninhados.length > 0) && (
        <>
          <Li cls="h">▾ {t('famc_nav_aninhados', { n: aninhados.length })}</Li>
          {aninhados.length === 0 && (
            <Li cls="l2"><span className="fam-mut">{t('famc_nav_nenhum_aninhado')}</span></Li>
          )}
        </>
      )}
      {aninhados.map((a) => (
        <li
          key={a.id}
          className={`l2 fam-anin-li${aninhadosSel.includes(a.id) ? ' sel' : ''}`}
          title="Clique: selecionar módulo (Shift ou Ctrl soma). Duplo clique: editar módulo aninhado"
          onClick={(e) => useFamilia.getState().selecionarAninhado(a.id, e.shiftKey || e.ctrlKey || e.metaKey)}
          onDoubleClick={() => useFamilia.getState().set({ aninhadoEmEdicao: a.id, dialogo: 'aninhado' })}
        >
          <span>{a.nome}</span>
          <span className="fam-mut">{nomeDaFamilia(familiasVisiveis, a.familiaId)}</span>
          <button
            className="fam-anin-excluir"
            title="Excluir módulo aninhado (desfazer recupera)"
            onClick={(e) => {
              e.stopPropagation();
              executarPeca('Excluir módulo aninhado', (f) => excluirAninhado(f, a.id));
            }}
          >
            Excluir
          </button>
        </li>
      ))}
      {avancado && (
        <>
          <Li cls="h">▾ {t('famc_nav_ferragens', { n: familia.ferragens.length })}</Li>
          {familia.ferragens.map((f) => <Li key={f.id} cls="l2">{f.nome}<span className="fam-mut">{f.quantidade}</span></Li>)}
          <Li cls="h">▾ {t('famc_nav_tipos', { n: familia.tipos.length })}</Li>
          {familia.tipos.map((tp) => (
            <li key={tp.id} className={`l2${tp.id === tipoId ? ' sel' : ''}`} onClick={() => escolherTipo(tp.id)}>{tp.nome}</li>
          ))}
        </>
      )}
    </ul>
  );
}

/** Propriedades contextuais: o aviso de recusa, os atalhos da peça e o painel que a seleção e a camada pedem. */
export function PropriedadesFamilia(): ReactElement {
  const erro = useAvisoPeca((s) => s.erro);
  const sel = useFamilia((s) => s.sel);
  const corpoSel = useCorpoSel((s) => s.id);
  const categoria = useFamilia((s) => s.historico.atual.categoria);
  const nivel = useFamilia((s) => s.nivel);
  const transformarVisivel = mostrarSistemas(categoria, nivel);
  if (corpoSel !== null && sel === null) {
    return (
      <>
        {erro !== null && <div className="fam-aviso-erro" role="alert">{erro}</div>}
        {transformarVisivel && <FamiliaTransformarPainel />}
        <FamiliaCorpoPainel corpoId={corpoSel} />
      </>
    );
  }
  return (
    <>
      <AtalhosPeca />
      {erro !== null && <div className="fam-aviso-erro" role="alert">{erro}</div>}
      {transformarVisivel && <FamiliaTransformarPainel />}
      <PainelContexto />
    </>
  );
}
