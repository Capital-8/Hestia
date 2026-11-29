import { type EstiloPorta } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { editor } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Icon } from '../Icon.tsx';
import {
  CAMADAS,
  ferramentasDaCamada,
  INFO_CAMADA,
  selecionarEstaAtivo,
  type FerramentaCamada,
} from './camadas.ts';
import { carregarNoProjeto } from './carregarNoProjeto.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useConferencia } from './FamiliaConferencia.tsx';
import { armazenamentoDoNavegador, guardarModelo, lerMeusModelos, removerModelo } from './meusModelos.ts';
import { familiaComLuzResolvida } from './familiaLuz.ts';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import './familiaFaixa.css';

/*
 * Faixa do editor de famílias por CAMADAS (E3): abas das cinco camadas (Caixa, Interior, Fachada, Acabamento, Montagem),
 * uma barra de ferramentas só de ÍCONES (com dica) da camada ativa e uma barra de contexto com a ferramenta ativa. O que
 * cada camada tem vem de `camadas.ts` (função pura, testada); aqui só se desenha e se aplica o clique.
 */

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

<<<<<<< HEAD
=======
const PAINEIS: Painel[] = [
  {
    id: 'caixaria',
    titulo: 'Montar o móvel',
    chave: 'famf_painel_montar',
    itens: [
      I('Novo móvel', 'component', { acao: 'nova_caixaria', chave: 'famf_novo_movel', dicaChave: 'famf_novo_movel_dica' }),
      I('Selecionar', 'select', { modo3d: 'selecionar', chave: 'famf_rb_selecionar', dicaChave: 'famf_rb_selecionar_dica' }),
      I('Prateleira', 'beam', { modo3d: 'prateleira', chave: 'famf_rb_prateleira', dicaChave: 'famf_rb_prateleira_dica' }),
      I('Divisória', 'column', { modo3d: 'divisoria', chave: 'famf_rb_divisoria', dicaChave: 'famf_rb_divisoria_dica' }),
      I('Gavetas', 'schedule', { modo3d: 'gavetas', chave: 'famf_rb_gavetas', dicaChave: 'famf_rb_gavetas_dica' }),
      I('Tampo', 'slab', { modo3d: 'tampo', chave: 'famf_rb_tampo', dicaChave: 'famf_rb_tampo_dica' }),
      I('Lateral de acabamento', 'wall', { modo3d: 'tamponamento', chave: 'famf_rb_acabamento', dicaChave: 'famf_rb_acabamento_dica' }),
      [
        I('Cabideiro', 'beam', { modo3d: 'cabideiro', chave: 'famf_rb_cabideiro', dicaChave: 'famf_rb_cabideiro_dica' }),
        I('Ripado', 'curtain', { modo3d: 'ripado', chave: 'famf_rb_ripado', dicaChave: 'famf_rb_ripado_dica' }),
      ],
      [
        I('Sapateira', 'layers', { modo3d: 'sapateira', chave: 'famf_rb_sapateira', dicaChave: 'famf_rb_sapateira_dica' }),
        I('Recorte', 'trim', { modo3d: 'recorte', chave: 'famf_rb_recorte', dicaChave: 'famf_rb_recorte_dica' }),
      ],
    ],
  },
  {
    id: 'fachada',
    titulo: 'Fachada',
    chave: 'famf_painel_fachada',
    itens: [
      I('Desenhar porta', 'door', { modo3d: 'fachada_porta', chave: 'famf_rb_fachada_porta', dicaChave: 'famf_rb_fachada_porta_dica' }),
      I('Dividir frente', 'front', { modo3d: 'fachada_dividir', chave: 'famf_rb_fachada_dividir', dicaChave: 'famf_rb_fachada_dividir_dica' }),
      I('Porta', 'door', { modo3d: 'porta', variantes: ['1 folha', '2 folhas', 'N folhas', 'Basculante', 'Correr'], chave: 'famf_rb_porta', dicaChave: 'famf_rb_porta_dica' }),
    ],
  },
  { id: 'referencia', titulo: 'Referência', itens: [I('Módulo aninhado', 'component', { dica: 'Família dentro de família (guarda-roupa, cozinha)' })] },
  { id: 'luz', titulo: 'Luz', itens: [I('Fonte de luz', 'sun', { abre: 'luz', chave: 'fam_luz_ferramenta', dicaChave: 'fam_luz_dica' })] },
  { id: 'propriedades', titulo: 'Avançado', chave: 'famf_painel_avancado', itens: [I('Frente', 'front', { modo3d: 'frente', chave: 'famf_rb_frente', dicaChave: 'famf_rb_frente_dica' }), I('Parâmetros', 'type', { abre: 'parametros' }), I('Tipos', 'layers', { abre: 'tipos' }), I('Encaixe', 'joins', { abre: 'encaixe', dica: 'Conectores e escolhas do módulo' }), I('Catálogo', 'style', { abre: 'catalogo', dica: 'Chapas, fitas de borda e ferragens' })] },
  { id: 'testar', titulo: 'Testar', itens: [I('Lista de peças', 'schedule', { abre: 'pecas' })] },
  { id: 'conferencia', titulo: 'Conferência', chave: 'famf_conf_titulo', itens: [] },
  { id: 'editor', titulo: 'Editor de família', itens: [I('Salvar como meu modelo', 'sheet', { acao: 'salvar_modelo', chave: 'famf_salvar_modelo', dicaChave: 'famf_salvar_modelo_dica' }), I('Abrir e salvar', 'sheet', { abre: 'arquivo', dica: 'Abre e salva famílias em arquivo hestia-familia' }), I('Carregar no projeto', 'paste', { acao: 'carregar', dica: 'Grava a família no projeto num único passo de desfazer e abre a ferramenta Componente' }), I('Desfazer', 'undo', { acao: 'desfazer' }), I('Refazer', 'redo', { acao: 'refazer' })] },
];

