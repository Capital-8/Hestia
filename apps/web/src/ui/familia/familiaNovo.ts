import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, DISCIPLINA_DA_CATEGORIA, GERADORES_CORTINA, GERADORES_MOVEIS, ROTULO_CATEGORIA, temOpcoesDeMovel, type CategoriaFamilia, type Familia } from '@hestia/model';

/*
 * Apoio puro do diálogo "Novo módulo": filtro da galeria, ids das cópias do usuário e o registro dos ids já abertos
 * nesta sessão. Nada aqui toca o DOM: o contador vive no módulo e os testes podem reiniciá-lo.
 */

export type CategoriaGaleria = 'todas' | CategoriaFamilia | 'meus' | 'partida';

export interface OpcaoCategoria {
  id: CategoriaGaleria;
  rotulo: string;
}

/** Categorias da árvore, na ordem em que aparecem (a "Todas" fica no topo e é montada à parte). */
export const CATEGORIAS: readonly OpcaoCategoria[] = [
  { id: 'partida', rotulo: 'Modelos de partida' },
  { id: 'marcenaria', rotulo: 'Marcenaria' },
  { id: 'mobiliario', rotulo: 'Mobiliário' },
  { id: 'loucas', rotulo: 'Louças e metais' },
  { id: 'equipamento', rotulo: 'Equipamentos' },
  { id: 'generico', rotulo: 'Genéricos' },
  { id: 'decoracao', rotulo: ROTULO_CATEGORIA.decoracao },
  // ADR 0061: categorias novas, agrupadas por disciplina (hidrossanitário, elétrico, HVAC, estrutura).
  { id: 'tubulacao', rotulo: ROTULO_CATEGORIA.tubulacao },
  { id: 'conexao_tubo', rotulo: ROTULO_CATEGORIA.conexao_tubo },
  { id: 'terminal_hidraulico', rotulo: ROTULO_CATEGORIA.terminal_hidraulico },
  { id: 'reservatorio', rotulo: ROTULO_CATEGORIA.reservatorio },
  { id: 'eletroduto', rotulo: ROTULO_CATEGORIA.eletroduto },
  { id: 'dispositivo_eletrico', rotulo: ROTULO_CATEGORIA.dispositivo_eletrico },
  { id: 'luminaria', rotulo: ROTULO_CATEGORIA.luminaria },
  { id: 'duto', rotulo: ROTULO_CATEGORIA.duto },
  { id: 'terminal_ar', rotulo: ROTULO_CATEGORIA.terminal_ar },
  { id: 'perfil_estrutural', rotulo: ROTULO_CATEGORIA.perfil_estrutural },
  { id: 'chapa_estrutural', rotulo: ROTULO_CATEGORIA.chapa_estrutural },
  { id: 'meus', rotulo: 'Meus modelos' },
];

/** Disciplinas da galeria, na ordem em que aparecem em DISCIPLINA_DA_CATEGORIA. */
export const DISCIPLINAS_GALERIA: readonly string[] = [...new Set(Object.values(DISCIPLINA_DA_CATEGORIA))];

/** Filtro de disciplina da galeria: "todas" ou uma das disciplinas de `DISCIPLINAS_GALERIA`. */
export type DisciplinaGaleria = 'todas' | string;

/** Disciplina de uma família: a dela, ou a padrão da categoria quando ela não tem (`arquitetura` nos móveis antigos). */
export function disciplinaDaFamilia(f: Familia): string {
  return f.disciplina ?? DISCIPLINA_DA_CATEGORIA[f.categoria];
}

/** Ordena por disciplina (ordem de `DISCIPLINAS_GALERIA`); a ordem interna de cada disciplina é mantida. */
export function agruparPorDisciplina(familias: readonly Familia[]): Familia[] {
  const posicao = (f: Familia): number => DISCIPLINAS_GALERIA.indexOf(disciplinaDaFamilia(f));
  return [...familias].sort((a, b) => posicao(a) - posicao(b));
}

/** Galeria da biblioteca: os móveis (ordem de sempre), os geradores paramétricos e as famílias MEP por disciplina. */
export const FAMILIAS_GALERIA: readonly Familia[] = [...BIBLIOTECA_BASE, ...GERADORES_MOVEIS, ...GERADORES_CORTINA, ...agruparPorDisciplina(BIBLIOTECA_MEP)];

