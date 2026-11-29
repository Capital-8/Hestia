import { criarFamiliaCaixaria, type EstiloPorta } from '@hestia/model';
import type { ModoInteracao3DFamilia } from '@hestia/render';
import { useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { editor } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Icon } from '../Icon.tsx';
import { carregarNoProjeto } from './carregarNoProjeto.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useConferencia } from './FamiliaConferencia.tsx';
import { armazenamentoDoNavegador, guardarModelo, lerMeusModelos, removerModelo } from './meusModelos.ts';
import { familiaComLuzResolvida } from './familiaLuz.ts';
import { novoIdDeCaixaria } from './familiaProjeto.ts';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import type { DialogoFamilia } from './familiaStore.ts';

/*
 * Faixa do editor de famílias, no mesmo molde da faixa do app (abas → painéis → itens; botão grande, pilha de
 * pequenos, botão dividido). Inclui o painel funcional de Caixaria 3D por vãos e as ações do editor.
 */

interface Item {
  rotulo: string;
  icone: string;
  /** Chave do dicionário para o rótulo visível (itens novos falam os 7 idiomas; os antigos seguem em PT). */
  chave?: keyof Dict;
  /** Variantes (botão dividido): só entram 2 ou mais, como manda a decisão 0032. */
  variantes?: string[];
  abre?: Exclude<DialogoFamilia, null>;
  /** Botões de desfazer/refazer, carregar no projeto ou criar nova caixaria. */
  acao?: 'desfazer' | 'refazer' | 'carregar' | 'nova_caixaria' | 'salvar_modelo';
  /** Modo de interação 3D ativado por este botão. */
  modo3d?: ModoInteracao3DFamilia;
  dica?: string;
  /** Dica traduzida (tem precedência sobre `dica`). */
  dicaChave?: keyof Dict;
}
type Slot = Item | Item[];
interface Painel { id: string; titulo: string; /** Chave do título traduzido (tem precedência sobre `titulo`). */ chave?: keyof Dict; itens: Slot[] }

const I = (rotulo: string, icone: string, o: Partial<Item> = {}): Item => ({ rotulo, icone, ...o });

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

function aplicarFerramenta(it: Item, nomeVariante?: string): void {
  const s = useFamilia.getState();
  if (it.abre) {
    s.set({ dialogo: it.abre });
    return;
  }
  if (it.modo3d !== undefined) {
    const patch: {
      modo3d: ModoInteracao3DFamilia;
      ferramenta: null;
      vaosMarcados: never[];
      estiloPorta?: EstiloPorta;
      folhasPorta?: number;
      correrPorta?: boolean;
    } = {
      modo3d: it.modo3d,
      ferramenta: null,
      vaosMarcados: [],
    };
    if (it.modo3d === 'porta' && nomeVariante !== undefined) {
      const porFrente = VARIANTES_PORTA_FRENTES[nomeVariante];
      if (porFrente !== undefined) {
        patch.folhasPorta = porFrente.folhas > 0 ? porFrente.folhas : s.nPortas;
        patch.correrPorta = porFrente.correr;
        const estiloFrente = ESTILO_DA_VARIANTE_FRENTE[nomeVariante];
        if (estiloFrente !== undefined) patch.estiloPorta = estiloFrente;
      }
      const estilo = ESTILOS_PORTA_POR_VARIANTE[nomeVariante];
      if (estilo !== undefined) {
        patch.estiloPorta = estilo;
        if (estilo === 'giro_n') patch.folhasPorta = s.nPortas;
      }
    }
    s.set(patch);
    return;
  }
  s.set({ ferramenta: nomeVariante ?? it.rotulo });
}

