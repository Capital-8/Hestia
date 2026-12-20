import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Corpo, FormaCorpo, PapelCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { deEletrico, dimensao, familiaEletrica, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto, entradasDeEletroduto } from './eletricaEntradas.ts';
import { familiaLuminaria, parametroEspessura, parametroHInst } from './luminariasApoio.ts';
import { comprimento } from './novosApoio.ts';

/*
 * Apoio das peças elétricas que nasceram dos desenhos legados do conjunto padrão: dispositivos de parede, piso e teto,
 * luminárias de parede/teto e caixas. Eixos locais: X = largura (L), Y = profundidade (P), Z = altura (A). Nas peças de
 * parede que ocupam o ambiente a face da parede fica em y = 0 e o corpo em y = −P..0; nas placas com caixa traseira
 * embutida a frente fica em y < 0 e a caixa entra na parede até y = P. Medidas em mm; valores típicos de mercado (conferir).
 */

export const MATERIAL_ELETRICO_PADRAO = 'mat_eletro';
export const MATERIAL_CAIXA_PADRAO = 'mat_cinza_quadro';
export const MATERIAL_METAL_PADRAO = 'mat_metal';
export const MATERIAL_VIDRO_PADRAO = 'mat_vidro';
export const MATERIAL_PRETO_PADRAO = 'mat_preto';
export const MATERIAL_CROMADO_PADRAO = 'mat_cromado';

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];

export function corpoPeca(
  id: string,
  nome: string,
  papel: PapelCorpo,
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  vazio = false,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(vazio ? { vazio: true } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/** Retângulo de frente para a parede: centro (x, z), face em `y`, profundidade `comp` para +Y. */
export function paredeRetangulo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  largura: string,
  altura: string,
  comp: string,
  material: string,
  raio = '3',
): Corpo {
  return corpoPeca(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio }, comprimento: comp },
    [x, y, z],
    material,
    FACE,
  );
}

/** Círculo de frente para a parede: centro (x, z), face em `y`, profundidade `comp` para +Y. */
export function paredeCirculo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  diametro: string,
  comp: string,
  material: string,
  segmentos = '16',
): Corpo {
  return corpoPeca(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: comp },
    [x, y, z],
    material,
    FACE,
  );
}

/** Retângulo horizontal (piso/teto): centro (x, y), base em `z`, altura `altura`. */
export function planoRetangulo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  largura: string,
  profundidade: string,
  altura: string,
  material: string,
  raio = '3',
): Corpo {
  return corpoPeca(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura: profundidade, raioCanto: raio }, comprimento: altura },
    [x, y, z],
    material,
  );
}

/** Círculo horizontal (piso/teto): centro (x, y), base em `z`, altura `altura`. */
export function planoCirculo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  diametro: string,
  altura: string,
  material: string,
  segmentos = '16',
): Corpo {
  return corpoPeca(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: altura },
    [x, y, z],
    material,
  );
}

/** Parâmetro de altura de instalação (piso → base) para peças de parede/piso. */
export function alturaInstalacao(padrao: number, max = 4000): Parametro {
  return comprimento('hInst', 'Altura de instalação (piso → base)', padrao, 0, max, 10);
}

/** Parâmetros comuns de dispositivo de parede/piso: DN, De, L, A, P, hInst, potência e tensão. */
export function parametrosDispositivo(L: number, A: number, P: number, hInst: number, potencia: number, maxH = 4000, dns: readonly number[] = [20, 25]): Parametro[] {
  return [
    parametroDnEletrico(dns, 20),
    deEletrico(),
    dimensao('L', 'Largura', L),
    dimensao('A', 'Altura', A),
    dimensao('P', 'Profundidade', P),
    alturaInstalacao(hInst, maxH),
    parametroPotencia(potencia),
    parametroTensao(),
  ];
}

/** Ligações de dispositivo de parede: força e eletroduto pelo fundo (+Y) e entradas laterais, topo e base. */
export function ligacoesParede(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P', 'hInst + A / 2'], ['0', '1', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P', 'hInst'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'topo', 'base'], 'hInst + A / 2', 'hInst', 'hInst + A'),
  ];
}

/**
 * Ligações de peça de parede que ocupa o ambiente (corpo em y = −P..0, face da parede em y = 0): força e eletroduto saem do
 * fundo em y = 0 para +Y (para dentro da parede) e as entradas laterais, de topo e de base ficam no meio da profundidade.
 */
export function ligacoesParedeSala(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', '0', 'hInst + A / 2'], ['0', '1', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', '0', 'hInst'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'topo', 'base'], 'hInst + A / 2', 'hInst', 'hInst + A', '-P / 2'),
  ];
}

/** Ligações de dispositivo de piso: força no topo, eletroduto pela base e entradas laterais/frente. */
export function ligacoesPiso(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P / 2', 'hInst + A'], ['0', '0', '1'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P / 2', 'hInst'], ['0', '0', '-1'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'frente'], 'hInst + A / 2', 'hInst', 'hInst + A'),
  ];
}

