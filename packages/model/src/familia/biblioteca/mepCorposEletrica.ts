/* eslint-disable max-lines -- builders paramétricos de quadro, caixas e acessórios elétricos (muitos corpos declarativos). */
import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { DisposicaoModuloQuadro } from '../../quadroModulos.ts';

/*
 * Builders paramétricos realistas para quadros elétricos, tomadas, interruptores, placas e caixas (ficha F7).
 * Todas as expressões usam apenas os parâmetros já declarados em cada família.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const EL = 'mat_eletro';
/** Branco fosco da biblioteca única (termoplástico branco elétrico). */
const BR = 'comp_branco_eletrico';
const CZ = 'mat_cinza_quadro';
const PR = 'mat_preto';
const CR = 'mat_cromado';
const VF = 'mat_vidro_fume';
const PZ = 'mat_pvc_amarelo';
const LT = 'mat_latao';
const FACE: Ponto3 = ['-90', '0', '0'];

function corpo(id: string, nome: string, papel: Corpo['papel'], forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, vazio = false): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(vazio ? { vazio: true } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/** Knockouts em relevo (discos rebaixados) no topo, no fundo e nas duas laterais: 4 definições repetidas, visíveis fechado e aberto. */
function corposDosKnockouts(
  profExpr: string,
  material: string,
  y: (expr: string) => string,
  z: (expr: string) => string,
): Corpo[] {
  return [
    { ...corpo('nocauteTopo', 'Entradas de eletroduto no topo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'i == 1 || i == 4 ? 25 : 32', segmentos: '12' },
      comprimento: '2',
    }, ['i == 1 ? L / 5 : i == 2 ? 2 * L / 5 : i == 3 ? 3 * L / 5 : 4 * L / 5', y(`(${profExpr}) / 2`), z('max(0, A - 2)')], material), repetir: '4' },
    { ...corpo('nocauteFundo', 'Entradas de eletroduto no fundo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'i == 1 || i == 4 ? 25 : 32', segmentos: '12' },
      comprimento: '2',
    }, ['i == 1 ? L / 5 : i == 2 ? 2 * L / 5 : i == 3 ? 3 * L / 5 : 4 * L / 5', y(`(${profExpr}) / 2`), z('0')], material), repetir: '4' },
    { ...corpo('nocauteLateralEsq', 'Entradas de eletroduto na lateral esquerda', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'i == 1 ? 25 : 32', segmentos: '12' },
      comprimento: '2',
    }, ['0', y(`(${profExpr}) / 2`), z('i == 1 ? A * 0.70 : A * 0.35')], material, ['0', '90', '0']), repetir: '2' },
    { ...corpo('nocauteLateralDir', 'Entradas de eletroduto na lateral direita', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'i == 1 ? 25 : 32', segmentos: '12' },
      comprimento: '2',
    }, ['L - 2', y(`(${profExpr}) / 2`), z('i == 1 ? A * 0.70 : A * 0.35')], material, ['0', '90', '0']), repetir: '2' },
  ];
}

/**
 * Quadro de distribuição branco fosco com moldura chanfrada (inteira com a porta fechada; aro com vão central no modo
 * interior), porta articulada na dobradiça (ângulo 0 a 120°) em tiras horizontais por fileira de módulos ou transparente
 * de fumê, cantos arredondados, fecho embutido discreto, espelho interno articulado (0 a 100°), dobradiças visíveis,
 * knockouts em relevo sempre visíveis e interior real (fundo, trilhos DIN de 35 mm, barramentos de neutro e terra com
 * terminais, espelho com recortes e fiação). O interior só é construído com `mostrarInterior` ligado ou `anguloPorta > 0`;
 * os disjuntores e a fiação só aparecem com o espelho aberto (`anguloEspelho > 0`) ou no modo legado `mostrarInterior`.
 * Sem `comInterior`, a geometria externa é a mesma de sempre para famílias antigas.
 */
export interface OpcoesCorposQuadro {
  /** Geometria a partir de `hInst` (piso → centro) em vez de z = 0. */
  hInst?: boolean;
  /** Montagem embutir/sobrepor: embutir com moldura 1 mm à frente; sobrepor inteiro à frente da face. */
  montagem?: boolean;
}

