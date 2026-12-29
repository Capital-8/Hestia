import type { Corpo, FormaCorpo, PapelCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Corpos paramétricos das caixas e do disjuntor de entrada de energia (ficha elet-medicao). Eixos locais: X largura (L),
 * Y profundidade (P), Z altura (A). Na caixa de medição a face frontal fica em `yFront` (0 no embutir e −P no sobrepor),
 * derivado de `montagem`; o corpo cresce para +Y a partir dela. Nas demais peças de parede de sobrepor a face da parede fica em
 * y = 0 e o corpo ocupa a sala (y = −P..0). Materiais vêm dos apelidos da biblioteca única do projeto. Medidas típicas (conferir).
 */

const GALV = 'mat_aco_galvanizado';
const PVC = 'mat_pvc_cinza';
const VIDRO = 'mat_vidro';
const CROM = 'mat_cromado';
const PRETO = 'mat_preto';
const COBRE = 'mat_cobre';
const ELE = 'mat_eletro';
const LAT = 'mat_latao';

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];
const RY_POS: Ponto3 = ['0', '90', '0'];

function corpo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extra: Partial<Corpo> = {},
): Corpo {
  return { id, nome, papel, forma, quadro: { origem, ...(rotacao ? { rotacao } : {}) }, material, detalhe3d: MEDIO_FINO, ...extra };
}

function retangulo(largura: string, altura: string, raio = '4'): FormaCorpo {
  return { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio }, comprimento: '1' };
}

function placa(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, largura: string, altura: string, comp: string, material: string, raio = '4', rotacao: Ponto3 = FACE, extra: Partial<Corpo> = {}): Corpo {
  const base = retangulo(largura, altura, raio);
  if (base.tipo === 'extrusao') base.comprimento = comp;
  return corpo(id, nome, papel, base, [x, y, z], material, rotacao, extra);
}

function anelFace(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, largura: string, altura: string, esp: string, comp: string, material: string, rotacao: Ponto3 = FACE): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura, altura, espessura: esp, raioCanto: '6' }, comprimento: comp }, [x, y, z], material, rotacao);
}

function cilindro(id: string, nome: string, papel: PapelCorpo, x: string, y: string, z: string, diametro: string, comp: string, material: string, rotacao?: Ponto3, segmentos = '14', extra: Partial<Corpo> = {}): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: comp }, [x, y, z], material, rotacao, extra);
}

/** Caixa de medição monofásica/bifásica/trifásica: chapa, porta com visor e fecho, dobradiças, barramento e knockouts em relevo. */
export function corposCaixaMedicao031(): Corpo[] {
  const yf = 'yFront';
  const zc = 'z0 + A / 2';
  return [
    anelFace('caixaParede', 'Parede da caixa de medição', 'corpo', 'L / 2', `${yf} + e`, zc, 'L', 'A', 'e', 'P - 2 * e', GALV),
    placa('fundo', 'Fundo da caixa de medição', 'corpo', 'L / 2', `${yf} + P - e`, zc, 'L', 'A', 'e', GALV, '8'),
    anelFace('moldura', 'Moldura da porta', 'tampa', 'L / 2', yf, zc, 'L - 16', 'A - 16', '12', '4', GALV),
    placa('visor', 'Visor transparente da porta', 'visor', 'L / 2', `${yf} + 1`, zc, 'L - 44', 'A - 44', '2', VIDRO, '4'),
    placa('fecho', 'Fecho da porta', 'generico', 'L - 30', yf, zc, '18', '46', '8', CROM, '4'),
    cilindro('dobradica', 'Dobradiça da porta', 'generico', 'e + 12', `${yf} + 1`, 'z0 + (i == 1 ? A * 0.22 : A * 0.78)', '9', '10', CROM, FACE, '10', { repetir: '2' }),
    placa('barramento', 'Barramento interno', 'perfil', 'L / 2', `${yf} + P * 0.55`, 'z0 + A * 0.24', 'L * 0.42', '8 * fases', '6', COBRE, '2'),
    cilindro('nocauteTopo', 'Knockout superior em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.75', `${yf} + P / 2`, 'z0 + A - 1', 'dEntrada', '3', GALV, undefined, '14', { repetir: '2' }),
    cilindro('nocauteBase', 'Knockout inferior em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.75', `${yf} + P / 2`, 'hInst', 'dEntrada', '3', GALV, undefined, '14', { repetir: '2' }),
    cilindro('nocauteEsq', 'Knockout lateral esquerdo em relevo', 'generico', '-2', `${yf} + P / 2`, 'z0 + (i == 1 ? A * 0.32 : A * 0.68)', 'dEntrada * 0.75', '2', GALV, RY_POS, '14', { repetir: '2' }),
    cilindro('nocauteDir', 'Knockout lateral direito em relevo', 'generico', 'L', `${yf} + P / 2`, 'z0 + (i == 1 ? A * 0.32 : A * 0.68)', 'dEntrada * 0.75', '2', GALV, RY_POS, '14', { repetir: '2' }),
  ];
}

