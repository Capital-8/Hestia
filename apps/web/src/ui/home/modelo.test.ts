import { describe, expect, it } from 'vitest';
import { I18N } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import {
  categoriaPlural,
  dataRelativa,
  filtrarProjetos,
  ordenarProjetosHome,
  posicaoMenu,
  proximoItemMenu,
  projetoMaisRecente,
  tipoArquivoHome,
} from './modelo.ts';

const AGORA = Date.UTC(2026, 11, 23, 12, 0, 0);
const DUAS_HORAS = new Date(AGORA - 2 * 60 * 60 * 1000).toISOString();
const CINCO_SEG = new Date(AGORA - 5000).toISOString();

const projeto = (pasta: string, extra: Partial<ProjetoDaBiblioteca> = {}): ProjetoDaBiblioteca => ({
  pasta,
  nome: pasta,
  modificadoEm: '2026-12-20T12:00:00.000Z',
  miniatura: null,
  ...extra,
});

describe('datas em linguagem comum nos sete idiomas', () => {
  it('há duas horas sai no idioma ativo, sem ISO cru', () => {
    expect(dataRelativa(DUAS_HORAS, 'pt', AGORA)).toBe('há 2 horas');
    expect(dataRelativa(DUAS_HORAS, 'en', AGORA)).toBe('2 hours ago');
    expect(dataRelativa(DUAS_HORAS, 'es', AGORA)).toBe('hace 2 horas');
    expect(dataRelativa(DUAS_HORAS, 'de', AGORA)).toBe('vor 2 Stunden');
    expect(dataRelativa(DUAS_HORAS, 'fr', AGORA)).toBe('il y a 2 heures');
    expect(dataRelativa(DUAS_HORAS, 'it', AGORA)).toBe('2 ore fa');
    expect(dataRelativa(DUAS_HORAS, 'pl', AGORA)).toBe('2 godziny temu');
  });

  it('agora mesmo e ontem também falam em linguagem comum', () => {
    expect(dataRelativa(CINCO_SEG, 'pt', AGORA)).toBe('agora');
    expect(dataRelativa(CINCO_SEG, 'en', AGORA)).toBe('now');
    expect(dataRelativa(CINCO_SEG, 'es', AGORA)).toBe('ahora');
    expect(dataRelativa(CINCO_SEG, 'de', AGORA)).toBe('jetzt');
    expect(dataRelativa(CINCO_SEG, 'fr', AGORA)).toBe('maintenant');
    expect(dataRelativa(CINCO_SEG, 'it', AGORA)).toBe('ora');
    expect(dataRelativa(CINCO_SEG, 'pl', AGORA)).toBe('teraz');
    const ontem = new Date(2026, 11, 22, 18, 40, 0).toISOString();
    expect(dataRelativa(ontem, 'pt', new Date(2026, 11, 23, 12, 0, 0).getTime())).toBe('ontem, 18:40');
    expect(dataRelativa(ontem, 'en', new Date(2026, 11, 23, 12, 0, 0).getTime())).toMatch(/^yesterday, /);
  });

  it('data ausente ou inválida devolve null (não aparece)', () => {
    expect(dataRelativa(undefined, 'pt', AGORA)).toBeNull();
    expect(dataRelativa('', 'en', AGORA)).toBeNull();
    expect(dataRelativa('data ruim', 'de', AGORA)).toBeNull();
    expect(dataRelativa(null, 'fr', AGORA)).toBeNull();
  });
});

describe('dados opcionais e ausentes', () => {
  it('não inventa valores para campos ausentes do índice antigo', () => {
    const p = projeto('Antigo');
    expect(p.cliente).toBeUndefined();
    expect(p.pavimentos).toBeUndefined();
    expect(p.pranchas).toBeUndefined();
    expect(p.ultimaVista).toBeUndefined();
  });
});

