import type { Familia, Parametro } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { dimensao, ESPESSURA_CAIXA, familiaEletrica } from './eletricaApoio.ts';
import { corposQuadroRealista } from './mepCorposEletrica.ts';
import { simboloQuadroEsquematico } from './mepSimbolosEletrica.ts';
import { comprimento, derivado } from './novosApoio.ts';
import { MODULOS_DIN } from '../../quadroModulos.ts';
import { ANGULO_ESPELHO_QUADRO_MAX, ANGULO_PORTA_QUADRO_MAX } from '../../quadroPorta.ts';

/*
 * Quadro de distribuição elétrico (ficha C4). Caixa de chapa genérica: a face (porta) fica em y = 0 e o corpo cresce para +Y, como
 * as caixas de luz. TODAS as medidas são GENÉRICAS e EDITÁVEIS, marcadas CONFERIR: não representam produto de fabricante. O modo
 * `mostrarInterior` abre a porta e mostra fundo, trilhos DIN 35 mm, barramentos, espelho, knockouts e disjuntores da lista
 * `Component.modulos` (um corpo por módulo); `posicoes` continua sendo o número de posições para o projeto de circuitos.
 * As entradas de eletroduto são ligações do domínio `eletroduto` com diâmetro = DN do tipo (20, 25 ou 32 mm, como o eletroduto
 * rígido soldável da linha elétrica, cujo diâmetro externo é o próprio DN): o eletroduto liga no quadro como numa caixa de luz.
 */

export const ID_QUADRO_ELETRICO = 'fam_quadro_distribuicao_eletrico';
/** Posições de disjuntor do tipo inicial (CONFERIR: valor genérico). */
export const POSICOES_PADRAO = 12;
const DNS_QUADRO = [20, 25, 32] as const;

