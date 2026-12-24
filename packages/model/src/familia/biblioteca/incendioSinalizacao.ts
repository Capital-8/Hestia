import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc, Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';
import { CONTEUDOS_PLACA, FACES_PLACA, MONTAGENS_PLACA, MODOS_FACE, TECNOLOGIAS_FACE, type ConteudoPlaca, type ModoFace } from './placaFaceTipos.ts';

/*
 * Sinalização de emergência (ficha M93 e placa paramétrica): placas de saída, extintor, hidrante, acionador de alarme e
 * seta de rota de fuga. São peças de parede, que o usuário coloca: nenhuma função as posiciona sozinha e nenhuma tem
 * ligação de rede (o prefixo `fam_inc_placa` é aceito sem ligações pelo teste da biblioteca). O símbolo de planta
 * substitui a projeção das peças e mostra o texto da placa.
 * Eixos locais: X = largura (L), Y = profundidade/espessura (P) com a face em y = 0 e Z = altura (A). A altura da base vai
 * em `hInst`: a peça nasce em z = hInst, então a instância colocada em z = 0 já fica na altura de instalação.
 * A face (cores, figuras, textos e setas) é gerada no resolvedor a partir de `facePlaca`; a espessura P deriva da
 * tecnologia: 3 mm na fotoluminescente e 60 mm na iluminada (caixa). Medidas em mm; valores típicos de mercado (conferir).
 */

/** Espessura nominal da chapa fotoluminescente (mm). CONFERIR: valor típico de mercado (conferir). */
export const ESPESSURA_PLACA_FOTOLUMINESCENTE = 3;
/** Profundidade da caixa iluminada (mm). CONFERIR: valor típico de mercado (conferir). */
export const ESPESSURA_PLACA_ILUMINADA = 60;

const ROTULOS_CONTEUDO: Readonly<Record<ConteudoPlaca, string>> = {
  saida_sem_seta: 'Saída',
  saida_direita: 'Saída à direita',
  saida_diag_sup_dir: 'Saída diagonal superior direita',
  saida_cima: 'Saída para cima',
  saida_diag_sup_esq: 'Saída diagonal superior esquerda',
  saida_esquerda: 'Saída à esquerda',
  saida_diag_inf_esq: 'Saída diagonal inferior esquerda',
  saida_baixo: 'Saída para baixo',
  saida_diag_inf_dir: 'Saída diagonal inferior direita',
  saida_escada_subindo: 'Saída por escada subindo',
  saida_escada_descendo: 'Saída por escada descendo',
  saida_escada_subindo_esq: 'Saída por escada subindo à esquerda',
  saida_escada_descendo_esq: 'Saída por escada descendo à esquerda',
  extintor: 'Extintor',
  mangotinho: 'Mangotinho',
  abrigo_hidrante: 'Abrigo de hidrante',
  hidrante: 'Hidrante',
  alarme_sonoro: 'Alarme sonoro',
  acionador_alarme: 'Acionador de alarme',
  telefone_emergencia: 'Telefone de emergência',
  proibido_fumar: 'Proibido fumar',
  proibido_elevador_incendio: 'Proibido usar elevador em caso de incêndio',
  risco_choque_eletrico: 'Risco de choque elétrico',
};

/** Símbolo 2D de planta que substitui a projeção automática das peças. */
function simboloPlanta(primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos };
}

/** Quadrilátero fechado de planta, dos cantos (x0, y0) a (x1, y1). */
function retangulo(x0: string, y0: string, x1: string, y1: string): Primitivo2D {
  return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true };
}

/** Símbolo da placa: retângulo L × P com o texto no centro. */
function simboloPlaca(texto: string): Simbolo2D {
  return simboloPlanta([
    retangulo('0', '0', 'L', 'Eface'),
    { tipo: 'texto', posicao: ['L / 2', 'Eface / 2'], texto: `"${texto}"`, altura: 'min(9, A * 0.06)' },
  ]);
}

