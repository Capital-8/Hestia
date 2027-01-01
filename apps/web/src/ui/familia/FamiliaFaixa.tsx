import { type EstiloPorta } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { editor } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Icon } from '../Icon.tsx';
import {
  abaDaCamada,
  camadasDaFamilia,
  chaveDaCamada,
  dicaDaCamada,
  ferramentasDaCamada,
  INFO_CAMADA,
  mostrarFormas,
  mostrarSistemas,
  selecionarEstaAtivo,
  type FerramentaCamada,
} from './camadas.ts';
import { partesDaAba, usePartes } from './partesMovel.ts';
import type { ResultadoCarregamento } from './carregarNoProjeto.ts';
import { FamiliaFaixaFormas } from './FamiliaFaixaFormas.tsx';
import { FamiliaFaixaSistemas } from './FamiliaFaixaSistemas.tsx';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useConferencia } from './FamiliaConferencia.tsx';
import { armazenamentoDoNavegador, guardarModelo, lerMeusModelos, removerModelo } from './meusModelos.ts';
import { carregarComoNova, carregarFamiliaEmEdicao } from './familiaProjeto.ts';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import { useFamilia } from './familiaStore.ts';
import './familiaFaixa.css';

/*
 * Faixa do editor de famílias por CAMADAS (E3): abas das cinco camadas (Caixa, Interior, Fachada, Acabamento, Montagem),
 * uma barra de ferramentas só de ÍCONES (com dica) da camada ativa e uma barra de contexto com a ferramenta ativa. O que
 * cada camada tem vem de `camadas.ts` (função pura, testada); aqui só se desenha e se aplica o clique.
 */

const ESTILO_BOTAO = { width: 'auto', padding: '0 8px', gap: 4 } as const;
const ESTILO_ROTULO = { whiteSpace: 'nowrap' } as const;

const ESTILOS_PORTA_POR_VARIANTE: Readonly<Record<string, EstiloPorta>> = {
  '1 folha': 'giro_1',
  '2 folhas': 'giro_2',
  'N folhas': 'giro_n',
  Basculante: 'basculante',
  Correr: 'correr',
};

/**
 * Estilos da porta quando a família tem frentes: o botão põe folhas e correr na frente do vão. Sem basculante, que não
 * existe no registro de frentes (fica só no sistema antigo, por vão).
 */
const VARIANTES_PORTA_FRENTES: Readonly<Record<string, { folhas: number; correr: boolean }>> = {
  'Giro (1 folha)': { folhas: 1, correr: false },
  'Giro duplo (2 folhas)': { folhas: 2, correr: false },
  'Giro (N folhas)': { folhas: 0, correr: false },
  'Correr (2 folhas)': { folhas: 2, correr: true },
  'Correr (3 folhas)': { folhas: 3, correr: true },
};
const NOMES_PORTA_FRENTES = Object.keys(VARIANTES_PORTA_FRENTES);
/** Estilo do painel de Porta que cada variante de frente deixa ativo (o campo de quantidade só aparece em "N folhas"). */
const ESTILO_DA_VARIANTE_FRENTE: Readonly<Record<string, EstiloPorta>> = {
  'Giro (1 folha)': 'giro_1',
  'Giro duplo (2 folhas)': 'giro_2',
  'Giro (N folhas)': 'giro_n',
  'Correr (2 folhas)': 'correr',
  'Correr (3 folhas)': 'correr',
};

function Menu({ ancora, itens, fechar, escolher }: { ancora: DOMRect; itens: string[]; fechar: () => void; escolher: (s: string) => void }): ReactElement {
  return createPortal(
    <>
      <div className="fam-cobre-tela" onPointerDown={fechar} />
      <div className="rb-menu" role="menu" style={{ left: ancora.left, top: ancora.bottom + 1, zIndex: 81 }}>
        {itens.map((v) => <button key={v} role="menuitem" className="rb-menuitem" onClick={() => { fechar(); escolher(v); }}><Icon name="wall" size={16} /><span>{v}</span></button>)}
      </div>
    </>,
    document.body,
  );
}

