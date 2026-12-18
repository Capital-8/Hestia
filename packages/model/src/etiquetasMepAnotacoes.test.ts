import { describe, expect, it } from 'vitest';
import { CHAVES_ETIQUETAS_MEP, ETIQUETAS_MEP_PADRAO, algumaEtiquetaLigada, createEmptyProject, etiquetasMepDe, migrateProject, serializeProject } from './index.ts';

/* Etiquetas novas da planta elétrica (potência, letra de comando e altura): opcionais, aditivas e desligadas por padrão. */
describe('etiquetas MEP: potência, letra de comando e altura', () => {
  it('padrão: as três categorias novas ficam desligadas e a lista histórica continua com 7 chaves', () => {
    expect(ETIQUETAS_MEP_PADRAO.potencia).toBe(false);
    expect(ETIQUETAS_MEP_PADRAO.letraComando).toBe(false);
    expect(ETIQUETAS_MEP_PADRAO.altura).toBe(false);
    expect(CHAVES_ETIQUETAS_MEP).toHaveLength(7);
    expect(CHAVES_ETIQUETAS_MEP).not.toContain('potencia');
    expect(CHAVES_ETIQUETAS_MEP).not.toContain('letraComando');
    expect(CHAVES_ETIQUETAS_MEP).not.toContain('altura');
  });

  it('cada categoria liga sozinha e só valor true liga (defensivo)', () => {
    const potencia = etiquetasMepDe({ etiquetasMep: { potencia: true } });
    expect(potencia.potencia).toBe(true);
    expect(potencia.letraComando).toBe(false);
    expect(potencia.altura).toBe(false);
    expect(algumaEtiquetaLigada(potencia)).toBe(true);

    const comando = etiquetasMepDe({ etiquetasMep: { letraComando: true } });
    expect(comando.letraComando).toBe(true);
    expect(comando.potencia).toBe(false);
    expect(algumaEtiquetaLigada(comando)).toBe(true);

    const altura = etiquetasMepDe({ etiquetasMep: { altura: true } });
    expect(altura.altura).toBe(true);
    expect(altura.potencia).toBe(false);
    expect(algumaEtiquetaLigada(altura)).toBe(true);

    const invalido = etiquetasMepDe({ etiquetasMep: { potencia: 'sim' as unknown as boolean, letraComando: 1 as unknown as boolean, altura: 0 as unknown as boolean } });
    expect(invalido.potencia).toBe(false);
    expect(invalido.letraComando).toBe(false);
    expect(invalido.altura).toBe(false);
  });

  it('JSON ida e volta mantém as três categorias sem bump de esquema', () => {
    const p = createEmptyProject('t');
    p.settings.etiquetasMep = { potencia: true, letraComando: true, altura: true };
    const volta = migrateProject(JSON.parse(serializeProject(p)));
    expect(volta.schemaVersion).toBe(37);
    expect(etiquetasMepDe(volta.settings)).toEqual(etiquetasMepDe(p.settings));
    expect(volta.settings.etiquetasMep).toEqual({ potencia: true, letraComando: true, altura: true });
  });
});
