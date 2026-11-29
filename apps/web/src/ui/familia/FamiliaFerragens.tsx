import {
  ajustarFerragensDaFrente,
  alterarEstruturaCaixaria,
  miniaturaFerragem,
  preencherVao,
  type Caixaria,
  type EscolhaFerragensMoveis,
  type FamiliaFerragem,
  type FerragensPadraoCaixaria,
  type FrenteModulo,
  type PreenchimentoVao,
  type SentidoPuxador,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { LinhaNumero } from './FamiliaCaixariaBase.tsx';
import { itensDaGrade, tituloDoBotao } from './familiaFerragens.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import type { MedidasGrade } from './frentesTela.ts';

/*
 * Ferragens por imagem (E10): a mesma ideia do catálogo de pés — escolher o modelo por miniatura — para puxador,
 * dobradiça e corrediça. Três pontas: padrão do móvel (seção Fachada), ferragens do espaço (porta/gaveta por
 * espaço) e ferragens da região (fachada). O desenho do botão é o SVG gerado por código (`miniaturaFerragem`);
 * a escolha grava o id no modelo e o 3D ganha a peça `cx_pux_*` na hora (um passo de desfazer por escolha).
 */

/** Grade de miniaturas de uma família de ferragem; `onEscolher(undefined)` volta ao padrão (quando permitido). */
export function GradeFerragens({ familia, valor, onEscolher, permitirPadrao = false, rotulo }: {
  familia: FamiliaFerragem;
  valor?: string;
  onEscolher: (id: string | undefined) => void;
  permitirPadrao?: boolean;
  rotulo: string;
}): ReactElement {
  const { t } = useT();
  const catalogo = useFamilia((s) => s.catalogo);
  const itens = itensDaGrade(catalogo, familia, valor);
  return (
    <div className="fam-fer-grade" role="group" aria-label={rotulo}>
      {permitirPadrao && (
        <button type="button" className={`fam-fer-item${valor === undefined ? ' on' : ''}`} aria-pressed={valor === undefined} title={t('famf_fer_padrao')} onClick={() => onEscolher(undefined)}>
          <span className="fam-fer-semimg" aria-hidden="true">—</span>
          <span className="fam-fer-nome">{t('famf_fer_padrao')}</span>
        </button>
      )}
      {itens.map((it) => (
        <button
          key={it.id}
          type="button"
          className={`fam-fer-item${valor === it.id ? ' on' : ''}`}
          aria-pressed={valor === it.id}
          title={`${tituloDoBotao(it)}${it.ilustrativo === true ? ` · ${t('famf_fer_ilustrativo')}` : ''}${valor === it.id ? ` · ${t('famf_fer_escolhido', { nome: it.nome })}` : ''}`}
          onClick={() => onEscolher(it.id)}
        >
          <span className="fam-fer-img" dangerouslySetInnerHTML={{ __html: miniaturaFerragem(it) }} />
          <span className="fam-fer-nome">{it.nome}</span>
        </button>
      ))}
    </div>
  );
}

const CHAVE_SENTIDO: Record<SentidoPuxador, keyof Dict> = { horizontal: 'famf_fer_horizontal', vertical: 'famf_fer_vertical' };

/** Pílulas de sentido do puxador (com a opção 'padrão' quando a escolha é por porta/gaveta). */
export function SentidoPuxadorPills({ valor, onChange, comPadrao }: {
  valor: SentidoPuxador | undefined; onChange: (v: SentidoPuxador | undefined) => void; comPadrao: boolean;
}): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-row">
      <label>{t('famf_fer_sentido')}</label>
      <div className="fam-cx-pills" style={{ padding: 0 }}>
        {comPadrao && (
          <button type="button" className={`fam-cx-pill${valor === undefined ? ' on' : ''}`} onClick={() => onChange(undefined)}>{t('famf_fer_padrao')}</button>
        )}
        {(['horizontal', 'vertical'] as const).map((s) => (
          <button key={s} type="button" className={`fam-cx-pill${valor === s ? ' on' : ''}`} onClick={() => onChange(s)}>{t(CHAVE_SENTIDO[s])}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Ferragens de um preenchimento por espaço (E10): puxador (porta e gaveta), dobradiça (porta), corrediça
 * (gaveta), sentido e distância da borda. `atualizar` recebe o preenchimento completo (mesma gravação do editor
 * de preenchimento, um passo de desfazer).
 */
export function FerragensDoEspaco({ vaoId, p }: { vaoId: string; p: Exclude<PreenchimentoVao, { tipo: 'nenhum' }> }): ReactElement | null {
  const { t } = useT();
  if (p.tipo !== 'porta' && p.tipo !== 'gavetas') return null;
  const atualizar = (patch: EscolhaFerragensMoveis): void => {
    const proximo = { ...p, ...patch } as PreenchimentoVao;
    executarPeca(t('famf_fer_titulo'), (f) => preencherVao(f, vaoId, proximo));
  };
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontSize: 11 }}>{p.tipo === 'porta' ? t('famf_fer_desta_porta') : t('famf_fer_destas_gavetas')}</summary>
      <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
        <GradeFerragens familia="puxador" rotulo={t('famf_fer_puxador_porta')} valor={p.puxador} permitirPadrao onEscolher={(puxador) => atualizar({ puxador })} />
        {p.tipo === 'porta' && (
          <GradeFerragens familia="dobradica" rotulo={t('famf_fer_dobradica')} valor={p.dobradica} permitirPadrao onEscolher={(dobradica) => atualizar({ dobradica })} />
        )}
        {p.tipo === 'gavetas' && (
          <GradeFerragens familia="corredica" rotulo={t('famf_fer_corredica')} valor={p.corredica} permitirPadrao onEscolher={(corredica) => atualizar({ corredica })} />
        )}
        <SentidoPuxadorPills valor={p.puxadorSentido} comPadrao onChange={(puxadorSentido) => atualizar({ puxadorSentido })} />
        <LinhaNumero
          id="cx-fer-dist"
          rotulo={`${t('famf_fer_distancia')}${p.puxadorDistancia === undefined ? ` (${t('famf_fer_padrao')})` : ''}`}
          valor={p.puxadorDistancia ?? 60} min={0} max={400} step={5} semPadding
          onChange={(puxadorDistancia) => atualizar({ puxadorDistancia })}
        />
        <div className="fam-hint">{t('famf_fer_distancia_dica')}</div>
      </div>
    </details>
  );
}

/**
 * Ferragens da REGIÃO da fachada (E10): mesma grade, gravando na `FrenteModulo` (sobrescrita do padrão do móvel).
 * `rodar` é o executor da seção (desfazer + sincronizar + aviso), igual ao das outras ações da fachada.
 */
export function FerragensDaParte({ frente, medidas, rodar }: {
  frente: FrenteModulo;
  medidas: MedidasGrade;
  rodar: (rotulo: string, receita: (c: Caixaria) => string | null) => void;
}): ReactElement | null {
  const { t } = useT();
  if (frente.tipo !== 'porta' && frente.tipo !== 'gavetas') return null;
  const aplicar = (escolha: EscolhaFerragensMoveis, limpar: readonly (keyof EscolhaFerragensMoveis)[] = []): void => {
    rodar(t('famf_fer_titulo'), (c) => ajustarFerragensDaFrente(c, frente.id, escolha, medidas, limpar));
  };
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontSize: 11 }}>{frente.tipo === 'porta' ? t('famf_fer_desta_porta') : t('famf_fer_destas_gavetas')}</summary>
      <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
        <GradeFerragens familia="puxador" rotulo={t('famf_fer_puxador_porta')} valor={frente.puxador} permitirPadrao onEscolher={(id) => (id === undefined ? aplicar({}, ['puxador']) : aplicar({ puxador: id }))} />
        {frente.tipo === 'porta' && (
          <GradeFerragens familia="dobradica" rotulo={t('famf_fer_dobradica')} valor={frente.dobradica} permitirPadrao onEscolher={(id) => (id === undefined ? aplicar({}, ['dobradica']) : aplicar({ dobradica: id }))} />
        )}
        {frente.tipo === 'gavetas' && (
          <GradeFerragens familia="corredica" rotulo={t('famf_fer_corredica')} valor={frente.corredica} permitirPadrao onEscolher={(id) => (id === undefined ? aplicar({}, ['corredica']) : aplicar({ corredica: id }))} />
        )}
        <SentidoPuxadorPills valor={frente.puxadorSentido} comPadrao onChange={(s) => (s === undefined ? aplicar({}, ['puxadorSentido']) : aplicar({ puxadorSentido: s }))} />
        <LinhaNumero
          id="fach-fer-dist"
          rotulo={`${t('famf_fer_distancia')}${frente.puxadorDistancia === undefined ? ` (${t('famf_fer_padrao')})` : ''}`}
          valor={frente.puxadorDistancia ?? 60} min={0} max={400} step={5} semPadding
          onChange={(d) => aplicar({ puxadorDistancia: d })}
        />
        <div className="fam-hint">{t('famf_fer_distancia_dica')}</div>
      </div>
    </details>
  );
}

