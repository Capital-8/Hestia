import type { Corpo, FormaCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import { corpo } from './mepCorposComum.ts';
import { MAD, MAOS, pilarV, pilarX, POS_CAIBRO } from './pergoladoFormas.ts';

/*
 * Ferragens do pergolado e mão-francesa: sapata de chapa com pescoço de tubo e abas parafusadas, garfo de aço da viga simples,
 * cantoneira do caibro por cima e parafusos passantes de 1/2" (arruela, porca sextavada e ponta do parafuso à vista). As
 * posições usam o eixo `v` (atravessado às vigas), que é Y com as vigas na largura e X com as vigas na profundidade.
 */

const VX = 'vx == 1';
const DUPLA = 'viga == "dupla"';
const SIMPLES = 'viga == "simples"';
const PAREDE = 'apoio == "parede"';
const FERR = 'ferragem';
const k = '(i - 1)';
const par = (x: string): string => `(${x} - 2 * floor(${x} / 2))`;
/** Lado do parafuso (+1 ou −1), qual dos dois parafusos (0 ou 1) e de que pilar, a partir do índice da repetição. */
const lado = `(1 - 2 * ${par(k)})`;
const qual = par(`floor(${k} / 2)`);
const doPilar = `floor(${k} / 4)`;
const HEXAGONO: Array<[string, string]> = [['11', '0'], ['5.5', '9.5'], ['-5.5', '9.5'], ['-11', '0'], ['-5.5', '-9.5'], ['5.5', '-9.5']];

type Extra = Pick<Corpo, 'quando' | 'repetir'>;
const com = (c: Corpo, extra: Extra): Corpo => ({ ...c, ...extra });

/** Arruela com a ponta do parafuso e a porca por cima, na mesma posição (dois corpos). */
function parafuso(id: string, nome: string, origem: Ponto3, rotacao: Ponto3, extra: Extra): Corpo[] {
  const arruela: FormaCorpo = {
    tipo: 'revolucao', angulo: '360', segmentos: '16',
    perfil: { tipo: 'poligono', pontos: [['0', '-1'], ['18', '-1'], ['18', '2.4'], ['17.4', '3'], ['6.3', '3'], ['6.3', '16'], ['5.3', '17.5'], ['0', '17.5']] },
  };
  return [
    com(corpo(`${id}Arruela`, `Arruela e ponta do ${nome}`, 'conexao', arruela, origem, FERR, rotacao), extra),
    com(corpo(`${id}Porca`, `Porca do ${nome}`, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: HEXAGONO }, comprimento: '13', chanfrarArestas: '1' }, origem, FERR, rotacao), extra),
  ];
}

