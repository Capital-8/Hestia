import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { t as traduzir, useI18n, type Lang } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { ConfirmarLixeiraDialog, NaoSalvoDialog, NovoProjetoDialog } from './dialogos.tsx';
import { MenuProjeto, NavHome, metaDoProjeto, textoContagem } from './partes.tsx';
import { CartaoCasaExemplo, TelaPrimeiroUso } from './primeiroUso.tsx';
import { TelaAprender, TelaInicio, TelaProjetos } from './telas.tsx';

const idioma = (lang: Lang): void => useI18n.setState({ lang });
afterEach(() => idioma('pt'));

const projeto = (pasta: string, extra: Partial<ProjetoDaBiblioteca> = {}): ProjetoDaBiblioteca => ({
  pasta,
  nome: pasta,
  modificadoEm: '2026-12-23T10:00:00.000Z',
  miniatura: null,
  ...extra,
});
const semAcao = (): void => undefined;

describe('1. menu lateral', () => {
  it('mostra Início, Projetos e Aprender; Compartilhados só com a colaboração ligada', () => {
    const base = { secao: 'inicio' as const, raiz: '/Pasta', temBiblioteca: true, onNavegar: semAcao, onCompartilhar: semAcao, onTrocarPasta: semAcao, onEsquecerPasta: semAcao };
    const sem = renderToStaticMarkup(createElement(NavHome, { ...base, collabAtivo: false }));
    expect(sem).toContain('Início');
    expect(sem).toContain('Projetos');
    expect(sem).toContain('Aprender');
    expect(sem).not.toContain('Compartilhados');
    expect(sem).toContain('aria-current="page"');

    const com = renderToStaticMarkup(createElement(NavHome, { ...base, secao: 'projetos', collabAtivo: true }));
    expect(com).toContain('Compartilhados');
    expect(com).toContain('aria-haspopup="dialog"');
    expect(com).toContain('Projetos');
  });

  it('rodapé mostra a pasta e as ações trocar e esquecer quando há biblioteca', () => {
    const base = { secao: 'inicio' as const, collabAtivo: false, temBiblioteca: true, onNavegar: semAcao, onCompartilhar: semAcao, onTrocarPasta: semAcao, onEsquecerPasta: semAcao };
    const html = renderToStaticMarkup(createElement(NavHome, { ...base, raiz: '/home/pessoa/Projetos' }));
    expect(html).toContain('/home/pessoa/Projetos');
    expect(html).toContain('Trocar…');
    expect(html).toContain('Esquecer');
    const semPasta = renderToStaticMarkup(createElement(NavHome, { ...base, raiz: null }));
    expect(semPasta).toContain('Nenhuma pasta escolhida');
  });
});

describe('2. Início', () => {
  it('mostra continuar de onde parou, recentes e mantém os avisos de recuperar e permissão', () => {
    const antigo = projeto('Antiga', { nome: 'Antiga', modificadoEm: '2026-12-01T10:00:00.000Z', fixado: true });
    const novo = projeto('Nova', { nome: 'Nova', modificadoEm: '2026-12-23T10:00:00.000Z' });
    const html = renderToStaticMarkup(
      createElement(TelaInicio, {
        lang: 'pt',
        projetos: [novo, antigo],
        busca: '',
        vista: 'grade',
        ordem: 'data-desc',
        menuAbertoPasta: null,
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
        avisos: createElement('span', null, 'recuperar projeto não salvo'),
      }),
    );
    expect(html).toContain('Continuar de onde parou');
    expect(html).toContain('Nova');
    expect(html).toContain('Recentes');
    expect(html).toContain('recuperar projeto não salvo');
    expect(html).toContain('Abrir projeto');
    expect(html).toContain('Abrir no 3D');
    // recentes omite o destaque (o mais recente já está no cartão de continuar)
    expect(html.match(/class="home-card-open"/g)).toHaveLength(1);
  });
});

