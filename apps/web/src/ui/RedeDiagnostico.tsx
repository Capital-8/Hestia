import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { LIMITE_CURVAS_ENTRE_CAIXAS, planejarCorrecao, type Diagnostico, type PecaDoCatalogo, type ResultadoCorrecao } from '@hestia/engine';
import type { ValidationIssue } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { criarTuboAPartirDaqui } from '../editor/tuboAqui.ts';
import { faixaVisivel } from '../editor/sheetInsertSources.ts';
import { useUi } from '../editor/state.ts';
import { vars } from './kit/index.ts';
import { acaoDoItem, avisosDaRede, corrigirTudo, corrigirUm, planejarEmLotes, planosEmCache } from './redeCorrecao.ts';
import { goToIssue } from '../editor/goToIssue.ts';
import { useT, type Dict, type Lang } from '../editor/i18n.ts';

/*
 * Painel "Verificar rede" (ficha C7): lista os diagnósticos de `diagnosticarRede` com um "Ir para" em cada um, que seleciona e
 * enquadra a instância (o mesmo caminho dos avisos, `goToIssue`). Não é montado na barra ainda: a montagem fica para a ficha
 * de interface (ver relatório da C7).
 */

type Tradutor = ReturnType<typeof useT>['t'];

// Até aqui o plano de correção sai junto com o painel; acima disso entra em lotes depois do primeiro desenho. O plano de cada aviso
// é um ensaio num projeto descartável (~5 ms cada): 40 deles bloqueavam a abertura do painel por ~180 ms.
const AVISOS_PLANEJADOS_DE_UMA_VEZ = 6;
const ALTURA_LISTA_PADRAO = 360;
const LINHA_LISTA_PADRAO = 44;
const FOLGA_LISTA = 6;

/** Motivos fixos de `ligacoesCompativeis` (engine, português) para a chave de tradução. Outro texto cai em `rede_motivo_outro`. */
const CHAVE_MOTIVO: Record<string, 'rede_motivo_dominio' | 'rede_motivo_secao' | 'rede_motivo_bitola' | 'rede_motivo_direcao' | 'rede_motivo_fluxo'> = {
  'domínios incompatíveis': 'rede_motivo_dominio',
  'seções diferentes': 'rede_motivo_secao',
  'bitolas diferentes': 'rede_motivo_bitola',
  'ligações precisam apontar uma para a outra': 'rede_motivo_direcao',
  'fluxos incompatíveis': 'rede_motivo_fluxo',
};

/** Nome da peça de conexão na chave de tradução (o motivo do catálogo fala em peça, não em família). */
const NOME_DA_PECA: Record<PecaDoCatalogo, keyof Dict> = {
  luva: 'rede_cat_luva',
  curva90: 'rede_cat_curva90',
  curva45: 'rede_cat_curva45',
  reducao: 'rede_cat_reducao',
  te: 'rede_cat_te',
  juncao45: 'rede_cat_juncao45',
  tampao: 'rede_cat_tampao',
};

/** Número com a casa decimal do idioma (uma casa); formatador reaproveitado por idioma. */
// units-ok: o diagnóstico sai em mm e % fixos (CONTRATO §3 e §7); o texto do painel já traz a unidade, sem conversão do projeto
const FORMATADORES = new Map<Lang, Intl.NumberFormat>();
const numero = (v: number | undefined, lang: Lang): string => {
  let f = FORMATADORES.get(lang);
  if (!f) {
    f = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }); // units-ok: diagnóstico em mm e % fixos; o número sai no idioma e a unidade está no texto traduzido
    FORMATADORES.set(lang, f);
  }
  return f.format(v ?? 0);
};

