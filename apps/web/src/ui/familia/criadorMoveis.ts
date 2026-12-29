import {
  criarFamiliaCaixaria,
  DISCIPLINA_DA_CATEGORIA,
  FAMILIA_FORMATO,
  FAMILIA_VERSAO,
  familiaDaBiblioteca,
  modelosDePartida,
  type CategoriaFamilia,
  type Corpo,
  type Familia,
  type FormaCorpo,
  type Parametro,
  type Peca,
} from '@hestia/model';
import type { Dict } from '../../editor/i18n.ts';
import type { AbaTipoCriador } from './camadas.ts';
import { criarCopiaDeFamilia, idsAbertosNestaSessao, proximoIdDeUsuario, registrarIdAberto } from './familiaNovo.ts';

/*
 * Catálogo do fluxo de entrada do criador (0.2.9): tipos de móvel, aba de cada tipo no MESMO editor, galeria filtrada e
 * pontos de partida paramétricos. Tudo puro; a tela `FamiliaNovo.tsx` é quem abre e grava. Tipo sem modelo na biblioteca
 * abre com um corpo simples, já paramétrico e editável; os geradores completos chegam em outra frente.
 */

export type GrupoCriador = 'marcenaria' | 'estofados' | 'cama' | 'assentos' | 'mesas' | 'livre';

export type TipoCriadorId =
  | 'armario' | 'guarda_roupa' | 'cozinha' | 'estante' | 'painel'
  | 'sofa' | 'poltrona' | 'puff' | 'cama' | 'colchao' | 'travesseiro' | 'cabeceira'
  | 'cadeira' | 'banqueta' | 'banco' | 'mesa' | 'branco' | 'importado';

export interface GrupoCriadorInfo {
  id: GrupoCriador;
  rotulo: keyof Dict;
  tipos: readonly TipoCriadorId[];
}
export interface TipoCriadorInfo {
  id: TipoCriadorId;
  grupo: GrupoCriador;
  rotulo: keyof Dict;
  /** Aba principal no editor. `null` = marcenaria, com Caixa, Interior e Fachada. */
  aba: AbaTipoCriador | null;
  categoria: CategoriaFamilia;
  /** Ids de modelos da biblioteca (o primeiro é o ponto de partida padrão). */
  modelos: readonly string[];
}

/** Grupos na ordem das três colunas da tela inicial. */
export const GRUPOS: readonly GrupoCriadorInfo[] = [
  { id: 'marcenaria', rotulo: 'cr_grupo_marcenaria', tipos: ['armario', 'guarda_roupa', 'cozinha', 'estante', 'painel'] },
  { id: 'estofados', rotulo: 'cr_grupo_estofados', tipos: ['sofa', 'poltrona', 'puff'] },
  { id: 'cama', rotulo: 'cr_grupo_cama', tipos: ['cama', 'colchao', 'travesseiro', 'cabeceira'] },
  { id: 'assentos', rotulo: 'cr_grupo_assentos', tipos: ['cadeira', 'banqueta', 'banco'] },
  { id: 'mesas', rotulo: 'cr_grupo_mesas', tipos: ['mesa'] },
  { id: 'livre', rotulo: 'cr_grupo_livre', tipos: ['branco', 'importado'] },
];