describe('2b. casa-exemplo sempre no Início', () => {
  const inicio = (busca: string): string =>
    renderToStaticMarkup(
      createElement(TelaInicio, {
        lang: 'pt',
        projetos: [projeto('Nova')],
        busca,
        vista: 'grade',
        ordem: 'data-desc',
        menuAbertoPasta: null,
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
        casaExemplo: createElement(CartaoCasaExemplo, { compacto: true, carregando: false, erro: null, onAbrir: semAcao }),
      }),
    );

  it('aparece depois dos projetos e sai só durante a busca', () => {
    const html = inicio('');
    expect(html).toContain('home-example-compacto');
    expect(html.indexOf('home-example-compacto')).toBeGreaterThan(html.indexOf('Nova'));
    expect(inicio('Nova')).not.toContain('home-example-compacto');
  });

  it('a pergunta do projeto não salvo oferece recuperar, abrir mesmo assim e cancelar', () => {
    const html = renderToStaticMarkup(createElement(NaoSalvoDialog, { onFechar: semAcao, onRecuperar: semAcao, onAbrirMesmoAssim: semAcao }));
    expect(html).toContain('data-acao="ok"');
    expect(html).toContain('data-acao="cancelar"');
    for (const chave of ['home_unsaved_title', 'home_unsaved_text', 'home_unsaved_open', 'bib_recover_autosave'] as const) {
      expect(html).toContain(traduzir('pt', chave));
    }
  });

  it('os textos da pergunta estão traduzidos nos outros seis idiomas', () => {
    // A renderização estática usa sempre o idioma inicial: a tradução é conferida no dicionário.
    for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const chave of ['home_unsaved_title', 'home_unsaved_text', 'home_unsaved_open'] as const) {
        expect(traduzir(lang, chave).length).toBeGreaterThan(5);
        expect(traduzir(lang, chave)).not.toBe(traduzir('pt', chave));
      }
    }
  });
});

