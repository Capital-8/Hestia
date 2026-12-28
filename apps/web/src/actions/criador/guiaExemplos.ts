/**
 * Um exemplo curto de cada forma, para o guia da IA. O teste `guia.test.ts` executa TODOS pela ação `criador.corpo`:
 * exemplo que não monta não entra no guia. São amostras do formato, não receitas de peça.
 */

export interface ExemploForma {
  nome: string;
  /** Campos de `criador.corpo` além de `familiaId`, `id` e `material`. */
  chamada: Record<string, unknown>;
}

const lugar = [0, 0, 0];

export const EXEMPLOS_FORMA: readonly ExemploForma[] = [
  { nome: 'caixa', chamada: { forma: { tipo: 'caixa', tamanho: [600, 400, 30], raio: 40, boleado: 6 }, posicao: lugar } },
  { nome: 'macia (cantos redondos, topo cheio)', chamada: { forma: { tipo: 'macia', tamanho: [300, 400, 200], raio: 45, abaulamento: 15 }, posicao: lugar } },
  { nome: 'cilindro (eixo x, y ou z)', chamada: { forma: { tipo: 'cilindro', diametro: 80, altura: 200, eixo: 'x' }, posicao: lugar } },
  { nome: 'torneado, pontos [raio, altura no eixo]; anel (pneu, aro): repita o 1º ponto no fim', chamada: { forma: { tipo: 'torneado', eixo: 'z', pontos: [[60, 0], [90, 100], [40, 220]], suave: true }, posicao: lugar } },
  { nome: 'contorno extrudado; 1 no ponto = quina', chamada: { forma: { tipo: 'contorno', eixo: 'x', pontos: [[0, 0, 1], [300, 0, 1], [260, 120], [120, 200], [0, 160]], comprimento: 400, suave: true } } },
  {
    nome: 'contorno com furos',
    chamada: {
      forma: { tipo: 'contorno', eixo: 'y', pontos: [[-200, -150], [200, -150], [200, 150], [-200, 150]], comprimento: 18, boleado: 3, furos: [{ tipo: 'circulo', centro: [-90, 0], diametro: 100 }, { tipo: 'retangulo', centro: [90, 0], largura: 120, altura: 80, raio: 20 }] },
    },
  },
  { nome: 'barra ou tubo curvo', chamada: { forma: { tipo: 'barra', pontos: [[0, 0, 0], [0, 0, 300], [200, 0, 400]], diametro: 30, suave: true } } },
  { nome: 'barra fechada (friso, filete, aro); "vazio": true vira sulco', chamada: { forma: { tipo: 'barra', fechado: true, pontos: [[0, 0, 0], [300, 0, 0], [300, 0, 200], [0, 0, 200]], raios: [30, 30, 30, 30], diametro: 12 } } },
  {
    nome: 'secoes (perfis diferentes ligados ao longo do eixo; arredonda as pontas)',
    chamada: {
      forma: {
        tipo: 'secoes', eixo: 'z', arredondarFim: 20,
        secoes: [
          { perfil: { tipo: 'circulo', diametro: 120 }, posicao: 0 },
          { perfil: { tipo: 'retangulo', largura: 300, altura: 200, raio: 60 }, posicao: 150 },
          { perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [[-120, -60], [120, -60], [90, 60], [-90, 60]] } }, posicao: 260 },
        ],
      },
      posicao: lugar,
    },
  },
  {
    nome: 'grelha (padrao rasgos, aletas, furos ou furosAlongados)',
    chamada: { forma: { tipo: 'grelha', eixo: 'y', contorno: { tipo: 'retangulo', largura: 400, altura: 200, raio: 60 }, espessura: 15, margem: 20, padrao: 'rasgos', passo: 25, abertura: 14 }, posicao: lugar },
  },
  { nome: 'extrusao com perfil pronto (anel, retanguloOco, perfilI/U/L/T, contorno)', chamada: { forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 80, altura: 40, espessura: 3, raioCanto: 6 }, comprimento: 500 }, rotacao: [0, 90, 0], posicao: lugar } },
  { nome: 'barra com perfil pronto', chamada: { forma: { tipo: 'barra', pontos: [[0, 0, 0], [400, 0, 0]], secao: { tipo: 'perfilL', abaA: 40, abaB: 40, esp: 4 } } } },
  { nome: 'casca (grade linhas x colunas de [x,y,z])', chamada: { forma: { tipo: 'casca', grade: [[[0, 0, 0], [150, -30, 0], [300, 0, 0]], [[0, 200, 80], [150, 170, 80], [300, 200, 80]]], espessura: 10 } } },
  { nome: 'poligonos (faces anti-horárias vistas de fora)', chamada: { forma: { tipo: 'poligonos', vertices: [[0, 0, 0], [100, 0, 0], [0, 100, 0], [0, 0, 100]], faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] } } },
];
