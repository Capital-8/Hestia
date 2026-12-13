import type { AlvoSelecao3D, ModoInteracao3DFamilia } from '@hestia/render';
import type { CategoriaFamilia } from '@hestia/model';
import type { Dict } from '../../editor/i18n.ts';
import { tipoCriador } from './criadorMoveis.ts';

/*
 * Casca por CAMADAS do editor de famílias (E3, 0.2.7). Funções puras: qual ferramenta pertence a qual camada, qual camada
 * um modo 3D abre, o que o painel de propriedades mostra para cada seleção e o que cabe no nível Básico ou Avançado.
 * Nada aqui toca o DOM nem o store: a faixa e o painel só desenham o que estas funções devolvem (e os testes provam).
 */

/** Aba principal dos móveis que não são marcenaria (0.2.9): cada tipo abre a sua, ao lado de Acabamento e Montagem. */
export type AbaTipoCriador = 'estofado' | 'cama' | 'assento' | 'mesa' | 'formas';
export type CamadaFamilia = 'caixa' | 'interior' | 'fachada' | 'acabamento' | 'montagem' | AbaTipoCriador;
export type NivelFamilia = 'basico' | 'avancado';

/** Camadas na ordem da faixa. */
export const CAMADAS: readonly CamadaFamilia[] = ['caixa', 'interior', 'fachada', 'acabamento', 'montagem'];
export const CAMADA_INICIAL: CamadaFamilia = 'caixa';

/** Abas de tipo, na ordem em que o editor as oferece quando a família não é marcenaria. */
export const ABAS_TIPO: readonly AbaTipoCriador[] = ['estofado', 'cama', 'assento', 'mesa', 'formas'];

/**
 * Camadas que fazem sentido numa família. Caixa, Interior e Fachada são a caixaria de MARCENARIA; os demais móveis do
 * criador abrem a aba do tipo (`sofa` → Estofado, `cama` → Cama, `cadeira` → Assento, `mesa` → Mesa; livre → Formas) e
 * mantêm Acabamento (materiais e fita) e Montagem (produção). `CAMADAS` continua sendo a lista completa de marcenaria.
 */
export function camadasDaFamilia(categoria: CategoriaFamilia, criadorTipo?: string): readonly CamadaFamilia[] {
  const tipo = tipoCriador(criadorTipo);
  if (tipo?.grupo === 'marcenaria') return CAMADAS;
  if (tipo?.aba !== null && tipo?.aba !== undefined) return [tipo.aba, 'acabamento', 'montagem'];
  if (categoria === 'marcenaria') return CAMADAS;
  return ['acabamento', 'montagem'];
}

export interface InfoCamada {
  readonly icone: string;
  readonly chave: keyof Dict;
  readonly dicaChave: keyof Dict;
}

export const INFO_CAMADA: Readonly<Record<CamadaFamilia, InfoCamada>> = {
  caixa: { icone: 'cube', chave: 'famc_cam_caixa', dicaChave: 'famc_cam_caixa_dica' },
  interior: { icone: 'beamsystem', chave: 'famc_cam_interior', dicaChave: 'famc_cam_interior_dica' },
  fachada: { icone: 'front', chave: 'famc_cam_fachada', dicaChave: 'famc_cam_fachada_dica' },
  acabamento: { icone: 'style', chave: 'famc_cam_acabamento', dicaChave: 'famc_cam_acabamento_dica' },
  montagem: { icone: 'component', chave: 'famc_cam_montagem', dicaChave: 'famc_cam_montagem_dica' },
  estofado: { icone: 'style', chave: 'famc_cam_estofado', dicaChave: 'famc_cam_estofado_dica' },
  cama: { icone: 'front', chave: 'famc_cam_cama', dicaChave: 'famc_cam_cama_dica' },
  assento: { icone: 'column', chave: 'famc_cam_assento', dicaChave: 'famc_cam_assento_dica' },
  mesa: { icone: 'slab', chave: 'famc_cam_mesa', dicaChave: 'famc_cam_mesa_dica' },
  formas: { icone: 'beam', chave: 'famc_cam_formas', dicaChave: 'famc_cam_formas_dica' },
};

