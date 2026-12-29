import type { ReactElement } from 'react';
import {
  chegadaDoQuadro,
  correntesDoTipoModulo,
  ehModuloPassivoQuadro,
  ehTampaCega,
  entradasDeEletrodutoDoQuadro,
  necessidadesDoQuadro,
  numeracaoDosFios,
  rotuloDoModulo,
  SECOES_CONDUTOR_MM2,
  tabelasDoProjeto,
  type Component,
  type DimensionamentoDoQuadro,
  type ModuloQuadro,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoTexto, Dica, LinhaCampo, Lista } from '../kit/index.ts';
import { escolherCampo } from '../circuitos/dimensionamentoAcoes.ts';
import { atualizarModuloDoQuadro, duplicarModuloDoQuadro } from '../quadroMontagemAcoes.ts';
import { atualizarLigacaoDoQuadro, removerLigacaoDoQuadro } from '../quadroInteriorAcoes.ts';
import { definirEntradaDoCircuitoNoQuadro } from '../quadroFluxoAcoes.ts';
import { garantirBarraDoDr, limparFiosSemPonta, removerPeca } from './acoes.ts';
import { CamposAvancados } from './CamposAvancados.tsx';
import type { Esquema } from './esquemaTipos.ts';
import type { SelecaoQuadro } from './EsquemaVista.tsx';
import { decimais } from './numero.ts';

/* Propriedades do que está selecionado na vista: uma peça ou um fio. */

interface Props {
  store: ProjectStore;
  projeto: Project;
  componente: Component;
  esquema: Esquema;
  selecao: SelecaoQuadro;
  dimensionamento: DimensionamentoDoQuadro;
  onSelecionar: (s: SelecaoQuadro) => void;
  onErro: (msg: string | null) => void;
}

