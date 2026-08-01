# App CIOT — Vinculação e Geração de CIOT (Manifestos Unidocs)

Aplicativo **100% offline** (HTML + JS + localStorage) para semi-automatizar a
vinculação/geração do CIOT aos manifestos de carga no sistema interno Unidocs.

## Como usar

1. Dê **duplo-clique em `index.html`** (abre no Chrome/Edge/Firefox).
2. No **Dashboard**, importe os 3 arquivos:
   - **CSV de CIOT** → `ciot3007 (1).csv`
   - **CSV de Manifestos (PCD)** → `PCD3007.csv` (dados de placa/motorista do Unidocs)
   - **Motoristas (QLP)** → `QLP 14.07.2026.xlsx` (relação de empregados com CPF)
3. Vá em **Mapas** e use os filtros.

## Fluxo de trabalho

Após carregar o CSV de CIOT, a tela **Mapas** mostra **2 abas**:

### Aba 1 — CIOTs Gerados (status = `success`)
- Tabela com: **Mapa, Placa, Nº do CIOT, Nome do Motorista, CPF do Motorista, Valor, Fora Maceió**.
- **Ordenação automática**: os mapas com **entregas fora de Maceió** sobem para o
  topo (mais entregas fora primeiro) — são os prioritários para vincular no Unidocs.
- Coluna **Fora Maceió**: badge `X de Y fora` + lista de **todas as cidades de
  entrega com a quantidade** (ex.: `Rio Largo (13)`, `Maceió (10)`); cidades fora
  de Maceió destacadas em amarelo. Dados extraídos do payload.
- **Lista suspensa** para trocar o motorista (pela lista do QLP, se carregado);
  o **CPF atualiza automaticamente**.
- O CPF também pode ser digitado/editado manualmente.
- Botão **Exportar CSV p/ vinculação** — gera CSV com
  `note_id, ciot_number, placa, nome_motorista, cpf_motorista, valor`
  para colar/importar no Unidocs.
- Para vincular no Unidocs você usa o **Nº do CIOT** + **CPF do motorista**.

> As alterações de motorista/CPF ficam salvas em `ciot_overrides` e são
> aplicadas também na aba CIOT Manual e no CSV de vinculação.

### Aba 2 — CIOT Manual (status ≠ `success`, "veículo spot")
- Lista compacta dos mapas com erro.
- Botão **Preencher** abre o formulário completo (layout do modelo V2) com
  todos os campos pré-preenchidos a partir do `payload` do CSV:
  - CDD, TIPO DOCUMENTO, VALOR, DATA INICIO
  - NOME/CNPJ/RNTRC DONO DO CAMINHAO
  - NOME MOTORISTA + CPF (select do QLP + campo livre)
  - PLACA, EIXOS, TIPO DE PAGAMENTO, PESO CARGA
  - DESTINATARIO FINAL + CNPJ/CEP/LAT/LONG
  - ORIGEM + até 41 DESTINOS (CEP/Lat/Long)
- **Salvar Rascunho** a qualquer momento.
- Gere o CIOT no portal da ANTT, cola o número → **Marcar como Gerado**.
- Agora o mapa fica com status **CIOT gerado** e pode ser **Vincular** no Unidocs.

## Dados armazenados (localStorage)

| Chave | Conteúdo |
|---|---|
| `ciot_mapas` | Dados do CSV de CIOT (36 mapas, incl. payload JSON) |
| `ciot_manifestos` | Manifestos do PCD |
| `ciot_motoristas` | Funcionários do QLP (CPF normalizado) |
| `ciot_manual` | Rascunhos/CIOTs manuais gerados |
| `ciot_vinculacoes` | Registros de vinculação no Unidocs |
| `ciot_overrides` | Motoristas/CPFs alterados na aba CIOTs Gerados |

> O volume é pequeno (~100-200 KB), dentro do limite de 5 MB do localStorage.
> Se futuramente for necessário SQLite, basta trocar a camada `DB` no `app.js`.

## Backup

- **Exportar backup (.json)** — baixa um arquivo com todos os dados.
- **Importar backup (.json)** — restaura os dados em outro navegador/PC.

## Relatórios

- **CSV — todos os mapas** (com status processado pelo app).
- **CSV — CIOTs manuais** (rascunhos/gerados).
- **JSON — backup completo**.

## Estrutura de arquivos

```
app_ciot/
├── index.html          # UI do app
├── app.js              # Lógica (parsers, localStorage, telas, impressão)
├── app.css             # Estilos
├── lib/
│   ├── papaparse.min.js
│   └── xlsx.full.min.js
└── (seus arquivos de dados)
```

## Observações

- O **PCD3007.csv** está em codificação Windows-1252 — o app detecta e decodifica.
- O `<meta name="format-detection">` no HTML evita que o navegador transforme
  valores como `R$ 54.770,00` em links (cor azul/sublinhado).
- Os mapas `warning` são "veículo spot" (sem placa no CSV) — o app usa a placa do
  PCD e destaca divergências.
- A geração do CIOT e a vinculação no Unidocs continuam **manuais** (feitas por
  você); o app apenas organiza, pré-preenche e registra o resultado.
