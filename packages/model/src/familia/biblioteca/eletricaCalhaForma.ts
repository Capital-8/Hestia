import type { Corpo, FormaCorpo, PapelCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';

/*
 * Forma das eletrocalhas e dos leitos de cabos: U aberto em cima (calha) e escada (leito), com a MESMA convenção de eixos em
 * todas as peças para que o aberto fique para cima na ferramenta Tubo.
 *
 * Convenção (a pose do traçado é fixa: `orientarSegmento` põe o eixo Z local do trecho na direção do trecho, com giro 0, e a
 * ferramenta de conexões escolhe a pose das peças):
 *  - RETA: cresce em +Z. Com a pose de trecho horizontal (`inclinacao = [π/2, 0]`) o eixo X local aponta para BAIXO e o Y local
 *    é horizontal. Por isso a largura P vai no Y, a altura A no X e a abertura em −X (para cima no mundo).
 *  - CURVAS e TÊS: ficam no plano XZ local (a curva sai da origem para −Z e entra em +X; o ramal do tê sai para +X) e a abertura
 *    é +Y local, a normal do plano. A ferramenta de conexões escolhe, entre as poses possíveis da peça, a que deixa o +Y para
 *    cima (ver `posicionarConexao`).
 * Medidas em mm; P = largura, A = altura, e = espessura da chapa.
 */

type Pt = [string, string];

/** Largura da aba de reforço dobrada para dentro no topo da parede (mm): lê como borda e dá espessura visível em planta. */
const ABA = 'min(10, P / 6)';

/** Contorno do U com aba, em (w, h): w = largura (−P/2..P/2), h = altura (−A/2 fundo .. +A/2 aberto). Anti-horário. */
function contornoU(): Pt[] {
  return [
    ['-P / 2', '-A / 2'],
    ['P / 2', '-A / 2'],
    ['P / 2', 'A / 2'],
    [`P / 2 - ${ABA}`, 'A / 2'],
    [`P / 2 - ${ABA}`, 'A / 2 - e'],
    ['P / 2 - e', 'A / 2 - e'],
    ['P / 2 - e', '-A / 2 + e'],
    ['-P / 2 + e', '-A / 2 + e'],
    ['-P / 2 + e', 'A / 2 - e'],
    [`-P / 2 + ${ABA}`, 'A / 2 - e'],
    [`-P / 2 + ${ABA}`, 'A / 2'],
    ['-P / 2', 'A / 2'],
  ];
}

/** Contorno do trilho em C do leito (aberto para dentro), em (w, h). `lado` = −1 (esquerdo, w < 0) ou +1 (direito, w > 0). */
function contornoTrilho(lado: -1 | 1): Pt[] {
  const ext = lado === 1 ? 'P / 2' : '-P / 2';
  const alma = lado === 1 ? 'P / 2 - e' : '-P / 2 + e';
  const aba = lado === 1 ? `P / 2 - ${ABA}` : `-P / 2 + ${ABA}`;
  const pts: Pt[] = [
    [ext, '-A / 2'],
    [aba, '-A / 2'],
    [aba, '-A / 2 + e'],
    [alma, '-A / 2 + e'],
    [alma, 'A / 2 - e'],
    [aba, 'A / 2 - e'],
    [aba, 'A / 2'],
    [ext, 'A / 2'],
  ];
  // O perfil poligonal é orientado pelo motor (anti-horário), então o espelhamento em w não precisa inverter a ordem.
  return pts;
}

const comRetaMapa = (pts: Pt[]): Perfil => ({ tipo: 'poligono', pontos: pts.map(([w, h]): Pt => [`-(${h})`, `(${w})`]) });
const comArcoMapa = (pts: Pt[]): Perfil => ({ tipo: 'poligono', pontos: pts.map(([w, h]): Pt => [`(Rc + ${w})`, `(${h})`]) });

/** U com aba para a RETA (extrusão ao longo de +Z; aberto em −X local). */
export function perfilUReta(): Perfil {
  return comRetaMapa(contornoU());
}

/** Trilho em C do leito para a RETA (mesma convenção de `perfilUReta`). */
export function perfilTrilhoReta(lado: -1 | 1): Perfil {
  return comRetaMapa(contornoTrilho(lado));
}

interface Espec {
  id: string;
  nome: string;
  papel: PapelCorpo;
  forma: FormaCorpo;
  origem: Ponto3;
  rotacao?: Ponto3;
  extra?: Partial<Corpo>;
}

function corpoDe(e: Espec, material: string): Corpo {
  return { id: e.id, nome: e.nome, papel: e.papel, forma: e.forma, quadro: { origem: e.origem, ...(e.rotacao === undefined ? {} : { rotacao: e.rotacao }) }, material, ...e.extra };
}

/**
 * Corpo de REVOLUÇÃO do perfil (u = Rc + w, v = h) em torno do eixo paralelo a Y que passa pelo centro do arco (Rc, 0, 0).
 * A rotação ['90','0','180'] leva o eixo X do corpo para −X, o Y para +Z e o Z (eixo da revolução) para +Y: em θ = 0 o perfil
 * está no ponto A (origem, saindo para +Z) e a revolução anti-horária o leva a θ = `graus`. Mesma regra de quadro em 90° e em
 * 45°, sem o quadro móvel da varredura (que muda de referencial entre 90° e 45°).
 */
function revolucaoDoArco(id: string, nome: string, perfil: Perfil, graus: number, segmentos: number): Espec {
  return {
    id,
    nome,
    papel: 'conexao',
    forma: { tipo: 'revolucao', perfil, angulo: String(graus), segmentos: String(segmentos) },
    origem: ['Rc', '0', '0'],
    rotacao: ['90', '0', '180'],
  };
}

/** Curva de calha (U com aba) de `graus` (90 ou 45): uma revolução. */
export function corposCurvaCalha(material: string, graus: 90 | 45): Corpo[] {
  return [corpoDe(revolucaoDoArco('curva', graus === 90 ? 'Curva 90°' : 'Curva 45°', comArcoMapa(contornoU()), graus, graus === 90 ? 12 : 6), material)];
}

/** Retângulo em planta (X, Z) extrudado em Y, de y0 a y0 + esp: o corpo gira de 90° em X (eixo de extrusão vira −Y) e parte do topo. */
function chapaEmPlanta(id: string, nome: string, papel: PapelCorpo, pontos: Pt[], yTopo: string, espessura: string): Espec {
  return {
    id,
    nome,
    papel,
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: espessura },
    origem: ['0', yTopo, '0'],
    rotacao: ['90', '0', '0'],
  };
}