describe('busca e ordenação dos projetos', () => {
  const lista = [
    projeto('Casa B', { nome: 'Casa B', cliente: 'Ana Souza', modificadoEm: '2026-12-01T12:00:00.000Z' }),
    projeto('Residência Nova', { nome: 'Residência Nova', cliente: 'Bruno Lima', modificadoEm: '2026-12-22T12:00:00.000Z' }),
    projeto('Obra Fixa', { nome: 'Obra Fixa', cliente: 'Ana Souza', modificadoEm: '2026-11-01T12:00:00.000Z', fixado: true }),
    projeto('Sem Data', { nome: 'Sem Data', modificadoEm: '' }),
  ];

  it('busca por nome sem acento e por cliente', () => {
    expect(filtrarProjetos(lista, 'residencia').map((p) => p.pasta)).toEqual(['Residência Nova']);
    expect(filtrarProjetos(lista, 'bruno').map((p) => p.pasta)).toEqual(['Residência Nova']);
    expect(filtrarProjetos(lista, 'ANA').map((p) => p.pasta)).toEqual(['Casa B', 'Obra Fixa']);
    expect(filtrarProjetos(lista, '   ').map((p) => p.pasta)).toEqual(lista.map((p) => p.pasta));
    expect(filtrarProjetos(lista, 'inexistente')).toEqual([]);
  });

  it('mais recentes: fixado primeiro, depois data descrescente, data ausente no fim', () => {
    expect(ordenarProjetosHome(lista, 'data-desc', 'pt').map((p) => p.pasta)).toEqual(['Obra Fixa', 'Residência Nova', 'Casa B', 'Sem Data']);
  });

  it('mais antigos e nome A-Z/Z-A respeitam o fixado primeiro', () => {
    expect(ordenarProjetosHome(lista, 'data-asc', 'pt').map((p) => p.pasta)).toEqual(['Obra Fixa', 'Casa B', 'Residência Nova', 'Sem Data']);
    expect(ordenarProjetosHome(lista, 'nome-asc', 'pt').map((p) => p.pasta)).toEqual(['Obra Fixa', 'Casa B', 'Residência Nova', 'Sem Data']);
    expect(ordenarProjetosHome(lista, 'nome-desc', 'pt').map((p) => p.pasta)).toEqual(['Obra Fixa', 'Sem Data', 'Residência Nova', 'Casa B']);
  });

  it('continuar é o mais recente mesmo sem ser fixado', () => {
    expect(projetoMaisRecente(lista)?.pasta).toBe('Residência Nova');
    expect(projetoMaisRecente([])).toBeNull();
    expect(projetoMaisRecente([projeto('Sem Data')])?.pasta).toBe('Sem Data');
  });
});

describe('abrir arquivo por tipo', () => {
  it('reconhece projeto, IFC e DXF pela extensão', () => {
    expect(tipoArquivoHome('Casa.hestia.json')).toBe('projeto');
    expect(tipoArquivoHome('Casa.JSON')).toBe('projeto');
    expect(tipoArquivoHome('Casa.hestia')).toBe('projeto');
    expect(tipoArquivoHome('Casa.IFC')).toBe('ifc');
    expect(tipoArquivoHome('planta.dxf')).toBe('dxf');
    expect(tipoArquivoHome('foto.png')).toBeNull();
    expect(tipoArquivoHome('')).toBeNull();
  });
});

describe('teclado e posição do menu do projeto', () => {
  it('setas circulam, Home/End vão às pontas e outra tecla não move', () => {
    expect(proximoItemMenu(0, 6, 'ArrowDown')).toBe(1);
    expect(proximoItemMenu(5, 6, 'ArrowDown')).toBe(0);
    expect(proximoItemMenu(0, 6, 'ArrowUp')).toBe(5);
    expect(proximoItemMenu(2, 6, 'Home')).toBe(0);
    expect(proximoItemMenu(2, 6, 'End')).toBe(5);
    expect(proximoItemMenu(-1, 6, 'ArrowDown')).toBe(0);
    expect(proximoItemMenu(2, 6, 'Enter')).toBeNull();
    expect(proximoItemMenu(0, 0, 'ArrowDown')).toBeNull();
  });

  it('posição do menu fica dentro da janela', () => {
    expect(posicaoMenu(100, 100, 206, 262, 1024, 700)).toEqual({ x: 100, y: 100 });
    expect(posicaoMenu(900, 600, 206, 262, 1024, 700)).toEqual({ x: 812, y: 432 });
    expect(posicaoMenu(-50, -20, 206, 262, 1024, 700)).toEqual({ x: 6, y: 6 });
  });
});

describe('textos novos da tela de projetos nos sete idiomas', () => {
  const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  it('categoria de plural usa a regra do idioma', () => {
    expect(categoriaPlural(1, 'pt')).toBe('one');
    expect(categoriaPlural(2, 'pt')).toBe('other');
    expect(categoriaPlural(2, 'pl')).toBe('few');
    expect(categoriaPlural(5, 'pl')).toBe('many');
  });

  it('todas as chaves home_* existem, não estão vazias e mantêm os marcadores do PT', () => {
    const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('home_'));
    expect(chaves.length).toBeGreaterThanOrEqual(60);
    const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
    for (const lang of idiomas) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) {
        expect(dic[k], `${lang} ${k}`).toBeTruthy();
        expect(ph(dic[k]!), `${lang} ${k}`).toBe(ph(I18N.pt[k as keyof typeof I18N.pt]));
      }
    }
  });

  it('os rótulos principais estão nos idiomas certos (sem sobra de português)', () => {
    expect(I18N.pt.home_nav_home).toBe('Início');
    expect(I18N.en.home_nav_home).toBe('Home');
    expect(I18N.es.home_nav_home).toBe('Inicio');
    expect(I18N.de.home_nav_home).toBe('Start');
    expect(I18N.fr.home_nav_home).toBe('Accueil');
    expect(I18N.it.home_nav_home).toBe('Inizio');
    expect(I18N.pl.home_nav_home).toBe('Start');
    expect(I18N.en.home_trash_undo).toBe('Undo');
    expect(I18N.de.home_new_blank).toBe('Leer starten');
  });
});
