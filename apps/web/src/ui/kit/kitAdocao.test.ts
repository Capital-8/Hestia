/**
 * TESTE-GUARDA da adoção do kit de janelas (docs/ui/kit-janelas.md). Todo arquivo de janela (ui/dialogs, ui/familia, o próprio
 * kit e qualquer arquivo que importe o kit) está dentro das regras de `kitRegras.ts`: sem input number, checkbox ou select cru,
 * sem style inline, sem cor fixa, rodapé só pelo `<Rodape>`. Os arquivos que AINDA infringem estão em `kitNaoMigrados.ts`; a
 * lista só encolhe: arquivo limpo sai dela (o teste pede), arquivo novo não entra. A lista de `MOLDURAS_PROPRIAS` abaixo é
 * para popovers/painéis flutuantes legítimos: nela entra `PluginJobs.tsx`, que é o indicador de tarefas da barra de status com
 * um popover ancorado no botão (`role="dialog"` só no painel flutuante), não uma janela modal do kit.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BTN_PRI_QUEBRADO, REGRAS, violacoes } from './kitRegras.ts';
import { NAO_MIGRADOS } from './kitNaoMigrados.ts';

const ui = join(dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p: string): string => relative(ui, p).replace(/\\/g, '/');

function tsx(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...tsx(p));
    else if (e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx')) out.push(p);
  }
  return out;
}

const fonte = (r: string): string => readFileSync(join(ui, r), 'utf8');
const todos = tsx(ui).map(rel);
const importaKit = (r: string): boolean => /from\s+'[^']*\/kit\/[^']*'/.test(fonte(r));
/** Quem usa a moldura `Dialog` é janela mesmo sem importar o kit (MoveLevel, HomeCollabJoin...). */
const usaDialog = (r: string): boolean => /from\s+'[^']*\/Dialog\.tsx'/.test(fonte(r));
/** Em escopo: janelas (dialogs, familia, camadas), o kit, quem importa o kit e quem usa o `Dialog`. */
const emEscopo = todos.filter((r) => r.startsWith('dialogs/') || r.startsWith('familia/') || r.startsWith('camadas/') || r.startsWith('kit/') || importaKit(r) || usaDialog(r));
const lista = new Set(NAO_MIGRADOS);

/** Teto da lista de pendentes. Ao migrar arquivos, abaixe este número para o novo tamanho da lista. */
const TETO_PENDENTES = 2;

describe('kit: regras de adoção nos arquivos de janela', () => {
  it('há regras e arquivos em escopo', () => {
    expect(REGRAS.length).toBeGreaterThanOrEqual(6);
    expect(emEscopo.length).toBeGreaterThan(200);
  });

  it('o próprio kit cumpre todas as regras', () => {
    for (const r of emEscopo.filter((x) => x.startsWith('kit/'))) expect(violacoes(fonte(r)), r).toEqual([]);
  });

  it('arquivo fora da lista de pendentes não tem infração', () => {
    const ruins = emEscopo
      .filter((r) => !lista.has(r))
      .map((r) => ({ r, v: violacoes(fonte(r)) }))
      .filter((x) => x.v.length > 0)
      .map((x) => `${x.r}: ${x.v.join(', ')}`);
    expect(ruins, `Use o componente do kit no lugar (veja docs/ui/kit-janelas.md):\n${ruins.join('\n')}`).toEqual([]);
  });

  it('arquivo da lista de pendentes que já está limpo sai da lista', () => {
    const limpos = NAO_MIGRADOS.filter((r) => existsSync(join(ui, r)) && violacoes(fonte(r)).length === 0);
    expect(limpos, `Migrado: remova de kitNaoMigrados.ts:\n${limpos.join('\n')}`).toEqual([]);
  });

  it('a lista de pendentes só tem arquivos que existem, sem repetição, em ordem', () => {
    expect(NAO_MIGRADOS.filter((r) => !existsSync(join(ui, r)))).toEqual([]);
    expect(new Set(NAO_MIGRADOS).size).toBe(NAO_MIGRADOS.length);
    expect([...NAO_MIGRADOS]).toEqual([...NAO_MIGRADOS].sort());
  });

  it('a lista de pendentes não cresce (teto = tamanho atual; abaixe o teto ao migrar)', () => {
    expect(NAO_MIGRADOS.length).toBeLessThanOrEqual(TETO_PENDENTES);
  });
});

