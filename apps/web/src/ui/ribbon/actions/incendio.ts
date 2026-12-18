import { abrirQuantitativoPreventivo, colocarLegendaDePlacas, coberturaLigadaNaVistaAtiva, conferirPreventivo, iniciarAbrigoGas, iniciarSuporteExtintor, iniciarVentilacaoPermanente, iniciarDispositivoDeAlarme, iniciarExtintor, iniciarHidrante, iniciarPlaca, mostrarCobertura, sugerirPlacasDaRota, type TipoExtintor, type TipoHidrante, type TipoPlaca } from '../../preventivo/preventivoAcoes.ts';
import { useUi } from '../../../editor/state.ts';
import { t } from '../model.ts';
import type { ActionDef } from './ctx.ts';


/*
 * Botões do painel Incêndio (fichas M94 a M98; cada ficha acrescenta o seu bloco ao FIM). Colocar equipamento é a colocação normal
 * da Biblioteca com o tipo escolhido: nada é sugerido nem posto pelo programa. Conferir só LISTA avisos; não corrige.
 */

const extintor = (tipo: TipoExtintor, pt: string, en: string): ActionDef => ({
  label: t(pt, en),
  icon: 'mepEquipamento',
  hint: t('Coloca o extintor na planta (a base na altura da nota "Altura da base"). Clique para posicionar, R gira, Esc cancela.', 'Places the extinguisher on the plan (base at the "Base height" note). Click to place, R rotates, Esc cancels.'),
  run: () => { iniciarExtintor(tipo); },
});

const placa = (tipo: TipoPlaca, pt: string, en: string): ActionDef => ({
  label: t(pt, en),
  icon: 'mepEquipamento',
  hint: t('Coloca a placa de sinalização na parede. Clique para posicionar, Esc cancela.', 'Places the safety sign on the wall. Click to place, Esc cancels.'),
  run: () => { iniciarPlaca(tipo); },
});

const hidrante = (tipo: TipoHidrante, pt: string, en: string): ActionDef => ({
  label: t(pt, en),
  icon: 'mepEquipamento',
  hint: t('Coloca o equipamento na parede, com o registro na altura da nota "Altura do registro". Clique para posicionar, R gira, Esc cancela. Para ligar à rede use Ligar todas as portas.', 'Places the equipment on the wall, with the valve at the "Valve height" note. Click to place, R rotates, Esc cancels. To connect it to the network use Connect all ports.'),
  run: () => { iniciarHidrante(tipo); },
});

const alarme = (familiaId: string, pt: string, en: string): ActionDef => ({
  label: t(pt, en),
  icon: 'mepEquipamento',
  hint: t('Coloca o dispositivo onde você clicar, na altura da nota do projeto. O programa nunca sugere a posição. Depois crie o circuito de alarme ou de emergência com a seleção.', 'Places the device where you click, at the project note height. The program never suggests the position. Then create the alarm or emergency circuit from the selection.'),
  run: () => { iniciarDispositivoDeAlarme(familiaId); },
});