/** Texto de um diagnóstico no idioma atual. */
export function textoDoDiagnostico(d: Diagnostico, t: Tradutor, lang: Lang, nomes: Readonly<Record<string, string>> = {}): string {
  const ligacao = d.ligacaoId ?? '';
  const circuito = nomes[d.circuitoId ?? ''] ?? d.circuitoId ?? '';
  switch (d.codigo) {
    case 'ligacao_aberta':
      return t('rede_aberta', { ligacao });
    case 'conexao_invalida':
      return t('rede_invalida');
    case 'conexao_afastada':
      return t('rede_afastada', { ligacao, mm: numero(d.valor, lang) });
    case 'incompativel':
      return t('rede_incompativel', { ligacao, motivo: t(CHAVE_MOTIVO[d.motivo ?? ''] ?? 'rede_motivo_outro') });
    case 'inclinacao_fora_limite':
      return t('rede_inclinacao', { pct: numero(d.valor, lang) });
    case 'rede_sem_saida':
      return t('rede_sem_saida', { n: d.valor ?? 0 });
    case 'curvas_entre_caixas':
      return t('rede_curvas', { n: numero(d.valor, lang), limite: LIMITE_CURVAS_ENTRE_CAIXAS });
    case 'conexoes_coladas':
      return t('rede_coladas', { mm: numero(d.valor, lang) });
    case 'curvatura_fechada':
      return t('rede_curvatura', { necessario: numero(d.valor, lang), disponivel: numero(d.limite, lang) });
    case 'cruza_viga':
      return t('rede_cruza_viga');
    case 'cruza_pilar':
      return t('rede_cruza_pilar');
    case 'dn_incoerente':
      return t('rede_dn_incoerente', { tubo: numero(d.valor, lang), porta: numero(d.limite, lang) });
    case 'conexao_sem_peca': {
      const peca = t(NOME_DA_PECA[d.pecaCatalogo ?? 'luva']);
      if (d.motivoCatalogo === 'angulo_nao_vendido') return t('rede_cat_peca_angulo', { peca, angulo: numero(d.anguloCatalogo, lang) });
      if (d.motivoCatalogo === 'bitola_fora_da_serie') {
        if (d.pecaCatalogo === 'reducao' && d.limite !== undefined) return t('rede_cat_peca_reducao', { peca, dn: numero(d.valor, lang), dn2: numero(d.limite, lang) });
        return t('rede_cat_peca_bitola', { peca, dn: numero(d.valor, lang) });
      }
      return t('rede_cat_peca_inexistente', { peca });
    }
    case 'circuito_sem_quadro':
      return t('rede_el_sem_quadro', { circuito });
    case 'ponto_sem_eletroduto':
      return t('rede_el_ponto_sem_eletroduto', { circuito });
    case 'dispositivo_sem_eletroduto':
      return t('rede_el_dispositivo_sem_eletroduto');
    case 'quadro_sem_posicao':
      return t('rede_el_quadro_posicoes', { n: d.valor ?? 0, limite: d.limite ?? 0 });
    case 'ponto_potencia_zero':
      return t('rede_el_potencia_zero', { circuito });
    case 'dr_abaixo_carga':
      return t('rede_el_dr_abaixo_carga', { valor: numero(d.valor, lang), limite: numero(d.limite, lang) });
  }
}

/** Gravidade do diagnóstico: conexão quebrada ou incompatível é erro; o resto é aviso. */
export const gravidade = (d: Diagnostico): ValidationIssue['severity'] => (d.codigo === 'conexao_invalida' || d.codigo === 'incompativel' ? 'error' : 'warning');

/** Diagnóstico como aviso, para o `goToIssue` selecionar e enquadrar a instância. */
export const comoAviso = (d: Diagnostico, texto: string): ValidationIssue => ({ severity: gravidade(d), code: `rede-${d.codigo}`, message: texto, elementId: d.elementId });

