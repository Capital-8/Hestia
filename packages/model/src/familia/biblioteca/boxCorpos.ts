import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpo, CR } from './mepCorposComum.ts';

/*
 * Corpos dos três boxes de vidro, montados como o vidraceiro monta: vidro temperado em perfis U de alumínio, porta pendurada em
 * roldanas ou em dobradiças, guia de piso, batentes, vedações e puxador passante preso dos dois lados do vidro. Só dados e
 * fórmulas da família (mm). Desenho visto em foto de produto em 31/12/2026: roldana aparente sobre barra no topo (Rollit Elite e Ideia
 * Glass Elegance). De ficha comercial: vidro de 8 mm (Rollit Elite, Atlantic Box, Ideia Glass), roldana aparente de 50 mm
 * sobre trilho de 25 mm e altura máxima de 2 m (Rollit Elite). Seções dos perfis, dobradiças, puxadores e folgas são estimativas
 * a partir do que é comum em kits de box (conferir com o fornecedor).
 */

const VIDRO = 'matVidro';
const PERFIL = 'matPerfil';
/** Borracha dos batentes e PVC das vedações. */
const BORRACHA = 'comp_pvc_cinza';
const PVC = 'comp_pvc_branco';

/** Extrusão ao longo de +X: perfil (u, v) = (y, z). */
const AO_LONGO_X: Ponto3 = ['90', '0', '90'];
/** Extrusão de +Y para −Y a partir da origem: perfil (u, v) = (x, z). */
const PARA_FRENTE: Ponto3 = ['90', '0', '0'];
/** Extrusão ao longo de +Y: perfil (u, v) = (x, −z). */
const PARA_FUNDO: Ponto3 = ['-90', '0', '0'];

const meio = (a: string, w: string): string => `${a} + (${w}) / 2`;

/** Furos redondos do vidro, em (x, z) a partir do centro da chapa. */
type Furo = readonly [string, string, string];

/** Vidro de pé no plano XZ (de frente), de `x` a `x + w`, com bordas lapidadas e furos para as ferragens. */
function vidroFrente(id: string, nome: string, x: string, y: string, z: string, w: string, h: string, e: string, furos: readonly Furo[] = []): Corpo {
  return corpo(id, nome, 'corpo', {
    tipo: 'extrusao',
    perfil: {
      tipo: 'contorno',
      externo: { tipo: 'retangulo', largura: w, altura: h, raio: '3' },
      furos: furos.map(([u, v, d]) => ({ tipo: 'circulo' as const, centro: [`${u} - (${meio(x, w)})`, `${v} - (${meio(z, h)})`] as Ponto2, diametro: d, segmentos: '20' })),
    },
    comprimento: e,
    arredondarArestas: '0.8',
  }, [meio(x, w), `${y} + ${e}`, meio(z, h)], VIDRO, PARA_FRENTE);
}

/** Vidro de pé no plano YZ (lateral), de `y` a `y + p`. */
function vidroLateral(id: string, nome: string, x: string, y: string, z: string, p: string, h: string, e: string): Corpo {
  return corpo(id, nome, 'corpo', {
    tipo: 'extrusao',
    perfil: { tipo: 'retangulo', largura: p, altura: h, raioCanto: '3' },
    comprimento: e,
    arredondarArestas: '0.8',
  }, [x, meio(y, p), meio(z, h)], VIDRO, AO_LONGO_X);
}

/** Barra de alumínio extrudada ao longo de X com a seção (y, z) dada a partir de (y, z). */
function perfilX(id: string, nome: string, pontos: Ponto2[], x: string, y: string, z: string, comprimento: string, material = PERFIL): Corpo {
  return corpo(id, nome, 'perfil', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento, arredondarArestas: '0.3' }, [x, y, z], material, AO_LONGO_X);
}

/** Barra em pé com a seção (x, y) dada a partir de (x, y). */
function perfilZ(id: string, nome: string, pontos: Ponto2[], x: string, y: string, z: string, altura: string, material = PERFIL): Corpo {
  return corpo(id, nome, 'perfil', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: altura, arredondarArestas: '0.3' }, [x, y, z], material);
}