export const incendioActions = {
  // M94: extintores
  incExtintorPqs4: extintor('pqs4', 'Pó químico 4 kg', 'Dry powder 4 kg'),
  incExtintorPqs6: extintor('pqs6', 'Pó químico 6 kg', 'Dry powder 6 kg'),
  incExtintorPqs12: extintor('pqs12', 'Pó químico 12 kg', 'Dry powder 12 kg'),
  incExtintorCo2_4: extintor('co2_4', 'CO2 4 kg', 'CO2 4 kg'),
  incExtintorCo2_6: extintor('co2_6', 'CO2 6 kg', 'CO2 6 kg'),
  incExtintorAgua10: extintor('agua10', 'Água 10 L', 'Water 10 L'),
  incPlacaSaida: placa('saida', 'Placa de saída', 'Exit sign'),
  incPlacaExtintor: placa('extintor', 'Placa de extintor', 'Extinguisher sign'),
  incPlacaHidrante: placa('hidrante', 'Placa de hidrante', 'Hydrant sign'),
  incPlacaAlarme: placa('alarme', 'Placa de acionador', 'Alarm call point sign'),
  incPlacaSeta: placa('seta', 'Placa de seta', 'Arrow sign'),
  incMostrarCobertura: {
    label: t('Mostrar cobertura', 'Show coverage'),
    icon: 'eye',
    hint: t('Pinta na planta o que cada extintor alcança andando (sem atravessar parede): verde alcança, vermelho não. Clique de novo para desligar.', 'Paints on the plan what each extinguisher reaches on foot (without crossing walls): green is reached, red is not. Click again to turn off.'),
    run: () => { mostrarCobertura('extintores'); },
    pressed: () => coberturaLigadaNaVistaAtiva('extintores'),
  },
  incConferirExtintores: {
    label: t('Conferir extintores', 'Check extinguishers'),
    icon: 'check',
    hint: t('Lista o que está fora do alcance e extintor com alça alta, base baixa ou sem placa. Só confere; não corrige nem sugere onde colocar.', 'Lists what is out of reach and extinguishers with a high handle, low base or no sign. It only checks; it does not fix or suggest where to place.'),
    run: () => { conferirPreventivo('extintores'); },
  },
  // M98: rota de fuga (o botão da ferramenta fica na faixa; aqui só a sugestão de placas e a conferência)
  incSugerirPlacas: {
    label: t('Sugerir placas', 'Suggest signs'),
    icon: 'eye',
    hint: t('Mostra em cinza as placas de saída e as setas ao longo da rota de fuga. Enter aplica numa só operação; Esc cancela. Só placas de sinalização: nunca luminária, tomada nem bloco de emergência.', 'Shows in gray the exit signs and arrows along the escape route. Enter applies in one operation; Esc cancels. Safety signs only: never luminaires, outlets or emergency blocks.'),
    run: () => { sugerirPlacasDaRota(); },
  },
  incLegendaPlacas: {
    label: t('Legenda de placas', 'Sign legend'),
    icon: 'schedule',
    hint: t('Coloca na prancha a legenda numerada das placas do pavimento: o mesmo número da chamada na planta, com o tipo, a tecnologia e as medidas de cada placa. Sem prancha, cria uma.', 'Places on a sheet the numbered legend of the level signs: the same number as the call-out on the plan, with the type, technology and size of each sign. With no sheet, it creates one.'),
    run: () => { colocarLegendaDePlacas(); },
  },
  incConferirRotas: {
    label: t('Conferir rotas', 'Check routes'),
    icon: 'check',
    hint: t('Lista a distância até a saída, a largura da saída e da rota, parede atravessada e placa de saída. Só confere; não corrige.', 'Lists the distance to the exit, exit and route width, crossed walls and exit sign. It only checks; it does not fix.'),
    run: () => { conferirPreventivo('rotaFuga'); },
  },
  // M95: hidrantes e mangotinhos (colocar, ver o alcance e conferir; sem dimensionamento hidráulico)
  incHidranteAbrigo: hidrante('abrigo', 'Abrigo de hidrante', 'Hydrant cabinet'),
  incHidranteMangotinho: hidrante('mangotinho', 'Mangotinho', 'Hose reel'),
  incHidranteRecalque: hidrante('recalque', 'Registro de recalque', 'Fire department connection'),
  incMostrarAlcance: {
    label: t('Mostrar alcance', 'Show reach'),
    icon: 'eye',
    hint: t('Pinta na planta até onde a mangueira chega andando (sem atravessar parede): azul chega, vermelho não. Clique de novo para desligar.', 'Paints on the plan how far the hose reaches on foot (without crossing walls): blue is reached, red is not. Click again to turn off.'),
    run: () => { mostrarCobertura('hidrantes'); },
    pressed: () => coberturaLigadaNaVistaAtiva('hidrantes'),
  },
  incConferirHidrantes: {
    label: t('Conferir hidrantes', 'Check hydrants'),
    icon: 'check',
    hint: t('Lista piso fora do alcance, abrigo sem rede, registro fora da altura da nota e reserva técnica baixa. Dimensionamento hidráulico fora do escopo.', 'Lists floor out of reach, cabinets without a network, valves off the note height and low fire reserve. Hydraulic sizing is out of scope.'),
    run: () => { conferirPreventivo('hidrantes'); },
  },
  // M96: a grade de chuveiros é a ferramenta; aqui só a conferência de chuveiros e detectores (detector nunca é colocado pelo programa)
  incConferirChuveiros: {
    label: t('Conferir chuveiros e detectores', 'Check sprinklers and detectors'),
    icon: 'check',
    hint: t('Lista espaçamento, afastamento da parede, chuveiro sem rede e ambiente sem chuveiro ou sem detector. Detectores são só conferidos: o programa não os coloca.', 'Lists spacing, wall distance, sprinklers without a network and rooms without a sprinkler or detector. Detectors are only checked: the program does not place them.'),
    run: () => { conferirPreventivo('sprinklers'); },
  },
  // M97: alarme de incêndio e iluminação de emergência (o usuário coloca; o programa só confere)
  incDetectorFumaca: alarme('fam_inc_detector_fumaca', 'Detector de fumaça', 'Smoke detector'),
  incDetectorTemperatura: alarme('fam_inc_detector_temperatura', 'Detector de temperatura', 'Heat detector'),
  incAcionador: alarme('fam_inc_acionador_manual', 'Acionador manual', 'Manual call point'),
  incAvisador: alarme('fam_inc_avisador_sonoro', 'Avisador sonoro', 'Sounder'),
  incCentralAlarme: alarme('fam_inc_central_alarme', 'Central de alarme', 'Alarm control panel'),
  incBlocoEmergencia: alarme('fam_inc_bloco_emergencia', 'Bloco de emergência', 'Emergency light unit'),
  incConferirAlarme: {
    label: t('Conferir alarme e emergência', 'Check alarm and emergency lighting'),
    icon: 'check',
    hint: t('Lista central ausente, acionador longe da saída, blocos de emergência afastados, ambiente da rota sem bloco e dispositivo fora de circuito. Só confere; não sugere posições.', 'Lists missing control panel, call point far from the exit, emergency units too far apart, route rooms without a unit and devices outside a circuit. It only checks; it does not suggest positions.'),
    run: () => { conferirPreventivo('alarme'); },
  },
  incQuantitativoPreventivo: {
    label: t('Quantitativo do preventivo', 'Fire protection quantities'),
    icon: 'mepQuantitativosEletricos',
    hint: t('Abre a legenda numerada única e o quantitativo do preventivo, com exportação CSV e colocação na prancha. A numeração é a mesma da chamada na planta e das placas.', 'Opens the single numbered legend and fire protection quantities, with CSV export and placing on a sheet. Numbering matches the plan callouts and signs.'),
    run: () => { abrirQuantitativoPreventivo(); },
  },
  // 0.3.0: abrigo de gás, ventilação permanente e suporte de extintor (colocar e conferir)
  incAbrigoGas1: {
    label: t('Abrigo de gás (1 botijão)', 'Gas shelter (1 cylinder)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o abrigo de gás para 1 botijão com portas ventiladas e registro de corte rápido. Clique para posicionar, R gira, Esc cancela.', 'Places the gas shelter for 1 cylinder with ventilated doors and a quick shut-off valve. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarAbrigoGas('gas1'); },
  },
  incAbrigoGas2: {
    label: t('Abrigo de gás (2 botijões)', 'Gas shelter (2 cylinders)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o abrigo de gás para 2 botijões com portas ventiladas e registro de corte rápido. Clique para posicionar, R gira, Esc cancela.', 'Places the gas shelter for 2 cylinders with ventilated doors and a quick shut-off valve. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarAbrigoGas('gas2'); },
  },
  incAbrigoGas4: {
    label: t('Abrigo de gás (4 botijões)', 'Gas shelter (4 cylinders)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o abrigo de gás para 4 botijões com portas ventiladas e registro de corte rápido. Clique para posicionar, R gira, Esc cancela.', 'Places the gas shelter for 4 cylinders with ventilated doors and a quick shut-off valve. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarAbrigoGas('gas4'); },
  },
  incVentilacaoPar: {
    label: t('Ventilação permanente (par)', 'Permanent ventilation (pair)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o par de aberturas de ventilação permanente, inferior e superior, na parede. Clique para posicionar, R gira, Esc cancela.', 'Places the pair of permanent ventilation openings, lower and upper, on the wall. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarVentilacaoPermanente('par'); },
  },
  incVentilacaoUnica: {
    label: t('Ventilação permanente (única)', 'Permanent ventilation (single)'),
    icon: 'mepEquipamento',
    hint: t('Coloca uma abertura única de ventilação permanente na parede. Clique para posicionar, R gira, Esc cancela.', 'Places a single permanent ventilation opening on the wall. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarVentilacaoPermanente('unica'); },
  },
  incSuporteExtintorParede: {
    label: t('Suporte de extintor (parede)', 'Extinguisher support (wall)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o suporte de parede do extintor na altura mínima da nota. Clique para posicionar, R gira, Esc cancela.', 'Places the wall extinguisher support at the note minimum height. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarSuporteExtintor('parede'); },
  },
  incSuporteExtintorPiso: {
    label: t('Suporte de extintor (piso)', 'Extinguisher support (floor)'),
    icon: 'mepEquipamento',
    hint: t('Coloca o suporte de piso do extintor na altura mínima da nota. Clique para posicionar, R gira, Esc cancela.', 'Places the floor extinguisher support at the note minimum height. Click to place, R rotates, Esc cancels.'),
    run: () => { iniciarSuporteExtintor('piso'); },
  },
  incConferirAbrigoGas: {
    label: t('Conferir abrigo de gás', 'Check gas shelter'),
    icon: 'check',
    hint: t('Lista o afastamento do abrigo de gás a portas, janelas e ralos contra as notas editáveis. Só confere; não corrige nem escolhe a posição.', 'Lists gas shelter clearance to doors, windows and floor drains against the editable notes. It only checks; it does not fix or choose the position.'),
    run: () => { conferirPreventivo('abrigoGas'); },
  },
  incConferirVentilacao: {
    label: t('Conferir ventilação permanente', 'Check permanent ventilation'),
    icon: 'check',
    hint: t('Lista ambiente com aparelho ou botijão a gás com área livre de ventilação permanente abaixo da nota editável. Só confere; não corrige.', 'Lists rooms with a gas appliance or cylinder whose permanent ventilation free area is below the editable note. It only checks; it does not fix.'),
    run: () => { conferirPreventivo('ventilacao'); },
  },
  incConferirSuporteExtintor: {
    label: t('Conferir suporte de extintor', 'Check extinguisher support'),
    icon: 'check',
    hint: t('Lista o suporte de extintor com a altura do extintor apoiado fora dos limites mínimo e máximo editáveis. Só confere; não corrige.', 'Lists extinguisher supports whose supported extinguisher height is outside the editable minimum and maximum limits. It only checks; it does not fix.'),
    run: () => { conferirPreventivo('suporteExtintor'); },
  },
  // 0.3.1: plano de emergência e detalhes construtivos do preventivo (vistas de prancha) e os dois marcadores do plano
  incPlanoEmergencia: {
    label: t('Plano e detalhes na prancha', 'Plan and details on sheet'),
    icon: 'plan',
    hint: t('Abre a lista de vistas da prancha aberta, com o plano de emergência do nível e os detalhes construtivos do preventivo.', 'Opens the view list of the open sheet, with the level\'s emergency plan and the fire-protection construction details.'),
    run: () => {
      const s = useUi.getState();
      if (s.view !== 'sheet' || !s.sheetId) {
        useUi.setState({ status: { key: 'shr_status_open_sheet_first' } });
        return;
      }
      useUi.setState({ dialog: 'addView', dialogArg: s.sheetId });
    },
  },
  incVoceAqui: {
    label: t('Você está aqui', 'You are here'),
    icon: 'mepEquipamento',
    hint: t('Coloca a placa "Você está aqui" na parede. Clique para posicionar, R gira, Esc cancela. Aparece no plano de emergência.', 'Places the "You are here" sign on the wall. Click to place, R rotates, Esc cancels. It appears on the emergency plan.'),
    run: () => { iniciarDispositivoDeAlarme('fam_inc_voce_aqui'); },
  },
  incPontoEncontro: {
    label: t('Ponto de encontro', 'Assembly point'),
    icon: 'mepEquipamento',
    hint: t('Coloca o ponto de encontro no nível. Clique para posicionar, R gira, Esc cancela. Aparece no plano de emergência.', 'Places the assembly point on the level. Click to place, R rotates, Esc cancels. It appears on the emergency plan.'),
    run: () => { iniciarDispositivoDeAlarme('fam_inc_ponto_encontro'); },
  },
} satisfies Record<
  | 'incExtintorPqs4' | 'incExtintorPqs6' | 'incExtintorPqs12' | 'incExtintorCo2_4' | 'incExtintorCo2_6' | 'incExtintorAgua10'
  | 'incPlacaSaida' | 'incPlacaExtintor' | 'incPlacaHidrante' | 'incPlacaAlarme' | 'incPlacaSeta' | 'incMostrarCobertura' | 'incConferirExtintores' | 'incSugerirPlacas' | 'incLegendaPlacas' | 'incConferirRotas'
  | 'incHidranteAbrigo' | 'incHidranteMangotinho' | 'incHidranteRecalque' | 'incMostrarAlcance' | 'incConferirHidrantes' | 'incConferirChuveiros'
  | 'incDetectorFumaca' | 'incDetectorTemperatura' | 'incAcionador' | 'incAvisador' | 'incCentralAlarme' | 'incBlocoEmergencia' | 'incConferirAlarme'
  | 'incAbrigoGas1' | 'incAbrigoGas2' | 'incAbrigoGas4' | 'incVentilacaoPar' | 'incVentilacaoUnica'
  | 'incSuporteExtintorParede' | 'incSuporteExtintorPiso' | 'incConferirAbrigoGas' | 'incConferirVentilacao' | 'incConferirSuporteExtintor' | 'incQuantitativoPreventivo'
  | 'incPlanoEmergencia' | 'incVoceAqui' | 'incPontoEncontro',
  ActionDef
>;
