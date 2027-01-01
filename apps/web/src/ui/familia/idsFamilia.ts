import { CHAVE_RECENTES } from './criadorRecentes.ts';
import { armazenamentoDoNavegador, CHAVE_MEUS_MODELOS, type Armazenamento } from './meusModelos.ts';

/*
 * Ids das famílias que o criador gera (`fam_usuario_<n>`, `fam_caixaria_<n>`, `fam_variacao_<n>`): um lugar só diz quais
 * já estão em uso, para uma peça nova nunca tomar o lugar de outra em "Meus modelos", em "Recentes" ou no projeto. Folha
 * de propósito (não importa o store nem o projeto): quem tem ids a mais se apresenta por `definirFonteDeIds`.
 */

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

const fontes = new Map<string, () => readonly string[]>();

/** Liga uma fonte de ids em uso (ex.: projeto aberto e família em edição); a mesma `chave` troca a anterior. */
export function definirFonteDeIds(chave: string, ler: () => readonly string[]): void {
  fontes.set(chave, ler);
}

const ID_GERADO = /fam_(?:usuario|caixaria|variacao)_\d+/g;

/**
 * Ids gerados pelo criador que aparecem no texto guardado de "Meus modelos" e "Recentes". Procura no texto cru, sem validar
 * a lista: um modelo inválido ou gravado por uma versão mais nova não aparece na tela, mas o id dele continua ocupado.
 */
export function idsGuardados(storage: Armazenamento | null): string[] {
  if (storage === null) return [];
  const ids = new Set<string>();
  for (const chave of [CHAVE_MEUS_MODELOS, CHAVE_RECENTES]) {
    try {
      for (const id of storage.getItem(chave)?.match(ID_GERADO) ?? []) ids.add(id);
    } catch {
      // Armazenamento bloqueado: valem as outras fontes.
    }
  }
  return [...ids];
}

/** Todos os ids em uso: sessão, "Meus modelos", "Recentes", famílias do projeto aberto e família em edição. */
export function idsDeFamiliaEmUso(storage: Armazenamento | null = armazenamentoDoNavegador()): string[] {
  return [...new Set([...idsAbertos, ...idsGuardados(storage), ...[...fontes.values()].flatMap((ler) => ler())])];
}

/** Primeiro `<prefixo><n>` livre (n começa em 1) entre os ids já usados. */
function primeiroLivre(prefixo: string, existentes: readonly string[]): string {
  const usados = new Set(existentes);
  let n = 1;
  while (usados.has(`${prefixo}${n}`)) n += 1;
  return `${prefixo}${n}`;
}

/** Primeiro `fam_usuario_<n>` livre (n começa em 1) entre os ids já usados. */
export function proximoIdDeUsuario(existentes: readonly string[]): string {
  return primeiroLivre('fam_usuario_', existentes);
}

/** Primeiro `fam_caixaria_<n>` livre (n começa em 1) entre os ids já usados. */
export function proximoIdDeCaixaria(existentes: readonly string[]): string {
  return primeiroLivre('fam_caixaria_', existentes);
}

/** Primeiro `fam_variacao_<n>` livre (n começa em 1) entre os ids já usados. */
export function proximoIdDeVariacao(existentes: readonly string[]): string {
  return primeiroLivre('fam_variacao_', existentes);
}

function reservar(id: string): string {
  registrarIdAberto(id);
  return id;
}

/** Id novo para uma peça do usuário, livre em todas as fontes (e em `existentes`), já registrado na sessão. */
export function novoIdDeUsuario(existentes: readonly string[] = []): string {
  return reservar(proximoIdDeUsuario([...idsDeFamiliaEmUso(), ...existentes]));
}

/** Id novo para uma caixaria, livre em todas as fontes, já registrado na sessão. */
export function novoIdDeCaixaria(): string {
  return reservar(proximoIdDeCaixaria(idsDeFamiliaEmUso()));
}

/** Id novo para uma variação, livre em todas as fontes (e em `existentes`), já registrado na sessão. */
export function novoIdDeVariacao(existentes: readonly string[] = []): string {
  return reservar(proximoIdDeVariacao([...idsDeFamiliaEmUso(), ...existentes]));
}