/** Bloco de cantos suaves, da origem (canto) à medida dada. */
function bloquinho(id: string, nome: string, x: string, y: string, z: string, dx: string, dy: string, dz: string, material = CR, aresta = '1'): Corpo {
  return corpo(id, nome, 'conexao', {
    tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: dx, altura: dy, raioCanto: aresta }, comprimento: dz, arredondarArestas: aresta,
  }, [meio(x, dx), meio(y, dy), z], material);
}

/** Peça redonda deitada com eixo em Y, de `y` até `y + h`. */
function disco(id: string, nome: string, x: string, y: string, z: string, d: string, h: string, material = CR, aresta = '1'): Corpo {
  return corpo(id, nome, 'conexao', {
    tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '32' }, comprimento: h, arredondarArestas: aresta,
  }, [x, y, z], material, PARA_FUNDO);
}

/** Peça redonda deitada com eixo em X, de `x` até `x + h`. */
function discoX(id: string, nome: string, x: string, y: string, z: string, d: string, h: string, material = CR): Corpo {
  return corpo(id, nome, 'conexao', {
    tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '32' }, comprimento: h, arredondarArestas: '1',
  }, [x, y, z], material, AO_LONGO_X);
}

/** Seção em U (parede de 1,6 mm) com a boca para +v, largura `w` e altura `h`. */
const secaoU = (w: string, h: string, sentido: 1 | -1 = 1): Ponto2[] => {
  const v = (s: string): string => (sentido === 1 ? s : `-(${s})`);
  const pts: Ponto2[] = [['0', '0'], [w, '0'], [w, v(h)], [`${w} - 1.6`, v(h)], [`${w} - 1.6`, v('1.6')], ['1.6', v('1.6')], ['1.6', v(h)], ['0', v(h)]];
  return sentido === 1 ? pts : pts.reverse();
};
/** A mesma seção deitada: boca para +u (`sentido` 1) ou −u (−1). */
const secaoUDeitada = (w: string, h: string, sentido: 1 | -1 = 1): Ponto2[] => {
  const u = (s: string): string => (sentido === 1 ? s : `-(${s})`);
  const pts: Ponto2[] = [['0', '0'], [u(h), '0'], [u(h), '1.6'], [u('1.6'), '1.6'], [u('1.6'), `${w} - 1.6`], [u(h), `${w} - 1.6`], [u(h), w], ['0', w]];
  return sentido === 1 ? pts : pts.reverse();
};

/**
 * Puxador tubular passante: duas barras em pé, uma de cada lado do vidro (faces em `yF` e `yT`), cada uma com dois pinos
 * presos por canopla no furo do vidro.
 */
function puxadorDuplo(x: string, yF: string, yT: string, zMeio: string, altura: string, entre: string, afasta: string, d: string): Corpo[] {
  const barra = (id: string, y: string): Corpo => corpo(id, 'Puxador tubular', 'conexao', {
    tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '28' }, comprimento: altura, arredondarArestas: '2',
  }, [x, y, `${zMeio} - (${altura}) / 2`], CR);
  const saida: Corpo[] = [barra('puxadorFora', `${yT} + ${afasta}`), barra('puxadorDentro', `${yF} - (${afasta})`)];
  for (const [k, s] of [['1', '-'], ['2', '+']] as const) {
    const z = `${zMeio} ${s} (${entre}) / 2`;
    saida.push(
      disco(`puxadorPino${k}`, 'Pino passante do puxador', x, `${yF} - (${afasta})`, z, '10', `${yT} - (${yF}) + 2 * (${afasta})`, CR, '0'),
      disco(`puxadorCanoplaF${k}`, 'Canopla do puxador', x, `${yT} + 0.1`, z, '20', '3'),
      disco(`puxadorCanoplaD${k}`, 'Canopla do puxador', x, `${yF} - 3.1`, z, '20', '3'),
    );
  }
  return saida;
}

// ───────────────────────── box de canto com roldana aparente (fam_box_vidro) ─────────────────────────

/** Topo da barra do trilho e eixo das roldanas do box de canto de correr. */
const Z_TRILHO = 'A - 72';
const Z_ROLDANA = 'A - 50';

