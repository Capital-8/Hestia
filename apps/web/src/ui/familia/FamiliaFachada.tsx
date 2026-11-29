import {
  ajustarGavetaDaFachada,
  ajustarPortaDaFachada,
  apagarParteFachada,
  completarGavetasDaFachada,
  conferirGavetasDaFachada,
  cortesDaFachada,
  definirFolgaFrentes,
  definirSobreposicaoFrentes,
  desenharGavetasNaFachada,
  desenharPortaNaFachada,
  dividirParteFachada,
  espacosComPortaPropria,
  folgaDoRegistro,
  gavetasAtrasDePortas,
  gavetasDaFachadaSemCaixa,
  largurasDasFolhasMm,
  limitarAlturaDaCaixa,
  mesclarPartesFachada,
  migrarPortasDosEspacos,
  removerCorteFachada,
  removerPrateleiraQueColide,
  retanguloDaParteMm,
  retanguloFinalDaFrente,
  sincronizarCaixaria,
  SOBREPOSICAO_PADRAO,
  type Caixaria,
  type FrenteModulo,
  type ProblemaDaGavetaFachada,
  type SobreposicaoFrente,
} from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { FerragensDaParte, SecaoFerragensPadrao } from './FamiliaFerragens.tsx';
import { LinhaNumero, LinhaSelect } from './FamiliaCaixariaBase.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { medidasParaGrade, type MedidasGrade } from './frentesTela.ts';

/*
 * Seção FACHADA do painel de propriedades (jeito principal de pôr portas): opções da ferramenta Desenhar porta, da ferramenta
 * Dividir frente, padrão do móvel (sobreposição e folga), linhas de corte, a parte selecionada e a migração das portas por
 * espaço. Cada gravação é um passo de desfazer; a recusa aparece abaixo do campo.
 */

/** Nome do espaço para a tela ("Móvel inteiro" ou "Espaço 4"), nunca o id interno. */
export function nomeDoVao(id: string, t: (k: 'famf_movel_inteiro' | 'famf_espaco_n', args?: Record<string, string | number>) => string): string {
  if (id === 'raiz') return t('famf_movel_inteiro');
  const m = /^v(\d+)$/.exec(id);
  return m ? t('famf_espaco_n', { n: m[1]! }) : id;
}

/** Medidas da grade da frente (L, A, P, espessura), recalculadas só quando a resolução ou os parâmetros mudam. */
export function useMedidasDaGrade(): MedidasGrade {
  const parametros = useFamilia((s) => s.historico.atual.parametros);
  const res = useResolucao();
  return useMemo(() => medidasParaGrade(res.env, parametros), [res.env, parametros]);
}

const SOBREPOSICOES: SobreposicaoFrente[] = ['sobreposta', 'meia', 'embutida'];
const CHAVE_SOBRE: Record<SobreposicaoFrente, keyof Dict> = {
  sobreposta: 'famf_sobre_sobreposta',
  meia: 'famf_sobre_meia',
  embutida: 'famf_sobre_embutida',
};

function Pills({ valores, atual, rotulo, onEscolher }: {
  valores: ReadonlyArray<[string, string]>; atual: string; rotulo: string; onEscolher: (v: string) => void;
}): ReactElement {
  return (
    <div className="fam-row">
      <label>{rotulo}</label>
      <div className="fam-cx-pills" style={{ padding: 0 }}>
        {valores.map(([v, r]) => (
          <button key={v} type="button" className={`fam-cx-pill${atual === v ? ' on' : ''}`} onClick={() => onEscolher(v)}>{r}</button>
        ))}
      </div>
    </div>
  );
}