/** Minúsculas e sem acento, para busca por nome ou descrição. */
export function normalizarTexto(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Termos da busca: sem acento, minúsculos, separados por espaço. Vazio quando a busca não tem nenhuma palavra. */
export function termosDeBusca(busca: string): string[] {
  return normalizarTexto(busca).split(/\s+/).filter((t) => t !== '');
}

/** Índice de busca: nome e descrição da família já normalizados, guardados por objeto (a galeria é fixa, então vale a pena). */
const indiceBusca = new WeakMap<Familia, string>();
function textoDeBusca(f: Familia): string {
  let texto = indiceBusca.get(f);
  if (texto === undefined) {
    texto = normalizarTexto(`${f.nome} ${f.descricao ?? ''}`);
    indiceBusca.set(f, texto);
  }
  return texto;
}

/** Monta o índice de busca das famílias de uma vez (ex.: em segundo plano ao abrir a biblioteca). */
export function prepararIndiceBusca(lista: readonly Familia[]): void {
  for (const f of lista) textoDeBusca(f);
}

/**
 * Filtra por categoria (ou todas/meus), por disciplina (ou todas) e por busca em nome e descrição. A busca é por palavras:
 * cada palavra digitada precisa aparecer em algum lugar do nome ou da descrição, em qualquer ordem, sem acento e sem
 * diferenciar maiúscula ("caixa inspe" e "inspecao caixa" acham "Caixa de inspeção").
 */
export function filtrarFamilias(lista: readonly Familia[], categoria: CategoriaGaleria, busca: string, disciplina: DisciplinaGaleria = 'todas'): Familia[] {
  const termos = termosDeBusca(busca);
  return lista.filter((f) => {
    if (categoria !== 'todas' && categoria !== 'meus' && categoria !== 'partida' && f.categoria !== categoria) return false;
    if (disciplina !== 'todas' && disciplinaDaFamilia(f) !== disciplina) return false;
    if (termos.length === 0) return true;
    const texto = textoDeBusca(f);
    return termos.every((t) => texto.includes(t));
  });
}

/** Primeiro `fam_usuario_<n>` livre (n começa em 1) entre os ids já usados. */
export function proximoIdDeUsuario(existentes: readonly string[]): string {
  const usados = new Set(existentes);
  let n = 1;
  while (usados.has(`fam_usuario_${n}`)) n += 1;
  return `fam_usuario_${n}`;
}

/** Primeiro `fam_caixaria_<n>` livre (n começa em 1) entre os ids já usados. */
export function proximoIdDeCaixaria(existentes: readonly string[]): string {
  const usados = new Set(existentes);
  let n = 1;
  while (usados.has(`fam_caixaria_${n}`)) n += 1;
  return `fam_caixaria_${n}`;
}

const idsAbertos = new Set<string>();

/** Marca um id como usado nesta sessão (cópia criada ou família aberta de arquivo). */
export function registrarIdAberto(id: string): void {
  idsAbertos.add(id);
}

/** Ids que o usuário já abriu nesta sessão. */
export function idsAbertosNestaSessao(): string[] {
  return [...idsAbertos];
}

/** Reinicia o registro da sessão (teste). */
export function reiniciarIdsAbertos(): void {
  idsAbertos.clear();
}

/** Cópia profunda da família com id novo (`fam_usuario_<n>`) e nome terminado em " (nova)". */
export function criarCopiaDeFamilia(familia: Familia): Familia {
  const id = proximoIdDeUsuario(idsAbertosNestaSessao());
  idsAbertos.add(id);
  const copia = structuredClone(familia);
  copia.id = id;
  copia.nome = `${familia.nome} (nova)`;
  return copia;
}

/** Famílias da galeria para a categoria: os modelos de partida (caixaria editável) vêm antes da biblioteca base. */
export function fonteDaGaleria(categoria: CategoriaGaleria, base: readonly Familia[], partidas: readonly Familia[], meus: readonly Familia[]): readonly Familia[] {
  if (categoria === 'meus') return meus;
  if (categoria === 'partida') return partidas;
  return [...partidas, ...base];
}

/** Cópia para o editor: modelo de partida (com caixaria) abre no 3D, sem espaço nem peça selecionada. */
export function ehModeloDeCaixaria(f: Familia): boolean {
  return f.caixaria !== undefined;
}

/** Como a família abre no editor: espaço selecionado (caixaria), sem peça (gerador) ou a primeira peça selecionada. */
export interface AberturaNoEditor {
  /** A família tem caixaria (modelo modulado ou "Em branco") e abre com as medidas do móvel visíveis. */
  caixaria: boolean;
  /** Espaço selecionado ao abrir; `null` deixa o painel no móvel inteiro (medidas na camada Caixa). */
  vaoSel: string | null;
  /** Peça selecionada ao abrir; `null` quando o painel deve mostrar o móvel inteiro ou as Opções do móvel. */
  peca: string | null;
}

/**
 * Estado de seleção com que o editor abre a família: caixaria abre sem espaço selecionado (o painel mostra as medidas do
 * móvel na camada Caixa), gerador de móvel abre sem peça (painel das Opções do móvel) e o resto seleciona a primeira peça.
 */
export function aberturaNoEditor(familia: Familia): AberturaNoEditor {
  if (ehModeloDeCaixaria(familia)) {
    return { caixaria: true, vaoSel: null, peca: null };
  }
  return { caixaria: false, vaoSel: null, peca: temOpcoesDeMovel(familia) ? null : (familia.pecas[0]?.id ?? null) };
}

export type EscolhaDescarte = 'salvar' | 'descartar' | 'cancelar';

/**
 * Ao pedir para abrir outro móvel: sem edições não salvas executa `acao` na hora e devolve `null`; com edições devolve
 * a ação adiada, para a tela perguntar (Salvar / Descartar / Cancelar) antes de rodá-la.
 */
export function adiarSeHouverEdicoes(sujo: boolean, acao: () => void): (() => void) | null {
  if (!sujo) {
    acao();
    return null;
  }
  return acao;
}

/** Aplica a escolha do aviso de edições não salvas: Salvar guarda e abre; Descartar abre; Cancelar não faz nada. */
export function executarEscolhaDescarte(
  escolha: EscolhaDescarte,
  aoSalvar: () => void,
  aoDescartar: () => void,
  aoCancelar: () => void,
): void {
  if (escolha === 'cancelar') {
    aoCancelar();
    return;
  }
  if (escolha === 'salvar') aoSalvar();
  aoDescartar();
}