/** Parede em L do canto (principal ao longo de Z, ramal para +X), de espessura `t`; `s` = −1 (lado −Z) ou +1 (lado +Z). */
function paredeL(s: -1 | 1, t: string, fim: string): Pt[] {
  const z = (v: string): string => (s === 1 ? `-(${v})` : v);
  const pts: Pt[] = [
    [`P / 2 - ${t}`, z(`-(${fim})`)],
    ['P / 2', z(`-(${fim})`)],
    ['P / 2', z('-P / 2')],
    [fim, z('-P / 2')],
    [fim, z(`-P / 2 + ${t}`)],
    [`P / 2 - ${t}`, z(`-P / 2 + ${t}`)],
  ];
  return pts;
}

/** Faixa reta da parede esquerda (x de −P/2 a −P/2 + t, z de −Ce a +Ce). */
function paredeEsq(t: string): Pt[] {
  return [['-P / 2', '-Ce'], [`-P / 2 + ${t}`, '-Ce'], [`-P / 2 + ${t}`, 'Ce'], ['-P / 2', 'Ce']];
}

/** Piso em T (principal ao longo de Z de −Ce a +Ce, ramal para +X até Ce). */
function pisoTe(): Pt[] {
  return [['-P / 2', '-Ce'], ['P / 2', '-Ce'], ['P / 2', '-P / 2'], ['Ce', '-P / 2'], ['Ce', 'P / 2'], ['P / 2', 'P / 2'], ['P / 2', 'Ce'], ['-P / 2', 'Ce']];
}

/**
 * Tê de calha (U com aba): piso em T, parede esquerda inteira e duas paredes em L (o lado do ramal fica ABERTO, sem parede
 * atravessando a boca do ramal), com a aba de reforço em cada parede. Todas as chapas são extrusões em planta.
 */
export function corposTeCalha(material: string): Corpo[] {
  const topo = 'A / 2';
  const specs: Espec[] = [
    chapaEmPlanta('piso', 'Fundo', 'conexao', pisoTe(), '-A / 2 + e', 'e'),
    chapaEmPlanta('paredeEsq', 'Parede esquerda', 'conexao', paredeEsq('e'), topo, 'A - e'),
    chapaEmPlanta('paredeL1', 'Parede do ramal (−Z)', 'conexao', paredeL(-1, 'e', 'Ce'), topo, 'A - e'),
    chapaEmPlanta('paredeL2', 'Parede do ramal (+Z)', 'conexao', paredeL(1, 'e', 'Ce'), topo, 'A - e'),
    chapaEmPlanta('abaEsq', 'Aba esquerda', 'conexao', paredeEsq(ABA), topo, 'e'),
    chapaEmPlanta('abaL1', 'Aba do ramal (−Z)', 'conexao', paredeL(-1, ABA, 'Ce'), topo, 'e'),
    chapaEmPlanta('abaL2', 'Aba do ramal (+Z)', 'conexao', paredeL(1, ABA, 'Ce'), topo, 'e'),
  ];
  return specs.map((e) => corpoDe(e, material));
}