export function corposQuadroRealista(profExpr = 'P', comInterior = false, opcoes: OpcoesCorposQuadro = {}): Corpo[] {
  const baseZ = opcoes.hInst ? 'hInst - A / 2' : null;
  const deslocY = opcoes.montagem ? '(montagem == "sobrepor" ? -P : 0)' : null;
  const z = (expr: string): string => (baseZ === null ? expr : expr === '0' ? baseZ : `(${expr}) + (${baseZ})`);
  const y = (expr: string): string => (deslocY === null ? expr : `(${expr}) + (${deslocY})`);
  const yMoldura = opcoes.montagem ? '((montagem == "sobrepor" ? -P : 0) - 1)' : '0';
  const vao: Corpo[] = opcoes.montagem
    ? [{ ...corpo('vazioInterno', 'Vão na parede (embutir)', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 16', altura: 'A - 16', raioCanto: '6' },
      comprimento: profExpr,
    }, ['L / 2', y('0'), z('A / 2')], CZ, FACE), quando: 'montagem != "sobrepor"', vazio: true, vazioHospedeiro: true }]
    : [];

  const caixa = corpo('caixa', 'Caixa do quadro', 'corpo', {
    tipo: 'extrusao',
    perfil: { tipo: 'retangulo', largura: 'L - 16', altura: 'A - 16', raioCanto: '12' },
    comprimento: `max(20, (${profExpr}) - 12)`,
  }, ['L / 2', y('12'), z('A / 2')], BR, FACE);
  const moldura = corpo('moldura', 'Moldura frontal', 'tampa', {
    tipo: 'extrusao',
    perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '16' },
    comprimento: '14',
    arredondarArestas: '4',
  }, ['L / 2', yMoldura, z('A / 2')], BR, FACE);
  if (!comInterior) {
    const portaRebaixo = corpo('portaRebaixo', 'Porta recuada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.78', altura: 'A * 0.80', raioCanto: '10' },
      comprimento: '8',
      arredondarArestas: '2',
    }, ['L / 2', y('-4'), z('A / 2')], BR, FACE);
    const visorFume = corpo('visorFume', 'Visor frontal', 'visor', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'A * 0.24', raioCanto: '4' },
      comprimento: '6',
    }, ['L / 2', y('-5'), z('A * 0.58')], VF, FACE);
    const fecho = corpo('fecho', 'Fecho da porta', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '8', altura: '28', raioCanto: '3' },
      comprimento: '4',
    }, ['L * 0.85', y('-6'), z('A * 0.48')], BR, FACE);
    return [caixa, moldura, portaRebaixo, visorFume, fecho, ...corposDosKnockouts(profExpr, BR, y, z), ...vao];
  }
  const INTERIOR = '(mostrarInterior || anguloPorta > 0)';
  const FECHADA = '!mostrarInterior && anguloPorta == 0';
  const ABERTA = '(mostrarInterior || anguloPorta > 0)';
  const VAO_ESPELHO = 'anguloEspelho > 0';
  const esconder = (c: Corpo): Corpo => ({ ...c, quando: `!${INTERIOR}` });
  const mostrar = (c: Corpo): Corpo => ({ ...c, quando: INTERIOR });
  const yTrilho = `max(12, (${profExpr}) - 16)`;
  const yBarra = `max(8, (${profExpr}) - 24)`;
  const yTerminal = `max(4, (${profExpr}) - 27)`;
  const yFundo = `max(0, (${profExpr}) - max(1, e))`;
  const molduraFechada: Corpo = { ...moldura, quando: FECHADA };
  const molduraAro: Corpo = { ...corpo('molduraAro', 'Moldura frontal em aro', 'tampa', {
    tipo: 'extrusao',
    perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: '16', raioCanto: '16' },
    comprimento: '14',
  }, ['L / 2', yMoldura, z('A / 2')], BR, FACE), quando: INTERIOR };

  // Porta articulada: origem na dobradiça (x = 0 à esquerda, x = L à direita; eixo vertical em z = A / 2). O perfil
  // estende-se da dobradiça até a borda livre; cada cópia é uma tira horizontal (uma por fileira de módulos) com fenda
  // fina entre as tiras. A rotação em Z é a expressão do ângulo.
  const hxPorta = 'ladoDobradica == "direita" ? L : 0';
  const portaU0 = 'ladoDobradica == "direita" ? -L : 0';
  const portaU1 = 'ladoDobradica == "direita" ? 0 : L';
  const angEfetivo = '(mostrarInterior && anguloPorta == 0 ? 90 : anguloPorta)';
  const rotZPorta = `(ladoDobradica == "direita" ? 1 : -1) * ${angEfetivo}`;
  const fendaPorta = '2.5';
  const altFaixa = `(A - (trilhos - 1) * ${fendaPorta}) / trilhos`;
  const baseFaixa = `(-A / 2 + (i - 1) * (${altFaixa} + ${fendaPorta}))`;
  const topoFaixa = `(${baseFaixa} + ${altFaixa})`;
  const raioFaixa = 'min(10, A / (trilhos * 3), L / 12)';
  const perfilPorta = (u0: string, u1: string, v0: string, v1: string, raio: string) => ({
    tipo: 'poligono' as const,
    pontos: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as [string, string][],
    raioCanto: raio,
  });
  const portaOpaque = (id: string): Corpo => ({
    ...corpo(id, 'Porta articulada do quadro', 'tampa', {
      tipo: 'extrusao',
      perfil: perfilPorta(portaU0, portaU1, baseFaixa, topoFaixa, raioFaixa),
      comprimento: '8',
      arredondarArestas: '1',
    }, [hxPorta, y('-2'), z('A / 2')], BR, ['-90', '0', rotZPorta]),
    repetir: 'trilhos',
  });
  const portaVidro = (id: string): Corpo => ({
    ...corpo(id, 'Porta transparente do quadro', 'visor', {
      tipo: 'extrusao',
      perfil: perfilPorta(portaU0, portaU1, baseFaixa, topoFaixa, raioFaixa),
      comprimento: '4',
    }, [hxPorta, y('-2'), z('A / 2')], VF, ['-90', '0', rotZPorta]),
    repetir: 'trilhos',
  });
  const portaRebaixo = { ...portaOpaque('portaRebaixo'), nome: 'Porta fechada', quando: `${FECHADA} && !portaTransparente` };
  const portaAberta = { ...portaOpaque('portaAberta'), nome: 'Porta aberta', quando: `${ABERTA} && !portaTransparente` };
  const portaVidroFechada = { ...portaVidro('portaVidroFechada'), quando: `${FECHADA} && portaTransparente` };
  const portaVidroAberta = { ...portaVidro('portaVidroAberta'), quando: `${ABERTA} && portaTransparente` };

  // Visor fumê e fecho embutido discreto presos à porta: mesmo eixo de dobradiça e mesma rotação; o fecho fica estrito
  // na margem livre, sem sobrepor a borda do visor.
  const visorU0 = 'ladoDobradica == "direita" ? -L * 0.78 : L * 0.22';
  const visorU1 = 'ladoDobradica == "direita" ? -L * 0.22 : L * 0.78';
  const visorFume: Corpo = {
    ...corpo('visorFume', 'Visor frontal', 'visor', {
      tipo: 'extrusao',
      perfil: perfilPorta(visorU0, visorU1, '-A * 0.20', 'A * 0.04', '4'),
      comprimento: '2',
    }, [hxPorta, y('-3'), z('A / 2')], VF, ['-90', '0', rotZPorta]),
    quando: '!portaTransparente',
  };
  const cabU0 = 'ladoDobradica == "direita" ? -L + 12 : L - 20';
  const cabU1 = 'ladoDobradica == "direita" ? -L + 20 : L - 12';
  const fecho: Corpo = corpo('fecho', 'Fecho embutido da porta', 'generico', {
    tipo: 'extrusao',
    perfil: perfilPorta(cabU0, cabU1, '0.02 * A - 14', '0.02 * A + 14', '3'),
    comprimento: '2',
    arredondarArestas: '1',
  }, [hxPorta, y('-3'), z('A / 2')], BR, ['-90', '0', rotZPorta]);

  // Dobradiças visíveis (2): cilindros verticais no eixo da dobradiça, um perto do topo e outro perto da base.
  const zDobradica = (f: string): string => `A * ${f} - 15`;
  const dobradicas: Corpo[] = ['0.22', '0.78'].map((f, i) => corpo(`dobradica${i + 1}`, `Dobradiça ${i + 1}`, 'generico', {
    tipo: 'extrusao',
    perfil: { tipo: 'circulo', diametro: '9', segmentos: '10' },
    comprimento: '30',
  }, [hxPorta, y('-2'), z(zDobradica(f))], CR));

  // Espelho interno articulado: uma peça só, com origem na dobradiça lateral (borda esquerda) ou superior (topo), perfil
  // condicional e rotação por expressão de `anguloEspelho`. A altura acompanha o número de trilhos (até 5).
  const altEspelho = '(trilhos <= 1 ? 120 : (trilhos == 2 ? 230 : trilhos * 120 - 10))';
  const centroZEspelho = '(A - 70 - (trilhos - 1) * 60)';
  const mu0 = 'ladoEspelho == "lateral" ? 0 : -max(40, L - 28) / 2';
  const mu1 = 'ladoEspelho == "lateral" ? max(40, L - 28) : max(40, L - 28) / 2';
  const mv0 = `ladoEspelho == "lateral" ? -${altEspelho} / 2 : 0`;
  const mv1 = `ladoEspelho == "lateral" ? ${altEspelho} / 2 : ${altEspelho}`;
  const xEspelho = 'ladoEspelho == "lateral" ? (L - max(40, L - 28)) / 2 : L / 2';
  const zEspelho = `ladoEspelho == "lateral" ? ${centroZEspelho} : (${centroZEspelho} + ${altEspelho} / 2)`;
  const rxEspelho = 'ladoEspelho == "superior" ? -90 - anguloEspelho : -90';
  const rzEspelho = 'ladoEspelho == "lateral" ? -anguloEspelho : 0';
  const espelhoRecortes = mostrar(corpo('espelhoRecortes', 'Espelho interno com recortes de módulo', 'tampa', {
    tipo: 'extrusao',
    perfil: { tipo: 'poligono', pontos: [[mu0, mv0], [mu1, mv0], [mu1, mv1], [mu0, mv1]], raioCanto: '4' },
    comprimento: 'max(1, e)',
  }, [xEspelho, y('8'), z(zEspelho)], BR, [rxEspelho, '0', rzEspelho]));

  // Fiação visível com o espelho aberto (3 condutores verticais entre os bornes e os barramentos).
  const fios: Corpo[] = [0.07, 0.11, 0.15].map((f, i) => ({
    ...corpo(`fiacao${i + 1}`, `Fiação ${i + 1}`, 'tubo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '3', segmentos: '8' },
      comprimento: 'max(30, A * 0.22)',
    }, [`L * ${f}`, y('max(14, ' + profExpr + ' - 40)'), z('max(20, A - 145)')], i === 1 ? PR : EL),
    quando: `${INTERIOR} && ${VAO_ESPELHO}`,
  }));
  const trilhoExtra = (n: number): Corpo => ({
    ...mostrar(corpo(`trilho${n}`, `Trilho DIN ${n} (35 mm)`, 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'max(40, L - 36)', altura: '35', raioCanto: '1.5' },
      comprimento: '7.5',
    }, ['L / 2', y(yTrilho), z(`A - ${70 + (n - 1) * 120}`)], CR, FACE)),
    quando: `${INTERIOR} && trilhos > ${n - 1}`,
  });

  return [
    esconder(caixa),
    molduraFechada,
    molduraAro,
    portaRebaixo,
    portaAberta,
    portaVidroFechada,
    portaVidroAberta,
    visorFume,
    fecho,
    ...dobradicas,
    mostrar(corpo('caixaParede', 'Parede da caixa', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L - 16', altura: 'A - 16', espessura: 'max(1, e)', raioCanto: '6' },
      comprimento: `max(8, (${profExpr}) - 12)`,
    }, ['L / 2', y('12'), z('A / 2')], BR, FACE)),
    mostrar(corpo('fundoCaixa', 'Fundo da caixa', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 16', altura: 'A - 16', raioCanto: '6' },
      comprimento: 'max(1, e)',
    }, ['L / 2', y(yFundo), z('A / 2')], BR, FACE)),
    mostrar(corpo('trilho1', 'Trilho DIN 1 (35 mm)', 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'max(40, L - 36)', altura: '35', raioCanto: '1.5' },
      comprimento: '7.5',
    }, ['L / 2', y(yTrilho), z('A - 70')], CR, FACE)),
    { ...mostrar(corpo('trilho2', 'Trilho DIN 2 (35 mm)', 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'max(40, L - 36)', altura: '35', raioCanto: '1.5' },
      comprimento: '7.5',
    }, ['L / 2', y(yTrilho), z('A - 190')], CR, FACE)), quando: `${INTERIOR} && trilhos > 1` },
    trilhoExtra(3),
    trilhoExtra(4),
    trilhoExtra(5),
    mostrar(corpo('barramentoNeutro', 'Barramento de neutro', 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'barraLargura', altura: '10', raioCanto: '1.5' },
      comprimento: '8',
    }, ['xBarraNeutro', y(yBarra), z('zBarramento')], CZ, FACE)),
    mostrar(corpo('barramentoTerra', 'Barramento de terra', 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'barraLargura', altura: '10', raioCanto: '1.5' },
      comprimento: '8',
    }, ['xBarraTerra', y(yBarra), z('zBarramento')], CZ, FACE)),
    { ...mostrar(corpo('terminaisNeutro', 'Terminais do neutro', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' },
      comprimento: '7',
    }, ['xBarraNeutro - barraLargura / 2 + (i - 0.5) * barraLargura / nTerminais', y(yTerminal), z('zBarramento')], LT, FACE)), repetir: 'nTerminais' },
    { ...mostrar(corpo('terminaisTerra', 'Terminais do terra', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' },
      comprimento: '7',
    }, ['xBarraTerra - barraLargura / 2 + (i - 0.5) * barraLargura / nTerminais', y(yTerminal), z('zBarramento')], LT, FACE)), repetir: 'nTerminais' },
    espelhoRecortes,
    ...fios,
    ...corposDosKnockouts(profExpr, BR, y, z),
    ...vao,
  ];
}