/** Ligações da placa: a variante iluminada recebe alimentação e entrada de eletroduto; a fotoluminescente é passiva. */
function ligacoesPlaca(): Ligacao[] {
  const quando = 'tecnologia == "iluminada"';
  return [
    {
      id: 'forca', nome: 'Ponto de força (placa iluminada)', dominio: 'eletrica_forca', sistema: 'Elétrica', secao: 'redonda',
      posicao: ['montagem == "bandeira" ? 0 : L / 2', 'montagem == "bandeira" ? 0 : Eface', 'hInst + A / 2'],
      direcao: ['0', '1', '0'], diametro: '20', fluxo: 'entrada', quando,
    },
    {
      id: 'eletroduto', nome: 'Entrada de eletroduto: topo (placa iluminada)', dominio: 'eletroduto', sistema: 'Eletrodutos', secao: 'redonda',
      posicao: ['montagem == "bandeira" ? 0 : L / 2', 'montagem == "bandeira" ? -L / 2 : Eface / 2', 'hInst + A'],
      direcao: ['0', '0', '1'], diametro: '20', fluxo: 'ambos', quando,
    },
  ];
}

/** Acrescenta o símbolo e as ligações condicionais da placa iluminada à família de `nova`. */
function comSinalizacao(f: Familia, simbolos: Simbolo2D[]): Familia {
  const ifc: ClasseIfc = 'IFCBUILDINGELEMENTPROXY';
  return { ...f, ligacoes: ligacoesPlaca(), simbolos, ifc: { classe: ifc } };
}

function parametroTexto(id: string, nome: string): Parametro {
  return { id, nome, tipo: 'texto', escopo: 'instancia', padrao: '', grupo: 'Placa' };
}

function parametroNumero(id: string, nome: string, padrao: number, min: number, max: number, passo: number): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'instancia', padrao, min, max, passo, grupo: 'Placa' };
}

/** Parâmetros comuns das placas: face paramétrica, largura, altura, espessura derivada e altura de instalação. */
function parametrosPlaca(L: number, A: number, hInst: number, conteudo: ConteudoPlaca, modo: ModoFace): Parametro[] {
  return [
    enumerado('conteudo', 'Conteúdo', conteudo, CONTEUDOS_PLACA.map((c) => [c, ROTULOS_CONTEUDO[c]] as const)),
    enumerado('modo', 'Modo', modo, MODOS_FACE.map((m) => [m, m === 'figura' ? 'Figura' : m === 'texto' ? 'Texto' : 'Figura e texto'] as const)),
    enumerado('tecnologia', 'Tecnologia', 'fotoluminescente', TECNOLOGIAS_FACE.map((t) => [t, t === 'iluminada' ? 'Iluminada' : 'Fotoluminescente'] as const)),
    enumerado('face', 'Face', 'simples', FACES_PLACA.map((f) => [f, f === 'dupla' ? 'Dupla' : 'Simples'] as const)),
    enumerado('montagem', 'Montagem', 'parede', MONTAGENS_PLACA.map((m) => [m, m === 'sobre_porta' ? 'Sobre a porta' : m === 'parede' ? 'Parede' : m === 'bandeira' ? 'Bandeira' : 'Suspensa'] as const)),
    parametroTexto('texto', 'Texto principal'),
    parametroTexto('texto2', 'Segunda linha (outro idioma)'),
    comprimento('L', 'Largura', L, 1, 6000, 1),
    comprimento('A', 'Altura', A, 1, 6000, 1),
    comprimento('P', 'Espessura', 15, 5, 50, 1), // legado: a geometria usa Eface, derivada da tecnologia
    derivado('Eface', 'Espessura da placa', `tecnologia == "iluminada" ? ${ESPESSURA_PLACA_ILUMINADA} : ${ESPESSURA_PLACA_FOTOLUMINESCENTE}`),
    comprimento('hInst', 'Altura da base (piso → base)', hInst, 0, 3000, 10), // CONFERIR: valor típico de mercado (conferir)
    // Anotação da placa iluminada (editável): fluxo (lm), potência (W) e altura (m). CONFERIR: valores típicos de mercado (conferir).
    parametroNumero('fluxo', 'Fluxo da anotação (lm)', 30, 0, 5000, 1),
    parametroNumero('potencia', 'Potência da anotação (W)', 3, 0, 500, 0.5),
    parametroNumero('alturaAnot', 'Altura da anotação (m)', Math.round(hInst) / 1000, 0, 20, 0.01),
  ];
}

