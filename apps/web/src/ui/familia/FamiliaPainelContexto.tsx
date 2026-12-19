import { excluirAninhado } from '@hestia/model/src/familia/edicaoAninhados.ts';
import { temOpcoesDeMovel } from '@hestia/model';
import {
  espelharCaixariaEmX,
  garantirCaixaria,
  repetirModuloAninhado,
  sincronizarCaixaria,
  type Caixaria,
  type Familia,
} from '@hestia/model';
import { useState, type ReactElement, type ReactNode } from 'react';
import { useT } from '../../editor/i18n.ts';
import { armazenamentoDoNavegador, guardarModelo } from './meusModelos.ts';
import { contextoDoPainel, secoesDoPainel, type CamadaFamilia, type ContextoPainel, type SecaoPainel } from './camadas.ts';
import {
  SecaoEstrutura,
  SecaoFundo,
  SecaoLateraisAcabamento,
  SecaoRodape,
  SecaoTampo,
} from './FamiliaCaixariaBase.tsx';
import { FerramentaAtiva, SecaoFechar } from './FamiliaCaixariaPainel.tsx';
import { FachadaAvisos, FachadaGeral, ListaCortes, nomeDoVao, ParteSelecionada, useMedidasDaGrade } from './FamiliaFachada.tsx';
import { Flexionar } from './FamiliaFlexao.tsx';
import { SecaoFrentes } from './FamiliaFrentes.tsx';
import { FamiliaAlinhar } from './FamiliaAlinhar.tsx';
import { Conferencia } from './FamiliaConferencia.tsx';
import { SecaoFerragensPadrao } from './FamiliaFerragens.tsx';
import { SecaoAcabFita, SecaoAcabMaterial } from './FamiliaSecoesAcabamento.tsx';
import { FamiliaMedidasFinais } from './FamiliaMedidasFinais.tsx';
import { FamiliaOpcoesMovel } from './FamiliaOpcoesMovel.tsx';
import { PainelEspaco } from './FamiliaPainelEspaco.tsx';
import { PainelPeca } from './FamiliaPainelPeca.tsx';
import { PainelParteMovel } from './FamiliaPainelParte.tsx';
import { FamiliaSecaoTipo } from './FamiliaSecaoTipo.tsx';
import { tipoCriador } from './criadorMoveis.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import './familiaCaixaria.css';
import './familiaFaixa.css';

/*
 * Painel de propriedades CONTEXTUAL (E3): o conteúdo responde ao que está selecionado (peça, espaço, parte da frente, módulo
 * aninhado ou o móvel inteiro) e à camada ativa, nunca à lista inteira de blocos. Quais blocos entram em cada caso (e o que o
 * Básico esconde) vem de `camadas.ts`; cada bloco é desenhado aqui ou nos painéis de peça e de espaço.
 */

/** Bloco recolhível do móvel (cada grupo da casca tem o seu título, fechado até a pessoa abrir). */
function Grupo({ titulo, aberto = false, children }: { titulo: string; aberto?: boolean; children: ReactNode }): ReactElement {
  return (
    <details className="fam-sec" open={aberto || undefined}>
      <summary>{titulo}</summary>
      {children}
    </details>
  );
}

function SemCaixaria(): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famf_painel_montar')}</div>
      <div className="fam-cx-vazio">
        <span className="fam-hint fam-hint-flat">{t('famf_sem_caixaria')}</span>
        <button type="button" className="fam-bt" onClick={() => {
          executarPeca('Inicializar caixaria', (f) => { garantirCaixaria(f); sincronizarCaixaria(f); return null; });
          useFamilia.getState().set({ modo3d: 'prateleira', vista: '3d', vaoSel: 'raiz' });
        }}>{t('famf_preparar')}</button>
      </div>
    </div>
  );
}