/** Modelos da biblioteca por tipo (ids estáveis; nomes valem só para a galeria). */
const MODELOS_POR_TIPO: Readonly<Record<Exclude<TipoCriadorId, 'branco' | 'importado'>, readonly string[]>> = {
  // Partidas primeiro: são caixaria editável (Caixa/Interior/Fachada).
  armario: ['fam_partida_aereo', 'fam_aereo', 'fam_armario_baixo', 'fam_modulo_branco'],
  guarda_roupa: ['fam_partida_roupeiro', 'fam_guarda_roupa_conjunto', 'fam_guarda_roupa_modulo', 'fam_roupeiro_correr'],
  cozinha: ['fam_partida_balcao', 'fam_base_gavetas', 'fam_base_pia', 'fam_base_cooktop', 'fam_aereo', 'fam_torre_forno', 'fam_balcao_cava', 'fam_bancada_cuba', 'fam_ilha_gourmet', 'fam_partida_torre_forno'],
  estante: ['fam_partida_torre', 'fam_partida_nicho', 'fam_estante', 'fam_rack', 'fam_prateleira'],
  painel: ['fam_partida_painel_tv', 'fam_painel_tv', 'fam_painel_ripado_rack', 'fam_painel_ripado'],
  sofa: ['fam_gerador_sofa', 'fam_sofa', 'fam_sofa_l'],
  poltrona: ['fam_gerador_poltrona', 'fam_poltrona'],
  puff: ['fam_puff'],
  cama: ['fam_gerador_cama', 'fam_cama', 'fam_cama_bau', 'fam_beliche'],
  colchao: ['fam_gerador_colchao'],
  travesseiro: ['fam_gerador_travesseiro'],
  cabeceira: [],
  cadeira: ['fam_gerador_cadeira'],
  banqueta: ['fam_gerador_banqueta', 'fam_banqueta'],
  banco: ['fam_banco', 'fam_banco_corrido'],
  mesa: ['fam_gerador_mesa', 'fam_gerador_mesa_pedestal', 'fam_gerador_mesa_abas', 'fam_mesa', 'fam_mesa_jantar', 'fam_mesa_jantar_redonda', 'fam_mesa_jantar_oval', 'fam_mesa_centro', 'fam_mesa_lateral', 'fam_mesa_escritorio', 'fam_bancada_alta'],
};

const TIPOS: readonly TipoCriadorInfo[] = [
  { id: 'armario', grupo: 'marcenaria', rotulo: 'cr_tipo_armario', aba: null, categoria: 'marcenaria', modelos: MODELOS_POR_TIPO.armario },
  { id: 'guarda_roupa', grupo: 'marcenaria', rotulo: 'cr_tipo_guarda_roupa', aba: null, categoria: 'marcenaria', modelos: MODELOS_POR_TIPO.guarda_roupa },
  { id: 'cozinha', grupo: 'marcenaria', rotulo: 'cr_tipo_cozinha', aba: null, categoria: 'marcenaria', modelos: MODELOS_POR_TIPO.cozinha },
  { id: 'estante', grupo: 'marcenaria', rotulo: 'cr_tipo_estante', aba: null, categoria: 'marcenaria', modelos: MODELOS_POR_TIPO.estante },
  { id: 'painel', grupo: 'marcenaria', rotulo: 'cr_tipo_painel', aba: null, categoria: 'marcenaria', modelos: MODELOS_POR_TIPO.painel },
  { id: 'sofa', grupo: 'estofados', rotulo: 'cr_tipo_sofa', aba: 'estofado', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.sofa },
  { id: 'poltrona', grupo: 'estofados', rotulo: 'cr_tipo_poltrona', aba: 'estofado', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.poltrona },
  { id: 'puff', grupo: 'estofados', rotulo: 'cr_tipo_puff', aba: 'estofado', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.puff },
  { id: 'cama', grupo: 'cama', rotulo: 'cr_tipo_cama', aba: 'cama', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.cama },
  { id: 'colchao', grupo: 'cama', rotulo: 'cr_tipo_colchao', aba: 'cama', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.colchao },
  { id: 'travesseiro', grupo: 'cama', rotulo: 'cr_tipo_travesseiro', aba: 'cama', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.travesseiro },
  { id: 'cabeceira', grupo: 'cama', rotulo: 'cr_tipo_cabeceira', aba: 'cama', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.cabeceira },
  { id: 'cadeira', grupo: 'assentos', rotulo: 'cr_tipo_cadeira', aba: 'assento', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.cadeira },
  { id: 'banqueta', grupo: 'assentos', rotulo: 'cr_tipo_banqueta', aba: 'assento', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.banqueta },
  { id: 'banco', grupo: 'assentos', rotulo: 'cr_tipo_banco', aba: 'assento', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.banco },
  { id: 'mesa', grupo: 'mesas', rotulo: 'cr_tipo_mesa', aba: 'mesa', categoria: 'mobiliario', modelos: MODELOS_POR_TIPO.mesa },
  // "Em branco" abre uma caixaria vazia: valem as abas Caixa/Interior/Fachada (a caixaria já existe).
  { id: 'branco', grupo: 'livre', rotulo: 'cr_tipo_branco', aba: null, categoria: 'marcenaria', modelos: [] },
  { id: 'importado', grupo: 'livre', rotulo: 'cr_tipo_importado', aba: 'formas', categoria: 'mobiliario', modelos: [] },
];

/** Ficha do tipo (ou `undefined` para id desconhecido). */
export function tipoCriador(id: string | null | undefined): TipoCriadorInfo | undefined {
  return id == null ? undefined : TIPOS.find((t) => t.id === id);
}

