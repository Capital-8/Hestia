import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18N, t as traduzir, useI18n, type Lang } from '../../editor/i18n.ts';
import { AjudaHome, CorrigirEnviarDialog, FaixaAjuda, RelatarErroDialog } from './Ajuda.tsx';
import {
  LIMITE_URL_RELATO,
  REPOSITORIO_OFICIAL_URL,
  URL_FORMULARIO_ERRO,
  URL_GUIA_CONTRIBUICAO,
  abrirFormularioRelato,
  abrirGuiaContribuicao,
  ambienteDoPrograma,
  copiarTexto,
  enviarRelato,
  montarUrlRelato,
  relatoValido,
  sistemaDoPrograma,
  textoCompletoRelato,
  textoInstrucoes,
} from './ajuda.ts';

const estadoInicial = useI18n.getInitialState() as { lang: Lang };
const idioma = (lang: Lang): void => {
  estadoInicial.lang = lang;
  useI18n.setState({ lang });
};
const semAcao = (): void => undefined;

afterEach(() => {
  idioma('pt');
  vi.unstubAllGlobals();
});

const RELATO = {
  aconteceu: 'Movi a parede & a janela #2\nficou no lugar antigo. Ação?',
  passos: '1. Abra "Açaí"\n2. Mova 50 cm & confira #fim',
  ambiente: 'Hestia 0.3.0, Linux, português',
};

