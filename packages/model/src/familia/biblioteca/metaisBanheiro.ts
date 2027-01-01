import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import {
  ACABAMENTO, bicaTuboDeParede, duchaManual, fixacaoSobBancada, flexivelAteParede, misturadorDaDucha, monocomandoDeParede, pecaDeBancada,
  pecaEmArco, registroDaDucha, retanguloPlanta, torneiraDeParede, torneiraDeTanque, torneiraRegistroNaPonta, tracoFechado, volanteEmCruz,
} from './metaisCorpos.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, derivado, enumerado, material, nova } from './novosApoio.ts';

/*
 * Metais de banheiro avulsos: torneira e misturador de lavatório na bancada, torneira e misturador de parede e ducha higiênica.
 * Medidas em mm; FRENTE em y = 0, PAREDE em y = P. Nas peças de bancada `hInst` é o TOPO da bancada e o ponto de água fica na
 * parede, abaixo dela, ligado por flexível; nas de parede `hInst` é a altura do próprio ponto. De frente para a parede, a água
 * quente fica à ESQUERDA e a fria à direita.
 *
 * Cada desenho segue um produto à venda, visto em foto em 31/12/2026 (a ideia e as medidas; o modelo é próprio):
 * - torneira de mesa com registro na ponta: Esteves Fit Line 1197 (altura 218,5, alcance 121,5, saída a 143, registro de 76,5) e
 *   1198 (bica alta), mesmo tipo da Deca Link 1197 e 1198;
 * - torneira de mesa em arco: Docol Nova Pertutti (arco com registro lateral);
 * - monocomando de mesa: hansgrohe Rebris E 110 (72557: projeção 133, saída a 109) e Docol Chess; a altura total 149 da bica
 *   baixa vem da ficha Dornbracht 33 507 670;
 * - três furos e misturador de parede com volantes: Deca Duna Clássica 1877 C64 (altura 260) e 1878 C64;
 * - monocomando de parede: hansgrohe Talis 31618 (projeção 165);
 * - torneira de parede de lavatório: Esteves Fit Line 1174 e 1178; de tanque: Deca Max 1153 C34;
 * - ducha higiênica: Deca Izy Plus 1984 C24 (flexível de 1,20 m, DN 15); com misturador: acabamento Deca Level para ducha higiênica.
 * O resto (diâmetros, canoplas, alavancas, punho da ducha, entre-eixos e alturas de instalação) é ESTIMATIVA pela foto.
 */

const CROMADO = 'mat_cromado';
const acabamento = (): Parametro => material(ACABAMENTO, 'Acabamento do metal', CROMADO);

type Agua = 'agua_fria' | 'agua_quente';
/** Entrada de água na parede (direção +y): fria DN 20, quente DN 22, como nos demais aparelhos da biblioteca. */
function entrada(id: Agua, x: string, z: string, quando?: string): Ligacao {
  const fria = id === 'agua_fria';
  return {
    id, nome: fria ? 'Entrada de água fria' : 'Entrada de água quente', dominio: id, sistema: fria ? 'Água fria' : 'Água quente', secao: 'redonda',
    posicao: [x, 'P', z], direcao: ['0', '1', '0'], diametro: fria ? '20' : '22', fluxo: 'entrada', ...(quando ? { quando } : {}),
  };
}

interface Dados {
  corpos: Corpo[];
  ligacoes: Ligacao[];
  simbolos: Simbolo2D[];
}

/** Junta corpos, ligações, símbolo e classe IFC (torneira = `IfcValve`/`FAUCET`) à família de `nova`. */
function metal(f: Familia, d: Dados, ifc: Familia['ifc'] = { classe: 'IFCVALVE', tipoPredefinido: 'FAUCET' }): Familia {
  return { ...f, corpos: d.corpos, corposSubstituemPecas3d: true, ligacoes: d.ligacoes, simbolos: d.simbolos, ifc };
}