/** Piso em cruz (principal ao longo de Z e travessa ao longo de X, de −Ce a +Ce). */
function pisoCruz(): Pt[] {
  return [['-P / 2', '-Ce'], ['P / 2', '-Ce'], ['P / 2', '-P / 2'], ['Ce', '-P / 2'], ['Ce', 'P / 2'], ['P / 2', 'P / 2'], ['P / 2', 'Ce'], ['-P / 2', 'Ce'], ['-P / 2', 'P / 2'], ['-Ce', 'P / 2'], ['-Ce', '-P / 2'], ['-P / 2', '-P / 2']];
}

/** Parede em L de um canto da cruz: `sx` e `sz` (±1) escolhem o quadrante. */
function paredeCanto(sx: -1 | 1, sz: -1 | 1, t: string): Pt[] {
  const x = (v: string): string => (sx === 1 ? v : `-(${v})`);
  const z = (v: string): string => (sz === 1 ? v : `-(${v})`);
  const pts: Pt[] = [
    [x(`P / 2 - ${t}`), z('Ce')],
    [x('P / 2'), z('Ce')],
    [x('P / 2'), z('P / 2')],
    [x('Ce'), z('P / 2')],
    [x('Ce'), z(`P / 2 - ${t}`)],
    [x(`P / 2 - ${t}`), z(`P / 2 - ${t}`)],
  ];
  return pts;
}

/** Cruzamento de calha (U com aba): piso em cruz e quatro paredes em L nos cantos (quatro bocas abertas), com a aba. */
export function corposCruzCalha(material: string): Corpo[] {
  const topo = 'A / 2';
  const specs: Espec[] = [chapaEmPlanta('piso', 'Fundo', 'conexao', pisoCruz(), '-A / 2 + e', 'e')];
  const cantos: Array<[-1 | 1, -1 | 1]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  cantos.forEach(([sx, sz], k) => {
    specs.push(chapaEmPlanta(`parede${k + 1}`, `Parede do canto ${k + 1}`, 'conexao', paredeCanto(sx, sz, 'e'), topo, 'A - e'));
    specs.push(chapaEmPlanta(`aba${k + 1}`, `Aba do canto ${k + 1}`, 'conexao', paredeCanto(sx, sz, ABA), topo, 'e'));
  });
  return specs.map((e) => corpoDe(e, material));
}

/** Largura (mm) de uma travessa do leito ao longo do trecho: legível e proporcional à chapa. */
export const LARGURA_TRAVESSA = 'max(2 * e, 12)';
/** Altura (mm) da travessa do leito: um quinto da altura da lateral. */
export const ALTURA_TRAVESSA = 'A / 5';

/** Trilho em C de revolução do leito (arco de `graus`). */
export function trilhoCurvoLeito(id: string, nome: string, lado: -1 | 1, material: string, graus: 90 | 45): Corpo {
  return corpoDe(revolucaoDoArco(id, nome, comArcoMapa(contornoTrilho(lado)), graus, graus === 90 ? 12 : 6), material);
}

/**
 * Travessas radiais do leito em curva: `n` barras entre as faces internas dos trilhos, uma no meio de cada fatia de
 * `graus / n`. O corpo é a extrusão da barra com o eixo Z ao longo do raio (de dentro para fora) e girada em Y.
 */
export function travessasCurvasLeito(material: string, graus: 90 | 45, n: number): Corpo {
  const passo = graus / n;
  const rInterno = 'Rc - (P / 2 - e)';
  const ang = `(i - 0.5) * ${passo}`;
  return corpoDe(
    {
      id: 'travessa',
      nome: 'Travessa do leito',
      papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: LARGURA_TRAVESSA, altura: ALTURA_TRAVESSA }, comprimento: 'P - 2 * e' },
      origem: [`Rc - (${rInterno}) * cos(${ang})`, '-A / 2 + A / 10', `(${rInterno}) * sin(${ang})`],
      rotacao: ['0', `${ang} - 90`, '0'],
      extra: { repetir: String(n) },
    },
    material,
  );
}

/** Retângulo (largura em X, altura em Y) do trilho: perfil da barra da travessa. */
const barra = (): Perfil => ({ tipo: 'retangulo', largura: LARGURA_TRAVESSA, altura: ALTURA_TRAVESSA });

/**
 * Tê de leito de cabos: trilhos em C (principal inteiro à esquerda; à direita, dois trechos que deixam a boca do ramal
 * aberta; dois trilhos no ramal) e travessas regulares, uma a cada ~400 mm no principal e no ramal.
 */
