import { criarFamiliaCaixaria, type EstiloPorta } from '@hestia/model';
import type { ModoInteracao3DFamilia } from '@hestia/render';
import { useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { editor } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Icon } from '../Icon.tsx';
import { carregarNoProjeto } from './carregarNoProjeto.ts';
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
  acao?: 'desfazer' | 'refazer' | 'carregar' | 'nova_caixaria' | 'base_modulo';
  /** Modo de interação 3D ativado por este botão. */
  modo3d?: ModoInteracao3DFamilia;
  novo?: boolean;
  desligado?: boolean;
  dica?: string;
  /** Dica traduzida (tem precedência sobre `dica`). */
  dicaChave?: keyof Dict;
}
type Slot = Item | Item[];
interface Painel { id: string; titulo: string; itens: Slot[] }

const I = (rotulo: string, icone: string, o: Partial<Item> = {}): Item => ({ rotulo, icone, ...o });

const ESTILOS_PORTA_POR_VARIANTE: Readonly<Record<string, EstiloPorta>> = {
  '1 folha': 'giro_1',
  '2 folhas': 'giro_2',
  Basculante: 'basculante',
  Correr: 'correr',
};

/**
 * Estilos da porta quando a família tem frentes: o botão põe folhas e correr na frente do vão. Sem basculante, que não
 * existe no registro de frentes (fica só no sistema antigo, por vão).
 */
const VARIANTES_PORTA_FRENTES: Readonly<Record<string, { folhas: 1 | 2 | 3; correr: boolean }>> = {
  'Giro (1 folha)': { folhas: 1, correr: false },
  'Giro duplo (2 folhas)': { folhas: 2, correr: false },
  'Correr (2 folhas)': { folhas: 2, correr: true },
  'Correr (3 folhas)': { folhas: 3, correr: true },
};
const NOMES_PORTA_FRENTES = Object.keys(VARIANTES_PORTA_FRENTES);

