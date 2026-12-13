import { fitasPorMaterial, listaCorteCsv, resumirLista, type LinhaLista } from '@hestia/engine';
import { fitaPorId, type Catalogo, type Material } from '@hestia/model';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { tm } from '../moveisTextos.ts';
import { agruparPorMaterial, rotulosDoCsv } from './familiaPlanoChapa.ts';
import { nomeDoArquivo, simboloVeio, textoArea, textoMetros, textoMm } from './familiaLista.ts';
import './familiaPlanoChapa.css';

/**
 * Painel "Lista de corte": peças agrupadas por chapa (iguais numa linha só, com quantidade), medidas, veio e fita por
 * lado, com CSV e o botão que leva ao plano de chapa. Serve ao móvel (editor de famílias) e ao projeto (orçamento).
 */

interface PropsPainel {
  linhas: readonly LinhaLista[];
  catalogo: Catalogo;
  /** Base do nome dos arquivos (limpa antes de usar). */
  nomeBase: string;
  /** Vai para a aba do plano de chapa; sem ele o botão não aparece. */
  aoVerPlano?: () => void;
  /** Controles acima da tabela (seletor de móvel, por exemplo). */
  topo?: ReactNode;
  /** Materiais do projeto/acabamentos para trocar ids por nomes; ausente = catálogo padrão. */
  materiais?: readonly Material[];
}

const LADOS_FITA: ReadonlyArray<{ chave: 'n' | 's' | 'l' | 'o'; rotulo: 'mov_fita_frente' | 'mov_fita_fundo' | 'mov_fita_esq' | 'mov_fita_dir' }> = [
  { chave: 'n', rotulo: 'mov_fita_frente' },
  { chave: 's', rotulo: 'mov_fita_fundo' },
  { chave: 'l', rotulo: 'mov_fita_dir' },
  { chave: 'o', rotulo: 'mov_fita_esq' },
];

export function FamiliaListaCortePainel({ linhas, catalogo, nomeBase, aoVerPlano, topo, materiais = [] }: PropsPainel): ReactElement {
  const [mensagem, setMensagem] = useState<string | null>(null);
  const grupos = useMemo(() => agruparPorMaterial(linhas, catalogo, materiais), [linhas, catalogo, materiais]);
  const totalPecas = grupos.reduce((soma, grupo) => soma + grupo.pecas, 0);
  const resumo = useMemo(() => resumirLista(linhas), [linhas]);
  const fitas = useMemo(() => fitasPorMaterial(resumo.fitaMetros, catalogo), [resumo, catalogo]);
  const csv = (): string => listaCorteCsv(linhas, catalogo, rotulosDoCsv((k) => tm(k)).lista);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(csv());
      setMensagem(tm('famcorte_csv_copiado'));
    } catch {
      setMensagem(tm('famcorte_csv_falhou'));
    }
  };
  const baixar = (): void => {
    void entregarArquivo({ nome: nomeDoArquivo(nomeBase, 'lista-corte', 'csv'), conteudo: csv() });
  };

  return (
    <div className="fam-lista-aba-conteudo">
      {topo}
      <div className="fam-lista-barra">
        <span className="fam-plano-resumo">{tm('famcorte_resumo', { n: totalPecas, g: linhas.length })}</span>
        <span className="fam-lista-msg" role="status">{mensagem}</span>
        <span className="fam-lista-espaco" />
        <button type="button" className="fam-bt" disabled={linhas.length === 0} onClick={() => { void copiar(); }}>{tm('famcorte_copiar_csv')}</button>
        <button type="button" className="fam-bt" disabled={linhas.length === 0} onClick={baixar}>{tm('famcorte_baixar_csv')}</button>
        {aoVerPlano !== undefined && (
          <button type="button" className="fam-bt pri" disabled={linhas.length === 0} title={tm('famcorte_ver_plano_dica')} onClick={aoVerPlano}>
            {tm('famcorte_ver_plano')}
          </button>
        )}
      </div>

      {fitas.length > 0 && (
        <p className="fam-hint">
          {tm('mov_lista_fita_material')}: {fitas.map((item) => `${item.material} ${textoMetros(item.metros)}`).join(' · ')}
        </p>
      )}

      {linhas.length === 0
        ? <p className="fam-hint">{tm('famcorte_sem_pecas')}</p>
        : (
          <div className="fam-tabela fam-lista-rolagem">
            <table className="fam-lista-tabela fam-plano-tabela">
              <thead>
                <tr>
                  <th className="n">{tm('mov_orc_qtd')}</th>
                  <th>{tm('mov_lista_peca')}</th>
                  <th className="n">{tm('mov_comprimento')}</th>
                  <th className="n">{tm('mov_largura')}</th>
                  <th className="n">{tm('mov_lista_espessura')}</th>
                  <th>{tm('mov_lista_veio')}</th>
                  {LADOS_FITA.map((lado) => <th key={lado.chave} className="fam-lista-fita-col">{tm(lado.rotulo)}</th>)}
                </tr>
              </thead>
              {grupos.map((grupo) => (
                <tbody key={grupo.chave}>
                  <tr className="fam-plano-grupo">
                    <th colSpan={10}>
                      {tm('famcorte_subtotal', { nome: grupo.nome, n: grupo.pecas, area: textoArea(grupo.areaM2, 3) })}
                    </th>
                  </tr>
                  {grupo.linhas.map((linha, indice) => (
                    <tr key={`${linha.nome}-${indice}`}>
                      <td className="n">{linha.quantidade}</td>
                      <td title={linha.nomes.join(' / ')}>{linha.nome}</td>
                      <td className="n">{textoMm(linha.comprimento)}</td>
                      <td className="n">{textoMm(linha.largura)}</td>
                      <td className="n">{textoMm(linha.espessura)}</td>
                      <td className="fam-lista-veio">{simboloVeio(linha.veio)}</td>
                      {LADOS_FITA.map((lado) => {
                        const fita = linha.fitaLados?.[lado.chave] ?? null;
                        return <td key={lado.chave} className="fam-lista-fita-col" title={fita === null ? undefined : (fitaPorId(catalogo, fita)?.nome ?? fita)}>{fita === null ? '' : '✔'}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
    </div>
  );
}