/** Diálogos que uma ferramenta da faixa abre (subconjunto de `DialogoFamilia`, sem importar o store). */
export type DialogoDaFerramenta = 'parametros' | 'tipos' | 'pecas' | 'catalogo' | 'arquivo' | 'encaixe' | 'aninhado' | 'luz';
/** Ações imediatas da faixa (sem modo 3D e sem diálogo). */
export type AcaoDaFerramenta = 'salvar_modelo' | 'carregar';

export interface FerramentaCamada {
  readonly id: string;
  readonly camada: CamadaFamilia;
  readonly icone: string;
  readonly chave: keyof Dict;
  readonly dicaChave: keyof Dict;
  /** Modo de interação 3D que o botão liga. */
  readonly modo3d?: ModoInteracao3DFamilia;
  /** Alvo do Selecionar que o botão deixa ativo (só a ferramenta Selecionar). */
  readonly alvoSelecao?: AlvoSelecao3D;
  readonly abre?: DialogoDaFerramenta;
  readonly acao?: AcaoDaFerramenta;
  /** O botão abre o menu de estilos de porta (ferramenta antiga por espaço). */
  readonly menuPorta?: boolean;
  /** Avançado: só aparece com o interruptor Básico/Avançado em Avançado. */
  readonly avancado?: boolean;
  /** Botões do mesmo grupo ficam juntos, com um separador entre grupos. */
  readonly grupo: string;
}

const selecionar = (camada: CamadaFamilia, alvoSelecao: AlvoSelecao3D): FerramentaCamada => ({
  id: `selecionar_${camada}`, camada, icone: 'select', chave: 'famf_rb_selecionar', dicaChave: 'famc_ferr_selecionar_dica',
  modo3d: 'selecionar', alvoSelecao, grupo: 'selecao',
});