/** Resumo dos módulos aninhados do móvel + ações rápidas de espelhar o móvel e salvar como modelo. */
function SecaoModulos({ familia }: { familia: Familia }): ReactElement {
  const { t } = useT();
  const [salvoMsg, setSalvoMsg] = useState<string | null>(null);
  const n = Array.isArray(familia.aninhados) ? familia.aninhados.length : 0;
  const salvarComoModelo = (): void => {
    const storage = armazenamentoDoNavegador();
    if (storage === null) return;
    guardarModelo(storage, familia);
    setSalvoMsg(t('fame_modelo_salvo', { nome: familia.nome }));
  };
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famc_mont_modulos', { n })}</div>
      <div className="fam-hint">{t(n === 0 ? 'famc_mont_modulos_vazio' : 'famc_mont_modulos_dica')}</div>
      <div className="fam-cx-acoes-lin">
        {familia.caixaria !== undefined && (
          <button
            type="button"
            className="fam-bt"
            title={t('fame_espelhar_dica')}
            onClick={() => executarPeca(t('fame_espelhar'), (f) => espelharCaixariaEmX(f))}
          >
            {t('fame_espelhar')}
          </button>
        )}
        <button type="button" className="fam-bt" onClick={salvarComoModelo}>
          {t('fame_salvar_modelo')}
        </button>
      </div>
      {salvoMsg !== null && <div className="fam-hint">{salvoMsg}</div>}
    </div>
  );
}

/** Painel do módulo aninhado selecionado: quem é, editar, repetir, excluir e (com 2 ou mais) alinhar e distribuir. */
function PainelAninhado({ familia, secoes }: { familia: Familia; secoes: readonly SecaoPainel[] }): ReactElement {
  const { t } = useT();
  const ids = useFamilia((s) => s.aninhadosSel);
  const lista = Array.isArray(familia.aninhados) ? familia.aninhados : [];
  const nomes = ids.map((id) => lista.find((a) => a.id === id)?.nome ?? id);
  const passoPadraoMm = 600;
  return (
    <>
      {secoes.map((id) => {
        if (id === 'aninhado_resumo') {
          return (
            <div key={id} className="fam-grp">
              <div className="fam-gh">{ids.length === 1 ? nomes[0] : t('famc_ctx_aninhados', { n: ids.length })}</div>
              <div className="fam-hint">{t('famc_anin_dica')}</div>
              <div className="fam-cx-acoes-lin">
                {ids.length === 1 && (
                  <>
                    <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ aninhadoEmEdicao: ids[0]!, dialogo: 'aninhado' })}>{t('famc_anin_editar')}</button>
                    <button type="button" className="fam-bt" onClick={() => executarPeca(t('fame_repetir_2'), (f) => repetirModuloAninhado(f, ids[0]!, 2, passoPadraoMm))}>{t('fame_repetir_2')}</button>
                    <button type="button" className="fam-bt" onClick={() => executarPeca(t('fame_repetir_3'), (f) => repetirModuloAninhado(f, ids[0]!, 3, passoPadraoMm))}>{t('fame_repetir_3')}</button>
                  </>
                )}
                <button type="button" className="fam-bt" onClick={() => executarPeca(t('famc_anin_excluir'), (f) => {
                  for (const x of ids) {
                    const erro = excluirAninhado(f, x);
                    if (erro !== null) return erro;
                  }
                  return null;
                })}>{t('famc_anin_excluir')}</button>
              </div>
            </div>
          );
        }
        return id === 'aninhado_alinhar' ? <ul key={id} className="fam-tree"><FamiliaAlinhar /></ul> : null;
      })}
    </>
  );
}

const SEM_CAIXARIA_OK: readonly SecaoPainel[] = ['ferramenta_ativa', 'medidas', 'conferencia', 'modulos', 'previa'];
/** Móvel sem caixaria (sofá, cama, assento, mesa): materiais e fita funcionam sem a árvore de vãos. */
const SEM_CAIXARIA_MOVEIS: readonly SecaoPainel[] = [
  ...SEM_CAIXARIA_OK, 'tipo_opcoes', 'acab_material', 'acab_fita',
];

