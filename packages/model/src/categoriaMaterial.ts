/**
 * Categoria de material inferida (W48/W50). O contrato do render não leva a classe do material: a categoria vem do
 * `Material.category` quando ele existe (blocos importados e acabamentos da biblioteca) e, na falta dele, do id/nome
 * com a mesma lista usada no relatório `docs/render/W48-auditoria-materiais.md`.
 *
 * Fonte única: a auditoria (`apps/web/src/render/integracao/auditoriaMateriais.ts`) reaproveita esta função e o
 * mapeamento do render (`materialUnico.ts`, `sceneExport.ts`) usa a mesma definição de "categoria metal" (W50).
 */

/** Categoria inferida do material (não é persistida pelo contrato de cena). */
export type CategoriaMaterial =
  | 'vidro'
  | 'metal'
  | 'tecido'
  | 'madeira'
  | 'pedra'
  | 'concreto'
  | 'ceramicaPolida'
  | 'ceramica'
  | 'tecido'
  | 'tinta'
  | 'outro';

/** Dados mínimos para inferir a categoria: id e nome sempre existem; `category` é o campo opcional do modelo. */
export interface FonteCategoria {
  id: string;
  name: string;
  category?: string;
}

/** Regras de categoria, na ordem: vidro antes de metal (espelho é metal, não vidro) e polido antes de cerâmica. */
const REGRAS_DE_CATEGORIA: ReadonlyArray<readonly [CategoriaMaterial, RegExp]> = [
  ['vidro', /vidro|\bglass\b/],
  ['metal', /(^|[^a-z])aco([^a-z]|$)|aluminio|metal|inox|espelho|perfil|bronze|cobre/],
  // W55: tecido/veludo têm sheen; a regra vem antes de madeira/pedra (nomes compostos de estofado).
  // Fronteiras de palavra: `linho` não pode casar dentro de "tijolinho" (tijolo é cerâmica, não tecido).
  ['tecido', /\b(?:tecido|veludo|linho|algodao|cortina|estofad\w*|fabric|textile|suede|leather|couro)\b/],
  ['madeira', /madeira|carvalho|freijo|nogueira|cumaru|wood/],
  ['pedra', /marmore|granito|pedra|stone/],
  ['concreto', /concreto|concrete/],
  ['ceramicaPolida', /porcelanato|quartzo|calacatta|polido|polida/],
  ['ceramica', /ceramic|ceramica|tijolo|tijolinho|bloco/],
  // W56: tecido/estofado entra na auditoria de mapas; o contrato não tem slot de tecido, só a rugosidade escalar.
  ['tecido', /tecido|estofad|fabric|linho|algod/],
  ['tinta', /(^|[^a-z])laca([^a-z]|$)|tinta|paint/],
];

/** Minúsculas e sem acento, para casar ids (`mat_aco`) e nomes localizados (`Aço`) com a mesma regra. */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Categoria de um texto já normalizado. */
function categoriaDoTexto(texto: string): CategoriaMaterial {
  for (const [categoria, regra] of REGRAS_DE_CATEGORIA) if (regra.test(texto)) return categoria;
  return 'outro';
}

/**
 * Categoria do material. `category` explícita vence (é dado do modelo); quando ela não casa com nenhuma regra
 * (ex.: `other` dos blocos), cai no id + nome — comportamento anterior à W50.
 */
export function categoriaDeMaterial(m: FonteCategoria): CategoriaMaterial {
  const explicita = typeof m.category === 'string' ? m.category.trim() : '';
  if (explicita !== '') {
    const daCategoria = categoriaDoTexto(normalizar(explicita));
    if (daCategoria !== 'outro') return daCategoria;
  }
  return categoriaDoTexto(normalizar(`${m.id} ${m.name}`));
}

/** `true` para material da categoria metal (o render o desenha com `metalness` 1 na falta de aparência explícita). */
export function ehMaterialMetal(m: FonteCategoria): boolean {
  return categoriaDeMaterial(m) === 'metal';
}

/**
 * `true` para metal escovado (W55): categoria metal e nome/id com `escovado`/`brushed`. É o caso do
 * inox escovado, que ganha anisotropia no render; metal polido/especular continua isotrópico.
 */
export function ehMetalEscovado(m: FonteCategoria): boolean {
  return ehMaterialMetal(m) && /escovad|brushed|satinad/.test(normalizar(`${m.id} ${m.name} ${m.category ?? ''}`));
}
