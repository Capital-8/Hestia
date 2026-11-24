import {
  LUZ_LIMITES,
  tentar,
  validarFonteDeLuz,
  type Env,
  type Familia,
  type FonteDeLuz,
  type FormaFonteDeLuz,
  type ModoCorFonteDeLuz,
  type TipoFonteDeLuz,
} from '@hestia/model';
import type { DadosAuxiliarLuz } from '@hestia/render';

/*
 * Apoio puro da ferramenta **Fonte de luz** do editor de famílias (ficha L5, `LUMINARIA §4`).
 *
 * A fonte é da FAMÍLIA (`Familia.luz`, `LUMINARIA §2`) e continua falando em lm, K, graus e mm. Aqui ficam as edições
 * (sempre imutáveis), os MESMOS limites de `fonteDeLuz.ts` e a ligação opcional de campos a fórmulas de parâmetros.
 *
 * Fórmulas: o motor de famílias não avalia `luz` (o bloco é literal na exportação), então o editor guarda as expressões
 * em `luz.formulas` — campo ADITIVO ao contrato, ignorado por `validarFonteDeLuz` e preservado no arquivo. O valor
 * efetivo sai de `aplicarFormulas` e é o que a vista usa; "Carregar no projeto" grava o valor atual.
 */

export type Ambiente = Readonly<Record<string, unknown>>;
export type CampoLuz = 'fluxoLm' | 'kelvin' | 'coneInterno' | 'coneExterno' | 'largura' | 'altura' | 'raio';
export type FormulasLuz = Partial<Record<CampoLuz, string>>;
/** Bloco `luz` com as fórmulas do editor (campo opcional que o contrato ignora). */
export type FonteDeLuzComFormulas = FonteDeLuz & { formulas?: FormulasLuz };

/** Motivos de recusa; a interface traduz cada um e cita o limite de `LUZ_LIMITES`. */
export type MotivoLuz =
  | 'fluxo_fora'
  | 'kelvin_fora'
  | 'cone_fora'
  | 'medida_fora'
  | 'alcance_fora'
  | 'rgb_invalido'
  | 'direcao_nula'
  | 'campo_invalido'
  | 'formula_invalida'
  | 'formula_fora';

export type ResultadoLuz = { ok: true; luz: FonteDeLuzComFormulas } | { ok: false; motivo: MotivoLuz };

const CAMPOS: readonly CampoLuz[] = ['fluxoLm', 'kelvin', 'coneInterno', 'coneExterno', 'largura', 'altura', 'raio'];

const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const recusa = (motivo: MotivoLuz): ResultadoLuz => ({ ok: false, motivo });

/** Bloco `luz` da família, já tipado com o campo de fórmulas do editor. */
export function luzDaFamilia(familia: { luz?: FonteDeLuz }): FonteDeLuzComFormulas | undefined {
  return familia.luz === undefined ? undefined : (familia.luz as FonteDeLuzComFormulas);
}

/** Cópia profunda dos níveis que o editor altera (nunca compartilha objeto com o histórico). */
export function copiarLuz(luz: FonteDeLuzComFormulas): FonteDeLuzComFormulas {
  const copia: FonteDeLuzComFormulas = { ...luz, cor: { ...luz.cor } };
  if (luz.conesGraus) copia.conesGraus = { ...luz.conesGraus };
  if (luz.tamanhoMm) copia.tamanhoMm = { ...luz.tamanhoMm };
  if (luz.ies) copia.ies = { ...luz.ies };
  if (luz.posicaoLocalMm) copia.posicaoLocalMm = { ...luz.posicaoLocalMm };
  if (luz.direcaoLocal) copia.direcaoLocal = { ...luz.direcaoLocal };
  if (luz.formulas) copia.formulas = { ...luz.formulas };
  return copia;
}

/** Fórmulas guardadas no bloco (objeto novo; nunca o do histórico). */
export function formulasDaLuz(luz: FonteDeLuzComFormulas): FormulasLuz {
  return luz.formulas === undefined ? {} : { ...luz.formulas };
}

