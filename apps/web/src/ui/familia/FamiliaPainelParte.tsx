import { converterPecaEmEditavel, definirOpcaoParametro, reunirItem, separarItem, type ParametroDaParte, type ParteMovel, type Valor } from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Dica } from '../kit/index.ts';
import { abaDaCamada, CATEGORIAS_DA_ABA, type CamadaFamilia } from './camadas.ts';
import { Linha } from './FamiliaOpcoesMovel.tsx';
import { converterCorpo } from './malhaEditorEstado.ts';
import { nomeDaParte, partesDaAba, usePartes } from './partesMovel.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Painel da PARTE do móvel (0.3.0): clicou nos pés, o painel mostra SÓ o que afeta os pés. Os parâmetros vêm da análise das
 * fórmulas (`analisarPartes` do modelo), sem nada configurado por móvel. "Editar só este" separa o item do conjunto
 * (reversível com "Voltar ao grupo"); parte sem nenhum parâmetro oferece "Converter para editável". Cada edição é um passo
 * de desfazer.
 */

function ListaParametros({ itens, aplicar, valorDe, nomes, total, t }: {
  itens: readonly ParametroDaParte[];
  aplicar: (p: ParametroDaParte['parametro']) => (v: Valor) => void;
  valorDe: (p: ParametroDaParte['parametro']) => Valor | undefined;
  nomes: ReadonlyMap<string, string>;
  /** Quantas partes o móvel tem: um parâmetro que mexe em todas as outras vira "o móvel todo" em vez de uma lista. */
  total: number;
  t: (k: keyof Dict, a?: Record<string, string | number>) => string;
}): ReactElement {
  return (
    <>
      {itens.map((x) => (
        <div key={x.parametro.id} className="par-linha" data-testid={`par-param-${x.parametro.id}`}>
          <Linha p={x.parametro} valor={valorDe(x.parametro)} aplicar={aplicar(x.parametro)} />
          {x.tambemAfeta.length > 0 && !(x.tambemAfeta.length >= total - 1 && total > 2) && (
            <div className="par-tambem">{t('par_tambem', { partes: x.tambemAfeta.map((id) => nomes.get(id) ?? id).join(', ') })}</div>
          )}
        </div>
      ))}
    </>
  );
}