/** Todas as ferramentas da faixa, uma só vez cada: cada uma pertence a UMA camada (sem caminhos duplicados). */
export const FERRAMENTAS: readonly FerramentaCamada[] = [
  // Caixa: a casca (laterais, base, topo, fundo e rodapé se editam no painel; aqui, o que se faz com clique no 3D).
  selecionar('caixa', 'peca'),
  { id: 'tampo', camada: 'caixa', icone: 'slab', chave: 'famf_rb_tampo', dicaChave: 'famf_rb_tampo_dica', modo3d: 'tampo', grupo: 'casca' },
  { id: 'recorte', camada: 'caixa', icone: 'trim', chave: 'famf_rb_recorte', dicaChave: 'famf_rb_recorte_dica', modo3d: 'recorte', grupo: 'casca' },
  // Interior: o que fica dentro.
  selecionar('interior', 'espaco'),
  { id: 'prateleira', camada: 'interior', icone: 'beam', chave: 'famf_rb_prateleira', dicaChave: 'famf_rb_prateleira_dica', modo3d: 'prateleira', grupo: 'dividir' },
  { id: 'divisoria', camada: 'interior', icone: 'column', chave: 'famf_rb_divisoria', dicaChave: 'famf_rb_divisoria_dica', modo3d: 'divisoria', grupo: 'dividir' },
  { id: 'gavetas', camada: 'interior', icone: 'schedule', chave: 'famf_rb_gavetas', dicaChave: 'famf_rb_gavetas_dica', modo3d: 'gavetas', grupo: 'conteudo' },
  { id: 'gaveta_interna', camada: 'interior', icone: 'layers', chave: 'famg_rb_interna', dicaChave: 'famg_rb_interna_dica', modo3d: 'gaveta_interna', grupo: 'conteudo' },
  { id: 'cabideiro', camada: 'interior', icone: 'railing', chave: 'famf_rb_cabideiro', dicaChave: 'famf_rb_cabideiro_dica', modo3d: 'cabideiro', grupo: 'conteudo' },
  { id: 'ripado', camada: 'interior', icone: 'curtain', chave: 'famf_rb_ripado', dicaChave: 'famf_rb_ripado_dica', modo3d: 'ripado', grupo: 'conteudo' },
  { id: 'sapateira', camada: 'interior', icone: 'layers', chave: 'famf_rb_sapateira', dicaChave: 'famf_rb_sapateira_dica', modo3d: 'sapateira', grupo: 'conteudo' },
  // Fachada: a frente. Um caminho só para a porta (Desenhar porta) e gaveta completa (Desenhar gaveta); os modos antigos ficam no Avançado.
  selecionar('fachada', 'fachada'),
  { id: 'fachada_porta', camada: 'fachada', icone: 'door', chave: 'famf_rb_fachada_porta', dicaChave: 'famf_rb_fachada_porta_dica', modo3d: 'fachada_porta', grupo: 'frente' },
  { id: 'fachada_gaveta', camada: 'fachada', icone: 'schedule', chave: 'famg_rb_desenhar', dicaChave: 'famg_rb_desenhar_dica', modo3d: 'fachada_gaveta', grupo: 'frente' },
  { id: 'fachada_dividir', camada: 'fachada', icone: 'split', chave: 'famf_rb_fachada_dividir', dicaChave: 'famf_rb_fachada_dividir_dica', modo3d: 'fachada_dividir', grupo: 'frente' },
  { id: 'porta_espaco', camada: 'fachada', icone: 'opening', chave: 'famc_ferr_porta_espaco', dicaChave: 'famc_ferr_porta_espaco_dica', modo3d: 'porta', menuPorta: true, avancado: true, grupo: 'antigo' },
  { id: 'frente_espacos', camada: 'fachada', icone: 'front', chave: 'famc_ferr_frente_espacos', dicaChave: 'famc_ferr_frente_espacos_dica', modo3d: 'frente', avancado: true, grupo: 'antigo' },
  // Acabamento: laterais, materiais/conta-gotas, fita de borda, luz e catálogo de chapas, fitas e ferragens.
  selecionar('acabamento', 'peca'),
  { id: 'tamponamento', camada: 'acabamento', icone: 'wall', chave: 'famf_rb_acabamento', dicaChave: 'famf_rb_acabamento_dica', modo3d: 'tamponamento', grupo: 'acabar' },
  { id: 'material', camada: 'acabamento', icone: 'style', chave: 'fame_ferr_material', dicaChave: 'fame_ferr_material_dica', modo3d: 'material_conta_gotas', grupo: 'acabar' },
  { id: 'fita_borda', camada: 'acabamento', icone: 'trim', chave: 'fame_ferr_fita', dicaChave: 'fame_ferr_fita_dica', modo3d: 'fita_borda', grupo: 'acabar' },
  { id: 'catalogo', camada: 'acabamento', icone: 'sheet', chave: 'famc_ferr_catalogo', dicaChave: 'famc_ferr_catalogo_dica', abre: 'catalogo', grupo: 'acabar' },
  { id: 'luz', camada: 'acabamento', icone: 'sun', chave: 'famc_ferr_luz', dicaChave: 'fam_luz_dica', abre: 'luz', grupo: 'luz' },
  // Montagem: módulos aninhados, lista, "salvar como meu modelo" e entrega ao projeto.
  selecionar('montagem', 'peca'),
  { id: 'aninhar', camada: 'montagem', icone: 'component', chave: 'famc_ferr_aninhar', dicaChave: 'famc_ferr_aninhar_dica', abre: 'aninhado', grupo: 'modulos' },
  { id: 'lista', camada: 'montagem', icone: 'schedule', chave: 'famc_ferr_lista', dicaChave: 'famc_ferr_lista_dica', abre: 'pecas', grupo: 'producao' },
  { id: 'salvar_modelo', camada: 'montagem', icone: 'qsave', chave: 'famf_salvar_modelo', dicaChave: 'famf_salvar_modelo_dica', acao: 'salvar_modelo', grupo: 'entrega' },
  { id: 'arquivo', camada: 'montagem', icone: 'qopen', chave: 'famc_ferr_arquivo', dicaChave: 'famc_ferr_arquivo_dica', abre: 'arquivo', grupo: 'entrega' },
  { id: 'carregar', camada: 'montagem', icone: 'paste', chave: 'famc_ferr_carregar', dicaChave: 'famc_ferr_carregar_dica', acao: 'carregar', grupo: 'entrega' },
  { id: 'parametros', camada: 'montagem', icone: 'type', chave: 'famc_ferr_parametros', dicaChave: 'famc_ferr_parametros_dica', abre: 'parametros', avancado: true, grupo: 'tecnico' },
  { id: 'tipos', camada: 'montagem', icone: 'layers', chave: 'famc_ferr_tipos', dicaChave: 'famc_ferr_tipos_dica', abre: 'tipos', avancado: true, grupo: 'tecnico' },
  { id: 'encaixe', camada: 'montagem', icone: 'joins', chave: 'famc_ferr_encaixe', dicaChave: 'famc_ferr_encaixe_dica', abre: 'encaixe', avancado: true, grupo: 'tecnico' },
  // Tipos que não são marcenaria (0.2.9): a aba do tipo usa as formas do corpo, os materiais e a produção.
  selecionar('estofado', 'peca'),
  selecionar('cama', 'peca'),
  selecionar('assento', 'peca'),
  selecionar('mesa', 'peca'),
  selecionar('formas', 'peca'),
];

