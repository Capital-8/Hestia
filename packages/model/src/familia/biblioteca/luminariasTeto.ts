import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { corpoEletrico, deEletrico, dimensao, ESPESSURA_CAIXA, familiaEletrica, ligacaoEletrica, parametroDnEletrico, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto } from './eletricaEntradas.ts';
import { simboloCaixaEsquematico } from './mepSimbolosEletrica.ts';
import { comprimento, derivado } from './novosApoio.ts';
import {
  MATERIAL_DRIVER,
  MATERIAL_LUMINARIA,
  anelPerfil,
  circuloPerfil,
  corpoAux,
  corpoDifusor,
  corpoLuminaria,
  corposDriverExterno,
  corposLampadas,
  corposMolasPainel,
  familiaLuminaria,
  ligacoesLuminaria,
  ligacoesPainel,
  parametroDriverExterno,
  parametroEspessura,
  parametroHInst,
  parametroLampada,
  parametroRecorte,
  parametroRecorteP,
  parametrosComuns,
  parametrosFotometria,
  retanguloPerfil,
  simboloTeto,
  tiposLuminaria,
} from './luminariasApoio.ts';
/*
 * Luminárias de teto (ficha F6 e frente de luminárias reais): plafon redondo e quadrado de sobrepor, painéis LED
 * redondo/quadrado e retangular de embutir, spot embutido, spot de sobrepor e spot de trilho, pendente, além da base
 * comum das luminárias. A base de cada uma é `hInst` (altura de instalação), com o difusor (papel `visor`) na face
 * inferior, de espessura `E`. Os corpos principais continuam com o mesmo formato/volume; os corpos novos (base, aro,
 * refletor, soquete, molas, driver externo e lâmpadas do catálogo) são condicionados por parâmetros e usam poucos
 * segmentos. Potência, fluxo e temperatura são valores TÍPICOS: CONFERIR. Hospedagem `nivel`: a altura de instalação é
 * o `hInst` (lacuna registrada na ficha).
 */

/** Entradas de eletroduto acrescentadas nas luminárias de teto (o fundo +Y já existe): esquerda, direita e frente. */
const LADOS_TETO = ['esq', 'dir', 'frente'] as const;

/** Cilindro horizontal/vertical com eixo no centro: usado nas glândulas e nos pequenos detalhes. */
function corpoCilindro(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, comprimento: string, material: string, rotacao?: Ponto3, extra: Partial<Corpo> = {}): Corpo {
  return corpoAux(id, nome, papel, { tipo: 'extrusao', perfil: circuloPerfil(diametro, '12'), comprimento }, { origem: [x, y, z], ...(rotacao ? { rotacao } : {}) }, material, { detalhe3d: ['medio', 'fino'], ...extra });
}

