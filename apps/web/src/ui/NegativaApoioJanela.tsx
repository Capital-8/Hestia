import { useMemo, useState, type ReactElement } from 'react';
import type { Id } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import {
  alvosNegativaApoio,
  aplicarNegativaApoio,
  desativarNegativaApoio,
  dividirLajesParaNegativa,
  lajesNaoDivididasParaViga,
  nomeVigaNegativa,
  obterTrechosNegativaApoio,
  removerNegativaApoio,
  useNegativaApoio,
  type EscopoNegativaApoio,
  type TrechoNegativaApoio,
  type ValoresNegativaApoio,
} from '../editor/negativaApoio.ts';
import { Alternar, Botao, CampoNumero, Dica, Janela, LinhaCampo, Rodape, Segmentado } from './kit/index.ts';
import './negativaApoioJanela.css';

interface CampoDraft {
  valor: number | null;
  misto: boolean;
  tocado: boolean;
}

interface CamposDraft {
  bitolaMm: CampoDraft;
  espacamentoCm: CampoDraft;
  compA: CampoDraft;
  compB: CampoDraft;
  dobraM: CampoDraft;
}

type Drafts =
  | { modo: 'trechos'; porChave: Record<string, CamposDraft> }
  | { modo: 'global'; campos: CamposDraft; temCompA: boolean; temCompB: boolean };

const campo = (v: number): CampoDraft => ({ valor: v, misto: false, tocado: false });

function campoComum(valores: readonly number[]): CampoDraft {
  if (valores.length === 0) return { valor: null, misto: false, tocado: false };
  const primeiro = valores[0]!;
  const iguais = valores.every((v) => Math.abs(v - primeiro) < 1e-9);
  return iguais ? campo(primeiro) : { valor: null, misto: true, tocado: false };
}

function criarDrafts(trechos: readonly TrechoNegativaApoio[], escopo: EscopoNegativaApoio): Drafts {
  if (escopo === 'viga') {
    const porChave: Record<string, CamposDraft> = {};
    for (const t of trechos) {
      porChave[t.chave] = {
        bitolaMm: campo(t.valores.bitolaMm),
        espacamentoCm: campo(t.valores.espacamentoCm),
        compA: campo(t.valores.compA ?? 0),
        compB: campo(t.valores.compB ?? 0),
        dobraM: campo(t.valores.dobraM),
      };
    }
    return { modo: 'trechos', porChave };
  }
  const temCompA = trechos.length > 0 && trechos.every((t) => t.valores.compA !== null);
  const temCompB = trechos.length > 0 && trechos.every((t) => t.valores.compB !== null);
  return {
    modo: 'global',
    temCompA,
    temCompB,
    campos: {
      bitolaMm: campoComum(trechos.map((t) => t.valores.bitolaMm)),
      espacamentoCm: campoComum(trechos.map((t) => t.valores.espacamentoCm)),
      compA: campoComum(trechos.map((t) => t.valores.compA ?? 0)),
      compB: campoComum(trechos.map((t) => t.valores.compB ?? 0)),
      dobraM: campoComum(trechos.map((t) => t.valores.dobraM)),
    },
  };
}

function chaveDados(trechos: readonly TrechoNegativaApoio[], escopo: EscopoNegativaApoio, selecionadas: readonly Id[], manter: boolean, beamId: Id, naoDivididas: readonly Id[]): string {
  return JSON.stringify({
    escopo,
    selecionadas,
    manter,
    beamId,
    naoDivididas,
    trechos: trechos.map((t) => [t.chave, t.valores, t.ajustado, t.lados.a?.nome, t.lados.b?.nome, t.lados.vizinho?.nome]),
  });
}

function atualizarCampo(anterior: CamposDraft, campoNome: keyof CamposDraft, valor: number): CamposDraft {
  return { ...anterior, [campoNome]: { valor, misto: false, tocado: true } };
}

function Campo({
  id,
  rotulo,
  dica,
  unidade,
  quantidade,
  valor,
  min,
  max,
  onCommit,
  t,
}: {
  id: string;
  rotulo: string;
  dica?: string;
  unidade?: 'mm' | 'cm';
  quantidade?: 'length';
  valor: CampoDraft;
  min?: number;
  max?: number;
  onCommit: (v: number) => void;
  t: (k: 'neg_opt_varios') => string;
}): ReactElement {
  return (
    <LinhaCampo rotulo={rotulo} dica={dica} id={id}>
      {(idCampo, desc) => (
        <CampoNumero
          id={idCampo}
          value={valor.valor}
          mixed={valor.misto}
          mixedPlaceholder={t('neg_opt_varios')}
          describedBy={desc}
          quantity={quantidade}
          unit={unidade}
          decimals={unidade ? 1 : undefined}
          min={min}
          max={max}
          onCommit={onCommit}
        />
      )}
    </LinhaCampo>
  );
}

