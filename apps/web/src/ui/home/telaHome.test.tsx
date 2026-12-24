import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { ConfirmarLixeiraDialog, NovoProjetoDialog } from './dialogos.tsx';
import { MenuProjeto, NavHome, metaDoProjeto } from './partes.tsx';
import { TelaAprender, TelaInicio, TelaPrimeiroUso, TelaProjetos } from './telas.tsx';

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