/** Roldana aparente de 50 mm com canal, eixo passante, tampa por dentro e trava antissalto sob o trilho. */
function roldanaAparente(k: string, x: string): Corpo[] {
  return [
    corpo(`roldana${k}`, 'Roldana de 50 mm', 'conexao', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['24', '0'], ['25', '1'], ['25', '1.8'], ['22', '2.6'], ['22', '11.4'], ['25', '12.2'], ['25', '13'], ['24', '14'], ['0', '14']] },
      angulo: '360', segmentos: '40',
    }, [x, 'P - 27.5', Z_ROLDANA], CR, PARA_FUNDO),
    disco(`roldanaTampa${k}`, 'Tampa da roldana', x, 'P - 13.5', Z_ROLDANA, '30', '2'),
    disco(`roldanaEixo${k}`, 'Eixo da roldana', x, 'P - 41', Z_ROLDANA, '14', '16', CR, '0'),
    disco(`roldanaPorca${k}`, 'Arremate por dentro da porta', x, 'P - 45', Z_ROLDANA, '34', '6.9', CR, '2'),
    disco(`trava${k}`, 'Trava antissalto', x, 'P - 27', `${Z_TRILHO} - 25 - 9`, '15', '12', CR),
    disco(`travaEixo${k}`, 'Eixo da trava', x, 'P - 41', `${Z_TRILHO} - 25 - 9`, '8', '15', CR, '0'),
    disco(`travaPorca${k}`, 'Arremate da trava', x, 'P - 42', `${Z_TRILHO} - 25 - 9`, '18', '3.9'),
  ];
}

/** Presilha de canto vidro com vidro (duas cantoneiras de 45 mm apertadas por parafuso). */
function presilhaDeCanto(k: string, z: string): Corpo[] {
  const fora: Ponto2[] = [['0.2', '-45'], ['2.9', '-45'], ['2.9', '-2.9'], ['45', '-2.9'], ['45', '-0.2'], ['0.2', '-0.2']];
  const dentro: Ponto2[] = [['11.1', '-45'], ['14.5', '-45'], ['14.5', '-14.5'], ['45', '-14.5'], ['45', '-11.1'], ['11.1', '-11.1']];
  const placa = (id: string, pontos: Ponto2[]): Corpo => corpo(id, 'Presilha de canto do vidro', 'conexao', {
    tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: '45', arredondarArestas: '0.6',
  }, ['0', 'P', z], CR);
  return [placa(`presilhaFora${k}`, fora), placa(`presilhaDentro${k}`, dentro)];
}

/**
 * Box de canto de correr: as paredes ficam em y = 0 e x = L. Vidro lateral fixo, meio fundo fixo e porta que corre por dentro dele
 * numa barra de 25 × 8 mm presa ao vidro fixo e à parede.
 */