export function corposTeLeito(material: string): Corpo[] {
  const C = (id: string, nome: string, lado: -1 | 1, comp: string, origem: Ponto3, rotacao?: Ponto3): Espec => ({
    id,
    nome,
    papel: 'conexao',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contornoTrilho(lado) }, comprimento: comp },
    origem,
    ...(rotacao === undefined ? {} : { rotacao }),
  });
  const specs: Espec[] = [
    C('trilhoEsqP', 'Trilho esquerdo do principal', -1, '2 * Ce', ['0', '0', '-Ce']),
    C('trilhoDirP1', 'Trilho direito do principal (−Z)', 1, 'Ce - P / 2', ['0', '0', '-Ce']),
    C('trilhoDirP2', 'Trilho direito do principal (+Z)', 1, 'Ce - P / 2', ['0', '0', 'P / 2']),
    // Ramal: o eixo Z do corpo vai para +X (Ry 90°) e o X do corpo para −Z, então o trilho de z = −P/2 usa o lado +1.
    C('trilhoR1', 'Trilho do ramal (−Z)', 1, 'Ce - P / 2 + e', ['P / 2 - e', '0', '0'], ['0', '90', '0']),
    C('trilhoR2', 'Trilho do ramal (+Z)', -1, 'Ce - P / 2 + e', ['P / 2 - e', '0', '0'], ['0', '90', '0']),
    {
      id: 'travessaP',
      nome: 'Travessa do principal',
      papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: barra(), comprimento: 'P - 2 * e' },
      origem: ['-P / 2 + e', '-A / 2 + A / 10', '-Ce + (i - 0.5) * 2 * Ce / nP'],
      rotacao: ['0', '90', '0'],
      extra: { repetir: 'nP' },
    },
    {
      id: 'travessaR',
      nome: 'Travessa do ramal',
      papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: barra(), comprimento: 'P - 2 * e' },
      origem: ['P / 2 + (i - 0.5) * (Ce - P / 2) / nR', '-A / 2 + A / 10', '-P / 2 + e'],
      extra: { repetir: 'nR' },
    },
  ];
  return specs.map((e) => corpoDe(e, material));
}

/*
 * Curvas VERTICAIS (subida e descida): mesma pose e mesmas bocas da curva de planta (plano XZ local), mas a seção fica em pé: a
 * altura A é RADIAL (o fundo acompanha o arco) e a largura P fica na normal do plano, então as abas continuam nas mesmas
 * laterais do trecho reto. Na INTERNA o aberto olha para o centro do arco; na EXTERNA, para fora.
 */

export type SentidoVertical = 'interna' | 'externa';

const comArcoVertical = (pts: Pt[], sentido: SentidoVertical): Perfil => ({ tipo: 'poligono', pontos: pts.map(([w, h]): Pt => [sentido === 'interna' ? `Rc - (${h})` : `Rc + (${h})`, `(${w})`]) });

/** Curva vertical de calha (U com aba) de `graus`. */
export function corposCurvaVerticalCalha(material: string, graus: 90 | 45, sentido: SentidoVertical): Corpo[] {
  return [corpoDe(revolucaoDoArco('curva', graus === 90 ? 'Curva vertical 90°' : 'Curva vertical 45°', comArcoVertical(contornoU(), sentido), graus, graus === 90 ? 12 : 6), material)];
}

/** Curva vertical de leito: dois trilhos em C e travessas no lado do fundo (o oposto ao aberto). */
export function corposCurvaVerticalLeito(material: string, graus: 90 | 45, sentido: SentidoVertical, n: number): Corpo[] {
  const trilho = (id: string, nome: string, lado: -1 | 1): Corpo => corpoDe(revolucaoDoArco(id, nome, comArcoVertical(contornoTrilho(lado), sentido), graus, graus === 90 ? 12 : 6), material);
  const raio = sentido === 'interna' ? 'Rc + (A / 2 - A / 10)' : 'Rc - (A / 2 - A / 10)';
  const ang = `(i - 0.5) * ${graus / n}`;
  const travessa = corpoDe(
    {
      id: 'travessa',
      nome: 'Travessa do leito',
      papel: 'corpo',
      // X do corpo na tangente, Y na largura (normal do plano), Z (extrusão) no raio.
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: LARGURA_TRAVESSA, altura: 'P - 2 * e' }, comprimento: ALTURA_TRAVESSA },
      origem: [`Rc - (${raio} - (${ALTURA_TRAVESSA}) / 2) * cos(${ang})`, '0', `(${raio} - (${ALTURA_TRAVESSA}) / 2) * sin(${ang})`],
      rotacao: ['0', `${ang} - 90`, '0'],
      extra: { repetir: String(n) },
    },
    material,
  );
  return [trilho('trilhoEsq', 'Trilho lateral esquerdo', -1), trilho('trilhoDir', 'Trilho lateral direito', 1), travessa];
}