/** Fonte padrão de um tipo: valores de catálogo, posição na origem e feixe para baixo (padrão do contrato). */
export function luzPadrao(tipo: TipoFonteDeLuz): FonteDeLuzComFormulas {
  const comum: FonteDeLuzComFormulas = {
    tipo,
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 800,
    projetaSombra: true,
    posicaoLocalMm: { x: 0, y: 0, z: 0 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  };
  if (tipo === 'spot') comum.conesGraus = { interno: 25, externo: 45 };
  if (tipo === 'area') {
    comum.forma = 'retangulo';
    comum.fluxoLm = 1200;
    comum.tamanhoMm = { largura: 600, altura: 600 };
  }
  return comum;
}

/** Só mantém a fórmula de um campo que existe no bloco (kelvin com cor em K, cones em spot, medida presente). */
function formulaAplicavel(luz: FonteDeLuzComFormulas, campo: CampoLuz): boolean {
  switch (campo) {
    case 'fluxoLm':
      return true;
    case 'kelvin':
      return luz.cor.modo === 'kelvin';
    case 'coneInterno':
    case 'coneExterno':
      return luz.tipo === 'spot' && luz.conesGraus !== undefined;
    case 'largura':
      return luz.tamanhoMm !== undefined;
    case 'altura':
      return luz.tamanhoMm?.altura !== undefined;
    case 'raio':
      return luz.tamanhoMm?.raio !== undefined;
  }
}

/** Remove fórmulas que deixaram de valer para o tipo/forma atual. */
function filtrarFormulas(luz: FonteDeLuzComFormulas): void {
  if (!luz.formulas) return;
  const restantes: FormulasLuz = {};
  for (const campo of CAMPOS) {
    const texto = luz.formulas[campo];
    if (texto !== undefined && formulaAplicavel(luz, campo)) restantes[campo] = texto;
  }
  if (Object.keys(restantes).length === 0) delete luz.formulas;
  else luz.formulas = restantes;
}

/** Sem a fórmula do campo; se não sobrar nenhuma, o campo `formulas` sai do bloco. */
function semFormula(luz: FonteDeLuzComFormulas, campo: CampoLuz): FonteDeLuzComFormulas {
  const copia = copiarLuz(luz);
  if (!copia.formulas) return copia;
  delete copia.formulas[campo];
  if (Object.keys(copia.formulas).length === 0) delete copia.formulas;
  return copia;
}

/** Troca o tipo preservando o que continua válido (cor, fluxo, sombra, pose e fórmulas aplicáveis). */
export function mudarTipo(luz: FonteDeLuzComFormulas | undefined, tipo: TipoFonteDeLuz): FonteDeLuzComFormulas {
  const proxima = luz === undefined ? luzPadrao(tipo) : copiarLuz(luz);
  proxima.tipo = tipo;
  if (tipo === 'spot') {
    delete proxima.forma;
    delete proxima.tamanhoMm;
    if (proxima.conesGraus === undefined) proxima.conesGraus = { interno: 25, externo: 45 };
  } else if (tipo === 'area') {
    proxima.forma ??= 'retangulo';
    proxima.tamanhoMm ??= { largura: 600, altura: 600 };
    delete proxima.conesGraus;
  } else if (tipo === 'pontual') {
    delete proxima.conesGraus;
    if (proxima.forma !== 'esfera') {
      delete proxima.forma;
      delete proxima.tamanhoMm;
    } else if (proxima.tamanhoMm?.raio === undefined) {
      proxima.tamanhoMm = { largura: 80, raio: 40 };
    }
  } else {
    delete proxima.conesGraus;
    delete proxima.forma;
    delete proxima.tamanhoMm;
  }
  filtrarFormulas(proxima);
  return proxima;
}

/** Troca a forma da luz de área (ou da pontual esférica), completando as medidas que a forma exige. */
export function mudarForma(luz: FonteDeLuzComFormulas, forma: FormaFonteDeLuz | undefined): ResultadoLuz {
  if (luz.tipo !== 'area' && !(luz.tipo === 'pontual' && forma === 'esfera')) return recusa('campo_invalido');
  const proxima = copiarLuz(luz);
  if (forma === undefined) delete proxima.forma;
  else proxima.forma = forma;
  if (forma === 'esfera') {
    const raio = proxima.tamanhoMm?.raio ?? (proxima.tamanhoMm ? proxima.tamanhoMm.largura / 2 : 40);
    proxima.tamanhoMm = { largura: raio * 2, raio };
  } else if (forma !== undefined) {
    const largura = proxima.tamanhoMm?.largura ?? 600;
    const altura = proxima.tamanhoMm?.altura ?? largura;
    proxima.tamanhoMm = { largura, ...(forma === 'linha' ? {} : { altura }) };
  }
  filtrarFormulas(proxima);
  return { ok: true, luz: proxima };
}

/** Troca o modo de cor (kelvin ↔ rgb), mantendo o outro valor para não perder o ajuste ao alternar. */
export function mudarModoCor(luz: FonteDeLuzComFormulas, modo: ModoCorFonteDeLuz): FonteDeLuzComFormulas {
  const proxima = copiarLuz(luz);
  proxima.cor.modo = modo;
  if (modo === 'kelvin') proxima.cor.kelvin ??= 3000;
  else proxima.cor.rgb ??= '#ffe2b0';
  filtrarFormulas(proxima);
  return proxima;
}

/** Cor RGB no formato do contrato (`#rrggbb`); aceita só hexadecimal de seis dígitos. */
export function definirRgb(luz: FonteDeLuzComFormulas, texto: string): ResultadoLuz {
  const rgb = texto.trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(rgb)) return recusa('rgb_invalido');
  const proxima = copiarLuz(luz);
  proxima.cor = { modo: 'rgb', rgb };
  filtrarFormulas(proxima);
  return { ok: true, luz: proxima };
}