export function RedeDiagnostico(): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const [status, setStatus] = useState('');
  const avisos = useMemo(() => {
    const nomes = Object.fromEntries(Object.values(project.circuitosEletricos ?? {}).map((c) => [c.id, c.nome]));
    return avisosDaRede(project, (d) => textoDoDiagnostico(d, t, lang, nomes));
  }, [project, t, lang]);
  // O plano de cada aviso (ensaio num projeto descartável) é o custo grande. Listas curtas planejam de uma vez (como sempre); as longas rodam em
  // lotes depois de o painel aparecer, e os botões 'Corrigir' entram conforme chegam (antes: todos os planos antes de abrir, 16 s com 750 avisos).
  const curta = avisos.length <= AVISOS_PLANEJADOS_DE_UMA_VEZ;
  const imediatos = useMemo(() => (curta ? new Map(avisos.map((a, i) => [i, planejarCorrecao(project, a.d)] as const)) : null), [curta, avisos, project]);
  const emCache = useMemo(() => (curta ? null : (planosEmCache(project) ?? null)), [curta, project]);
  const [planos, setPlanos] = useState<{ de: unknown; porIndice: Map<number, ResultadoCorrecao> }>({ de: null, porIndice: new Map() });
  useEffect(() => {
    if (curta || emCache) return undefined;
    const acumulado = new Map<number, ResultadoCorrecao>();
    setPlanos({ de: avisos, porIndice: acumulado });
    // A lista só é redesenhada a cada 400 ms (e no fim): redesenhar centenas de linhas a cada lote custaria mais que o planejamento.
    let ultimo = performance.now();
    return planejarEmLotes(
      project,
      avisos,
      (novos) => {
        for (const [i, r] of novos) acumulado.set(i, r);
        if (performance.now() - ultimo >= 400) { ultimo = performance.now(); setPlanos({ de: avisos, porIndice: new Map(acumulado) }); }
      },
      () => setPlanos({ de: avisos, porIndice: new Map(acumulado) }),
    );
  }, [curta, emCache, project, avisos]);
  const planosDestes = imediatos ?? emCache ?? (planos.de === avisos ? planos.porIndice : new Map<number, ResultadoCorrecao>());
  const itens = avisos.map((a, i) => ({ d: a.d, texto: a.texto, correcao: planosDestes.get(i) ?? null }));
  const total = itens.length;
  const listaRef = useRef<HTMLUListElement | null>(null);
  const primeiraLinhaRef = useRef<HTMLLIElement | null>(null);
  const [rolagem, setRolagem] = useState(0);
  const [alturaLista, setAlturaLista] = useState(ALTURA_LISTA_PADRAO);
  const [linhaPx, setLinhaPx] = useState(LINHA_LISTA_PADRAO);
  const rolagemEfetiva = Math.min(Math.max(0, rolagem), Math.max(0, total * linhaPx - alturaLista));
  const { primeira, ultima } = faixaVisivel(total, linhaPx, rolagemEfetiva, alturaLista, FOLGA_LISTA);
  const itensVisiveis = itens.slice(Math.max(0, primeira), Math.max(0, ultima + 1));
  const topoPx = Math.max(0, (total > 0 ? primeira : 0) * linhaPx);
  const fimPx = Math.max(0, total > 0 ? (total - 1 - ultima) * linhaPx : 0);
  const temLista = total > 0;
  useEffect(() => {
    const el = listaRef.current;
    if (!el || !temLista) return undefined;
    if (el.clientHeight > 0) setAlturaLista(el.clientHeight);
    const aoRolar = (): void => setRolagem(el.scrollTop);
    el.addEventListener('scroll', aoRolar, { passive: true });
    let observador: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observador = new ResizeObserver(() => {
        if (el.clientHeight > 0) setAlturaLista(el.clientHeight);
      });
      observador.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', aoRolar);
      observador?.disconnect();
    };
  }, [temLista]);
  useEffect(() => {
    const h = primeiraLinhaRef.current?.getBoundingClientRect().height ?? 0;
    if (h > 0) setLinhaPx((atual) => (Math.abs(atual - h) > 0.5 ? h : atual));
  }, [primeira, total]);
  const aviso = status === '' ? null : <p className="issues-ok rede-status" role="status">{status}</p>;
  const algumAutomatico = itens.some((i) => i.correcao?.ok === true && i.correcao.plano.automatico);
  const tracar = (id: string): void => {
    const erro = criarTuboAPartirDaqui(editor, [id]);
    if (erro === null) useUi.setState({ dialog: null });
    else setStatus(erro);
  };

  if (itens.length === 0) return <>{aviso}<p className="issues-ok">{t('rede_vazio')}</p></>;
  return (
    <section className="issues-pop rede-diagnostico" aria-label={t('rede_secao')}>
      <h3>{t('rede_secao')}</h3>
      <p>{t('rede_contagem', { n: itens.length })}</p>
      <button type="button" className="btn rede-corrigir-tudo" disabled={!algumAutomatico} title={algumAutomatico ? undefined : t('rede_corrigir_nada')} onClick={() => setStatus(corrigirTudo(editor.store, t as never))}>
        {t('rede_corrigir_tudo')}
      </button>
      {aviso}
      <ul ref={listaRef} className="rede-lista">
        {primeira > 0 && <li className="rede-vspacer" aria-hidden="true" style={vars({ '--h': topoPx })} />}
        {itensVisiveis.map(({ d, texto, correcao }, k) => {
          const i = primeira + k;
          const acao = correcao ? acaoDoItem(correcao) : null;
          return (
            <li key={`${d.codigo}-${d.elementId}-${d.ligacaoId ?? ''}-${i}`} ref={i === primeira ? primeiraLinhaRef : undefined} className="issues-item">
              <span className="issues-msg">{texto}</span>
              {acao === 'corrigir' && correcao?.ok === true && (
                <button type="button" className="chiplink rede-corrigir" title={correcao.plano.descricao} onClick={() => setStatus(corrigirUm(editor.store, d, t as never))} aria-label={t('rede_corrigir_aria', { msg: texto })}>
                  {t('rede_corrigir')}
                </button>
              )}
              {acao === 'tracar' && (
                <button type="button" className="chiplink rede-tracar" title={correcao?.ok === false ? correcao.motivo : undefined} onClick={() => tracar(d.elementId)} aria-label={t('rede_tracar')}>
                  {t('rede_tracar')}
                </button>
              )}
              <button type="button" className="chiplink" onClick={() => goToIssue(comoAviso(d, texto))} aria-label={t('rede_ir_aria', { msg: texto })}>
                {t('rede_ir')}
              </button>
            </li>
          );
        })}
        {ultima < total - 1 && <li className="rede-vspacer" aria-hidden="true" style={vars({ '--h': fimPx })} />}
      </ul>
    </section>
  );
}