describe('1. faixa "Ajude o Hestia"', () => {
  it('mostra a frase e os dois botões, sem abrir janela sozinha', () => {
    const abrir = vi.fn();
    const ancora = vi.fn();
    vi.stubGlobal('window', { open: abrir });
    vi.stubGlobal('document', { createElement: ancora });
    const html = renderToStaticMarkup(createElement(AjudaHome));
    expect(html).toContain('class="home-ajuda faixa"');
    expect(html).toContain('O Hestia é feito em conjunto.');
    expect(html).toContain('Achou um erro ou quer melhorar algo?');
    expect(html).toContain('Relatar erro');
    expect(html).toContain('Corrigir e enviar');
    expect(html).not.toContain('O que aconteceu?');
    expect(html).not.toContain('Copie as instruções');
    expect(abrir).not.toHaveBeenCalled();
    expect(ancora).not.toHaveBeenCalled();
    expect(html).not.toMatch(/style=/);
  });

  it('fica no rodapé da HomeScreen em todas as páginas e não existe no editor', () => {
    const home = readFileSync(new URL('./HomeScreen.tsx', import.meta.url), 'utf8');
    expect(home).toContain('className="home home-com-ajuda"');
    expect(home).toMatch(/<\/main>\s*<AjudaHome \/>/);
    expect(home).not.toContain('onRelatar');
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
    expect(app).toContain("if (tela === 'home') return <HomeScreen />;");
    expect(app).not.toMatch(/tela === 'home'[\s\S]{0,80}AjudaHome/);
    const css = readFileSync(new URL('./ajuda.css', import.meta.url), 'utf8');
    expect(css).toContain('height: 46px');
    expect(css).toMatch(/\.home\.home-com-ajuda\s*\{\s*grid-template-rows:\s*minmax\(0,\s*1fr\)\s*46px/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });

  it('não entra no menu lateral', () => {
    const partes = readFileSync(new URL('./partes.tsx', import.meta.url), 'utf8');
    expect(partes).not.toContain('Relatar erro');
    expect(partes).not.toContain('Corrigir e enviar');
  });
});

describe('2. endereço do formulário de erro', () => {
  it('usa template=bug.yml e codifica acentos, quebras de linha, & e # com encodeURIComponent', () => {
    const { url, cortado } = montarUrlRelato(RELATO);
    expect(cortado).toBe(false);
    expect(url.startsWith(`${URL_FORMULARIO_ERRO}?template=bug.yml&aconteceu=`)).toBe(true);
    expect(url).toContain('&passos=');
    expect(url).toContain('&ambiente=');
    expect(url).toContain('%0A');
    expect(url).toContain('%26');
    expect(url).toContain('%23');
    expect(url).toContain('%C3%A7');
    expect(url).not.toContain(' ');
    expect(url).not.toMatch(/[^\x20-\x7E]/);
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe('https://github.com/engdennylsonsantos-cloud/Hestia/issues/new');
    expect(u.searchParams.get('template')).toBe('bug.yml');
    expect(u.searchParams.get('aconteceu')).toBe(RELATO.aconteceu);
    expect(u.searchParams.get('passos')).toBe(RELATO.passos);
    expect(u.searchParams.get('ambiente')).toBe(RELATO.ambiente);
    expect(u.search).toBe(
      `?template=bug.yml&aconteceu=${encodeURIComponent(RELATO.aconteceu)}&passos=${encodeURIComponent(RELATO.passos)}&ambiente=${encodeURIComponent(RELATO.ambiente)}`,
    );
  });

  it('destino fixo mesmo com texto malicioso no relato', () => {
    const mal = {
      aconteceu: 'https://exemplo.invalid/?template=outro&aconteceu=falso#x',
      passos: '&ambiente=invasor&template=x\nhttps://outro.invalid/',
      ambiente: 'Hestia 0.3.0, Linux, português',
    };
    const { url } = montarUrlRelato(mal);
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe(URL_FORMULARIO_ERRO);
    expect(u.searchParams.get('template')).toBe('bug.yml');
    expect(u.searchParams.get('aconteceu')).toBe(mal.aconteceu);
    expect(u.searchParams.get('passos')).toBe(mal.passos);
    expect(u.searchParams.get('ambiente')).toBe(mal.ambiente);
    expect(u.searchParams.getAll('aconteceu')).toHaveLength(1);
  });

  it('lê versão, sistema e idioma reais e limita o tamanho sem estourar o endereço', () => {
    expect(sistemaDoPrograma()).toBe('Linux');
    expect(ambienteDoPrograma('pt')).toContain('Hestia ');
    expect(ambienteDoPrograma('pt')).toContain('Linux');
    expect(ambienteDoPrograma('pt')).toContain('português');
    expect(ambienteDoPrograma('en')).toContain('English');
    const grande = {
      aconteceu: 'Ação & #1\n'.repeat(400),
      passos: '2. Repetir #2 & fim\n'.repeat(400),
      ambiente: RELATO.ambiente,
    };
    const r = montarUrlRelato(grande);
    expect(r.cortado).toBe(true);
    expect(r.url.length).toBeLessThanOrEqual(LIMITE_URL_RELATO);
    const u = new URL(r.url);
    expect(u.searchParams.get('template')).toBe('bug.yml');
    expect(u.searchParams.get('aconteceu')).toBeTruthy();
    const completo = textoCompletoRelato(grande);
    expect(completo).toContain(grande.aconteceu);
    expect(completo).toContain(grande.passos);
    expect(completo).not.toBe(r.url);
  });

  it('campo obrigatório bloqueia o envio e nada sai sem clique', async () => {
    const abrir = vi.fn(async () => true);
    expect(relatoValido({ aconteceu: '   \n\t ' })).toBe(false);
    expect(relatoValido({ aconteceu: 'Movi a parede' })).toBe(true);
    const r = await enviarRelato({ ...RELATO, aconteceu: ' \n ' }, abrir);
    expect(r).toEqual({ ok: false, url: '', cortado: false });
    expect(abrir).not.toHaveBeenCalled();
    idioma('pt');
    const html = renderToStaticMarkup(createElement(RelatarErroDialog, { onFechar: semAcao }));
    expect(html).toMatch(/<textarea[^>]*required/);
    expect(html).toContain('O que aconteceu?');
    expect(html).toContain('Como repetir');
    expect(html).toContain('Vai junto');
    expect(html).toContain('Não vai');
    expect(html).toContain('Seu projeto, nomes e arquivos');
    expect(html).toContain('Continuar no navegador');
    expect(html).toContain('Cancelar');
    expect(html).toContain('Abre o formulário público já preenchido.');
    expect(abrir).not.toHaveBeenCalled();
  });
});

describe('3. abrir, falhar e copiar', () => {
  it('falha ao abrir devolve ok=false sem alterar os dados digitados', async () => {
    const entrada = { ...RELATO };
    const r = await enviarRelato(entrada, async () => false);
    expect(r.ok).toBe(false);
    expect(r.url).toContain('template=bug.yml');
    expect(entrada).toEqual(RELATO);
    const html = renderToStaticMarkup(createElement(RelatarErroDialog, { onFechar: semAcao }));
    expect(html).toContain('O que aconteceu?');
    expect(html).toContain('Como repetir');
  });

  it('só abre endereços oficiais permitidos', async () => {
    const abrir = vi.fn(() => ({}));
    vi.stubGlobal('window', { open: abrir });
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    expect(await abrirFormularioRelato(`${URL_FORMULARIO_ERRO}?template=bug.yml&aconteceu=x`)).toBe(true);
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(await abrirFormularioRelato('https://exemplo.invalid/formulario')).toBe(false);
    expect(await abrirFormularioRelato(`${URL_FORMULARIO_ERRO}/extra`)).toBe(false);
    expect(await abrirGuiaContribuicao()).toBe(true);
    expect(await abrirGuiaContribuicao()).toBe(true);
    expect(abrir).toHaveBeenCalledTimes(3);
  });

  it('cópia dá confirmação e a falha é avisada sem lançar', async () => {
    const escrever = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText: escrever } });
    expect(await copiarTexto('texto completo')).toBe(true);
    expect(escrever).toHaveBeenCalledWith('texto completo');
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => { throw new Error('negado'); }) } });
    expect(await copiarTexto('texto completo')).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await copiarTexto('texto completo')).toBe(false);
  });
});