/** Todos os tipos, na ordem dos grupos. */
export function tiposCriador(): readonly TipoCriadorInfo[] {
  return TIPOS;
}

/** Tipos de um grupo. */
export function tiposDoGrupo(grupo: GrupoCriador): TipoCriadorInfo[] {
  return TIPOS.filter((t) => t.grupo === grupo);
}

/** Aba principal que o tipo abre (null = as três camadas de marcenaria). */
export function abaPrincipalDoTipo(id: string | null | undefined): AbaTipoCriador | null {
  return tipoCriador(id)?.aba ?? null;
}

/** Primeiro modelo da biblioteca para o tipo (o ponto de partida padrão), ou `undefined`. */
export function familiaBaseParaTipo(id: string): Familia | undefined {
  const info = tipoCriador(id);
  if (info === undefined) return undefined;
  for (const modeloId of info.modelos) {
    const daBiblioteca = familiaDaBiblioteca(modeloId);
    if (daBiblioteca !== undefined) return daBiblioteca;
    const dePartida = modelosDePartida().find((f) => f.id === modeloId);
    if (dePartida !== undefined) return dePartida;
  }
  return undefined;
}

/** Modelos da galeria que pertencem ao tipo: pelo campo `criadorTipo` ou pelo id de modelo do catálogo. */
export function modelosDoTipo(id: string, familias: readonly Familia[]): Familia[] {
  const info = tipoCriador(id);
  if (info === undefined) return [];
  const ids = new Set(info.modelos);
  return familias.filter((f) => f.criadorTipo === id || ids.has(f.id));
}

/** Tipo de uma família: o campo explícito vence; depois, o id de modelo da biblioteca; senão, nenhum. */
export function inferirTipo(familia: Familia): TipoCriadorId | null {
  const explicito = tipoCriador(familia.criadorTipo);
  if (explicito !== undefined) return explicito.id;
  for (const tipo of TIPOS) {
    if (tipo.modelos.includes(familia.id)) return tipo.id;
  }
  return null;
}

/** Categorias que a galeria do criador mostra (móveis e marcenaria; instalações ficam fora). */
export const CATEGORIAS_DE_MOVEIS: readonly CategoriaFamilia[] = ['marcenaria', 'mobiliario', 'decoracao'];

/** Famílias de móvel da lista (para a galeria sem filtro de tipo). */
export function familiasDeMoveis(familias: readonly Familia[]): Familia[] {
  return familias.filter((f) => CATEGORIAS_DE_MOVEIS.includes(f.categoria));
}

// ───────────────────────── ponto de partida ─────────────────────────

const NOMES_PADRAO: Readonly<Record<TipoCriadorId, string>> = {
  armario: 'Armário',
  guarda_roupa: 'Guarda-roupa',
  cozinha: 'Cozinha',
  estante: 'Estante',
  painel: 'Painel',
  sofa: 'Sofá',
  poltrona: 'Poltrona',
  puff: 'Puff',
  cama: 'Cama',
  colchao: 'Colchão',
  travesseiro: 'Travesseiro',
  cabeceira: 'Cabeceira',
  cadeira: 'Cadeira',
  banqueta: 'Banqueta',
  banco: 'Banco',
  mesa: 'Mesa',
  branco: 'Caixa vazia',
  importado: 'Modelo importado',
};

function novoId(): string {
  const id = proximoIdDeUsuario(idsAbertosNestaSessao());
  registrarIdAberto(id);
  return id;
}

function comprimento(id: string, nome: string, padrao: number, min: number, max: number): Parametro {
  return { id, nome, tipo: 'comprimento', escopo: 'instancia', padrao, min, max, passo: 10, grupo: 'Dimensões' };
}

function medidas(L: number, A: number, P: number): Parametro[] {
  return [
    comprimento('L', 'Largura', L, 100, 6000),
    comprimento('A', 'Altura', A, 50, 3000),
    comprimento('P', 'Profundidade', P, 50, 3000),
  ];
}

function caixa(
  id: string,
  nome: string,
  origem: [string, string, string],
  largura: string,
  profundidade: string,
  altura: string,
  arredondar?: string,
  extra: { material?: string; quando?: string } = {},
): Corpo {
  return {
    id,
    nome,
    papel: 'corpo',
    quadro: { origem },
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura, altura: profundidade, ...(arredondar === undefined ? {} : { raioCanto: arredondar }) },
      comprimento: altura,
      ...(arredondar === undefined ? {} : { arredondarArestas: arredondar }),
    },
    ...extra,
  };
}