export function corposBoxCorrer(): Corpo[] {
  const x1 = 'L - wPorta + 75';
  const x2 = 'L - 75';
  const fixoFim = 'L / 2 + 30';
  const zTrava = `${Z_TRILHO} - 34`;
  const zBarra = `${Z_TRILHO} - 12.5`;
  const saida: Corpo[] = [
    vidroLateral('vidroLateral', 'Vidro fixo lateral', '3', '3', '4', 'P - 6', 'A - 4', '8'),
    vidroFrente('vidroFundo', 'Vidro fixo de fundo', '12', 'P - 11', '4', 'L / 2 + 18', 'A - 4', '8',
      [['70', zBarra, '12'], ['L / 2 + 5', zBarra, '12']]),
    vidroFrente('vidroPorta', 'Porta de correr', 'L - wPorta', 'P - 38', '16', 'wPorta - 4', 'A - 26', '8',
      [[x1, Z_ROLDANA, '16'], [x2, Z_ROLDANA, '16'], [x1, zTrava, '10'], [x2, zTrava, '10'], ['L - 65', 'A * 0.5 - 100', '12'], ['L - 65', 'A * 0.5 + 100', '12']]),
    // Perfis U dos vidros fixos no piso e na parede; batente da porta.
    perfilX('uFundo', 'Perfil U de piso do fundo', secaoU('14', '15'), '14.2', 'P - 14', '0', `${fixoFim} - 14.2`),
    corpo('uLateral', 'Perfil U de piso lateral', 'perfil', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: secaoU('14', '15', -1) }, comprimento: 'P', arredondarArestas: '0.3' }, ['0', '0', '0'], PERFIL, PARA_FUNDO),
    perfilZ('uParede', 'Perfil U de parede', secaoU('14', '18'), '0', '0', '15.2', 'A - 15.2'),
    perfilZ('batente', 'Batente da porta na parede', secaoUDeitada('16', '22', -1), 'L', 'P - 42', '0', 'A'),
    bloquinho('borrachaDentro', 'Borracha do batente', 'L - 20', 'P - 40.3', '6', '16', '2.1', 'A - 8', BORRACHA, '0.3'),
    bloquinho('borrachaFora', 'Borracha do batente', 'L - 20', 'P - 29.8', '6', '16', '2.1', 'A - 8', BORRACHA, '0.3'),
    // Trilho: barra chata, apoios no vidro fixo, suportes de ponta e batentes de fim de curso.
    bloquinho('trilho', 'Trilho de 25 × 8 mm', '16', 'P - 24.5', `${Z_TRILHO} - 25`, 'L - 22', '8', '25', CR, '0.8'),
    bloquinho('suporteParede', 'Suporte do trilho na parede', 'L - 12', 'P - 25.4', `${Z_TRILHO} - 32`, '12', '10', '36', CR, '1.5'),
    bloquinho('suporteCanto', 'Suporte do trilho no vidro lateral', '11.1', 'P - 27', `${Z_TRILHO} - 28`, '14', '13', '31', CR, '1.5'),
    discoX('suporteCantoCapa', 'Arremate do suporte no vidro lateral', '0.2', 'P - 20.5', zBarra, '26', '2.7'),
    bloquinho('fimDeCursoE', 'Batente de fim de curso', '27', 'P - 27.4', `${Z_TRILHO} - 29`, '14', '14', '36', CR, '1.5'),
    bloquinho('fimDeCursoD', 'Batente de fim de curso', 'L - 34', 'P - 27.4', `${Z_TRILHO} - 29`, '14', '14', '36', CR, '1.5'),
    // Soleira, guia de piso e vedações.
    corpo('soleira', 'Soleira sob a porta', 'perfil', {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['18', '0'], ['18', '3'], ['14', '9'], ['4', '9'], ['0', '3']], raioCanto: '1.2' }, comprimento: `L - 22.2 - (${fixoFim} + 6)`,
    }, [`${fixoFim} + 6`, 'P - 43', '0'], PERFIL, AO_LONGO_X),
    perfilX('guia', 'Guia de piso da porta', [['0', '0'], ['17', '0'], ['17', '28'], ['13.2', '28'], ['13.2', '10'], ['3.8', '10'], ['3.8', '28'], ['0', '28']], `${fixoFim} - 30`, 'P - 42.5', '0', '34', CR),
    perfilZ('vedacaoPorta', 'Vedação entre os vidros', [['0', '0'], ['12', '0'], ['12', '1.2'], ['1.2', '1.2'], ['1.2', '8.4'], ['12', '8.4'], ['12', '9.6'], ['1.2', '9.6'], ['-2', '24'], ['-3.2', '24'], ['0', '9.6']], 'L - wPorta - 1.3', 'P - 38.8', '30', 'A - 120', VIDRO),
    ...puxadorDuplo('L - 65', 'P - 38', 'P - 30', 'A * 0.5', '260', '200', '19', '16'),
    ...roldanaAparente('1', x1),
    ...roldanaAparente('2', x2),
    ...presilhaDeCanto('1', '250'),
    ...presilhaDeCanto('2', 'A - 300'),
  ];
  for (const [k, x] of [['1', '70'], ['2', 'L / 2 + 5']] as const) {
    saida.push(
      disco(`apoio${k}`, 'Apoio do trilho no vidro fixo', x, 'P - 16.6', zBarra, '22', '5.5'),
      disco(`apoioCapa${k}`, 'Arremate do apoio', x, 'P - 2.9', zBarra, '26', '2.7'),
      disco(`apoioParafuso${k}`, 'Parafuso do apoio', x, 'P - 26', zBarra, '9', '18', CR, '0.8'),
    );
  }
  return saida;
}

// ───────────────────────── box reto com trilho em caixa (fam_box_reto) ─────────────────────────

/** Centros (y) do canal do vidro fixo e do canal da porta no trilho de profundidade P. */
const CF = '(P * 0.25 + 0.5)';
const CP = '(P * 0.75 - 0.5)';