export function NegativaApoioJanela(): ReactElement | null {
  const { t } = useT();
  const project = useProject();
  const ativo = useNegativaApoio((s) => s.ativo);
  const beamId = useNegativaApoio((s) => s.beamId);
  const escopo = useNegativaApoio((s) => s.escopo);
  const selecionadas = useNegativaApoio((s) => s.selecionadas);
  const manterAjustadas = useNegativaApoio((s) => s.manterAjustadas);
  const naoDivididas = useNegativaApoio((s) => s.naoDivididas);

  const beam = beamId ? project.elements[beamId] : undefined;
  const trechos = useMemo(() => (beamId ? obterTrechosNegativaApoio(project, beamId) : []), [project, beamId]);
  const alvos = useMemo(
    () => (beamId ? alvosNegativaApoio(project, { beamId, escopo, selecionadas, manterAjustadas }) : { trechos: [], vigasAlvo: [], vigasMantidas: [] }),
    [project, beamId, escopo, selecionadas, manterAjustadas],
  );
  const mantidasNoPavimento = useMemo(
    () => (beamId ? alvosNegativaApoio(project, { beamId, escopo: 'pavimento', selecionadas: [], manterAjustadas: true }).vigasMantidas.length : 0),
    [project, beamId],
  );
  const lajesNaoDivididas = useMemo(
    () => (beamId && trechos.length === 0 ? [...new Set([...(naoDivididas.length ? naoDivididas : []), ...lajesNaoDivididasParaViga(project, beamId)])] : []),
    [project, beamId, trechos.length, naoDivididas],
  );
  const dadosKey = beamId
    ? `${chaveDados(trechos, escopo, selecionadas, manterAjustadas, beamId, naoDivididas)}|${alvos.trechos.map((t) => `${t.chave}:${JSON.stringify(t.valores)}:${t.ajustado}`).join(';')}`
    : '';
  const [estado, setEstado] = useState<{ key: string; drafts: Drafts }>(() => ({
    key: dadosKey,
    drafts: criarDrafts(escopo === 'viga' ? trechos : alvos.trechos, escopo),
  }));
  if (estado.key !== dadosKey) {
    setEstado({ key: dadosKey, drafts: criarDrafts(escopo === 'viga' ? trechos : alvos.trechos, escopo) });
  }
  const drafts = estado.key === dadosKey ? estado.drafts : criarDrafts(escopo === 'viga' ? trechos : alvos.trechos, escopo);

  if (!ativo || !beamId || !beam || beam.kind !== 'beam') return null;

  const subtitulo = ((): string => {
    const viga = nomeVigaNegativa(beam);
    if (trechos.length > 1) return t('neg_sub_varias_sobre_viga', { viga });
    const unico = trechos[0];
    if (!unico) return viga;
    if (unico.tipo === 'balanco') {
      const laje = unico.lados.balanco?.nome;
      return laje ? t('neg_sub_laje_sobre_viga', { laje, viga }) : viga;
    }
    const nomes = [...new Set([unico.lados.a?.nome, unico.lados.b?.nome].filter((x): x is string => !!x))];
    if (nomes.length >= 2) return t('neg_sub_lajes_sobre_viga', { lajes: `${nomes[0]}${t('neg_conj_e')}${nomes[1]}`, viga });
    if (nomes.length === 1) return t('neg_sub_laje_sobre_viga', { laje: nomes[0]!, viga });
    return viga;
  })();

  const fechar = (): void => desativarNegativaApoio();
  const dividir = (): void => {
    const ids = lajesNaoDivididas.length > 0 ? lajesNaoDivididas : lajesNaoDivididasParaViga(project, beamId);
    if (ids.length === 0) return;
    dividirLajesParaNegativa(editor.store, ids, t('prd_undo_split_slab_beams'));
  };

  const camposDoTrecho = (trecho: TrechoNegativaApoio): CamposDraft | null =>
    drafts.modo === 'trechos' ? drafts.porChave[trecho.chave] ?? null : null;

  const aplicar = (): void => {
    const updates: Array<{ trecho: TrechoNegativaApoio; valores: ValoresNegativaApoio }> = [];
    for (const trecho of alvos.trechos) {
      const atual = trecho.valores;
      if (drafts.modo === 'trechos') {
        const d = drafts.porChave[trecho.chave];
        if (!d) continue;
        updates.push({
          trecho,
          valores: {
            bitolaMm: d.bitolaMm.valor ?? atual.bitolaMm,
            espacamentoCm: d.espacamentoCm.valor ?? atual.espacamentoCm,
            compA: atual.compA === null ? null : d.compA.valor ?? atual.compA,
            compB: atual.compB === null ? null : d.compB.valor ?? atual.compB,
            dobraM: d.dobraM.valor ?? atual.dobraM,
          },
        });
      } else {
        const d = drafts.campos;
        const usar = (c: CampoDraft, atualV: number): number => (!c.misto || c.tocado ? (c.valor ?? atualV) : atualV);
        const usarOpcional = (c: CampoDraft, atualV: number | null, disponivel: boolean): number | null => {
          if (atualV === null) return null;
          if (!disponivel) return atualV;
          return usar(c, atualV);
        };
        updates.push({
          trecho,
          valores: {
            bitolaMm: usar(d.bitolaMm, atual.bitolaMm),
            espacamentoCm: usar(d.espacamentoCm, atual.espacamentoCm),
            compA: usarOpcional(d.compA, atual.compA, drafts.temCompA),
            compB: usarOpcional(d.compB, atual.compB, drafts.temCompB),
            dobraM: usar(d.dobraM, atual.dobraM),
          },
        });
      }
    }
    if (updates.length > 0) aplicarNegativaApoio(editor.store, updates, t('neg_undo_aplicar'));
  };

  const remover = (): void => {
    if (alvos.trechos.length > 0) removerNegativaApoio(editor.store, alvos.trechos, t('neg_undo_remover'));
  };

  const renderCampos = (
    prefixo: string,
    valores: CamposDraft,
    trecho: TrechoNegativaApoio | null,
    emGrade: boolean,
    onCampo: (nome: keyof CamposDraft, v: number) => void,
  ): ReactElement => {
    const compALabel = trecho?.lados.a ? t('neg_fld_comprimento_em', { name: trecho.lados.a.nome }) : t('neg_fld_comprimento_lado_a');
    const compBLabel = trecho
      ? trecho.lados.b
        ? t('neg_fld_comprimento_em', { name: trecho.lados.b.nome })
        : trecho.lados.vizinho
          ? t('neg_fld_comprimento_em', { name: trecho.lados.vizinho.nome })
          : t('prd_fld_slab_balanco_inside')
      : t('neg_fld_comprimento_lado_b');
    const mostrarA = trecho ? trecho.valores.compA !== null : emGrade && (drafts.modo === 'global' ? drafts.temCompA : true);
    const mostrarB = trecho ? trecho.valores.compB !== null : emGrade && (drafts.modo === 'global' ? drafts.temCompB : true);
    return (
      <div className={`neg-campos${emGrade ? ' neg-grade' : ''}`}>
        <Campo
          id={`${prefixo}-bitola`}
          rotulo={t('prd_fld_slab_rebar_diameter')}
          unidade="mm"
          valor={valores.bitolaMm}
          min={4}
          max={40}
          onCommit={(v) => onCampo('bitolaMm', v)}
          t={t}
        />
        <Campo
          id={`${prefixo}-espacamento`}
          rotulo={t('prd_fld_slab_rebar_spacing')}
          unidade="cm"
          valor={valores.espacamentoCm}
          min={5}
          max={50}
          onCommit={(v) => onCampo('espacamentoCm', v)}
          t={t}
        />
        {mostrarA ? (
          <Campo
            id={`${prefixo}-comp-a`}
            rotulo={compALabel}
            quantidade="length"
            valor={valores.compA}
            min={0}
            onCommit={(v) => onCampo('compA', v)}
            t={t}
          />
        ) : null}
        {mostrarB ? (
          <Campo
            id={`${prefixo}-comp-b`}
            rotulo={compBLabel}
            quantidade="length"
            valor={valores.compB}
            min={0}
            onCommit={(v) => onCampo('compB', v)}
            t={t}
          />
        ) : null}
        <Campo
          id={`${prefixo}-dobra`}
          rotulo={t('neg_fld_dobra')}
          quantidade="length"
          valor={valores.dobraM}
          min={0}
          onCommit={(v) => onCampo('dobraM', v)}
          t={t}
        />
      </div>
    );
  };

  const corpo = trechos.length === 0 ? (
    lajesNaoDivididas.length > 0 ? (
      <div className="neg-corpo">
        <Dica>{t('neg_msg_laje_nao_dividida')}</Dica>
        <div className="neg-acoes">
          <Botao variante="primary" onClick={dividir}>{t('prd_btn_split_slab_beams')}</Botao>
        </div>
      </div>
    ) : (
      <div className="neg-corpo">
        <Dica>{t('neg_msg_sem_apoio')}</Dica>
      </div>
    )
  ) : (
    <div className="neg-corpo">
      <Dica>{t('prd_msg_slab_rebar_starting_point')}</Dica>
      <div className="neg-escopo">
        <div className="neg-escopo-titulo">{t('neg_fld_alcance')}</div>
        <Segmentado
          ariaLabel={t('neg_fld_alcance')}
          value={escopo}
          opcoes={[
            { valor: 'viga', rotulo: t('neg_escopo_viga') },
            { valor: 'selecionadas', rotulo: t('neg_escopo_selecionadas', { n: selecionadas.length }) },
            { valor: 'pavimento', rotulo: t('neg_escopo_pavimento') },
          ]}
          onChange={(v) => useNegativaApoio.setState({ escopo: v as EscopoNegativaApoio })}
        />
        {escopo === 'selecionadas' ? <Dica>{t('neg_msg_selecionadas_contagem', { n: selecionadas.length })}</Dica> : null}
        {escopo === 'pavimento' ? (
          <>
            <Alternar checked={manterAjustadas} onChange={(v) => useNegativaApoio.setState({ manterAjustadas: v })}>
              {t('neg_opt_manter_ajustadas')}
            </Alternar>
            <Dica>{t('neg_msg_manter_contagem', { n: mantidasNoPavimento })}</Dica>
            {trechos.length > 0 && alvos.trechos.length === 0 && alvos.vigasMantidas.length > 0 ? (
              <Dica>{t('neg_msg_todas_ajustadas')}</Dica>
            ) : null}
          </>
        ) : null}
      </div>
      {escopo === 'viga' ? (
        trechos.length > 1 ? (
          trechos.map((trecho, i) => {
            const d = camposDoTrecho(trecho);
            if (!d) return null;
            const nomes = [trecho.lados.a?.nome, trecho.lados.b?.nome, trecho.lados.balanco?.nome, trecho.lados.vizinho?.nome].filter(Boolean).join(' · ');
            return (
              <div key={trecho.chave} className="neg-trecho">
                <div className="neg-trecho-titulo">{t('neg_fld_trecho', { n: i + 1 })}{nomes ? ` · ${nomes}` : ''}</div>
                {renderCampos(`neg-seg-${i}`, d, trecho, true, (nome, v) => {
                  setEstado((s) => (s.drafts.modo === 'trechos' ? { ...s, drafts: { ...s.drafts, porChave: { ...s.drafts.porChave, [trecho.chave]: atualizarCampo(d, nome, v) } } } : s));
                })}
              </div>
            );
          })
        ) : (
          (() => {
            const d = camposDoTrecho(trechos[0]!);
            return d ? renderCampos('neg', d, trechos[0]!, true, (nome, v) => {
              setEstado((s) => (s.drafts.modo === 'trechos' ? { ...s, drafts: { ...s.drafts, porChave: { ...s.drafts.porChave, [trechos[0]!.chave]: atualizarCampo(d, nome, v) } } } : s));
            }) : null;
          })()
        )
      ) : drafts.modo === 'global' ? (
        renderCampos('neg', drafts.campos, null, true, (nome, v) => {
          setEstado((s) => (s.drafts.modo === 'global' ? { ...s, drafts: { ...s.drafts, campos: atualizarCampo(s.drafts.campos, nome, v) } } : s));
        })
      ) : null}
    </div>
  );

  return (
    <Janela
      id="negativa-apoio"
      titulo={t('neg_titulo')}
      sub={subtitulo}
      tamanho="P"
      onFechar={fechar}
      trapFocus={false}
      fecharAoClicarFora={false}
      className="neg-janela"
      rodape={
        <Rodape
          esquerda={trechos.length > 0 ? <Botao variante="danger" onClick={remover}>{t('neg_btn_remover')}</Botao> : undefined}
          extras={trechos.length > 0 ? <Botao onClick={fechar}>{t('kit_fechar')}</Botao> : undefined}
          onAplicar={trechos.length > 0 ? aplicar : undefined}
          aplicarDesabilitado={alvos.trechos.length === 0}
          onFechar={trechos.length === 0 ? fechar : undefined}
        />
      }
    >
      <Dica>{t('neg_msg_barras_topo')}</Dica>
      {corpo}
    </Janela>
  );
}
