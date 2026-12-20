import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { alturaInstalacao, criarPecaEletrica, ligacoesParede } from './pecasEletricasApoio.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { deEletrico, dimensao, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao } from './eletricaApoio.ts';
import { JANELA_TECLAS_4X2, corposChapaPlaca, parametroLed, type OpcoesSlot } from './pecasEletricasPlacas.ts';
import { corposModuloTeclas } from './pecasEletricasModulosCorpos.ts';
import { simboloInterruptorEsquematico } from './mepSimbolosEletrica.ts';

/*
 * Cartões prontos de interruptor simples de 2 e 3 teclas (ficha elet-fix-placa-modular; forma refeita na ficha
 * elet-fix-placa-aparencia): placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir) de uma peça com janela central
 * (~57% × 57%), teclas de mesma altura com vãos de 1 mm preenchendo a janela e um retorno elétrico próprio por tecla
 * (`retorno_tecla1`, `retorno_tecla2`, ...), para circuitos distintos. As famílias atuais (`fam_interruptor_simples` e
 * `fam_interruptor_paralelo`) mantêm ids e retornos; o interruptor duplo e o triplo nascem prontos na Biblioteca.
 * Medidas típicas de mercado (conferir): espelho 4×2 = 76 × 114 mm, caixa traseira 4×2 reaproveitada até P = 50 mm,
 * altura hInst padrão de interruptor = 1,10 m. Frente em −Y, face da placa em −6 mm e caixa de y = 0 a y = P.
 */

const INTERRUPTOR_4X2 = { L: 76, A: 114, P: 50 } as const;

/** Parâmetros da placa de interruptor simples: DN, De, L, A, P, hInst (1,10 m), potência, tensão e LED opcional. */
function parametrosInterruptor(): Parametro[] {
  return [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', INTERRUPTOR_4X2.L),
    dimensao('A', 'Altura', INTERRUPTOR_4X2.A),
    dimensao('P', 'Profundidade', INTERRUPTOR_4X2.P),
    alturaInstalacao(ALTURAS_PADRAO_ELETRICA.interruptor),
    parametroPotencia(0),
    parametroTensao(),
    parametroLed(false),
  ];
}

/** Um tipo padrão de 1,10 m com as dimensões da placa 4×2. */
function tipoInterruptor(nome: string): Tipo[] {
  return [{
    id: 'padrao',
    nome,
    valores: {
      DN: 20,
      L: INTERRUPTOR_4X2.L,
      A: INTERRUPTOR_4X2.A,
      P: INTERRUPTOR_4X2.P,
      hInst: ALTURAS_PADRAO_ELETRICA.interruptor,
    },
  }];
}

/** Corpos da placa 4×2 com o módulo de 2 ou 3 teclas (teclas independentes, LED opcional e cor por tensão). */
function corposInterruptorModular(quantidade: 2 | 3): Corpo[] {
  const janela = JANELA_TECLAS_4X2;
  const op: OpcoesSlot = {
    prefixo: 'interruptor',
    x: 'L / 2',
    z: 'hInst + A / 2',
    largura: janela.largura,
    altura: janela.altura,
    moderno: true,
  };
  return [...corposChapaPlaca({ janela, barras: true }), ...corposModuloTeclas(op, quantidade)];
}

/**
 * Ligações de força/eletroduto da placa e um retorno elétrico próprio por tecla, no fundo (y = P), na altura de cada
 * tecla. O retorno de cada tecla fica deslocado do ponto de força central para representar circuitos distintos.
 */
function ligacoesInterruptorModular(quantidade: 2 | 3): Ligacao[] {
  const base = ligacoesParede();
  const alturaTecla = quantidade === 2 ? '(A * 0.57 - 1) / 2' : '(A * 0.57 - 2) / 3';
  const passo = `(${alturaTecla} + 1)`;
  const retornos: Ligacao[] = [];
  for (let k = 1; k <= quantidade; k++) {
    const deslocamento = ((quantidade + 1) / 2 - k);
    const z = `hInst + A / 2 + (${deslocamento}) * (${passo})`;
    const x = k % 2 === 1 ? 'L / 2 - 10' : 'L / 2 + 10';
    retornos.push(
      ligacaoEletrica(`retorno_tecla${k}`, `Retorno da tecla ${k}`, 'eletrica_forca', [x, 'P', z], ['0', '1', '0'], {
        fluxo: 'saida',
        propriedades: { potencia: 'potencia', tensao: 'tensao' },
      }),
    );
  }
  return [...base, ...retornos];
}

const SIMBOLO_INTERRUPTOR: Simbolo2D = simboloInterruptorEsquematico('simples');

/** Interruptor simples de 2 teclas (cartão pronto): cada tecla tem o seu retorno elétrico próprio. */
export const FAMILIA_INTERRUPTOR_DUPLO: Familia = criarPecaEletrica({
  id: 'fam_interruptor_duplo',
  nome: 'Interruptor duplo',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor simples de 2 teclas em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57% e duas teclas independentes de mesma altura com vão de 1 mm preenchendo a janela, caixa traseira 4×2 reaproveitada e altura hInst padrão de 1,10 m. Cada tecla tem um retorno elétrico próprio (`retorno_tecla1` e `retorno_tecla2`) no fundo, permitindo circuitos distintos por tecla; o ponto de força e o eletroduto saem do fundo e há entradas laterais, topo e base. A face e as teclas ficam brancas em 127 V e vermelhas em 220 V; LED laranja opcional em `led`. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosInterruptor(),
  corpos: corposInterruptorModular(2),
  ligacoes: ligacoesInterruptorModular(2),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tipoInterruptor('Interruptor duplo 76 × 114 (1,10 m)'),
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_INTERRUPTOR],
});

/** Interruptor simples de 3 teclas (cartão pronto): cada tecla tem o seu retorno elétrico próprio. */
export const FAMILIA_INTERRUPTOR_TRIPLO: Familia = criarPecaEletrica({
  id: 'fam_interruptor_triplo',
  nome: 'Interruptor triplo',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor simples de 3 teclas em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57% e três teclas independentes de mesma altura com vãos de 1 mm preenchendo a janela, caixa traseira 4×2 reaproveitada e altura hInst padrão de 1,10 m. Cada tecla tem um retorno elétrico próprio (`retorno_tecla1`, `retorno_tecla2` e `retorno_tecla3`) no fundo, permitindo circuitos distintos por tecla; o ponto de força e o eletroduto saem do fundo e há entradas laterais, topo e base. A face e as teclas ficam brancas em 127 V e vermelhas em 220 V; LED laranja opcional em `led`. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosInterruptor(),
  corpos: corposInterruptorModular(3),
  ligacoes: ligacoesInterruptorModular(3),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tipoInterruptor('Interruptor triplo 76 × 114 (1,10 m)'),
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_INTERRUPTOR],
});

/** Cartões prontos de interruptor simples de 2 e 3 teclas, na ordem de registro na biblioteca MEP. */
export const INTERRUPTORES_SIMPLES_031: Familia[] = [FAMILIA_INTERRUPTOR_DUPLO, FAMILIA_INTERRUPTOR_TRIPLO];