/** Valida um valor isolado do campo (sem tocar no bloco); `null` = aceito. */
export function validarValorDoCampo(luz: FonteDeLuzComFormulas, campo: CampoLuz, valor: number): MotivoLuz | null {
  if (!finito(valor)) return 'campo_invalido';
  switch (campo) {
    case 'fluxoLm':
      return valor > 0 && valor <= LUZ_LIMITES.fluxoLmMax ? null : 'fluxo_fora';
    case 'kelvin':
      if (luz.cor.modo !== 'kelvin') return 'campo_invalido';
      return valor >= LUZ_LIMITES.kelvinMin && valor <= LUZ_LIMITES.kelvinMax ? null : 'kelvin_fora';
    case 'coneInterno': {
      const externo = luz.conesGraus?.externo;
      if (externo === undefined) return 'campo_invalido';
      if (!(valor > 0) || valor > LUZ_LIMITES.conesGrausMax) return 'cone_fora';
      return valor < externo ? null : 'cone_fora';
    }
    case 'coneExterno': {
      const interno = luz.conesGraus?.interno;
      if (interno === undefined) return 'campo_invalido';
      if (!(valor > 0) || valor > LUZ_LIMITES.conesGrausMax) return 'cone_fora';
      return valor > interno ? null : 'cone_fora';
    }
    case 'largura':
    case 'altura':
    case 'raio':
      if (luz.tamanhoMm === undefined) return 'campo_invalido';
      return valor > 0 ? null : 'medida_fora';
  }
}

