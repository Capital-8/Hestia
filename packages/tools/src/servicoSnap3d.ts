import { calcularPonto3d, type OpcoesCalculo3D, type PontoCalculado3D } from './calculadorPosicao3d.ts';
import type { Lang } from './i18n.ts';
import { snapComoNaPlanta3d, toleranciaDaCaptura3d } from './snapPlano3d.ts';
import { faceDaSuperficie, inferirTraco3d, type Eixo3D, type Face3D, type TipoInferencia3D } from './traco3d.ts';
import { CAMPOS_VALOR, eixoDaSeta, mensagemDoCampo, promptDoCampo, proximoCampo, resolverDigitacao3d, type AlvoDigitado3D, type CampoValor3D } from './tuboTraco3dDigitacao.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * SERVIÇO DE SNAPS/INFERÊNCIA 3D unificado (0.2.9). Qualquer ferramenta do 3D usa o mesmo serviço do traçado MEP:
 *
 *   ponto do cálculo único (portas, tubos, aparelhos, superfície do plano de trabalho)
 *     -> inferência (extremidades, meio, interseção, "alinhado com", paralelo/perpendicular, eixos X/Y/Z, face)
 *
 *  - eixos X/Y/Z com cor (vermelho, verde, azul) e dica; as setas escolhem o eixo (`tecla`), Shift trava o último;
 *  - Ctrl solta a face e trava a cota (o mesmo gesto do traçado MEP);
 *  - tudo em z ABSOLUTO; o resultado traz também nível e z relativo a gravar (`PontoCalculado3D`).
 *
 * Uso numa ferramenta:  `const snap = new ServicoSnap3D();`  `const r = snap.resolver(env, ptr, { inicio, lang });`
 *   `this.segs3d = r.guias;`  e grava `r.levelId`, `r.x`, `r.y`, `r.z`.
 */

export interface PedidoSnap3D extends OpcoesCalculo3D {
  /** Ponto anterior do traçado (absoluto): liga a inferência de direção (eixos, paralelo, perpendicular, alinhado). */
  inicio?: readonly [number, number, number];
  /** Tolerância (m) dos snaps; padrão: 10 pixels de tela na profundidade do cursor (0,15 m sem câmera). */
  tolM?: number;
  /** Id da ferramenta que consulta (pesos próprios da captura, como a face superior das ferramentas de topo). */
  ferramenta?: string;
  lang?: Lang;
}

export type TipoSnap3D = TipoInferencia3D | 'porta' | 'tubo' | 'aparelho' | 'superficie' | 'plano';

export interface ResultadoSnap3D extends PontoCalculado3D {
  /** Ponto final inferido (absoluto); o `ponto` do cálculo único fica em `base`. */
  tipo: TipoSnap3D;
  rotulo: string;
  eixo?: Eixo3D;
  face?: Face3D;
  alinhado?: boolean;
  base: PontoCalculado3D['ponto'];
  /** Guias para a prévia: linha do `inicio` ao ponto (colorida por eixo) e o marcador com a dica. */
  guias: SegmentoPrevia3D[];
}

export class ServicoSnap3D {
  /** Eixo escolhido pelas setas. */
  eixoForcado: Eixo3D | null = null;
  /** Último eixo inferido: o Shift o trava. */
  ultimoEixo: Eixo3D | null = null;
  /** Face ativa (a do primeiro ponto): mantém o traço no plano dela. */
  face: Face3D | null = null;

  /** Campo da distância digitada: Tab alterna comprimento, ângulo e altura (o mesmo da entrada numérica do traçado MEP). */
  campo: CampoValor3D = 'comprimento';

  /** Tab: próximo campo da digitação; devolve a mensagem do campo para a barra de status. */
  tab(lang: Lang = 'pt'): string {
    this.campo = proximoCampo(this.campo);
    return mensagemDoCampo(this.campo, lang);
  }

  /** Rótulo do campo numérico pendente ("Comprimento", "Ângulo (°)", "Altura (Z)"). */
  prompt(lang: Lang = 'pt'): string {
    return promptDoCampo(this.campo, lang);
  }

  /**
   * Distância digitada com Tab (comprimento, ângulo ou altura) a partir de `inicio`, ou `x;y;z` relativo: devolve o ponto absoluto
   * (ou o erro para a barra). Serve a qualquer ferramenta com ponto anterior: o mesmo resultado que o traçado MEP já dá.
   */
  digitar(env: Pick<ToolEnv, 'project' | 'say'>, texto: string, inicio: readonly [number, number, number], cursor: readonly [number, number, number], lang: Lang = 'pt'): AlvoDigitado3D | null {
    return resolverDigitacao3d(env, {
      text: texto,
      campo: this.campo,
      inicio,
      ref: { x: cursor[0], y: cursor[1] },
      cursor3d: [cursor[0], cursor[1], cursor[2]],
      quadro: null,
      declividade: 0,
      cotaLivre: cursor[2],
      lang,
    });
  }

  reiniciar(): void {
    this.campo = CAMPOS_VALOR[0]!;
    this.eixoForcado = null;
    this.ultimoEixo = null;
    this.face = null;
  }

  /** Setas: cima/baixo = Z; esquerda/direita percorrem X, Y, Z. Devolve o eixo travado ou null (tecla que não é seta). */
  tecla(tecla: string): Eixo3D | null {
    const eixo = eixoDaSeta(tecla, this.eixoForcado);
    if (!eixo) return null;
    this.eixoForcado = eixo;
    this.ultimoEixo = eixo;
    return eixo;
  }