describe('3. Projetos', () => {
  it('mostra contagem, busca, ordenação, alternância e escolhe cartões ou lista', () => {
    const lista = [projeto('Casa A'), projeto('Casa B', { cliente: 'Cliente X' })];
    const base = {
      lang: 'pt' as const,
      projetos: lista,
      total: lista.length,
      busca: '',
      ordem: 'data-desc' as const,
      menuAbertoPasta: null,
      onBusca: semAcao,
      onVista: semAcao,
      onOrdem: semAcao,
      onAbrir: semAcao,
      onMenu: semAcao,
      onAbrirArquivo: semAcao,
      onNovoProjeto: semAcao,
    };
    const grade = renderToStaticMarkup(createElement(TelaProjetos, { ...base, vista: 'grade' }));
    expect(grade).toContain('2 projetos');
    expect(grade).toContain('Buscar projeto ou cliente');
    expect(grade).toContain('Mais recentes');
    expect(grade).toContain('class="home-grid"');
    expect(grade).toContain('Casa B');
    const listaHtml = renderToStaticMarkup(createElement(TelaProjetos, { ...base, vista: 'lista' }));
    expect(listaHtml).toContain('class="home-table"');
    expect(listaHtml).toContain('Cliente X');
  });

  it('desenha 200 projetos em tempo folgado', () => {
    const muitos = Array.from({ length: 200 }, (_, i) =>
      projeto(`Projeto ${String(i).padStart(3, '0')}`, { modificadoEm: new Date(Date.UTC(2026, 0, 1 + (i % 28))).toISOString() }),
    );
    const t0 = performance.now();
    const html = renderToStaticMarkup(
      createElement(TelaProjetos, {
        lang: 'pt',
        projetos: muitos,
        total: muitos.length,
        busca: '',
        vista: 'grade',
        ordem: 'data-desc',
        menuAbertoPasta: null,
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
      }),
    );
    expect((html.match(/class="home-card-open"/g) ?? []).length).toBe(200);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('4. menu do projeto e lixeira', () => {
  it('lista as ações, destaca a lixeira e só mostra "na pasta" quando permitido', () => {
    const p = projeto('Casa A', { fixado: true });
    const base = { projeto: p, x: 10, y: 10, gatilho: null, onFechar: semAcao, onAcao: semAcao };
    const desktop = renderToStaticMarkup(createElement(MenuProjeto, { ...base, podeMostrarNaPasta: true }));
    expect(desktop).toContain('role="menu"');
    expect(desktop).toContain('Abrir');
    expect(desktop).toContain('Desafixar');
    expect(desktop).toContain('Renomear…');
    expect(desktop).toContain('Duplicar');
    expect(desktop).toContain('Mostrar na pasta');
    expect(desktop).toContain('Mover para a lixeira…');
    expect(desktop).toContain('home-menu-perigo');
    expect(desktop.match(/role="menuitem"/g)).toHaveLength(6);
    const navegador = renderToStaticMarkup(createElement(MenuProjeto, { ...base, podeMostrarNaPasta: false }));
    expect(navegador).not.toContain('Mostrar na pasta');
    expect(navegador.match(/role="menuitem"/g)).toHaveLength(5);
  });

  it('confirma antes de mover para a lixeira e explica o desfazer', () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmarLixeiraDialog, { projeto: projeto('Casa A'), onFechar: semAcao, onConfirmar: semAcao }),
    );
    expect(html).toContain('Mover para a lixeira?');
    expect(html).toContain('Você pode desfazer');
    expect(html).toContain('Mover para a lixeira');
  });
});

describe('5. janela Novo projeto', () => {
  it('tem nome, cliente, pavimentos, pé-direito, unidade, onde salvar e Começar em branco', () => {
    const html = renderToStaticMarkup(
      createElement(NovoProjetoDialog, {
        onFechar: semAcao,
        onCriar: semAcao,
        onEmBranco: semAcao,
        raiz: '/Pasta',
        temBiblioteca: true,
        onEscolherPasta: semAcao,
      }),
    );
    for (const texto of ['Novo projeto', 'Nome', 'Cliente', 'Pavimentos', 'Pé-direito', 'Unidade', 'Salvar em', 'Começar em branco', 'Criar projeto']) {
      expect(html).toContain(texto);
    }
  });
});

describe('6. primeiro uso', () => {
  it('mostra os passos e a casa-exemplo como cópia, sem links externos', () => {
    idioma('pt');
    const html = renderToStaticMarkup(
      createElement(TelaPrimeiroUso, {
        temBiblioteca: true,
        raiz: null,
        onEscolherPasta: semAcao,
        onNovoProjeto: semAcao,
        onAbrirArquivo: semAcao,
        onAprender: semAcao,
        onAbrirCasaExemplo: semAcao,
        casaCarregando: false,
        erroCasaExemplo: null,
      }),
    );
    expect(html).toContain('Bem-vindo ao Hestia');
    expect(html).toContain('Escolha a pasta dos projetos');
    expect(html).toContain('Crie o primeiro projeto');
    expect(html).toContain('Abra um arquivo que já existe');
    expect(html).toContain('Aprenda o básico');
    expect(html).toContain('Explore a casa-exemplo');
    expect(html).toContain('Abrir cópia da casa');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('<a ');
  });
});

describe('7. Aprender', () => {
  it('traz os quatro tópicos reais e nenhum link externo', () => {
    const html = renderToStaticMarkup(
      createElement(TelaAprender, { onAbrirArquivo: semAcao, onNovoProjeto: semAcao }),
    );
    for (const titulo of ['Paredes', 'Portas e janelas', 'Vistas', 'Pranchas']) expect(html).toContain(titulo);
    expect(html).toContain('Guia curto');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('<a ');
  });
});

describe('8. dados ausentes e textos', () => {
  it('metadados de projeto sem data/pavimentos/pranchas não inventam texto', () => {
    const p = projeto('Vazio', { modificadoEm: '' });
    const t = (chave: string): string => chave;
    expect(metaDoProjeto(p, 'pt', t as never)).toBe('');
  });

  it('os textos novos aparecem em qualquer um dos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      idioma(lang);
      const html = renderToStaticMarkup(
        createElement(NavHome, {
          secao: 'inicio',
          collabAtivo: false,
          raiz: '/Pasta',
          temBiblioteca: true,
          onNavegar: semAcao,
          onCompartilhar: semAcao,
          onTrocarPasta: semAcao,
          onEsquecerPasta: semAcao,
        }),
      );
      expect(html, lang).toContain('Hestia');
      expect(html, lang).not.toContain('undefined');
    }
  });
});

