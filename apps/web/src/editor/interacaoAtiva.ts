/**
 * Sinal simples de "o usuário está orbitando, movendo ou dando zoom na 3D agora". O trabalho de fundo que roda na thread
 * principal (montagem de níveis, avisos do projeto, sombras, ID buffer, BVH de picking) consulta este sinal e espera o
 * gesto acabar, para a órbita nunca disputar quadro com geometria. Sem dependências: vale em qualquer thread e nos testes.
 */

/** Silêncio (ms) depois do último movimento de gesto antes de o trabalho de fundo voltar. */
export const FOLGA_GESTO_MS = 150;
/** Gesto aberto (botão pressionado) e parado há mais que isto deixa de contar como ativo (ponteiro perdido). */
export const VALIDADE_GESTO_ABERTO_MS = 2000;

let relogio: () => number = () => performance.now();
let ultimo = Number.NEGATIVE_INFINITY;
let aberto = false;
/** Há ferramenta ativa (mover, girar, copiar, desenhar...): só o preparo opcional espera por ela. */
let previaFerramenta = false;
/** Último movimento ou clique entregue à ferramenta (cursor no desenho). */
let ultimoPonteiro = Number.NEGATIVE_INFINITY;

/** Marca atividade de gesto agora (movimento de órbita/pan, roda do mouse, animação de câmera). */
export function marcarInteracao(): void {
  ultimo = relogio();
}

/** Botão pressionado para orbitar ou mover: o gesto conta como ativo até soltar. */
export function iniciarGesto(): void {
  aberto = true;
  marcarInteracao();
}

/** Botão solto (ou ponteiro cancelado): a folga de `FOLGA_GESTO_MS` começa agora. */
export function encerrarGesto(): void {
  aberto = false;
  marcarInteracao();
}

/** Marca atividade do cursor no desenho (mover ou clicar com a ferramenta). Não adia a remontagem do que o usuário gravou. */
export function marcarPonteiro(): void {
  ultimoPonteiro = relogio();
}

/**
 * Liga/desliga a marca de ferramenta ativa. Só o preparo OPCIONAL em segundo plano (3D adiantado, tarefas pesadas da abertura)
 * espera por ela (`ocupadoComFerramenta`). O que o usuário acabou de desenhar NUNCA espera o fim da ferramenta: a remontagem
 * 3D, a seleção, as sombras e os avisos consultam só os gestos.
 */
export function definirPreviaFerramenta(ativa: boolean): void {
  previaFerramenta = ativa;
  marcarPonteiro();
}

/** Há ferramenta ativa agora? */
export function previaFerramentaAtiva(): boolean {
  return previaFerramenta;
}

/** Milissegundos até o gesto de CÂMERA (órbita, pan, zoom) acabar; 0 quando não há gesto ativo nem recente. */
export function msAteLiberar(): number {
  const desde = relogio() - ultimo;
  const folga = aberto ? Math.max(FOLGA_GESTO_MS, VALIDADE_GESTO_ABERTO_MS) : FOLGA_GESTO_MS;
  return desde < folga ? folga - desde : 0;
}

/** Há gesto de câmera ativo (ou terminado há menos de `FOLGA_GESTO_MS`). */
export function interacaoAtiva(): boolean {
  return msAteLiberar() > 0;
}

/** Como `msAteLiberar`, contando também o cursor em movimento no desenho (trabalho secundário: seleção, sombras, avisos). */
export function msAteParar(): number {
  return Math.max(msAteLiberar(), FOLGA_GESTO_MS - (relogio() - ultimoPonteiro), 0);
}

/** Câmera em gesto ou cursor em movimento agora. */
export function emMovimento(): boolean {
  return msAteParar() > 0;
}

/** Ferramenta ativa, cursor em movimento ou gesto de câmera: o preparo opcional em segundo plano não começa. */
export function ocupadoComFerramenta(): boolean {
  return previaFerramenta || emMovimento();
}

/**
 * Roda `acao` assim que não houver gesto ativo: se houver, espera o fim dele (mais `FOLGA_GESTO_MS`) e confere de novo.
 * `esperar` é injetável (testes); o padrão é `setTimeout`. Devolve a função que cancela a espera.
 */
export function quandoLivre(acao: () => void, esperar: (ms: number, f: () => void) => unknown = (ms, f) => setTimeout(f, ms), faltaMs: () => number = msAteLiberar): () => void {
  let cancelado = false;
  const tentar = (): void => {
    if (cancelado) return;
    const falta = faltaMs();
    if (falta > 0) void esperar(Math.max(16, falta), tentar);
    else acao();
  };
  tentar();
  return () => {
    cancelado = true;
  };
}

/** Como `quandoLivre`, esperando também o cursor parar no desenho. */
export function quandoParado(acao: () => void, esperar?: (ms: number, f: () => void) => unknown): () => void {
  return quandoLivre(acao, esperar, msAteParar);
}

/** Só para testes: troca o relógio e zera o estado. Sem argumento, restaura o relógio real. */
export function reiniciarInteracaoParaTeste(novoRelogio?: () => number): void {
  relogio = novoRelogio ?? (() => performance.now());
  ultimo = Number.NEGATIVE_INFINITY;
  aberto = false;
  previaFerramenta = false;
  ultimoPonteiro = Number.NEGATIVE_INFINITY;
}