/**
 * Ligações de dispositivo de teto (referência z = 0 na face do teto): força no topo e eletroduto lateral/fundo.
 * `recuo` (mm) desloca as faces laterais/frente/fundo para dentro quando o corpo visível é menor que L × P.
 */
export function ligacoesTeto(recuo = 0): Ligacao[] {
  if (recuo === 0) {
    return [
      ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P / 2', 'A'], ['0', '0', '1'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
      ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P', 'A / 2'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
      ...entradasDeEletroduto(['esq', 'dir', 'frente'], 'A / 2', '0', 'A'),
    ];
  }
  const r = String(recuo);
  const x1 = `L - ${r}`;
  const y1 = `P - ${r}`;
  const diametro = { diametro: diametroEntradaEletroduto() };
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P / 2', 'A'], ['0', '0', '1'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', y1, 'A / 2'], ['0', '1', '0'], diametro),
    ligacaoEletrica('eletroduto_esq', 'Entrada de eletroduto: esquerda (CONFERIR)', 'eletroduto', [r, 'P / 2', 'A / 2'], ['-1', '0', '0'], diametro),
    ligacaoEletrica('eletroduto_dir', 'Entrada de eletroduto: direita (CONFERIR)', 'eletroduto', [x1, 'P / 2', 'A / 2'], ['1', '0', '0'], diametro),
    ligacaoEletrica('eletroduto_frente', 'Entrada de eletroduto: frente (CONFERIR)', 'eletroduto', ['L / 2', r, 'A / 2'], ['0', '-1', '0'], diametro),
  ];
}

/** Entradas de eletroduto de caixa de piso (embutida abaixo do piso, com a tampa em z = hInst): 4 laterais e fundo. */
export function ligacoesCaixaPiso(): Ligacao[] {
  return [
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P / 2', 'hInst - A'], ['0', '0', '-1'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'frente', 'tras'], 'hInst - A / 2', 'hInst - A', 'hInst'),
  ];
}

/** Símbolo de planta retangular simples (fallback quando o conjunto ativo não tem desenho). */
export function simboloRetangular(texto: string): Simbolo2D {
  return simboloPlanta([
    { tipo: 'polilinha', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], fechada: true },
    { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: `"${texto}"`, altura: 'min(L, P) * 0.3' },
  ]);
}