/** Arredonda para 0,01 mm e imprime sem sufixo; as fórmulas do corpo do módulo recebem literais já resolvidos. */
const mmTexto = (v: number): string => String(Math.round(v * 100) / 100);
/** Fator numérico positivo do formato de texto (para não perder precisão em arquivos). */
const mmLitro = (v: number): string => String(Math.round(v * 1e6) / 1e6);

/**
 * Um corpo por módulo DIN da instância (o motor expande e compartilha a malha pela resolução): perfil lateral extrudado
 * pela largura total (polos × 18 mm), com degrau da alavanca na frente e blocos dos bornes no topo e na base. Altura e
 * profundidade vêm da referência (83/90/100 × 70 mm). A porta aberta e o parâmetro `mostrarInterior` são do quadro.
 */
export function corposDosModulosDoQuadro(disposicao: readonly DisposicaoModuloQuadro[], deslocamento: { yMm?: number; zMm?: number } = {}): Corpo[] {
  const yMm = deslocamento.yMm ?? 0;
  const zMm = deslocamento.zMm ?? 0;
  return disposicao.map((d) => {
    const { larguraMm: W, alturaMm: H, profundidadeMm: D, moduloId } = d;
    const t = 5;
    const termF = 20;
    const termB = 55;
    const casaF = 8;
    const alavanca0 = H * 0.58;
    const alavanca1 = H * 0.72;
    const ponto = (zRel: number, v: number): [string, string] => [mmTexto(-zRel), mmTexto(v)];
    const pontos: [string, string][] = [
      ponto(0, termF), ponto(0, termB), ponto(t, termB), ponto(t, D), ponto(H - t, D),
      ponto(H - t, termB), ponto(H, termB), ponto(H, termF), ponto(H - t, termF), ponto(H - t, casaF),
      ponto(alavanca1, casaF), ponto(alavanca1, 0), ponto(alavanca0, 0), ponto(alavanca0, casaF),
      ponto(t, casaF), ponto(t, termF),
    ];
    return corpo(`modulo_${moduloId}`, `Módulo DIN ${moduloId} (${d.tipo})`, 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'poligono', pontos },
      comprimento: mmLitro(W),
    }, [mmLitro(d.xInicioMm), mmLitro(d.yFrontalMm + yMm), mmLitro(d.zCentroMm - H / 2 + zMm)], EL, ['0', '90', '0']);
  });
}

