import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { guardarModelo, lerMeusModelos, type Armazenamento } from './meusModelos.ts';
import { importarTextoEmMeus, NOME_ARQUIVO_MEUS_MODELOS, textoDeExportacao } from './meusModelosArquivo.ts';

interface Memoria extends Armazenamento {
  dados: Map<string, string>;
}

function memoria(): Memoria {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => { dados.set(chave, valor); },
  };
}

const clone = (): Familia => structuredClone(FAMILIA_ARMARIO);

describe('exportar "Meus modelos"', () => {
  it('o arquivo baixado tem o nome de arquivo de famílias', () => {
    expect(NOME_ARQUIVO_MEUS_MODELOS).toBe('meus-modelos.hestia-familia.json');
  });

  it('sem modelo guardado não há arquivo para baixar', () => {
    expect(textoDeExportacao([])).toBeNull();
  });

  it('escreve o mesmo formato `hestia-familia` de Abrir e salvar', () => {
    const texto = textoDeExportacao([clone()]);
    expect(texto).not.toBeNull();
    expect(texto!).toContain('"formato": "hestia-familia"');
    expect(texto!).toContain('"id": "fam_armario_baixo"');
    expect(texto!).toContain('"nome": "Armário baixo"');
  });
});

describe('importar "Meus modelos"', () => {
  it('ida e volta pelo arquivo guarda a família com o mesmo id e nome', () => {
    const storage = memoria();
    const texto = textoDeExportacao([clone()])!;
    const resultado = importarTextoEmMeus(storage, texto);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.guardadas).toBe(1);
    expect(resultado.ignoradas).toEqual([]);
    expect(resultado.lista.map((f) => f.id)).toEqual(['fam_armario_baixo']);
    expect(lerMeusModelos(storage).map((f) => f.nome)).toEqual(['Armário baixo']);
  });

  it('importar o mesmo arquivo duas vezes não duplica o id', () => {
    const storage = memoria();
    const texto = textoDeExportacao([clone()])!;
    importarTextoEmMeus(storage, texto);
    importarTextoEmMeus(storage, texto);
    expect(lerMeusModelos(storage)).toHaveLength(1);
  });

  it('a família de mesmo id é substituída pela do arquivo, sem criar outra', () => {
    const storage = memoria();
    const antiga = clone();
    antiga.nome = 'Versão antiga';
    guardarModelo(storage, antiga);
    const resultado = importarTextoEmMeus(storage, textoDeExportacao([clone()])!);
    expect(resultado.ok).toBe(true);
    expect(lerMeusModelos(storage)).toHaveLength(1);
    expect(lerMeusModelos(storage)[0]!.nome).toBe('Armário baixo');
  });

  it('JSON quebrado é recusado com a mensagem do erro de leitura', () => {
    const resultado = importarTextoEmMeus(memoria(), '{quebrado');
    expect(resultado.ok).toBe(false);
    if (resultado.ok) return;
    expect(resultado.motivo).toBe('invalido');
    expect(resultado.detalhe).toContain('Arquivo inválido');
  });

  it('arquivo de outro formato é recusado com mensagem clara', () => {
    const resultado = importarTextoEmMeus(memoria(), JSON.stringify({ formato: 'outro', versao: 1, familias: [] }));
    expect(resultado.ok).toBe(false);
    if (resultado.ok) return;
    expect(resultado.motivo).toBe('invalido');
    expect(resultado.detalhe).toBe('O arquivo não é de famílias do Hestia.');
  });

  it('arquivo sem família válida é recusado', () => {
    const resultado = importarTextoEmMeus(memoria(), JSON.stringify({ formato: 'hestia-familia', versao: 1, familias: [] }));
    expect(resultado).toEqual({ ok: false, motivo: 'vazio' });
  });

  it('família ruim no arquivo é ignorada e a boa entra', () => {
    const texto = JSON.stringify({ formato: 'hestia-familia', versao: 1, familias: [{ id: 'x' }, clone()] });
    const resultado = importarTextoEmMeus(memoria(), texto);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.guardadas).toBe(1);
    expect(resultado.ignoradas).toHaveLength(1);
    expect(resultado.ignoradas[0]!.nome).toBe('(sem nome)');
  });

  it('armazenamento que não grava vira falha de armazenamento', () => {
    const storage: Armazenamento = {
      getItem: () => null,
      setItem: () => { throw new Error('cota'); },
    };
    const resultado = importarTextoEmMeus(storage, textoDeExportacao([clone()])!);
    expect(resultado).toEqual({ ok: false, motivo: 'armazenamento' });
  });
});
