import { describe, expect, it } from 'vitest';
import {
  createEmptyProject, exportarSimboloJSON, exportarSimboloSVG, FORMATO_SIMBOLO, importarSimboloJSON,
  importarSimboloSVG, LIMITE_CARACTERES_SIMBOLO, LIMITE_CARACTERES_SVG, migrateProject, type DesenhoSimbolo,
} from './index.ts';

const simbolo = (): DesenhoSimbolo => ({
  id: 'sim_tomada', nome: 'Tomada', vistas: ['planta'], plano: 'xy', ancora: 'centro',
  primitivos: [
    { tipo: 'linha', de: [0, 0], ate: [4, 0], traco: 0.35, cor: 'vermelho-preventivo', camada: 1 },
    { tipo: 'polilinha', pontos: [[0, 0], [2, 2], [4, 0]], fechada: true },
    { tipo: 'retangulo', de: [0, 0], ate: [4, 2] },
    { tipo: 'circulo', centro: [2, 1], raio: 0.5 },
    { tipo: 'arco', centro: [2, 1], raio: 1, deGraus: 0, ateGraus: 90 },
    { tipo: 'elipse', centro: [2, 1], raioX: 2, raioY: 1, rotacaoGraus: 30 },
    { tipo: 'poligono', pontos: [[0, 0], [2, 0], [1, 2]], cor: 'destaque' },
    { tipo: 'texto', posicao: [2, 1], texto: 'T', altura: 1.8 },
    { tipo: 'hachura', pontos: [[0, 0], [2, 0], [2, 2], [0, 2]], espacamento: 1, anguloGraus: 45 },
  ],
  ancoras: { insercao: [0, 0], ligacao: { ponto: [4, 1], direcaoGraus: 90 }, etiqueta: [2, 2] },
  vinculos: [{ familiaId: 'fam_tomada_2p_t' }, { familiaId: 'fam_interruptor_simples', tipoId: 'duplo' }],
});

describe('arquivo JSON próprio do símbolo', () => {
  it('exporta e importa de volta com primitivas, estilos, âncoras e vínculos', () => {
    const original = simbolo();
    const texto = exportarSimboloJSON(original);
    expect(JSON.parse(texto)).toMatchObject({ formato: FORMATO_SIMBOLO, versao: 1 });
    const lido = importarSimboloJSON(texto);
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.simbolo).toEqual(original);
  });

  it('recusa JSON quebrado, tamanho excessivo, formato/versão, campo desconhecido, chave proibida e conteúdo inválido', () => {
    expect(importarSimboloJSON('{')).toEqual({ ok: false, erro: 'json' });
    expect(importarSimboloJSON('x'.repeat(LIMITE_CARACTERES_SIMBOLO + 1))).toEqual({ ok: false, erro: 'tamanho' });
    expect(importarSimboloJSON(JSON.stringify({ formato: 'outro', versao: 1, simbolo: simbolo() }))).toEqual({ ok: false, erro: 'formato' });
    expect(importarSimboloJSON(JSON.stringify({ formato: FORMATO_SIMBOLO, versao: 2, simbolo: simbolo() }))).toEqual({ ok: false, erro: 'versao' });
    expect(importarSimboloJSON(JSON.stringify({ formato: FORMATO_SIMBOLO, versao: 1, simbolo: { ...simbolo(), extra: 1 } }))).toEqual({ ok: false, erro: 'conteudo' });
    expect(importarSimboloJSON('{"formato":"hestia.simbolo","versao":1,"simbolo":{"__proto__":{"x":1},"primitivos":[]}}')).toEqual({ ok: false, erro: 'proibido' });
    const ruim = simbolo();
    ruim.primitivos = [{ tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1 }];
    expect(importarSimboloJSON(JSON.stringify({ formato: FORMATO_SIMBOLO, versao: 1, simbolo: ruim }))).toEqual({ ok: false, erro: 'conteudo' });
  });
});