function OpcoesDesenharPorta(): ReactElement {
  const { t } = useT();
  const folhas = useFamilia((s) => s.folhasDesenho);
  const lado = useFamilia((s) => s.ladoDesenho);
  const sobre = useFamilia((s) => s.sobreposicaoDesenho);
  const folga = useFamilia((s) => s.folgaDesenho);
  const set = useFamilia.getState().set;
  return (
    <>
      <div className="fam-hint">{t('famf_fach_dica_porta')}</div>
      <Pills rotulo={t('famf_fach_folhas')} atual={String(folhas)} valores={[['1', '1'], ['2', '2'], ['3', '3']]}
        onEscolher={(v) => set({ folhasDesenho: Number(v) })} />
      <LinhaNumero id="fach-folhas-n" rotulo={t('famf_fach_folhas_outro')} valor={folhas} min={1} max={12}
        onChange={(n) => Number.isInteger(n) && set({ folhasDesenho: n })} />
      {folhas === 1 && (
        <Pills rotulo={t('famf_fach_lado')} atual={lado} valores={[['esquerda', t('famf_lado_esquerda')], ['direita', t('famf_lado_direita')]]}
          onEscolher={(v) => set({ ladoDesenho: v === 'direita' ? 'direita' : 'esquerda' })} />
      )}
      <LinhaSelect id="fach-sobre-nova" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => set({ sobreposicaoDesenho: v === 'padrao' ? null : (v as SobreposicaoFrente) })} />
      <LinhaNumero id="fach-folga-nova" rotulo={`${t('famf_fach_folga')}${folga === null ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={folga ?? 2} min={0} max={10} step={0.5} onChange={(n) => set({ folgaDesenho: n })} />
      {folga !== null && (
        <div className="fam-cx-acoes-lin"><button type="button" className="fam-bt" onClick={() => set({ folgaDesenho: null })}>{t('famf_sobre_padrao')}</button></div>
      )}
    </>
  );
}

function OpcoesDesenharGaveta(): ReactElement {
  const { t } = useT();
  const qtd = useFamilia((s) => s.gavetasDesenho);
  const sobre = useFamilia((s) => s.sobreposicaoDesenho);
  const folga = useFamilia((s) => s.folgaDesenho);
  const set = useFamilia.getState().set;
  return (
    <>
      <div className="fam-hint">{t('famg_dica_desenhar')}</div>
      <Pills rotulo={t('famg_opcoes_qtd')} atual={String(qtd)} valores={[['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']]}
        onEscolher={(v) => set({ gavetasDesenho: Number(v) })} />
      <LinhaNumero id="fach-gav-qtd-n" rotulo={t('famf_quantidade')} valor={qtd} min={1} max={12}
        onChange={(n) => Number.isInteger(n) && set({ gavetasDesenho: n })} />
      <LinhaSelect id="fach-gav-sobre-nova" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => set({ sobreposicaoDesenho: v === 'padrao' ? null : (v as SobreposicaoFrente) })} />
      <LinhaNumero id="fach-gav-folga-nova" rotulo={`${t('famf_fach_folga')}${folga === null ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={folga ?? 2} min={0} max={10} step={0.5} onChange={(n) => set({ folgaDesenho: n })} />
      {folga !== null && (
        <div className="fam-cx-acoes-lin"><button type="button" className="fam-bt" onClick={() => set({ folgaDesenho: null })}>{t('famf_sobre_padrao')}</button></div>
      )}
    </>
  );
}

function OpcoesDividir(): ReactElement {
  const { t } = useT();
  const eixo = useFamilia((s) => s.eixoCorte);
  return (
    <>
      <div className="fam-hint">{t('famf_rb_fachada_dividir_dica')}</div>
      <Pills rotulo={t('famf_fach_eixo')} atual={eixo} valores={[['z', t('famf_fach_horizontal')], ['x', t('famf_fach_vertical')]]}
        onEscolher={(v) => useFamilia.getState().set({ eixoCorte: v === 'x' ? 'x' : 'z' })} />
    </>
  );
}

function PadraoDoMovel({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const sobre = cx.frentes?.sobreposicao ?? SOBREPOSICAO_PADRAO;
  const folga = folgaDoRegistro(cx.frentes);
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_padrao_movel')}</div>
      <LinhaSelect id="fach-sobre-movel" rotulo={t('famf_fach_sobre')} valor={sobre}
        opcoes={SOBREPOSICOES.map((s): [SobreposicaoFrente, string] => [s, t(CHAVE_SOBRE[s])])}
        onChange={(v) => setErro(executarPeca(t('famf_fach_acao_padrao'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const e = definirSobreposicaoFrentes(f.caixaria, v);
          if (e === null) sincronizarCaixaria(f);
          return e;
        }))} />
      <LinhaNumero id="fach-folga-movel" rotulo={t('famf_fach_folga')} valor={folga} min={0} max={10} step={0.5}
        onChange={(n) => setErro(executarPeca(t('famf_fach_acao_padrao'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const e = definirFolgaFrentes(f.caixaria, n);
          if (e === null) sincronizarCaixaria(f);
          return e;
        }))} />
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

export function ListaCortes({ cx, medidas }: { cx: Caixaria; medidas: MedidasGrade }): ReactElement | null {
  const { t } = useT();
  const cortes = cortesDaFachada(cx, medidas);
  if (cortes.length === 0) return null;
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_cortes')}</div>
      {cortes.map((c) => (
        <div key={c.id} className="fam-row">
          <label>{t(c.eixo === 'x' ? 'famf_fach_corte_x' : 'famf_fach_corte_z', { mm: Math.round(c.posMm * 10) / 10 })}</label>
          <button type="button" className="fam-bt"
            onClick={() => executarPeca(t('famf_fach_acao_remover_corte'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const e = removerCorteFachada(f.caixaria, c.id, medidas);
              if (e === null) sincronizarCaixaria(f);
              return e;
            })}>{t('famf_fach_remover')}</button>
        </div>
      ))}
    </>
  );
}

function textoProblemaGaveta(t: (k: keyof Dict, a?: Record<string, string | number>) => string, p: ProblemaDaGavetaFachada): string {
  const mm = Math.round((p.mm ?? 0) * 10) / 10;
  if (p.tipo === 'prateleira') return t('famg_conf_prateleira', { k: p.gaveta, mm });
  if (p.tipo === 'divisoria') return t('famg_conf_divisoria', { k: p.gaveta });
  if (p.tipo === 'sem_espaco') return t('famg_conf_sem_espaco', { k: p.gaveta });
  return t('famg_conf_medida', { k: p.gaveta, mm });
}

export function ParteSelecionada({ cx, medidas, id }: { cx: Caixaria; medidas: MedidasGrade; id: string }): ReactElement | null {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const frente: FrenteModulo | undefined = cx.frentes?.frentes.find((f) => f.id === id);
  const celula = /^area-c(\d+)-r(\d+)$/.exec(id);
  const area = frente?.area ?? (celula === null ? null : { id, c0: Number(celula[1]), c1: Number(celula[1]), r0: Number(celula[2]), r1: Number(celula[2]) });
  if (area === null) return null;
  const rodar = (rotulo: string, receita: (c: Caixaria) => string | null): void => {
    setErro(executarPeca(rotulo, (f) => {
      if (f.caixaria === undefined) return 'família sem caixaria';
      const e = receita(f.caixaria);
      if (e === null) sincronizarCaixaria(f);
      return e;
    }));
  };
  const ret = retanguloDaParteMm(cx, area, medidas);
  const outros = (cx.frentes?.frentes ?? []).filter((f) => f.id !== id);
  const meio = (a: number, b: number): number => Math.round((a + b) / 2 / 10) * 10;

  if (frente === undefined) {
    return (
      <>
        <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
        <div className="fam-hint">{t('famf_fach_parte_aberta')}</div>
        {ret !== null && (
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => {
              const s = useFamilia.getState();
              rodar(t('famf_fach_acao_porta'), (c) => {
                const r = desenharPortaNaFachada(c, ret, {
                  folhas: s.folhasDesenho, abre: s.ladoDesenho,
                  ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
                  ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
                }, medidas);
                if (r.erro === null && r.id !== undefined) useFamilia.getState().set({ parteSel: r.id });
                return r.erro;
              });
            }}>{t('famf_fach_por_porta')}</button>
            <button type="button" className="fam-bt" onClick={() => {
              const s = useFamilia.getState();
              rodar(t('famg_acao_gavetas'), (c) => {
                const r = desenharGavetasNaFachada(c, ret, {
                  quantidade: s.gavetasDesenho,
                  ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
                  ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
                }, medidas);
                if (r.erro === null && r.id !== undefined) useFamilia.getState().set({ parteSel: r.id });
                return r.erro;
              });
            }}>{t('famg_por_gavetas')}</button>
          </div>
        )}
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }

  if (frente.tipo === 'gavetas') {
    const final = retanguloFinalDaFrente(cx, frente, medidas);
    const qtd = frente.quantidade ?? 3;
    const temCaixa = frente.caixaGaveta !== undefined;
    const alturaMax = frente.caixaGaveta?.alturaMax;
    const problemas = temCaixa ? conferirGavetasDaFachada(cx, medidas).filter((p) => p.frenteId === id) : [];
    return (
      <>
        <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
        <div className="fam-hint">
          {t('famf_fach_parte_gavetas', { n: qtd })}
          {final !== null && ` · ${t('famf_fach_medidas', { l: Math.round((final.x1 - final.x0) * 10) / 10, a: Math.round((final.z1 - final.z0) * 10) / 10 })}`}
        </div>
        <Pills rotulo={t('famg_qtd_gavetas')} atual={String(qtd)} valores={[['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']]}
          onEscolher={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { quantidade: Number(v) }, medidas))} />
        <LinhaNumero id="fach-gav-qtd-parte" rotulo={t('famf_quantidade')} valor={qtd} min={1} max={12}
          onChange={(n) => Number.isInteger(n) && rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { quantidade: n }, medidas))} />
        <LinhaSelect id="fach-gav-sobre-parte" rotulo={t('famf_fach_sobre')} valor={frente.sobreposicao ?? 'padrao'}
          opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
          onChange={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => (v === 'padrao'
            ? ajustarGavetaDaFachada(c, id, {}, medidas, ['sobreposicao'])
            : ajustarGavetaDaFachada(c, id, { sobreposicao: v as SobreposicaoFrente }, medidas)))} />
        <LinhaNumero id="fach-gav-folga-parte" rotulo={`${t('famf_fach_folga')}${frente.folga === undefined ? ` (${t('famf_sobre_padrao')})` : ''}`}
          valor={frente.folga ?? folgaDoRegistro(cx.frentes)} min={0} max={10} step={0.5}
          onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { folga: n }, medidas))} />
        <FerragensDaParte frente={frente} medidas={medidas} rodar={rodar} />
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt"
            onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { caixa: !temCaixa }, medidas))}>
            {t(temCaixa ? 'famg_tirar_caixa' : 'famg_dar_caixa')}
          </button>
        </div>
        {temCaixa && (
          <>
            <LinhaNumero id="fach-gav-hmax" rotulo={t('famg_altura_max')} valor={alturaMax ?? 0} min={0} max={1000} step={5}
              onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, n > 0 ? n : null))} />
            {alturaMax !== undefined && (
              <div className="fam-cx-acoes-lin">
                <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, null))}>
                  {t('famg_altura_ilimitada')}
                </button>
              </div>
            )}
          </>
        )}
        {problemas.map((p, idx) => (
          <div key={`${p.frenteId}-${p.gaveta}-${idx}`} className="fam-msg aviso" role="status">
            <div>{textoProblemaGaveta(t, p)}</div>
            <div className="fam-cx-acoes-lin">
              {p.alturaSugeridaMm !== null && (
                <button type="button" className="fam-bt"
                  onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, p.alturaSugeridaMm))}>
                  {t('famg_conf_limitar', { h: Math.floor(p.alturaSugeridaMm) })}
                </button>
              )}
              {p.tipo === 'prateleira' && p.vaoId !== undefined && p.itemId !== undefined && (
                <button type="button" className="fam-bt"
                  onClick={() => setErro(executarPeca(t('famg_conf_remover_prat'), (f) => removerPrateleiraQueColide(f, p.vaoId!, p.itemId!, medidas)))}>
                  {t('famg_conf_remover_prat')}
                </button>
              )}
            </div>
          </div>
        ))}
        <div className="fam-cx-acoes-lin">
          {ret !== null && (
            <>
              <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'z', meio(ret.z0, ret.z1), medidas).erro)}>{t('famf_fach_dividir_h')}</button>
              <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'x', meio(ret.x0, ret.x1), medidas).erro)}>{t('famf_fach_dividir_v')}</button>
            </>
          )}
          <button type="button" className="fam-bt" onClick={() => { rodar(t('famf_fach_acao_apagar'), (c) => apagarParteFachada(c, id)); useFamilia.getState().set({ parteSel: null }); }}>{t('famf_fach_apagar')}</button>
        </div>
        {outros.length > 0 && (
          <LinhaSelect id="fach-gav-mesclar" rotulo={t('famf_fach_mesclar')} valor=""
            opcoes={[['', '…'], ...outros.map((o): [string, string] => [o.id, o.id])]}
            onChange={(outro) => { if (outro !== '') rodar(t('famf_fach_acao_mesclar'), (c) => mesclarPartesFachada(c, id, outro, medidas).erro); }} />
        )}
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }

  if (frente.tipo !== 'porta') {
    return (
      <>
        <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_apagar'), (c) => apagarParteFachada(c, id))}>{t('famf_fach_apagar')}</button>
        </div>
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }

  const final = retanguloFinalDaFrente(cx, frente, medidas);
  const folhas = frente.folhas ?? 1;
  const larguras = largurasDasFolhasMm(cx, frente, medidas);
  const sobre = frente.sobreposicao;
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
      <div className="fam-hint">
        {t('famf_fach_parte_porta', { n: folhas })}
        {final !== null && ` · ${t('famf_fach_medidas', { l: Math.round((final.x1 - final.x0) * 10) / 10, a: Math.round((final.z1 - final.z0) * 10) / 10 })}`}
        {larguras.length > 1 && ` · ${larguras.map((w) => Math.round(w * 10) / 10).join(' / ')} mm`}
      </div>
      <Pills rotulo={t('famf_fach_folhas')} atual={String(folhas)} valores={[['1', '1'], ['2', '2'], ['3', '3']]}
        onEscolher={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { folhas: Number(v), correr: false }, medidas))} />
      {folhas === 1 && frente.correr !== true && (
        <Pills rotulo={t('famf_fach_lado')} atual={frente.abre === 'direita' ? 'direita' : 'esquerda'}
          valores={[['esquerda', t('famf_lado_esquerda')], ['direita', t('famf_lado_direita')]]}
          onEscolher={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { abre: v === 'direita' ? 'direita' : 'esquerda' }, medidas))} />
      )}
      <LinhaSelect id="fach-sobre-parte" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => (v === 'padrao'
          ? ajustarPortaDaFachada(c, id, {}, medidas, ['sobreposicao'])
          : ajustarPortaDaFachada(c, id, { sobreposicao: v as SobreposicaoFrente }, medidas)))} />
      <LinhaNumero id="fach-folga-parte" rotulo={`${t('famf_fach_folga')}${frente.folga === undefined ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={frente.folga ?? folgaDoRegistro(cx.frentes)} min={0} max={10} step={0.5}
        onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { folga: n }, medidas))} />
      {frente.folga !== undefined && (
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, {}, medidas, ['folga']))}>{t('famf_sobre_padrao')}</button>
        </div>
      )}
      <FerragensDaParte frente={frente} medidas={medidas} rodar={rodar} />
      <div className="fam-cx-acoes-lin">
        {ret !== null && (
          <>
            <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'z', meio(ret.z0, ret.z1), medidas).erro)}>{t('famf_fach_dividir_h')}</button>
            <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'x', meio(ret.x0, ret.x1), medidas).erro)}>{t('famf_fach_dividir_v')}</button>
          </>
        )}
        <button type="button" className="fam-bt" onClick={() => { rodar(t('famf_fach_acao_apagar'), (c) => apagarParteFachada(c, id)); useFamilia.getState().set({ parteSel: null }); }}>{t('famf_fach_apagar')}</button>
      </div>
      {outros.length > 0 && (
        <LinhaSelect id="fach-mesclar" rotulo={t('famf_fach_mesclar')} valor=""
          opcoes={[['', '…'], ...outros.map((o): [string, string] => [o.id, o.id])]}
          onChange={(outro) => { if (outro !== '') rodar(t('famf_fach_acao_mesclar'), (c) => mesclarPartesFachada(c, id, outro, medidas).erro); }} />
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Opções da ferramenta de fachada ativa (Desenhar porta ou Dividir frente); nada nas outras ferramentas. */
export function OpcoesFerramentaFachada(): ReactElement | null {
  const modo3d = useFamilia((s) => s.modo3d);
  if (modo3d === 'fachada_porta') return <OpcoesDesenharPorta />;
  if (modo3d === 'fachada_gaveta') return <OpcoesDesenharGaveta />;
  if (modo3d === 'fachada_dividir') return <OpcoesDividir />;
  return null;
}

/**
 * Fachada do móvel (camada Fachada, nada selecionado): a dica de como desenhar, o padrão do móvel (sobreposição e folga)
 * e a migração das portas por espaço e das gavetas só-frente. Linhas de corte e registro de frentes ficam no Avançado.
 */
export function FachadaGeral({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const medidas = useMedidasDaGrade();
  const [erro, setErro] = useState<string | null>(null);
  const comPortaPropria = espacosComPortaPropria(cx);
  const gavetasSemCaixa = gavetasDaFachadaSemCaixa(cx);
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_titulo')}</div>
      {modo3d !== 'fachada_porta' && modo3d !== 'fachada_gaveta' && modo3d !== 'fachada_dividir' && <div className="fam-hint">{t('famc_fach_dica_vazio')}</div>}
      <PadraoDoMovel cx={cx} />
      <SecaoFerragensPadrao />
      {comPortaPropria.length > 0 && (
        <>
          <div className="fam-hint">{t('famf_fach_migrar_dica')}</div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => setErro(executarPeca(t('famf_fach_acao_migrar'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const r = migrarPortasDosEspacos(f.caixaria, medidas);
              if (r.migradas === 0) return t('famf_fach_migrar_nada');
              sincronizarCaixaria(f);
              return null;
            }))}>{t('famf_fach_migrar', { n: comPortaPropria.length })}</button>
          </div>
        </>
      )}
      {gavetasSemCaixa.length > 0 && (
        <>
          <div className="fam-hint">{t('famg_migrar_dica')}</div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => setErro(executarPeca(t('famg_acao_migrar_caixas'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const n = completarGavetasDaFachada(f.caixaria);
              if (n > 0) sincronizarCaixaria(f);
              return null;
            }))}>{t('famg_migrar_sem_caixa', { n: gavetasSemCaixa.length })}</button>
          </div>
        </>
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Avisos da fachada: gaveta por espaço atrás de uma porta desenhada, e problemas nas caixas de gaveta da fachada. */
export function FachadaAvisos({ cx }: { cx: Caixaria }): ReactElement | null {
  const { t } = useT();
  const medidas = useMedidasDaGrade();
  const atrasDePorta = gavetasAtrasDePortas(cx, medidas);
  const problemasCaixa = conferirGavetasDaFachada(cx, medidas);
  if (atrasDePorta.length === 0 && problemasCaixa.length === 0) return null;
  return (
    <>
      {atrasDePorta.length > 0 && (
        <div className="fam-msg aviso" role="status">
          {t('famf_fach_aviso_gavetas', { nome: atrasDePorta.map((id) => nomeDoVao(id, t)).join(', ') })}
        </div>
      )}
      {problemasCaixa.map((p, idx) => (
        <div key={`${p.frenteId}-${p.gaveta}-${idx}`} className="fam-msg aviso" role="status">
          {textoProblemaGaveta(t, p)}
        </div>
      ))}
    </>
  );
}
