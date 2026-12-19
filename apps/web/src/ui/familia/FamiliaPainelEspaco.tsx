import {
  copiarConteudoEspaco,
  encontrarVao,
  preencherVao,
  removerDivisao,
  resolverVaosCaixaria,
  type Vao,
} from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Lista } from '../kit/index.ts';
import type { SecaoPainel } from './camadas.ts';
import { DividirEmN, EditorItemDivisao, PortasNoEspaco } from './FamiliaCaixariaFacil.tsx';
import { EditorPreenchimentoVao } from './FamiliaCaixariaPecaCtrl.tsx';
import { nomeDoVao } from './FamiliaFachada.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Painel do ESPAÇO selecionado (contexto "Espaço" do painel contextual): nome, dividir em N, esvaziar (nicho), prateleiras e
 * divisórias com cota e setas, o que o espaço contém e, só no Avançado, as portas por espaço do modo antigo.
 */

interface DadosDoVao {
  vao: Vao;
  pai: Vao | null;
  extensaoXMm: number;
  extensaoZMm: number;
  profundidadeMm: number;
  espMm: number;
  /** Início do vão acima do chão (mm): a cota "do chão" soma isto ao espaço medido do fundo do vão. */
  baseMm: number;
}

function useDadosDoVao(vaoId: string): DadosDoVao | null {
  const familia = useFamilia((s) => s.historico.atual);
  const res = useResolucao();
  const resolvidos = useMemo(() => (familia.caixaria ? resolverVaosCaixaria(familia, res.env) : []), [familia, res.env]);
  if (!familia.caixaria) return null;
  const achado = encontrarVao(familia.caixaria.raiz, vaoId);
  if (achado === null) return null;
  const vr = resolvidos.find((v) => v.id === vaoId);
  const espBruta = res.env['esp'];
  return {
    vao: achado.vao,
    pai: achado.pai,
    extensaoXMm: vr ? Math.max(10, Math.round((vr.max[0] - vr.min[0]) * 1000)) : 800,
    extensaoZMm: vr ? Math.max(10, Math.round((vr.max[2] - vr.min[2]) * 1000)) : 700,
    profundidadeMm: vr ? Math.max(10, Math.round((vr.max[1] - vr.min[1]) * 1000)) : 560,
    espMm: typeof espBruta === 'number' && Number.isFinite(espBruta) && espBruta > 0 ? espBruta : 18,
    baseMm: vr ? Math.round(vr.min[2] * 1000 * 10) / 10 : 0,
  };
}

function contemIdNoVao(vao: Vao, alvoId: string): boolean {
  if (vao.id === alvoId) return true;
  return (vao.filhos ?? []).some((x) => x !== undefined && contemIdNoVao(x, alvoId));
}

function coletarDestinos(raiz: Vao, origem: Vao, out: string[] = []): string[] {
  if (raiz.id !== origem.id && !contemIdNoVao(origem, raiz.id)) out.push(raiz.id);
  for (const filho of raiz.filhos ?? []) if (filho !== undefined) coletarDestinos(filho, origem, out);
  return out;
}

export function PainelEspaco({ vaoId, secoes }: { vaoId: string; secoes: readonly SecaoPainel[] }): ReactElement | null {
  const { t } = useT();
  const raiz = useFamilia((s) => s.historico.atual.caixaria?.raiz);
  const [destinoCopia, setDestinoCopia] = useState('');
  const dados = useDadosDoVao(vaoId);
  const destinos = useMemo(() => {
    if (raiz === undefined || dados === null) return [];
    return coletarDestinos(raiz, dados.vao);
  }, [raiz, dados]);
  if (dados === null) return null;
  const { vao, pai } = dados;
  const preenchimento = vao.preenchimento && vao.preenchimento.tipo !== 'nenhum' ? vao.preenchimento : null;
  const extensaoDiv = vao.divisao?.eixo === 'x' ? dados.extensaoXMm : dados.extensaoZMm;
  const destinoAtual = destinos.includes(destinoCopia) ? destinoCopia : (destinos[0] ?? '');
  return (
    <>
      {secoes.map((id) => {
        switch (id) {
          case 'espaco_cabecalho':
            return (
              <div key={id}>
                <div className="fam-cx-sub fam-cx-sub-linha">
                  <span>{t('famf_espaco_sel', { nome: nomeDoVao(vao.id, t) })}</span>
                  <div className="fam-cx-pills">
                    {vao.id !== 'raiz' && (
                      <button type="button" className="fam-cx-pill" onClick={() => useFamilia.getState().set({ vaoSel: 'raiz' })}>{t('famf_movel_inteiro')}</button>
                    )}
                    {pai !== null && (
                      <button type="button" className="fam-cx-pill" onClick={() => useFamilia.getState().set({ vaoSel: pai.id })}>{t('famf_espaco_pai', { nome: nomeDoVao(pai.id, t) })}</button>
                    )}
                  </div>
                </div>
                <div className="fam-hint">{t('famf_espaco_medidas', { l: dados.extensaoXMm, a: dados.extensaoZMm, p: dados.profundidadeMm })}</div>
              </div>
            );
          case 'espaco_dividir':
            return <DividirEmN key={id} vaoId={vao.id} />;
          case 'espaco_esvaziar':
            return preenchimento === null ? null : (
              <div key={id} className="fam-cx-acoes-lin">
                <button type="button" className="fam-bt" title={t('famf_esvaziar_dica')}
                  onClick={() => executarPeca('Esvaziar o espaço', (f) => preencherVao(f, vao.id, { tipo: 'nenhum' }))}>{t('famf_esvaziar_espaco')}</button>
              </div>
            );
          case 'espaco_portas':
            return <PortasNoEspaco key={id} vaoId={vao.id} />;
          case 'espaco_divisorias':
            return vao.divisao === undefined ? null : (
              <div key={id}>
                <div className="fam-cx-sub">{vao.divisao.eixo === 'z' ? t('famf_prateleiras') : t('famf_divisorias')}</div>
                {vao.divisao.itens.map((item, idx) => (
                  <EditorItemDivisao key={item.id} vaoId={vao.id} indice={idx} itens={vao.divisao!.itens} eixo={vao.divisao!.eixo}
                    spanMm={extensaoDiv} espMm={dados.espMm} baseMm={dados.baseMm} />
                ))}
                <div className="fam-cx-acoes-lin">
                  <button type="button" className="fam-bt" onClick={() => executarPeca('Remover divisão do vão', (f) => removerDivisao(f, vao.id))}>{t('famf_remover_divisao')}</button>
                </div>
              </div>
            );
          case 'espaco_conteudo':
            return (
              <div key={id}>
                {preenchimento !== null && <EditorPreenchimentoVao vaoId={vao.id} p={preenchimento} />}
                {destinos.length > 0 && (
                  <div className="fam-cx-acoes-lin fam-cx-acoes-topo">
                    <Lista
                      ariaLabel={t('fame_copiar_espaco')}
                      value={destinoAtual}
                      opcoes={destinos.map((d) => ({ valor: d, rotulo: nomeDoVao(d, t) }))}
                      onChange={(v) => setDestinoCopia(v)}
                    />
                    <button
                      type="button"
                      className="fam-bt"
                      disabled={destinoAtual === ''}
                      onClick={() => executarPeca(t('fame_copiar_btn'), (f) => copiarConteudoEspaco(f, vao.id, destinoAtual))}
                    >
                      {t('fame_copiar_btn')}
                    </button>
                  </div>
                )}
              </div>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