/** Guarda a família corrente em "Meus modelos" num clique; a faixa de aviso oferece desfazer (tira o modelo da lista). */
function salvarComoMeuModelo(t: (k: keyof Dict, a?: Record<string, string | number>) => string): void {
  const familia = useFamilia.getState().familia();
  const storage = armazenamentoDoNavegador();
  const aviso = useAvisoDesfazer.getState();
  if (storage === null) {
    aviso.mostrar(t('famf_modelo_erro'), () => undefined, 5000);
    return;
  }
  guardarModelo(storage, familia);
  const guardou = lerMeusModelos(storage).some((f) => f.id === familia.id);
  aviso.mostrar(guardou ? t('famf_modelo_salvo', { nome: familia.nome }) : t('famf_modelo_erro'), () => { removerModelo(storage, familia.id); }, 8000);
}

/** Aplica o clique numa ferramenta da camada: modo 3D, diálogo ou ação. `variante` é o estilo escolhido no menu da porta antiga. */
function aplicarFerramenta(f: FerramentaCamada, variante?: string): void {
  const s = useFamilia.getState();
  if (f.abre !== undefined) {
    s.set(f.abre === 'aninhado' ? { dialogo: 'aninhado', aninhadoEmEdicao: null } : { dialogo: f.abre });
    return;
  }
  if (f.modo3d === undefined) return;
  const patch: Parameters<typeof s.set>[0] = { modo3d: f.modo3d, ferramenta: null, vaosMarcados: [] };
  if (f.modo3d === 'selecionar' && f.alvoSelecao !== undefined) patch.alvoSelecao = f.alvoSelecao;
  if (f.modo3d === 'porta' && variante !== undefined) {
    const porFrente = VARIANTES_PORTA_FRENTES[variante];
    if (porFrente !== undefined) {
      patch.folhasPorta = porFrente.folhas > 0 ? porFrente.folhas : s.nPortas;
      patch.correrPorta = porFrente.correr;
      const estiloFrente = ESTILO_DA_VARIANTE_FRENTE[variante];
      if (estiloFrente !== undefined) patch.estiloPorta = estiloFrente;
    }
    const estilo = ESTILOS_PORTA_POR_VARIANTE[variante];
    if (estilo !== undefined) {
      patch.estiloPorta = estilo;
      if (estilo === 'giro_n') patch.folhasPorta = s.nPortas;
    }
  }
  s.set(patch);
}

function BotaoFerramenta({ f, aoCarregar }: { f: FerramentaCamada; aoCarregar: () => void }): ReactElement {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const temFrentes = useFamilia((s) => temFrentesNaFamilia(s.historico.atual));
  const [ancora, setAncora] = useState<DOMRect | null>(null);
  /** A porta antiga mostra os estilos de frente quando a família tem frentes; sem frentes, os de sempre (por espaço). */
  const variantes = f.menuPorta === true ? (temFrentes ? NOMES_PORTA_FRENTES : Object.keys(ESTILOS_PORTA_POR_VARIANTE)) : null;
  const ligado = f.modo3d === 'selecionar' ? selecionarEstaAtivo(f, modo3d) : f.modo3d !== undefined && modo3d === f.modo3d;
  const rotulo = t(f.chave);
  const click = (e: React.MouseEvent<HTMLButtonElement>): void => {
    if (f.acao === 'carregar') { aoCarregar(); return; }
    if (f.acao === 'salvar_modelo') { salvarComoMeuModelo(t); return; }
    if (variantes !== null) { setAncora(e.currentTarget.getBoundingClientRect()); return; }
    aplicarFerramenta(f);
  };
  return (
    <>
      <button type="button" className={`fam-tb-btn${ligado ? ' on' : ''}`} style={ESTILO_BOTAO} title={`${rotulo}\n— ${t(f.dicaChave)}`} aria-label={rotulo}
        aria-pressed={f.modo3d !== undefined ? ligado : undefined} onClick={click}>
        <Icon name={f.icone} size={22} />
        <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{rotulo}</span>
        {variantes !== null && <span className="fam-tb-seta" aria-hidden="true">▾</span>}
      </button>
      {ancora !== null && variantes !== null && <Menu ancora={ancora} itens={variantes} fechar={() => setAncora(null)} escolher={(v) => aplicarFerramenta(f, v)} />}
    </>
  );
}

