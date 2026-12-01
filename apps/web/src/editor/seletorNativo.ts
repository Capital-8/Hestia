/**
 * Guarda compartilhada dos `<select>` nativos (e das listas ARIA) contra fechar sozinhos.
 *
 * No WebKitGTK (o webview do Tauri no Linux) a lista nativa de um `<select>` é uma janela GTK à parte e fecha com:
 *  1. qualquer escrita em `option.selected`, mesmo para o valor que já estava marcado. O React reescreve `selected` em todo
 *     commit de um `<select>` controlado (um `onChange` inline novo já basta), então qualquer re-render da barra fechava a
 *     lista logo depois de abrir;
 *  2. o `blur` da janela: abrir a lista tira o foco da janela principal, e menus que fecham no `blur` (PopupMenu, menus da
 *     faixa, menu de contexto do navegador) fechavam junto, levando o `<select>` de dentro;
 *  3. teclas de navegação (setas, Enter, Espaço) caindo no atalho global, que dava `blur()` no `<select>`.
 * Aqui ficam as regras únicas para os três casos, em vez de remendos em cada componente.
 */

/** Seletor dos itens de uma lista nativa/ARIA (o que o clique numa opção atinge). */
export const SELETOR_ITEM_DE_LISTA = 'option, optgroup, [role="listbox"], [role="option"]';

/** Só o que a lógica usa de um elemento (testável sem DOM). */
export interface AlvoComClosest {
  closest(seletor: string): unknown;
}

/**
 * O alvo é uma opção/lista (`<option>`, `<optgroup>`, `[role=listbox|option]`)? Eventos de ponteiro assim pertencem à lista que
 * acabou de abrir: os fechadores de "clique fora" dos menus e popovers devem ignorá-los.
 */
export function ehItemDeLista(alvo: unknown): boolean {
  const el = alvo as Partial<AlvoComClosest> | null | undefined;
  return !!el && typeof el.closest === 'function' && el.closest(SELETOR_ITEM_DE_LISTA) != null;
}

/** Há um `<select>` com o foco? (a lista nativa aberta deixa o foco nele). */
export function focoEmSeletor(doc: { activeElement: unknown } | null | undefined): boolean {
  const el = doc?.activeElement as { tagName?: string } | null | undefined;
  return el?.tagName === 'SELECT';
}

/**
 * `window.blur` deve fechar um menu/popover? Não, quando o foco está num `<select>`: o blur veio da lista nativa que acabou
 * de abrir. Usar no lugar de `window.addEventListener('blur', onClose)` direto.
 */
export function blurDaJanelaFecha(doc: { activeElement: unknown } | null | undefined = typeof document === 'undefined' ? null : document): boolean {
  return !focoEmSeletor(doc);
}

/** Cria o ouvinte de `blur` da janela que fecha só quando o blur não veio de um `<select>`. */
export function fecharNoBlurDaJanela(onClose: () => void): () => void {
  return () => { if (blurDaJanelaFecha()) onClose(); };
}

const TECLAS_DE_LISTA = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' ', 'F4']);

/** A tecla opera a lista do `<select>` em foco (abrir, navegar, escolher)? Então o atalho global não pode tocar nela. */
export function teclaOperaSeletor(e: { key: string; ctrlKey?: boolean; metaKey?: boolean }, alvo: { tagName?: string } | null | undefined): boolean {
  if (alvo?.tagName !== 'SELECT') return false;
  if (e.ctrlKey || e.metaKey) return false;
  return TECLAS_DE_LISTA.has(e.key);
}

/** Forma mínima de um protótipo com o acessor `selected` (HTMLOptionElement.prototype no navegador). */
export interface ProtoOption {
  selected?: unknown;
}

const INSTALADO = Symbol.for('hestia.selectedSemEscritaRedundante');

/**
 * Faz `option.selected = valor` virar no-op quando o valor já é o atual. Semanticamente equivalente (a opção já está assim) e
 * evita que o commit do React, que reescreve `selected` a cada render, feche a lista nativa aberta. Idempotente. Devolve
 * `true` se instalou agora.
 */
export function instalarSelectedSemEscritaRedundante(proto: object | null | undefined = typeof HTMLOptionElement === 'undefined' ? null : HTMLOptionElement.prototype): boolean {
  if (!proto) return false;
  const marcado = proto as Record<symbol, unknown>;
  if (marcado[INSTALADO]) return false;
  const d = Object.getOwnPropertyDescriptor(proto, 'selected');
  if (!d || !d.get || !d.set || !d.configurable) return false;
  const { get, set } = d;
  Object.defineProperty(proto, 'selected', {
    configurable: true,
    enumerable: d.enumerable,
    get(this: object) { return get.call(this); },
    set(this: object, v: unknown) {
      if (!!get.call(this) === !!v) return;
      set.call(this, v);
    },
  });
  Object.defineProperty(proto, INSTALADO, { value: true });
  return true;
}