/** Ferramentas visíveis numa camada, na ordem da faixa; no Básico, sem as de Avançado. */
export function ferramentasDaCamada(camada: CamadaFamilia, nivel: NivelFamilia): FerramentaCamada[] {
  return FERRAMENTAS.filter((f) => f.camada === camada && (nivel === 'avancado' || f.avancado !== true));
}

/** Camada dona de uma ferramenta pelo id (ou `null` se o id não existe). */
export function camadaDaFerramenta(id: string): CamadaFamilia | null {
  return FERRAMENTAS.find((f) => f.id === id)?.camada ?? null;
}

/**
 * Camada que um modo 3D abre. `selecionar` vale em todas as camadas (devolve `null`: não muda a camada). Um atalho de
 * teclado (H, V, P, D) leva a faixa para a camada da ferramenta.
 */
export function camadaDoModo(modo: ModoInteracao3DFamilia): CamadaFamilia | null {
  if (modo === 'selecionar') return null;
  return FERRAMENTAS.find((f) => f.modo3d === modo)?.camada ?? null;
}

/** O modo 3D existe na faixa neste nível? (Selecionar sempre; o modo antigo de Avançado some no Básico.) */
export function modoVisivelNoNivel(modo: ModoInteracao3DFamilia, nivel: NivelFamilia): boolean {
  if (modo === 'selecionar') return true;
  const f = FERRAMENTAS.find((x) => x.modo3d === modo);
  return f !== undefined && (nivel === 'avancado' || f.avancado !== true);
}

/** O que o Selecionar seleciona ao abrir a camada: Interior pega o espaço; Fachada, a parte da frente; as outras, a peça. */
export function alvoPadraoDaCamada(camada: CamadaFamilia): AlvoSelecao3D {
  return camada === 'interior' ? 'espaco' : camada === 'fachada' ? 'fachada' : 'peca';
}

/** Ao trocar de camada, o modo ativo some se a ferramenta é de outra camada (volta a Selecionar). */
export function modoAoTrocarDeCamada(modo: ModoInteracao3DFamilia, camada: CamadaFamilia): ModoInteracao3DFamilia {
  const dona = camadaDoModo(modo);
  return dona === null || dona === camada ? modo : 'selecionar';
}