describe('kit: regras gerais do app', () => {
  it('nenhum botão usa a classe inexistente "btn pri" (é "btn primary")', () => {
    const ruins = todos.filter((r) => BTN_PRI_QUEBRADO.test(fonte(r)));
    expect(ruins).toEqual([]);
  });

  it('as regras apontam o que usar no lugar', () => {
    for (const r of REGRAS) expect(r.use.length).toBeGreaterThan(5);
  });

  it('as regras pegam o que prometem (e deixam passar o correto)', () => {
    expect(violacoes('<input type="number" />')).toEqual(['input-number']);
    expect(violacoes("<input type='checkbox' />")).toEqual(['checkbox-cru']);
    expect(violacoes('<select><option/></select>')).toEqual(['select-cru']);
    expect(violacoes('<i style={{ width: 3 }} />')).toEqual(['style-inline']);
    expect(violacoes('<i style={corDeFundo(c)} />')).toEqual(['style-inline']);
    expect(violacoes("<i style={vars({ '--cor': c })} />")).toEqual([]);
    expect(violacoes("<i style={{ '--cor': c }} />")).toEqual([]);
    expect(violacoes("const c = '#ff0000';")).toEqual(['cor-fixa']);
    expect(violacoes('const c = `rgba(0,0,0,.5)`;')).toEqual(['cor-fixa']);
    expect(violacoes('<Dialog footer={<div className="x" />} />')).toEqual(['rodape-fora-do-padrao']);
    expect(violacoes('<div className="dfoot" />')).toEqual(['rodape-fora-do-padrao']);
    expect(violacoes("import { Janela } from '../kit/index.ts';\n<Janela rodape={<>x</>} />")).toEqual(['rodape-fora-do-padrao']);
    expect(violacoes('<Dialog footer={<Rodape onOk={f} />} />')).toEqual([]);
    expect(violacoes('// cor #fff e style={{ a }}\n/* <select> */ const x = 1;')).toEqual([]);
    expect(violacoes('<a href="#abc-x">issue #12</a>')).toEqual([]);
  });
});

/**
 * Molduras escritas à mão (overlay, fam-dback/fam-dwin, role="dialog") que ainda não usam a `Janela` do kit. Várias são
 * popovers/telas cheias legítimas; ao migrar (ou classificar como popover) tire da lista. Moldura nova usa `Janela`/`Dialog`.
 */
const MOLDURAS_PROPRIAS: readonly string[] = [
  'FileMenu.tsx',
  'IssuesButton.tsx',
  'MontarFila.tsx',
  'OrcamentoProjeto.tsx',
  'PaletaMoveis.tsx',
  'PluginJobs.tsx',
  'SnapButton.tsx',
  // Janelas FLUTUANTES e não modais do MEP (a planta segue clicável): classificadas como painel flutuante, como a Biblioteca.
  'dialogs/CircuitosDialog.tsx',
  'dialogs/EtiquetasMepDialog.tsx',
  'dialogs/SistemasDialog.tsx',
  'familia/FamAjudaAtalhos.tsx',
  'familia/FamiliaPecaPopover.tsx',
  'familia/FamiliaUsinagemEditor.tsx',
  'render/dicas/DicasRender.tsx',
  'render/galeria/ComparadorLadoALado.tsx',
  'render/galeria/VisualizadorCaptura.tsx',
  'render/galeria/visualizador/VisualizadorTelaCheia.tsx',
  'ribbon/FitRow.tsx',
];
const MOLDURA_A_MAO = /className=["'{`][^"'}`]*(?<![\w-])(?:overlay|fam-dback|fam-dwin|fam-dlg-backdrop)(?![\w-])|role=["']dialog["']/;

describe('kit: moldura única das janelas', () => {
  it('Dialog, DialogXL e FamiliaJanela são a Janela do kit (nada de moldura própria)', () => {
    expect(fonte('dialogs/Dialog.tsx')).toMatch(/from '\.\.\/kit\/Janela\.tsx'/);
    expect(fonte('dialogs/openingType/DialogXL.tsx')).toMatch(/from '\.\.\/Dialog\.tsx'/);
    expect(fonte('familia/FamiliaJanela.tsx')).toMatch(/from '\.\.\/kit\/Janela\.tsx'/);
    for (const r of ['dialogs/Dialog.tsx', 'dialogs/openingType/DialogXL.tsx', 'familia/FamiliaJanela.tsx']) expect(MOLDURA_A_MAO.test(fonte(r)), r).toBe(false);
  });

  it('só os arquivos da lista escrevem moldura à mão', () => {
    const achados = todos.filter((r) => !r.startsWith('kit/') && MOLDURA_A_MAO.test(fonte(r)));
    expect(achados.filter((r) => !MOLDURAS_PROPRIAS.includes(r)), 'Use <Janela> ou <Dialog> do kit').toEqual([]);
    expect(MOLDURAS_PROPRIAS.filter((r) => !achados.includes(r)), 'Migrou? Tire da lista MOLDURAS_PROPRIAS').toEqual([]);
  });
});