/** Espelho chanfrado + caixa traseira embutida comuns a tomadas, interruptores e placas de pontos. */
function espelhoBase(hBase: string): Corpo[] {
  // O espelho fica 6 mm à frente da face da parede (y = −6..4): o dispositivo colocado no ponto elétrico (frente em y = 0)
  // não pode ficar coplanar com o reboco, senão a placa some no z-fighting e só sobra o contorno da caixa.
  return [
    corpo('caixaFundo', 'Caixa traseira', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'max(24, L - 22)', altura: 'max(24, A - 22)', raioCanto: '4' },
      comprimento: 'max(10, P - 4)',
    }, ['L / 2', '4', `(${hBase}) + A / 2`], PR, FACE),
    corpo('espelho', 'Espelho chanfrado', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '6' },
      comprimento: '10',
      arredondarArestas: '3',
    }, ['L / 2', '-6', `(${hBase}) + A / 2`], EL, FACE),
    corpo('mioloMoldura', 'Suporte central', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'A * 0.60', raioCanto: '3' },
      comprimento: '4',
    }, ['L / 2', '-8', `(${hBase}) + A / 2`], EL, FACE),
  ];
}

/** Módulo sextavado de tomada 2P+T com os 3 pinos/orifícios característicos. */
function moduloTomada(idPrefix: string, x: string, yFace: string, z: string, diametro: string): Corpo[] {
  return [
    corpo(`${idPrefix}_poco`, 'Poço da tomada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro, segmentos: '8' },
      comprimento: '5',
    }, [x, yFace, z], EL, FACE),
    corpo(`${idPrefix}_p1`, 'Polo esquerdo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [`(${x}) - 9`, `(${yFace}) - 1`, z], PR, FACE),
    corpo(`${idPrefix}_p2`, 'Polo direito', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [`(${x}) + 9`, `(${yFace}) - 1`, z], PR, FACE),
    corpo(`${idPrefix}_t`, 'Pino terra', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [x, `(${yFace}) - 1`, `(${z}) - 7`], PR, FACE),
  ];
}

