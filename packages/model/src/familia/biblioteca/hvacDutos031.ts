import type { Familia } from '../tipos.ts';
import { comprimento } from './novosApoio.ts';
import { corpoHvac, familiaHvac, ligacaoAr, ligacaoArRedonda, parametroEspessura, retanguloPlanta } from './hvacApoio.ts';
import { FAMILIA_DUTO_CURVA_RETANGULAR } from './hvacDutos.ts';

/*
 * Conexões de duto retangular (ficha 031): tê e redução, no padrão dos dutos de ar vizinhos (seção L × A, eixo dos trechos
 * em +Y, ligações retangulares de insuflamento). Medidas típicas de mercado (conferir), editáveis nos parâmetros.
 */

const IFC_CONEXAO = 'IFCDUCTFITTING' as const;

/** Tê de duto retangular: principal em Y (pontas A e B) e ramal em +X (ponta C). */
export const FAMILIA_DUTO_TE_RETANGULAR: Familia = familiaHvac({
  id: 'fam_duto_te_retangular',
  nome: 'Tê de duto retangular',
  categoria: 'duto',
  descricao: 'Tê de duto de ar retangular: principal ao longo de Y (pontas A e B) com comprimento P e ramal em +X (ponta C) de comprimento P / 2. Seção L × A, espessura e. CONFERIR: comprimento do ramal por fabricante.',
  parametros: [comprimento('L', 'Largura', 300, 100, 2000, 10), comprimento('A', 'Altura', 200, 50, 1500, 10), comprimento('P', 'Comprimento do principal', 600, 100, 3000, 10), parametroEspessura(1)],
  corpos: [
    corpoHvac('principal', 'Principal', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' }, comprimento: 'P' }, { origem: ['0', '-P / 2', '0'], rotacao: ['-90', '0', '0'] }),
    corpoHvac('ramal', 'Ramal', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'A', altura: 'L', espessura: 'e' }, comprimento: 'P / 2' }, { origem: ['0', '0', '0'], rotacao: ['0', '90', '0'] }),
  ],
  ligacoes: [
    ligacaoAr('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['0', '-P / 2', '0'], ['0', '-1', '0'], 'L', 'A'),
    ligacaoAr('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['0', 'P / 2', '0'], ['0', '1', '0'], 'L', 'A'),
    ligacaoAr('c', 'Ramal C', 'ar_insuflamento', 'ambos', ['P / 2', '0', '0'], ['1', '0', '0'], 'L', 'A'),
  ],
  simbolos: [{ id: 'planta', nome: 'Planta do tê de duto retangular', vistas: ['planta'], plano: 'xy', primitivos: [retanguloPlanta('0', '0', 'L', 'P')] }],
  tipos: [
    { id: 'r300x200', nome: 'Tê retangular 300 × 200 (600)', valores: { L: 300, A: 200, P: 600, e: 1 } },
    { id: 'r400x250', nome: 'Tê retangular 400 × 250 (600)', valores: { L: 400, A: 250, P: 600, e: 1 } },
    { id: 'r600x300', nome: 'Tê retangular 600 × 300 (600)', valores: { L: 600, A: 300, P: 600, e: 1 } },
  ],
  tipoPadrao: 'r300x200',
  ifc: IFC_CONEXAO,
});

/** Redução (transição) de duto retangular: da seção de entrada L × A para a de saída L2 × A2, ao longo de Y. */
export const FAMILIA_DUTO_REDUCAO_RETANGULAR: Familia = familiaHvac({
  id: 'fam_duto_reducao_retangular',
  nome: 'Redução de duto retangular',
  categoria: 'duto',
  descricao: 'Redução (transição) de duto de ar retangular: da seção de entrada L × A para a de saída L2 × A2, comprimento P, ao longo de Y. A transição é sólida na v1, como na redução redonda. A saída precisa ser menor que a entrada. CONFERIR medidas por fabricante.',
  parametros: [
    comprimento('L', 'Largura da entrada', 400, 100, 2000, 10),
    comprimento('A', 'Altura da entrada', 250, 50, 1500, 10),
    comprimento('L2', 'Largura da saída', 300, 100, 2000, 10),
    comprimento('A2', 'Altura da saída', 200, 50, 1500, 10),
    comprimento('P', 'Comprimento', 400, 50, 2000, 10),
    parametroEspessura(1),
  ],
  corpos: [
    corpoHvac('reducao', 'Redução', 'conexao', { tipo: 'transicao', perfilA: { tipo: 'retangulo', largura: 'L', altura: 'A' }, perfilB: { tipo: 'retangulo', largura: 'L2', altura: 'A2' }, comprimento: 'P' }, { origem: ['0', '-P / 2', '0'], rotacao: ['-90', '0', '0'] }),
  ],
  ligacoes: [
    ligacaoAr('a', 'Entrada', 'ar_insuflamento', 'ambos', ['0', '-P / 2', '0'], ['0', '-1', '0'], 'L', 'A'),
    ligacaoAr('b', 'Saída', 'ar_insuflamento', 'ambos', ['0', 'P / 2', '0'], ['0', '1', '0'], 'L2', 'A2'),
  ],
  verificacoes: [{ id: 'saidaMenor', severidade: 'erro', condicao: 'L2 >= L || A2 >= A', mensagem: 'Redução retangular: a saída (L2 × A2) deve ser menor que a entrada (L × A).' }],
  simbolos: [{ id: 'planta', nome: 'Planta da redução de duto retangular', vistas: ['planta'], plano: 'xy', primitivos: [retanguloPlanta('0', '0', 'L', 'P')] }],
  tipos: [
    { id: 'r600x300_400x250', nome: 'Redução 600 × 300 → 400 × 250 (400)', valores: { L: 600, A: 300, L2: 400, A2: 250, P: 400, e: 1 } },
    { id: 'r400x250_300x200', nome: 'Redução 400 × 250 → 300 × 200 (400)', valores: { L: 400, A: 250, L2: 300, A2: 200, P: 400, e: 1 } },
    { id: 'r300x200_200x150', nome: 'Redução 300 × 200 → 200 × 150 (300)', valores: { L: 300, A: 200, L2: 200, A2: 150, P: 300, e: 1 } },
  ],
  tipoPadrao: 'r400x250_300x200',
  ifc: IFC_CONEXAO,
});

/** Curva 45° de duto retangular (ficha 031): mesmo perfil da curva de 90°, arco de 45°. */
export const FAMILIA_DUTO_CURVA45_RETANGULAR: Familia = familiaHvac({
  id: 'fam_duto_curva45_retangular',
  nome: 'Curva de duto retangular 45°',
  categoria: 'duto',
  descricao: 'Curva de 45° de duto retangular, no plano horizontal: seção L × A, raio do eixo P (mm). Ponta A em (P, 0) saindo para −Y; ponta B no arco de 45°. CONFERIR: raio mínimo e espessura por fabricante.',
  parametros: [comprimento('L', 'Largura', 300, 100, 2000, 10), comprimento('A', 'Altura', 200, 50, 1500, 10), comprimento('P', 'Raio do eixo', 300, 50, 3000, 10), parametroEspessura(1)],
  corpos: [corpoHvac('curva', 'Curva', 'conexao', { tipo: 'revolucao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' }, angulo: '45', segmentos: '24', afastamento: 'P - L / 2' }, { origem: ['0', '0', 'A / 2'] })],
  ligacoes: [
    ligacaoAr('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['P', '0', 'A / 2'], ['0', '-1', '0'], 'L', 'A'),
    ligacaoAr('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['P * cos(45)', 'P * sin(45)', 'A / 2'], ['-sin(45)', 'cos(45)', '0'], 'L', 'A'),
  ],
  verificacoes: [{ id: 'raioMinimo', severidade: 'erro', condicao: 'P < L / 2', mensagem: 'Raio do eixo (P) menor que a meia largura (L / 2): a curva cruzaria o eixo.' }],
  simbolos: [{ id: 'planta', nome: 'Planta da curva 45° de duto retangular', vistas: ['planta'], plano: 'xy', primitivos: [retanguloPlanta('0', '0', 'L', 'P')] }],
  tipos: [
    { id: 'r300x200', nome: 'Curva retangular 45° 300 × 200 (raio 300)', valores: { L: 300, A: 200, P: 300, e: 1 } },
    { id: 'r400x250', nome: 'Curva retangular 45° 400 × 250 (raio 400)', valores: { L: 400, A: 250, P: 400, e: 1 } },
    { id: 'r600x300', nome: 'Curva retangular 45° 600 × 300 (raio 600)', valores: { L: 600, A: 300, P: 600, e: 1 } },
  ],
  tipoPadrao: 'r300x200',
  ifc: IFC_CONEXAO,
});

/** Curva 45° de duto redondo (ficha 031): mesmo perfil da curva de 90°, arco de 45°. */
export const FAMILIA_DUTO_CURVA45_REDONDA: Familia = familiaHvac({
  id: 'fam_duto_curva45_redonda',
  nome: 'Curva de duto redondo 45°',
  categoria: 'duto',
  descricao: 'Curva de 45° de duto redondo, no plano horizontal: diâmetro externo L, raio do eixo P (mm). A repete L. CONFERIR: raio e espessura por fabricante.',
  parametros: [comprimento('L', 'Diâmetro externo', 200, 80, 1000, 10), comprimento('A', 'Altura (= diâmetro externo)', 200, 80, 1000, 10), comprimento('P', 'Raio do eixo', 200, 50, 3000, 10), parametroEspessura(0.8)],
  corpos: [corpoHvac('curva', 'Curva', 'conexao', { tipo: 'revolucao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e' }, angulo: '45', segmentos: '24', afastamento: 'P - L / 2' }, { origem: ['0', '0', 'L / 2'] })],
  ligacoes: [
    ligacaoArRedonda('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['P', '0', 'L / 2'], ['0', '-1', '0'], 'L - 2 * e'),
    ligacaoArRedonda('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['P * cos(45)', 'P * sin(45)', 'L / 2'], ['-sin(45)', 'cos(45)', '0'], 'L - 2 * e'),
  ],
  verificacoes: [{ id: 'raioMinimo', severidade: 'erro', condicao: 'P < L / 2', mensagem: 'Raio do eixo (P) menor que a meia largura (L / 2): a curva cruzaria o eixo.' }],
  simbolos: [{ id: 'planta', nome: 'Planta da curva 45° de duto redondo', vistas: ['planta'], plano: 'xy', primitivos: [retanguloPlanta('0', '0', 'L', 'P')] }],
  tipos: [150, 200, 250].map((d) => ({ id: `d${d}`, nome: `Curva redonda 45° Ø${d} (raio ${d})`, valores: { L: d, A: d, P: d, e: 0.8 } })),
  tipoPadrao: 'd200',
  ifc: IFC_CONEXAO,
});

/** Tê de duto redondo: principal em Y (pontas A e B) e ramal em +X (ponta C). */
export const FAMILIA_DUTO_TE_REDONDO: Familia = familiaHvac({
  id: 'fam_duto_te_redondo',
  nome: 'Tê de duto redondo',
  categoria: 'duto',
  descricao: 'Tê de duto de ar redondo: principal ao longo de Y (pontas A e B) com comprimento P e ramal em +X (ponta C) de comprimento P / 2. Diâmetro externo L, espessura e. CONFERIR: comprimento do ramal por fabricante.',
  parametros: [comprimento('L', 'Diâmetro externo', 200, 80, 1000, 10), comprimento('A', 'Altura (= diâmetro externo)', 200, 80, 1000, 10), comprimento('P', 'Comprimento do principal', 600, 100, 3000, 10), parametroEspessura(0.8)],
  corpos: [
    corpoHvac('principal', 'Principal', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e' }, comprimento: 'P' }, { origem: ['0', '-P / 2', '0'], rotacao: ['-90', '0', '0'] }),
    corpoHvac('ramal', 'Ramal', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e' }, comprimento: 'P / 2' }, { origem: ['0', '0', '0'], rotacao: ['0', '90', '0'] }),
  ],
  ligacoes: [
    ligacaoArRedonda('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['0', '-P / 2', '0'], ['0', '-1', '0'], 'L - 2 * e'),
    ligacaoArRedonda('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['0', 'P / 2', '0'], ['0', '1', '0'], 'L - 2 * e'),
    ligacaoArRedonda('c', 'Ramal C', 'ar_insuflamento', 'ambos', ['P / 2', '0', '0'], ['1', '0', '0'], 'L - 2 * e'),
  ],
  verificacoes: [{ id: 'diametroIgual', severidade: 'erro', condicao: 'A != L', mensagem: 'Tê redondo: A deve ser igual a L (diâmetro externo).' }],
  simbolos: [{ id: 'planta', nome: 'Planta do tê de duto redondo', vistas: ['planta'], plano: 'xy', primitivos: [retanguloPlanta('0', '0', 'L', 'P')] }],
  tipos: [
    { id: 'd200', nome: 'Tê redondo Ø200 (600)', valores: { L: 200, A: 200, P: 600, e: 0.8 } },
    { id: 'd250', nome: 'Tê redondo Ø250 (600)', valores: { L: 250, A: 250, P: 600, e: 0.8 } },
    { id: 'd300', nome: 'Tê redondo Ø300 (600)', valores: { L: 300, A: 300, P: 600, e: 0.8 } },
  ],
  tipoPadrao: 'd200',
  ifc: IFC_CONEXAO,
});

/** Luva (junta) de duto redondo: trecho curto centrado na origem, eixo ao longo de Y, bocas nas duas pontas. */
export const FAMILIA_DUTO_LUVA_REDONDA: Familia = familiaHvac({
  id: 'fam_duto_luva_redonda',
  nome: 'Luva de duto redondo',
  categoria: 'duto',
  descricao: 'Junta (luva) de duto de ar redondo: diâmetro externo L, comprimento P e espessura e, centrada na origem e ao longo de Y. CONFERIR: comprimento e espessura por bitola.',
  parametros: [comprimento('L', 'Diâmetro externo', 200, 80, 1000, 10), comprimento('A', 'Altura (= diâmetro externo)', 200, 80, 1000, 10), comprimento('P', 'Comprimento', 100, 10, 6000, 10), parametroEspessura(0.8)],
  corpos: [corpoHvac('luva', 'Luva', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e' }, comprimento: 'P' }, { origem: ['0', '-P / 2', '0'], rotacao: ['-90', '0', '0'] })],
  ligacoes: [
    ligacaoArRedonda('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['0', '-P / 2', '0'], ['0', '-1', '0'], 'L - 2 * e'),
    ligacaoArRedonda('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['0', 'P / 2', '0'], ['0', '1', '0'], 'L - 2 * e'),
  ],
  verificacoes: [{ id: 'diametroIgual', severidade: 'erro', condicao: 'A != L', mensagem: 'Luva redonda: A deve ser igual a L (diâmetro externo).' }],
  tipos: [100, 150, 200, 250, 300].map((d) => ({ id: `d${d}`, nome: `Luva redonda Ø${d} (100)`, valores: { L: d, A: d, P: 100, e: 0.8 } })),
  tipoPadrao: 'd200',
  ifc: IFC_CONEXAO,
});

/** Luva (junta) de duto retangular: trecho curto centrado na origem, eixo ao longo de Y, bocas nas duas pontas. */
export const FAMILIA_DUTO_LUVA_RETANGULAR: Familia = familiaHvac({
  id: 'fam_duto_luva_retangular',
  nome: 'Luva de duto retangular',
  categoria: 'duto',
  descricao: 'Junta (luva) de duto de ar retangular: seção L × A, comprimento P e espessura e, centrada na origem e ao longo de Y. CONFERIR: comprimento e espessura por bitola.',
  parametros: [comprimento('L', 'Largura', 300, 100, 2000, 10), comprimento('A', 'Altura', 200, 50, 1500, 10), comprimento('P', 'Comprimento', 100, 10, 6000, 10), parametroEspessura(1)],
  corpos: [corpoHvac('luva', 'Luva', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' }, comprimento: 'P' }, { origem: ['0', '-P / 2', '0'], rotacao: ['-90', '0', '0'] })],
  ligacoes: [
    ligacaoAr('a', 'Ponta A', 'ar_insuflamento', 'ambos', ['0', '-P / 2', '0'], ['0', '-1', '0'], 'L', 'A'),
    ligacaoAr('b', 'Ponta B', 'ar_insuflamento', 'ambos', ['0', 'P / 2', '0'], ['0', '1', '0'], 'L', 'A'),
  ],
  tipos: [
    { id: 'r300x200', nome: 'Luva retangular 300 × 200 (100)', valores: { L: 300, A: 200, P: 100, e: 1 } },
    { id: 'r400x250', nome: 'Luva retangular 400 × 250 (100)', valores: { L: 400, A: 250, P: 100, e: 1 } },
    { id: 'r600x300', nome: 'Luva retangular 600 × 300 (100)', valores: { L: 600, A: 300, P: 100, e: 1 } },
  ],
  tipoPadrao: 'r300x200',
  ifc: IFC_CONEXAO,
});

/** Conexões de duto da ficha 031 (fora de HVAC para manter a lista de nove famílias do cadastro). */
export const DUTOS_CONEXOES_031: Familia[] = [
  FAMILIA_DUTO_TE_RETANGULAR,
  FAMILIA_DUTO_REDUCAO_RETANGULAR,
  FAMILIA_DUTO_CURVA45_RETANGULAR,
  FAMILIA_DUTO_CURVA45_REDONDA,
  FAMILIA_DUTO_TE_REDONDO,
  FAMILIA_DUTO_LUVA_REDONDA,
  FAMILIA_DUTO_LUVA_RETANGULAR,
];

/**
 * Curva VERTICAL de duto retangular (90° ou 45°): a altura A fica no raio e a largura L na normal do plano, para a seção não
 * girar entre o trecho horizontal e o vertical.
 */
export function curvaVerticalDeDuto(base: Familia): Familia {
  return {
    ...base,
    id: `${base.id}_vert`,
    nome: base.nome.replace('Curva de duto', 'Curva vertical de duto'),
    descricao: `Curva vertical: a altura A acompanha o raio e a largura L fica na normal do plano. ${base.descricao}`,
    corpos: (base.corpos ?? []).map((c) =>
      c.forma.tipo === 'revolucao'
        ? { ...c, forma: { ...c.forma, perfil: { tipo: 'retanguloOco' as const, largura: 'A', altura: 'L', espessura: 'e' }, afastamento: 'P - A / 2' }, quadro: { ...c.quadro, origem: ['0', '0', 'L / 2'] as [string, string, string] } }
        : c,
    ),
    ligacoes: (base.ligacoes ?? []).map((l) => ({ ...l, posicao: [l.posicao[0], l.posicao[1], 'L / 2'] as typeof l.posicao })),
    verificacoes: [{ id: 'raioMinimo', severidade: 'erro', condicao: 'P < A / 2', mensagem: 'Raio do eixo (P) menor que a meia altura (A / 2): a curva cruzaria o eixo.' }],
    simbolos: [],
  };
}

/** Curvas verticais do duto retangular (registradas na biblioteca; fora das listas do cadastro). */
export const DUTOS_CURVAS_VERTICAIS: Familia[] = [FAMILIA_DUTO_CURVA_RETANGULAR, FAMILIA_DUTO_CURVA45_RETANGULAR].map(curvaVerticalDeDuto);
