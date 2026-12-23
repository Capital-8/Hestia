import type { Familia } from '../tipos.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { dimensao } from './eletricaApoio.ts';
import {
  MATERIAL_DRIVER,
  corpoAux,
  corpoDifusor,
  corpoLuminaria,
  corposLampadas,
  circuloPerfil,
  familiaLuminaria,
  ligacaoSoquete,
  ligacoesLuminaria,
  parametroEspessura,
  parametroHInst,
  parametroLampada,
  parametrosComuns,
  parametrosFotometria,
  retanguloPerfil,
  simboloLinear,
  simboloParede,
  tiposLuminaria,
} from './luminariasApoio.ts';
import { MATERIAL_BOJO_TRANSLUCIDO } from './lampadasMateriais.ts';
import { LUMINARIAS_TETO, LUMINARIAS_TETO_NOVAS } from './luminariasTeto.ts';
import { blocoY, blocoZ } from './luminariasExtras031Apoio.ts';

/*
 * Luminárias de parede e linear (ficha F6). A arandela é uma caixa que ocupa o ambiente (y = −P..0), com a face da parede
 * em y = 0 e o difusor na face da sala em y = −P, na convenção da hospedagem de parede: a alimentação sai do fundo em y = 0
 * para +Y (para dentro da parede) e a altura de instalação `hInst` é a base. A fita linear é uma extrusão de seção `A × P`
 * girada 90° em Y, para ficar horizontal ao longo de +X; o difusor é uma faixa na face inferior. Valores típicos, CONFERIR.
 * A arandela usa hospedagem `parede` (existe no contrato); a linear é `nivel` (teto), pela mesma lacuna das de teto.
 */

/** Perfil elíptico centrado (polígono de `n` lados), usado na cúpula da arandela. */
function perfilElipse(w: string, h: string, n = 20): Perfil {
  const pontos: Array<[string, string]> = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    pontos.push([`(${w}) * ${(Math.cos(a) / 2).toFixed(6)}`, `(${h}) * ${(Math.sin(a) / 2).toFixed(6)}`]); // units-ok: expressão geométrica paramétrica
  }
  return { tipo: 'poligono', pontos };
}

/** Profundidade da cúpula (mm): curva o suficiente para ler como arandela e nunca menor que 52 mm. */
// Funda o bastante para o bulbo (raio 30, em y = −P/2) ficar todo dentro dela.
const E_DIF_ARANDELA = 'max(52, min(P - 18, P * 0.82))';
/** Face traseira da cúpula (perto da placa) e comprimento do braço curto até y = −6. */
const Y_BACK_ARANDELA = `0 - P + (${E_DIF_ARANDELA})`;
const DEPTH_BRACO_ARANDELA = `P - (${E_DIF_ARANDELA}) - 6`;

