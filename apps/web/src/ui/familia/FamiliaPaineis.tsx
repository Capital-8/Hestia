import { excluirAninhado } from '@hestia/model/src/familia/edicaoAninhados.ts';
import { BIBLIOTECA_BASE } from '@hestia/model';
import type { ReactElement, ReactNode } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { familiasParaAninhar, nomeDaFamilia } from './familiaAninhado.ts';
import { AtalhosPeca } from './FamiliaPecaAtalhos.tsx';
import { FamiliaPecaAcoes } from './FamiliaPecaAcoes.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { executarPeca, useAvisoPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import './familiaPeca.css';

/**
 * Painéis laterais do editor: a lista do móvel (esquerda) e as propriedades contextuais (direita). A lista no Básico é
 * só peças e módulos aninhados; o Avançado reabre parâmetros, planos de referência, ferragens e tipos.
 */

const Li = ({ cls = '', id, children, onClick }: { cls?: string; id?: string; children: ReactNode; onClick?: () => void }): ReactElement => {
  const sel = useFamilia((s) => s.sel);
  return (
    <li className={`${cls}${id !== undefined && id === sel ? ' sel' : ''}`} onClick={onClick ?? (id !== undefined ? () => useFamilia.getState().selecionarPeca(id) : undefined)}>{children}</li>
  );
};

export function NavegadorFamilia(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const tipoId = useFamilia((s) => s.tipoId);
  const escolherTipo = useFamilia((s) => s.escolherTipo);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const projeto = useProject();
  const res = useResolucao();
  const aninhados = Array.isArray(familia.aninhados) ? familia.aninhados : [];
  const familiasVisiveis = familiasParaAninhar(BIBLIOTECA_BASE, Object.values(projeto.componentFamilies ?? {}), familia.id);
  const derivados = familia.parametros.filter((p) => p.formula !== undefined).length;
  const nomes = familia.parametros.slice(0, 6).map((p) => p.id).join(' · ');
  const avancado = useFamilia((s) => s.nivel === 'avancado');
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
      <Li cls="h">▾ {avancado ? `Peças (${familia.pecas.length} definidas, ${res.pecas.length} resolvidas)` : t('famc_nav_pecas', { n: familia.pecas.length })}</Li>
      {avancado && <li className="fam-peca-acoes-li"><FamiliaPecaAcoes /></li>}
      {familia.pecas.map((p) => {
        const n = res.pecas.filter((x) => x.id === p.id).length;
        const erro = res.erros.some((e) => e.onde.startsWith(`peca:${p.id}.`));
        return (
          <Li key={p.id} cls="l2" id={p.id}>
            {p.nome}
            <span className="fam-mut">{n === 0 ? t('famc_nav_oculta') : `×${n}`}</span>
            {erro && <span className="fam-err">!</span>}
          </Li>
        );
      })}
      <Li cls="h">▾ {t('famc_nav_aninhados', { n: aninhados.length })}</Li>
      {aninhados.length === 0 && (
        <Li cls="l2"><span className="fam-mut">{t('famc_nav_nenhum_aninhado')}</span></Li>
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
  return (
    <>
      <AtalhosPeca />
      {erro !== null && <div className="fam-aviso-erro" role="alert">{erro}</div>}
      <PainelContexto />
    </>
  );
}
