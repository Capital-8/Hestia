/**
 * Fixture "sobrado MEP" (qualidade IFC): casa de dois pavimentos montada POR CÓDIGO com as APIs do modelo — paredes,
 * vãos, pisos, laje e ambientes — e as redes de instalações com as famílias da biblioteca MEP: água fria e quente,
 * esgoto com declividade, ventilação, pluvial, caixa d'água e prumadas; quadro, circuitos, eletrodutos, caixas, pontos e
 * condutores por pavimento; e incêndio (hidrante, extintor, detecção e alarme). Nenhum arquivo externo entra aqui.
 *
 * A geometria das peças vem das próprias famílias; as conexões ficam em `Component.ligacoes`, como o editor grava. O
 * fixture serve ao `export-fixtures.mts` (arquivo `sobrado-mep.ifc`) e ao teste de qualidade do IFC. Tudo é determinístico.
 */
import {
  createEmptyProject,
  familiaDaBiblioteca,
  makeFloor,
  makeRoom,
  makeSlab,
  makeWall,
  type Component,
  type ConexaoComponente,
  type Familia,
  type Id,
  type Opening,
  type Project,
} from '@hestia/model';

const TERREO = 'lv_0';
const SUPERIOR = 'lv_1';
const EXT = 'wt_ext19';
const IN = 'wt_alv14';