/** Símbolo de planta circular simples (fallback quando o conjunto ativo não tem desenho). */
export function simboloCircular(texto: string): Simbolo2D {
  return simboloPlanta([
    { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.35' },
    { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: `"${texto}"`, altura: 'min(L, P) * 0.3' },
  ]);
}

/** Símbolo de planta retangular para peça de parede do lado da sala (retângulo L × P em y = −P..0). */
export function simboloRetangularParede(texto: string): Simbolo2D {
  return simboloPlanta([
    { tipo: 'polilinha', pontos: [['0', '0'], ['L', '0'], ['L', '0 - P'], ['0', '0 - P']], fechada: true },
    { tipo: 'texto', posicao: ['L / 2', '0 - P / 2'], texto: `"${texto}"`, altura: 'min(L, P) * 0.3' },
  ]);
}

/** Símbolo de planta circular para peça de parede do lado da sala (centro em y = −P / 2). */
export function simboloCircularParede(texto: string): Simbolo2D {
  return simboloPlanta([
    { tipo: 'circulo', centro: ['L / 2', '0 - P / 2'], raio: 'min(L, P) * 0.35' },
    { tipo: 'texto', posicao: ['L / 2', '0 - P / 2'], texto: `"${texto}"`, altura: 'min(L, P) * 0.3' },
  ]);
}

function simboloPlanta(primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
}

export interface DadosPecaEletrica {
  id: string;
  nome: string;
  categoria: 'dispositivo_eletrico' | 'luminaria';
  descricao: string;
  hospedagem: 'parede' | 'nivel';
  parametros: Parametro[];
  corpos: Corpo[];
  ligacoes: Ligacao[];
  ifc: NonNullable<Familia['ifc']>;
  tipos: Tipo[];
  tipoPadrao: string;
  simbolos: Simbolo2D[];
  montagemTeto?: Familia['montagemTeto'];
}

/** Família nova de dispositivo ou luminária, com disciplina elétrica e opcionalmente fixação de teto. */
export function criarPecaEletrica(d: DadosPecaEletrica): Familia {
  if (d.categoria === 'luminaria') {
    const base = familiaLuminaria({
      id: d.id,
      nome: d.nome,
      descricao: d.descricao,
      hospedagem: d.hospedagem,
      parametros: d.parametros,
      corpos: d.corpos,
      ligacoes: d.ligacoes,
      tipos: d.tipos,
      simbolos: d.simbolos,
    });
    return {
      ...base,
      ifc: d.ifc,
      ...(d.montagemTeto ? { montagemTeto: d.montagemTeto } : {}),
    };
  }
  const base = familiaEletrica({
    id: d.id,
    nome: d.nome,
    categoria: d.categoria,
    descricao: d.descricao,
    hospedagem: d.hospedagem,
    parametros: d.parametros,
    corpos: d.corpos,
    ligacoes: d.ligacoes,
    ifc: d.ifc,
    tipos: d.tipos,
    tipoPadrao: d.tipoPadrao,
    simbolos: d.simbolos,
  });
  return { ...base, ...(d.montagemTeto ? { montagemTeto: d.montagemTeto } : {}) };
}

/** Tipos por DN das peças novas, com dimensões e altura de instalação fixas por tipo. */
export function tiposPeca(opcoes: readonly number[], valores: Record<string, number>): Tipo[] {
  return opcoes.map((dn) => ({ id: `dn${dn}`, nome: `DN ${dn}`, valores: { DN: dn, ...valores } }));
}

/** Parâmetros de luminária/dispositivo novo de teto: DN, De, L, A, P, potência e tensão (sem hInst: usa montagemTeto). */
export function parametrosLuminaria(L: number, A: number, P: number, potencia: number): Parametro[] {
  return [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', L),
    dimensao('A', 'Altura', A),
    dimensao('P', 'Profundidade', P),
    parametroPotencia(potencia),
    parametroTensao(),
  ];
}

/** Parâmetros de caixa/dispositivo novo de piso: DN, De, L, A, P e hInst. */
export function parametrosCaixaEletrica(L: number, A: number, P: number, hInst = 0): Parametro[] {
  return [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', L),
    dimensao('A', 'Altura', A),
    dimensao('P', 'Profundidade', P),
    alturaInstalacao(hInst, 500),
  ];
}

export { parametrosLuminaria as parametrosDispositivoTeto };

/** Parâmetros de luminária nova de parede: como a de teto, com altura de instalação hInst. */
export function parametrosLuminariaParede(L: number, A: number, P: number, hInst: number, potencia: number): Parametro[] {
  return [...parametrosLuminaria(L, A, P, potencia), parametroHInst(hInst, 4000), parametroEspessura()];
}

/** Tipos de luminária nova: DN 20 e 25 com as mesmas medidas e potência. */
export function tiposLuminariaNova(valores: Record<string, number>): Tipo[] {
  return [20, 25].map((dn) => ({ id: `dn${dn}`, nome: `DN ${dn}`, valores: { DN: dn, ...valores } }));
}

/** Ligações de luminária de parede do lado da sala: força e eletroduto pelo fundo e entradas laterais, topo e base. */
export const ligacoesLuminariaParede = ligacoesParedeSala;

export { tiposDn };

const FACE_PISO: Ponto3 = ['-90', '0', '0'];
const RX90_PISO: Ponto3 = ['90', '0', '0'];
const RY_POS_PISO: Ponto3 = ['0', '90', '0'];
const RY_NEG_PISO: Ponto3 = ['0', '-90', '0'];

/** Caixa de piso embutida abaixo do piso: fundo, parede, tampa parafusada e buchas nas 4 laterais e no fundo. */
export function corposCaixaPassagemPiso(materiais: { caixa: string; tampa: string; cromado: string }): Corpo[] {
  const { caixa: CZ, tampa: EL, cromado: CR } = materiais;
  const saida: Corpo[] = [
    corpoPeca('fundo', 'Fundo da caixa de piso', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '4' }, comprimento: '3' }, ['L / 2', 'P / 2', 'hInst - A'], CZ),
    corpoPeca('parede', 'Parede da caixa de piso', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: '3' }, comprimento: 'A - 11' }, ['L / 2', 'P / 2', 'hInst - A + 3'], CZ),
    corpoPeca('tampa', 'Tampa parafusada', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '4' }, comprimento: '8' }, ['L / 2', 'P / 2', 'hInst - 8'], EL),
  ];
  for (const [k, px, py] of [['p1', '14', '14'], ['p2', 'L - 14', '14'], ['p3', '14', 'P - 14'], ['p4', 'L - 14', 'P - 14']] as const) {
    saida.push(corpoPeca(k, `Parafuso ${k}`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '8', segmentos: '10' }, comprimento: '2' }, [px, py, 'hInst - 2'], CR));
  }
  const D = diametroEntradaEletroduto();
  const bucha = (id: string, origem: Ponto3, rotacao?: Ponto3): Corpo => corpoPeca(id, `Bucha ${id}`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `(${D}) + 7`, diametroInterno: D, segmentos: '16' }, comprimento: '4' }, origem, CZ, rotacao);
  saida.push(
    bucha('bucha_esq', ['0', 'P / 2', 'hInst - A / 2'], RY_POS_PISO),
    bucha('bucha_dir', ['L', 'P / 2', 'hInst - A / 2'], RY_NEG_PISO),
    bucha('bucha_frente', ['L / 2', '0', 'hInst - A / 2'], FACE_PISO),
    bucha('bucha_tras', ['L / 2', 'P', 'hInst - A / 2'], RX90_PISO),
    bucha('bucha_fundo', ['L / 2', 'P / 2', 'hInst - A']),
  );
  return saida;
}