describe('SVG simples do símbolo', () => {
  it('exporta formas básicas sem script e converte cores da paleta', () => {
    const svg = exportarSimboloSVG(simbolo());
    expect(svg).toContain('<svg');
    expect(svg).toContain('<line');
    expect(svg).toContain('<rect');
    expect(svg).toContain('<circle');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('<text');
    expect(svg).toContain('stroke="#c62828"');
    expect(svg).toContain('stroke-width="0.35"');
    expect(svg).not.toMatch(/<script|onload|javascript:/i);
  });

  it('importa formas básicas com Y invertido, paleta, espessura e texto mínimo', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <line x1="1" y1="-2" x2="4" y2="-3" stroke="#c62828" stroke-width="0.5" />
      <rect x="0" y="-4" width="2" height="3" />
      <circle cx="3" cy="-2" r="1" />
      <polygon points="0,0 2,0 1,-2" fill="#0f766e" />
      <text x="2" y="-5" font-size="1">Tomada &amp; Luz</text>
    </svg>`;
    const lido = importarSimboloSVG(svg);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.simbolo.primitivos).toContainEqual({ tipo: 'linha', de: [1, 2], ate: [4, 3], cor: 'vermelho-preventivo', traco: 0.5 });
    expect(lido.simbolo.primitivos[1]).toEqual({ tipo: 'retangulo', de: [0, 1], ate: [2, 4] });
    expect(lido.simbolo.primitivos[2]).toEqual({ tipo: 'circulo', centro: [3, 2], raio: 1 });
    expect(lido.simbolo.primitivos[3]).toMatchObject({ tipo: 'poligono', cor: 'destaque' });
    expect(lido.simbolo.primitivos[4]).toMatchObject({ tipo: 'texto', posicao: [2, 5], texto: 'Tomada & Luz', altura: 1.4 });
  });

  it('recusa scripts, eventos, URLs, tamanho excessivo, elemento fora do esquema e path com curva', () => {
    const base = '<svg xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="0" x2="1" y2="1"/></svg>';
    expect(importarSimboloSVG('<svg><script>alert(1)</script></svg>')).toEqual({ ok: false, erro: 'proibido' });
    expect(importarSimboloSVG('<svg><line x1="0" y1="0" x2="1" y2="1" onload="x()"/></svg>')).toEqual({ ok: false, erro: 'proibido' });
    expect(importarSimboloSVG('<svg><image href="x"/></svg>')).toEqual({ ok: false, erro: 'proibido' });
    expect(importarSimboloSVG('x'.repeat(LIMITE_CARACTERES_SVG + 1))).toEqual({ ok: false, erro: 'tamanho' });
    expect(importarSimboloSVG('<svg><foreignObject/></svg>')).toEqual({ ok: false, erro: 'proibido' });
    expect(importarSimboloSVG('<svg><line x1="0" y1="0" x2="1" y2="1" style="stroke:red"/></svg>')).toEqual({ ok: false, erro: 'proibido' });
    expect(importarSimboloSVG('<svg><path d="M0 0 C 1 1 2 2 3 3"/></svg>')).toEqual({ ok: false, erro: 'conteudo' });
    expect(importarSimboloSVG('<svg><rect x="0" y="0" width="1" height="1"/></svg>').ok).toBe(true);
    expect(importarSimboloSVG(base).ok).toBe(true);
  });

  it('exportar SVG e importar de volta mantém as formas básicas em mm de papel', () => {
    const d: DesenhoSimbolo = {
      id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy',
      primitivos: [
        { tipo: 'linha', de: [0, 0], ate: [4, 0], traco: 0.25 },
        { tipo: 'retangulo', de: [0, 1], ate: [2, 3] },
        { tipo: 'circulo', centro: [5, 5], raio: 1 },
        { tipo: 'poligono', pontos: [[0, 0], [2, 0], [1, 2]] },
        { tipo: 'texto', posicao: [1, 1], texto: 'A', altura: 2 },
      ],
    };
    const lido = importarSimboloSVG(exportarSimboloSVG(d));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.simbolo.primitivos).toHaveLength(5);
  });
});

describe('migração do .hestia', () => {
  it('projeto antigo sem conjuntos abre idêntico e projeto com conjuntos novos é saneado', () => {
    const antigo = createEmptyProject('antigo');
    expect(migrateProject(JSON.parse(JSON.stringify(antigo)))).toEqual(antigo);
    const p = createEmptyProject('novo');
    p.conjuntosSimbolos = [
      { id: 'c1', nome: 'C1', origem: 'escritorio', escala: 'papel', desenhos: { fam_x: simbolo() } },
      { id: 'programa', nome: 'inválido', origem: 'escritorio', escala: 'papel', desenhos: {} },
      { id: 'c2', nome: 'quebrado', origem: 'escritorio', escala: 'papel', desenhos: { fam: { primitivos: [] } as never } },
    ];
    const migrado = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(migrado.conjuntosSimbolos?.map((c) => c.id)).toEqual(['c1']);
    expect(migrado.conjuntosSimbolos?.[0]?.desenhos.fam_x?.ancoras?.ligacao?.direcaoGraus).toBe(90);
  });
});
