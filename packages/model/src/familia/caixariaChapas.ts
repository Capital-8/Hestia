import { categoriaDeMaterial, type CategoriaMaterial } from '../categoriaMaterial.ts';
import { definicaoMaterialUnico } from '../catalogoMateriaisUnico.ts';
import { CATALOGO_PADRAO } from './catalogo.ts';
import type { Familia, PapelPeca, Peca } from './tipos.ts';

/*
 * CHAPA de produção das portas, frentes de gaveta, fundos e tampos da caixaria. Essas peças usam um material de aparência
 * (`mat_porta`, `mat_fundo`, `mat_tampo`), que não é chapa: sem `chapa` própria elas ficavam fora do plano de chapas e do
 * custo. Só dados: nada é medido aqui. A escolha vem da espessura escrita na peça, nunca da cor.
 */

/** Papéis cuja peça usa material de aparência; as demais peças da caixaria usam `corpo`, que já é a chapa. */
const PAPEIS_COM_CHAPA_PROPRIA: ReadonlySet<PapelPeca> = new Set<PapelPeca>(['porta', 'frente_gaveta', 'fundo', 'tampo']);

/** Categorias de material que não saem de chapa de marcenaria. */
const CATEGORIAS_SEM_CHAPA: ReadonlySet<CategoriaMaterial> = new Set<CategoriaMaterial>([
  'vidro', 'metal', 'pedra', 'concreto', 'ceramica', 'ceramicaPolida', 'tecido',
]);

/**
 * `false` para vidro, espelho, pedra, cerâmica, metal e tecido. Confere o id pedido e o registro do catálogo único (o
 * apelido pode dizer o que o registro não diz: `mat_porcelanato` aponta para uma laca). Id desconhecido conta como chapa.
 */
export function materialSaiDeChapa(id: string): boolean {
  if (CATEGORIAS_SEM_CHAPA.has(categoriaDeMaterial({ id, name: '' }))) return false;
  const d = definicaoMaterialUnico(id);
  if (d === undefined) return true;
  return !CATEGORIAS_SEM_CHAPA.has(
    categoriaDeMaterial({ id: d.id, name: d.nomes.pt, ...(d.categoria !== undefined ? { category: d.categoria } : {}) }),
  );
}

/**
 * Chapa que casa com a espessura escrita na peça: `esp` é a chapa do corpo (parâmetro `corpo`); número é o MDF do catálogo
 * padrão com essa espessura. Sem chapa dessa espessura (ou com fórmula), `undefined`.
 */
export function chapaDaEspessura(espessura: string): string | undefined {
  const texto = espessura.trim();
  if (texto === 'esp') return 'corpo';
  if (texto === '') return undefined;
  const mm = Number(texto);
  return CATALOGO_PADRAO.chapas.find((c) => c.material === 'MDF' && c.espessura === mm)?.id;
}

/** Materiais que a aparência da peça pode ter: o id dela ou, quando é um parâmetro, o padrão e o valor de cada tipo. */
function materiaisPossiveis(p: Peca, f: Pick<Familia, 'parametros' | 'tipos'>): string[] {
  const id = p.aparencia ?? p.material;
  if (id === undefined) return [];
  const parametro = f.parametros.find((x) => x.id === id);
  if (parametro === undefined) return [id];
  return [parametro.padrao, ...(f.tipos ?? []).map((t) => t.valores?.[id])].filter((v): v is string => typeof v === 'string');
}

/**
 * Dá a chapa de produção às portas, frentes de gaveta, fundos e tampos já compilados (com acabamentos e ajustes). A chapa
 * escolhida à mão (`acabamentos[id].chapa`) vence sempre. Peça de vidro, pedra ou metal, no padrão ou em algum tipo da
 * família, fica sem chapa. Determinístico; não altera a entrada.
 */
export function comChapaDeProducao(pecas: readonly Peca[], f: Pick<Familia, 'parametros' | 'tipos' | 'caixaria'>): Peca[] {
  return pecas.map((p) => {
    if (!PAPEIS_COM_CHAPA_PROPRIA.has(p.papel) || p.vazio === true) return p;
    if ((f.caixaria?.acabamentos?.[p.id]?.chapa ?? '').trim() !== '') return p;
    if (!materiaisPossiveis(p, f).every(materialSaiDeChapa)) {
      const semChapa: Peca = { ...p };
      delete semChapa.chapa;
      return semChapa;
    }
    const chapa = chapaDaEspessura(p.espessura);
    return chapa === undefined ? p : { ...p, chapa };
  });
}