/** O botão Selecionar da camada está ligado quando o modo é Selecionar (cada camada tem um só botão Selecionar). */
export function selecionarEstaAtivo(f: FerramentaCamada, modo: ModoInteracao3DFamilia): boolean {
  return f.modo3d === 'selecionar' && modo === 'selecionar';
}

// ---------------------------------------------------------------------------------------------------------------------
// Painel de propriedades contextual

/** O que a seleção atual é: decide o conteúdo do painel. */
export type ContextoPainel = 'movel' | 'peca' | 'espaco' | 'fachada' | 'aninhado';

export interface SelecaoDoPainel {
  readonly sel: string | null;
  readonly aninhadosSel: readonly string[];
  readonly parteSel: string | null;
  readonly vaoSel: string | null;
}

/**
 * Prioridade: módulo aninhado, peça, parte da fachada, espaço; nada selecionado é o móvel inteiro. Clicar numa porta
 * seleciona a peça E a parte da frente dela: na camada Fachada vale a parte da frente (é onde se ajusta a porta); nas
 * outras, a peça. Selecionar o espaço "raiz" (o móvel inteiro como espaço) abre o painel do espaço, onde se divide o móvel todo.
 */
export function contextoDoPainel(sel: SelecaoDoPainel, camada: CamadaFamilia = CAMADA_INICIAL): ContextoPainel {
  if (sel.aninhadosSel.length > 0) return 'aninhado';
  if (sel.sel !== null) return sel.parteSel !== null && camada === 'fachada' ? 'fachada' : 'peca';
  if (sel.parteSel !== null) return 'fachada';
  if (sel.vaoSel !== null) return 'espaco';
  return 'movel';
}

/** Blocos do painel. Cada id vira um componente em `FamiliaPainelContexto.tsx`. */
export type SecaoPainel =
  | 'ferramenta_ativa'
  // móvel, camada Caixa
  | 'medidas' | 'estrutura' | 'fundo' | 'tampo' | 'rodape'
  // móvel, camada Interior
  | 'interior_dica'
  // móvel, camada Fachada
  | 'fachada_geral' | 'fachada_cortes' | 'fachada_registro'
  // móvel, camada Acabamento
  | 'acab_laterais' | 'acab_material' | 'acab_fita' | 'acab_ferragens' | 'acab_fechar'
  // móvel, camada Montagem
  | 'conferencia' | 'modulos' | 'previa'
  // móvel, aba do tipo (estofado, cama, assento, mesa, formas)
  | 'tipo_opcoes'
  // peça
  | 'peca_voltar' | 'peca_controles' | 'peca_nome' | 'peca_medidas' | 'peca_fabricacao' | 'peca_acoes'
  | 'peca_usinagens' | 'peca_arranjo' | 'peca_identidade' | 'peca_vinculo' | 'peca_formulas'
  // espaço
  | 'espaco_cabecalho' | 'espaco_dividir' | 'espaco_esvaziar' | 'espaco_divisorias' | 'espaco_conteudo' | 'espaco_portas'
  // parte da fachada
  | 'fachada_parte' | 'fachada_avisos'
  // módulo aninhado
  | 'aninhado_resumo' | 'aninhado_alinhar';

interface EntradaSecao {
  readonly id: SecaoPainel;
  /** Só aparece no nível Avançado. */
  readonly avancado?: boolean;
}

const s = (id: SecaoPainel, avancado = false): EntradaSecao => (avancado ? { id, avancado } : { id });