/** Plafon redondo: revolução do corpo (cilindro de raio L / 2) de `hInst + E` até o topo, com difusor circular embaixo. */
export const FAMILIA_PLAFON_REDONDO: Familia = familiaLuminaria({
  id: 'fam_luminaria_plafon_redondo',
  nome: 'Plafon redondo',
  descricao: 'Plafon de sobrepor redondo: corpo de revolução (cilindro de diâmetro L) e difusor circular na face inferior, com base no topo, glândulas de entrada no fundo (+Y) e na lateral (+X) e lâmpada do catálogo `lampada` (A60, GU10/MR16 ou T8) dentro do corpo. Ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 300, 1000), dimensao('A', 'Altura', 100, 500), dimensao('P', 'Profundidade (igual ao diâmetro)', 300, 1000), parametroHInst(2500), parametroEspessura(), parametroLampada('a60'), ...parametrosFotometria(18, 1600, 4000)],
  corpos: [
    corpoLuminaria('corpo', 'Corpo do plafon', { tipo: 'revolucao', perfil: retanguloPerfil('L / 2', 'A - E'), angulo: '360' }, { origem: ['L / 2', 'P / 2', 'hInst + E / 2 + A / 2'] }),
    corpoDifusor('difusor', 'Difusor', { tipo: 'extrusao', perfil: circuloPerfil('L - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoCilindro('base', 'Base de fixação do plafon', 'corpo', 'L / 2', 'P / 2', 'hInst + A - 8', 'L * 0.7', '8', MATERIAL_LUMINARIA),
    corpoCilindro('prensaFundo', 'Glândula de entrada no fundo', 'generico', 'L / 2', 'P - 6', 'hInst + A / 2', '16', '6', MATERIAL_DRIVER, ['-90', '0', '0']),
    corpoCilindro('prensaLateral', 'Glândula de entrada lateral', 'generico', 'L - 6', 'P / 2', 'hInst + A / 2', '16', '6', MATERIAL_DRIVER, ['0', '90', '0']),
    ...corposLampadas('plafon', {
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 4'], rotacao: ['180', '0', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 300, A: 100, P: 300, hInst: 2500, E: 3, lampada: 'a60', potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'sobreposta' },
});

/** Plafon quadrado de sobrepor: caixa de largura L e profundidade P com difusor, base e glândulas nas faces. */
export const FAMILIA_PLAFON_QUADRADO: Familia = familiaLuminaria({
  id: 'fam_luminaria_plafon_quadrado',
  nome: 'Plafon quadrado',
  descricao: 'Plafon de sobrepor quadrado: caixa de largura L e profundidade P, difusor na face inferior, base de fixação no topo, glândulas de entrada de cabo/eletroduto no fundo (+Y) e na lateral (+X) e lâmpada do catálogo `lampada`. Ponto de força no topo e eletroduto pelas laterais/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Largura', 300, 1000), dimensao('A', 'Altura', 100, 500), dimensao('P', 'Profundidade', 300, 1000), parametroHInst(2500), parametroEspessura(), parametroLampada('a60'), ...parametrosFotometria(18, 1600, 4000)],
  corpos: [
    corpoLuminaria('corpo', 'Caixa do plafon quadrado', { tipo: 'extrusao', perfil: retanguloPerfil('L', 'P', '4'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do plafon quadrado', { tipo: 'extrusao', perfil: retanguloPerfil('L - 10', 'P - 10', '3'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('base', 'Base de fixação do plafon quadrado', 'corpo', { tipo: 'extrusao', perfil: retanguloPerfil('max(40, L * 0.7)', 'max(40, P * 0.7)', '4'), comprimento: '8' }, { origem: ['L / 2', 'P / 2', 'hInst + A - 8'] }, MATERIAL_LUMINARIA),
    corpoCilindro('prensaFundo', 'Glândula de entrada no fundo', 'generico', 'L / 2', 'P - 6', 'hInst + A / 2', '16', '6', MATERIAL_DRIVER, ['-90', '0', '0']),
    corpoCilindro('prensaLateral', 'Glândula de entrada lateral', 'generico', 'L - 6', 'P / 2', 'hInst + A / 2', '16', '6', MATERIAL_DRIVER, ['0', '90', '0']),
    ...corposLampadas('plafonQ', {
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 4'], rotacao: ['180', '0', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 300, A: 100, P: 300, hInst: 2500, E: 3, lampada: 'a60', potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'sobreposta' },
});

/** Corpo e difusor de um painel de embutir: caixa `L × P` de `A − E` acima do difusor `(L − 10) × (P − 10)` de espessura `E`. */
function corposPainel(): Corpo[] {
  return [
    corpoLuminaria('corpo', 'Caixa do painel', { tipo: 'extrusao', perfil: retanguloPerfil('L', 'P'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do painel', { tipo: 'extrusao', perfil: retanguloPerfil('L - 10', 'P - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('aro', 'Aro do painel', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'min(8, min(L, P) / 4)' }, comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_LUMINARIA),
    ...corposMolasPainel(),
    ...corposDriverExterno(),
  ];
}

/** Parâmetros de um painel (dimensões nominais, altura de instalação, difusor, recorte, driver externo e fotometria). */
function parametrosPainel(L: number, P: number, recorte: number, fotometria: [number, number, number]): Parametro[] {
  return [...parametrosComuns(), dimensao('L', 'Largura', L, 2000), dimensao('A', 'Altura', 40, 300), dimensao('P', 'Profundidade', P, 2000), parametroHInst(2500), parametroEspessura(), parametroRecorte(recorte), parametroRecorteP(), parametroDriverExterno(), ...parametrosFotometria(...fotometria)];
}

/** Painel LED quadrado de embutir (600 × 600, recorte 580), com difusor, aro, molas e driver externo opcional. */
export const FAMILIA_PAINEL_LED_QUADRADO: Familia = familiaLuminaria({
  id: 'fam_luminaria_painel_led_quadrado',
  nome: 'Painel LED quadrado',
  descricao: 'Painel LED quadrado de embutir (600 × 600 mm, recorte 580 mm): caixa com difusor na face inferior, aro, molas de fixação e driver externo opcional com cabo e conector. A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: parametrosPainel(600, 600, 580, [40, 4000, 4000]),
  corpos: corposPainel(),
  ligacoes: ligacoesPainel(),
  tipos: tiposLuminaria({ L: 600, A: 40, P: 600, hInst: 2500, E: 3, recorte: 580, driverExterno: false, potencia: 40, fluxoLuminoso: 4000, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
});

/** Painel LED retangular de embutir (1200 × 300, recorte 1180 × 280), com difusor, aro, molas e driver externo opcional. */
export const FAMILIA_PAINEL_LED_RETANGULAR: Familia = familiaLuminaria({
  id: 'fam_luminaria_painel_led_retangular',
  nome: 'Painel LED retangular',
  descricao: 'Painel LED retangular de embutir (1200 × 300 mm, recorte 1180 × 280 mm): caixa com difusor na face inferior, aro, molas de fixação e driver externo opcional com cabo e conector. A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: parametrosPainel(1200, 300, 1180, [36, 3600, 4000]),
  corpos: corposPainel(),
  ligacoes: ligacoesPainel(),
  tipos: tiposLuminaria({ L: 1200, A: 40, P: 300, hInst: 2500, E: 3, recorte: 1180, driverExterno: false, potencia: 36, fluxoLuminoso: 3600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
});

/** Painel LED redondo de embutir (Ø 200, recorte 180), com difusor, aro, molas e driver externo opcional. */
export const FAMILIA_PAINEL_LED_REDONDO: Familia = familiaLuminaria({
  id: 'fam_luminaria_painel_led_redondo',
  nome: 'Painel LED redondo',
  descricao: 'Painel LED redondo de embutir (Ø 200 mm, recorte 180 mm): caixa cilíndrica com difusor na face inferior, aro, molas de fixação e driver externo opcional com cabo e conector. A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 200, 1000), dimensao('A', 'Altura', 40, 300), dimensao('P', 'Profundidade (igual ao diâmetro)', 200, 1000), parametroHInst(2500), parametroEspessura(), parametroRecorte(180), parametroRecorteP(), parametroDriverExterno(), ...parametrosFotometria(18, 1600, 4000)],
  corpos: [
    corpoLuminaria('corpo', 'Caixa do painel redondo', { tipo: 'extrusao', perfil: circuloPerfil('L', '24'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do painel redondo', { tipo: 'extrusao', perfil: circuloPerfil('L - 10', '24'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('aro', 'Aro do painel redondo', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 16', '24'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_LUMINARIA),
    ...corposMolasPainel(),
    ...corposDriverExterno(),
  ],
  ligacoes: ligacoesPainel(),
  tipos: tiposLuminaria({ L: 200, A: 40, P: 200, hInst: 2500, E: 3, recorte: 180, driverExterno: false, potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
});

/** Spot embutido: cilindro de diâmetro L, difusor circular, aro, refletor, soquete e lâmpada do catálogo. */
export const FAMILIA_SPOT_EMBUTIDO: Familia = familiaLuminaria({
  id: 'fam_luminaria_spot_embutido',
  nome: 'Spot embutido',
  descricao: 'Spot de embutir de diâmetro L (Ø 90 mm, altura 62 mm, recorte 75 mm): corpo cilíndrico com difusor na face inferior, aro flangeado, refletor, soquete e lâmpada do catálogo `lampada` (GU10/MR16, A60 ou T8). A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 90, 300), dimensao('A', 'Altura', 62, 300), dimensao('P', 'Profundidade (igual ao diâmetro)', 90, 300), parametroHInst(2500), parametroEspessura(), parametroRecorte(75), parametroLampada('gu10'), ...parametrosFotometria(7, 600, 3000)],
  corpos: [
    corpoLuminaria('corpo', 'Corpo do spot', { tipo: 'extrusao', perfil: circuloPerfil('L'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do spot', { tipo: 'extrusao', perfil: circuloPerfil('L - 6'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('aro', 'Aro flangeado do spot', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 12', '24'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_LUMINARIA),
    corpoAux('refletor', 'Refletor do spot', 'corpo', { tipo: 'transicao', perfilA: circuloPerfil('L * 0.72', '16'), perfilB: circuloPerfil('L * 0.32', '16'), comprimento: 'A - E - 12' }, { origem: ['L / 2', 'P / 2', 'hInst + E + 4'] }, MATERIAL_LUMINARIA),
    corpoAux('soquete', 'Soquete do spot', 'generico', { tipo: 'extrusao', perfil: circuloPerfil('max(20, L * 0.4)', '16'), comprimento: 'min(30, A * 0.4)' }, { origem: ['L / 2', 'P / 2', 'hInst + A - min(30, A * 0.4) - 2'] }, MATERIAL_DRIVER),
    ...corposLampadas('spot', {
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 4'], rotacao: ['180', '0', '0'] },
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 90, A: 62, P: 90, hInst: 2500, E: 3, recorte: 75, lampada: 'gu10', potencia: 7, fluxoLuminoso: 600, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
});

/** Spot de sobrepor redondo: corpo cilíndrico Ø 90 × 62 com base, aro, refletor, soquete e lâmpada do catálogo. */
export const FAMILIA_SPOT_SOBREPOR: Familia = familiaLuminaria({
  id: 'fam_luminaria_spot_sobrepor',
  nome: 'Spot de sobrepor',
  descricao: 'Spot redondo de sobrepor (Ø 90 mm, altura 62 mm): corpo cilíndrico com base, difusor na face inferior, aro, refletor, soquete e lâmpada do catálogo `lampada` (GU10/MR16, A60 ou T8). A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro', 90, 300), dimensao('A', 'Altura', 62, 300), dimensao('P', 'Profundidade (igual ao diâmetro)', 90, 300), parametroHInst(2500), parametroEspessura(), parametroLampada('gu10'), ...parametrosFotometria(7, 600, 3000)],
  corpos: [
    corpoLuminaria('corpo', 'Corpo do spot de sobrepor', { tipo: 'extrusao', perfil: circuloPerfil('L'), comprimento: 'A - E - 8' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do spot de sobrepor', { tipo: 'extrusao', perfil: circuloPerfil('L - 6'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('base', 'Base do spot de sobrepor', 'corpo', { tipo: 'extrusao', perfil: circuloPerfil('L * 0.72', '24'), comprimento: '8' }, { origem: ['L / 2', 'P / 2', 'hInst + A - 8'] }, MATERIAL_LUMINARIA),
    corpoAux('aro', 'Aro flangeado do spot de sobrepor', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 12', '24'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_LUMINARIA),
    corpoAux('refletor', 'Refletor do spot de sobrepor', 'corpo', { tipo: 'transicao', perfilA: circuloPerfil('L * 0.72', '16'), perfilB: circuloPerfil('L * 0.32', '16'), comprimento: 'max(12, A - E - 18)' }, { origem: ['L / 2', 'P / 2', 'hInst + E + 4'] }, MATERIAL_LUMINARIA),
    corpoAux('soquete', 'Soquete do spot de sobrepor', 'generico', { tipo: 'extrusao', perfil: circuloPerfil('max(20, L * 0.4)', '16'), comprimento: 'min(30, A * 0.4)' }, { origem: ['L / 2', 'P / 2', 'hInst + A - min(30, A * 0.4) - 10'] }, MATERIAL_DRIVER),
    ...corposLampadas('spotS', {
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 8'], rotacao: ['180', '0', '0'] },
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 90, A: 62, P: 90, hInst: 2500, E: 3, lampada: 'gu10', potencia: 7, fluxoLuminoso: 600, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'sobreposta' },
});

/** Spot de trilho: cabeça cilíndrica Ø 60 com adaptador no topo, aro, refletor, soquete e lâmpada do catálogo. */
export const FAMILIA_SPOT_TRILHO: Familia = familiaLuminaria({
  id: 'fam_luminaria_spot_trilho',
  nome: 'Spot de trilho',
  descricao: 'Spot de trilho: cabeça cilíndrica de diâmetro L com adaptador de fixação no topo, difusor na face inferior, aro, refletor, soquete e lâmpada do catálogo `lampada` (GU10/MR16, A60 ou T8). A partir de hInst; ponto de força no topo e eletroduto pela lateral/fundo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro da cabeça', 60, 300), dimensao('A', 'Comprimento total da cabeça e adaptador', 90, 400), dimensao('P', 'Profundidade (igual ao diâmetro)', 60, 300), parametroHInst(2500), parametroEspessura(), parametroLampada('gu10'), ...parametrosFotometria(7, 600, 3000)],
  corpos: [
    corpoLuminaria('corpo', 'Cabeça do spot de trilho', { tipo: 'extrusao', perfil: circuloPerfil('L'), comprimento: 'max(20, A - E - 24)' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do spot de trilho', { tipo: 'extrusao', perfil: circuloPerfil('L - 6'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoAux('base', 'Adaptador de trilho', 'corpo', { tipo: 'extrusao', perfil: retanguloPerfil('min(L, 40)', 'min(P, 40)', '3'), comprimento: '24' }, { origem: ['L / 2', 'P / 2', 'hInst + A - 24'] }, MATERIAL_LUMINARIA),
    corpoAux('aro', 'Aro do spot de trilho', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 12', '24'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_LUMINARIA),
    corpoAux('refletor', 'Refletor do spot de trilho', 'corpo', { tipo: 'transicao', perfilA: circuloPerfil('L * 0.72', '16'), perfilB: circuloPerfil('L * 0.32', '16'), comprimento: 'max(12, A - E - 36)' }, { origem: ['L / 2', 'P / 2', 'hInst + E + 4'] }, MATERIAL_LUMINARIA),
    corpoAux('soquete', 'Soquete do spot de trilho', 'generico', { tipo: 'extrusao', perfil: circuloPerfil('max(16, L * 0.4)', '16'), comprimento: 'min(26, A * 0.35)' }, { origem: ['L / 2', 'P / 2', 'hInst + A - min(26, A * 0.35) - 26'] }, MATERIAL_DRIVER),
    ...corposLampadas('spotT', {
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 26'], rotacao: ['180', '0', '0'] },
      a60: { origem: ['L / 2 - 54', 'P / 2', 'hInst + A / 2'], rotacao: ['0', '90', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] }, LADOS_TETO),
  tipos: tiposLuminaria({ L: 60, A: 90, P: 60, hInst: 2500, E: 3, lampada: 'gu10', potencia: 7, fluxoLuminoso: 600, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'sobreposta' },
});

/**
 * Pendente: cúpula em cone (transição de círculo de diâmetro L em baixo para L / 2 em cima), com difusor circular embaixo e cabo
 * de suspensão de 3 mm subindo de `hInst + A` por `HC`. Ponto de força no topo do cabo e eletroduto ao lado. Lâmpada do catálogo.
 */
export const FAMILIA_PENDENTE: Familia = familiaLuminaria({
  id: 'fam_luminaria_pendente',
  nome: 'Pendente',
  descricao: 'Pendente de cúpula cônica (diâmetro L embaixo, L / 2 em cima) com difusor, lâmpada do catálogo `lampada` e cabo de suspensão de 3 mm de comprimento HC. Ponto de força no topo do cabo. CONFERIR dimensões, cabo e fotometria.',
  hospedagem: 'nivel',
  parametros: [...parametrosComuns(), dimensao('L', 'Diâmetro da base', 300, 1000), dimensao('A', 'Altura da cúpula', 150, 500), dimensao('P', 'Profundidade (igual ao diâmetro)', 300, 1000), comprimento('HC', 'Comprimento do cabo', 600, 1, 3000, 1), parametroHInst(1800), parametroEspessura(), parametroLampada('a60'), ...parametrosFotometria(12, 1100, 3000)],
  corpos: [
    corpoLuminaria('cupula', 'Cúpula', { tipo: 'transicao', perfilA: circuloPerfil('L'), perfilB: circuloPerfil('L / 2'), comprimento: 'A - E' }, { origem: ['L / 2', 'P / 2', 'hInst + E'] }),
    corpoDifusor('difusor', 'Difusor do pendente', { tipo: 'extrusao', perfil: circuloPerfil('L - 10'), comprimento: 'E' }, { origem: ['L / 2', 'P / 2', 'hInst'] }),
    corpoLuminaria('cabo', 'Cabo de suspensão', { tipo: 'extrusao', perfil: circuloPerfil('3'), comprimento: 'HC' }, { origem: ['L / 2', 'P / 2', 'hInst + A'] }),
    ...corposLampadas('pendente', {
      a60: { origem: ['L / 2', 'P / 2', 'hInst + E + 8'] },
      gu10: { origem: ['L / 2', 'P / 2', 'hInst + A - 12'], rotacao: ['180', '0', '0'] },
      t8: { origem: ['0', 'P / 2', 'hInst + A / 2'] },
    }),
  ],
  ligacoes: ligacoesLuminaria({ posicao: ['L / 2', 'P / 2', 'hInst + A + HC'], direcao: ['0', '0', '1'] }, { posicao: ['L / 2 + De / 2', 'P / 2', 'hInst + A + HC'], direcao: ['0', '0', '1'] }, ['esq', 'dir']),
  tipos: tiposLuminaria({ L: 300, A: 150, P: 300, HC: 600, hInst: 1800, E: 3, lampada: 'a60', potencia: 12, fluxoLuminoso: 1100, temperaturaCor: 3000 }),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'pendurada' },
});

/**
 * Caixa de luminária (ficha elet-caixas): caixa horizontal embutida atrás de plafon, painel ou spot embutido. A face
 * inferior/frente fica em z = 0 (encostada no forro) e o corpo sobe para +Z; todas as seis faces têm entrada de eletroduto
 * com bucha, cada uma no centro da face e apontando para fora. Dimensões típicas de mercado (100 × 100 × 50 mm, conferir).
 */
const CX_LUM_FACE: Ponto3 = ['-90', '0', '0'];
const CX_LUM_RX90: Ponto3 = ['90', '0', '0'];
const CX_LUM_RX180: Ponto3 = ['180', '0', '0'];
const CX_LUM_RY_POS: Ponto3 = ['0', '90', '0'];
const CX_LUM_RY_NEG: Ponto3 = ['0', '-90', '0'];
const CX_LUM_MAT = 'mat_pvc_cinza';

function corposCaixaLuminaria(): Corpo[] {
  const D = diametroEntradaEletroduto();
  const bucha = (id: string, origem: Ponto3, rotacao?: Ponto3): Corpo => ({
    ...corpoEletrico(id, `Bucha ${id}`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `(${D}) + 7`, diametroInterno: D, segmentos: '16' }, comprimento: '4' }, { origem, ...(rotacao ? { rotacao } : {}) }),
    material: CX_LUM_MAT,
  });
  return [
    { ...corpoEletrico('parede', 'Parede da caixa de luminária', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'e' }, comprimento: 'A - e' }, { origem: ['L / 2', 'P / 2', '0'] }), material: CX_LUM_MAT },
    { ...corpoEletrico('fundo', 'Fundo da caixa de luminária', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '4' }, comprimento: 'e' }, { origem: ['L / 2', 'P / 2', 'A - e'] }), material: CX_LUM_MAT },
    bucha('bucha_esq', ['0', 'P / 2', 'A / 2'], CX_LUM_RY_POS),
    bucha('bucha_dir', ['L', 'P / 2', 'A / 2'], CX_LUM_RY_NEG),
    bucha('bucha_frente', ['L / 2', '0', 'A / 2'], CX_LUM_FACE),
    bucha('bucha_tras', ['L / 2', 'P', 'A / 2'], CX_LUM_RX90),
    bucha('bucha_base', ['L / 2', 'P / 2', '0']),
    bucha('bucha_fundo', ['L / 2', 'P / 2', 'A'], CX_LUM_RX180),
  ];
}

const ENTRADAS_CAIXA_LUMINARIA: ReadonlyArray<{ id: string; nome: string; pos: Ponto3; dir: Ponto3 }> = [
  { id: 'eletroduto_esq', nome: 'Entrada de eletroduto: esquerda', pos: ['0', 'P / 2', 'A / 2'], dir: ['-1', '0', '0'] },
  { id: 'eletroduto_dir', nome: 'Entrada de eletroduto: direita', pos: ['L', 'P / 2', 'A / 2'], dir: ['1', '0', '0'] },
  { id: 'eletroduto_frente', nome: 'Entrada de eletroduto: frente', pos: ['L / 2', '0', 'A / 2'], dir: ['0', '-1', '0'] },
  { id: 'eletroduto_tras', nome: 'Entrada de eletroduto: trás', pos: ['L / 2', 'P', 'A / 2'], dir: ['0', '1', '0'] },
  { id: 'eletroduto_base', nome: 'Entrada de eletroduto: base', pos: ['L / 2', 'P / 2', '0'], dir: ['0', '0', '-1'] },
  { id: 'eletroduto_fundo', nome: 'Entrada de eletroduto: fundo', pos: ['L / 2', 'P / 2', 'A'], dir: ['0', '0', '1'] },
];

export const ID_CAIXA_LUMINARIA = 'fam_caixa_luminaria';

export const FAMILIA_CAIXA_LUMINARIA: Familia = {
  ...familiaEletrica({
    id: ID_CAIXA_LUMINARIA,
    nome: 'Caixa de luminária',
    categoria: 'dispositivo_eletrico',
    descricao: 'Caixa de luminária para embutir atrás de plafon, painel ou spot (100 × 100 × 50 mm típicos, conferir): parede, fundo, buchas e entradas de eletroduto nas quatro laterais, na base e no fundo, cada uma no centro da face e apontando para fora. Embutida no forro, com a frente em z = 0.',
    hospedagem: 'nivel',
    parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 100), dimensao('A', 'Altura', 50), dimensao('P', 'Profundidade', 100), derivado('e', 'Espessura da parede', ESPESSURA_CAIXA)],
    corpos: corposCaixaLuminaria(),
    ligacoes: ENTRADAS_CAIXA_LUMINARIA.map((e) => ligacaoEletrica(e.id, e.nome, 'eletroduto', e.pos, e.dir, { diametro: diametroEntradaEletroduto() })),
    simbolos: [simboloCaixaEsquematico('4x4')],
    ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
    tipos: tiposDn([20, 25], () => ({ L: 100, A: 50, P: 100 })),
    tipoPadrao: 'dn20',
  }),
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
};

/** Caixas de luminária (ficha elet-caixas), registradas à parte de LUMINARIAS_TETO, que tem ids fechados por teste. */
export const CAIXAS_LUMINARIA: Familia[] = [FAMILIA_CAIXA_LUMINARIA];

/** Luminárias de teto da ficha F6, na ordem de apresentação. */
export const LUMINARIAS_TETO: Familia[] = [FAMILIA_PLAFON_REDONDO, FAMILIA_PAINEL_LED_QUADRADO, FAMILIA_PAINEL_LED_RETANGULAR, FAMILIA_SPOT_EMBUTIDO, FAMILIA_PENDENTE];

/** Luminárias de teto novas da frente de luminárias reais (fora de `LUMINARIAS` para manter os ids da ficha F6). */
export const LUMINARIAS_TETO_NOVAS: Familia[] = [FAMILIA_PLAFON_QUADRADO, FAMILIA_PAINEL_LED_REDONDO, FAMILIA_SPOT_SOBREPOR, FAMILIA_SPOT_TRILHO];