import { existsSync, readFileSync, statSync } from 'node:fs';

const cssHome = (): string => readFileSync(new URL('./home.css', import.meta.url), 'utf8');
const regraCss = (css: string, seletor: string): string => {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
};

describe('acerto visual da tela de projetos', () => {
  it('1. usa casa em Início e no abrir arquivo, duas pessoas em Compartilhados, livro em Aprender, grade e linhas nas vistas', () => {
    const I_MENU = 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10';
    const I_PESSOAS = 'M8.5 10.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 19c0-4.5 12-4.5 12 0M15.5 10a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM16 13.5c1.8.5 3.5 2 3.5 4.5';
    const I_LIVRO = 'M12 6c-3-2-6-2-9-1.5v13.5c3-.45 6-.45 9 1.5 3-1.95 6-1.95 9-1.5V4.5c-3-.5-6-.5-9 1.5zM12 6v13.5';
    const I_GRADE = 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z';
    const I_LINHAS = 'M4 6h16M4 12h16M4 18h16';
    const nav = renderToStaticMarkup(
      createElement(NavHome, {
        secao: 'inicio',
        collabAtivo: true,
        raiz: '/Pasta',
        temBiblioteca: true,
        onNavegar: semAcao,
        onCompartilhar: semAcao,
        onTrocarPasta: semAcao,
        onEsquecerPasta: semAcao,
      }),
    );
    expect(nav).not.toContain('&lt;path');
    expect(nav).toContain(`d="${I_MENU}"`);
    expect(nav).toContain(`d="${I_PESSOAS}"`);
    expect(nav).toContain(`d="${I_LIVRO}"`);

    const lista = [projeto('Casa A')];
    const base = {
      lang: 'pt' as const,
      projetos: lista,
      total: 1,
      busca: '',
      ordem: 'data-desc' as const,
      menuAbertoPasta: null,
      onBusca: semAcao,
      onVista: semAcao,
      onOrdem: semAcao,
      onAbrir: semAcao,
      onMenu: semAcao,
      onAbrirArquivo: semAcao,
      onNovoProjeto: semAcao,
    };
    expect(renderToStaticMarkup(createElement(TelaProjetos, { ...base, vista: 'grade' }))).toContain(`d="${I_GRADE}"`);
    expect(renderToStaticMarkup(createElement(TelaProjetos, { ...base, vista: 'lista' }))).toContain(`d="${I_LINHAS}"`);

    const primeiro = renderToStaticMarkup(
      createElement(TelaPrimeiroUso, {
        temBiblioteca: true,
        raiz: null,
        onEscolherPasta: semAcao,
        onNovoProjeto: semAcao,
        onAbrirArquivo: semAcao,
        onAprender: semAcao,
        onAbrirCasaExemplo: semAcao,
        casaCarregando: false,
        erroCasaExemplo: null,
      }),
    );
    const passoAbrir = /<li[^>]*>[\s\S]*?Abra um arquivo que já existe[\s\S]*?<\/li>/.exec(primeiro)?.[0] ?? '';
    expect(passoAbrir).toContain(`d="${I_MENU}"`);
    const passoAprender = /<li[^>]*>[\s\S]*?Aprenda o básico[\s\S]*?<\/li>/.exec(primeiro)?.[0] ?? '';
    expect(passoAprender).toContain(`d="${I_LIVRO}"`);
  });

  it('2. mostra a imagem da casa-exemplo e mantém estado neutro com ícone ao carregar ou falhar', () => {
    const base = {
      temBiblioteca: true,
      raiz: null,
      onEscolherPasta: semAcao,
      onNovoProjeto: semAcao,
      onAbrirArquivo: semAcao,
      onAprender: semAcao,
      onAbrirCasaExemplo: semAcao,
      casaCarregando: false,
      erroCasaExemplo: null,
    };
    const carregando = renderToStaticMarkup(createElement(TelaPrimeiroUso, base));
    expect(carregando).toContain('class="home-example-art home-example-art-neutro"');
    expect(carregando).toContain('class="home-example-img"');
    expect(carregando).toContain('src="/casa-exemplo.jpg"');
    expect(carregando).toContain('aria-label="Explore a casa-exemplo"');
    const img = new URL('../../../public/casa-exemplo.jpg', import.meta.url);
    expect(existsSync(img)).toBe(true);
    expect(statSync(img).size).toBeGreaterThan(10_000);
    const falha = renderToStaticMarkup(createElement(TelaPrimeiroUso, { ...base, casaExemploImagem: null }));
    expect(falha).not.toContain('<img');
    expect(falha).toContain('home-example-art-neutro');
    expect(falha).toContain('aria-label="Explore a casa-exemplo"');
  });

  it('3. conta 0 como "Nenhum projeto" e acerta 1 e vários nos sete idiomas', () => {
    const esperado: Record<Lang, [string, string, string, string]> = {
      pt: ['Nenhum projeto', '1 projeto', '2 projetos', '5 projetos'],
      en: ['No projects', '1 project', '2 projects', '5 projects'],
      es: ['Ningún proyecto', '1 proyecto', '2 proyectos', '5 proyectos'],
      de: ['Keine Projekte', '1 Projekt', '2 Projekte', '5 Projekte'],
      fr: ['Aucun projet', '1 projet', '2 projets', '5 projets'],
      it: ['Nessun progetto', '1 progetto', '2 progetti', '5 progetti'],
      pl: ['Brak projektów', '1 projekt', '2 projekty', '5 projektów'],
    };
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const [zero, um, dois, cinco] = esperado[lang];
      const tLang = (chave: Parameters<typeof traduzir>[1], args?: Record<string, string | number>): string => traduzir(lang, chave, args);
      for (const [total, texto] of [[0, zero], [1, um], [2, dois], [5, cinco]] as const) {
        expect(textoContagem(tLang, 'home_count', total, lang), `${lang} ${total}`).toBe(texto);
      }
    }
    idioma('pt');
    const html = renderToStaticMarkup(
      createElement(TelaProjetos, {
        lang: 'pt',
        projetos: [],
        total: 0,
        busca: '',
        vista: 'grade',
        ordem: 'data-desc',
        menuAbertoPasta: null,
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
      }),
    );
    expect(html).toContain('<h2>Nenhum projeto</h2>');
  });

  it('4. janela Novo projeto mostra 2,80 m e junta pavimentos e pé-direito na mesma linha', () => {
    idioma('pt');
    const html = renderToStaticMarkup(
      createElement(NovoProjetoDialog, {
        onFechar: semAcao,
        onCriar: semAcao,
        onEmBranco: semAcao,
        raiz: '/Pasta',
        temBiblioteca: true,
        onEscolherPasta: semAcao,
      }),
    );
    const linha = /<div class="home-dialog-medidas">[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(linha).toContain('value="2"');
    expect(linha).toContain('Pé-direito');
    expect(linha).toContain('value="2,80"');
    expect(linha).toContain('<span class="unit">m</span>');
    const css = cssHome();
    const medidas = regraCss(css, '.home-dialog-medidas');
    expect(medidas).toMatch(/display:\s*flex/);
    expect(medidas).toMatch(/align-items:\s*center/);
    const unidade = regraCss(css, '.home-dialog-medidas .unit');
    expect(unidade).toMatch(/font-size:\s*12px/);
    expect(unidade).toMatch(/line-height:\s*1\.25/);
  });

  it('5. primeiro uso deixa os passos e a casa-exemplo com a mesma altura', () => {
    const css = cssHome();
    const boasVindas = regraCss(css, '.home-welcome');
    expect(boasVindas).toMatch(/align-items:\s*stretch/);
    expect(boasVindas).not.toMatch(/align-items:\s*start/);
  });

  it('6. projetos de verdade no início, recentes, lista e menu cabem nos quatro cenários sem cortar nem sobrepor', () => {
    const agora = Date.now();
    const ficticios: ProjetoDaBiblioteca[] = [
      projeto('Residência Alto da Serra', {
        nome: 'Residência Alto da Serra',
        cliente: 'Marina Prado',
        modificadoEm: new Date(agora - 2 * 60 * 60 * 1000).toISOString(),
        pavimentos: 2,
        pranchas: 9,
        fixado: true,
        ultimaVista: 'Planta do térreo',
      }),
      projeto('Casa de campo', {
        nome: 'Casa de campo',
        cliente: 'Família Teles',
        modificadoEm: new Date(agora - 24 * 60 * 60 * 1000).toISOString(),
        pavimentos: 2,
        pranchas: 6,
      }),
      projeto('Sobrado Rua das Acácias', {
        nome: 'Sobrado Rua das Acácias',
        cliente: 'Construtora Lume com nome comprido para conferir o corte',
        modificadoEm: new Date(agora - 3 * 24 * 60 * 60 * 1000).toISOString(),
        pavimentos: 2,
        pranchas: 25,
      }),
      projeto('Reforma sala de estar', {
        nome: 'Reforma sala de estar',
        cliente: 'Paulo Menezes',
        modificadoEm: new Date(agora - 11 * 24 * 60 * 60 * 1000).toISOString(),
        pavimentos: 1,
        pranchas: 4,
      }),
      projeto('Área de lazer', {
        nome: 'Área de lazer',
        cliente: 'Marina Prado',
        modificadoEm: new Date(agora - 20 * 24 * 60 * 60 * 1000).toISOString(),
        pavimentos: 1,
        pranchas: 3,
      }),
    ];
    const inicio = renderToStaticMarkup(
      createElement(TelaInicio, {
        lang: 'pt',
        projetos: ficticios,
        busca: '',
        vista: 'grade',
        ordem: 'data-desc',
        menuAbertoPasta: null,
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
      }),
    );
    expect(inicio).toContain('Continuar de onde parou');
    expect(inicio).toContain('Residência Alto da Serra');
    expect(inicio).toContain('Recentes');
    expect(inicio).toContain('Casa de campo');
    const lista = renderToStaticMarkup(
      createElement(TelaProjetos, {
        lang: 'pt',
        projetos: ficticios,
        total: ficticios.length,
        busca: '',
        vista: 'lista',
        ordem: 'data-desc',
        menuAbertoPasta: 'Casa de campo',
        onBusca: semAcao,
        onVista: semAcao,
        onOrdem: semAcao,
        onAbrir: semAcao,
        onMenu: semAcao,
        onAbrirArquivo: semAcao,
        onNovoProjeto: semAcao,
      }),
    );
    expect(lista).toContain('class="home-table"');
    expect(lista).toContain('home-row-aberta');
    expect(lista).toContain('Construtora Lume com nome comprido para conferir o corte');
    const menu = renderToStaticMarkup(
      createElement(MenuProjeto, {
        projeto: ficticios[1]!,
        x: 980,
        y: 660,
        gatilho: null,
        podeMostrarNaPasta: true,
        onFechar: semAcao,
        onAcao: semAcao,
      }),
    );
    expect(menu).toContain('Mover para a lixeira…');
    const css = cssHome();
    expect(regraCss(css, '.home-table')).toContain('table-layout: fixed');
    expect(regraCss(css, '.home-row-name')).toMatch(/min-width:\s*0/);
    expect(css).toMatch(/\.home-table th,\s*\.home-table td\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.home-main\s*\{[^}]*overflow:\s*auto/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
