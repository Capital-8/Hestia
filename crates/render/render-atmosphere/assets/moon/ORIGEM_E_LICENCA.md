# Mosaico Lunar Público (Albedo e Relevo)

- **Arquivos**: `moon_albedo.png` (1024×512 RGB) e `moon_normal.png` (1024×512 RGB, mapa de normais em espaço tangente gerado a partir do modelo digital de elevação lunar).
- **Origem pública**: mosaico lunar global de domínio público (acervo científico governamental público, conjunto de visualização pública #4720, projeção equiretangular centrada na face visível a 0° de longitude — mapa de albedo em cores em 2K e modelo digital de elevação lunar).
- **Licença**: Domínio Público (uso livre comercial e de redistribuição, sem restrições).
- **Processamento local**:
  - `moon_albedo.png`: redimensionamento para 1024×512 da projeção equiretangular original sem recorte.
  - `moon_normal.png`: cálculo de normais em espaço tangente a partir do modelo digital de elevação lunar com gradiente esférico compensado por `cos(latitude)`.