/** Desfazer e Refazer: só ícone, com o nome da ação na dica. */
function BotaoHistorico({ qual }: { qual: 'desfazer' | 'refazer' }): ReactElement {
  const { t } = useT();
  const pode = useFamilia((s) => (qual === 'desfazer' ? s.historico.podeDesfazer : s.historico.podeRefazer));
  const rotuloAcao = useFamilia((s) => (qual === 'desfazer' ? s.historico.rotuloDesfazer : s.historico.rotuloRefazer));
  const nome = t(qual === 'desfazer' ? 'famc_desfazer' : 'famc_refazer');
  const dica = `${nome}\n— ${rotuloAcao ?? t(qual === 'desfazer' ? 'famc_nada_desfazer' : 'famc_nada_refazer')}`;
  return (
    <button type="button" className="fam-tb-btn" style={ESTILO_BOTAO} title={dica} aria-label={nome} disabled={!pode}
      onClick={() => { if (qual === 'desfazer') useFamilia.getState().desfazer(); else useFamilia.getState().refazer(); }}>
      <Icon name={qual === 'desfazer' ? 'qundo' : 'qredo'} size={20} />
      <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{nome}</span>
    </button>
  );
}

/** Botão da faixa com a contagem da conferência (E6): leva à camada Montagem e abre a conferência. */
function BotaoConferencia(): ReactElement {
  const { t } = useT();
  const conferencia = useConferencia();
  const total = conferencia.total;
  const abrir = (): void => {
    const s = useFamilia.getState();
    s.selecionarCamada('montagem');
    s.set({ sel: null, vaoSel: null, parteSel: null, aninhadosSel: [], conferenciaAberta: true });
    window.setTimeout(() => document.getElementById('fam-conferencia')?.scrollIntoView({ block: 'nearest' }), 0);
  };
  return (
    <button
      type="button"
      className={`fam-tb-btn fam-conf-faixa${total > 0 ? ' on' : ''}`}
      style={{ ...ESTILO_BOTAO, padding: total > 0 ? '0 18px 0 8px' : '0 8px' }}
      title={t('famf_conf_faixa_dica')}
      aria-label={t('famf_conf_faixa', { n: total })}
      onClick={abrir}
    >
      <Icon name="check" size={20} />
      <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{t('famc_mont_conferencia')}</span>
      {total > 0 && <span className="fam-conf-contagem on">{total}</span>}
    </button>
  );
}

/** Interruptor Básico/Avançado (guardado no navegador). */
function InterruptorNivel(): ReactElement {
  const { t } = useT();
  const nivel = useFamilia((s) => s.nivel);
  const definir = useFamilia((s) => s.definirNivel);
  return (
    <div className="fam-nivel" role="group" aria-label={t('famc_nivel_dica')} title={t('famc_nivel_dica')}>
      {(['basico', 'avancado'] as const).map((n) => (
        <button key={n} type="button" className={nivel === n ? 'on' : ''} aria-pressed={nivel === n} onClick={() => definir(n)}>
          {t(n === 'basico' ? 'famc_nivel_basico' : 'famc_nivel_avancado')}
        </button>
      ))}
    </div>
  );
}

/** Barra de contexto: o que o clique faz agora (ferramenta ativa ou alvo do Selecionar) e a saída para Selecionar. */
function BarraContexto(): ReactElement {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const alvo = useFamilia((s) => s.alvoSelecao);
  const chaveNome = chaveDoModo3d(modo3d);
  const noSelecionar = modo3d === 'selecionar';
  const dica = noSelecionar ? t(`famf_sel_dica_${alvo}` as keyof Dict) : t(`${chaveNome ?? 'famf_rb_selecionar'}_dica` as keyof Dict);
  return (
    <div className="fam-ctxbar" role="status">
      <strong>{t('famf_ferramenta', { nome: t(chaveNome ?? 'famf_rb_selecionar') })}</strong>
      <span className="fam-ctxbar-dica">{dica}</span>
      {!noSelecionar && (
        <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ modo3d: 'selecionar', vaosMarcados: [] })}>{t('famf_voltar_selecionar')}</button>
      )}
    </div>
  );
}