/** Caixa de passagem de entrada em PVC cinza, de sobrepor: fundo em y = 0, corpo até −P, tampa, parafusos e knockouts. */
export function corposCaixaPassagemEntrada031(): Corpo[] {
  return [
    placa('tampa', 'Tampa da caixa de passagem', 'tampa', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'e', PVC, '6'),
    anelFace('parede', 'Corpo da caixa de passagem', 'corpo', 'L / 2', '0 - P + e', 'hInst + A / 2', 'L', 'A', 'e', 'P - 2 * e', PVC),
    placa('fundo', 'Fundo da caixa de passagem', 'corpo', 'L / 2', '0 - e', 'hInst + A / 2', 'L', 'A', 'e', PVC, '6'),
    cilindro('parafusos', 'Parafuso da tampa', 'generico', 'i == 1 || i == 3 ? L * 0.16 : L * 0.84', '0 - P - 2', 'hInst + (i == 1 || i == 2 ? A * 0.84 : A * 0.16)', '8', '2', CROM, FACE, '10', { repetir: '4' }),
    cilindro('nocauteTopo', 'Knockout superior em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.7', '0 - P / 2', 'hInst + A', 'dEntrada', '3', PVC, undefined, '14', { repetir: '2' }),
    cilindro('nocauteBase', 'Knockout inferior em relevo', 'generico', 'i == 1 ? L * 0.3 : L * 0.7', '0 - P / 2', 'hInst', 'dEntrada', '3', PVC, undefined, '14', { repetir: '2' }),
    cilindro('nocauteEsq', 'Knockout lateral esquerdo em relevo', 'generico', '-2', '0 - P / 2', 'hInst + A / 2', 'dEntrada', '2', PVC, RY_POS, '14'),
    cilindro('nocauteDir', 'Knockout lateral direito em relevo', 'generico', 'L', '0 - P / 2', 'hInst + A / 2', 'dEntrada', '2', PVC, RY_POS, '14'),
  ];
}

/** Disjuntor de entrada: corpo branco, moldura frontal, alavanca, bornes de latão e contatos no topo e na base. */
export function corposDisjuntorEntrada031(): Corpo[] {
  return [
    anelFace('frente', 'Moldura frontal do disjuntor', 'tampa', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', '5', '6', ELE, FACE),
    placa('corpo', 'Corpo do disjuntor', 'corpo', 'L / 2', '6 - P', 'hInst + A / 2', 'L', 'A', 'P - 6', ELE, '3'),
    placa('alavanca', 'Alavanca do disjuntor', 'generico', 'L / 2', '0 - P', 'hInst + A * 0.58', 'L * 0.35', 'A * 0.22', '8', PRETO, '3'),
    placa('bornes', 'Borne de ligação', 'generico', 'L / 2', '0 - P', 'hInst + (i == 1 ? A * 0.88 : A * 0.12)', 'L * 0.28', 'A * 0.08', '3', LAT, '2', FACE, { repetir: '2' }),
  ];
}

/** Caixa de inspeção de aterramento em PVC cinza com tampa parafusada, barra de cobre e conector da haste. */
export function corposCaixaInspecaoAterramento031(): Corpo[] {
  return [
    placa('tampa', 'Tampa da caixa de inspeção', 'tampa', 'L / 2', '0', 'hInst + A / 2', 'L', 'A', 'e', PVC, '8'),
    anelFace('parede', 'Parede da caixa de inspeção', 'corpo', 'L / 2', 'e', 'hInst + A / 2', 'L', 'A', 'e', 'P - 2 * e', PVC),
    placa('fundo', 'Fundo da caixa de inspeção', 'corpo', 'L / 2', 'P - e', 'hInst + A / 2', 'L', 'A', 'e', PVC, '8'),
    placa('puxador', 'Puxador da tampa', 'generico', 'L / 2', '-2', 'hInst + A * 0.86', '50', '12', '4', PRETO, '4'),
    cilindro('parafusos', 'Parafuso da tampa', 'generico', 'i == 1 || i == 3 ? L * 0.16 : L * 0.84', '-2', 'hInst + (i == 1 || i == 2 ? A * 0.84 : A * 0.16)', '8', '2', CROM, FACE, '10', { repetir: '4' }),
    placa('barraCobre', 'Barra de cobre interna', 'perfil', 'L / 2', 'P - e - 5', 'hInst + A / 2', '30', 'A * 0.55', '5', COBRE, '2'),
    cilindro('conectorHaste', 'Conector da haste de aterramento', 'generico', 'L / 2', 'P / 2', 'hInst + e', '36', '24', COBRE, undefined, '12'),
  ];
}