function Botao({ it, grande, aoCarregar }: { it: Item; grande: boolean; aoCarregar?: () => void }): ReactElement {
  const { t } = useT();
  const ferramenta = useFamilia((s) => s.ferramenta);
  const modo3d = useFamilia((s) => s.modo3d);
  const temFrentes = useFamilia((s) => temFrentesNaFamilia(s.historico.atual));
  const podeDesfazer = useFamilia((s) => s.historico.podeDesfazer);
  const podeRefazer = useFamilia((s) => s.historico.podeRefazer);
  const rotuloDesfazer = useFamilia((s) => s.historico.rotuloDesfazer);
  const rotuloRefazer = useFamilia((s) => s.historico.rotuloRefazer);
  const [ancora, setAncora] = useState<DOMRect | null>(null);
  /** Porta com frentes mostra os estilos de frente; sem frentes, os de sempre (por vão). */
  const variantes = it.modo3d === 'porta' && temFrentes ? NOMES_PORTA_FRENTES : it.variantes;

  const on = it.modo3d !== undefined
    ? modo3d === it.modo3d
    : ferramenta === it.rotulo || (it.variantes?.includes(ferramenta ?? '') ?? false);
  const rotuloHistorico = it.acao === 'desfazer' ? rotuloDesfazer : it.acao === 'refazer' ? rotuloRefazer : null;
  const rotulo = it.chave === undefined ? it.rotulo : t(it.chave);
  const dica = [rotulo, it.acao === 'desfazer' || it.acao === 'refazer' ? (rotuloHistorico ?? (it.acao === 'desfazer' ? 'Nada para desfazer' : 'Nada para refazer')) : '', it.dicaChave === undefined ? it.dica : t(it.dicaChave)].filter(Boolean).join('\n— ');
  const desabilitado = (it.acao === 'desfazer' && !podeDesfazer) || (it.acao === 'refazer' && !podeRefazer);
  const click = (e: React.MouseEvent<HTMLButtonElement>): void => {
    if (it.acao === 'desfazer') { useFamilia.getState().desfazer(); return; }
    if (it.acao === 'refazer') { useFamilia.getState().refazer(); return; }
    if (it.acao === 'carregar') { aoCarregar?.(); return; }
    if (it.acao === 'salvar_modelo') { salvarComoMeuModelo(t); return; }
    if (it.acao === 'nova_caixaria') {
      const nova = criarFamiliaCaixaria({ id: novoIdDeCaixaria() });
      const estado = useFamilia.getState();
      estado.novaFamilia(nova);
      estado.set({ modo3d: 'prateleira', vista: '3d', vaoSel: nova.caixaria?.raiz.id ?? null, ferramenta: null });
      return;
    }
    if (variantes) setAncora(e.currentTarget.getBoundingClientRect());
    else aplicarFerramenta(it);
  };
  return (
    <>
      <button className={`rb-btn ${grande ? 'rb-large' : 'rb-small rb-iconly'}${on ? ' on' : ''}`} title={dica} aria-label={rotulo} aria-pressed={on || undefined} disabled={desabilitado} onClick={click}>
        <Icon name={it.icone} size={grande ? 28 : 16} />
        {grande && <span className="rb-lbl">{rotulo}{variantes ? ' ▾' : ''}</span>}
      </button>
      {ancora && variantes && <Menu ancora={ancora} itens={variantes} fechar={() => setAncora(null)} escolher={(v) => aplicarFerramenta(it, v)} />}
    </>
  );
}

/** Botão da faixa com a contagem da conferência (E6): abre o painel e leva até ele. */
function BotaoConferencia(): ReactElement {
  const { t } = useT();
  const conferencia = useConferencia();
  const total = conferencia.total;
  const abrir = (): void => {
    useFamilia.getState().set({ conferenciaAberta: true });
    window.setTimeout(() => document.getElementById('fam-conferencia')?.scrollIntoView({ block: 'nearest' }), 0);
  };
  return (
    <button
      type="button"
      className={`rb-btn rb-large fam-conf-faixa${total > 0 ? ' on' : ''}`}
      title={t('famf_conf_faixa_dica')}
      aria-label={t('famf_conf_faixa', { n: total })}
      onClick={abrir}
    >
      <Icon name="check" size={28} />
      <span className="rb-lbl">{t('famf_conf_faixa', { n: total })}</span>
      {total > 0 && <span className="fam-conf-contagem on">{total}</span>}
    </button>
  );
}

export function FamiliaFaixa(): ReactElement {
  const { t } = useT();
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
  return (
    <>
      {mensagem && (
        <div className="fam-msg erro" role="alert">
          {mensagem}
          {substituivel && <button type="button" className="fam-bt" style={{ marginLeft: 8 }} onClick={() => carregar(true)}>Substituir</button>}
        </div>
      )}
      <div className="ribbon" role="toolbar" aria-label="Ferramentas da família">
        {PAINEIS.map((p) => (
          <div key={p.id} className="rb-panel" role="group" aria-label={p.chave === undefined ? p.titulo : t(p.chave)}>
            <div className="rb-cols">
              {p.id === 'conferencia' && <BotaoConferencia />}
              {p.itens.map((slot, i) => Array.isArray(slot)
                ? <div key={i} className="rb-stack">{slot.map((it) => <PequenoComRotulo key={`${p.id}-${it.rotulo}`} it={it} />)}</div>
                : <Botao key={`${p.id}-${slot.rotulo}`} it={slot} grande aoCarregar={carregar} />)}
            </div>
            <div className="rb-title">{p.chave === undefined ? p.titulo : t(p.chave)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Na pilha o botão pequeno mostra o rótulo ao lado do ícone (a faixa do app mostra só o ícone; aqui ajuda a validar). */
function PequenoComRotulo({ it }: { it: Item }): ReactElement {
  const { t } = useT();
  const ferramenta = useFamilia((s) => s.ferramenta);
  const modo3d = useFamilia((s) => s.modo3d);
  const on = it.modo3d !== undefined ? modo3d === it.modo3d : ferramenta === it.rotulo;
  const rotulo = it.chave === undefined ? it.rotulo : t(it.chave);
  return (
    <button
      className={`rb-btn rb-small fam-pequeno${on ? ' on' : ''}`}
      title={it.dicaChave === undefined ? (it.dica ?? rotulo) : t(it.dicaChave)}
      aria-pressed={on || undefined}
      onClick={() => aplicarFerramenta(it)}
    >
      <Icon name={it.icone} size={16} /><span>{rotulo}</span>
    </button>
  );
}