/**
 * Ferragens padrão do MÓVEL (E10): puxador de porta, puxador de gaveta, dobradiça e corrediça + sentido e distância.
 * Grava em `cx.ferragens` (via `alterarEstruturaCaixaria`), que vale para tudo que não escolher outra.
 */
export function SecaoFerragensPadrao(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const padrao = familia.caixaria?.ferragens;
  const aplicar = (patch: FerragensPadraoCaixaria): void => {
    executarPeca(t('famf_fer_titulo'), (f) => alterarEstruturaCaixaria(f, { ferragens: patch }));
  };
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fer_titulo')}</div>
      <div className="fam-hint">{t('famf_fer_dica')}</div>
      <div className="fam-cx-sub">{t('famf_fer_puxador_porta')}</div>
      <GradeFerragens familia="puxador" rotulo={t('famf_fer_puxador_porta')} valor={padrao?.puxadorPorta} onEscolher={(puxadorPorta) => aplicar({ puxadorPorta })} />
      <div className="fam-cx-sub">{t('famf_fer_puxador_gaveta')}</div>
      <GradeFerragens familia="puxador" rotulo={t('famf_fer_puxador_gaveta')} valor={padrao?.puxadorGaveta} onEscolher={(puxadorGaveta) => aplicar({ puxadorGaveta })} />
      <div className="fam-cx-sub">{t('famf_fer_dobradica')}</div>
      <GradeFerragens familia="dobradica" rotulo={t('famf_fer_dobradica')} valor={padrao?.dobradica} onEscolher={(dobradica) => aplicar({ dobradica })} />
      <div className="fam-cx-sub">{t('famf_fer_corredica')}</div>
      <GradeFerragens familia="corredica" rotulo={t('famf_fer_corredica')} valor={padrao?.corredica} onEscolher={(corredica) => aplicar({ corredica })} />
      <SentidoPuxadorPills valor={padrao?.puxadorSentidoPorta} comPadrao={false} onChange={(v) => aplicar({ puxadorSentidoPorta: v })} />
      <SentidoPuxadorPills valor={padrao?.puxadorSentidoGaveta} comPadrao={false} onChange={(v) => aplicar({ puxadorSentidoGaveta: v })} />
      <LinhaNumero id="cx-fer-dist-padrao" rotulo={t('famf_fer_distancia')} valor={padrao?.puxadorDistancia ?? 60} min={0} max={400} step={5}
        onChange={(puxadorDistancia) => aplicar({ puxadorDistancia })} />
      <div className="fam-hint">{t('famf_fer_ilustrativo')}</div>
    </>
  );
}
