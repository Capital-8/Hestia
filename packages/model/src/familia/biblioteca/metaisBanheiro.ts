import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import {
  ACABAMENTO, bicaCentralDeParede, comandoDeParede, duchaManual, fixacaoSobBancada, flexivelAteParede, misturadorDaDucha,
  pecaDeBancada, pecaDeParede, pecaEmArco, registroDaDucha, retanguloPlanta, tracoFechado, volanteEmCruz,
} from './metaisCorpos.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, derivado, enumerado, material, nova } from './novosApoio.ts';

/*
 * Metais de banheiro avulsos: torneira e misturador de lavatório na bancada, torneira e misturador de parede e ducha higiênica.
 * Medidas em mm; FRENTE em y = 0, PAREDE em y = P. Nas peças de bancada `hInst` é o TOPO da bancada e o ponto de água fica na
 * parede, abaixo dela, ligado por flexível; nas de parede `hInst` é a altura do próprio ponto. De frente para a parede, a água
 * quente fica à ESQUERDA e a fria à direita.
 *
 * Medidas de ficha de produto (só dimensões):
 * - monocomando bica baixa: projeção 105, saída a 80, altura total 149, furo 35 (Dornbracht 33 507 670);
 * - monocomando médio: projeção 133, saída a 109, flexíveis 3/8" (hansgrohe Rebris E 110, 72557670);
 * - torneira bica alta: altura 220, comprimento 179, furo 25 (Docol Lift) e altura 317, comprimento 177, furo 25 (DocolStillo);
 * - monocomando de parede: projeção 165 (hansgrohe Talis, 31618000);
 * - ducha higiênica: flexível de 1,20 m e rosca DN 15 (Deca 1984.C37 e linha 1984 da Lorenzetti).
 * O resto (diâmetros de corpo, canoplas, alavancas, punho da ducha, entre-eixos e alturas de instalação) é ESTIMATIVA.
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

/** Torneira de lavatório de mesa, um furo, só água fria. */
export const FAMILIA_TORNEIRA_LAVATORIO: Familia = metal(
  nova({
    id: 'fam_torneira_lavatorio',
    nome: 'Torneira de lavatório de mesa',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao:
      'Torneira de bancada de um furo, com bica baixa, alta (para cuba de apoio) ou em arco, registro de 1/4 de volta e arejador. Presa por haste e porca sob a bancada e ligada por flexível ao ponto de água fria na parede. `hInst` é o topo da bancada.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura com o registro', 116, 100, 140, 2),
      comprimento('P', 'Profundidade (ponta da bica à parede)', 198, 185, 300, 1),
      comprimento('A', 'Altura total sobre a bancada', 133, 110, 380, 1),
      comprimento('dPar', 'Eixo da torneira à parede', 70, 45, 90, 5),
      comprimento('hInst', 'Altura do topo da bancada', 850, 750, 1100, 10),
      comprimento('esp', 'Espessura da bancada', 20, 10, 40, 1),
      comprimento('hAF', 'Altura do ponto de água fria', 600, 300, 600, 10),
      enumerado('bica', 'Forma da bica', 'reta', [['reta', 'Bica reta'], ['arco', 'Bica em arco']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (eixo à saída)', 'P - 13 - dPar'),
      derivado('hBica', 'Altura da saída sobre a bancada', 'bica == "arco" ? max(55, A - alc / 2 - 25) : A - 53'),
    ],
    pecas: [nominal('hInst')],
    tipos: [
      { id: 'baixa', nome: 'Bica baixa 115 × 80', valores: { P: 198, A: 133, bica: 'reta' } },
      { id: 'alta', nome: 'Bica alta 140 × 167 (cuba de apoio)', valores: { P: 223, A: 220, bica: 'reta' } },
      { id: 'alta_longa', nome: 'Bica alta 140 × 264 (cuba de apoio alta)', valores: { P: 223, A: 317, bica: 'reta' } },
      { id: 'arco', nome: 'Bica em arco 150 × 180', valores: { P: 233, A: 280, bica: 'arco' } },
    ],
    tipoPadrao: 'baixa',
  }),
  {
    corpos: [
      ...pecaDeBancada('reta', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', false, 'bica == "reta"'),
      ...pecaEmArco('arco', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', true, 'bica == "arco"'),
      ...fixacaoSobBancada('fix', 'L / 2', EIXO, 'hInst', 'esp'),
      ...flexivelAteParede('af', 'água fria', 'L / 2', 'hAF', 'L / 2', EIXO, 'hInst - esp - 26'),
    ],
    ligacoes: [entrada('agua_fria', 'L / 2', 'hAF')],
    simbolos: [simboloComMascara(contornoBica('L / 2', EIXO), [circulo('L / 2', EIXO, '15'), tracoFechado(retanguloPlanta('L / 2 + 15', `${EIXO} - 4`, 'L - 6', `${EIXO} + 4`))])],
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
      { id: 'tres_furos', nome: 'Três furos com volantes, bica 130 × 90', valores: { L: 274, P: 213, A: 180, modelo: 'tres_furos' } },
    ],
    tipoPadrao: 'mono_baixo',
  }),
  {
    corpos: [
      ...pecaDeBancada('mono', 'L / 2', EIXO, 'hInst', 'hBica', 'alc', true, MONO),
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
      { ...simboloComMascara(contornoBica('L / 2', EIXO), [circulo('L / 2', EIXO, '20'), tracoFechado(retanguloPlanta('L / 2 - 8', `${EIXO} - 90`, 'L / 2 + 8', `${EIXO} - 20`))]), quando: MONO },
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
      'Torneira de parede com canopla, corpo horizontal e registro de 1/4 de volta em cima: bica fundida com arejador para lavatório, ou bica de tubo com bico roscado para tanque. `hInst` é a altura do ponto de água fria.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura (diâmetro da canopla)', 62, 54, 80, 1),
      comprimento('P', 'Projeção da parede', 183, 155, 275, 1),
      comprimento('A', 'Altura da peça', 75, 72, 130, 1),
      comprimento('hInst', 'Altura do ponto de água fria', 1000, 400, 1400, 10),
      enumerado('modelo', 'Modelo', 'lavatorio', [['lavatorio', 'Lavatório (arejador)'], ['tanque', 'Tanque (bico para mangueira)']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (parede à saída)', 'P - 13'),
      derivado('hC', 'Altura do castelo do registro', 'modelo == "tanque" ? 18 : A - 57'),
      derivado('queda', 'Queda da bica abaixo do ponto', 'modelo == "tanque" ? max(45, A - 53) : 22'),
      derivado('zBase', 'Cota da saída', 'hInst - queda'),
    ],
    pecas: [nominal('zBase')],
    tipos: [
      { id: 'lavatorio', nome: 'Lavatório, alcance 170 (1,00 m)', valores: { P: 183, A: 75, hInst: 1000, modelo: 'lavatorio' } },
      { id: 'lavatorio_longa', nome: 'Lavatório, alcance 220 (1,05 m)', valores: { P: 233, A: 75, hInst: 1050, modelo: 'lavatorio' } },
      { id: 'tanque', nome: 'Tanque, alcance 180 (1,10 m)', valores: { P: 193, A: 103, hInst: 1100, modelo: 'tanque' } },
    ],
    tipoPadrao: 'lavatorio',
  }),
  {
    corpos: [...pecaDeParede('lav', 'L / 2', 'hInst', 'alc', false, LAV), ...pecaDeParede('tq', 'L / 2', 'hInst', 'alc', true, TANQUE)],
    ligacoes: [entrada('agua_fria', 'L / 2', 'hInst')],
    simbolos: [simboloComMascara(
      [['0', 'P'], ['0', 'P - 8'], ['L / 2 - 14', 'P - 10'], ['L / 2 - 14', '3'], ['L / 2 - 10', '0'], ['L / 2 + 10', '0'], ['L / 2 + 14', '3'], ['L / 2 + 14', 'P - 10'], ['L', 'P - 8'], ['L', 'P']],
      [circulo('L / 2', 'P - 48', '14'), tracoFechado(retanguloPlanta('L / 2 - 7', 'P - 114', 'L / 2 + 7', 'P - 62'))],
    )],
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
      'Misturador de parede para lavatório: bica central com volantes de água quente (esquerda) e fria (direita), ou monocomando à direita da bica. O corpo de mistura embutido na parede não é modelado. `hInst` é a altura dos pontos.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 280, 240, 330, 2),
      comprimento('P', 'Projeção da parede', 178, 155, 275, 1),
      comprimento('A', 'Altura da peça', 72, 66, 150, 1),
      comprimento('hInst', 'Altura dos pontos de água', 1050, 400, 1400, 10),
      enumerado('modelo', 'Modelo', 'volantes', [['volantes', 'Dois volantes'], ['monocomando', 'Monocomando']]),
      acabamento(),
      derivado('alc', 'Alcance da bica (parede à saída)', 'P - 13'),
      derivado('ent', 'Distância entre os pontos de água', 'L - 80'),
      derivado('rV', 'Raio dos volantes', 'min(44, A / 2 - 5)'),
      derivado('zBase', 'Cota de baixo da peça', 'modelo == "monocomando" ? hInst - 40 : hInst - A / 2'),
    ],
    pecas: [nominal('zBase')],
    tipos: [
      { id: 'volantes', nome: 'Dois volantes, alcance 165 (1,05 m)', valores: { L: 280, P: 178, A: 72, modelo: 'volantes' } },
      { id: 'monocomando', nome: 'Monocomando, alcance 165 (1,05 m)', valores: { L: 240, P: 178, A: 132, modelo: 'monocomando' } },
      { id: 'monocomando_longo', nome: 'Monocomando, alcance 225 (1,05 m)', valores: { L: 240, P: 238, A: 132, modelo: 'monocomando' } },
    ],
    tipoPadrao: 'volantes',
  }),
  {
    corpos: [
      ...bicaCentralDeParede('bica', 'L / 2', 'hInst', 'alc'),
      ...volanteEmCruz('volQ', 'L / 2 - ent / 2', 'P', 'hInst', false, 'rV', 'mat_modulo_vermelho', VOLANTES),
      ...volanteEmCruz('volF', 'L / 2 + ent / 2', 'P', 'hInst', false, 'rV', 'mat_pvc_azul', VOLANTES),
      ...comandoDeParede('cmd', 'L / 2 + ent / 2', 'hInst', MONO_PAREDE),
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
          tracoFechado(retanguloPlanta('L / 2 + ent / 2 - 39', 'P - 8', 'L / 2 + ent / 2 + 39', 'P')),
          tracoFechado(retanguloPlanta('L / 2 + ent / 2 - 20', 'P - 54', 'L / 2 + ent / 2 + 20', 'P - 8')),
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
      'Ducha higiênica de parede com registro de 1/4 de volta (só água fria) ou misturador monocomando, mangueira flexível de 1,20 m, suporte e ducha manual com gatilho. `hInst` é a altura do ponto; a mangueira desce 56 cm abaixo dele.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 190, 180, 300, 2),
      comprimento('P', 'Projeção da parede', 96, 96, 130, 1),
      comprimento('A', 'Altura do registro ao topo da ducha', 257, 240, 300, 1),
      comprimento('hInst', 'Altura do ponto de água', 650, 600, 1100, 10),
      enumerado('agua', 'Alimentação', 'fria', [['fria', 'Só água fria'], ['misturador', 'Água fria e quente']]),
      acabamento(),
      derivado('xV', 'Posição do registro', 'agua == "misturador" ? 110 : 56'),
      derivado('dxS', 'Afastamento do suporte', 'max(90, L - xV - 24)'),
    ],
    pecas: [nominal('hInst - 40')],
    tipos: [
      { id: 'fria', nome: 'Com registro, água fria (0,65 m)', valores: { L: 190, hInst: 650, agua: 'fria' } },
      { id: 'misturador', nome: 'Com misturador (0,65 m)', valores: { L: 244, hInst: 650, agua: 'misturador' } },
    ],
    tipoPadrao: 'fria',
  }),
  {
    corpos: [...registroDaDucha('reg', 'xV', 'hInst', FRIA), ...misturadorDaDucha('mist', 'xV', 'hInst', MISTA), ...duchaManual('ducha', 'xV', 'hInst')],
    ligacoes: [
      entrada('agua_fria', 'agua == "misturador" ? xV + 75 : xV', 'hInst'),
      entrada('agua_quente', 'xV - 75', 'hInst', MISTA),
    ],
    simbolos: [
      { ...simboloComMascara(
        [['xV - 30', 'P'], ['xV - 30', 'P - 7'], ['xV - 15', 'P - 9'], ['xV - 15', 'P - 66'], ['xV + 15', 'P - 66'], ['xV + 15', 'P - 9'], ['xV + 30', 'P - 7'], ['xV + 30', 'P']],
        [tracoFechado(retanguloPlanta('xV - 46', 'P - 66', 'xV - 4', 'P - 58')), ...simboloDucha()],
      ), quando: FRIA },
      { ...simboloComMascara(retanguloPlanta('xV - 96', 'P - 50', 'xV + 96', 'P - 14'), [
        tracoFechado(retanguloPlanta('xV - 105', 'P - 8', 'xV - 45', 'P')), tracoFechado(retanguloPlanta('xV + 45', 'P - 8', 'xV + 105', 'P')),
        tracoFechado(retanguloPlanta('xV - 20', 'P - 82', 'xV + 20', 'P - 50')), ...simboloDucha(),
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
