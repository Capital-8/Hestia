import { etiquetaDaLinha, type LinhaLista } from '@hestia/engine';
import type { Catalogo, Material } from '@hestia/model';
import type { ReactElement } from 'react';
import { nomeDoIdentificador } from './familiaLista.ts';

/** Aba Etiquetas: um cartão por linha da lista, com as três linhas prontas e a quantidade no canto. */

interface PropsEtiquetas {
  linhas: readonly LinhaLista[];
  /** Com o catálogo, a etiqueta impressa usa nomes de chapa/material/fita em vez de ids. */
  catalogo?: Catalogo;
  materiais?: readonly Material[];
}

export function FamiliaListaEtiquetas({ linhas, catalogo, materiais = [] }: PropsEtiquetas): ReactElement {
  const rotulo = catalogo === undefined ? undefined : (id: string): string => nomeDoIdentificador(catalogo, materiais, id);
  if (linhas.length === 0) {
    return <p className="fam-hint">Nenhuma peça para etiquetar.</p>;
  }
  return (
    <div className="fam-lista-etiquetas">
      {linhas.map((linha, indice) => {
        const [nome = '', dimensoes = '', fita = ''] = etiquetaDaLinha(linha, rotulo);
        return (
          <div className="fam-lista-etiqueta" key={`${linha.nome}-${indice}`}>
            <span className="fam-lista-etiqueta-qtd" title="Quantidade de peças iguais">{linha.quantidade}×</span>
            <div className="fam-lista-etiqueta-nome">{nome}</div>
            <div className="fam-lista-etiqueta-linha">{dimensoes}</div>
            <div className="fam-lista-etiqueta-linha">{fita}</div>
          </div>
        );
      })}
    </div>
  );
}
