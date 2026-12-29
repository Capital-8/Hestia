import { LIMITES_CORPO } from './tiposCorpo.ts';
import type { CampoExpressao } from './validarCampos.ts';
import { comoArray, criarProblema, ehObjeto, texto } from './validarComum.ts';
import type { Problema } from './validar.ts';

/*
 * Validação estática do contorno livre (`Laco`) e das formas `secoes` e `grelha`: estrutura, contagens, medidas literais e a
 * lista dos campos de fórmula. Geometria (cruzamento, furo fora do contorno, abertura que não cabe) fica para a resolução.
 */

const PADROES = new Set(['rasgos', 'aletas', 'furos', 'furosAlongados']);
const LITERAL = /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/;
const literal = (v: unknown): number | undefined => (typeof v === 'string' && LITERAL.test(v) ? Number(v) : undefined);

function positivo(v: unknown, onde: string, out: Problema[]): void {
  if (v === undefined) out.push(criarProblema('obrigatorio', 'medida obrigatória', onde));
  else if ((literal(v) ?? 1) <= 0) out.push(criarProblema('faixa', 'medida precisa ser maior que zero', onde));
}

export function camposDoLaco(laco: unknown, onde: string, permiteIN: boolean): CampoExpressao[] {
  if (!ehObjeto(laco)) return [];
  const out: CampoExpressao[] = [];
  const add = (nome: string, valor: unknown, obrigatorio: boolean): void => {
    out.push({ onde: `${onde}.${nome}`, valor, obrigatorio, permiteIN });
  };
  comoArray<unknown>(laco.pontos).forEach((p, k) => {
    const par = comoArray<unknown>(p);
    add(`pontos[${k}][0]`, par[0], true);
    add(`pontos[${k}][1]`, par[1], true);
  });
  if (laco.centro !== undefined) comoArray<unknown>(laco.centro).forEach((v, j) => add(`centro[${j}]`, v, true));
  for (const nome of ['diametro', 'segmentos', 'largura', 'altura', 'raio']) if (laco[nome] !== undefined) add(nome, laco[nome], false);
  return out;
}

export function validarLaco(laco: unknown, onde: string, out: Problema[]): void {
  if (!ehObjeto(laco)) {
    out.push(criarProblema(laco === undefined ? 'obrigatorio' : 'tipo', 'contorno ausente ou inválido', onde));
    return;
  }
  if (laco.tipo === 'circulo') positivo(laco.diametro, `${onde}.diametro`, out);
  else if (laco.tipo === 'retangulo') {
    positivo(laco.largura, `${onde}.largura`, out);
    positivo(laco.altura, `${onde}.altura`, out);
  } else if (laco.tipo === 'pontos') {
    const pontos = comoArray<unknown>(laco.pontos);
    if (pontos.length < 3) out.push(criarProblema('faixa', `o contorno precisa de pelo menos 3 pontos (tem ${pontos.length})`, `${onde}.pontos`));
    if (pontos.length > LIMITES_CORPO.pontosPoligono) out.push(criarProblema('limite', `o contorno passa de ${LIMITES_CORPO.pontosPoligono} pontos`, `${onde}.pontos`));
    pontos.forEach((p, k) => {
      if (!Array.isArray(p) || p.length !== 2) out.push(criarProblema('tipo', 'ponto do contorno precisa de 2 coordenadas', `${onde}.pontos[${k}]`));
    });
  } else out.push(criarProblema('tipo', `contorno desconhecido “${texto(laco.tipo)}”`, onde));
}

export function validarContorno(perfil: Record<string, unknown>, onde: string, out: Problema[]): void {
  validarLaco(perfil.externo, `${onde}.externo`, out);
  const furos = comoArray<unknown>(perfil.furos);
  if (furos.length > LIMITES_CORPO.furosContorno) out.push(criarProblema('limite', `o contorno passa de ${LIMITES_CORPO.furosContorno} furos`, `${onde}.furos`));
  furos.forEach((f, k) => validarLaco(f, `${onde}.furos[${k}]`, out));
}

export function camposDoContorno(perfil: Record<string, unknown>, onde: string, permiteIN: boolean): CampoExpressao[] {
  return [
    ...camposDoLaco(perfil.externo, `${onde}.externo`, permiteIN),
    ...comoArray<unknown>(perfil.furos).flatMap((f, k) => camposDoLaco(f, `${onde}.furos[${k}]`, permiteIN)),
  ];
}

const MEDIDAS_GRELHA = ['espessura', 'margem', 'passo', 'abertura'] as const;
const OPCIONAIS_GRELHA = ['passoFileira', 'comprimentoFuro', 'angulo', 'inclinacao', 'travessas', 'larguraTravessa', 'arredondarArestas'] as const;

export function camposDaGrelha(forma: Record<string, unknown>, onde: string, permiteIN: boolean): CampoExpressao[] {
  const out = camposDoLaco(forma.contorno, `${onde}.contorno`, permiteIN);
  for (const nome of MEDIDAS_GRELHA) out.push({ onde: `${onde}.${nome}`, valor: forma[nome], obrigatorio: true, permiteIN });
  for (const nome of OPCIONAIS_GRELHA) {
    if (forma[nome] !== undefined) out.push({ onde: `${onde}.${nome}`, valor: forma[nome], obrigatorio: false, permiteIN });
  }
  return out;
}

export function validarGrelha(forma: Record<string, unknown>, onde: string, out: Problema[]): void {
  validarLaco(forma.contorno, `${onde}.contorno`, out);
  if (!PADROES.has(texto(forma.padrao))) out.push(criarProblema('tipo', `padrão de grelha desconhecido “${texto(forma.padrao)}”`, `${onde}.padrao`));
  for (const nome of MEDIDAS_GRELHA) positivo(forma[nome], `${onde}.${nome}`, out);
  const passo = literal(forma.passo);
  const abertura = literal(forma.abertura);
  if (passo !== undefined && abertura !== undefined && passo <= abertura) {
    out.push(criarProblema('faixa', 'o passo precisa ser maior que a abertura', `${onde}.passo`));
  }
}

export function validarSecoes(
  forma: Record<string, unknown>,
  onde: string,
  out: Problema[],
  validarPerfil: (perfil: unknown, onde: string, out: Problema[]) => void,
  temFuros: (perfil: unknown) => boolean,
): void {
  const secoes = comoArray<unknown>(forma.secoes);
  if (secoes.length < 2 || secoes.length > LIMITES_CORPO.secoes) {
    out.push(criarProblema('faixa', `a forma precisa de 2 a ${LIMITES_CORPO.secoes} seções (tem ${secoes.length})`, `${onde}.secoes`));
  }
  let anterior = -Infinity;
  secoes.forEach((s, k) => {
    const lugar = `${onde}.secoes[${k}]`;
    if (!ehObjeto(s)) {
      out.push(criarProblema('tipo', 'a seção precisa ser um objeto', lugar));
      return;
    }
    validarPerfil(s.perfil, `${lugar}.perfil`, out);
    if (temFuros(s.perfil)) out.push(criarProblema('tipo', 'as seções não aceitam furos (perfil oco)', `${lugar}.perfil`));
    const pos = literal(s.posicao);
    if (s.posicao === undefined) out.push(criarProblema('obrigatorio', 'posição da seção ausente', `${lugar}.posicao`));
    if (pos !== undefined) {
      if (pos <= anterior) out.push(criarProblema('faixa', 'cada seção precisa vir depois da anterior', `${lugar}.posicao`));
      anterior = pos;
    }
  });
}