/** Blocos do móvel inteiro (nada selecionado) da camada ativa. */
function PainelMovel({ familia, secoes, camada }: { familia: Familia; secoes: readonly SecaoPainel[]; camada: CamadaFamilia }): ReactElement {
  const { t } = useT();
  const medidas = useMedidasDaGrade();
  const nivelAvancado = useFamilia((s) => s.nivel === 'avancado');
  const cx: Caixaria | undefined = familia.caixaria;
  const infoTipo = tipoCriador(familia.criadorTipo);
  const tipoDeMarcenaria = infoTipo === undefined ? familia.categoria === 'marcenaria' : infoTipo.grupo === 'marcenaria';
  /**
   * Sem a árvore da caixaria a marcenaria só mostra medidas, conferência, módulos e prévia e convida a preparar o móvel;
   * os demais tipos do criador mantêm as opções do tipo e os materiais, porque não têm vãos.
   */
  const permitidos = tipoDeMarcenaria ? SEM_CAIXARIA_OK : SEM_CAIXARIA_MOVEIS;
  const blocos: Array<SecaoPainel | 'sem_caixaria'> = cx !== undefined ? [...secoes] : [
    ...secoes.filter((id) => permitidos.includes(id)),
    ...(tipoDeMarcenaria && secoes.some((id) => !permitidos.includes(id)) && !temOpcoesDeMovel(familia) ? ['sem_caixaria' as const] : []),
  ];
  // Aba por parte (pés, braços, encosto...): só a parte e o que a afeta; nunca a lista inteira de opções do móvel.
  if (secoes.includes('parte_movel')) return <PainelParteMovel camada={camada} />;
  return (
    <>
      <FamiliaOpcoesMovel />
      {blocos.map((id) => {
        switch (id) {
          case 'sem_caixaria': return <SemCaixaria key={id} />;
          case 'ferramenta_ativa': return <FerramentaAtiva key={id} />;
          case 'medidas': return <FamiliaMedidasFinais key={id} />;
          case 'estrutura': return <Grupo key={id} titulo={t('famc_sec_estrutura')}><SecaoEstrutura cx={cx!} /></Grupo>;
          case 'fundo': return <Grupo key={id} titulo={t('famc_sec_fundo')}><SecaoFundo cx={cx!} avancado={nivelAvancado} /></Grupo>;
          case 'tampo': return <Grupo key={id} titulo={t('famc_sec_tampo')}><SecaoTampo cx={cx!} avancado={nivelAvancado} /></Grupo>;
          case 'rodape': return <Grupo key={id} titulo={t('famc_sec_rodape')}><SecaoRodape cx={cx!} avancado={nivelAvancado} /></Grupo>;
          case 'interior_dica':
            return (
              <div key={id} className="fam-grp">
                <div className="fam-hint">{t('famc_int_dica')}</div>
                <div className="fam-hint">{t('famc_int_nicho')}</div>
                <div className="fam-cx-acoes-lin">
                  <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ vaoSel: cx!.raiz.id })}>{t('famf_espaco_raiz')}</button>
                </div>
              </div>
            );
          case 'fachada_geral': return <FachadaGeral key={id} cx={cx!} />;
          case 'fachada_cortes': return <ListaCortes key={id} cx={cx!} medidas={medidas} />;
          case 'fachada_registro':
            return <details key={id} className="fam-sec" open={cx!.frentes !== undefined || undefined}><summary>{t('famf_frentes_secao')}</summary><SecaoFrentes cx={cx!} medidas={medidas} /></details>;
          case 'fachada_avisos': return <FachadaAvisos key={id} cx={cx!} />;
          case 'acab_laterais':
            return (
              <div key={id} className="fam-grp">
                <div className="fam-gh">{t('famc_acab_laterais')}</div>
                <div className="fam-hint">{t('famc_acab_laterais_dica')}</div>
                <SecaoLateraisAcabamento cx={cx!} />
              </div>
            );
          case 'acab_material': return <SecaoAcabMaterial key={id} cx={cx} />;
          case 'acab_fita': return <SecaoAcabFita key={id} />;
          case 'acab_ferragens':
            return (
              <div key={id} className="fam-grp">
                <SecaoFerragensPadrao />
                <div className="fam-cx-acoes-lin">
                  <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ dialogo: 'catalogo' })}>{t('famc_acab_abrir_catalogo')}</button>
                </div>
              </div>
            );
          case 'acab_fechar': return <SecaoFechar key={id} />;
          case 'conferencia': return <Conferencia key={id} />;
          case 'modulos': return <SecaoModulos key={id} familia={familia} />;
          case 'previa': return <Grupo key={id} titulo={t('famc_mont_previa')}><Flexionar /></Grupo>;
          case 'tipo_opcoes': return <FamiliaSecaoTipo key={id} familia={familia} />;
          default: return null;
        }
      })}
    </>
  );
}

