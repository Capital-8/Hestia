import { useEffect, useState, type ReactElement } from 'react';
import { familiaDaBiblioteca } from '@hestia/model';
import { alinhamentoDoTipo, bitolasDoTubo, comandoEditarTipo, declividadePadraoDoTubo, TIPOS_TUBULACAO, tipoDaFamiliaDeTubo, tipoTemAlinhamentoExcentrica, type AlinhamentoExcentrica } from '@hestia/engine';
import { ehCondutorReal, ehFamiliaDeTuboContinuo, FAMILIA_ELETRODUTO, FAMILIA_TUBO_PADRAO, FAMILIAS_CONDUTOR_REAL, opcoesDuto, opcoesEletroduto, opcoesTubo, type ModoCota } from '@hestia/tools';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Check, Group, NumField, Row } from './fields.tsx';
import { Aviso, Botao, Lista, Secao, type OpcaoSeletor } from './kit/index.ts';
import { TuboSistema } from './TuboSistema.tsx';
import { SISTEMAS_DO_TUBO } from './tuboSistemaModelo.ts';
import { ReaplicarTipoBotao } from './ReaplicarTipoBotao.tsx';

/** Diâmetros nominais (mm) oferecidos no painel; o DN fica em `opcoesTubo`, lido pela ferramenta a cada clique. */
const DN_COMUNS = [32, 40, 50, 75, 100, 150, 200];

/** Modos de mudança de cota (ficha B4); rótulos fixos em português, como o painel de material do corpo. */
const MODOS_COTA: ReadonlyArray<{ id: ModoCota; nome: string }> = [{ id: 'subir_primeiro', nome: 'Subir primeiro' }, { id: 'andar_primeiro', nome: 'Andar primeiro' }, { id: 'diagonal', nome: 'Diagonal' }];

/** Alinhamento da redução excêntrica (ficha B6b); rótulos fixos em português, como o modo de mudança de cota. Convenção: `alinhamentoExcentrica.ts` do motor. */
const ALINHAMENTOS: ReadonlyArray<{ id: AlinhamentoExcentrica; nome: string }> = [{ id: 'fundo', nome: 'Fundo' }, { id: 'topo', nome: 'Topo' }];
const DICA_ALINHAMENTO = 'Fundo: a geratriz inferior das duas bocas fica alinhada (o eixo do tubo menor desce). Topo: a superior (o eixo do menor sobe). Vale para os próximos trechos, trocas de bitola e movimentos deste tipo.';

/**
 * Painel de colocação da ferramenta Tubo (ficha C5): família de tubo, DN e altura (z) dos pontos clicados. Com `eletrico` serve à
 * ferramenta Eletroduto (ficha C3): só os tipos elétricos, bitolas do catálogo e as opções próprias (`opcoesEletroduto`); o título
 * vai em português fixo, como o seletor de mudança de cota. No Tubo (ficha M31) a família, a mudança de cota e o alinhamento da
 * excêntrica ficam recolhidos em "Mais opções", com o aberto/fechado lembrado no navegador; o Eletroduto os mantém à vista.
 */