/** Escreve um campo numérico (aceito), limpando a fórmula daquele campo: o valor digitado passa a mandar. */
export function definirCampo(luz: FonteDeLuzComFormulas, campo: CampoLuz, valor: number): ResultadoLuz {
  const motivo = validarValorDoCampo(luz, campo, valor);
  if (motivo !== null) return recusa(motivo);
  const proxima = semFormula(luz, campo);
  if (campo === 'fluxoLm') proxima.fluxoLm = valor;
  else if (campo === 'kelvin') proxima.cor.kelvin = valor;
  else if (campo === 'coneInterno' && proxima.conesGraus) proxima.conesGraus.interno = valor;
  else if (campo === 'coneExterno' && proxima.conesGraus) proxima.conesGraus.externo = valor;
  else if (campo === 'largura' && proxima.tamanhoMm) proxima.tamanhoMm.largura = valor;
  else if (campo === 'altura' && proxima.tamanhoMm) proxima.tamanhoMm.altura = valor;
  else if (campo === 'raio' && proxima.tamanhoMm) proxima.tamanhoMm.raio = valor;
  else return recusa('campo_invalido');
  return { ok: true, luz: proxima };
}

/** Os dois ângulos do cone num passo só (o par precisa continuar válido). */
export function definirCones(luz: FonteDeLuzComFormulas, interno: number, externo: number): ResultadoLuz {
  if (luz.tipo !== 'spot') return recusa('campo_invalido');
  if (!finito(interno) || !finito(externo)) return recusa('campo_invalido');
  if (!(interno > 0) || !(interno < externo) || !(externo <= LUZ_LIMITES.conesGrausMax)) return recusa('cone_fora');
  const proxima = copiarLuz(luz);
  proxima.conesGraus = { interno, externo };
  return { ok: true, luz: proxima };
}

/** Edição manual de UM cone no diálogo: mantém o outro e limpa a fórmula do campo editado. */
export function definirCone(luz: FonteDeLuzComFormulas, campo: 'coneInterno' | 'coneExterno', valor: number): ResultadoLuz {
  const atual = luz.conesGraus ?? { interno: 25, externo: 45 };
  const resultado = definirCones(luz, campo === 'coneInterno' ? valor : atual.interno, campo === 'coneExterno' ? valor : atual.externo);
  if (!resultado.ok) return resultado;
  return { ok: true, luz: semFormula(resultado.luz, campo) };
}

/** Alcance em metros; `null` remove o campo (volta ao derivado). */
export function definirAlcance(luz: FonteDeLuzComFormulas, alcanceM: number | null): ResultadoLuz {
  const proxima = copiarLuz(luz);
  if (alcanceM === null) {
    delete proxima.alcanceM;
    return { ok: true, luz: proxima };
  }
  if (!finito(alcanceM) || !(alcanceM > 0)) return recusa('alcance_fora');
  proxima.alcanceM = alcanceM;
  return { ok: true, luz: proxima };
}

/** Posição local da fonte em mm (um eixo por vez). */
export function definirPosicao(luz: FonteDeLuzComFormulas, eixo: 'x' | 'y' | 'z', valorMm: number): ResultadoLuz {
  if (!finito(valorMm) || Math.abs(valorMm) > 1_000_000) return recusa('campo_invalido');
  const proxima = copiarLuz(luz);
  proxima.posicaoLocalMm = { ...(proxima.posicaoLocalMm ?? { x: 0, y: 0, z: 0 }), [eixo]: valorMm };
  return { ok: true, luz: proxima };
}

/** Eixo do feixe normalizado; zero é recusado (o contrato cairia no padrão em silêncio). */
export function definirDirecao(luz: FonteDeLuzComFormulas, direcao: { x: number; y: number; z: number }): ResultadoLuz {
  const { x, y, z } = direcao;
  if (!finito(x) || !finito(y) || !finito(z)) return recusa('campo_invalido');
  const comprimento = Math.hypot(x, y, z);
  if (!(comprimento > 1e-9)) return recusa('direcao_nula');
  const proxima = copiarLuz(luz);
  proxima.direcaoLocal = { x: x / comprimento, y: y / comprimento, z: z / comprimento };
  return { ok: true, luz: proxima };
}