/** Box reto do kit de alumínio: trilho superior em caixa com as roldanas por dentro, trilho inferior de dois canais e batentes. */
export function corposBoxReto(): Corpo[] {
  const m = '(P / 2)';
  const fixoFim = 'L / 2 + 12';
  const portaIni = 'L / 2 - 25';
  const yF = `${CP} - ev / 2`;
  const yT = `${CP} + ev / 2`;
  const x1 = `${portaIni} + 90`;
  const x2 = 'L - 95';
  const px = 'L - 62';
  const pz = 'A * 0.5 + 150';
  const saida: Corpo[] = [
    vidroFrente('vidroFixo', 'Vidro fixo', '4', `${CF} - ev / 2`, '9', `${fixoFim} - 4`, 'A - 15', 'ev'),
    vidroFrente('vidroPorta', 'Porta de correr', portaIni, yF, '11', `L - 6 - (${portaIni})`, 'A - 59', 'ev',
      [[x1, 'A - 70', '12'], [x2, 'A - 70', '12'], [px, `${pz} - 130`, '12'], [px, `${pz} + 130`, '12']]),
    perfilX('trilhoTopo', 'Trilho superior', [
      ['0', '-42'], ['2', '-42'], ['2', '-2'], [`${m} - 1`, '-2'], [`${m} - 1`, '-42'], [`${m} + 3`, '-42'], [`${m} + 3`, '-39.5'], [`${m} + 1`, '-39.5'],
      [`${m} + 1`, '-2'], ['P - 2', '-2'], ['P - 2', '-39.5'], ['P - 4', '-39.5'], ['P - 4', '-42'], ['P', '-42'], ['P', '0'], ['0', '0'],
    ], '0', '0', 'A', 'L'),
    perfilX('trilhoPiso', 'Trilho inferior de dois canais', [
      ['0', '0'], ['P', '0'], ['P', '17'], ['P - 1', '18'], [`${CP} + ev / 2 + 1.5`, '20'], [`${CP} + ev / 2 + 1.5`, '9'], [`${CP} - ev / 2 - 1.5`, '9'], [`${CP} - ev / 2 - 1.5`, '20'],
      [`${CF} + ev / 2 + 1`, '20'], [`${CF} + ev / 2 + 1`, '7'], [`${CF} - ev / 2 - 1`, '7'], [`${CF} - ev / 2 - 1`, '20'], ['1', '18'], ['0', '17'],
    ], '0', '0', '0', 'L'),
    perfilZ('uParede', 'Perfil U de parede do vidro fixo', secaoUDeitada('ev + 5.4', '20'), '0', `${CF} - ev / 2 - 2.7`, '20.2', 'A - 62.4'),
    perfilZ('batente', 'Batente da porta na parede', secaoUDeitada('ev + 7', '24', -1), 'L', `${CP} - ev / 2 - 3.5`, '20.2', 'A - 62.4'),
    bloquinho('borrachaDentro', 'Escova do batente', 'L - 22', `${yF} - 1.9`, '21', '16', '1.8', 'A - 65', BORRACHA, '0.3'),
    bloquinho('borrachaFora', 'Escova do batente', 'L - 22', `${yT} + 0.1`, '21', '16', '1.8', 'A - 65', BORRACHA, '0.3'),
    bloquinho('capaPorta', 'Perfil de borda da porta', `${portaIni} - 3`, `${yF} - 2`, '22', '16', 'ev + 4', 'A - 72', PERFIL, '1'),
    ...puxadorDuplo(px, yF, yT, pz, '300', '260', '26', '14'),
  ];
  // Roldana: garfo que abraça o vidro, haste pela fenda do trilho, roda por dentro e parafuso passante com capa.
  for (const [k, x] of [['1', x1], ['2', x2]] as const) {
    const e = 'ev / 2';
    saida.push(
      perfilX(`garfo${k}`, 'Suporte da roldana', [
        [`-(${e}) - 3`, '-88'], [`-(${e}) - 0.1`, '-88'], [`-(${e}) - 0.1`, '-47.5'], [`${e} + 0.1`, '-47.5'], [`${e} + 0.1`, '-88'], [`${e} + 3`, '-88'],
        [`${e} + 3`, '-44'], ['2.5', '-44'], ['2.5', '-16'], ['-2.5', '-16'], ['-2.5', '-44'], [`-(${e}) - 3`, '-44'],
      ], `${x} - 22`, CP, 'A', '44', CR),
      disco(`roda${k}`, 'Roda da roldana', x, `${CP} - 6.5`, 'A - 27', '24', '13', BORRACHA),
      disco(`parafusoCapa${k}`, 'Capa do parafuso', x, `${yT} + 3.1`, 'A - 70', '22', '5', CR, '1.6'),
      disco(`parafusoPorca${k}`, 'Capa do parafuso', x, `${yF} - 6.1`, 'A - 70', '22', '3'),
    );
  }
  return saida;
}