export function TuboProperties({ eletrico = false, duto = false }: { eletrico?: boolean; duto?: boolean } = {}): ReactElement {
  const { t } = useT();
  const p = useProject();
  const escolhidaTubo = useUi((s) => s.options.componentFamilyId);
  const propostaCaixa = useUi((s) => (eletrico ? s.options.propostaCaixaVertice : undefined));
  const opc = eletrico ? opcoesEletroduto : opcoesTubo;
  const escolhida = eletrico ? opcoesEletroduto.familiaId : escolhidaTubo;
  // `opcoesTubo` é um objeto simples (a ferramenta não é React): o estado local só força o redesenho depois de cada edição.
  const [, redesenhar] = useState(0);
  // Famílias elétricas só aparecem no painel do Eletroduto, nunca na lista do Tubo (e vice-versa).
  const doProjeto = Object.values(p.componentFamilies ?? {}).filter((f) => ehFamiliaDeTuboContinuo(f.id) && (f.ligacoes?.length ?? 0) >= 2 && ((tipoDaFamiliaDeTubo(f.id)?.dominio === 'eletroduto') || (eletrico && ehCondutorReal(f.id))) && (!eletrico || tipoDaFamiliaDeTubo(f.id) !== undefined || ehCondutorReal(f.id)));
  // Tipos de tubulação da biblioteca: aparecem mesmo antes de a família entrar no projeto (ela entra com o primeiro trecho).
  const daBiblioteca = TIPOS_TUBULACAO.filter((tp) => (tp.dominio === 'eletroduto') === eletrico && !doProjeto.some((f) => f.id === tp.regras.tubo)).map((tp) => ({ id: tp.regras.tubo, nome: tp.rotulo }));
  const reaisDaBiblioteca = eletrico
    ? FAMILIAS_CONDUTOR_REAL.filter((id) => !doProjeto.some((f) => f.id === id) && !daBiblioteca.some((f) => f.id === id)).map((id) => ({ id, nome: familiaDaBiblioteca(id)?.nome ?? id }))
    : [];
  const familias = [...doProjeto.map((f) => ({ id: f.id, nome: tipoDaFamiliaDeTubo(f.id)?.rotulo ?? f.nome })), ...daBiblioteca, ...reaisDaBiblioteca].filter((f) => ehFamiliaDeTuboContinuo(f.id));
  const atual = escolhida ?? (eletrico ? FAMILIA_ELETRODUTO : FAMILIA_TUBO_PADRAO);
  // Sistema (ficha M31) de cada família da lista: o do tipo de tubulação; sem tipo, o domínio da primeira ligação da família do projeto.
  const grupoDaFamilia = (id: string): string => tipoDaFamiliaDeTubo(id)?.dominio ?? p.componentFamilies?.[id]?.ligacoes?.[0]?.dominio ?? 'esgoto';
  const bitolas = bitolasDoTubo(atual);
  const base = bitolas ?? (ehCondutorReal(atual) ? [20, 25, 32] : DN_COMUNS);
  const dns = base.includes(opc.dn) ? base : [...base, opc.dn].sort((a, b) => a - b);
  // Projeto sem nenhum tubo e sem escolha: o tipo padrão passa a ser o esgoto PVC (o genérico segue na lista).
  useEffect(() => {
    if (!eletrico && !duto && escolhida === undefined && doProjeto.length === 0) useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_pvc_esgoto_tubo_corte', componentTypeId: null } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (duto) {
    const opcD = opcoesDuto;
    const atualD = opcD.familiaId === 'fam_duto_retangular' ? 'fam_duto_retangular' : 'fam_duto_redondo';
    const redondo = atualD === 'fam_duto_redondo';
    const dnsD = [100, 150, 200, 250, 300];
    const largurasD = [300, 400, 600];
    const alturasD = [200, 250, 300];
    const refazer = (): void => { redesenhar((n) => n + 1); editor.activeTool.refreshPreviewAtPointer?.(); };
    const familiaD = (
      <Row label={t('tubo_duto_forma')} htmlFor="place-duto-familia">
        <Lista
          id="place-duto-familia"
          value={atualD}
          ariaLabel={t('tubo_duto_forma')}
          opcoes={[
            { valor: 'fam_duto_redondo', rotulo: t('tubo_duto_redondo') },
            { valor: 'fam_duto_retangular', rotulo: t('tubo_duto_retangular') },
          ]}
          onChange={(v) => { opcD.familiaId = v; refazer(); }}
        />
      </Row>
    );
    const secaoD = redondo ? (
      <Row label={t('tubo_duto_diametro')} htmlFor="place-duto-dn">
        <Lista
          id="place-duto-dn"
          value={String(opcD.dn)}
          ariaLabel={t('tubo_duto_diametro')}
          opcoes={dnsD.map((d) => ({ valor: String(d), rotulo: String(d) }))}
          onChange={(v) => { opcD.dn = Number(v); refazer(); }}
        />
      </Row>
    ) : (
      <>
        <Row label={t('tubo_duto_largura')} htmlFor="place-duto-largura">
          <Lista
            id="place-duto-largura"
            value={String(opcD.dutoLargura ?? 300)}
            ariaLabel={t('tubo_duto_largura')}
            opcoes={largurasD.map((d) => ({ valor: String(d), rotulo: String(d) }))}
            onChange={(v) => { opcD.dutoLargura = Number(v); refazer(); }}
          />
        </Row>
        <Row label={t('tubo_duto_altura')} htmlFor="place-duto-altura">
          <Lista
            id="place-duto-altura"
            value={String(opcD.dutoAltura ?? 200)}
            ariaLabel={t('tubo_duto_altura')}
            opcoes={alturasD.map((d) => ({ valor: String(d), rotulo: String(d) }))}
            onChange={(v) => { opcD.dutoAltura = Number(v); refazer(); }}
          />
        </Row>
      </>
    );
    return (
      <Group title={t('tubo_duto_grupo')}>
        {familiaD}
        {secaoD}
        <Row label={t('tubo_altura')} htmlFor="place-duto-z">
          <NumField id="place-duto-z" quantity="length" value={opcD.z} onCommit={(v) => { opcD.z = v; refazer(); }} />
        </Row>
      </Group>
    );
  }
  // Ficha M30: no Tubo o tipo traz a declividade padrão (notas de projeto); digitar um valor vale sobre ela até trocar de tipo.
  const padraoDoTipo = eletrico ? null : declividadePadraoDoTubo(atual, opc.dn, p);
  if (!eletrico && opcoesTubo.usarDeclividadePadrao === undefined) opcoesTubo.usarDeclividadePadrao = true;
  const declividadeMostrada = !eletrico && opcoesTubo.usarDeclividadePadrao === true ? (padraoDoTipo ?? 0) : opc.declividade;
  const trocarTipo = (id: string): void => {
    if (!eletrico) opcoesTubo.usarDeclividadePadrao = true;
    const lista = bitolasDoTubo(id);
    // A bitola atual pode não existir no tipo novo: vai para 100 ou para a primeira da lista.
    if (lista && !lista.includes(opc.dn)) opc.dn = lista.includes(100) ? 100 : (lista[0] ?? opc.dn);
    if (eletrico) { opcoesEletroduto.familiaId = id; editor.activeTool.refreshPreviewAtPointer?.(); }
    else useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: id, componentTypeId: null } }));
    redesenhar((n) => n + 1);
  };
  // Opções da família: a atual primeiro se não estiver na lista; no Tubo, agrupadas por sistema (as sem sistema conhecido vão no fim).
  const opcoesFamilia: OpcaoSeletor[] = [
    ...(familias.some((f) => f.id === atual) ? [] : [{ valor: atual, rotulo: atual }]),
    ...(eletrico
      ? familias.map((f) => ({ valor: f.id, rotulo: f.nome }))
      : [
        ...SISTEMAS_DO_TUBO.flatMap((sis) => familias.filter((f) => grupoDaFamilia(f.id) === sis.dominio).map((f) => ({ valor: f.id, rotulo: f.nome, grupo: t(sis.rotulo) }))),
        ...familias.filter((f) => !SISTEMAS_DO_TUBO.some((sis) => sis.dominio === grupoDaFamilia(f.id))).map((f) => ({ valor: f.id, rotulo: f.nome })),
      ]),
  ];
  const familia = (
    <Row label={t('tubo_familia')} htmlFor="place-tubo-familia">
      <Lista id="place-tubo-familia" value={atual} ariaLabel={t('tubo_familia')} opcoes={opcoesFamilia} onChange={trocarTipo} />
    </Row>
  );
  const modoCota = (
    <Row label="Mudança de cota" htmlFor="place-tubo-modocota">
      <Lista id="place-tubo-modocota" ariaLabel="Mudança de cota" value={opc.modoCota} opcoes={MODOS_COTA.map((m) => ({ valor: m.id, rotulo: m.nome }))} onChange={(v) => { opc.modoCota = v as ModoCota; redesenhar((n) => n + 1); }} />
    </Row>
  );
  const alinhamento = !eletrico && tipoTemAlinhamentoExcentrica(atual) ? (
    <Row label="Alinh. excêntrica" htmlFor="place-tubo-alinhamento">
      <div title={DICA_ALINHAMENTO}>
        <Lista id="place-tubo-alinhamento" ariaLabel="Alinh. excêntrica" value={alinhamentoDoTipo(tipoDaFamiliaDeTubo(atual, p))} opcoes={ALINHAMENTOS.map((a) => ({ valor: a.id, rotulo: a.nome }))} onChange={(v) => { const tp = tipoDaFamiliaDeTubo(atual); if (tp) editor.store.exec(comandoEditarTipo(p, tp.id, { alinhamentoExcentrica: v as AlinhamentoExcentrica })); redesenhar((n) => n + 1); }} />
      </div>
    </Row>
  ) : null;
  return (
    <Group title={eletrico ? 'Eletroduto' : t('tubo_grupo')}>
      {familias.length === 0 ? <p className="hint">{t('tubo_sem_familia')}</p> : null}
      {eletrico ? null : <TuboSistema atual={atual} dnAtual={opc.dn} onEscolher={(id, dn) => { opc.dn = dn; trocarTipo(id); opc.dn = dn; }} />}
      {eletrico ? familia : null}
      <Row label={t('tubo_dn')} htmlFor="place-tubo-dn">
        <Lista id="place-tubo-dn" value={String(opc.dn)} ariaLabel={t('tubo_dn')} opcoes={dns.map((d) => ({ valor: String(d), rotulo: String(d) }))} onChange={(v) => { opc.dn = Number(v); redesenhar((n) => n + 1); }} />
      </Row>
      <Row label={t('mi_declividade')} htmlFor="place-tubo-decl">
        <NumField id="place-tubo-decl" value={declividadeMostrada} suffix="%" decimals={2} onCommit={(v) => { opc.declividade = v; if (!eletrico) opcoesTubo.usarDeclividadePadrao = false; redesenhar((n) => n + 1); }} />
      </Row>
      <Row label={t('tubo_altura')} htmlFor="place-tubo-z">
        <NumField id="place-tubo-z" quantity="length" value={opc.z} onCommit={(v) => { opc.z = v; redesenhar((n) => n + 1); }} />
      </Row>
      {eletrico ? (
        <Row label={t('tubo_mostrar_conexoes')} htmlFor="place-tubo-mostrar-conexoes">
          <Check id="place-tubo-mostrar-conexoes" checked={opc.mostrarConexoes === true} onChange={(v) => { opcoesEletroduto.mostrarConexoes = v; redesenhar((n) => n + 1); editor.activeTool.refreshPreviewAtPointer?.(); }}>
            {t('tubo_mostrar_conexoes')}
          </Check>
        </Row>
      ) : null}
      {propostaCaixa ? (
        <>
          <Aviso nivel="aviso">{propostaCaixa.motivo}</Aviso>
          <Botao variante="primary" onClick={() => editor.acionarTeclaFerramenta('c')}>
            Inserir caixa no vértice (C)
          </Botao>
        </>
      ) : null}
      {eletrico
        ? modoCota
        : (
          <Secao titulo={t('m31_mais_opcoes')} recolhivel aberta={false} estadoId="tubo.maisOpcoes">
            {familia}
            {alinhamento}
            {modoCota}
          </Secao>
        )}
      {tipoDaFamiliaDeTubo(atual) ? <ReaplicarTipoBotao tipoId={tipoDaFamiliaDeTubo(atual)?.id} /> : null}
    </Group>
  );
}