/**
 * Liga `campo` a uma fórmula de parâmetro. Compila e avalia com `env` AGORA: a fórmula só entra se o resultado for um
 * número aceito pelo campo (o valor calculado é gravado junto, então quem exporta já vê o número certo).
 */
export function ligarFormula(luz: FonteDeLuzComFormulas, campo: CampoLuz, texto: string, env: Ambiente): ResultadoLuz {
  const formula = texto.trim();
  if (formula === '') return { ok: true, luz: semFormula(luz, campo) };
  if (!formulaAplicavel(luz, campo)) return recusa('campo_invalido');
  const resultado = tentar(formula, env as Env);
  if (!resultado.ok || typeof resultado.valor !== 'number' || !finito(resultado.valor)) return recusa('formula_invalida');
  const motivo = validarValorDoCampo(luz, campo, resultado.valor);
  if (motivo !== null) return recusa('formula_fora');
  const escrito = definirCampo(luz, campo, resultado.valor);
  if (!escrito.ok) return escrito;
  escrito.luz.formulas = { ...(escrito.luz.formulas ?? {}), [campo]: formula };
  return escrito;
}

/** Avalia uma fórmula; devolve o número quando compila e é finito. */
function numeroDaFormula(luz: FonteDeLuzComFormulas, campo: CampoLuz, env: Ambiente): number | undefined {
  const texto = luz.formulas?.[campo];
  if (texto === undefined || !formulaAplicavel(luz, campo)) return undefined;
  const resultado = tentar(texto, env as Env);
  return resultado.ok && typeof resultado.valor === 'number' && finito(resultado.valor) ? resultado.valor : undefined;
}

/** Aplica as fórmulas ao bloco sem alterar o original; fórmula inválida ou fora da faixa mantém o literal. */
export function aplicarFormulas(luz: FonteDeLuzComFormulas, env: Ambiente): FonteDeLuzComFormulas {
  if (!luz.formulas) return luz;
  let atual = copiarLuz(luz);
  // Os dois cones andam juntos: avaliar um de cada vez recusaria pares que só são válidos em conjunto.
  const interno = numeroDaFormula(luz, 'coneInterno', env);
  const externo = numeroDaFormula(luz, 'coneExterno', env);
  const cones = interno !== undefined && externo !== undefined && luz.tipo === 'spot'
    ? definirCones(atual, interno, externo)
    : null;
  for (const campo of CAMPOS) {
    if (campo === 'coneInterno' || campo === 'coneExterno') continue;
    const valor = numeroDaFormula(luz, campo, env);
    if (valor === undefined) continue;
    const escrito = definirCampo(atual, campo, valor);
    if (!escrito.ok) continue;
    escrito.luz.formulas = { ...(atual.formulas ?? {}) };
    atual = escrito.luz;
  }
  if (cones?.ok) {
    cones.luz.formulas = { ...(atual.formulas ?? {}) };
    atual = cones.luz;
  } else {
    // Par incompleto ou inválido: cada cone aceito entra sozinho (o outro mantém o literal).
    for (const campo of ['coneInterno', 'coneExterno'] as const) {
      const valor = campo === 'coneInterno' ? interno : externo;
      if (valor === undefined) continue;
      const escrito = definirCampo(atual, campo, valor);
      if (!escrito.ok) continue;
      escrito.luz.formulas = { ...(atual.formulas ?? {}) };
      atual = escrito.luz;
    }
  }
  return atual;
}