const PARAM_POSICOES: Parametro = { id: 'posicoes', nome: 'Posições de disjuntor, CONFERIR', tipo: 'inteiro', escopo: 'instancia', padrao: POSICOES_PADRAO, min: 1, max: 96, passo: 1, grupo: 'Elétrica' };
const PARAM_HINST: Parametro = { ...comprimento('hInst', 'Altura de instalação (piso → centro)', 1500, 0, 4000, 10), grupo: 'Montagem' };
const PARAM_DN: Parametro = { id: 'DN', nome: 'Diâmetro nominal da entrada de eletroduto (DN)', tipo: 'enum', escopo: 'tipo', padrao: 20, grupo: 'Bitola', opcoes: DNS_QUADRO.map((dn) => ({ valor: dn, rotulo: `DN ${dn}` })) };
const PARAM_MONTAGEM: Parametro = {
  id: 'montagem', nome: 'Montagem, CONFERIR', tipo: 'enum', escopo: 'instancia', padrao: 'embutir', grupo: 'Montagem',
  opcoes: [{ valor: 'embutir', rotulo: 'Embutir' }, { valor: 'sobrepor', rotulo: 'Sobrepor' }],
};
const PARAM_MODULOS_DIN: Parametro = {
  id: 'modulosDIN', nome: 'Nº de módulos DIN, CONFERIR', tipo: 'enum', escopo: 'instancia', padrao: POSICOES_PADRAO, grupo: 'Montagem',
  opcoes: MODULOS_DIN.map((n) => ({ valor: n, rotulo: `${n} módulos` })),
};
const PARAM_MOSTRAR_INTERIOR: Parametro = { id: 'mostrarInterior', nome: 'Mostrar interior (porta aberta), CONFERIR', tipo: 'booleano', escopo: 'instancia', padrao: false, grupo: 'Montagem' };
const PARAM_ANGULO_PORTA: Parametro = { id: 'anguloPorta', nome: 'Ângulo de abertura da porta (°)', tipo: 'numero', escopo: 'instancia', padrao: 0, min: 0, max: ANGULO_PORTA_QUADRO_MAX, passo: 1, grupo: 'Porta' };
const PARAM_LADO_DOBRADICA: Parametro = {
  id: 'ladoDobradica', nome: 'Lado da dobradiça', tipo: 'enum', escopo: 'instancia', padrao: 'esquerda', grupo: 'Porta',
  opcoes: [{ valor: 'esquerda', rotulo: 'Esquerda' }, { valor: 'direita', rotulo: 'Direita' }],
};
const PARAM_PORTA_TRANSPARENTE: Parametro = { id: 'portaTransparente', nome: 'Porta transparente', tipo: 'booleano', escopo: 'instancia', padrao: false, grupo: 'Porta' };
const PARAM_ANGULO_ESPELHO: Parametro = { id: 'anguloEspelho', nome: 'Ângulo de abertura do espelho (°)', tipo: 'numero', escopo: 'instancia', padrao: 0, min: 0, max: ANGULO_ESPELHO_QUADRO_MAX, passo: 1, grupo: 'Espelho' };
/** Espelho interno fechado com janelas por módulo (só as alavancas aparecem). Desligado: espelho sólido, como antes. */
const PARAM_ESPELHO_INTERNO: Parametro = { id: 'espelhoInterno', nome: 'Espelho interno com janelas por módulo', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Espelho' };
const PARAM_LADO_ESPELHO: Parametro = {
  id: 'ladoEspelho', nome: 'Lado da dobradiça do espelho', tipo: 'enum', escopo: 'instancia', padrao: 'lateral', grupo: 'Espelho',
  opcoes: [{ valor: 'lateral', rotulo: 'Lateral' }, { valor: 'superior', rotulo: 'Superior' }],
};
/** Limite de desequilíbrio entre fases (%), CONFERIR: valor típico configurável de mercado. */
const PARAM_LIMITE_DESBALANCEAMENTO: Parametro = { id: 'limiteDesbalanceamentoPct', nome: 'Limite de desequilíbrio entre fases (%), CONFERIR', tipo: 'numero', escopo: 'instancia', padrao: 30, min: 0, max: 100, passo: 1, grupo: 'Montagem' };
/** Quantidade de módulos cobertos pelo barramento pente em cada trilho; 0 = acompanha a capacidade do trilho. */
const PARAM_PENTE_MODULOS: Parametro = { id: 'penteModulos', nome: 'Módulos cobertos pelo barramento pente (0 = trilho inteiro), CONFERIR', tipo: 'inteiro', escopo: 'instancia', padrao: 0, min: 0, max: 54, passo: 1, grupo: 'Montagem' };
/** Regra da auto-montagem: acima de 125 A usa disjuntor de caixa moldada como geral (ligado por padrão, desativável). */
const PARAM_USAR_CAIXA_MOLDADA_GERAL: Parametro = { id: 'usarCaixaMoldadaGeral', nome: 'Usar disjuntor de caixa moldada como geral acima de 125 A', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Montagem' };
const PARAM_MOSTRAR_FIACAO: Parametro = { id: 'mostrarFiacao', nome: 'Mostrar fiação', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Montagem' };
const PARAM_ALAVANCA_COR: Parametro = {
  id: 'alavancaCor', nome: 'Cor da alavanca dos disjuntores', tipo: 'enum', escopo: 'instancia', padrao: 'preto', grupo: 'Módulos',
  opcoes: [{ valor: 'vermelho', rotulo: 'Vermelho' }, { valor: 'preto', rotulo: 'Preto' }, { valor: 'cinza', rotulo: 'Cinza' }],
};
const PARAM_ALAVANCA_POSICAO: Parametro = {
  id: 'alavancaPosicao', nome: 'Posição da alavanca', tipo: 'enum', escopo: 'instancia', padrao: 'desligada', grupo: 'Módulos',
  opcoes: [{ valor: 'desligada', rotulo: 'Desligada' }, { valor: 'ligada', rotulo: 'Ligada' }],
};
const PARAM_DPS_FALHA: Parametro = { id: 'dpsFalha', nome: 'DPS em falha (indicador vermelho)', tipo: 'booleano', escopo: 'instancia', padrao: false, grupo: 'Módulos' };
const PARAM_FASE: Parametro = {
  id: 'fase', nome: 'Cor do terminal de fase', tipo: 'enum', escopo: 'instancia', padrao: 'R', grupo: 'Módulos',
  opcoes: [
    { valor: 'R', rotulo: 'R — vermelho' },
    { valor: 'S_branco', rotulo: 'S — branco' },
    { valor: 'S_preto', rotulo: 'S — preto' },
    { valor: 'T_marrom', rotulo: 'T — marrom' },
    { valor: 'T_azul', rotulo: 'T — azul' },
  ],
};

const entrada = (id: string, nome: string, posicao: Ponto3, direcao: Ponto3): Ligacao => ({
  id, nome, dominio: 'eletroduto', sistema: 'Eletroduto', secao: 'redonda',
  posicao: [posicao[0], posicao[1], `(hInst - A / 2) + (${posicao[2]})`] as Ponto3,
  direcao, diametro: 'DN', fluxo: 'ambos',
});

/**
 * Quadro de distribuição genérico: L × A × P editáveis, `posicoes` de disjuntor e uma entrada de eletroduto por posição, repartidas
 * em cima e embaixo como num quadro real. As entradas `a`, `b`, `c` e `d` são as dos projetos antigos (mesmos ids, nomes, posições e
 * direções); `e` a `l` completam as doze posições padrão (seis no topo, seis na base).
 */
export const FAMILIA_QUADRO_ELETRICO: Familia = familiaEletrica({
  id: ID_QUADRO_ELETRICO,
  nome: 'Quadro de distribuição (genérico)',
  categoria: 'dispositivo_eletrico',
  descricao: 'Quadro de distribuição genérico de chapa branca fosca: moldura inteira com a porta fechada e em aro com a porta aberta, porta articulada na dobradiça (ângulo 0 a 120°) em tiras horizontais por fileira de módulos (ou transparente de fumê), dobradiças visíveis e fecho embutido; knockouts em relevo no topo, fundo e laterais visíveis também com a porta fechada; espelho interno articulado (0 a 100°, dobradiça lateral ou superior) com recortes de módulo; interior com fundo, trilhos, barramentos, disjuntores DIN e fiação. Embutir com fundo dentro da parede e moldura 1 mm à frente da face; sobrepor inteiro à frente da face, encostado nela. Altura de instalação padrão de 1,50 m até o centro. Largura, altura, profundidade e número de posições de disjuntor são EDITÁVEIS e genéricos (CONFERIR), não de fabricante. Doze entradas de eletroduto (uma por posição de disjuntor, seis em cima e seis embaixo) no DN do tipo (20, 25 ou 32). Aceita montagem embutir ou sobrepor e número de módulos DIN (4 a 96, conforme a tabela de capacidade). O interior só é construído com a porta aberta (anguloPorta > 0) ou com mostrarInterior.',
  hospedagem: 'parede',
  parametros: [
    PARAM_DN, PARAM_MONTAGEM, PARAM_MODULOS_DIN, PARAM_MOSTRAR_INTERIOR, PARAM_ANGULO_PORTA, PARAM_LADO_DOBRADICA, PARAM_PORTA_TRANSPARENTE, PARAM_ANGULO_ESPELHO, PARAM_LADO_ESPELHO, PARAM_ESPELHO_INTERNO, PARAM_LIMITE_DESBALANCEAMENTO, PARAM_PENTE_MODULOS, PARAM_USAR_CAIXA_MOLDADA_GERAL,
    PARAM_ALAVANCA_COR, PARAM_ALAVANCA_POSICAO, PARAM_DPS_FALHA, PARAM_FASE, PARAM_MOSTRAR_FIACAO,
    dimensao('L', 'Largura, CONFERIR', 400), dimensao('A', 'Altura, CONFERIR', 500), dimensao('P', 'Profundidade, CONFERIR', 120), PARAM_POSICOES, PARAM_HINST,
    derivado('e', 'Espessura da chapa, CONFERIR', ESPESSURA_CAIXA),
    derivado('trilhos', 'Número de trilhos DIN', '(modulosDIN == 18 ? 1 : (modulosDIN == 54 ? 3 : (modulosDIN == 72 ? 4 : (modulosDIN == 96 ? 4 : max(1, ceil(modulosDIN / 12))))))'),
    derivado('posicoesPorTrilho', 'Posições DIN por trilho', '(modulosDIN == 18 ? 18 : (modulosDIN == 54 ? 18 : (modulosDIN == 72 ? 18 : (modulosDIN == 96 ? 24 : ceil(modulosDIN / trilhos)))))'),
    derivado('barraLargura', 'Largura do barramento', 'max(32, (L - 64) / 2 - 4)'),
    derivado('nTerminais', 'Terminais por barramento', 'clamp(floor(barraLargura / 12), 4, 12)'),
    derivado('zBarramento', 'Altura dos barramentos', 'max(28, (A - 70 - (trilhos - 1) * 120) - 95)'),
    derivado('xBarraNeutro', 'Centro do barramento de neutro', '32 + barraLargura / 2'),
    derivado('xBarraTerra', 'Centro do barramento de terra', 'L - 32 - barraLargura / 2'),
  ],
  corpos: corposQuadroRealista('P', true, { hInst: true, montagem: true }),
  simbolos: [simboloQuadroEsquematico()],
  ligacoes: [
    entrada('a', 'Entrada superior esquerda', ['L / 3', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('b', 'Entrada superior direita', ['2 * L / 3', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('c', 'Entrada inferior esquerda', ['L / 3', 'P / 2', '0'], ['0', '0', '-1']),
    entrada('d', 'Entrada inferior direita', ['2 * L / 3', 'P / 2', '0'], ['0', '0', '-1']),
    entrada('e', 'Entrada superior 1', ['0', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('f', 'Entrada superior 2', ['L / 6', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('g', 'Entrada superior 3', ['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('h', 'Entrada superior 4', ['5 * L / 6', 'P / 2', 'A'], ['0', '0', '1']),
    entrada('i', 'Entrada inferior 1', ['0', 'P / 2', '0'], ['0', '0', '-1']),
    entrada('j', 'Entrada inferior 2', ['L / 6', 'P / 2', '0'], ['0', '0', '-1']),
    entrada('k', 'Entrada inferior 3', ['L / 2', 'P / 2', '0'], ['0', '0', '-1']),
    entrada('l', 'Entrada inferior 4', ['5 * L / 6', 'P / 2', '0'], ['0', '0', '-1']),
  ],
  ifc: { classe: 'IFCELECTRICDISTRIBUTIONBOARD', tipoPredefinido: 'DISTRIBUTIONBOARD' },
  tipos: DNS_QUADRO.map((dn) => ({ id: `dn${dn}`, nome: `DN ${dn} (${POSICOES_PADRAO} posições)`, valores: { DN: dn, L: 400, A: 500, P: 120, posicoes: POSICOES_PADRAO, hInst: 1500 } })),
  // DN 20: o mesmo da ferramenta Eletroduto e das entradas das caixas de luz do catálogo (ficha C8a); com o DN 25 o eletroduto padrão não ligava no quadro.
  tipoPadrao: 'dn20',
});

/** Famílias de quadro do ramo elétrico. UMA lista própria: a lista `ELETRICA` da F5 tem teste de ids exatos. */
export const QUADROS_ELETRICOS: Familia[] = [FAMILIA_QUADRO_ELETRICO];
