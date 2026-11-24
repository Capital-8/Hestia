//! Escritor OpenEXR scanline (`R`,`G`,`B`,`A` em `f32`, compressão `NONE`) — módulo puro de CPU.
//!
//! Fonte: `SPEC-COLOR-MANAGEMENT §7.2` item 9 (EXR `f32`, sem clamp, sem gama, `chromaticities`
//! Rec.709/D65, gravado antes do tonemap) e T8 (`pico > 1,0` e sem `inf`/`NaN`). O arquivo é o
//! buffer **linear** de entrada, sem tonemap, exposição ou encode: só serializa os pixels.
//!
//! Formato gravado (OpenEXR 2, scanline):
//! - magic `76 2F 31 01`, versão `2` (sem flags);
//! - atributos obrigatórios `channels`, `compression`, `dataWindow`, `displayWindow`, `lineOrder`,
//!   `pixelAspectRatio`, `screenWindowCenter`, `screenWindowWidth`, mais `chromaticities`;
//! - tabela de offsets com uma entrada `u64` por linha (compressão `NONE` ⇒ 1 linha por bloco);
//! - cada bloco: `y` (i32), tamanho dos dados (i32) e as linhas dos canais na ordem alfabética do
//!   cabeçalho (`A`, `B`, `G`, `R`), como o OpenEXR exige;
//! - `1.0 = 1 cd/m²`, sem gama: quem chamar já entrega o buffer linear em `f32`.
//!
//! `NaN` e `±inf` são **recusados** com erro tipado (T8). `ZIPS` não é implementado: exigiria um
//! deflate sem crate nova, então a compressão é sempre `NONE` (arquivos maiores, leitura universal).

use std::fmt;

/// Lado máximo aceito para a imagem, alinhado ao teto de saída do desktop
/// (`SCHEMAS §2.3`, `OUTPUT_MAX_SIDE_DESKTOP`).
pub const LADO_MAXIMO: u32 = 8_192;

/// Número do formato OpenEXR gravado no campo de versão.
const VERSAO_EXR: u32 = 2;

/// Magic number do OpenEXR (`20000630`); em little-endian vira `76 2F 31 01`.
const MAGIC_EXR: u32 = 20_000_630;

/// Cores primárias e branco Rec.709/D65 do atributo `chromaticities` (mesmo default do OpenEXR):
/// `red`, `green`, `blue`, `white`, cada um `(x, y)`.
const CHROMATICITIES_REC709: [f32; 8] = [0.640_0, 0.330_0, 0.300_0, 0.600_0, 0.150_0, 0.060_0, 0.312_7, 0.329_0];

/// Canales na ordem alfabética exigida pelo cabeçalho do OpenEXR, com o componente RGBA de origem.
const CANAIS: [(&str, usize); 4] = [("A", 3), ("B", 2), ("G", 1), ("R", 0)];

/// Erros do escritor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExrError {
    /// Largura ou altura zero/acima de [`LADO_MAXIMO`].
    DimensaoInvalida { largura: u32, altura: u32 },
    /// `rgba` não tem `largura × altura × 4` amostras.
    AmostrasDiferentes { esperado: usize, recebido: usize },
    /// Amostra `NaN` em `rgba[indice]` (T8).
    NaoNumerico { indice: usize },
    /// Amostra `+inf`/`-inf` em `rgba[indice]` (T8).
    Infinito { indice: usize },
}

impl fmt::Display for ExrError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::DimensaoInvalida { largura, altura } => {
                write!(f, "dimensão EXR inválida: {largura}×{altura} (máximo {LADO_MAXIMO} por lado)")
            }
            Self::AmostrasDiferentes { esperado, recebido } => {
                write!(f, "rgba com {recebido} amostras; esperado {esperado}")
            }
            Self::NaoNumerico { indice } => write!(f, "amostra NaN em rgba[{indice}] não pode ir para o EXR"),
            Self::Infinito { indice } => write!(f, "amostra infinita em rgba[{indice}] não pode ir para o EXR"),
        }
    }
}

impl std::error::Error for ExrError {}