const MOVEL_POR_CAMADA: Readonly<Record<CamadaFamilia, readonly EntradaSecao[]>> = {
  caixa: [s('medidas'), s('estrutura'), s('fundo'), s('tampo'), s('rodape')],
  interior: [s('interior_dica')],
  fachada: [s('fachada_geral'), s('fachada_cortes', true), s('fachada_registro', true), s('fachada_avisos')],
  acabamento: [s('acab_laterais'), s('acab_material'), s('acab_fita'), s('acab_ferragens'), s('acab_fechar', true)],
  montagem: [s('conferencia'), s('modulos'), s('previa', true)],
  estofado: [s('tipo_opcoes'), s('conferencia'), s('modulos')],
  cama: [s('tipo_opcoes'), s('conferencia'), s('modulos')],
  assento: [s('tipo_opcoes'), s('conferencia'), s('modulos')],
  mesa: [s('tipo_opcoes'), s('conferencia'), s('modulos')],
  formas: [s('tipo_opcoes'), s('conferencia'), s('modulos')],
};

const POR_CONTEXTO: Readonly<Record<Exclude<ContextoPainel, 'movel'>, readonly EntradaSecao[]>> = {
  peca: [
    s('peca_voltar'), s('peca_controles'), s('peca_nome'), s('peca_medidas'), s('peca_fabricacao'), s('peca_acoes'),
    s('peca_usinagens', true), s('peca_arranjo', true), s('peca_vinculo', true), s('peca_identidade', true), s('peca_formulas', true),
  ],
  espaco: [
    s('espaco_cabecalho'), s('espaco_dividir'), s('espaco_esvaziar'), s('espaco_divisorias'), s('espaco_conteudo'),
    s('espaco_portas', true),
  ],
  fachada: [s('fachada_parte'), s('fachada_avisos')],
  aninhado: [s('aninhado_resumo'), s('aninhado_alinhar')],
};

/**
 * Blocos que o painel mostra, em ordem. O painel responde à seleção (não à lista inteira): com ferramenta ativa, as opções
 * dela vêm primeiro; sem seleção, o conteúdo é o do móvel na camada ativa. O Básico não traz fórmulas, ids, usinagens nem
 * detalhes técnicos; o Avançado traz tudo.
 */
export function secoesDoPainel(contexto: ContextoPainel, camada: CamadaFamilia, nivel: NivelFamilia, modo3d: ModoInteracao3DFamilia): SecaoPainel[] {
  const base = contexto === 'movel' ? MOVEL_POR_CAMADA[camada] : POR_CONTEXTO[contexto];
  const visiveis = base.filter((e) => nivel === 'avancado' || e.avancado !== true).map((e) => e.id);
  return modo3d === 'selecionar' ? visiveis : ['ferramenta_ativa', ...visiveis];
}

/** Resumo do que o Básico esconde: usado nos testes e na dica do interruptor. */
export function secoesSoDoAvancado(contexto: ContextoPainel, camada: CamadaFamilia): SecaoPainel[] {
  const todas = secoesDoPainel(contexto, camada, 'avancado', 'selecionar');
  const basicas = new Set(secoesDoPainel(contexto, camada, 'basico', 'selecionar'));
  return todas.filter((id) => !basicas.has(id));
}

// ---------------------------------------------------------------------------------------------------------------------
// Nível Básico/Avançado guardado no navegador (conveniência por pessoa; nada disso entra na família)

export const CHAVE_NIVEL = 'hestia.familia.nivel';

/** Lê o nível guardado; qualquer coisa fora de `basico`/`avancado` (ou falha do armazenamento) cai no Básico. */
export function lerNivelGuardado(armazenamento: Pick<Storage, 'getItem'> | null): NivelFamilia {
  try {
    const v = armazenamento?.getItem(CHAVE_NIVEL);
    return v === 'avancado' ? 'avancado' : 'basico';
  } catch {
    return 'basico';
  }
}

/** Guarda o nível; devolve `false` quando o navegador recusa (modo privado, dados bloqueados). */
export function guardarNivel(armazenamento: Pick<Storage, 'setItem'> | null, nivel: NivelFamilia): boolean {
  try {
    if (armazenamento === null) return false;
    armazenamento.setItem(CHAVE_NIVEL, nivel);
    return true;
  } catch {
    return false;
  }
}