/** Tomada simples (2P+T) ou dupla 2×(2P+T) realista. */
export function corposTomadaRealista(dupla: boolean): Corpo[] {
  const base = espelhoBase('hInst');
  if (!dupla) return [...base, ...moduloTomada('t1', 'L / 2', '-10', 'hInst + A / 2', 'min(L, A) * 0.42')];
  return [
    ...base,
    ...moduloTomada('t1', 'L * 0.32', '-10', 'hInst + A / 2', 'min(L * 0.35, A * 0.42)'),
    ...moduloTomada('t2', 'L * 0.68', '-10', 'hInst + A / 2', 'min(L * 0.35, A * 0.42)'),
  ];
}

/** Interruptor realista com espelho chanfrado e teclas largas salientes. */
export function corposInterruptorRealista(): Corpo[] {
  return [
    ...espelhoBase('hInst'),
    corpo('teclaMod', 'Tecla do interruptor', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.42', altura: 'A * 0.48', raioCanto: '3' },
      comprimento: '8',
      arredondarArestas: '2',
    }, ['L / 2', '-12', 'hInst + A / 2'], EL, FACE),
  ];
}

/** Placas de comunicação / sensor de parede realistas. */
export function corposPontoComunicacaoRealista(ehSensor = false): Corpo[] {
  const base = espelhoBase('hInst');
  if (ehSensor) {
    base.push(corpo('lenteFresnel', 'Lente do sensor', 'visor', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['L * 0.26', '0'], ['L * 0.22', '14'], ['0', '18']] },
      angulo: '360',
      segmentos: '16',
    }, ['L / 2', '-8', 'hInst + A / 2'], EL, ['90', '0', '0']));
  } else {
    base.push(corpo('conectorModulo', 'Módulo RJ/Coaxial', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '18', altura: '18', raioCanto: '2' },
      comprimento: '6',
    }, ['L / 2', '-10', 'hInst + A / 2'], PR, FACE));
  }
  return base;
}