/** Caixa nominal (nível de detalhe grosso). */
const nominal = (z: string) => ({ ...bloco('nominal', 'Caixa nominal', '0', '0', z, 'L', 'P', 'A', ACABAMENTO), detalhe3d: ['grosso' as const] });

const circulo = (x: string, y: string, raio: string): Primitivo2D => ({ tipo: 'circulo', centro: [x, y], raio });
/** Contorno em planta da bica (13 mm de meia largura) saindo de uma base redonda de raio 25. */
const contornoBica = (x: string, y: string): Ponto2[] => [
  [`${x} - 13`, '2'], [`${x} - 10`, '0'], [`${x} + 10`, '0'], [`${x} + 13`, '2'], [`${x} + 13`, `${y} - 21`], [`${x} + 23`, `${y} - 10`], [`${x} + 25`, y],
  [`${x} + 18`, `${y} + 18`], [x, `${y} + 25`], [`${x} - 18`, `${y} + 18`], [`${x} - 25`, y], [`${x} - 23`, `${y} - 10`], [`${x} - 13`, `${y} - 21`],
];

// ───────────────────────── bancada ─────────────────────────

const EIXO = 'P - dPar';
const ARCO = 'bica == "arco"';
const PONTA = 'bica == "reta"';

/** Contorno em planta do registro na ponta do tubo: corpo de 39 mm na frente (de 0 a `yR`), tubo de 20 mm e canopla em `y`, ou parede em `y`. */
const contornoPonta = (x: string, y: string, parede: boolean): Ponto2[] => {
  const meia = [['17', '0.6'], ['19.5', '4'], ['19.5', '46'], ['17', '54'], ['10', '60']] as const;
  const fim: Ponto2[] = parede
    ? [[`${x} + 11`, `${y} - 10`], [`${x} + 25`, `${y} - 10`], [`${x} + 25`, y], [`${x} - 25`, y], [`${x} - 25`, `${y} - 10`], [`${x} - 11`, `${y} - 10`]]
    : [[`${x} + 10`, `${y} - 23`], [`${x} + 21`, `${y} - 13`], [`${x} + 25`, y], [`${x} + 18`, `${y} + 17`], [x, `${y} + 25`], [`${x} - 18`, `${y} + 17`], [`${x} - 25`, y], [`${x} - 21`, `${y} - 13`], [`${x} - 10`, `${y} - 23`]];
  return [[`${x} - 4`, '0'], [`${x} + 4`, '0'], ...meia.map(([u, v]): Ponto2 => [`${x} + ${u}`, v]), ...fim, ...[...meia].reverse().map(([u, v]): Ponto2 => [`${x} - ${u}`, v])];
};