interface DadosPlaca {
  id: string;
  nome: string;
  descricao: string;
  /** Largura e altura da placa do primeiro tipo (mm). */
  L: number;
  A: number;
  /** Altura da base (mm); 1800 em todas (nota incendio.placa.altura). */
  hInst: number;
  /** Texto que sai no símbolo de planta (sem as aspas da fórmula). */
  texto: string;
  /** Conteúdo inicial da face. */
  conteudo: ConteudoPlaca;
  /** Padrão do modo da face em placa nova (sem valor gravado). Ausente = `figura`. */
  modo?: ModoFace;
  tipos: Tipo[];
  tipoPadrao: string;
}

/** Família de placa de parede: face paramétrica, volume nominal (chapa ou caixa), símbolo com o texto e nenhuma ligação. */
function familiaPlaca(d: DadosPlaca): Familia {
  return comSinalizacao(
    nova({
      id: d.id,
      nome: d.nome,
      categoria: 'equipamento',
      disciplina: 'hidrossanitario',
      descricao: d.descricao,
      hospedagem: 'parede',
      etiqueta: 'equipamento',
      parametros: parametrosPlaca(d.L, d.A, d.hInst, d.conteudo, d.modo ?? 'figura'),
      pecas: [
        bloco('placa', 'Placa', '0', '0', 'hInst', 'L', 'Eface', 'A', 'mat_preto', { quando: 'montagem != "bandeira"' }),
        bloco('placa_bandeira', 'Placa (bandeira)', '-Eface / 2', '-L', 'hInst', 'Eface', 'L', 'A', 'mat_preto', { quando: 'montagem == "bandeira"' }),
      ],
      tipos: d.tipos,
      tipoPadrao: d.tipoPadrao,
    }),
    [simboloPlaca(d.texto)],
  );
}

/** Placa de saída de emergência (símbolo SAÍDA), com os tipos 300 × 150 e 400 × 200. */
export const FAMILIA_INC_PLACA_SAIDA: Familia = familiaPlaca({
  id: 'fam_inc_placa_saida',
  nome: 'Placa de saída de emergência',
  descricao: 'Placa de parede de saída de emergência com face paramétrica (figura, texto ou figura e texto), fotoluminescente ou iluminada, face simples ou dupla e montagem em parede, sobre porta, bandeira ou suspensa. A altura de instalação (piso → base) vai em hInst; 1,80 m é o padrão da nota incendio.placa.altura. A ligação de força e a entrada de eletroduto só existem na variante iluminada; a fotoluminescente é passiva.',
  L: 300,
  A: 150,
  hInst: 1800, // CONFERIR: valor típico de mercado (conferir) — nota incendio.placa.altura
  texto: 'SAÍDA',
  conteudo: 'saida_sem_seta',
  // Placa de saída nasce com a palavra (pictograma + texto no idioma do projeto); projetos antigos sem o campo seguem em `figura`.
  modo: 'figura_texto',
  tipos: [
    { id: 'p300', nome: 'Placa 300 × 150', valores: { L: 300, A: 150 } },
    { id: 'p400', nome: 'Placa 400 × 200', valores: { L: 400, A: 200 } },
  ],
  tipoPadrao: 'p300',
});

/** Placa de extintor (símbolo EXT). */
export const FAMILIA_INC_PLACA_EXTINTOR: Familia = familiaPlaca({
  id: 'fam_inc_placa_extintor',
  nome: 'Placa de extintor',
  descricao: 'Placa de parede de extintor com face paramétrica (figura, texto ou figura e texto), fotoluminescente ou iluminada, face simples ou dupla e montagem escolhida. A altura de instalação (piso → base) vai em hInst; 1,80 m é o padrão. A ligação de força e a entrada de eletroduto só existem na variante iluminada; a fotoluminescente é passiva.',
  L: 200,
  A: 200,
  hInst: 1800, // CONFERIR: valor típico de mercado (conferir)
  texto: 'EXT',
  conteudo: 'extintor',
  tipos: [{ id: 'padrao', nome: 'Placa 200 × 200', valores: { L: 200, A: 200 } }],
  tipoPadrao: 'padrao',
});

