import type { Corpo, FormaCorpo, PapelCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Corpos paramétricos do medidor eletrônico, do quadro geral de baixa tensão, da haste de aterramento e do eletroduto de
 * entrada (pontalete, curva e ponteira), ficha elet-medicao. Eixos locais: X largura (L), Y profundidade (P), Z altura (A).
 * Peças de parede de sobrepor: face da parede em y = 0 e corpo na sala (y = −P..0); peças verticais: eixo Z. Materiais da biblioteca única do projeto.
 */

const MED = 'mat_cinza_medidor';
const LCD = 'mat_lcd';
const CINZA = 'mat_cinza_quadro';
const PVC = 'mat_pvc_cinza';
const VIDRO = 'mat_vidro';
const PRETO = 'mat_preto';
const CROM = 'mat_cromado';
const LAT = 'mat_latao';
const COBRE = 'mat_cobre';
const GALV = 'mat_aco_galvanizado';

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];
const RX90: Ponto3 = ['90', '0', '0'];

function corpo(id: string, nome: string, papel: PapelCorpo, forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, extra: Partial<Corpo> = {}): Corpo {
  return { id, nome, papel, forma, quadro: { origem, ...(rotacao ? { rotacao } : {}) }, material, detalhe3d: MEDIO_FINO, ...extra };
}

function placa(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, largura: string, altura: string, comp: string, material: string, raio = '4', extra: Partial<Corpo> = {}): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio }, comprimento: comp }, [x, y, z], material, FACE, extra);
}

function anelFace(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, largura: string, altura: string, esp: string, comp: string, material: string): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura, altura, espessura: esp, raioCanto: '6' }, comprimento: comp }, [x, y, z], material, FACE);
}

function cilindro(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, diametro: string, comp: string, material: string, rotacao?: Ponto3, segmentos = '12', extra: Partial<Corpo> = {}): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: comp }, [x, y, z], material, rotacao, extra);
}

/** Medidor eletrônico de parede: corpo cinza claro, moldura frontal, mostrador LCD opaco, base de bornes e selo. */
export function corposMedidorEletronico031(): Corpo[] {
  return [
    anelFace('moldura', 'Moldura frontal do medidor', 'tampa', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', '12', '4', MED),
    placa('corpo', 'Corpo do medidor eletrônico', 'corpo', 'L / 2', '4 - P', 'hInst + A / 2', 'L', 'A', 'P - 4', MED, '10'),
    placa('lcd', 'Mostrador LCD', 'visor', 'L / 2', '1 - P', 'hInst + A * 0.68', 'L * 0.62', 'A * 0.30', '2', LCD, '4'),
    placa('baseBornes', 'Base de bornes do medidor', 'generico', 'L / 2', '1 - P', 'hInst + A * 0.16', 'L - 34', 'A * 0.20', '4', PRETO, '3'),
    placa('bornes', 'Borne do medidor', 'generico', 'L / 2 + (i - 2.5) * L * 0.17', '0 - P', 'hInst + A * 0.16', 'L * 0.09', 'A * 0.07', '3', LAT, '2', { repetir: '4' }),
    cilindro('selo', 'Selo do medidor', 'generico', 'L - 8', '0 - P', 'hInst + A * 0.16', '10', '3', CROM, FACE, '10'),
  ];
}

/** Quadro geral de baixa tensão: caixa, porta com visor, fecho, dobradiças, barramentos, disjuntores gerais e knockouts. */
export function corposQuadroGeralQGBT031(): Corpo[] {
  const zc = 'hInst + A / 2';
  return [
    anelFace('caixaParede', 'Parede da caixa do quadro geral', 'corpo', 'L / 2', 'e - P', zc, 'L', 'A', 'e', 'P - 2 * e', CINZA),
    placa('fundo', 'Fundo do quadro geral', 'corpo', 'L / 2', '0 - e', zc, 'L', 'A', 'e', CINZA, '8'),
    anelFace('moldura', 'Moldura frontal do quadro geral', 'tampa', 'L / 2', '0 - P', zc, 'L', 'A', '16', 'e', CINZA),
    placa('visor', 'Visor da porta do quadro geral', 'visor', 'L / 2', '1 - P', zc, 'L - 40', 'A - 40', '2', VIDRO, '8'),
    placa('fecho', 'Fecho da porta do quadro geral', 'generico', 'L - 28', '0 - P', zc, '16', '70', '10', PRETO, '4'),
    cilindro('dobradica', 'Dobradiça do quadro geral', 'generico', '6', '0 - P', 'hInst + (i == 1 ? A * 0.22 : A * 0.78)', '10', '12', CROM, FACE, '10', { repetir: '2' }),
    placa('barramentoFase', 'Barramento de fase', 'perfil', 'L / 2', 'P * 0.42 - P', 'hInst + A * (0.68 - (i - 1) * 0.14)', 'L * 0.62', '12', '8', COBRE, '2', { repetir: '3' }),
    placa('barramentoNeutro', 'Barramento de neutro e terra', 'perfil', 'L / 2', 'P * 0.58 - P', 'hInst + A * (0.16 + (i - 1) * 0.07)', 'L * 0.5', '10', '8', LAT, '2', { repetir: '2' }),
    placa('disjuntorGeral', 'Disjuntor geral', 'corpo', '80 + (i - 0.5) * passoDisj', 'P * 0.18 - P', 'hInst + A * 0.34', 'larguraDisj', 'A * 0.16', 'P * 0.18', CINZA, '4', { repetir: 'qtdDisjuntores' }),
    placa('alavancaDisjuntor', 'Alavanca do disjuntor geral', 'generico', '80 + (i - 0.5) * passoDisj', 'P * 0.18 - 4 - P', 'hInst + A * 0.34', 'larguraDisj * 0.5', 'A * 0.04', '4', PRETO, '2', { repetir: 'qtdDisjuntores' }),
    cilindro('nocauteTopo', 'Knockout superior do quadro geral em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.7', '0 - P / 2', 'hInst + A - 1', '32', '3', CINZA, undefined, '12', { repetir: '2' }),
    cilindro('nocauteBase', 'Knockout inferior do quadro geral em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.7', '0 - P / 2', 'hInst', '32', '3', CINZA, undefined, '12', { repetir: '2' }),
  ];
}

/** Haste de aterramento de cobre: ponta cônica, haste cilíndrica vertical e conector no topo. */
export function corposHasteAterramento031(): Corpo[] {
  return [
    corpo('ponta', 'Ponta da haste de cobre', 'corpo', { tipo: 'transicao', perfilA: { tipo: 'circulo', diametro: 'max(2, L * 0.15)', segmentos: '10' }, perfilB: { tipo: 'circulo', diametro: 'L', segmentos: '10' }, comprimento: '60' }, ['L / 2', 'P / 2', '0'], COBRE),
    cilindro('haste', 'Haste de cobre', 'corpo', 'L / 2', 'P / 2', '60', 'L', 'A - 60', COBRE, undefined, '12'),
    cilindro('conector', 'Conector de latão da haste', 'generico', 'L / 2', 'P / 2', 'A - 50', 'L * 1.55', '30', LAT, undefined, '10'),
    cilindro('tampa', 'Tampa do conector da haste', 'generico', 'L / 2', 'P / 2', 'A - 20', 'L * 1.2', '20', CROM, undefined, '10'),
  ];
}

/** Pontalete de entrada: tubo vertical de PVC cinza com abraçadeira metálica. */
export function corposPontaleteEntrada031(): Corpo[] {
  return [
    corpo('tubo', 'Tubo do pontalete de entrada', 'tubo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e', segmentos: '16' }, comprimento: 'A' }, ['L / 2', 'P / 2', '0'], PVC),
    corpo('abracadeira', 'Abraçadeira do pontalete', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e', segmentos: '16' }, comprimento: '20' }, ['L / 2', 'P / 2', 'A * 0.5'], GALV),
  ];
}