// ───────────────────────── box de canto com porta de abrir (fam_box_canto) ─────────────────────────

/** Box de canto: porta de abrir com dobradiças vidro e parede, fixo na frente, lateral fixa e barra de travamento em L no topo. */
export function corposBoxAbrir(): Corpo[] {
  const xL = 'L - 20';
  const fixo = 'L / 2 + 3.4';
  const saida: Corpo[] = [
    vidroFrente('vidroPorta', 'Porta de abrir', '15', '10', '12', 'L / 2 - 18.4', 'A - 38', 'ev',
      [['L / 2 - 55', 'A * 0.5 + 20', '12'], ['L / 2 - 55', 'A * 0.5 + 280', '12']]),
    vidroFrente('vidroFrente', 'Vidro fixo frontal', fixo, '10', '4', `${xL} - 1 - (${fixo})`, 'A - 12', 'ev'),
    vidroLateral('vidroLateral', 'Vidro fixo lateral', xL, '10', '4', 'P - 14', 'A - 12', 'ev'),
    perfilX('uFrente', 'Perfil U de piso da frente', secaoU('ev + 6', '15'), fixo, '7', '0', `${xL} - 3.2 - (${fixo})`),
    corpo('uLateral', 'Perfil U de piso lateral', 'perfil', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: secaoU('ev + 6', '15', -1) }, comprimento: 'P - 7', arredondarArestas: '0.3' }, [`${xL} - 3`, '7', '0'], PERFIL, PARA_FUNDO),
    perfilZ('uParede', 'Perfil U de parede', secaoU('ev + 6', '18', -1), `${xL} - 3`, 'P', '15.2', 'A - 35.4'),
    corpo('soleira', 'Soleira sob a porta', 'perfil', {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['ev + 12', '0'], ['ev + 12', '2'], ['ev + 8', '7'], ['4', '7'], ['0', '2']], raioCanto: '1' }, comprimento: `${fixo} - 0.4`,
    }, ['0', '4', '0'], PERFIL, AO_LONGO_X),
    bloquinho('pingadeira', 'Vedação inferior da porta', '16', '9.2', '7.6', 'L / 2 - 20.4', 'ev + 1.6', '10', VIDRO, '0.6'),
    corpo('barraTopo', 'Barra de travamento do topo', 'perfil', {
      tipo: 'extrusao',
      perfil: { tipo: 'poligono', pontos: [['10', '-10'], ['10', 'P - 10 - ev / 2'], ['-10', 'P - 10 - ev / 2'], ['-10', '10'], [`-(${xL} + ev / 2)`, '10'], [`-(${xL} + ev / 2)`, '-10']], raioCanto: '1.2' },
      comprimento: '20', arredondarArestas: '1',
    }, [`${xL} + ev / 2`, '10 + ev / 2', 'A - 20'], PERFIL),
    // Ímãs da porta e do fixo, e aba que fecha a fresta junto à parede.
    bloquinho('imaPorta', 'Vedação magnética da porta', 'L / 2 - 3.2', '9', '14', '3', 'ev + 2', 'A - 42', PVC, '0.6'),
    bloquinho('imaFixo', 'Vedação magnética do fixo', 'L / 2 + 0.2', '9', '14', '3', 'ev + 2', 'A - 36', PVC, '0.6'),
    bloquinho('abaParede', 'Vedação junto à parede', '1', '9 + ev / 2', '14', '15.5', '2', 'A - 42', VIDRO, '0.5'),
    ...puxadorDuplo('L / 2 - 55', '10', '10 + ev', 'A * 0.5 + 150', '320', '260', '34', '20'),
  ];
  // Dobradiças de 90 × 55 mm: chapa na parede, corpo com o eixo e duas chapas que apertam o vidro.
  for (const [k, z] of [['1', '230'], ['2', 'A - 330']] as const) {
    const yM = '10 + ev / 2';
    saida.push(
      bloquinho(`dobParede${k}`, 'Dobradiça: chapa da parede', '0', `${yM} - 27`, z, '5', '54', '90', CR, '1.2'),
      bloquinho(`dobCorpo${k}`, 'Dobradiça: corpo', '5.1', `${yM} - 11`, `${z} + 17`, '15', '22', '56', CR, '1.5'),
      bloquinho(`dobFora${k}`, 'Dobradiça: chapa do vidro', '14', '4.9', z, '50', '5', '90', CR, '1.5'),
      bloquinho(`dobDentro${k}`, 'Dobradiça: chapa do vidro', '14', '10.1 + ev', z, '50', '5', '90', CR, '1.5'),
    );
    for (const [j, dz] of [['a', '22'], ['b', '68']] as const) {
      saida.push(
        disco(`dobParafusoF${k}${j}`, 'Parafuso da dobradiça', '46', '3.7', `${z} + ${dz}`, '11', '1.8', 'comp_aluminio', '0.5'),
        discoX(`dobParafusoP${k}${j}`, 'Parafuso da parede', '4.6', `${yM} + 19`, `${z} + ${dz}`, '8', '1.4', 'comp_aluminio'),
      );
    }
  }
  // Presilhas vidro com vidro no canto da frente com a lateral.
  for (const [k, z] of [['1', '250'], ['2', 'A - 310']] as const) {
    const placa = (id: string, pontos: Ponto2[]): Corpo => corpo(id, 'Presilha de canto do vidro', 'conexao', {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: '45', arredondarArestas: '0.6',
    }, [xL, '10', z], CR);
    saida.push(
      placa(`presilhaFora${k}`, [['-34', '-3.1'], ['ev + 3.1', '-3.1'], ['ev + 3.1', '45'], ['ev + 0.1', '45'], ['ev + 0.1', '-0.1'], ['-34', '-0.1']]),
      placa(`presilhaDentro${k}`, [['-34', 'ev + 0.1'], ['-0.1', 'ev + 0.1'], ['-0.1', '45'], ['-3.1', '45'], ['-3.1', 'ev + 3.1'], ['-34', 'ev + 3.1']]),
    );
  }
  return saida;
}