>>>>>>> render/moveis-e6e8-conferencia
function Menu({ ancora, itens, fechar, escolher }: { ancora: DOMRect; itens: string[]; fechar: () => void; escolher: (s: string) => void }): ReactElement {
  return createPortal(
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 80 }} onPointerDown={fechar} />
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
      <button type="button" className={`fam-tb-btn${ligado ? ' on' : ''}`} title={`${rotulo}\n— ${t(f.dicaChave)}`} aria-label={rotulo}
        aria-pressed={f.modo3d !== undefined ? ligado : undefined} onClick={click}>
        <Icon name={f.icone} size={22} />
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
    <button type="button" className="fam-tb-btn" title={dica} aria-label={nome} disabled={!pode}
      onClick={() => { if (qual === 'desfazer') useFamilia.getState().desfazer(); else useFamilia.getState().refazer(); }}>
      <Icon name={qual === 'desfazer' ? 'qundo' : 'qredo'} size={20} />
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
      title={t('famf_conf_faixa_dica')}
      aria-label={t('famf_conf_faixa', { n: total })}
      onClick={abrir}
    >
      <Icon name="check" size={20} />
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
  const camada = useFamilia((s) => s.camadaAtiva);
  const nivel = useFamilia((s) => s.nivel);
  const selecionarCamada = useFamilia((s) => s.selecionarCamada);
  const [mensagem, setMensagem] = useState<string | null>(null);
  /** Recusa por id já usado no projeto por outra família: o botão Substituir repete o carregamento com `substituir`. */
  const [substituivel, setSubstituivel] = useState(false);
  const carregar = (substituir = false): void => {
    const familia = familiaComLuzResolvida(useFamilia.getState().familia(), resolucaoCorrente().env);
    const r = carregarNoProjeto(editor.store, familia, { substituir });
    if (!r.ok) {
      setMensagem(r.erro);
      setSubstituivel(r.conflito !== undefined);
      return;
    }
    setMensagem(null);
    setSubstituivel(false);
    useUi.setState((s) => ({
      options: { ...s.options, componentFamilyId: r.familia.id, componentTypeId: null },
    }));
    useFamilia.getState().ocultar();
    editor.setTool('component');
    // Depois de ativar a ferramenta: o `start` dela escreve o texto de ajuda, e o sucesso precisa ficar visível.
    useUi.setState({ status: `${r.familia.nome} carregada no projeto.` });
  };
  const ferramentas = ferramentasDaCamada(camada, nivel);
  return (
    <>
      {mensagem && (
        <div className="fam-msg erro" role="alert">
          {mensagem}
          {substituivel && <button type="button" className="fam-bt" style={{ marginLeft: 8 }} onClick={() => carregar(true)}>Substituir</button>}
        </div>
      )}
      <div className="fam-camadas">
        <div className="fam-camadas-abas" role="tablist" aria-label={t('famc_camadas_aria')}>
          {CAMADAS.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={camada === c} className={`fam-camada${camada === c ? ' on' : ''}`}
              title={t(INFO_CAMADA[c].dicaChave)} onClick={() => selecionarCamada(c)}>
              <Icon name={INFO_CAMADA[c].icone} size={18} /><span>{t(INFO_CAMADA[c].chave)}</span>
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
            <BotaoFerramenta f={f} aoCarregar={() => carregar()} />
          </span>
        ))}
      </div>
      <BarraContexto />
    </>
  );
}