/** Corpos do ponto de partida simples de cada tipo (paramétricos em L, A e P). */
function corposDoTipo(id: TipoCriadorId): Corpo[] {
  switch (id) {
    case 'sofa':
    case 'poltrona':
      return [
        caixa('base', 'Base', ['0', '0', '60'], 'L', 'P', '240'),
        caixa('assento', 'Assento', ['160', '0', '300'], 'L - 320', 'P - 200', '120'),
        caixa('encosto', 'Encosto', ['0', 'P - 200', '300'], 'L', '200', 'A - 300'),
        caixa('bracoE', 'Braço esquerdo', ['0', '0', '300'], '160', 'P', 'A - 300'),
        caixa('bracoD', 'Braço direito', ['L - 160', '0', '300'], '160', 'P', 'A - 300'),
      ];
    case 'puff':
      return [caixa('corpo', 'Puff', ['0', '0', '0'], 'L', 'P', 'A', '40')];
    case 'cama':
      return [
        caixa('base', 'Base', ['0', '0', '80'], 'L', 'P', '220'),
        caixa('colchao', 'Colchão', ['20', '20', '300'], 'L - 40', 'P - 40', '200', '30'),
        caixa('cabeceira', 'Cabeceira', ['0', 'P - 60', '0'], 'L', '60', 'A'),
      ];
    case 'colchao':
      return [caixa('corpo', 'Colchão', ['0', '0', '0'], 'L', 'P', 'A', '50')];
    case 'travesseiro':
      return [caixa('corpo', 'Travesseiro', ['0', '0', '0'], 'L', 'P', 'A', '40')];
    case 'cabeceira':
      return [caixa('corpo', 'Cabeceira', ['0', '0', '0'], 'L', 'P', 'A', '20')];
    case 'cadeira':
      return [
        caixa('assento', 'Assento', ['0', '0', 'A - 450'], 'L', 'P', '50'),
        caixa('encosto', 'Encosto', ['0', 'P - 50', 'A - 450'], 'L', '50', '450'),
        caixa('pe1', 'Pé dianteiro esquerdo', ['40', '40', '0'], '50', '50', 'A - 450'),
        caixa('pe2', 'Pé dianteiro direito', ['L - 90', '40', '0'], '50', '50', 'A - 450'),
        caixa('pe3', 'Pé traseiro esquerdo', ['40', 'P - 90', '0'], '50', '50', 'A - 450'),
        caixa('pe4', 'Pé traseiro direito', ['L - 90', 'P - 90', '0'], '50', '50', 'A - 450'),
      ];
    case 'banqueta':
    case 'banco':
      return [
        caixa('assento', 'Assento', ['0', '0', 'A - 50'], 'L', 'P', '50'),
        caixa('pe1', 'Pé esquerdo dianteiro', ['40', '40', '0'], '50', '50', 'A - 50'),
        caixa('pe2', 'Pé direito dianteiro', ['L - 90', '40', '0'], '50', '50', 'A - 50'),
        caixa('pe3', 'Pé esquerdo traseiro', ['40', 'P - 90', '0'], '50', '50', 'A - 50'),
        caixa('pe4', 'Pé direito traseiro', ['L - 90', 'P - 90', '0'], '50', '50', 'A - 50'),
      ];
    case 'mesa':
      return [
        caixa('tampo', 'Tampo', ['0', '0', 'A - 40'], 'L', 'P', '40'),
        caixa('pe1', 'Pé dianteiro esquerdo', ['40', '40', '0'], '70', '70', 'A - 40'),
        caixa('pe2', 'Pé dianteiro direito', ['L - 110', '40', '0'], '70', '70', 'A - 40'),
        caixa('pe3', 'Pé traseiro esquerdo', ['40', 'P - 110', '0'], '70', '70', 'A - 40'),
        caixa('pe4', 'Pé traseiro direito', ['L - 110', 'P - 110', '0'], '70', '70', 'A - 40'),
      ];
    default:
      return [];
  }
}