const CHAVE_CONTEXTO: Readonly<Record<ContextoPainel, 'famc_ctx_movel' | 'par_ctx_parte' | 'famc_ctx_peca' | 'famc_ctx_espaco' | 'famc_ctx_fachada' | 'famc_ctx_aninhado'>> = {
  movel: 'famc_ctx_movel',
  parte: 'par_ctx_parte',
  peca: 'famc_ctx_peca',
  espaco: 'famc_ctx_espaco',
  fachada: 'famc_ctx_fachada',
  aninhado: 'famc_ctx_aninhado',
};

/** O painel de propriedades: escolhe os blocos pela seleção, pela camada e pelo nível (Básico ou Avançado). */
export function PainelContexto(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const sel = useFamilia((s) => s.sel);
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const parteSel = useFamilia((s) => s.parteSel);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const parteMovelSel = useFamilia((s) => s.parteMovelSel);
  const camada = useFamilia((s) => s.camadaAtiva);
  const nivel = useFamilia((s) => s.nivel);
  const modo3d = useFamilia((s) => s.modo3d);
  const contexto = contextoDoPainel({ sel, aninhadosSel, parteSel, vaoSel, parteMovelSel }, camada);
  const secoes = secoesDoPainel(contexto, camada, nivel, modo3d);
  const peca = sel === null ? undefined : familia.pecas.find((p) => p.id === sel);
  const vaoDaParteSel = parteSel !== null && parteSel.startsWith('vao:') ? parteSel.slice(4) : null;
  const nome = contexto === 'peca' ? peca?.nome : contexto === 'espaco' && vaoSel !== null ? nomeDoVao(vaoSel, t) : contexto === 'fachada' ? (vaoDaParteSel !== null ? nomeDoVao(vaoDaParteSel, t) : parteSel ?? undefined) : undefined;
  return (
    <>
      <div className="fam-ctx-titulo">
        <span>{t(CHAVE_CONTEXTO[contexto])}</span>
        {nome !== undefined && <span className="fam-mut">{nome}</span>}
      </div>
      {contexto === 'movel' && <PainelMovel familia={familia} secoes={secoes} camada={camada} />}
      {contexto === 'parte' && <PainelParteMovel camada={camada} />}
      {contexto !== 'movel' && secoes[0] === 'ferramenta_ativa' && <FerramentaAtiva />}
      {contexto === 'peca' && (peca === undefined ? null : <PainelPeca peca={peca} secoes={secoes} />)}
      {contexto === 'espaco' && vaoSel !== null && <PainelEspaco vaoId={vaoSel} secoes={secoes} />}
      {contexto === 'fachada' && familia.caixaria !== undefined && parteSel !== null && (
        <PainelFachada cx={familia.caixaria} parteId={parteSel} secoes={secoes} />
      )}
      {contexto === 'aninhado' && <PainelAninhado familia={familia} secoes={secoes} />}
    </>
  );
}

/** Parte da frente selecionada (porta ou área aberta) e os avisos da fachada. */
function PainelFachada({ cx, parteId, secoes }: { cx: Caixaria; parteId: string; secoes: readonly SecaoPainel[] }): ReactElement {
  const medidas = useMedidasDaGrade();
  return (
    <>
      {secoes.map((id) => {
        if (id === 'fachada_parte') return <ParteSelecionada key={`${id}-${parteId}`} cx={cx} medidas={medidas} id={parteId} />;
        return id === 'fachada_avisos' ? <FachadaAvisos key={id} cx={cx} /> : null;
      })}
    </>
  );
}