export function FamiliaFaixa(): ReactElement {
  const { t } = useT();
  const camadaAtiva = useFamilia((s) => s.camadaAtiva);
  const categoria = useFamilia((s) => s.historico.atual.categoria);
  const criadorTipo = useFamilia((s) => s.historico.atual.criadorTipo);
  const nivel = useFamilia((s) => s.nivel);
  const selecionarCamada = useFamilia((s) => s.selecionarCamada);
  const { partes, categorias } = usePartes();
  const temCaixaria = useFamilia((s) => s.historico.atual.caixaria !== undefined);
  const corposSubstituemPecas = useFamilia((s) => s.historico.atual.corposSubstituemPecas3d === true);
  const camadas = camadasDaFamilia(categoria, criadorTipo, categorias);
  /** Não deixa a faixa presa numa camada que a categoria esconde (cadeira/sofá/cama não têm Caixa/Interior/Fachada). */
  const camada = camadas.includes(camadaAtiva) ? camadaAtiva : camadas[0]!;
  const [mensagem, setMensagem] = useState<string | null>(null);
  /** Recusa por id já usado no projeto por outra família: a faixa oferece Substituir ou Carregar como nova. */
  const [conflito, setConflito] = useState(false);
  const concluir = (r: ResultadoCarregamento): void => {
    if (!r.ok) {
      setMensagem(r.erro);
      setConflito(r.conflito !== undefined);
      return;
    }
    setMensagem(null);
    setConflito(false);
    useUi.setState((s) => ({
      options: { ...s.options, componentFamilyId: r.familia.id, componentTypeId: null },
    }));
    useFamilia.getState().ocultar();
    editor.setTool('component');
    // Depois de ativar a ferramenta: o `start` dela escreve o texto de ajuda, e o sucesso precisa ficar visível.
    useUi.setState({ status: `${r.familia.nome} carregada no projeto.` });
  };
  const ferramentas = ferramentasDaCamada(camada, nivel, { caixaria: temCaixaria, corposSubstituemPecas });
  /** Aba por parte: abre a primeira parte dela (os pés, os braços...) para o painel e o 3D já mostrarem o que ela edita. */
  const abrirCamada = (c: (typeof camadas)[number]): void => {
    selecionarCamada(c);
    const aba = abaDaCamada(c);
    const primeira = aba === null ? undefined : partesDaAba(partes, aba)[0];
    if (primeira !== undefined) useFamilia.getState().selecionarParteMovel(primeira.id, null);
    else if (aba === null) useFamilia.getState().selecionarParteMovel(null);
  };
  return (
    <>
      {mensagem && (
        <div className="fam-msg erro" role="alert">
          {mensagem}
          {conflito && (
            <>
              <button type="button" className="fam-bt fam-margem-esq" onClick={() => concluir(carregarFamiliaEmEdicao({ substituir: true }))}>{t('famf_conflito_substituir')}</button>
              <button type="button" className="fam-bt fam-margem-esq" title={t('famf_conflito_nova_dica')} onClick={() => concluir(carregarComoNova(t('famf_conflito_nova')))}>{t('famf_conflito_nova')}</button>
            </>
          )}
        </div>
      )}
      <div className="fam-camadas">
        <div className="fam-camadas-abas" role="tablist" aria-label={t('famc_camadas_aria')}>
          {camadas.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={camada === c} className={`fam-camada${camada === c ? ' on' : ''}`}
              title={t(dicaDaCamada(c, criadorTipo))} onClick={() => abrirCamada(c)}>
              <Icon name={INFO_CAMADA[c].icone} size={18} /><span>{t(chaveDaCamada(c, criadorTipo))}</span>
            </button>
          ))}
        </div>
        <div className="fam-camadas-dir">
          <BotaoConferencia />
          <BotaoHistorico qual="desfazer" />
          <BotaoHistorico qual="refazer" />
          <InterruptorNivel />
        </div>
      </div>
      <div className="fam-ferrs" role="toolbar" aria-label={t('famc_ferramentas_aria')}>
        {ferramentas.map((f, i) => (
          <span key={f.id} className="fam-ferrs-item">
            {i > 0 && ferramentas[i - 1]!.grupo !== f.grupo && <span className="fam-ferrs-sep" aria-hidden="true" />}
            <BotaoFerramenta f={f} aoCarregar={() => concluir(carregarFamiliaEmEdicao())} />
          </span>
        ))}
        {mostrarFormas(camada, nivel) && <FamiliaFaixaFormas />}
      </div>
      <BarraContexto />
      {mostrarSistemas(categoria, nivel) && <FamiliaFaixaSistemas />}
    </>
  );
}