const MEDIDAS_PADRAO: Readonly<Record<Exclude<TipoCriadorId, 'armario' | 'guarda_roupa' | 'cozinha' | 'estante' | 'painel' | 'branco' | 'importado'>, readonly [number, number, number]>> = {
  sofa: [2000, 850, 900],
  poltrona: [800, 850, 850],
  puff: [800, 420, 800],
  cama: [1580, 1000, 1980],
  colchao: [1380, 250, 1880],
  travesseiro: [500, 120, 300],
  cabeceira: [1580, 1000, 60],
  cadeira: [450, 900, 500],
  banqueta: [350, 750, 350],
  banco: [1200, 450, 350],
  mesa: [1400, 750, 800],
};

/** Família simples, paramétrica em L, A e P, com um corpo por parte do móvel. */
function familiaSimples(id: TipoCriadorId, nome: string): Familia {
  const info = tipoCriador(id);
  if (info === undefined) throw new Error(`tipo de criador desconhecido: ${id}`);
  const categoria = info.categoria;
  const [L, A, P] = MEDIDAS_PADRAO[id as keyof typeof MEDIDAS_PADRAO] ?? [1000, 800, 600];
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id: novoId(),
    nome,
    categoria,
    disciplina: DISCIPLINA_DA_CATEGORIA[categoria],
    descricao: nome,
    unidade: 'mm',
    hospedagem: 'nivel',
    origem: 'canto',
    parametros: medidas(L, A, P),
    planos: [],
    pecas: [],
    aninhados: [],
    ferragens: [],
    corpos: corposDoTipo(id),
    tipos: [{ id: 'padrao', nome: 'Padrão', valores: {} }],
    tipoPadrao: 'padrao',
    criadorTipo: id,
  };
}

const CABECEIRA_MATERIAIS: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_linho', 'Tecido (linho)'], ['comp_tecido_chenille', 'Tecido (chenille)'], ['comp_tecido_couro', 'Couro'],
  ['comp_carvalho', 'Madeira clara'], ['comp_nogueira', 'Madeira escura'], ['comp_grafite', 'Preto'],
];

/** Cabeceira paramétrica: quatro modelos (estofada, madeira, painel, capitonê), material e peças reais na lista de corte. */
function familiaCabeceira(nome: string): Familia {
  const [L, A, P] = MEDIDAS_PADRAO.cabeceira;
  const peca = (id: string, nomePeca: string, modelo: string): Peca => ({
    id, nome: nomePeca, papel: 'painel', eixo: 'y', origem: ['0', '0', '0'], tamanho: ['L', 'A'], espessura: 'P',
    material: 'acab', veio: 'livre', quando: `modelo == "${modelo}"`,
  });
  const corpo = (id: string, nomeCorpo: string, modelo: string, raio: string): Corpo =>
    caixa(id, nomeCorpo, ['0', '0', '0'], 'L', 'P', 'A', raio, { material: 'acab', quando: `modelo == "${modelo}"` });
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id: novoId(),
    nome,
    categoria: 'mobiliario',
    disciplina: DISCIPLINA_DA_CATEGORIA.mobiliario,
    descricao: 'Cabeceira paramétrica de largura e altura livres, com modelos estofada, madeira, painel e capitonê, material escolhível e peça real na lista de corte.',
    unidade: 'mm',
    hospedagem: 'nivel',
    origem: 'canto',
    parametros: [
      ...medidas(L, A, P),
      { id: 'modelo', nome: 'Modelo', tipo: 'texto', escopo: 'tipo', padrao: 'estofada', grupo: 'Modelo' },
      {
        id: 'acab', nome: 'Material', tipo: 'enum', escopo: 'instancia', padrao: 'comp_tecido_linho', grupo: 'Acabamento',
        opcoes: CABECEIRA_MATERIAIS.map(([valor, rotulo]) => ({ valor, rotulo })),
      },
    ],
    planos: [],
    pecas: [
      peca('cabEstofada', 'Cabeceira estofada', 'estofada'),
      peca('cabMadeira', 'Cabeceira de madeira', 'madeira'),
      peca('cabPainel', 'Painel da cabeceira', 'painel'),
      peca('cabCapitone', 'Cabeceira capitonê', 'capitone'),
    ],
    aninhados: [],
    ferragens: [],
    corpos: [
      corpo('corpoEstofada', 'Cabeceira estofada', 'estofada', '20'),
      corpo('corpoMadeira', 'Cabeceira de madeira', 'madeira', '8'),
      corpo('corpoPainel', 'Painel da cabeceira', 'painel', '4'),
      corpo('corpoCapitone', 'Cabeceira capitonê', 'capitone', '12'),
    ],
    tipos: [
      { id: 'estofada', nome: 'Estofada', valores: { modelo: 'estofada', acab: 'comp_tecido_linho' } },
      { id: 'madeira', nome: 'Madeira', valores: { modelo: 'madeira', acab: 'comp_carvalho' } },
      { id: 'painel', nome: 'Painel', valores: { modelo: 'painel', acab: 'comp_tecido_chenille' } },
      { id: 'capitone', nome: 'Capitonê', valores: { modelo: 'capitone', acab: 'comp_tecido_linho' } },
    ],
    tipoPadrao: 'estofada',
    criadorTipo: 'cabeceira',
  };
}