// ───────────────────────── símbolos de planta ─────────────────────────

const chapaPlanta = (x0: string, y0: string, x1: string, y1: string): Primitivo2D => ({ tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true });
const planta = (primitivos: Primitivo2D[]): Simbolo2D => ({ id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos });

/** Seta de sentido da porta de correr, de `x0` para `x1` (menor). */
function seta(x0: string, x1: string, y: string, aba: string): Primitivo2D[] {
  return [
    { tipo: 'linha', de: [x0, y], ate: [x1, y] },
    { tipo: 'linha', de: [x1, y], ate: [`${x1} + 40`, `${y} + ${aba}`] },
    { tipo: 'linha', de: [x1, y], ate: [`${x1} + 40`, `${y} - ${aba}`] },
  ];
}

export const simboloBoxCorrer = (): Simbolo2D => planta([
  chapaPlanta('3', '3', '11', 'P - 3'),
  chapaPlanta('12', 'P - 11', 'L / 2 + 30', 'P - 3'),
  chapaPlanta('L - wPorta', 'P - 38', 'L - 4', 'P - 30'),
  chapaPlanta('L - 22', 'P - 42', 'L', 'P - 26'),
  ...seta('L * 0.85', 'L * 0.6', 'P - 53', '8'),
]);

export const simboloBoxReto = (): Simbolo2D => planta([
  chapaPlanta('0', '0', 'L', 'P'),
  chapaPlanta('4', `${CF} - ev / 2`, 'L / 2 + 12', `${CF} + ev / 2`),
  chapaPlanta('L / 2 - 25', `${CP} - ev / 2`, 'L - 6', `${CP} + ev / 2`),
]);

export const simboloBoxAbrir = (): Simbolo2D => planta([
  chapaPlanta('15', '10', 'L / 2 - 3.4', '10 + ev'),
  chapaPlanta('L / 2 + 3.4', '10', 'L - 21', '10 + ev'),
  chapaPlanta('L - 20', '10', 'L - 20 + ev', 'P - 4'),
  { tipo: 'linha', de: ['8', '10 + ev'], ate: ['8', 'L / 2 + 6'], tracejado: true },
  { tipo: 'arco', centro: ['8', '10 + ev'], raio: 'L / 2 - 12', deGraus: '0', ateGraus: '90', tracejado: true },
]);