/** Aceita retângulo com os cantos em metros, no sentido do perímetro externo. */
const rect = (x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

let ordem = 1;

/** Acumula a família da biblioteca no projeto, uma vez por id. */
function usarFamilia(p: Project, id: Id): void {
  if (p.componentFamilies?.[id]) return;
  const familia: Familia | undefined = familiaDaBiblioteca(id);
  if (!familia) throw new Error(`Família ${id} não está na biblioteca.`);
  p.componentFamilies = { ...(p.componentFamilies ?? {}), [id]: structuredClone(familia) };
}

/** Instância de família MEP, com a marca e os valores de instância pedidos. */
function componente(p: Project, id: Id, familyId: Id, levelId: Id, x: number, y: number, z = 0, extra: Partial<Component> = {}): Component {
  usarFamilia(p, familyId);
  const c: Component = {
    id,
    kind: 'component',
    familyId,
    typeId: null,
    levelId,
    order: ordem++,
    x,
    y,
    z,
    rotation: 0,
    mirrored: false,
    mark: id.toUpperCase().replace(/_/g, '-'),
    ...extra,
  };
  p.elements[id] = c;
  return c;
}

/** Conexão simétrica entre duas portas (os dois lados apontam um para o outro, com o mesmo sistema). */
function ligar(a: Component, la: string, b: Component, lb: string, sistemaId?: Id): void {
  const cas = (a.ligacoes ?? {}) as Record<string, ConexaoComponente>;
  const cbs = (b.ligacoes ?? {}) as Record<string, ConexaoComponente>;
  cas[la] = { componenteId: b.id, ligacaoId: lb, ...(sistemaId !== undefined ? { sistemaId } : {}) };
  cbs[lb] = { componenteId: a.id, ligacaoId: la, ...(sistemaId !== undefined ? { sistemaId } : {}) };
  a.ligacoes = cas;
  b.ligacoes = cbs;
}

/** Parede reta no nível, com a ordem estável da fixture. */
function parede(p: Project, id: Id, levelId: Id, a: [number, number], b: [number, number], typeId = EXT): void {
  p.elements[id] = { ...makeWall({ id, typeId, levelId, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }), order: ordem++ };
}

/** Vão (porta ou janela) no hospedeiro, com o deslocamento a partir da ponta `a` da parede. */
function vao(p: Project, id: Id, hostId: Id, typeId: Id, offset: number, kind: 'door' | 'window'): void {
  const o: Opening = { id, kind, typeId, hostId, offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  p.elements[id] = o;
}

function arquitetura(p: Project): void {
  // Térreo: perímetro e a divisória do banheiro/área de serviço no canto sudoeste.
  parede(p, 's_w_s', TERREO, [8, 0], [0, 0]);
  parede(p, 's_w_w', TERREO, [0, 0], [0, 10]);
  parede(p, 's_w_n', TERREO, [0, 10], [8, 10]);
  parede(p, 's_w_e', TERREO, [8, 10], [8, 0]);
  parede(p, 's_w_banho_h', TERREO, [0, 3], [4.5, 3], IN);
  parede(p, 's_w_banho_v', TERREO, [4.5, 3], [4.5, 0], IN);
  parede(p, 's_w_cozinha', TERREO, [4.5, 10], [4.5, 7], IN);
  // Superior: o mesmo perímetro e a divisória dos dois dormitórios.
  parede(p, 's_w2_s', SUPERIOR, [8, 0], [0, 0]);
  parede(p, 's_w2_w', SUPERIOR, [0, 0], [0, 10]);
  parede(p, 's_w2_n', SUPERIOR, [0, 10], [8, 10]);
  parede(p, 's_w2_e', SUPERIOR, [8, 10], [8, 0]);
  parede(p, 's_w2_banho_h', SUPERIOR, [0, 3], [4.5, 3], IN);
  parede(p, 's_w2_banho_v', SUPERIOR, [4.5, 3], [4.5, 0], IN);
  parede(p, 's_w2_dorm', SUPERIOR, [4.5, 3], [4.5, 10], IN);

  vao(p, 's_o_entrada', 's_w_s', 'ot_p90', 4, 'door');
  vao(p, 's_o_banho', 's_w_banho_h', 'ot_p80', 2, 'door');
  vao(p, 's_j_sala', 's_w_n', 'ot_j120', 3, 'window');
  vao(p, 's_j_cozinha', 's_w_e', 'ot_j120', 6, 'window');
  vao(p, 's_o2_entrada', 's_w2_s', 'ot_p90', 4, 'door');
  vao(p, 's_o2_banho', 's_w2_banho_h', 'ot_p80', 2, 'door');
  vao(p, 's_j2_dorm1', 's_w2_n', 'ot_j120', 3, 'window');
  vao(p, 's_j2_dorm2', 's_w2_e', 'ot_j120', 6, 'window');

  p.elements.s_piso_terreo = { ...makeFloor({ id: 's_piso_terreo', typeId: 'ft_ceram', levelId: TERREO, boundary: rect(0, 0, 8, 10) }), order: ordem++ };
  p.elements.s_piso_superior = { ...makeFloor({ id: 's_piso_superior', typeId: 'ft_acab', levelId: SUPERIOR, boundary: rect(0, 0, 8, 10), heightOffset: 0.04 }), order: ordem++ };
  p.elements.s_laje_superior = { ...makeSlab({ id: 's_laje_superior', typeId: 'ls_mac15', levelId: SUPERIOR, funcao: 'cobertura', boundary: rect(-0.1, -0.1, 8.1, 10.1) }), order: ordem++ };

  p.elements.s_amb_banho = { ...makeRoom({ id: 's_amb_banho', levelId: TERREO, name: 'Banheiro', number: '01', point: { x: 2, y: 1.5 } }), order: ordem++ };
  p.elements.s_amb_sala = { ...makeRoom({ id: 's_amb_sala', levelId: TERREO, name: 'Sala', number: '02', point: { x: 2, y: 6 } }), order: ordem++ };
  p.elements.s_amb_cozinha = { ...makeRoom({ id: 's_amb_cozinha', levelId: TERREO, name: 'Cozinha', number: '03', point: { x: 6, y: 6 } }), order: ordem++ };
  p.elements.s_amb_dorm1 = { ...makeRoom({ id: 's_amb_dorm1', levelId: SUPERIOR, name: 'Dormitório 1', number: '04', point: { x: 2, y: 6 } }), order: ordem++ };
  p.elements.s_amb_dorm2 = { ...makeRoom({ id: 's_amb_dorm2', levelId: SUPERIOR, name: 'Dormitório 2', number: '05', point: { x: 6, y: 6 } }), order: ordem++ };
  p.elements.s_amb_banho2 = { ...makeRoom({ id: 's_amb_banho2', levelId: SUPERIOR, name: 'Banheiro', number: '06', point: { x: 2, y: 1.5 } }), order: ordem++ };
}

/** Sistemas de MEP usados pelas conexões (o nome é texto do projeto, não de produto). */
function sistemas(p: Project): void {
  p.sistemasMep = {
    sis_af: { id: 'sis_af', nome: 'Água fria', dominio: 'agua_fria', cor: '#1c7ed6' },
    sis_aq: { id: 'sis_aq', nome: 'Água quente', dominio: 'agua_quente', cor: '#e8590c' },
    sis_es: { id: 'sis_es', nome: 'Esgoto', dominio: 'esgoto', cor: '#7048e8' },
    sis_vent: { id: 'sis_vent', nome: 'Ventilação', dominio: 'ventilacao', cor: '#0b7285' },
    sis_pluv: { id: 'sis_pluv', nome: 'Pluvial', dominio: 'pluvial', cor: '#2b8a3e' },
    sis_inc: { id: 'sis_inc', nome: 'Incêndio', dominio: 'incendio', cor: '#c92a2a' },
    sis_ele: { id: 'sis_ele', nome: 'Eletroduto', dominio: 'eletroduto', cor: '#f08c00' },
  };
}

/** Hidrossanitário nos dois pavimentos: caixa d'água, prumadas, água fria/quente, esgoto com declividade, ventilação e pluvial. */
function hidrossanitario(p: Project): void {
  // Aparelhos e caixas do térreo.
  const baciaT = componente(p, 's_bacia_t', 'fam_bacia_caixa_acoplada', TERREO, 1.0, 1.2);
  const chuveiroT = componente(p, 's_chuveiro_t', 'fam_chuveiro_misturador', TERREO, 0.3, 1.6);
  const piaT = componente(p, 's_pia_t', 'fam_pia_cozinha', TERREO, 6.0, 2.2);
  const raloT = componente(p, 's_ralo_t', 'fam_ralo_sifonado', TERREO, 2.2, 1.2);
  const aquecedor = componente(p, 's_aquecedor', 'fam_aquecedor_gas_passagem', TERREO, 6.5, 8.5, 0.3);

  // Aparelhos do pavimento superior.
  const baciaS = componente(p, 's_bacia_s', 'fam_bacia_caixa_acoplada', SUPERIOR, 1.0, 1.2);
  const chuveiroS = componente(p, 's_chuveiro_s', 'fam_chuveiro_misturador', SUPERIOR, 0.3, 1.6);
  const piaS = componente(p, 's_pia_s', 'fam_pia_cozinha', SUPERIOR, 6.0, 2.2);
  const raloS = componente(p, 's_ralo_s', 'fam_ralo_sifonado', SUPERIOR, 2.2, 1.2);

  // Caixa d'água no nível superior e as prumadas (marcadores de trecho vertical).
  const caixa = componente(p, 's_caixa_dagua', 'fam_caixa_dagua', SUPERIOR, 1.2, 8.8, 2.2, { values: { reservaIncendioL: 500 } });
  const prumadaAfT = componente(p, 's_prumada_af_t', 'fam_prumada_af', SUPERIOR, 1.2, 8.8);
  const prumadaAfS = componente(p, 's_prumada_af_s', 'fam_prumada_af', SUPERIOR, 1.6, 8.8);
  const prumadaAqT = componente(p, 's_prumada_aq_t', 'fam_prumada_aq', SUPERIOR, 2.0, 8.8);
  const prumadaAqS = componente(p, 's_prumada_aq_s', 'fam_prumada_aq', SUPERIOR, 2.4, 8.8);
  const prumadaEsgT = componente(p, 's_prumada_esg_t', 'fam_prumada_esgoto', SUPERIOR, 1.2, 8.4);
  const prumadaEsgS = componente(p, 's_prumada_esg_s', 'fam_prumada_esgoto', SUPERIOR, 1.6, 8.4);
  const prumadaVent = componente(p, 's_prumada_vent', 'fam_prumada_vent', SUPERIOR, 2.0, 8.4);
  const prumadaPluv = componente(p, 's_prumada_pluv', 'fam_prumada_pluvial', SUPERIOR, 2.4, 8.4);
  const prumadaIncT = componente(p, 's_prumada_inc_t', 'fam_prumada_inc', SUPERIOR, 2.8, 8.8);
  const prumadaIncS = componente(p, 's_prumada_inc_s', 'fam_prumada_inc', SUPERIOR, 3.2, 8.8);

  // Água fria: caixa → prumadas → ramais do térreo e do superior (registro e tês).
  const afT1 = componente(p, 's_af_t1', 'fam_tubo_agua_fria', TERREO, 1.0, 7.0);
  const afT2 = componente(p, 's_af_t2', 'fam_tubo_agua_fria', TERREO, 2.0, 7.0);
  const afTe = componente(p, 's_af_te', 'fam_agua_fria_te', TERREO, 3.0, 7.0);
  const afReg = componente(p, 's_af_registro', 'fam_agua_fria_registro_esfera', TERREO, 4.0, 7.0);
  const afTe2 = componente(p, 's_af_te2', 'fam_agua_fria_te', TERREO, 3.0, 6.0);
  const afT3 = componente(p, 's_af_t3', 'fam_tubo_agua_fria', TERREO, 2.0, 6.0);
  const afT4 = componente(p, 's_af_t4', 'fam_tubo_agua_fria', TERREO, 1.0, 6.0);
  const afT5 = componente(p, 's_af_t5', 'fam_tubo_agua_fria', TERREO, 1.0, 5.0);
  const afS1 = componente(p, 's_af_s1', 'fam_tubo_agua_fria', SUPERIOR, 1.0, 7.0);
  const afS2 = componente(p, 's_af_s2', 'fam_tubo_agua_fria', SUPERIOR, 2.0, 7.0);
  const afSTe = componente(p, 's_af_ste', 'fam_agua_fria_te', SUPERIOR, 3.0, 7.0);
  const afS3 = componente(p, 's_af_s3', 'fam_tubo_agua_fria', SUPERIOR, 2.0, 6.0);
  const afS4 = componente(p, 's_af_s4', 'fam_tubo_agua_fria', SUPERIOR, 1.0, 6.0);

  ligar(caixa, 'saida', prumadaAfT, 'topo', 'sis_af');
  ligar(caixa, 'saida_fundo', prumadaAfS, 'topo', 'sis_af');
  ligar(prumadaAfT, 'base', afT1, 'a', 'sis_af');
  ligar(afT1, 'b', afT2, 'a', 'sis_af');
  ligar(afT2, 'b', afTe, 'a', 'sis_af');
  ligar(afTe, 'b', afReg, 'a', 'sis_af');
  ligar(afReg, 'b', piaT, 'agua_fria', 'sis_af');
  ligar(afTe, 'c', afTe2, 'a', 'sis_af');
  ligar(afTe2, 'b', afT3, 'a', 'sis_af');
  ligar(afT3, 'b', afT4, 'a', 'sis_af');
  ligar(afT4, 'b', chuveiroT, 'agua_fria', 'sis_af');
  ligar(afTe2, 'c', afT5, 'a', 'sis_af');
  ligar(afT5, 'b', baciaT, 'agua', 'sis_af');
  ligar(prumadaAfS, 'base', afS1, 'a', 'sis_af');
  ligar(afS1, 'b', afS2, 'a', 'sis_af');
  ligar(afS2, 'b', afSTe, 'a', 'sis_af');
  ligar(afSTe, 'b', chuveiroS, 'agua_fria', 'sis_af');
  ligar(afSTe, 'c', afS3, 'a', 'sis_af');
  ligar(afS3, 'b', afS4, 'a', 'sis_af');
  ligar(afS4, 'b', piaS, 'agua_fria', 'sis_af');

  // Água quente: aquecedor → tê → duas prumadas → ramais dos dois pavimentos.
  const afAq = componente(p, 's_af_aquecedor', 'fam_tubo_agua_fria', TERREO, 5.0, 8.5);
  const aqTe = componente(p, 's_aq_te', 'fam_aq_te', TERREO, 4.0, 8.5);
  const aqT1 = componente(p, 's_aq_t1', 'fam_tubo_aq', TERREO, 3.0, 8.5);
  const aqT2 = componente(p, 's_aq_t2', 'fam_tubo_aq', TERREO, 2.0, 8.5);
  const aqTe2 = componente(p, 's_aq_te2', 'fam_aq_te', TERREO, 1.5, 8.5);
  const aqT3 = componente(p, 's_aq_t3', 'fam_tubo_aq', TERREO, 1.5, 7.5);
  const aqT4 = componente(p, 's_aq_t4', 'fam_tubo_aq', TERREO, 1.5, 6.5);
  const aqT5 = componente(p, 's_aq_t5', 'fam_tubo_aq', TERREO, 1.5, 5.5);
  const aqS1 = componente(p, 's_aq_s1', 'fam_tubo_aq', SUPERIOR, 2.4, 7.8);
  const aqS2 = componente(p, 's_aq_s2', 'fam_tubo_aq', SUPERIOR, 1.4, 7.8);
  const aqSTe = componente(p, 's_aq_ste', 'fam_aq_te', SUPERIOR, 1.4, 6.8);
  const aqS3 = componente(p, 's_aq_s3', 'fam_tubo_aq', SUPERIOR, 1.4, 5.8);

  ligar(caixa, 'saida_frente', afAq, 'a', 'sis_af');
  ligar(afAq, 'b', aquecedor, 'agua_fria', 'sis_af');
  ligar(aquecedor, 'agua_quente', aqTe, 'a', 'sis_aq');
  ligar(aqTe, 'b', prumadaAqT, 'topo', 'sis_aq');
  ligar(aqTe, 'c', prumadaAqS, 'topo', 'sis_aq');
  ligar(prumadaAqT, 'base', aqT1, 'a', 'sis_aq');
  ligar(aqT1, 'b', aqT2, 'a', 'sis_aq');
  ligar(aqT2, 'b', aqTe2, 'a', 'sis_aq');
  ligar(aqTe2, 'b', piaT, 'agua_quente', 'sis_aq');
  ligar(aqTe2, 'c', aqT3, 'a', 'sis_aq');
  ligar(aqT3, 'b', aqT4, 'a', 'sis_aq');
  ligar(aqT4, 'b', aqT5, 'a', 'sis_aq');
  ligar(aqT5, 'b', chuveiroT, 'agua_quente', 'sis_aq');
  ligar(prumadaAqS, 'base', aqS1, 'a', 'sis_aq');
  ligar(aqS1, 'b', aqS2, 'a', 'sis_aq');
  ligar(aqS2, 'b', aqSTe, 'a', 'sis_aq');
  ligar(aqSTe, 'b', chuveiroS, 'agua_quente', 'sis_aq');
  ligar(aqSTe, 'c', aqS3, 'a', 'sis_aq');
  ligar(aqS3, 'b', piaS, 'agua_quente', 'sis_aq');

  // Esgoto: aparelhos → tês → prumadas; os trechos horizontais levam declividade de 2 %.
  const esT1 = componente(p, 's_es_t1', 'fam_tubo_esgoto', TERREO, 1.0, 2.2, 0, { inclinacao: [0.02, 0] });
  const esTe = componente(p, 's_es_te', 'fam_esgoto_te', TERREO, 2.0, 2.2);
  const esT2 = componente(p, 's_es_t2', 'fam_tubo_esgoto', TERREO, 3.0, 2.2, 0, { inclinacao: [0.02, 0] });
  const esT3 = componente(p, 's_es_t3', 'fam_tubo_esgoto', TERREO, 4.0, 2.2);
  const esTe2 = componente(p, 's_es_te2', 'fam_esgoto_te', TERREO, 4.5, 2.2);
  const esT4 = componente(p, 's_es_t4', 'fam_tubo_esgoto', TERREO, 5.5, 2.2, 0, { inclinacao: [0.02, 0] });
  const esT5 = componente(p, 's_es_t5', 'fam_tubo_esgoto', TERREO, 6.5, 2.2);
  const gordura = componente(p, 's_caixa_gordura', 'fam_caixa_gordura_simples', TERREO, 7.2, 2.2);
  const esT6 = componente(p, 's_es_t6', 'fam_tubo_esgoto', TERREO, 7.2, 3.2);
  const esTe3 = componente(p, 's_es_te3', 'fam_esgoto_te', TERREO, 7.2, 4.2);
  const esT7 = componente(p, 's_es_t7', 'fam_tubo_esgoto', TERREO, 7.2, 5.2);
  const esT8 = componente(p, 's_es_t8', 'fam_tubo_esgoto', TERREO, 7.2, 6.2);
  const esS1 = componente(p, 's_es_s1', 'fam_tubo_esgoto', SUPERIOR, 1.0, 2.2, 0, { inclinacao: [0.02, 0] });
  const esSTe = componente(p, 's_es_ste', 'fam_esgoto_te', SUPERIOR, 2.0, 2.2);
  const esS2 = componente(p, 's_es_s2', 'fam_tubo_esgoto', SUPERIOR, 3.0, 2.2, 0, { inclinacao: [0.02, 0] });
  const esS3 = componente(p, 's_es_s3', 'fam_tubo_esgoto', SUPERIOR, 4.0, 2.2);
  const esSTe2 = componente(p, 's_es_ste2', 'fam_esgoto_te', SUPERIOR, 4.5, 2.2);
  const esS4 = componente(p, 's_es_s4', 'fam_tubo_esgoto', SUPERIOR, 5.5, 2.2, 0, { inclinacao: [0.02, 0] });
  const esS5 = componente(p, 's_es_s5', 'fam_tubo_esgoto', SUPERIOR, 6.5, 2.2);
  const esS6 = componente(p, 's_es_s6', 'fam_tubo_esgoto', SUPERIOR, 7.2, 3.2);
  const esTe4 = componente(p, 's_es_te4', 'fam_esgoto_te', SUPERIOR, 7.2, 4.2);
  const esS7 = componente(p, 's_es_s7', 'fam_tubo_esgoto', SUPERIOR, 7.2, 5.2);
  const esS8 = componente(p, 's_es_s8', 'fam_tubo_esgoto', SUPERIOR, 7.2, 6.2);

  ligar(baciaT, 'esgoto', esT1, 'a', 'sis_es');
  ligar(esT1, 'b', esTe, 'a', 'sis_es');
  ligar(esTe, 'b', esT2, 'a', 'sis_es');
  ligar(esT2, 'b', esT3, 'a', 'sis_es');
  ligar(esT3, 'b', esTe2, 'a', 'sis_es');
  ligar(esTe2, 'c', raloT, 'saida', 'sis_es');
  ligar(esTe2, 'b', esT4, 'a', 'sis_es');
  ligar(esT4, 'b', esT5, 'a', 'sis_es');
  ligar(esT5, 'b', gordura, 'entrada', 'sis_es');
  ligar(piaT, 'esgoto', esTe, 'c', 'sis_es');
  ligar(gordura, 'saida', esT6, 'a', 'sis_es');
  ligar(esT6, 'b', esTe3, 'a', 'sis_es');
  ligar(esTe3, 'b', esT7, 'a', 'sis_es');
  ligar(esT7, 'b', esT8, 'a', 'sis_es');
  ligar(esT8, 'b', prumadaEsgT, 'base', 'sis_es');
  ligar(baciaS, 'esgoto', esS1, 'a', 'sis_es');
  ligar(esS1, 'b', esSTe, 'a', 'sis_es');
  ligar(esSTe, 'b', esS2, 'a', 'sis_es');
  ligar(esS2, 'b', esS3, 'a', 'sis_es');
  ligar(esS3, 'b', esSTe2, 'a', 'sis_es');
  ligar(esSTe2, 'c', raloS, 'saida', 'sis_es');
  ligar(esSTe2, 'b', esS4, 'a', 'sis_es');
  ligar(esS4, 'b', esS5, 'a', 'sis_es');
  ligar(esS5, 'b', esS6, 'a', 'sis_es');
  ligar(esS6, 'b', esTe4, 'a', 'sis_es');
  ligar(esTe4, 'b', esS7, 'a', 'sis_es');
  ligar(esS7, 'b', esS8, 'a', 'sis_es');
  ligar(esS8, 'b', prumadaEsgS, 'base', 'sis_es');
  ligar(piaS, 'esgoto', esSTe, 'c', 'sis_es');

  // As duas prumadas de esgoto se encontram; a ventilação entra pelo adaptador.
  const esgotoTe = componente(p, 's_esgoto_te_prumadas', 'fam_esgoto_te', SUPERIOR, 3.6, 8.4);
  const ventAdaptador = componente(p, 's_vent_adaptador', 'fam_vent_adaptador_esgoto', SUPERIOR, 3.2, 8.4);
  const ventT1 = componente(p, 's_vent_t1', 'fam_tubo_vent', SUPERIOR, 2.8, 8.4);
  const ventTe = componente(p, 's_vent_te', 'fam_vent_te', SUPERIOR, 2.4, 8.4);
  const ventTerminal = componente(p, 's_vent_terminal', 'fam_vent_terminal', SUPERIOR, 2.0, 8.4, 1.2);
  ligar(prumadaEsgT, 'topo', esgotoTe, 'a', 'sis_es');
  ligar(prumadaEsgS, 'topo', esgotoTe, 'b', 'sis_es');
  ligar(esgotoTe, 'c', ventAdaptador, 'esgoto', 'sis_es');
  ligar(ventAdaptador, 'vent', ventT1, 'a', 'sis_vent');
  ligar(ventT1, 'b', ventTe, 'a', 'sis_vent');
  ligar(ventTe, 'b', prumadaVent, 'base', 'sis_vent');
  ligar(prumadaVent, 'topo', ventTerminal, 'a', 'sis_vent');

  // Pluvial: ralo do superior → prumada → caixa de areia; o extravasor da caixa d'água entra no ralo do térreo.
  const pluvialRaloT = componente(p, 's_pluvial_ralo_t', 'fam_pluvial_ralo', TERREO, 3.5, 1.0);
  const pluvialRaloS = componente(p, 's_pluvial_ralo_s', 'fam_pluvial_ralo', SUPERIOR, 3.5, 1.0);
  const pluvialT1 = componente(p, 's_pluvial_t1', 'fam_tubo_pluvial', TERREO, 2.8, 1.0);
  const pluvialCaixa = componente(p, 's_pluvial_caixa', 'fam_pluvial_caixa_areia', TERREO, 2.0, 1.0);
  const pluvialT2 = componente(p, 's_pluvial_t2', 'fam_tubo_pluvial', SUPERIOR, 2.8, 1.0);
  const pluvialT3 = componente(p, 's_pluvial_t3', 'fam_tubo_pluvial', SUPERIOR, 3.0, 8.0);
  ligar(pluvialRaloS, 'saida', pluvialT2, 'a', 'sis_pluv');
  ligar(pluvialT2, 'b', prumadaPluv, 'topo', 'sis_pluv');
  ligar(prumadaPluv, 'base', pluvialT1, 'a', 'sis_pluv');
  ligar(pluvialT1, 'b', pluvialCaixa, 'entrada', 'sis_pluv');
  ligar(pluvialCaixa, 'saida', pluvialRaloT, 'saida', 'sis_pluv');
  ligar(caixa, 'extravasor', pluvialT3, 'a', 'sis_pluv');

  // Incêndio: caixa d'água (reserva) → tê → prumadas → hidrantes.
  const hidranteT = componente(p, 's_hidrante_t', 'fam_inc_hidrante_abrigo', TERREO, 7.5, 5.0, 0, { rotation: -Math.PI / 2 });
  const hidranteS = componente(p, 's_hidrante_s', 'fam_inc_hidrante_abrigo', SUPERIOR, 7.5, 5.0, 0, { rotation: -Math.PI / 2 });
  const incT1 = componente(p, 's_inc_t1', 'fam_tubo_inc', TERREO, 6.5, 8.8);
  const incTe = componente(p, 's_inc_te', 'fam_inc_te', TERREO, 5.5, 8.8);
  const incT2 = componente(p, 's_inc_t2', 'fam_tubo_inc', TERREO, 4.5, 8.8);
  const incT3 = componente(p, 's_inc_t3', 'fam_tubo_inc', TERREO, 3.5, 8.8);
  const incS1 = componente(p, 's_inc_s1', 'fam_tubo_inc', SUPERIOR, 4.5, 8.8);
  ligar(caixa, 'incendio', incT1, 'a', 'sis_inc');
  ligar(incT1, 'b', incTe, 'a', 'sis_inc');
  ligar(incTe, 'b', prumadaIncT, 'topo', 'sis_inc');
  ligar(incTe, 'c', prumadaIncS, 'topo', 'sis_inc');
  ligar(prumadaIncT, 'base', incT2, 'a', 'sis_inc');
  ligar(incT2, 'b', incT3, 'a', 'sis_inc');
  ligar(incT3, 'b', hidranteT, 'entrada', 'sis_inc');
  ligar(prumadaIncS, 'base', incS1, 'a', 'sis_inc');
  ligar(incS1, 'b', hidranteS, 'entrada', 'sis_inc');

  // Extintores, detecção e alarme (um de cada por pavimento).
  componente(p, 's_extintor_t', 'fam_inc_extintor_pqs', TERREO, 4.0, 8.8);
  componente(p, 's_extintor_s', 'fam_inc_extintor_pqs', SUPERIOR, 4.0, 8.8);
  componente(p, 's_detector_t', 'fam_inc_detector_fumaca', TERREO, 3.0, 6.0, 2.6);
  componente(p, 's_detector_s', 'fam_inc_detector_fumaca', SUPERIOR, 3.0, 6.0, 2.6);
  componente(p, 's_acionador_t', 'fam_inc_acionador_manual', TERREO, 7.8, 4.5, 0, { rotation: -Math.PI / 2 });
  componente(p, 's_acionador_s', 'fam_inc_acionador_manual', SUPERIOR, 7.8, 4.5, 0, { rotation: -Math.PI / 2 });
}

/** Elétrica de um pavimento: quadro, eletrodutos, caixas, tomadas, interruptor e luminária ligados em cadeia. */
function eletricaDoPavimento(p: Project, levelId: Id, prefixo: string): void {
  const quadro = componente(p, `${prefixo}_qd`, 'fam_quadro_distribuicao_eletrico', levelId, 0.2, 8.0, 0, { rotation: -Math.PI / 2 });
  const caixaA = componente(p, `${prefixo}_cx_a`, 'fam_caixa_4x4', levelId, 2.0, 8.0, 0.3);
  const caixaB = componente(p, `${prefixo}_cx_b`, 'fam_caixa_4x4', levelId, 4.0, 8.0, 0.3);
  const caixaC = componente(p, `${prefixo}_cx_c`, 'fam_caixa_octogonal', levelId, 6.0, 8.0, 2.55);
  const caixaD = componente(p, `${prefixo}_cx_d`, 'fam_caixa_4x2', levelId, 6.0, 6.0, 1.3);
  const eletroA = componente(p, `${prefixo}_el_a`, 'fam_eletroduto_rigido', levelId, 1.0, 8.0, 0.15);
  const eletroB = componente(p, `${prefixo}_el_b`, 'fam_eletroduto_rigido', levelId, 3.0, 8.0, 0.15);
  const eletroC = componente(p, `${prefixo}_el_c`, 'fam_eletroduto_rigido', levelId, 5.0, 8.0, 0.15);
  const eletroD = componente(p, `${prefixo}_el_d`, 'fam_eletroduto_rigido', levelId, 5.0, 7.0, 0.15);
  const tomadaA = componente(p, `${prefixo}_tomada_a`, 'fam_tomada_2p_t', levelId, 2.0, 8.0, 0.3, { caixaId: caixaA.id });
  const tomadaB = componente(p, `${prefixo}_tomada_b`, 'fam_tomada_2p_t', levelId, 4.0, 8.0, 0.3, { caixaId: caixaB.id });
  const interruptor = componente(p, `${prefixo}_interruptor`, 'fam_interruptor_simples', levelId, 6.0, 6.0, 1.3, { caixaId: caixaD.id });
  const luminaria = componente(p, `${prefixo}_luminaria`, 'fam_luminaria_plafon_redondo', levelId, 6.0, 8.0, 2.55, { caixaId: caixaC.id });

  ligar(quadro, 'a', eletroA, 'a', 'sis_ele');
  ligar(eletroA, 'b', caixaA, 'a', 'sis_ele');
  ligar(caixaA, 'c', tomadaA, 'eletroduto', 'sis_ele');
  ligar(caixaA, 'b', eletroB, 'a', 'sis_ele');
  ligar(eletroB, 'b', caixaB, 'a', 'sis_ele');
  ligar(caixaB, 'c', tomadaB, 'eletroduto', 'sis_ele');
  ligar(caixaB, 'b', eletroC, 'a', 'sis_ele');
  ligar(eletroC, 'b', caixaC, 'a', 'sis_ele');
  ligar(caixaC, 'c', luminaria, 'eletroduto', 'sis_ele');
  ligar(caixaB, 'd', eletroD, 'a', 'sis_ele');
  ligar(eletroD, 'b', caixaD, 'a', 'sis_ele');
  ligar(caixaD, 'c', interruptor, 'eletroduto', 'sis_ele');
}

/** Circuitos e comandos de luz: um quadro e dois circuitos por pavimento. */
function circuitos(p: Project): void {
  p.quadrosEletricos = {
    t_qd: { id: 't_qd', nome: 'QD - Térreo' },
    s_qd: { id: 's_qd', nome: 'QD - Superior' },
  };
  p.circuitosEletricos = {
    c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 't_qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't_tomada_a', potenciaVA: 600 }, { componenteId: 't_tomada_b', potenciaVA: 600 }] },
    c2: { id: 'c2', nome: 'C2', tipo: 'iluminacao', quadroId: 't_qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 't_luminaria', potenciaVA: 18 }] },
    c3: { id: 'c3', nome: 'C3', tipo: 'tomadas_uso_geral', quadroId: 's_qd', tensao: 127, cor: '#2f9e44', pontos: [{ componenteId: 's_tomada_a', potenciaVA: 600 }, { componenteId: 's_tomada_b', potenciaVA: 600 }] },
    c4: { id: 'c4', nome: 'C4', tipo: 'iluminacao', quadroId: 's_qd', tensao: 127, cor: '#9c36b5', pontos: [{ componenteId: 's_luminaria', potenciaVA: 18 }] },
  };
  p.comandosEletricos = {
    cmd_t: { id: 'cmd_t', interruptorId: 't_interruptor', luminariaIds: ['t_luminaria'], tipo: 'simples' },
    cmd_s: { id: 'cmd_s', interruptorId: 's_interruptor', luminariaIds: ['s_luminaria'], tipo: 'simples' },
  };
}

/** Sobrado de dois pavimentos com arquitetura, hidrossanitário, elétrica e incêndio, montado só com dados do projeto. */
export function projetoSobradoMep(): Project {
  ordem = 1;
  const p = createEmptyProject('Sobrado MEP');
  arquitetura(p);
  sistemas(p);
  hidrossanitario(p);
  eletricaDoPavimento(p, TERREO, 't');
  eletricaDoPavimento(p, SUPERIOR, 's');
  circuitos(p);
  p.nextOrder = ordem;
  return p;
}