const PAINEIS: Painel[] = [
  {
    id: 'caixaria',
    titulo: 'Caixaria 3D',
    itens: [
      I('Nova caixaria', 'component', { acao: 'nova_caixaria', novo: true, dica: 'Cria uma caixaria paramétrica do zero pronta para modelar por vãos no 3D' }),
      I('Selecionar', 'select', { modo3d: 'selecionar', dica: 'Seleciona peças ou vãos no 3D (Esc)' }),
      I('Prateleira', 'beam', { modo3d: 'prateleira', dica: 'Clique em um vão no 3D para inserir prateleira horizontal (H)' }),
      I('Divisória', 'column', { modo3d: 'divisoria', dica: 'Clique em um vão no 3D para inserir divisória vertical (V)' }),
      I('Frente', 'front', { modo3d: 'frente', dica: 'Clique nos vãos para marcar (clique de novo desmarca). Enter cria a frente; Esc limpa; Alt+clique cria linha.' }),
      I('Porta', 'door', { modo3d: 'porta', variantes: ['1 folha', '2 folhas', 'Basculante', 'Correr'], dica: 'Escolhe o estilo da porta. Com frentes, define a frente do vão clicado no 3D; sem frentes, preenche o vão' }),
      I('Gavetas', 'schedule', { modo3d: 'gavetas', dica: 'Insere conjunto de gavetas no vão clicado no 3D' }),
      I('Tampo', 'slab', { modo3d: 'tampo', dica: 'Clique na face superior no 3D para alternar tampo' }),
      I('Tamponamento', 'wall', { modo3d: 'tamponamento', dica: 'Clique numa face externa no 3D para alternar tamponamento' }),
      I('Base do módulo', 'footing', { acao: 'base_modulo', dica: 'Mostra o painel da base do módulo (rodapé e pés) nas propriedades' }),
      [
        I('Cabideiro', 'beam', { modo3d: 'cabideiro', dica: 'Insere cabideiro no vão clicado no 3D' }),
        I('Ripado', 'curtain', { modo3d: 'ripado', dica: 'Insere ripado no vão clicado no 3D' }),
      ],
      [
        I('Sapateira', 'layers', { modo3d: 'sapateira', dica: 'Insere sapateira no vão clicado no 3D' }),
        I('Recorte', 'trim', { modo3d: 'recorte', dica: 'Clique no tampo no 3D para alternar recorte de pia/cooktop' }),
      ],
    ],
  },
  { id: 'referencia', titulo: 'Referência', itens: [I('Módulo aninhado', 'component', { dica: 'Família dentro de família (guarda-roupa, cozinha)' })] },
  { id: 'luz', titulo: 'Luz', itens: [I('Fonte de luz', 'sun', { abre: 'luz', chave: 'fam_luz_ferramenta', dicaChave: 'fam_luz_dica' })] },
  { id: 'propriedades', titulo: 'Propriedades', itens: [I('Parâmetros', 'type', { abre: 'parametros' }), I('Tipos', 'layers', { abre: 'tipos' }), I('Encaixe', 'joins', { abre: 'encaixe', dica: 'Conectores e escolhas do módulo' }), I('Catálogo', 'style', { abre: 'catalogo', dica: 'Chapas, fitas de borda e ferragens' })] },
  { id: 'testar', titulo: 'Testar', itens: [I('Lista de peças', 'schedule', { abre: 'pecas' })] },
  { id: 'editor', titulo: 'Editor de família', itens: [I('Abrir e salvar', 'sheet', { abre: 'arquivo', dica: 'Abre e salva famílias em arquivo hestia-familia' }), I('Carregar no projeto', 'paste', { acao: 'carregar', dica: 'Grava a família no projeto num único passo de desfazer e abre a ferramenta Componente' }), I('Desfazer', 'undo', { acao: 'desfazer' }), I('Refazer', 'redo', { acao: 'refazer' })] },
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

/** Tira a seleção de peça/vão e leva o foco ao painel da base (`fam-base-painel`), depois que ele for renderizado. */
function mostrarBaseDoModulo(): void {
  useFamilia.getState().set({ sel: null, vaoSel: null, ferramenta: null });
  window.setTimeout(() => {
    const painel = document.getElementById('fam-base-painel');
    if (painel === null) return;
    if (typeof painel.scrollIntoView === 'function') painel.scrollIntoView({ block: 'start', behavior: 'smooth' });
    painel.focus({ preventScroll: true });
  }, 0);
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
      folhasPorta?: 1 | 2 | 3;
      correrPorta?: boolean;
    } = {
      modo3d: it.modo3d,
      ferramenta: null,
      vaosMarcados: [],
    };
    if (it.modo3d === 'porta' && nomeVariante !== undefined) {
      const porFrente = VARIANTES_PORTA_FRENTES[nomeVariante];
      if (porFrente !== undefined) {
        patch.folhasPorta = porFrente.folhas;
        patch.correrPorta = porFrente.correr;
      }
      const estilo = ESTILOS_PORTA_POR_VARIANTE[nomeVariante];
      if (estilo !== undefined) patch.estiloPorta = estilo;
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
  const dica = [rotulo, it.acao === 'desfazer' || it.acao === 'refazer' ? (rotuloHistorico ?? (it.acao === 'desfazer' ? 'Nada para desfazer' : 'Nada para refazer')) : '', it.dicaChave === undefined ? it.dica : t(it.dicaChave), it.novo ? 'Novo nesta proposta (ampliar ADR 0049)' : '', it.desligado ? 'Fora do v1' : ''].filter(Boolean).join('\n— ');
  const desabilitado = it.desligado === true || (it.acao === 'desfazer' && !podeDesfazer) || (it.acao === 'refazer' && !podeRefazer);
  const click = (e: React.MouseEvent<HTMLButtonElement>): void => {
    if (it.acao === 'desfazer') { useFamilia.getState().desfazer(); return; }
    if (it.acao === 'refazer') { useFamilia.getState().refazer(); return; }
    if (it.acao === 'carregar') { aoCarregar?.(); return; }
    if (it.acao === 'base_modulo') { mostrarBaseDoModulo(); return; }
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
      <button className={`rb-btn ${grande ? 'rb-large' : 'rb-small rb-iconly'}${on ? ' on' : ''}${it.desligado ? ' soon' : ''}`} title={dica} aria-label={rotulo} aria-pressed={on || undefined} disabled={desabilitado} onClick={click}>
        <Icon name={it.icone} size={grande ? 28 : 16} />
        {grande && <span className="rb-lbl">{rotulo}{variantes ? ' ▾' : ''}{it.novo ? <em className="fam-novo">novo</em> : null}</span>}
      </button>
      {ancora && variantes && <Menu ancora={ancora} itens={variantes} fechar={() => setAncora(null)} escolher={(v) => aplicarFerramenta(it, v)} />}
    </>
  );
}

const ABAS = ['Criar', 'Inserir', 'Modificar', 'Vista', 'Gerenciar'];

export function FamiliaFaixa(): ReactElement {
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
      <nav className="ribbon-tabs" aria-label="Abas do editor de família">
        {ABAS.map((a, i) => <button key={a} className={`rtab${i === 0 ? ' on' : ''}`} disabled={i !== 0} title={i === 0 ? undefined : 'Aba ainda sem painéis'}>{a}</button>)}
      </nav>
      {mensagem && (
        <div className="fam-msg erro" role="alert">
          {mensagem}
          {substituivel && <button type="button" className="fam-bt" style={{ marginLeft: 8 }} onClick={() => carregar(true)}>Substituir</button>}
        </div>
      )}
      <div className="ribbon" role="toolbar" aria-label="Ferramentas da família">
        {PAINEIS.map((p) => (
          <div key={p.id} className="rb-panel" role="group" aria-label={p.titulo}>
            <div className="rb-cols">
              {p.itens.map((slot, i) => Array.isArray(slot)
                ? <div key={i} className="rb-stack">{slot.map((it) => <PequenoComRotulo key={`${p.id}-${it.rotulo}`} it={it} />)}</div>
                : <Botao key={`${p.id}-${slot.rotulo}`} it={slot} grande aoCarregar={carregar} />)}
            </div>
            <div className="rb-title">{p.titulo}</div>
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
      className={`rb-btn rb-small fam-pequeno${on ? ' on' : ''}${it.desligado ? ' soon' : ''}`}
      title={it.dicaChave === undefined ? (it.dica ?? rotulo) : t(it.dicaChave)}
      aria-pressed={on || undefined}
      disabled={it.desligado}
      onClick={() => aplicarFerramenta(it)}
    >
      <Icon name={it.icone} size={16} /><span>{rotulo}</span>
    </button>
  );
}
