import { useT } from '../../editor/i18n.ts';
import { decimalSymbolFor, type Lang } from '@hestia/model';
import { fitasPorMaterial, type FerragemResolvida, type GrupoProducao, type LinhaLista, type ProducaoLista, type ResumoLista } from '@hestia/engine';
import type { Catalogo, Material } from '@hestia/model';
import { memo, type ReactElement } from 'react';
import { nomeDoIdentificador, simboloVeio, textoArea, textoMetros, textoMm, textoVolume } from './familiaLista.ts';
import { tm } from '../moveisTextos.ts';

/** Aba Lista: tabela de peças agrupadas, resumo de áreas/fitas/usinagens e tabela de ferragens. */

interface PropsLista {
  linhas: readonly LinhaLista[];
  resumo: ResumoLista;
  ferragens: readonly FerragemResolvida[];
  catalogo: Catalogo;
  /** Materiais do projeto/acabamentos para trocar ids por nomes; ausente = catálogo padrão. */
  materiais?: readonly Material[];
  /** Lista de produção agrupada (Chapas, Peças curvas, Fita, Estofados, Ferragens); ausente = tabela legada. */
  producao?: ProducaoLista;
}

const LADOS_FITA: ReadonlyArray<{ chave: 'n' | 's' | 'l' | 'o'; rotulo: 'mov_fita_frente' | 'mov_fita_fundo' | 'mov_fita_esq' | 'mov_fita_dir' }> = [
  { chave: 'n', rotulo: 'mov_fita_frente' },
  { chave: 's', rotulo: 'mov_fita_fundo' },
  { chave: 'l', rotulo: 'mov_fita_dir' },
  { chave: 'o', rotulo: 'mov_fita_esq' },
];

const LADOS_PRODUCAO: ReadonlyArray<{ chave: 'c1' | 'c2' | 'l1' | 'l2'; rotulo: 'mov_fita_c1' | 'mov_fita_c2' | 'mov_fita_l1' | 'mov_fita_l2' }> = [
  { chave: 'c1', rotulo: 'mov_fita_c1' },
  { chave: 'c2', rotulo: 'mov_fita_c2' },
  { chave: 'l1', rotulo: 'mov_fita_l1' },
  { chave: 'l2', rotulo: 'mov_fita_l2' },
];

function identificacao(catalogo: Catalogo, materiais: readonly Material[], linha: LinhaLista): string {
  return nomeDoIdentificador(catalogo, materiais, linha.chapa ?? linha.material);
}

const GRUPOS_PRODUCAO: ReadonlyArray<{ id: GrupoProducao; rotulo: 'mov_prod_grupo_chapas' | 'mov_prod_grupo_curvas' | 'mov_prod_grupo_fita' | 'mov_prod_grupo_estofados' | 'mov_prod_grupo_ferragens' }> = [
  { id: 'chapas', rotulo: 'mov_prod_grupo_chapas' },
  { id: 'pecas_curvas', rotulo: 'mov_prod_grupo_curvas' },
  { id: 'fita', rotulo: 'mov_prod_grupo_fita' },
  { id: 'estofados', rotulo: 'mov_prod_grupo_estofados' },
  { id: 'ferragens', rotulo: 'mov_prod_grupo_ferragens' },
];

/** Número curto (até uma casa) com o separador do idioma: ângulo em graus e densidade da espuma. */
const textoCurto = (v: number | null, lang: Lang): string => (v === null ? '' : String(Math.round(v * 10) / 10).replace('.', decimalSymbolFor(lang)));

function celulaFita(fita: string | null): string {
  return fita === null ? '' : '✔';
}

