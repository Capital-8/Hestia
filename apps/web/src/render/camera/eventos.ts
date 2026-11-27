/**
 * Eventos, teclas e foco da entrada da câmera Render (F1.12; `UI §6.3/§6.4`).
 *
 * Extraído de `input.ts` para o dono da navegação caber no limite de 420 linhas. Nada aqui toca no
 * DOM: as interfaces descrevem só o que o roteador usa e os testes injetam objetos simples.
 */

/** Teclas que a view consome; as demais seguem para os atalhos globais do app. */
export const TECLAS_NAVEGACAO: ReadonlySet<string> = new Set([
  'w', 's', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '+', '-', '=',
  '1', '2', '3', '4', '5', '6', '7', '8', '9', 'f', 'home', 'p', 'g', 'escape', '?', ' ',
]);
/** Teclas de ferramenta do editor que nunca podem escapar da view (`UI §6.4`). */
export const TECLAS_FERRAMENTA: ReadonlySet<string> = new Set([
  'w', 'd', 'a', 's', 'q', 'e', 'f', 'p', 'g',
  '1', '2', '3', '4', '5', '6', '7', '8', '9',
]);

export interface EventoTecla {
  key: string;
  code?: string;
  /** `true` quando o SO repete a tecla (auto-repeat): estado, nunca ação de borda. */
  repeat?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  target?: unknown;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation?(): void;
}

export interface EventoPonteiro {
  button: number;
  clientX: number;
  clientY: number;
  pointerId?: number;
  target?: unknown;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}

export interface EventoRoda {
  deltaY: number;
  clientX?: number;
  clientY?: number;
  target?: unknown;
  preventDefault?(): void;
}

/** `dblclick`: só o pixel e o alvo importam para o "ir ao ponto". */
export interface EventoClique {
  clientX: number;
  clientY: number;
  target?: unknown;
  preventDefault?(): void;
  stopPropagation?(): void;
}

/** Retângulo do canvas em CSS pixels (`getBoundingClientRect`), usado para ir ao buffer. */
export interface RetanguloAlvo {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AlvoCamera {
  addEventListener(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  removeEventListener?(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  ownerDocument?: { activeElement?: unknown } | null;
  setPointerCapture?(id: number): void;
  focus?(): void;
  getBoundingClientRect?(): RetanguloAlvo;
}

export interface JanelaCamera {
  addEventListener(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  removeEventListener?(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
}

/** Teclas de andar/virar que podem ser consumidas com Ctrl (Ctrl+S/Z/Y seguem do app). */
export const TECLAS_CTRL_NAVEGACAO: ReadonlySet<string> = new Set([
  'w', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
]);
export const TECLAS_MOVIMENTO: ReadonlySet<string> = new Set([
  'w', 's', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
]);

/**
 * Auto-repeat do SO nos modos de estado (`livre`/`caminhada`): a tecla já está (ou passa a estar)
 * no `Set` e a repetição é **consumida**, sem repetir ação de borda (Espaço alternaria o modo a
 * cada repetição do SO). Devolve `true` quando a tecla pertence à navegação.
 */
export function repeticaoDeEstado(
  evento: EventoTecla,
  tecla: string,
  teclas: Set<string>,
  acordar?: () => void,
): boolean {
  if (TECLAS_MOVIMENTO.has(tecla)) {
    teclas.add(tecla);
    acordar?.();
  }
  const consumida = TECLAS_NAVEGACAO.has(tecla) || TECLAS_FERRAMENTA.has(tecla);
  if (consumida) {
    evento.preventDefault();
    evento.stopPropagation();
    evento.stopImmediatePropagation?.();
  }
  return consumida;
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.toLowerCase() : '';
}

/** `true` para campos de texto e sliders — onde `WASD` não pode mover a câmera (`UI §6.2/§6.4`). */
export function emCampoEditavel(alvo: unknown): boolean {
  if (alvo === null || typeof alvo !== 'object') return false;
  const elemento = alvo as Record<string, unknown>;
  const tag = texto(elemento.tagName).toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true;
  if (elemento.isContentEditable === true) return true;
  const ler = elemento.getAttribute;
  const papel = typeof ler === 'function' ? texto((ler as (nome: string) => unknown).call(elemento, 'role')) : '';
  return papel === 'slider' || papel === 'spinbutton' || papel === 'textbox';
}

/** Tecla normalizada em minúsculas (`ArrowUp` → `arrowup`). */
export function teclaDe(evento: EventoTecla): string {
  return (evento.key ?? '').toLowerCase();
}

/**
 * Converte o ponteiro (CSS) para pixels do buffer da prévia. Sem retângulo (teste/entrada não
 * montada), os valores crus já são tratados como buffer.
 */
export function coordenadaNoBuffer(
  evento: { clientX: number; clientY: number },
  retangulo: RetanguloAlvo | null,
  largura: number,
  altura: number,
): { x: number; y: number } {
  if (retangulo && retangulo.width > 0 && retangulo.height > 0) {
    return {
      x: ((evento.clientX - retangulo.left) / retangulo.width) * largura,
      y: ((evento.clientY - retangulo.top) / retangulo.height) * altura,
    };
  }
  return { x: evento.clientX, y: evento.clientY };
}

/** Coordenada da roda: usa o ponteiro quando o evento traz; senão, o centro do buffer. */
export function coordenadaDaRoda(
  evento: EventoRoda,
  retangulo: RetanguloAlvo | null,
  largura: number,
  altura: number,
): { x: number; y: number } {
  if (typeof evento.clientX === 'number' && typeof evento.clientY === 'number') {
    return coordenadaNoBuffer({ clientX: evento.clientX, clientY: evento.clientY }, retangulo, largura, altura);
  }
  return { x: largura / 2, y: altura / 2 };
}