/// Serializa `rgba` (linear, `[f32]` RGBA entrelaçado) como um OpenEXR scanline `f32`.
///
/// Não aplica tonemap, exposição nem gama: grava exatamente os valores recebidos. Recusa
/// dimensões fora de faixa, contagem de amostras diferente de `largura × altura × 4` e qualquer
/// `NaN`/`inf` — os três antes de alocar a saída.
pub fn escrever_rgba_f32(largura: u32, altura: u32, rgba: &[f32]) -> Result<Vec<u8>, ExrError> {
    if largura == 0 || altura == 0 || largura > LADO_MAXIMO || altura > LADO_MAXIMO {
        return Err(ExrError::DimensaoInvalida { largura, altura });
    }
    let esperado = (largura as usize)
        .checked_mul(altura as usize)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or(ExrError::DimensaoInvalida { largura, altura })?;
    if rgba.len() != esperado {
        return Err(ExrError::AmostrasDiferentes {
            esperado,
            recebido: rgba.len(),
        });
    }
    for (indice, valor) in rgba.iter().enumerate() {
        if valor.is_nan() {
            return Err(ExrError::NaoNumerico { indice });
        }
        if !valor.is_finite() {
            return Err(ExrError::Infinito { indice });
        }
    }

    let capacidade = 8 + 512 + altura as usize * 8 + altura as usize * (8 + largura as usize * 16);
    let mut saida = Vec::with_capacity(capacidade);
    saida.extend_from_slice(&MAGIC_EXR.to_le_bytes());
    saida.extend_from_slice(&VERSAO_EXR.to_le_bytes());
    escrever_cabecalho(&mut saida, largura, altura);

    let tabela_offsets = saida.len();
    saida.resize(tabela_offsets + altura as usize * 8, 0);
    let mut deslocamentos = Vec::with_capacity(altura as usize);
    for y in 0..altura {
        deslocamentos.push(saida.len() as u64);
        saida.extend_from_slice(&(y as i32).to_le_bytes());
        saida.extend_from_slice(&((largura as usize * 16) as i32).to_le_bytes());
        for (_, componente) in CANAIS {
            for x in 0..largura as usize {
                let indice = (y as usize * largura as usize + x) * 4 + componente;
                saida.extend_from_slice(&rgba[indice].to_le_bytes());
            }
        }
    }
    for (linha, deslocamento) in deslocamentos.iter().enumerate() {
        let inicio = tabela_offsets + linha * 8;
        saida[inicio..inicio + 8].copy_from_slice(&deslocamento.to_le_bytes());
    }
    Ok(saida)
}

/// Cabeçalho completo: atributos na ordem fixa e o byte nulo de fim.
fn escrever_cabecalho(saida: &mut Vec<u8>, largura: u32, altura: u32) {
    let canais = valor_canais();
    escrever_atributo(saida, "channels", "chlist", &canais);
    escrever_atributo(saida, "compression", "compression", &[0]);
    let caixa = valor_caixa(largura, altura);
    escrever_atributo(saida, "dataWindow", "box2i", &caixa);
    escrever_atributo(saida, "displayWindow", "box2i", &caixa);
    escrever_atributo(saida, "lineOrder", "lineOrder", &[0]);
    escrever_atributo(saida, "pixelAspectRatio", "float", &1.0f32.to_le_bytes());
    let mut centro = Vec::with_capacity(8);
    centro.extend_from_slice(&0.0f32.to_le_bytes());
    centro.extend_from_slice(&0.0f32.to_le_bytes());
    escrever_atributo(saida, "screenWindowCenter", "v2f", &centro);
    escrever_atributo(saida, "screenWindowWidth", "float", &1.0f32.to_le_bytes());
    let mut chromaticities = Vec::with_capacity(32);
    for coordenada in CHROMATICITIES_REC709 {
        chromaticities.extend_from_slice(&coordenada.to_le_bytes());
    }
    escrever_atributo(saida, "chromaticities", "chromaticities", &chromaticities);
    saida.push(0);
}

