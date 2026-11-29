import type { CategoriaFamilia, Familia } from '@hestia/model';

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
  { id: 'decoracao', rotulo: 'Decoração' },
  { id: 'loucas', rotulo: 'Louças e metais' },
  { id: 'equipamento', rotulo: 'Equipamentos' },
  { id: 'generico', rotulo: 'Genéricos' },
  { id: 'iluminacao', rotulo: 'Iluminação' },
  { id: 'meus', rotulo: 'Meus modelos' },
];

/** Minúsculas e sem acento, para busca por nome ou descrição. */
export function normalizarTexto(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Filtra por categoria (ou todas/meus) e por busca em nome e descrição, sem acento e sem diferenciar maiúscula. */
export function filtrarFamilias(lista: readonly Familia[], categoria: CategoriaGaleria, busca: string): Familia[] {
  const termo = normalizarTexto(busca);
  return lista.filter((f) => {
    if (categoria !== 'todas' && categoria !== 'meus' && categoria !== 'partida' && f.categoria !== categoria) return false;
    if (termo === '') return true;
    return normalizarTexto(f.nome).includes(termo) || normalizarTexto(f.descricao ?? '').includes(termo);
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

/** Cópia para o editor: modelo de partida (com caixaria) abre no 3D e sem peça selecionada, pronto para dividir espaços. */
export function ehModeloDeCaixaria(f: Familia): boolean {
  return f.caixaria !== undefined;
}