export function corposFerragensPergolado(): Corpo[] {
  /** Monta a origem trocando os eixos conforme o sentido das vigas. */
  const uv = (u: string, v: string, z: string): Ponto3 => [`${VX} ? ${u} : ${v}`, `${VX} ? ${v} : ${u}`, z];
  const paraV = (s: string): Ponto3 => [`${VX} ? ${s} * -90 : 0`, `${VX} ? 0 : ${s} * 90`, '0'];
  const eixoU = (q: string): string => `(${pilarX(q)} + secPilar / 2)`;
  const eixoV = (q: string): string => `(${pilarV(q)} + secPilar / 2)`;
  const noPilar = (id: string, nome: string, dist: string, z: string, du: string, quando?: string): Corpo[] =>
    parafuso(id, nome, uv(`${eixoU(doPilar)} + ${du}`, `${eixoV(doPilar)} + ${lado} * (${dist})`, z), paraV(lado), { repetir: '4 * nPil', ...(quando === undefined ? {} : { quando }) });
  const quadrada = (lado: string, raio: string): Perfil => ({ tipo: 'retangulo', largura: lado, altura: lado, raioCanto: raio });
  /** Aba de 5 mm encostada na face ±v do pilar ou da viga, repetida dos dois lados de cada pilar. */
  const aba = (id: string, nome: string, dist: string, z: string, altura: string, largura: string, quando?: string): Corpo => com(
    corpo(id, nome, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `${VX} ? ${largura} : 5`, altura: `${VX} ? 5 : ${largura}` }, comprimento: altura, chanfrarArestas: '0.8' },
      uv(eixoU(`floor(${k} / 2)`), `${eixoV(`floor(${k} / 2)`)} + ${lado} * (${dist} + 2.5)`, z), FERR),
    { repetir: '2 * nPil', ...(quando === undefined ? {} : { quando }) },
  );

  // Mão-francesa: topo entre as duas vigas (ou sob a viga simples), pé no pilar, com parafuso nas duas pontas.
  const maos = MAOS.flatMap((m): Corpo[] => {
    const u = (d: string): string => (m.sinal === 1 ? `${m.face} + ${d}` : `${m.face} - (${d})`);
    const g = m.sinal === 1 ? 0 : 180;
    return [
      {
        id: `mao${m.id}Corpo`, nome: m.nome, papel: 'corpo',
        forma: {
          tipo: 'extrusao', comprimento: 'tMao', chanfrarArestas: '3',
          perfil: { tipo: 'poligono', pontos: [['0', '0'], ['cMao * 1.41421', '0'], ['cMao * 1.41421 - hMao', 'hMao'], ['hMao', 'hMao']] },
        },
        quadro: {
          origem: uv(m.face, `${m.meio} + (${VX} ? ${m.sinal} : ${-m.sinal}) * tMao / 2`, 'zMao - cMao'),
          rotacao: ['90', '-45', `${VX} ? ${g} : ${90 + g}`],
        },
        material: MAD, quando: 'temMao == 1', repetir: 'nVaos',
      },
      ...[1, -1].flatMap((s) => parafuso(`parMao${m.id}${s === 1 ? 'T' : 'F'}`, 'parafuso da mão-francesa na viga',
        uv(u('cMao - 95'), `${m.meio} + ${s} * (secPilar / 2 + vb)`, 'zc - 60'), paraV(`(${s})`), { quando: `temMao == 1 && ${DUPLA}`, repetir: 'nVaos' })),
      ...parafuso(`parMaoPe${m.id}`, 'parafuso da mão-francesa no pilar', uv(u('48'), m.meio, 'zMao - cMao + 48'),
        [`${VX} ? 0 : ${-135 * m.sinal}`, `${VX} ? ${135 * m.sinal} : 0`, '0'], { quando: 'temMao == 1', repetir: 'nVaos' }),
    ];
  });

  const cantoneira = (id: string, v: string, quando: string): Corpo => com(
    corpo(id, 'Cantoneira do caibro', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['50', '0'], ['50', '3'], ['3', '3'], ['3', '50'], ['0', '50']] }, comprimento: '40' },
      [`${VX} ? ${POS_CAIBRO} + cb : ${v}`, `${VX} ? ${v} + 40 : ${POS_CAIBRO} + cb`, 'zc'], FERR, ['90', '0', `${VX} ? 0 : 90`]),
    { quando: `encaixe == "cima"${quando}`, repetir: 'nCaibros' },
  );
  const naViga = `bc + (${DUPLA} ? 0 : (secPilar - vb) / 2) + (vb - 40) / 2`;

  return [
    // Sapata: chapa de 8 mm chumbada, pescoço de tubo, assento de 5 mm e duas abas parafusadas no pilar.
    com(corpo('sapataChapa', 'Chapa da sapata', 'conexao', { tipo: 'extrusao', perfil: quadrada('secPilar + 80', '8'), comprimento: '8', chanfrarArestas: '1' },
      uv(eixoU(k), eixoV(k), '0'), FERR), { repetir: 'nPil' }),
    com(corpo('sapataPescoco', 'Pescoço da sapata', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '60', segmentos: '24' }, comprimento: 'folgaPiso - 12' },
      uv(eixoU(k), eixoV(k), '7'), FERR), { repetir: 'nPil' }),
    com(corpo('sapataAssento', 'Assento da sapata', 'conexao', { tipo: 'extrusao', perfil: quadrada('secPilar + 10', '1'), comprimento: '5' },
      uv(eixoU(k), eixoV(k), 'folgaPiso - 5'), FERR), { repetir: 'nPil' }),
    aba('sapataAba', 'Aba da sapata', 'secPilar / 2', 'folgaPiso - 1', '140', 'min(100, secPilar - 20)'),
    ...noPilar('parSapata', 'parafuso da sapata', 'secPilar / 2 + 5', `folgaPiso + 42 + 60 * ${qual}`, '0'),
    ...parafuso('chumbador', 'chumbador da sapata', uv(
      `${eixoU(doPilar)} + ${lado} * (secPilar / 2 + 21)`, `${eixoV(doPilar)} + (1 - 2 * ${qual}) * (secPilar / 2 + 21)`, '8'), ['0', '0', '0'], { repetir: '4 * nPil' }),
    // Pilar de corpo inteiro, com o topo no nível dos caibros (viga dupla) ou no garfo (viga simples).
    {
      id: 'pilarCorpo', nome: 'Pilar', papel: 'corpo', material: MAD, repetir: 'nPil', variarVeio: 'cruzado',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'secPilar', altura: 'secPilar', chanfroCanto: '5' }, comprimento: 'zTopo - folgaPiso', chanfrarArestas: '3' },
      quadro: { origem: uv(eixoU(k), eixoV(k), 'folgaPiso') },
    },
    // Viga dupla: dois parafusos passantes em diagonal em cada pilar.
    ...noPilar('parViga', 'parafuso passante da viga', 'secPilar / 2 + vb', `zv + vh * (0.3 + 0.4 * ${qual})`, `(${qual} - 0.5) * secPilar * 0.5`, DUPLA),
    // Viga simples: garfo de aço sobre o pilar.
    com(corpo('garfoChapa', 'Chapa do garfo', 'conexao', { tipo: 'extrusao', perfil: quadrada('secPilar + 10', '1'), comprimento: '6' }, uv(eixoU(k), eixoV(k), 'zv - 6'), FERR), { quando: SIMPLES, repetir: 'nPil' }),
    aba('garfoAbaViga', 'Aba do garfo na viga', 'vb / 2', 'zv - 1', 'vh * 0.66', 'min(120, secPilar)', SIMPLES),
    aba('garfoAbaPilar', 'Aba do garfo no pilar', 'secPilar / 2', 'zv - 131', '126', 'min(100, secPilar - 20)', SIMPLES),
    ...noPilar('parGarfoViga', 'parafuso do garfo na viga', 'vb / 2 + 5', 'zv + vh * 0.4', `(${qual} - 0.5) * 62`, SIMPLES),
    ...noPilar('parGarfoPilar', 'parafuso do garfo no pilar', 'secPilar / 2 + 5', `zv - 38 - 55 * ${qual}`, '0', SIMPLES),
    ...maos,
    cantoneira('cantoneiraF', naViga, ''),
    cantoneira('cantoneiraT', `compC - (${naViga}) - 40`, ' && apoio == "livre"'),
    cantoneira('cantoneiraP', 'compC - vb + 5', ` && ${PAREDE}`),
    // Viga de parede: chumbadores de expansão com arruela e porca, alternados na altura.
    ...parafuso('chumbadorParede', 'chumbador da viga de parede',
      uv(`150 + ${k} * (compV - 300) / ceil((compV - 300) / 600)`, 'compC - vb', `zv + vh * (0.32 + 0.3 * ${par(k)})`),
      paraV('(-1)'), { quando: PAREDE, repetir: 'ceil((compV - 300) / 600) + 1' }),
  ];
}