/// Um atributo: `nome\0 tipo\0 tamanho(i32 LE) valor`.
fn escrever_atributo(saida: &mut Vec<u8>, nome: &str, tipo: &str, valor: &[u8]) {
    saida.extend_from_slice(nome.as_bytes());
    saida.push(0);
    saida.extend_from_slice(tipo.as_bytes());
    saida.push(0);
    saida.extend_from_slice(&(valor.len() as i32).to_le_bytes());
    saida.extend_from_slice(valor);
}

/// Valor do atributo `channels`: 4 canais `FLOAT`, `pLinear = 0`, amostragem 1, terminado por `\0`.
fn valor_canais() -> Vec<u8> {
    let mut valor = Vec::with_capacity(CANAIS.len() * 18 + 1);
    for (nome, _) in CANAIS {
        valor.extend_from_slice(nome.as_bytes());
        valor.push(0);
        valor.extend_from_slice(&2i32.to_le_bytes()); // FLOAT
        valor.push(0); // pLinear
        valor.extend_from_slice(&[0; 3]);
        valor.extend_from_slice(&1i32.to_le_bytes()); // xSampling
        valor.extend_from_slice(&1i32.to_le_bytes()); // ySampling
    }
    valor.push(0);
    valor
}

/// Valor de `box2i` para a janela `0,0 … largura-1,altura-1`.
fn valor_caixa(largura: u32, altura: u32) -> Vec<u8> {
    let mut caixa = Vec::with_capacity(16);
    caixa.extend_from_slice(&0i32.to_le_bytes());
    caixa.extend_from_slice(&0i32.to_le_bytes());
    caixa.extend_from_slice(&(largura as i32 - 1).to_le_bytes());
    caixa.extend_from_slice(&(altura as i32 - 1).to_le_bytes());
    caixa
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Leitor mínimo independente do escritor: o teste confere o arquivo como um consumidor faria.
    struct Lido {
        largura: u32,
        altura: u32,
        canais: Vec<String>,
        atributos: Vec<String>,
        compression: u8,
        pixels: Vec<f32>,
    }

    fn le_u32(bytes: &[u8], pos: &mut usize) -> u32 {
        let valor = u32::from_le_bytes(bytes[*pos..*pos + 4].try_into().unwrap());
        *pos += 4;
        valor
    }

    fn le_i32(bytes: &[u8], pos: &mut usize) -> i32 {
        let valor = i32::from_le_bytes(bytes[*pos..*pos + 4].try_into().unwrap());
        *pos += 4;
        valor
    }

    fn le_u64(bytes: &[u8], pos: &mut usize) -> u64 {
        let valor = u64::from_le_bytes(bytes[*pos..*pos + 8].try_into().unwrap());
        *pos += 8;
        valor
    }

    fn le_f32(bytes: &[u8], pos: &mut usize) -> f32 {
        let valor = f32::from_le_bytes(bytes[*pos..*pos + 4].try_into().unwrap());
        *pos += 4;
        valor
    }

    fn le_texto<'a>(bytes: &'a [u8], pos: &mut usize) -> &'a str {
        let inicio = *pos;
        while bytes[*pos] != 0 {
            *pos += 1;
        }
        let texto = std::str::from_utf8(&bytes[inicio..*pos]).unwrap();
        *pos += 1;
        texto
    }

    fn procura<'a>(valores: &'a [(String, Vec<u8>)], nome: &str) -> &'a [u8] {
        &valores
            .iter()
            .find(|(chave, _)| chave == nome)
            .unwrap_or_else(|| panic!("atributo {nome} ausente"))
            .1
    }

    fn le_exr(bytes: &[u8]) -> Lido {
        assert_eq!(&bytes[0..4], &[0x76u8, 0x2f, 0x31, 0x01][..], "magic OpenEXR");
        let mut pos = 4;
        assert_eq!(le_u32(bytes, &mut pos) & 0xff, 2, "versão 2");
        let mut atributos = Vec::new();
        let mut valores: Vec<(String, Vec<u8>)> = Vec::new();
        loop {
            let nome = le_texto(bytes, &mut pos);
            if nome.is_empty() {
                break;
            }
            let tipo = le_texto(bytes, &mut pos);
            let tamanho = le_i32(bytes, &mut pos) as usize;
            valores.push((nome.to_string(), bytes[pos..pos + tamanho].to_vec()));
            pos += tamanho;
            assert!(!tipo.is_empty());
            atributos.push(nome.to_string());
        }

        let canais_bytes = procura(&valores, "channels");
        let mut p = 0;
        let mut canais = Vec::new();
        loop {
            let nome = le_texto(canais_bytes, &mut p);
            if nome.is_empty() {
                break;
            }
            assert_eq!(le_i32(canais_bytes, &mut p), 2, "pixelType FLOAT");
            p += 4; // pLinear + 3 reservados
            assert_eq!(le_i32(canais_bytes, &mut p), 1);
            assert_eq!(le_i32(canais_bytes, &mut p), 1);
            canais.push(nome.to_string());
        }
        let compression = procura(&valores, "compression")[0];
        let caixa = procura(&valores, "dataWindow");
        let mut p = 0;
        assert_eq!(le_i32(caixa, &mut p), 0);
        assert_eq!(le_i32(caixa, &mut p), 0);
        let largura = le_i32(caixa, &mut p) as u32 + 1;
        let altura = le_i32(caixa, &mut p) as u32 + 1;
        assert_eq!(procura(&valores, "displayWindow"), caixa);

        let mut offsets = Vec::with_capacity(altura as usize);
        for _ in 0..altura {
            offsets.push(le_u64(bytes, &mut pos));
        }
        let mut pixels = vec![0.0f32; largura as usize * altura as usize * 4];
        for (linha, offset) in offsets.iter().enumerate() {
            let mut p = *offset as usize;
            assert_eq!(le_i32(bytes, &mut p), linha as i32, "y da scanline");
            let tamanho = le_i32(bytes, &mut p) as usize;
            assert_eq!(tamanho, largura as usize * 16);
            for canal in &canais {
                let componente = match canal.as_str() {
                    "R" => 0,
                    "G" => 1,
                    "B" => 2,
                    "A" => 3,
                    outro => panic!("canal inesperado: {outro}"),
                };
                for x in 0..largura as usize {
                    pixels[(linha * largura as usize + x) * 4 + componente] = le_f32(bytes, &mut p);
                }
            }
            assert_eq!(p, *offset as usize + 8 + tamanho, "bloco da linha {linha}");
        }

        Lido {
            largura,
            altura,
            canais,
            atributos,
            compression,
            pixels,
        }
    }

    const RGBA_2X2: [f32; 16] = [
        0.25, 0.5, 0.75, 1.0, // pixel (0,0)
        1.5, 2.5, 3.5, 0.5, // pixel (1,0)
        4.5, 0.0, 0.125, 0.25, // pixel (0,1) — pico HDR de 4,5
        0.1, 0.2, 0.3, 0.4, // pixel (1,1)
    ];

    #[test]
    fn cabecalho_2x2_bate_com_o_calculo_manual() {
        let bytes = escrever_rgba_f32(2, 2, &RGBA_2X2).expect("escrita");
        // Magic `76 2F 31 01` e versão 2, sem flags.
        assert_eq!(&bytes[0..4], &[0x76u8, 0x2f, 0x31, 0x01][..]);
        assert_eq!(&bytes[4..8], &[0x02u8, 0x00, 0x00, 0x00][..]);
        // Cabeçalho medido à mão: 8 (magic+versão) + 389 bytes de cabeçalho = 397.
        // O byte 396 é o nulo que fecha a lista de atributos.
        assert_eq!(bytes[396], 0);
        // Tabela de offsets: 2 linhas × 8 bytes em 397..413.
        assert_eq!(u64::from_le_bytes(bytes[397..405].try_into().unwrap()), 413);
        assert_eq!(u64::from_le_bytes(bytes[405..413].try_into().unwrap()), 453);
        // Cada bloco: 8 bytes de cabeçalho + 2 px × 4 canais × 4 bytes = 40.
        assert_eq!(bytes.len(), 493);
        assert_eq!(i32::from_le_bytes(bytes[413..417].try_into().unwrap()), 0);
        assert_eq!(i32::from_le_bytes(bytes[417..421].try_into().unwrap()), 32);
    }

    #[test]
    fn leitor_minimo_reproduz_os_dezesseis_valores() {
        let bytes = escrever_rgba_f32(2, 2, &RGBA_2X2).expect("escrita");
        let lido = le_exr(&bytes);
        assert_eq!(lido.largura, 2);
        assert_eq!(lido.altura, 2);
        assert_eq!(lido.compression, 0, "compressão NONE");
        let nomes: Vec<&str> = lido.atributos.iter().map(String::as_str).collect();
        assert_eq!(
            nomes,
            [
                "channels",
                "compression",
                "dataWindow",
                "displayWindow",
                "lineOrder",
                "pixelAspectRatio",
                "screenWindowCenter",
                "screenWindowWidth",
                "chromaticities"
            ]
        );
        let canais: Vec<&str> = lido.canais.iter().map(String::as_str).collect();
        assert_eq!(canais, ["A", "B", "G", "R"]);
        assert_eq!(lido.pixels, RGBA_2X2);
        assert_eq!(lido.pixels[8], 4.5, "pico HDR preservado sem clamp");
    }

    #[test]
    fn recusa_nan_e_infinito_com_erro_tipado() {
        let mut rgba = RGBA_2X2;
        rgba[5] = f32::NAN;
        assert_eq!(escrever_rgba_f32(2, 2, &rgba), Err(ExrError::NaoNumerico { indice: 5 }));
        rgba[5] = f32::INFINITY;
        assert_eq!(escrever_rgba_f32(2, 2, &rgba), Err(ExrError::Infinito { indice: 5 }));
        rgba[5] = f32::NEG_INFINITY;
        assert_eq!(escrever_rgba_f32(2, 2, &rgba), Err(ExrError::Infinito { indice: 5 }));
        assert_eq!(
            ExrError::Infinito { indice: 5 }.to_string(),
            "amostra infinita em rgba[5] não pode ir para o EXR"
        );
    }

    #[test]
    fn recusa_dimensao_e_contagem_invalidas() {
        assert_eq!(escrever_rgba_f32(0, 2, &[]), Err(ExrError::DimensaoInvalida { largura: 0, altura: 2 }));
        assert_eq!(
            escrever_rgba_f32(LADO_MAXIMO + 1, 1, &[]),
            Err(ExrError::DimensaoInvalida {
                largura: LADO_MAXIMO + 1,
                altura: 1
            })
        );
        assert_eq!(
            escrever_rgba_f32(2, 2, &[0.0; 15]),
            Err(ExrError::AmostrasDiferentes { esperado: 16, recebido: 15 })
        );
    }

    #[test]
    fn um_por_um_e_64x64_cabem_sem_estourar_memoria() {
        let um = escrever_rgba_f32(1, 1, &[4.5, 0.5, 0.25, 1.0]).expect("1×1");
        // 8 (magic+versão) + 389 (cabeçalho) + 8 (1 offset) + 8 (bloco) + 16 (4 f32) = 429.
        assert_eq!(um.len(), 429);
        assert_eq!(u64::from_le_bytes(um[397..405].try_into().unwrap()), 405);
        assert_eq!(le_exr(&um).pixels, vec![4.5, 0.5, 0.25, 1.0]);

        let lado = 64u32;
        let total = lado as usize * lado as usize * 4;
        let rgba: Vec<f32> = (0..total).map(|indice| indice as f32 * 0.001).collect();
        let grande = escrever_rgba_f32(lado, lado, &rgba).expect("64×64");
        assert_eq!(grande.len(), 66_957);
        let lido = le_exr(&grande);
        assert_eq!(lido.pixels, rgba);

        // Determinismo: duas escritas do mesmo buffer produzem os mesmos bytes.
        let outra = escrever_rgba_f32(lado, lado, &rgba).expect("64×64 de novo");
        assert_eq!(grande, outra);
    }
}