/** Campos cuja fórmula não avalia ou cai fora da faixa (para a interface marcar o campo). */
export function errosDasFormulas(luz: FonteDeLuzComFormulas, env: Ambiente): Partial<Record<CampoLuz, MotivoLuz>> {
  const erros: Partial<Record<CampoLuz, MotivoLuz>> = {};
  for (const campo of CAMPOS) {
    if (campo === 'coneInterno' || campo === 'coneExterno') continue;
    const texto = luz.formulas?.[campo];
    if (texto === undefined || !formulaAplicavel(luz, campo)) continue;
    const valor = numeroDaFormula(luz, campo, env);
    if (valor === undefined || validarValorDoCampo(luz, campo, valor) !== null) erros[campo] = 'formula_fora';
  }
  const interno = numeroDaFormula(luz, 'coneInterno', env);
  const externo = numeroDaFormula(luz, 'coneExterno', env);
  if (luz.tipo === 'spot') {
    if (interno !== undefined && (interno <= 0 || interno >= (externo ?? luz.conesGraus?.externo ?? LUZ_LIMITES.conesGrausMax))) {
      erros.coneInterno = 'formula_fora';
    }
    if (externo !== undefined && (externo <= 0 || externo > LUZ_LIMITES.conesGrausMax || externo <= (interno ?? luz.conesGraus?.interno ?? 0))) {
      erros.coneExterno = 'formula_fora';
    }
  } else {
    if (luz.formulas?.coneInterno !== undefined) erros.coneInterno = 'campo_invalido';
    if (luz.formulas?.coneExterno !== undefined) erros.coneExterno = 'campo_invalido';
  }
  return erros;
}

/** A família com o bloco `luz` já resolvido pelas fórmulas atuais (usado ao carregar no projeto). */
export function familiaComLuzResolvida(familia: Familia, env: Ambiente): Familia {
  const luz = luzDaFamilia(familia);
  if (luz === undefined) return familia;
  return { ...familia, luz: aplicarFormulas(luz, env) };
}

/** Grava o bloco na família (rascunho do histórico) depois da validação final do contrato; devolve o motivo ou `null`. */
export function escreverLuz(familia: Familia, luz: FonteDeLuzComFormulas): string | null {
  const problemas = validarFonteDeLuz(luz);
  if (problemas.length > 0) return problemas[0]!;
  familia.luz = luz;
  return null;
}

/** Vetor unitário do feixe (zero cai no padrão −Z, como na exportação). */
export function direcaoDaFonte(luz: FonteDeLuzComFormulas): { x: number; y: number; z: number } {
  const d = luz.direcaoLocal ?? { x: 0, y: 0, z: -1 };
  const comprimento = Math.hypot(d.x, d.y, d.z);
  if (!(comprimento > 1e-9)) return { x: 0, y: 0, z: -1 };
  return { x: d.x / comprimento, y: d.y / comprimento, z: d.z / comprimento };
}

/** Dados do auxiliar 3D (metros), com as fórmulas aplicadas. `null` = família sem luz: nenhum auxiliar. */
export function dadosAuxiliarLuz(
  luz: FonteDeLuzComFormulas | undefined,
  env: Ambiente,
  alcancePadraoM: number,
): DadosAuxiliarLuz | null {
  if (luz === undefined) return null;
  const efetiva = aplicarFormulas(luz, env);
  const pos = efetiva.posicaoLocalMm ?? { x: 0, y: 0, z: 0 };
  const alcance = efetiva.alcanceM !== undefined && efetiva.alcanceM > 0 ? efetiva.alcanceM : alcancePadraoM;
  const dados: DadosAuxiliarLuz = {
    tipo: efetiva.tipo,
    posicao: [pos.x / 1000, pos.y / 1000, pos.z / 1000],
    direcao: direcaoDaFonte(efetiva),
    alcanceM: Number.isFinite(alcance) && alcance > 0 ? alcance : 1,
  };
  if (efetiva.tipo === 'spot') dados.conesGraus = { ...(efetiva.conesGraus ?? { interno: 25, externo: 45 }) };
  if (efetiva.tipo === 'area') {
    dados.forma = efetiva.forma ?? 'retangulo';
    dados.tamanhoMm = { ...(efetiva.tamanhoMm ?? { largura: 600, altura: 600 }) };
  }
  if (efetiva.tipo === 'pontual' && efetiva.forma === 'esfera') {
    dados.forma = 'esfera';
    dados.tamanhoMm = { ...(efetiva.tamanhoMm ?? { largura: 80, raio: 40 }) };
  }
  return dados;
}