/** Complementos realistas para caixas elétricas 4×2 / 4×4 (orelhas de fixação + nocautes), mantendo `parede` exato. */
export function corposExtrasCaixaRetangular(): Corpo[] {
  return [
    corpo('orelhaSup', 'Orelha superior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '16', altura: '8', raioCanto: '2' },
      comprimento: '3',
    }, ['L / 2', '2', 'A - 7'], 'mat_pvc', FACE),
    corpo('orelhaInf', 'Orelha inferior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '16', altura: '8', raioCanto: '2' },
      comprimento: '3',
    }, ['L / 2', '2', '7'], 'mat_pvc', FACE),
    corpo('nocauteEsq', 'Nocaute esquerdo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'min(26, P * 0.52)', segmentos: '12' },
      comprimento: '2',
    }, ['-2', 'P / 2', 'A / 2'], 'mat_pvc', ['0', '90', '0']),
    corpo('nocauteDir', 'Nocaute direito', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'min(26, P * 0.52)', segmentos: '12' },
      comprimento: '2',
    }, ['L', 'P / 2', 'A / 2'], 'mat_pvc', ['0', '90', '0']),
  ];
}

/** Caixa octogonal com 8 lados reais + fundo + orelhas + nocautes. */
export function corposCaixaOctogonalRealista(): Corpo[] {
  return [
    corpo('parede', 'Corpo octogonal', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' },
      comprimento: 'P - e',
    }, ['L / 2', '0', 'A / 2'], PZ, FACE),
    corpo('vazioInterno', 'Vão octogonal', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L - 2 * e', segmentos: '8' },
      comprimento: 'P - e + 2',
    }, ['L / 2', '-1', 'A / 2'], PZ, FACE, true),
    corpo('fundo', 'Fundo', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' },
      comprimento: 'e',
    }, ['L / 2', 'P - e', 'A / 2'], PZ, FACE),
    corpo('orelhaEsq', 'Orelha esquerda', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '14', altura: '14', raioCanto: '3' },
      comprimento: '3',
    }, ['4', '0', 'A / 2'], PZ, FACE),
    corpo('orelhaDir', 'Orelha direita', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '14', altura: '14', raioCanto: '3' },
      comprimento: '3',
    }, ['L - 4', '0', 'A / 2'], PZ, FACE),
  ];
}

/** Caixa de passagem com tampa chanfrada e 4 parafusos cromados nos cantos. */
export function corposCaixaPassagemRealista(): Corpo[] {
  const saida: Corpo[] = [
    corpo('tampa', 'Tampa chanfrada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L + 4', altura: 'A + 4', raioCanto: '6' },
      comprimento: 'e + 3',
      arredondarArestas: '2',
    }, ['L / 2', '-3', 'A / 2'], CZ, FACE),
    corpo('parede', 'Corpo da caixa', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' },
      comprimento: 'P - 2 * e',
    }, ['L / 2', 'e', 'A / 2'], CZ, FACE),
    corpo('fundo', 'Fundo', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A' },
      comprimento: 'e',
    }, ['L / 2', 'P - e', 'A / 2'], CZ, FACE),
  ];
  for (const [k, px, pz] of [['p1', '14', '14'], ['p2', 'L - 14', '14'], ['p3', '14', 'A - 14'], ['p4', 'L - 14', 'A - 14']] as const) {
    saida.push(corpo(k, 'Parafuso', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '8', segmentos: '8' },
      comprimento: '4',
    }, [px, '-5', pz], CR, FACE));
  }
  return saida;
}