/**
 * Cria o modelo padrão do tipo. Se a biblioteca tem um modelo do tipo, usa uma cópia dele (com as mesmas peças,
 * parâmetros e tipos); senão, monta um corpo simples paramétrico. Um clique no tipo abre o MESMO editor.
 */
export function pontoDePartida(id: string, opcoes: { nome?: string; existentes?: readonly string[] } = {}): Familia {
  const info = tipoCriador(id);
  if (info === undefined) throw new Error(`tipo de criador desconhecido: ${id}`);
  const nome = opcoes.nome ?? NOMES_PADRAO[info.id];
  if (info.id === 'branco') {
    const familia = criarFamiliaCaixaria({ nome, id: novoId() });
    familia.criadorTipo = 'branco';
    return familia;
  }
  if (info.id === 'cabeceira') return familiaCabeceira(nome);
  const base = familiaBaseParaTipo(info.id);
  if (base !== undefined) {
    const copia = criarCopiaDeFamilia(base);
    copia.nome = nome;
    copia.criadorTipo = info.id;
    return copia;
  }
  return familiaSimples(info.id, nome);
}

/** Copia a família para abrir no editor com o tipo escolhido (galeria filtrada). */
export function copiaParaTipo(familia: Familia, id: TipoCriadorId | null): Familia {
  const copia = criarCopiaDeFamilia(familia);
  if (id !== null) copia.criadorTipo = id;
  return copia;
}

/** Id novo para uma variação salva na biblioteca do usuário (`fam_variacao_<n>`). */
export function proximoIdDeVariacao(existentes: readonly string[]): string {
  const usados = new Set(existentes);
  let n = 1;
  while (usados.has(`fam_variacao_${n}`)) n += 1;
  return `fam_variacao_${n}`;
}

/** Cópia do móvel como variação: id novo, nome com sufixo e o mesmo tipo. */
export function criarVariacao(familia: Familia, existentes: readonly string[]): Familia {
  const copia = structuredClone(familia);
  copia.id = proximoIdDeVariacao(existentes);
  copia.nome = `${familia.nome} (variação)`;
  return copia;
}

/** Família a partir de um modelo 3D importado (GLB/glTF/OBJ/SKP): um corpo `malha` paramétrico em L, A e P. */
export function familiaDeMalhaImportada(forma: Extract<FormaCorpo, { tipo: 'malha' }>, nome: string, existentes: readonly string[] = []): Familia {
  const num = (v: string, padrao: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : padrao;
  };
  const L = Math.max(1, Math.round(num(forma.largura, 1000)));
  const A = Math.max(1, Math.round(num(forma.altura, 800)));
  const P = Math.max(1, Math.round(num(forma.profundidade, 600)));
  const id = proximoIdDeUsuario([...idsAbertosNestaSessao(), ...existentes]);
  registrarIdAberto(id);
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id,
    nome,
    categoria: 'mobiliario',
    disciplina: DISCIPLINA_DA_CATEGORIA.mobiliario,
    descricao: nome,
    unidade: 'mm',
    hospedagem: 'nivel',
    origem: 'canto',
    parametros: medidas(L, A, P),
    planos: [],
    pecas: [],
    aninhados: [],
    ferragens: [],
    corpos: [{
      id: 'malha',
      nome: 'Modelo importado',
      papel: 'corpo',
      quadro: { origem: ['0', '0', '0'] },
      forma: { ...forma, largura: 'L', profundidade: 'P', altura: 'A' },
    }],
    tipos: [{ id: 'padrao', nome: 'Padrão', valores: {} }],
    tipoPadrao: 'padrao',
    criadorTipo: 'importado',
  };
}