describe('4. janela "Corrigir e enviar"', () => {
  it('tem os três passos, o aviso, as instruções com endereços e a linha 6', () => {
    idioma('pt');
    const html = renderToStaticMarkup(createElement(CorrigirEnviarDialog, { onFechar: semAcao }));
    for (const texto of [
      'Corrigir e enviar',
      'Seu assistente de IA faz a correção no seu computador e prepara o envio.',
      'Copie as instruções',
      'Cole no assistente e descreva o problema.',
      'Confira o resultado',
      'Ele roda os testes e mostra as imagens de antes e depois.',
      'Envie para avaliação',
      'Um problema por envio. Mudança grande, combine antes.',
      'Não precisa acompanhar o que os outros estão fazendo. Se for aceita, juntamos sua correção à próxima versão.',
      'Todo envio é avaliado antes de entrar.',
      'Ver guia completo',
      'Copiar instruções',
      '6. Só envie depois que eu aprovar o resultado.',
    ]) {
      expect(html).toContain(texto);
    }
    const texto = textoInstrucoes((k, a) => traduzir('pt', k, a));
    expect(texto).toContain(REPOSITORIO_OFICIAL_URL);
    expect(texto).toContain(URL_GUIA_CONTRIBUICAO);
    expect(texto.endsWith('6. Só envie depois que eu aprovar o resultado.')).toBe(true);
    expect(html).toContain(REPOSITORIO_OFICIAL_URL);
    expect(html).toContain(URL_GUIA_CONTRIBUICAO);
    expect(html).not.toMatch(/assistente (ChatGPT|Claude)|GitHub Copilot/i);
  });

  it('o guia oficial abre no navegador apenas pelo clique', async () => {
    const abrir = vi.fn(() => ({}));
    vi.stubGlobal('window', { open: abrir });
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    const html = renderToStaticMarkup(createElement(CorrigirEnviarDialog, { onFechar: semAcao }));
    expect(html).toContain('Ver guia completo');
    expect(abrir).not.toHaveBeenCalled();
    expect(URL_GUIA_CONTRIBUICAO).toBe(`${REPOSITORIO_OFICIAL_URL}/blob/main/CONTRIBUTING.md`);
  });

  it('diálogos usam o kit, prendem o foco, fecham com Esc e devolvem o foco', () => {
    const relatar = renderToStaticMarkup(createElement(RelatarErroDialog, { onFechar: semAcao }));
    const corrigir = renderToStaticMarkup(createElement(CorrigirEnviarDialog, { onFechar: semAcao }));
    for (const html of [relatar, corrigir]) {
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('class="dialog kit-janela t-M home-ajuda-dialog aj"');
      expect(html).toContain('kit-jbody');
      expect(html).toContain('kit-rodape');
      expect(html).not.toMatch(/style=/);
    }
    expect(relatar).toContain('data-autofocus="true"');
    expect(relatar).toContain('autofocus=""');
    const fonte = readFileSync(new URL('./Ajuda.tsx', import.meta.url), 'utf8');
    expect(fonte).toMatch(/trapFocus\s*\n?\s*onClose/);
  });
});