function FamiliaListaProducao({ producao, catalogo, materiais }: { producao: ProducaoLista; catalogo: Catalogo; materiais: readonly Material[] }): ReactElement {
  const { lang } = useT();
  return (
    <div className="fam-lista-aba-conteudo">
      {producao.avisos.length > 0 && (
        <ul className="fam-lista-avisos" role="alert">
          {producao.avisos.map((aviso, i) => (
            <li key={`${aviso.ids.join('-')}-${i}`}>
              {tm('mov_prod_aviso_raio_item', { nome: aviso.nome, raio: textoMm(aviso.raio), minimo: textoMm(aviso.raioMinimo) })}
            </li>
          ))}
        </ul>
      )}
      <div className="fam-tabela fam-lista-rolagem fam-lista-producao-rolagem">
        <table className="fam-lista-tabela fam-lista-producao">
          <thead>
            <tr>
              <th>{tm('mov_prod_col_grupo')}</th>
              <th className="n">{tm('mov_orc_qtd')}</th>
              <th>{tm('mov_lista_peca')}</th>
              <th>{tm('mov_papel')}</th>
              <th>{tm('mov_chapa')}</th>
              <th>{tm('fam_ui_col_material')}</th>
              <th className="n">{tm('mov_comprimento')}</th>
              <th className="n">{tm('mov_largura')}</th>
              <th className="n">{tm('mov_lista_espessura')}</th>
              <th>{tm('mov_lista_veio')}</th>
              {LADOS_PRODUCAO.map((lado) => <th key={lado.chave} className="fam-lista-fita-col">{tm(lado.rotulo)}</th>)}
              <th className="n">{tm('mov_lista_furos')}</th>
              <th className="n">{tm('mov_lista_rasgos')}</th>
              <th className="n">{tm('mov_lista_recortes')}</th>
              <th className="n">{tm('mov_lista_area')}</th>
              <th className="n">{tm('mov_prod_col_raio')}</th>
              <th className="n">{tm('mov_prod_col_angulo')}</th>
              <th className="n">{tm('mov_prod_col_arco')}</th>
              <th className="n">{tm('mov_prod_col_raio_min')}</th>
              <th>{tm('mov_prod_col_aviso')}</th>
              <th>{tm('mov_prod_col_fita_tipo')}</th>
              <th className="n">{tm('mov_prod_col_metros_fita')}</th>
              <th className="n">{tm('mov_prod_col_tecido_m2')}</th>
              <th className="n">{tm('mov_prod_col_tecido_linear')}</th>
              <th className="n">{tm('mov_prod_col_espuma_m3')}</th>
              <th className="n">{tm('mov_prod_col_densidade')}</th>
              <th className="n">{tm('mov_prod_col_espessura_espuma')}</th>
              <th>{tm('mov_codigo')}</th>
            </tr>
          </thead>
          {GRUPOS_PRODUCAO.map((grupo) => {
            const linhasGrupo = producao.linhas.filter((l) => l.grupo === grupo.id);
            return (
              <tbody key={grupo.id}>
                <tr className="fam-lista-producao-grupo">
                  <th colSpan={31}>{tm(grupo.rotulo)}</th>
                </tr>
                {linhasGrupo.length === 0 && (
                  <tr><td colSpan={31} className="fam-hint">—</td></tr>
                )}
                {linhasGrupo.map((l, indice) => (
                  <tr key={`${grupo.id}-${l.nome}-${indice}`}>
                    <td>{tm(grupo.rotulo)}</td>
                    <td className="n">{l.quantidade}</td>
                    <td title={l.nomes.join(' / ')}>{l.nome}</td>
                    <td>{l.papel}</td>
                    <td>{l.chapa === null ? '' : nomeDoIdentificador(catalogo, materiais, l.chapa)}</td>
                    <td>{l.material === null ? '' : nomeDoIdentificador(catalogo, materiais, l.material)}</td>
                    <td className="n">{l.comprimento === null ? '' : textoMm(l.comprimento)}</td>
                    <td className="n">{l.largura === null ? '' : textoMm(l.largura)}</td>
                    <td className="n">{l.espessura === null ? '' : textoMm(l.espessura)}</td>
                    <td className="fam-lista-veio">{simboloVeio(l.veio)}</td>
                    {LADOS_PRODUCAO.map((lado) => {
                      const fita = l.fita[lado.chave];
                      return (
                        <td key={lado.chave} className="fam-lista-fita-col" title={fita === null ? undefined : nomeDoIdentificador(catalogo, materiais, fita)}>
                          {celulaFita(fita)}
                        </td>
                      );
                    })}
                    <td className="n">{l.furos}</td>
                    <td className="n">{l.rasgos}</td>
                    <td className="n">{l.recortes}</td>
                    <td className="n">{l.area === null ? '' : textoArea(l.area, 4)}</td>
                    <td className="n">{l.raio === null ? '' : textoMm(l.raio)}</td>
                    <td className="n">{textoCurto(l.angulo, lang)}</td>
                    <td className="n">{l.comprimentoArco === null ? '' : textoMm(l.comprimentoArco)}</td>
                    <td className="n">{l.raioMinimo === null ? '' : textoMm(l.raioMinimo)}</td>
                    <td>{l.aviso === '' ? '' : tm('mov_prod_aviso_raio')}</td>
                    <td>{l.fitaTipo === '' ? '' : nomeDoIdentificador(catalogo, materiais, l.fitaTipo)}</td>
                    <td className="n">{l.metrosFita === null ? '' : textoMetros(l.metrosFita)}</td>
                    <td className="n">{l.tecidoM2 === null ? '' : textoArea(l.tecidoM2, 4)}</td>
                    <td className="n">{l.tecidoLinearM === null ? '' : textoMetros(l.tecidoLinearM)}</td>
                    <td className="n">{l.espumaM3 === null ? '' : textoVolume(l.espumaM3, 4)}</td>
                    <td className="n">{l.densidadeKgM3 === null ? '' : textoCurto(l.densidadeKgM3, lang)}</td>
                    <td className="n">{l.espessuraEspumaMm === null ? '' : textoMm(l.espessuraEspumaMm)}</td>
                    <td className="mono">{l.codigo ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>

      <div className="fam-lista-resumo">
        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_prod_totais')}</div>
          <ul className="fam-lista-resumo-lista">
            <li>{tm('mov_prod_total_chapas', { n: producao.totais.totalPecasChapas, area: textoArea(producao.totais.areaChapasM2, 4) })}</li>
            <li>{tm('mov_prod_total_curvas', { n: producao.totais.totalPecasCurvas, comp: textoMetros(producao.totais.comprimentoCurvasM), area: textoArea(producao.totais.areaCurvasM2, 4) })}</li>
            <li>{tm('mov_prod_total_fita', { metros: textoMetros(producao.totais.totalFitaMetros) })}</li>
            <li>{tm('mov_prod_total_estofados', { n: producao.totais.totalEstofados, tecido: textoArea(producao.totais.tecidoM2, 4), linear: textoMetros(producao.totais.tecidoLinearM), espuma: textoVolume(producao.totais.espumaM3, 4) })}</li>
            <li>{tm('mov_prod_total_ferragens', { n: producao.totais.totalFerragens })}</li>
          </ul>
        </div>
        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_lista_fita_material')}</div>
          {producao.fita.itens.length === 0
            ? <div className="fam-hint">{tm('mov_sem_fita')}</div>
            : (
              <ul className="fam-lista-resumo-lista">
                {producao.fita.itens.map((item) => (
                  <li key={item.fita}>{nomeDoIdentificador(catalogo, materiais, item.fita)}: {textoMetros(item.metros)}</li>
                ))}
              </ul>
            )}
        </div>
      </div>
    </div>
  );
}

export const FamiliaListaTabela = memo(function FamiliaListaTabela({ linhas, resumo, ferragens, catalogo, materiais = [], producao }: PropsLista): ReactElement {
  if (producao !== undefined) {
    return <FamiliaListaProducao producao={producao} catalogo={catalogo} materiais={materiais} />;
  }
  return (
    <div className="fam-lista-aba-conteudo">
      <div className="fam-tabela fam-lista-rolagem">
        <table className="fam-lista-tabela">
          <thead>
            <tr>
              <th className="n">{tm('mov_orc_qtd')}</th>
              <th>{tm('mov_lista_peca')}</th>
              <th>{tm('mov_papel')}</th>
              <th>{tm('mov_lista_chapa_material')}</th>
              <th className="n">{tm('mov_comprimento')}</th>
              <th className="n">{tm('mov_largura')}</th>
              <th className="n">{tm('mov_lista_espessura')}</th>
              <th>{tm('mov_lista_veio')}</th>
              {LADOS_FITA.map((lado) => <th key={lado.chave} className="fam-lista-fita-col">{tm(lado.rotulo)}</th>)}
              <th className="n">{tm('mov_lista_furos')}</th>
              <th className="n">{tm('mov_lista_rasgos')}</th>
              <th className="n">{tm('mov_lista_recortes')}</th>
              <th className="n">{tm('mov_lista_area')}</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && (
              <tr><td colSpan={16} className="fam-hint">{tm('mov_lista_sem_pecas')}</td></tr>
            )}
            {linhas.map((linha, indice) => (
              <tr key={`${linha.nome}-${indice}`}>
                <td className="n">{linha.quantidade}</td>
                <td title={linha.nomes.join(' / ')}>{linha.nome}</td>
                <td>{linha.papel}</td>
                <td>{identificacao(catalogo, materiais, linha)}</td>
                <td className="n">{textoMm(linha.comprimento)}</td>
                <td className="n">{textoMm(linha.largura)}</td>
                <td className="n">{textoMm(linha.espessura)}</td>
                <td className="fam-lista-veio">{simboloVeio(linha.veio)}</td>
                {LADOS_FITA.map((lado) => {
                  const fita = linha.fitaLados?.[lado.chave] ?? null;
                  return (
                    <td key={lado.chave} className="fam-lista-fita-col" title={fita === null ? undefined : nomeDoIdentificador(catalogo, materiais, fita)}>
                      {fita === null ? '' : '✔'}
                    </td>
                  );
                })}
                <td className="n">{linha.furos}</td>
                <td className="n">{linha.rasgos}</td>
                <td className="n">{linha.recortes}</td>
                <td className="n">{textoArea(linha.area, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="fam-lista-resumo">
        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_orc_resumo')}</div>
          <div><b>{resumo.totalPecas}</b> {tm('mov_pecas_min')}</div>
          <div>{tm('mov_area_total')} {textoArea(resumo.areaM2, 4)}</div>
        </div>

        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_lista_area_chapa')}</div>
          {resumo.porChapa.length === 0
            ? <div className="fam-hint">{tm('mov_sem_pecas')}</div>
            : (
              <ul className="fam-lista-resumo-lista">
                {resumo.porChapa.map((item) => (
                  <li key={`${item.chapa ?? 'sem'}-${item.material ?? ''}-${item.espessura}`}>
                    {nomeDoIdentificador(catalogo, materiais, item.chapa ?? item.material)} · {textoMm(item.espessura)} mm — {textoArea(item.area, 4)}
                    <span className="fam-mut">{item.pecas} {tm('mov_pecas_min')}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_lista_fita_material')}</div>
          {resumo.fitaMetros.length === 0
            ? <div className="fam-hint">{tm('mov_sem_fita')}</div>
            : (
              <ul className="fam-lista-resumo-lista">
                {fitasPorMaterial(resumo.fitaMetros, catalogo).map((item) => (
                  <li key={item.material}>
                    {item.material}: {textoMetros(item.metros)}
                    <span className="fam-mut" title={item.fitas.join(' / ')}>{item.fitas.join(' / ')}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="fam-lista-resumo-bloco">
          <div className="fam-lista-resumo-titulo">{tm('mov_lista_usinagens')}</div>
          <div>{tm('mov_lista_furos')}: {resumo.usinagens.furos}</div>
          <div>{tm('mov_lista_rasgos')}: {resumo.usinagens.rasgos}</div>
          <div>{tm('mov_lista_recortes')}: {resumo.usinagens.recortes}</div>
        </div>
      </div>

      <div className="fam-lista-ferragens">
        <div className="fam-lista-resumo-titulo">{tm('mov_orc_ferragens')}</div>
        {ferragens.length === 0
          ? <p className="fam-hint">{tm('mov_orc_sem_ferragem_config')}</p>
          : (
            <div className="fam-tabela fam-lista-rolagem">
              <table className="fam-lista-tabela">
                <thead>
                  <tr><th>{tm('mov_nome')}</th><th>{tm('mov_codigo')}</th><th className="n">{tm('mov_quantidade')}</th></tr>
                </thead>
                <tbody>
                  {ferragens.map((ferragem) => (
                    <tr key={ferragem.id}>
                      <td>{ferragem.nome}</td>
                      <td className="mono">{ferragem.codigo ?? '—'}</td>
                      <td className="n">{ferragem.quantidade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );
});
