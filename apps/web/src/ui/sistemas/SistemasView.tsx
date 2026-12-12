import { useMemo, useState, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { montarArvoreSistemas } from '@hestia/engine';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Botao } from '../kit/index.ts';
import { EdicaoSistemaPainel, EdicaoSistemaResumo } from './EdicaoSistemaPainel.tsx';
import { FiltroSistemasBotoes } from './FiltroSistemasBotoes.tsx';
import { aplicarFiltro, alvoDaVistaAtiva, chaveDoFiltroDoNo, chavesDaArvore, filtroDoAlvo, nomeDaVistaAtiva, planejarCopiarParaPlantas, planejarMostrarTodos } from './filtroSistemasAcoes.ts';
import { entrarNoSistema } from '../../editor/edicaoSistemaAcoes.ts';
import { SistemasPainel } from './SistemasPainel.tsx';
import { abertasPadrao, filtrarArvore, todasAsChaves } from './sistemasFiltro.ts';

/*
 * Visão do navegador de sistemas (ficha F7): monta a árvore a partir do projeto (`montarArvoreSistemas`, pura), guarda o
 * filtro de texto e quais nós estão abertos. Com filtro, abre o caminho inteiro dos nós que casam.
 */
export function SistemasView(): ReactElement {
  const project = useProject();
  const { t } = useT();
  const vista = useUi(useShallow((u) => ({ view: u.view, levelId: u.levelId, planKind: u.planKind, planViewId: u.planViewId, sectionId: u.sectionId, view3dViewId: u.view3dViewId })));
  const alvo = alvoDaVistaAtiva(vista);
  const filtro = alvo ? filtroDoAlvo(project, alvo) : undefined;
  const nomeVista = nomeDaVistaAtiva(project, vista);
  const arvore = useMemo(() => montarArvoreSistemas(project), [project]);
  const [texto, setTexto] = useState('');
  const [abertas, setAbertas] = useState<Set<string>>(() => abertasPadrao(arvore.raizes));
  const nos = useMemo(() => filtrarArvore(arvore.raizes, texto), [arvore, texto]);
  const efetivas = texto.trim() ? todasAsChaves(nos) : abertas;
  const todasAsChavesDeFiltro = useMemo(() => chavesDaArvore(arvore.raizes), [arvore]);

  const alternar = (chave: string): void =>
    setAbertas((atual) => {
      const prox = new Set(atual);
      if (prox.has(chave)) prox.delete(chave);
      else prox.add(chave);
      return prox;
    });

  return (
    <div className="sis-view">
      <EdicaoSistemaPainel />
      <EdicaoSistemaResumo />
      <p className="sis-resumo">
        {arvore.elementos} {arvore.elementos === 1 ? 'elemento' : 'elementos'} · {arvore.problemas} {arvore.problemas === 1 ? 'problema' : 'problemas'} na rede
      </p>
      <div className="sis-barra">
        <input type="search" className="sis-filtro" placeholder="Filtrar por nome" aria-label="Filtrar sistemas e elementos" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <button type="button" className="sis-acao" onClick={() => setAbertas(todasAsChaves(arvore.raizes))}>Expandir tudo</button>
        <button type="button" className="sis-acao" onClick={() => setAbertas(new Set())}>Recolher tudo</button>
      </div>
      {alvo && nomeVista ? (
        <div className="fs-cabecalho">
          <p className="sis-resumo">{t(nomeVista.tipo === 'planta' ? 'm60_vista_planta' : nomeVista.tipo === 'corte' ? 'm60_vista_corte' : 'm60_vista_3d', { nome: nomeVista.nome })}</p>
          <Botao variante="small" disabled={Object.keys(filtro ?? {}).length === 0} onClick={() => aplicarFiltro(planejarMostrarTodos(filtro, alvo), 'Mostrar todos os sistemas')}>{t('m60_mostrar_todos')}</Botao>
          {alvo.tipo === 'nivel' || alvo.tipo === 'planta' ? (
            <Botao variante="small" onClick={() => aplicarFiltro(planejarCopiarParaPlantas(project, alvo, vista.levelId), 'Copiar filtro para as plantas do pavimento')}>{t('m60_copiar')}</Botao>
          ) : null}
        </div>
      ) : (
        <p className="sis-resumo">{t('m60_sem_vista')}</p>
      )}
      <SistemasPainel
        nos={nos}
        abertas={efetivas}
        onAlternar={alternar}
        acoesDaLinha={(no) => {
          const chave = chaveDoFiltroDoNo(no);
          const sistemaId = no.tipo === 'sistema' && no.chave.startsWith('sis:') ? no.chave.slice('sis:'.length) : null;
          return (
            <>
              {chave && alvo ? <FiltroSistemasBotoes chave={chave} rotulo={no.rotulo} alvo={alvo} filtro={filtro} todas={todasAsChavesDeFiltro} /> : null}
              {sistemaId ? (
                <Botao variante="small" onClick={() => entrarNoSistema(sistemaId)}>
                  {t('sis_modo_entrar')}
                </Botao>
              ) : null}
            </>
          );
        }}
      />
    </div>
  );
}