/** Torneira de lavatório de mesa, um furo, só água fria. */
export const FAMILIA_TORNEIRA_LAVATORIO: Familia = metal(
  nova({
    id: 'fam_torneira_lavatorio',
    nome: 'Torneira de lavatório de mesa',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Torneira de bancada de um furo: tubo com o registro de 1/4 de volta na ponta, bica baixa ou alta (para cuba de apoio), ou bica em arco com registro lateral. Presa por haste e porca sob a bancada e ligada por flexível ao ponto de água fria na parede. `hInst` é o topo da bancada.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura (canopla, ou com o registro lateral)', 50, 50, 140, 2),
      comprimento('P', 'Profundidade (ponta da bica à parede)', 208, 190, 300, 1),
      comprimento('A', 'Altura total sobre a bancada', 222, 190, 400, 1),
      comprimento('dPar', 'Eixo da torneira à parede', 70, 45, 90, 5),
      comprimento('hInst', 'Altura do topo da bancada', 850, 750, 1100, 10),
      comprimento('esp', 'Espessura da bancada', 20, 10, 40, 1),
      comprimento('hAF', 'Altura do ponto de água fria', 600, 300, 600, 10),
      enumerado('bica', 'Forma da bica', 'reta', [['reta', 'Registro na ponta'], ['arco', 'Em arco, registro lateral']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (eixo à saída)', 'P - dPar - (bica == "arco" ? 13 : 16.5)'),
      derivado('hBica', 'Altura da saída sobre a bancada', 'bica == "arco" ? max(55, A - alc / 2 - 25) : A - 79'),
    ],
    pecas: [nominal('hInst')],
    tipos: [
      { id: 'baixa', nome: 'Bica baixa 121 × 143', valores: { L: 50, P: 208, A: 222, bica: 'reta' } },
      { id: 'alta', nome: 'Bica alta 140 × 240 (cuba de apoio)', valores: { L: 50, P: 227, A: 319, bica: 'reta' } },
      { id: 'arco', nome: 'Bica em arco 150 × 180', valores: { L: 116, P: 233, A: 280, bica: 'arco' } },
    ],
    tipoPadrao: 'baixa',
  }),
  {
    corpos: [
      ...torneiraRegistroNaPonta('reta', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', PONTA),
      ...pecaEmArco('arco', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', true, ARCO),
      ...fixacaoSobBancada('fix', 'L / 2', EIXO, 'hInst', 'esp'),
      ...flexivelAteParede('af', 'água fria', 'L / 2', 'hAF', 'L / 2', EIXO, 'hInst - esp - 26'),
    ],
    ligacoes: [entrada('agua_fria', 'L / 2', 'hAF')],
    simbolos: [
      { ...simboloComMascara(contornoPonta('L / 2', EIXO, false), [circulo('L / 2', '22', '19'), circulo('L / 2', EIXO, '10')]), quando: PONTA },
      { ...simboloComMascara(contornoBica('L / 2', EIXO), [circulo('L / 2', EIXO, '15'), tracoFechado(retanguloPlanta('L / 2 + 15', `${EIXO} - 4`, 'L - 6', `${EIXO} + 4`))]), id: 'planta_arco', quando: ARCO },
    ],
  },
);

const MONO = 'modelo == "monocomando"';
const TRES = 'modelo == "tres_furos"';

/** Misturador de lavatório de mesa: monocomando de um furo ou três furos com volantes. */
export const FAMILIA_MISTURADOR_LAVATORIO: Familia = metal(
  nova({
    id: 'fam_misturador_lavatorio',
    nome: 'Misturador de lavatório de mesa',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Misturador de bancada: monocomando de um furo (bica baixa ou alta) ou três furos com volantes em cruz e bica em arco. Dois flexíveis levam a água quente (esquerda) e a fria (direita) dos pontos na parede. `hInst` é o topo da bancada.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura (com os pontos de água)', 152, 152, 330, 2),
      comprimento('P', 'Profundidade (ponta da bica à parede)', 188, 185, 300, 1),
      comprimento('A', 'Altura total sobre a bancada', 149, 126, 400, 1),
      comprimento('dPar', 'Eixo do misturador à parede', 70, 45, 90, 5),
      comprimento('hInst', 'Altura do topo da bancada', 850, 750, 1100, 10),
      comprimento('esp', 'Espessura da bancada', 20, 10, 40, 1),
      comprimento('hAF', 'Altura do ponto de água fria', 600, 300, 600, 10),
      comprimento('hAQ', 'Altura do ponto de água quente', 600, 300, 600, 10),
      enumerado('modelo', 'Modelo', 'monocomando', [['monocomando', 'Monocomando (um furo)'], ['tres_furos', 'Três furos com volantes']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (eixo à saída)', 'P - 13 - dPar'),
      derivado('hBica', 'Altura da saída sobre a bancada', 'modelo == "tres_furos" ? max(55, A - alc / 2 - 25) : A - 69'),
      derivado('ent', 'Distância entre os pontos de água', 'modelo == "tres_furos" ? max(130, L - 74) : L - 52'),
    ],
    pecas: [nominal('hInst')],
    tipos: [
      { id: 'mono_baixo', nome: 'Monocomando bica baixa 105 × 80', valores: { L: 152, P: 188, A: 149, modelo: 'monocomando' } },
      { id: 'mono_medio', nome: 'Monocomando bica média 133 × 109', valores: { L: 152, P: 216, A: 178, modelo: 'monocomando' } },
      { id: 'mono_alto', nome: 'Monocomando bica alta 150 × 220 (cuba de apoio)', valores: { L: 152, P: 233, A: 289, modelo: 'monocomando' } },
      { id: 'tres_furos', nome: 'Três furos com volantes, bica 130 × 170', valores: { L: 274, P: 213, A: 260, modelo: 'tres_furos' } },
    ],
    tipoPadrao: 'mono_baixo',
  }),
  {
    corpos: [
      ...pecaDeBancada('mono', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', MONO),
      ...pecaEmArco('arco', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', false, TRES),
      ...volanteEmCruz('volQ', 'L / 2 - ent / 2', EIXO, 'hInst', true, '31', 'mat_modulo_vermelho', TRES),
      ...volanteEmCruz('volF', 'L / 2 + ent / 2', EIXO, 'hInst', true, '31', 'mat_pvc_azul', TRES),
      ...fixacaoSobBancada('fix', 'L / 2', EIXO, 'hInst', 'esp'),
      ...[...fixacaoSobBancada('fixQ', 'L / 2 - ent / 2', EIXO, 'hInst', 'esp'), ...fixacaoSobBancada('fixF', 'L / 2 + ent / 2', EIXO, 'hInst', 'esp')].map((c) => ({ ...c, quando: TRES })),
      ...flexivelAteParede('aq', 'água quente', 'L / 2 - ent / 2', 'hAQ', `L / 2 - (${TRES} ? ent / 2 : 7)`, EIXO, 'hInst - esp - 26'),
      ...flexivelAteParede('af', 'água fria', 'L / 2 + ent / 2', 'hAF', `L / 2 + (${TRES} ? ent / 2 : 7)`, EIXO, 'hInst - esp - 26'),
    ],
    ligacoes: [entrada('agua_fria', 'L / 2 + ent / 2', 'hAF'), entrada('agua_quente', 'L / 2 - ent / 2', 'hAQ')],
    simbolos: [
      {
        ...simboloComMascara(
          [['L / 2 - 18', '0'], ['L / 2 + 18', '0'], ['L / 2 + 21', `${EIXO} - 14`], ['L / 2 + 25', EIXO], ['L / 2 + 18', `${EIXO} + 18`], ['L / 2', `${EIXO} + 25`], ['L / 2 - 18', `${EIXO} + 18`], ['L / 2 - 25', EIXO], ['L / 2 - 21', `${EIXO} - 14`]],
          [circulo('L / 2', EIXO, '23'), tracoFechado(retanguloPlanta('L / 2 - 14', `${EIXO} - 92`, 'L / 2 + 14', `${EIXO} - 18`))],
        ),
        quando: MONO,
      },
      {
        ...simboloComMascara(contornoBica('L / 2', EIXO), (['L / 2 - ent / 2', 'L / 2 + ent / 2'] as const).flatMap((x): Primitivo2D[] => [
          circulo(x, EIXO, '25'),
          { tipo: 'linha', de: [`${x} - 31`, EIXO], ate: [`${x} + 31`, EIXO] },
          { tipo: 'linha', de: [x, `${EIXO} - 31`], ate: [x, `${EIXO} + 31`] },
        ])),
        id: 'planta_tres_furos', quando: TRES,
      },
    ],
  },
);

// ───────────────────────── parede ─────────────────────────

const LAV = 'modelo == "lavatorio"';
const TANQUE = 'modelo == "tanque"';

/** Torneira de parede para lavatório ou tanque. */
export const FAMILIA_TORNEIRA_PAREDE: Familia = metal(
  nova({
    id: 'fam_torneira_parede',
    nome: 'Torneira de parede',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Torneira de parede: para lavatório, tubo com o registro de 1/4 de volta na ponta; para tanque, corpo horizontal com volante de quatro pontas em cima e bico para mangueira. `hInst` é a altura do ponto de água fria.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura (diâmetro da canopla)', 50, 50, 80, 1),
      comprimento('P', 'Projeção da parede', 186, 155, 275, 1),
      comprimento('A', 'Altura da peça', 115, 90, 150, 1),
      comprimento('hInst', 'Altura do ponto de água fria', 1000, 400, 1400, 10),
      enumerado('modelo', 'Modelo', 'lavatorio', [['lavatorio', 'Lavatório (arejador)'], ['tanque', 'Tanque (bico para mangueira)']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (parede à saída)', 'modelo == "tanque" ? P - 15.6 : P - 16.5'),
      derivado('joelho', 'Dobra do tubo à parede', 'max(35, min(alc - 60, alc - 9.2 - (A - L / 2 - 53.6) / 0.364))'),
      derivado('queda', 'Queda da bica abaixo do ponto', 'max(37, A - 53)'),
      derivado('zBase', 'Cota de baixo da peça', 'modelo == "tanque" ? hInst - queda : hInst - L / 2'),
    ],
    pecas: [nominal('zBase')],
    tipos: [
      { id: 'lavatorio', nome: 'Lavatório, alcance 170 (1,00 m)', valores: { L: 50, P: 186, A: 115, hInst: 1000, modelo: 'lavatorio' } },
      { id: 'lavatorio_longa', nome: 'Lavatório, alcance 220 (1,05 m)', valores: { L: 50, P: 236, A: 120, hInst: 1050, modelo: 'lavatorio' } },
      { id: 'tanque', nome: 'Tanque, alcance 180 (1,10 m)', valores: { L: 62, P: 196, A: 103, hInst: 1100, modelo: 'tanque' } },
    ],
    tipoPadrao: 'lavatorio',
  }),
  {
    corpos: [...torneiraDeParede('lav', 'L / 2', 'hInst', 'alc', 'joelho', LAV), ...torneiraDeTanque('tq', 'L / 2', 'hInst', 'alc', TANQUE)],
    ligacoes: [entrada('agua_fria', 'L / 2', 'hInst')],
    simbolos: [
      { ...simboloComMascara(contornoPonta('L / 2', 'P', true), [circulo('L / 2', '22', '19')]), quando: LAV },
      {
        ...simboloComMascara(
          [['0', 'P'], ['0', 'P - 8'], ['L / 2 - 14', 'P - 10'], ['L / 2 - 14', '3'], ['L / 2 - 10', '0'], ['L / 2 + 10', '0'], ['L / 2 + 14', '3'], ['L / 2 + 14', 'P - 10'], ['L', 'P - 8'], ['L', 'P']],
          [circulo('L / 2', 'P - 50', '12'), tracoFechado(retanguloPlanta('L / 2 - 27', 'P - 56', 'L / 2 + 27', 'P - 44')), tracoFechado(retanguloPlanta('L / 2 - 6', 'P - 77', 'L / 2 + 6', 'P - 23'))],
        ),
        id: 'planta_tanque', quando: TANQUE,
      },
    ],
  },
);

const VOLANTES = 'modelo == "volantes"';
const MONO_PAREDE = 'modelo == "monocomando"';

/** Misturador de lavatório de parede: bica central com dois volantes, ou monocomando embutido ao lado da bica. */
export const FAMILIA_MISTURADOR_PAREDE: Familia = metal(
  nova({
    id: 'fam_misturador_parede',
    nome: 'Misturador de lavatório de parede',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Misturador de parede para lavatório: bica de tubo com volantes de água quente (esquerda) e fria (direita), ou monocomando com bica e manípulo na mesma placa. O corpo de mistura embutido na parede não é modelado. `hInst` é a altura dos pontos.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 280, 240, 330, 2),
      comprimento('P', 'Projeção da parede', 178, 155, 275, 1),
      comprimento('A', 'Altura da peça', 96, 80, 150, 1),
      comprimento('hInst', 'Altura dos pontos de água', 1050, 400, 1400, 10),
      enumerado('modelo', 'Modelo', 'volantes', [['volantes', 'Dois volantes'], ['monocomando', 'Monocomando']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (parede à saída)', 'P - 13'),
      derivado('ent', 'Distância entre os pontos de água', 'L - 80'),
      derivado('rV', 'Raio dos volantes', '31'),
      derivado('queda', 'Queda da bica abaixo do ponto', 'A - 31'),
      derivado('zBase', 'Cota de baixo da peça', 'modelo == "monocomando" ? hInst + 38 - A : hInst - queda'),
    ],
    pecas: [nominal('zBase')],
    tipos: [
      { id: 'volantes', nome: 'Dois volantes, alcance 165 (1,05 m)', valores: { L: 280, P: 178, A: 96, modelo: 'volantes' } },
      { id: 'monocomando', nome: 'Monocomando, alcance 165 (1,05 m)', valores: { L: 240, P: 178, A: 126, modelo: 'monocomando' } },
      { id: 'monocomando_longo', nome: 'Monocomando, alcance 225 (1,05 m)', valores: { L: 240, P: 238, A: 126, modelo: 'monocomando' } },
    ],
    tipoPadrao: 'volantes',
  }),
  {
    corpos: [
      ...bicaTuboDeParede('bica', 'L / 2', 'hInst', 'alc', 'queda', VOLANTES),
      ...volanteEmCruz('volQ', 'L / 2 - ent / 2', 'P', 'hInst', false, 'rV', 'mat_modulo_vermelho', VOLANTES),
      ...volanteEmCruz('volF', 'L / 2 + ent / 2', 'P', 'hInst', false, 'rV', 'mat_pvc_azul', VOLANTES),
      ...monocomandoDeParede('cmd', 'L / 2', 'L / 2 + ent / 2', 'hInst', 'alc', 'A - 39', MONO_PAREDE),
    ],
    ligacoes: [entrada('agua_fria', 'L / 2 + ent / 2', 'hInst'), entrada('agua_quente', 'L / 2 - ent / 2', 'hInst')],
    simbolos: [
      {
        ...simboloComMascara(retanguloPlanta('L / 2 - 14', '0', 'L / 2 + 14', 'P'), (['L / 2 - ent / 2', 'L / 2 + ent / 2'] as const).flatMap((x) => [
          tracoFechado(retanguloPlanta(`${x} - 14`, 'P - 56', `${x} + 14`, 'P')),
          tracoFechado(retanguloPlanta(`${x} - rV - 3`, 'P - 50', `${x} + rV + 3`, 'P - 42')),
        ])),
        quando: VOLANTES,
      },
      {
        ...simboloComMascara(retanguloPlanta('L / 2 - 14', '0', 'L / 2 + 14', 'P'), [
          tracoFechado(retanguloPlanta('L / 2 - 38', 'P - 8', 'L / 2 + ent / 2 + 38', 'P')),
          tracoFechado(retanguloPlanta('L / 2 + ent / 2 - 23', 'P - 64', 'L / 2 + ent / 2 + 23', 'P - 8')),
        ]),
        id: 'planta_monocomando', quando: MONO_PAREDE,
      },
    ],
  },
);

// ───────────────────────── ducha higiênica ─────────────────────────

const FRIA = 'agua == "fria"';
const MISTA = 'agua == "misturador"';

/** Ducha higiênica de parede: registro ou misturador, mangueira de 1,20 m, suporte e ducha manual com gatilho. */
export const FAMILIA_DUCHA_HIGIENICA: Familia = metal(
  nova({
    id: 'fam_ducha_higienica',
    nome: 'Ducha higiênica',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Ducha higiênica de parede com registro de 1/4 de volta (só água fria) ou misturador monocomando embutido (placa e alavanca), mangueira flexível de 1,20 m, suporte e ducha manual com gatilho. `hInst` é a altura do ponto; a mangueira desce 56 cm abaixo dele.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 240, 240, 360, 2),
      comprimento('P', 'Projeção da parede', 96, 96, 130, 1),
      comprimento('A', 'Altura do registro ao topo da ducha', 257, 240, 300, 1),
      comprimento('hInst', 'Altura do ponto de água', 650, 600, 1100, 10),
      enumerado('agua', 'Alimentação', 'fria', [['fria', 'Só água fria'], ['misturador', 'Água fria e quente']]),
      acabamento(),
      derivado('xV', 'Posição do registro', 'agua == "misturador" ? max(136, L - 140) : 80'),
      derivado('dxS', 'Afastamento do suporte', 'L - xV - 24'),
    ],
    pecas: [nominal('hInst - 40')],
    tipos: [
      { id: 'fria', nome: 'Com registro, água fria (0,65 m)', valores: { L: 240, hInst: 650, agua: 'fria' } },
      { id: 'misturador', nome: 'Com misturador (0,65 m)', valores: { L: 300, hInst: 650, agua: 'misturador' } },
    ],
    tipoPadrao: 'fria',
  }),
  {
    corpos: [...registroDaDucha('reg', 'xV', 'hInst', FRIA), ...misturadorDaDucha('mist', '55', 'xV', 'hInst', MISTA), ...duchaManual('ducha', 'xV', 'hInst')],
    ligacoes: [
      entrada('agua_fria', 'agua == "misturador" ? 95 : xV', 'hInst'),
      entrada('agua_quente', '15', 'hInst', MISTA),
    ],
    simbolos: [
      { ...simboloComMascara(
        [['xV - 30', 'P'], ['xV - 30', 'P - 7'], ['xV - 15', 'P - 9'], ['xV - 15', 'P - 66'], ['xV + 15', 'P - 66'], ['xV + 15', 'P - 9'], ['xV + 30', 'P - 7'], ['xV + 30', 'P']],
        [tracoFechado(retanguloPlanta('xV - 46', 'P - 66', 'xV - 4', 'P - 58')), ...simboloDucha()],
      ), quando: FRIA },
      { ...simboloComMascara([['0', 'P'], ['0', 'P - 9'], ['32', 'P - 9'], ['32', 'P - 60'], ['78', 'P - 60'], ['78', 'P - 9'], ['110', 'P - 9'], ['110', 'P']], [
        tracoFechado(retanguloPlanta('xV - 26', 'P - 8', 'xV + 26', 'P')), tracoFechado(retanguloPlanta('xV - 12', 'P - 44', 'xV + 12', 'P - 8')), ...simboloDucha(),
      ]), id: 'planta_misturador', quando: MISTA },
    ],
  },
  { classe: 'IFCSANITARYTERMINAL', tipoPredefinido: 'USERDEFINED' },
);

function simboloDucha(): Primitivo2D[] {
  const x = 'xV + dxS';
  return [tracoFechado(retanguloPlanta(`${x} - 8`, '76', `${x} + 8`, 'P')), circulo(x, '58', '18'), tracoFechado([[`${x} - 11`, '43'], [`${x} - 19`, '14'], [`${x} + 19`, '14'], [`${x} + 11`, '43']])];
}

/** Metais de banheiro avulsos, na ordem da biblioteca. */
export const METAIS_BANHEIRO: Familia[] = [
  FAMILIA_TORNEIRA_LAVATORIO, FAMILIA_MISTURADOR_LAVATORIO, FAMILIA_TORNEIRA_PAREDE, FAMILIA_MISTURADOR_PAREDE, FAMILIA_DUCHA_HIGIENICA,
];