/** Placa de hidrante (símbolo HID). */
export const FAMILIA_INC_PLACA_HIDRANTE: Familia = familiaPlaca({
  id: 'fam_inc_placa_hidrante',
  nome: 'Placa de hidrante',
  descricao: 'Placa de parede de hidrante com face paramétrica (figura, texto ou figura e texto), fotoluminescente ou iluminada, face simples ou dupla e montagem escolhida. A altura de instalação (piso → base) vai em hInst; 1,80 m é o padrão. A ligação de força e a entrada de eletroduto só existem na variante iluminada; a fotoluminescente é passiva.',
  L: 200,
  A: 200,
  hInst: 1800, // CONFERIR: valor típico de mercado (conferir)
  texto: 'HID',
  conteudo: 'abrigo_hidrante',
  tipos: [{ id: 'padrao', nome: 'Placa 200 × 200', valores: { L: 200, A: 200 } }],
  tipoPadrao: 'padrao',
});

/** Placa de acionador de alarme (símbolo ALM). */
export const FAMILIA_INC_PLACA_ALARME: Familia = familiaPlaca({
  id: 'fam_inc_placa_alarme',
  nome: 'Placa de acionador de alarme',
  descricao: 'Placa de parede de acionador manual de alarme com face paramétrica (figura, texto ou figura e texto), fotoluminescente ou iluminada, face simples ou dupla e montagem escolhida. A altura de instalação (piso → base) vai em hInst; 1,80 m é o padrão. A ligação de força e a entrada de eletroduto só existem na variante iluminada; a fotoluminescente é passiva.',
  L: 200,
  A: 280,
  hInst: 1800, // CONFERIR: valor típico de mercado (conferir)
  texto: 'ALM',
  conteudo: 'acionador_alarme',
  // Placa nova com o acionador sobre o quadro "ALARME DE INCÊNDIO"; projetos antigos sem o campo seguem só com a figura.
  modo: 'figura_texto',
  tipos: [{ id: 'padrao', nome: 'Placa 200 × 280', valores: { L: 200, A: 280 } }],
  tipoPadrao: 'padrao',
});

/** Placa de seta de rota de fuga (símbolo →). */
export const FAMILIA_INC_PLACA_SETA: Familia = familiaPlaca({
  id: 'fam_inc_placa_seta',
  nome: 'Placa de seta de rota de fuga',
  descricao: 'Placa de parede de seta de rota de fuga com face paramétrica (figura, texto ou figura e texto), fotoluminescente ou iluminada, face simples ou dupla e montagem escolhida. A altura de instalação (piso → base) vai em hInst; 1,80 m é o padrão. A ligação de força e a entrada de eletroduto só existem na variante iluminada; a fotoluminescente é passiva.',
  L: 300,
  A: 150,
  hInst: 1800, // CONFERIR: valor típico de mercado (conferir) — nota incendio.placa.altura
  texto: '→',
  conteudo: 'saida_direita',
  // Seta de rota de fuga: pessoa correndo e seta, sem palavra (a palavra é opção, pelo modo).
  modo: 'figura',
  tipos: [{ id: 'p300', nome: 'Placa 300 × 150', valores: { L: 300, A: 150 } }],
  tipoPadrao: 'p300',
});

/** Sinalização de emergência: cinco placas de parede, sem ligações (ficha M93 + placa paramétrica). */
export const INCENDIO_SINALIZACAO: Familia[] = [
  FAMILIA_INC_PLACA_SAIDA,
  FAMILIA_INC_PLACA_EXTINTOR,
  FAMILIA_INC_PLACA_HIDRANTE,
  FAMILIA_INC_PLACA_ALARME,
  FAMILIA_INC_PLACA_SETA,
];

