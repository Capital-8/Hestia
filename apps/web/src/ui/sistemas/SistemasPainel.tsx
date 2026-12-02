import type { ReactElement } from 'react';
import type { NoArvore } from '@hestia/engine';
import { irParaNo, selecionarNo } from './sistemasAcoes.ts';
import { resumoDoNo, rotuloTipo } from './sistemasFiltro.ts';

/*
 * Árvore do navegador de sistemas (ficha F7). Apresentação pura: quem decide o que está aberto e o filtro é a visão
 * (`SistemasView`). Clicar o rótulo seleciona o nó (todos os seus elementos); "Ir para" enquadra; ⚠ marca problema da rede.
 */

interface Props {
  nos: readonly NoArvore[];
  abertas: ReadonlySet<string>;
  onAlternar: (chave: string) => void;
}

export function SistemasPainel({ nos, abertas, onAlternar }: Props): ReactElement {
  if (nos.length === 0) return <p className="sis-vazio">Nenhum sistema ou elemento encontrado.</p>;
  return (
    <ul className="sis-arvore" role="tree">
      {nos.map((n) => (
        <Linha key={n.chave} no={n} nivel={0} abertas={abertas} onAlternar={onAlternar} />
      ))}
    </ul>
  );
}

function Linha({ no, nivel, abertas, onAlternar }: { no: NoArvore; nivel: number; abertas: ReadonlySet<string>; onAlternar: (chave: string) => void }): ReactElement {
  const temFilhos = no.filhos.length > 0;
  const aberta = temFilhos && abertas.has(no.chave);
  return (
    <li className="sis-no" role="treeitem" aria-expanded={temFilhos ? aberta : undefined} data-tipo={no.tipo}>
      <div className="sis-linha" style={{ paddingLeft: 6 + nivel * 14 }}>
        <button type="button" className="sis-seta" disabled={!temFilhos} aria-label={aberta ? `Recolher ${no.rotulo}` : `Expandir ${no.rotulo}`} onClick={() => onAlternar(no.chave)}>
          {temFilhos ? (aberta ? '▾' : '▸') : ''}
        </button>
        <button type="button" className="sis-rotulo" title={`${rotuloTipo(no)}: selecionar todos (${no.ids.length})`} onClick={() => selecionarNo(no)}>
          <span className="sis-tipo">{rotuloTipo(no)}</span> {no.rotulo}
        </button>
        {no.problemas > 0 ? (
          <span className="sis-problema" title={`${no.problemas} ${no.problemas === 1 ? 'problema' : 'problemas'} na Verificar rede`} aria-label={`${no.problemas} problemas na Verificar rede`}>
            ⚠ {no.problemas}
          </span>
        ) : null}
        <span className="sis-contador">{resumoDoNo(no)}</span>
        {no.ids.length > 0 ? (
          <button type="button" className="chiplink sis-ir" aria-label={`Ir para ${no.rotulo}`} onClick={() => irParaNo(no)}>
            Ir para
          </button>
        ) : null}
      </div>
      {aberta ? (
        <ul role="group">
          {no.filhos.map((f) => (
            <Linha key={f.chave} no={f} nivel={nivel + 1} abertas={abertas} onAlternar={onAlternar} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