/** Painel de uma parte (a selecionada no 3D ou a primeira da aba aberta). */
export function PainelParteMovel({ camada }: { camada: CamadaFamilia }): ReactElement {
  const { t } = useT();
  const { partes, analise } = usePartes();
  const res = useResolucao();
  const executar = useFamilia((s) => s.executar);
  const parteMovelSel = useFamilia((s) => s.parteMovelSel);
  const itemParteSel = useFamilia((s) => s.itemParteSel);
  const [erro, setErro] = useState<string | null>(null);
  const aba = abaDaCamada(camada);
  const daAba: ParteMovel[] = aba === null ? partes : partesDaAba(partes, aba);
  const selecionada = parteMovelSel === null ? undefined : partes.find((p) => p.id === parteMovelSel);
  const parte = selecionada ?? daAba[0];
  // Sem parte clicada, a aba abre na primeira parte dela: o painel nunca fica vazio nem mostra o móvel inteiro.
  useEffect(() => {
    if (parte !== undefined && parteMovelSel === null) useFamilia.getState().selecionarParteMovel(parte.id, null);
  }, [parte, parteMovelSel]);
  if (parte === undefined) return <Dica>{t('par_sem_parte')}</Dica>;
  const a = analise.get(parte.id)!;
  const nomes = new Map(partes.map((p) => [p.id, nomeDaParte(p, t)]));
  const item = parte.itens.find((i) => i.id === itemParteSel?.id && i.tipo === itemParteSel.tipo) ?? parte.itens[0]!;
  const valorDe = (p: ParametroDaParte['parametro']): Valor | undefined => (res.env[p.id] as Valor | undefined) ?? p.padrao;
  const aplicar = (p: ParametroDaParte['parametro']) => (v: Valor): void => {
    const motivo = executar(`${nomeDaParte(parte, t)}: ${p.nome}`, (f) => definirOpcaoParametro(f, p.id, v));
    setErro(motivo);
    if (motivo === null) useFamilia.getState().limparValor(p.id);
  };
  const separar = (): void => {
    const motivo = executar(t('par_editar_so_este_rotulo', { nome: item.nome }), (f) => separarItem(f, item.tipo, item.id));
    setErro(motivo);
    if (motivo === null) {
      useFamilia.getState().selecionarParteMovel(`solo:${item.id}`, { tipo: item.tipo, id: item.id });
      useAvisoDesfazer.getState().mostrar(t('par_separou', { nome: item.nome }), () => useFamilia.getState().desfazer(), 6000);
    }
  };
  const reunir = (): void => {
    const motivo = executar(t('par_voltar_grupo'), (f) => reunirItem(f, item.tipo, item.id));
    setErro(motivo);
    if (motivo === null) useFamilia.getState().selecionarParteMovel(null);
  };
  const converter = (): void => {
    const motivo = item.tipo === 'corpo' ? converterCorpo(item.id) : executar('Converter para editável', (f) => converterPecaEmEditavel(f, item.id));
    setErro(motivo);
    if (motivo === null) useAvisoDesfazer.getState().mostrar(t('par_converter_ok'), () => useFamilia.getState().desfazer(), 8000);
  };
  const irmas = aba === null ? [] : daAba;
  return (
    <div className="fam-grp par-painel" data-testid="painel-parte" data-parte={parte.id}>
      <div className="fam-gh">{t('par_titulo', { nome: nomeDaParte(parte, t), n: parte.itens.length })}</div>
      {irmas.length > 1 && CATEGORIAS_DA_ABA[aba!].length > 1 && (
        <div className="par-irmas" role="group">
          {irmas.map((p) => (
            <button key={p.id} type="button" className={`fam-bt${p.id === parte.id ? ' on' : ''}`} aria-pressed={p.id === parte.id}
              onClick={() => useFamilia.getState().selecionarParteMovel(p.id, null)}>{nomeDaParte(p, t)}</button>
          ))}
        </div>
      )}
      {parte.separada ? <Dica>{t('par_separado_dica')}</Dica> : parte.itens.length > 1 && <Dica>{t('par_grupo_dica', { n: parte.itens.length })}</Dica>}
      {parte.itens.length > 1 && (
        <div className="par-itens" role="group" aria-label={t('par_itens')}>
          {parte.itens.slice(0, 12).map((i) => (
            <button key={`${i.tipo}-${i.id}`} type="button" className={`fam-bt${i.id === item.id ? ' on' : ''}`} aria-pressed={i.id === item.id}
              title={i.nome} onClick={() => useFamilia.getState().selecionarParteMovel(parte.id, { tipo: i.tipo, id: i.id })}>{i.nome}</button>
          ))}
          {parte.itens.length > 12 && <span className="fam-mut">+{parte.itens.length - 12}</span>}
        </div>
      )}
      <div className="fam-cx-acoes-lin par-acoes">
        {parte.separada ? (
          <button type="button" className="fam-bt" data-testid="par-voltar-grupo" title={t('par_voltar_grupo_dica')} onClick={reunir}>{t('par_voltar_grupo')}</button>
        ) : (
          <button type="button" className="fam-bt" data-testid="par-editar-so-este" title={t('par_editar_so_este_dica')} onClick={separar}>{t('par_editar_so_este', { nome: item.nome })}</button>
        )}
      </div>
      {a.semParametros ? (
        <>
          <Dica>{t('par_sem_param')}</Dica>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" data-testid="par-converter" title={t('par_converter_dica')} onClick={converter}>{t('par_converter')}</button>
          </div>
        </>
      ) : (
        <>
          <ListaParametros itens={a.principais} aplicar={aplicar} valorDe={valorDe} nomes={nomes} total={partes.length} t={t} />
          {a.posicao.length > 0 && (
            <details className="fam-opc-finos"><summary>{t('par_posicao', { n: a.posicao.length })}</summary>
              <ListaParametros itens={a.posicao} aplicar={aplicar} valorDe={valorDe} nomes={nomes} total={partes.length} t={t} /></details>
          )}
          {a.gerais.length > 0 && (
            <details className="fam-opc-finos" open><summary>{t('par_gerais', { n: a.gerais.length })}</summary>
              <ListaParametros itens={a.gerais} aplicar={aplicar} valorDe={valorDe} nomes={nomes} total={partes.length} t={t} /></details>
          )}
          {a.principais.length === 0 && <Dica>{t('par_so_posicao')}</Dica>}
        </>
      )}
      {erro !== null && <Dica>{erro}</Dica>}
    </div>
  );
}
