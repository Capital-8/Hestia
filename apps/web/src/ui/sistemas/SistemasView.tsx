import { useMemo, useState, type ReactElement } from 'react';
import { montarArvoreSistemas } from '@hestia/engine';
import { useProject } from '../../editor/controller.ts';
import { SistemasPainel } from './SistemasPainel.tsx';
import { abertasPadrao, filtrarArvore, todasAsChaves } from './sistemasFiltro.ts';

/*
 * Visão do navegador de sistemas (ficha F7): monta a árvore a partir do projeto (`montarArvoreSistemas`, pura), guarda o
 * filtro de texto e quais nós estão abertos. Com filtro, abre o caminho inteiro dos nós que casam.
 */
export function SistemasView(): ReactElement {
  const project = useProject();
  const arvore = useMemo(() => montarArvoreSistemas(project), [project]);
  const [texto, setTexto] = useState('');
  const [abertas, setAbertas] = useState<Set<string>>(() => abertasPadrao(arvore.raizes));
  const nos = useMemo(() => filtrarArvore(arvore.raizes, texto), [arvore, texto]);
  const efetivas = texto.trim() ? todasAsChaves(nos) : abertas;

  const alternar = (chave: string): void =>
    setAbertas((atual) => {
      const prox = new Set(atual);
      if (prox.has(chave)) prox.delete(chave);
      else prox.add(chave);
      return prox;
    });

  return (
    <div className="sis-view">
      <p className="sis-resumo">
        {arvore.elementos} {arvore.elementos === 1 ? 'elemento' : 'elementos'} · {arvore.problemas} {arvore.problemas === 1 ? 'problema' : 'problemas'} na rede
      </p>
      <div className="sis-barra">
        <input type="search" className="sis-filtro" placeholder="Filtrar por nome" aria-label="Filtrar sistemas e elementos" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <button type="button" className="sis-acao" onClick={() => setAbertas(todasAsChaves(arvore.raizes))}>Expandir tudo</button>
        <button type="button" className="sis-acao" onClick={() => setAbertas(new Set())}>Recolher tudo</button>
      </div>
      <SistemasPainel nos={nos} abertas={efetivas} onAlternar={alternar} />
    </div>
  );
}