describe('5. os sete idiomas completos', () => {
  const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

  it('todas as chaves novas existem, sem vazio e com os mesmos marcadores', () => {
    const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('home_ajuda_'));
    expect(chaves.length).toBeGreaterThan(25);
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) {
        const texto = dic[chave];
        expect(texto?.trim(), `${lang}.${chave}`).toBeTruthy();
        const phPt = (I18N.pt[chave as keyof typeof I18N.pt].match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
        const ph = (texto!.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
        expect(ph, `${lang}.${chave}`).toBe(phPt);
        if (lang !== 'pt' && !(lang === 'es' && chave === 'home_ajuda_copiado')) {
          expect(texto, `${lang}.${chave}`).not.toBe(I18N.pt[chave as keyof typeof I18N.pt]);
        }
      }
    }
  });

  it('desenha faixa e janelas em cada idioma, inclusive as instruções copiadas', () => {
    for (const lang of IDIOMAS) {
      idioma(lang);
      const tLang = (key: keyof typeof I18N.pt, args?: Record<string, string | number>): string => traduzir(lang, key, args);
      const faixa = renderToStaticMarkup(createElement(FaixaAjuda));
      expect(faixa, lang).toContain(tLang('home_ajuda_relatar_erro'));
      expect(faixa, lang).toContain(tLang('home_ajuda_corrigir_enviar'));
      expect(faixa, lang).not.toContain('undefined');
      const relatar = renderToStaticMarkup(createElement(RelatarErroDialog, { onFechar: semAcao }));
      expect(relatar, lang).toContain(tLang('home_ajuda_relatar_oque'));
      expect(relatar, lang).toContain(tLang('home_ajuda_relatar_vai'));
      expect(relatar, lang).toContain(ambienteDoPrograma(lang));
      expect(relatar, lang).not.toContain('undefined');
      const corrigir = renderToStaticMarkup(createElement(CorrigirEnviarDialog, { onFechar: semAcao }));
      const instrucoes = textoInstrucoes((k, a) => traduzir(lang, k, a));
      expect(corrigir, lang).toContain(tLang('home_ajuda_copiar_instrucoes'));
      expect(corrigir, lang).toContain(REPOSITORIO_OFICIAL_URL);
      expect(corrigir, lang).toContain(URL_GUIA_CONTRIBUICAO);
      expect(instrucoes, lang).toContain(REPOSITORIO_OFICIAL_URL);
      expect(instrucoes, lang).toContain(URL_GUIA_CONTRIBUICAO);
      expect(instrucoes.split('\n'), lang).toHaveLength(7);
      expect(instrucoes.split('\n').at(-1), lang).toMatch(/^6\. /);
      expect(corrigir, lang).not.toContain('undefined');
    }
  });
});