const DISJUNTORES = new Set(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO']);


/** A fase marcada de um bipolar é a do primeiro polo: a opção mostra o par que ele ocupa. */
function opcoesDeFase(m: { polos: number; tipo: string; fase?: string }, fases: number): Array<{ valor: string; rotulo: string }> {
  if (m.polos === 2 && DISJUNTORES.has(m.tipo as never) && fases > 1) {
    const pares = fases === 3 ? ['R', 'S', 'T'] : m.fase === 'S' ? ['R', 'S'] : ['R'];
    return pares.map((v) => ({ valor: v, rotulo: `L${'RST'.indexOf(v) + 1}+L${(('RST'.indexOf(v) + 1) % fases) + 1}` }));
  }
  return [{ valor: '', rotulo: '—' }, ...['R', 'S', 'T'].map((v, i) => ({ valor: v, rotulo: `L${i + 1}` }))];
}
export function PainelSelecionado({ store, projeto, componente, esquema, selecao, dimensionamento, onSelecionar, onErro }: Props): ReactElement {
  const { t } = useT();
  const qid = componente.id;
  const resultado = (r: { ok: boolean; erro?: string; mensagem?: string }): void => onErro(r.ok ? null : r.erro ?? r.mensagem ?? null);

  if (selecao?.tipo === 'fio') {
    const l = (componente.ligacoesQuadro ?? []).find((x) => x.id === selecao.id);
    if (!l) return <Dica>{t('qmj_nada_selecionado')}</Dica>;
    const nome = (id: string): string => esquema.terminais.get(id)?.nome ?? id;
    return (
      <section className="qmj-bloco" data-painel="fio">
        <h3>{t('qmj_fio_selecionado')}{numeracaoDosFios(projeto, componente).has(l.id) ? ` · ${numeracaoDosFios(projeto, componente).get(l.id)}` : ''}</h3>
        <p className="qmj-destino">{nome(l.origem)}<br />→ {nome(l.destino)}</p>
        <LinhaCampo rotulo={t('qmj_cabo')}>
          {(id) => (
            <Lista id={id} value={String(l.secaoMm2)} opcoes={SECOES_CONDUTOR_MM2.map((s) => ({ valor: String(s), rotulo: `${decimais(s, t)} mm²` }))} // units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais()
              onChange={(v) => resultado(atualizarLigacaoDoQuadro(store, qid, l.id, { secaoMm2: Number(v) }))} />
          )}
        </LinhaCampo>
        <Botao variante="danger" onClick={() => { resultado(removerLigacaoDoQuadro(store, qid, l.id)); onSelecionar(null); }}>{t('qmj_apagar_fio')}</Botao>
      </section>
    );
  }

  const m = selecao?.tipo === 'modulo' ? (componente.modulos ?? []).find((x) => x.id === selecao.id) : undefined;
  if (!m) return <Dica>{t('qmj_nada_selecionado')}</Dica>;

  const tampa = ehTampaCega(m.tipo);
  const ehDr = m.tipo === 'DR2P' || m.tipo === 'DR4P';
  const circuito = m.circuitoId ? projeto.circuitosEletricos?.[m.circuitoId] : undefined;
  const circuitos = Object.values(projeto.circuitosEletricos ?? {}).filter((c) => c.quadroId === qid);
  const editar = (patch: Partial<Omit<ModuloQuadro, 'id'>>): void => {
    let r: { ok: boolean; mensagem?: string } = { ok: true };
    store.transaction('Editar peça do quadro', () => {
      r = atualizarModuloDoQuadro(store, qid, m.id, patch);
      const c = store.project.elements[qid] as Component;
      const atual = (c.modulos ?? []).find((x) => x.id === m.id);
      if (atual && ehDr) garantirBarraDoDr(store, qid, atual);
      limparFiosSemPonta(store, qid);
    });
    resultado(r);
  };
  const faltas = necessidadesDoQuadro(projeto, componente).filter((n) => n.moduloId === m.id);
  const estado = (saida: boolean): string => {
    const bornes = [...esquema.terminais.values()].filter((b) => b.moduloId === m.id && b.categoria === (saida ? 'modulo_saida' : 'modulo_entrada'));
    if (bornes.length === 0) return '—';
    const ligados = bornes.filter((b) => (componente.ligacoesQuadro ?? []).some((l) => l.origem === b.id || l.destino === b.id)).length;
    return ligados === 0 ? t('qmj_sem_ligacao') : ligados === bornes.length ? t('qmj_ligado') : `${ligados}/${bornes.length}`;
  };
  const d = m.circuitoId ? dimensionamento[m.circuitoId] : undefined;
  const escolhaSecao = m.circuitoId ? projeto.dimensionamentoEletrico?.escolhas?.[m.circuitoId]?.secaoMm2 : undefined;
  const entradas = circuito ? entradasDeEletrodutoDoQuadro(projeto, componente) : [];
  const protegidos = new Set([...(m.circuitosIds ?? []), ...(m.circuitoId ? [m.circuitoId] : [])]);

  return (
    <section className="qmj-bloco" data-painel="modulo" data-modulo={m.id}>
      <h3>{t(`qx_tipo_${tampa ? 'CEGO' : m.tipo}` as keyof Dict)}{circuito ? ` · ${circuito.nome}` : ''}</h3>
      {DISJUNTORES.has(m.tipo) && circuitos.length > 0 && (
        <LinhaCampo rotulo={t('qx_circuito')}>
          {(id) => (
            <Lista id={id} value={m.circuitoId ?? ''} opcoes={[{ valor: '', rotulo: t('qx_circuito_nenhum') }, ...circuitos.map((c) => ({ valor: c.id, rotulo: c.nome }))]}
              onChange={(v) => editar({ circuitoId: v === '' ? undefined : v })} />
          )}
        </LinhaCampo>
      )}
      {!tampa && m.tipo !== 'BORNE_PASSAGEM' && (
        <LinhaCampo rotulo={t(m.tipo === 'DPS' ? 'qmj_corrente_surto' : 'qx_corrente')}>
          {(id) => <Lista id={id} value={String(m.corrente)} opcoes={correntesDoTipoModulo(m.tipo, m.corrente).map((a) => ({ valor: String(a), rotulo: `${a} ${m.tipo === 'DPS' ? 'kA' : 'A'}` }))} onChange={(v) => editar({ corrente: Number(v) })} />}
        </LinhaCampo>
      )}
      {(DISJUNTORES.has(m.tipo) || m.tipo === 'GERAL') && (
        <LinhaCampo rotulo={t('qx_curva')}>
          {(id) => <Lista id={id} value={m.curva ?? 'C'} opcoes={['B', 'C', 'D'].map((v) => ({ valor: v, rotulo: v }))} onChange={(v) => editar({ curva: v as 'B' | 'C' | 'D' })} />}
        </LinhaCampo>
      )}
      {(tampa || m.tipo === 'GERAL' || m.tipo === 'DPS') && (
        <LinhaCampo rotulo={tampa ? t('qmj_largura') : t('qx_polos')}>
          {(id) => <Lista id={id} value={String(m.polos)} opcoes={[1, 2, 3, 4].map((v) => ({ valor: String(v), rotulo: String(v) }))} onChange={(v) => editar({ polos: Number(v) })} />}
        </LinhaCampo>
      )}
      {m.tipo === 'DPS' && (
        <Alternar checked={m.poloNeutro === true} onChange={(v) => {
          const { fases } = chegadaDoQuadro(projeto, componente);
          editar({ poloNeutro: v ? true : undefined, polos: v ? fases + 1 : fases });
        }}>{t('qmj_polo_neutro')}</Alternar>
      )}
      {!tampa && m.tipo !== 'DR4P' && (
        <LinhaCampo rotulo={t('qx_fase')}>
          {(id) => <Lista id={id} value={m.fase ?? ''} opcoes={opcoesDeFase(m, chegadaDoQuadro(projeto, componente).fases)} onChange={(v) => editar({ fase: v === '' ? undefined : (v as 'R' | 'S' | 'T') })} />}
        </LinhaCampo>
      )}
      {m.tipo === 'DR4P' && chegadaDoQuadro(projeto, componente).fases < 3 && <Dica>{t('qmj_dr4p_polo_livre')}</Dica>}
      {circuito && !ehDr && (
        <>
          <LinhaCampo rotulo={t('qmj_cabo')}>
            {(id) => (
              <Lista id={id} value={escolhaSecao === undefined ? '' : String(escolhaSecao)}
                opcoes={[{ valor: '', rotulo: t('qmj_cabo_calculado', { s: decimais(escolhaSecao === undefined ? d?.secaoMm2 ?? '?' : '—', t) }) }, ...tabelasDoProjeto(projeto).correntePorSecao.map((x) => ({ valor: String(x.secaoMm2), rotulo: `${decimais(x.secaoMm2, t)} mm²` }))]} // units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais()
                onChange={(v) => escolherCampo(store, circuito.id, 'secaoMm2', v === '' ? null : Number(v))} />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qmj_sai_pelo')}>
            {(id) => (
              <Lista id={id} value={circuito.entradaQuadroId ?? ''}
                opcoes={[{ valor: '', rotulo: t('qfl_automatica') }, ...entradas.map((e) => ({ valor: e.id, rotulo: t('qmj_eletroduto_n', { n: e.id.toUpperCase() }) }))]}
                onChange={(v) => resultado(definirEntradaDoCircuitoNoQuadro(store, circuito.id, v))} />
            )}
          </LinhaCampo>
        </>
      )}
      {ehDr && (
        <fieldset className="qmj-dr">
          <legend>{t('qmj_dr_protege')}</legend>
          {circuitos.map((c) => (
            <Alternar key={c.id} checked={protegidos.has(c.id)} onChange={(v) => {
              const lista = v ? [...protegidos, c.id] : [...protegidos].filter((x) => x !== c.id);
              editar({ circuitosIds: lista, circuitoId: undefined });
            }}>{c.nome}</Alternar>
          ))}
        </fieldset>
      )}
      <LinhaCampo rotulo={t('qx_etiqueta')}>
        {(id) => <CampoTexto id={id} value={m.rotulo ?? ''} placeholder={rotuloDoModulo(projeto, m)} onCommit={(v) => { if (v.trim() !== (m.rotulo ?? '')) editar({ rotulo: v.trim() === '' ? undefined : v.trim() }); }} />}
      </LinhaCampo>
      <CamposAvancados modulo={m} editar={editar} />
      {!ehModuloPassivoQuadro(m.tipo) && (
        <dl className="qmj-estado">
          <dt>{t('qmj_entrada')}</dt><dd>{estado(false)}</dd>
          <dt>{t('qmj_saida')}</dt><dd>{estado(true)}</dd>
          <dt>{t('qmj_faltam')}</dt><dd>{faltas.filter((f) => !f.atendida).length}</dd>
        </dl>
      )}
      <div className="qmj-acoes">
        <Botao variante="small" onClick={() => { const r = duplicarModuloDoQuadro(store, qid, m.id); resultado(r); if (r.ok) onSelecionar({ tipo: 'modulo', id: r.valor.id }); }}>{t('qx_duplicar')}</Botao>
        <Botao variante="danger" onClick={() => { resultado(removerPeca(store, qid, m.id)); onSelecionar(null); }}>{t('qx_apagar')}</Botao>
      </div>
    </section>
  );
}