/** Curva de entrada de 90°: varredura do anel do eletroduto no plano XZ, de A(0,0,0) a B(Rc,0,Rc). */
export function corposCurvaEntrada031(): Corpo[] {
  return [
    corpo('curva', 'Curva de entrada do eletroduto', 'conexao', {
      tipo: 'varredura',
      perfil: { tipo: 'anel', diametroExterno: 'P', diametroInterno: 'P - 2 * e', segmentos: '16' },
      caminho: { pontos: [['0', '0', '0'], ['0', '0', 'Rc'], ['Rc', '0', 'Rc']], raios: ['Rc'], segmentosPorCurva: '8' },
    }, ['0', '0', '0'], PVC),
  ];
}

/** Ponteira de entrada: tubo, tampa arredondada, aro de reforço e bico lateral de saída do cabo. */
export function corposPonteiraEntrada031(): Corpo[] {
  return [
    corpo('tubo', 'Tubo da ponteira de entrada', 'tubo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e', segmentos: '16' }, comprimento: 'A * 0.78' }, ['L / 2', 'P / 2', '0'], PVC),
    corpo('tampa', 'Tampa arredondada da ponteira', 'corpo', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['L / 2', '0'], ['L / 2', 'A * 0.04'], ['L * 0.32', 'A * 0.14'], ['0', 'A * 0.22']] },
      angulo: '360',
      segmentos: '16',
    }, ['L / 2', 'P / 2', 'A * 0.78'], PVC),
    corpo('aroBase', 'Aro de reforço da ponteira', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e', segmentos: '16' }, comprimento: '12' }, ['L / 2', 'P / 2', '0'], GALV),
    cilindro('bico', 'Bico de saída da ponteira', 'conexao', 'L / 2', 'P * 0.9', 'A * 0.48', 'L * 0.62', 'P * 0.9', PVC, RX90, '14'),
    cilindro('nocauteBase', 'Entrada inferior da ponteira em relevo', 'generico', 'L / 2', 'P / 2', '0', 'L * 0.75', '3', GALV, undefined, '12'),
  ];
}