  resolver(env: ToolEnv, ptr: PointerInfo, pedido: PedidoSnap3D = {}): ResultadoSnap3D {
    const proj = env.project();
    const calc = calcularPonto3d(env, ptr, { ...pedido, ...(pedido.inicio ? { ultimoPonto: pedido.inicio } : {}) });
    const faceSob = calc.origem === 'superficie' && calc.elementId ? faceDaSuperficie(proj, { elementId: calc.elementId, ponto: calc.ponto, distancia: 0 }) : null;
    const inicio = pedido.inicio ?? calc.ponto;
    const tol = Math.max(pedido.tolM ?? toleranciaDaCaptura3d(ptr, calc.ponto), 0.005);
    const forcar = ptr.shift ? (this.eixoForcado ?? this.ultimoEixo) : this.eixoForcado;
    const infBase = inferirTraco3d({
      projeto: proj,
      inicio,
      cursor: calc.ponto,
      toleranciaM: tol,
      forcar: pedido.inicio ? forcar : null,
      // A face ativa é a do primeiro ponto de um traçado (com `inicio`); numa colocação de ponto único ela não persiste (senão a última parede apontada prenderia o ponto no plano dela).
      face: ptr.ctrl || !pedido.inicio ? null : this.face,
      faceSobCursor: ptr.ctrl ? null : faceSob,
      lang: pedido.lang,
    });
    // A régua da planta (extremidade, meio, interseção, perpendicular, faces, cantos de laje, componentes, outros níveis) sobre o plano.
    const origemFortePrevia = calc.origem === 'porta' || calc.origem === 'tubo' || calc.origem === 'aparelho';
    // Sobre uma face VERTICAL (parede, lateral de peça) o ponto não está no plano horizontal: a régua da planta (em X/Y) não vale ali.
    const naFaceVertical = faceSob !== null && Math.abs(faceSob.normal[2]) < 0.99;
    const geo = !forcar && !ptr.ctrl && !origemFortePrevia && !naFaceVertical
      ? snapComoNaPlanta3d(env, ptr, { plano: calc.plano, cursor: calc.ponto, ...(pedido.inicio ? { inicio: pedido.inicio } : {}), tolM: tol, lang: pedido.lang ?? 'pt', ...(pedido.ferramenta ? { ferramenta: pedido.ferramenta } : {}) })
      : null;
    const refDireta = infBase.tipo === 'extremidade' || infBase.tipo === 'meio' || infBase.tipo === 'interseccao' || infBase.tipo === 'ponto';
    // Referência direta do 3D (ponta/meio/centro de tubo, peça, malha importada) dentro da tolerância vale: só uma captura da planta
    // ESTRITAMENTE mais perto do cursor a substitui (a planta é que completa o que o 3D não conhecia).
    const distRef = refDireta ? Math.hypot(infBase.ponto[0] - calc.ponto[0], infBase.ponto[1] - calc.ponto[1], infBase.ponto[2] - calc.ponto[2]) : Infinity;
    const distGeo = geo ? Math.hypot(geo.ponto[0] - calc.ponto[0], geo.ponto[1] - calc.ponto[1]) : Infinity;
    const inf = geo && (!refDireta || distGeo < distRef - 1e-9)
      ? { ponto: geo.ponto, rotulo: geo.rotulo, tipo: geo.tipo } as typeof infBase
      : infBase;
    if (inf.eixo) this.ultimoEixo = inf.eixo;
    if (pedido.inicio && inf.face) this.face = inf.face;

    // Origem do cálculo (porta, tubo, aparelho) vale mais do que a inferência "livre"; referência/eixo/paralelo/face da inferência vencem a superfície.
    const origemForte = calc.origem === 'porta' || calc.origem === 'tubo' || calc.origem === 'aparelho';
    const tipo: TipoSnap3D = origemForte ? calc.origem : inf.tipo && inf.tipo !== 'livre' ? inf.tipo : calc.origem;
    const ponto: [number, number, number] = origemForte ? [...calc.ponto] : [inf.ponto[0], inf.ponto[1], inf.ponto[2]];
    const guias: SegmentoPrevia3D[] = [];
    if (pedido.inicio && !origemForte) {
      if (inf.eixo) guias.push({ a: pedido.inicio, b: ponto, eixo: inf.eixo });
      else if (inf.tipo === 'paralelo' || inf.tipo === 'perpendicular') guias.push({ a: pedido.inicio, b: ponto, dashed: true });
      else if (geo && inf !== infBase && geo.guia) guias.push({ a: geo.guia.de, b: geo.guia.para, dashed: true });
    }
    const rotulo = origemForte ? '' : inf.rotulo;
    guias.push({ a: ponto, b: ponto, point: ponto, ...(rotulo ? { label: rotulo } : {}) });
    const relativo = ponto[2] - (calc.ponto[2] - calc.z);
    return {
      ...calc,
      ponto,
      x: ponto[0],
      y: ponto[1],
      z: relativo,
      tipo,
      rotulo,
      ...(inf.eixo ? { eixo: inf.eixo } : {}),
      ...(inf.face ? { face: inf.face } : {}),
      ...(inf.alinhado ? { alinhado: true } : {}),
      base: calc.ponto,
      guias,
    };
  }
}