/** Arandela de parede: placa fina na parede (y = −6..0), braço curto, cúpula difusora oval curva em material de luz e tampas pequenas. */
export const FAMILIA_ARANDELA: Familia = familiaLuminaria({
  id: 'fam_luminaria_arandela',
  nome: 'Arandela de parede (por lâmpada)',
  descricao: 'Arandela de parede de largura L, altura A e profundidade P (y = −P..0): placa de fixação fina contra a parede, braço curto, cúpula difusora oval curva em material de luz, tampas pequenas e soquete visível, a partir da altura de instalação hInst. Alimentação saindo do fundo, na face da parede. CONFERIR dimensões e fotometria.',
  hospedagem: 'parede',
  parametros: [...parametrosComuns(), dimensao('L', 'Largura', 120, 600), dimensao('A', 'Altura', 180, 600), dimensao('P', 'Profundidade', 100, 300), parametroHInst(1900, 2500), parametroEspessura(), parametroLampada('a60'), ...parametrosFotometria(6, 300, 3000)],
  corpos: [
    blocoY('placa', 'Placa de fixação', 'corpo', 'L * 0.72', 'A * 0.76', '6', 'L / 2', '-6', 'hInst + A / 2', 'comp_branco_eletrico', {}, 'min(L, A) * 0.12'),
    blocoY('braco', 'Braço curto', 'corpo', 'min(L, P) * 0.24', 'min(L, P) * 0.24', DEPTH_BRACO_ARANDELA, 'L / 2', Y_BACK_ARANDELA, 'hInst + A / 2', 'comp_pvc_branco_fosco', {}, 'min(L, P) * 0.06'),
    blocoZ('tampaBase', 'Tampa inferior', 'corpo', 'L * 0.36', 'min(28, P * 0.35)', '16', 'L / 2', '0 - P * 0.55', 'hInst', 'comp_pvc_branco_fosco', {}, '4'),
    blocoZ('tampaTopo', 'Tampa superior', 'corpo', 'L * 0.36', 'min(28, P * 0.35)', '16', 'L / 2', '0 - P * 0.55', 'hInst + A - 16', 'comp_pvc_branco_fosco', {}, '4'),
    corpoAux('difusor', 'Cúpula difusora', 'visor', { tipo: 'transicao', perfilA: perfilElipse('L', 'A'), perfilB: perfilElipse('L * 0.62', 'A * 0.78'), comprimento: E_DIF_ARANDELA }, { origem: ['L / 2', Y_BACK_ARANDELA, 'hInst + A / 2'], rotacao: ['90', '0', '0'] }, MATERIAL_BOJO_TRANSLUCIDO, { detalhe3d: ['medio', 'fino'] }),
    corpoAux('soquete', 'Soquete da arandela', 'generico', { tipo: 'extrusao', perfil: circuloPerfil('42', '16'), comprimento: '30' }, { origem: ['L / 2', '0 - P / 2', 'hInst + 8'] }, MATERIAL_DRIVER, { detalhe3d: ['medio', 'fino'] }),
    ...corposLampadas('arandela', {
      a60: { origem: ['L / 2', '0 - P / 2', 'hInst + 8'] },
      gu10: { origem: ['L / 2', '0 - P / 2', 'hInst + A - 12'], rotacao: ['180', '0', '0'] },
      t8: { origem: ['0', '0 - P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: [
    ...ligacoesLuminaria({ posicao: ['L / 2', '0', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, { posicao: ['L / 2', '0', 'hInst'], direcao: ['0', '1', '0'] }, ['esq', 'dir', 'topo', 'base'], '0 - P / 2'),
    // Boca no mesmo plano e eixo do sub-corpo A60 (hInst + 8, para cima, dentro da cúpula): a lâmpada fica contida
    // no corpo da arandela; `corpoParaDentro` inverte a direção para +Z.
    { ...ligacaoSoquete(['L / 2', '0 - P / 2', 'hInst + 8'], ['0', '0', '-1']), propriedades: { corpoParaDentro: '1' } },
  ],
  tipos: tiposLuminaria({ L: 120, A: 180, P: 100, hInst: 1900, E: 3, lampada: 'a60', potencia: 6, fluxoLuminoso: 300, temperaturaCor: 3000 }),
  simbolos: [simboloParede()],
});

/**
 * Fita linear: extrusão de seção `A × P` ao longo de X (`L`), girada 90° em Y. O corpo ocupa `A − E` acima do difusor de
 * espessura `E`, que fica na face inferior. A origem está no canto da fita (x = 0, z = hInst).
 */
export const FAMILIA_LINEAR: Familia = familiaLuminaria({
  id: 'fam_luminaria_linear',
  nome: 'Fita LED linear',
  descricao: 'Perfil linear de LED: extrusão de comprimento L com difusor na face inferior, a partir de hInst. Pontas: alimentação em x = 0 e passagem em x = L. CONFERIR dimensões e fotometria por metro.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Comprimento', 1200, 6000), dimensao('A', 'Altura', 40, 200), dimensao('P', 'Profundidade', 60, 200), parametroHInst(2500), parametroEspessura(), parametroLampada('t8'), ...parametrosFotometria(36, 3600, 4000)],
  corpos: [
    corpoLuminaria('corpo', 'Perfil linear', { tipo: 'extrusao', perfil: retanguloPerfil('A - E', 'P'), comprimento: 'L' }, { origem: ['0', 'P / 2', 'hInst + E / 2 + A / 2'], rotacao: ['0', '90', '0'] }),
    corpoDifusor('difusor', 'Difusor linear', { tipo: 'extrusao', perfil: retanguloPerfil('E', 'P - 4'), comprimento: 'L - 10' }, { origem: ['5', 'P / 2', 'hInst + E / 2'], rotacao: ['0', '90', '0'] }),
    ...corposLampadas('linear', {
      // Eixo no centro dos bocais, 2,8 mm abaixo da linha do eletroduto (sem coincidir com a porta elétrica).
      t8: { origem: ['0', 'P / 2', 'hInst + A * 0.43'] },
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 12'], rotacao: ['180', '0', '0'] },
    }),
  ],
  ligacoes: [
    ...ligacoesLuminaria({ posicao: ['0', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L', 'P / 2', 'hInst + A / 2'], direcao: ['1', '0', '0'] }, ['esq', 'frente']),
    // Soquetes G13 nas duas pontas, no eixo dos tubos T8 (A × 0,43): a lâmpada cresce para dentro a partir da ponta.
    ligacaoSoquete(['0', 'P / 2', 'hInst + A * 0.43'], ['-1', '0', '0'], '30'),
    { ...ligacaoSoquete(['L', 'P / 2', 'hInst + A * 0.43'], ['1', '0', '0'], '30'), id: 'soquete_dir', nome: 'Soquete: ponta direita' },
  ],
  tipos: tiposLuminaria({ L: 1200, A: 40, P: 60, hInst: 2500, E: 3, lampada: 't8', potencia: 36, fluxoLuminoso: 3600, temperaturaCor: 4000 }),
  simbolos: [simboloLinear()],
  montagemTeto: { modo: 'sobreposta' },
});

/** Luminárias da ficha F6 (teto, parede e linear), na ordem da ficha. Registradas em `BIBLIOTECA_MEP`, não em `BIBLIOTECA_BASE`. */
export const LUMINARIAS: Familia[] = [...LUMINARIAS_TETO, FAMILIA_ARANDELA, FAMILIA_LINEAR];

/** Luminárias novas da frente de luminárias reais (fora de `LUMINARIAS` para manter os ids da ficha F6). */
export const LUMINARIAS_NOVAS: Familia[] = [...LUMINARIAS_TETO_NOVAS];
