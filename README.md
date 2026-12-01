# Análise Financeira

Site que lê o mercado brasileiro e se atualiza sozinho: previsão de tendência do Ibovespa e de 38 ações, leitura das notícias, buscador de renda fixa por plataforma e montagem de carteira com o percentual de cada aplicação.

## Abas

| Aba | O que faz |
|---|---|
| **Painel** | Previsão do Ibovespa para 4 semanas (Venda forte → Compra forte) com os componentes e o acerto histórico, humor das notícias por dia, setores e ações com sinal mais forte. |
| **Análise com IA** | Aba própria, ao lado do Painel, com um único campo para a chave da API Anthropic (texto visível, para conferir o que foi colado; some na versão privada). **Pergunte à IA:** pergunte em texto livre ("tenho R$ 4.000 para investir por 1 ano: CDB 110%, LCI 92% ou Tesouro Selic, qual rende mais?") ou descreva todas as suas aplicações ("20 mil num CDB a 110% do CDI até 2028, 8 mil na poupança…"); o Claude lê cada uma (saída em JSON validado) e o site calcula e ordena pela mais eficiente (rendimento líquido ao ano), com as suposições da IA e um comentário; dá para levar a lista para o comparador. **Análise da carteira:** o Claude comenta a carteira cadastrada na aba Carteira. |
| **Monte sua carteira → Montar do zero** | Valor, prazo, perfil, plataforma, reserva, teto por ação e objetivo (equilibrado, dividendos ou trade com stop/alvo) → onde aplicar cada percentual, com checagem de risco. Salva em JSON. |
| **Monte sua carteira → Analisar minha carteira** | Importa vários arquivos de bancos diferentes (extrato de conta da XP em PDF, informe de rendimentos da XP, declaração do IRPF em PDF, extrato de posição da B3 em .xlsx, CSV de corretora, carteira salva .json) e cruza tudo numa linha do tempo do patrimônio. Valores podem ser corrigidos e itens apagados; as escolhas sobrevivem a uma nova importação. Cada ponto de atenção leva até o item que precisa de ajuste. Avalia cada investimento (indo bem, manter, abaixo do CDI, avaliar saída), dá nota à carteira contra o perfil, mostra renda passiva e custos, onde colocar um novo aporte e a projeção no prazo. A carteira salva em JSON pode ser reaberta depois para comparar com o mercado de hoje. Análise opcional com o Claude usando a chave do próprio usuário. |
| **Buscador de renda fixa** | Filtra por valor, prazo, plataforma, produto, indexador, isenção, FGC e liquidez. Ordena por qualquer coluna (líquido a.a., taxa, prazo, mínimo…). Mostra a melhor oferta de cada plataforma. |
| **Comparar** | Cadastre as aplicações que está considerando (CDB, LCI, LCA, CRA, CRI, debênture, debênture incentivada, Tesouro Selic, Prefixado e IPCA+, poupança, fundo DI com taxa de administração ou uma taxa líquida qualquer) com o mesmo valor e prazo, e veja qual rende mais: valor líquido no resgate, lucro, rendimento líquido ao ano, ganho acima da inflação, imposto, custos, quanto equivale em CDB e quanto cada uma fica atrás da melhor. Considera IR regressivo, isenções, custódia do Tesouro, come-cotas e carência de LCI/LCA. Uma oferta do buscador também pode ser mandada para cá. |
| **Ações** | Tabela ordenável com retorno, IFR, volatilidade, sinal técnico, humor das notícias, previsão e acerto histórico. Clique numa ação para ver o gráfico e os votos dos indicadores. |
| **Simulador** | A partir de um valor inicial e de um plano (stop, alvo, prazo, ações ao mesmo tempo, custo), analisa as ações, simula as compras e vendas no passado e sorteia 10.000 futuros. Mostra o percentual de ganho ou perda, a comparação com Ibovespa e CDI, as chances de cada ação e todas as operações. Nenhuma ordem é enviada. |
| **Notícias** | Manchetes de 7 dias com filtros por tema, ação e tom, e a tendência que elas indicam. |
| **Juros e câmbio** | Selic, IPCA, dólar e Ibovespa com as projeções do Boletim Focus. |

## Como se atualiza

- **No navegador, ao vivo:** Selic, CDI, IPCA, dólar e Focus vêm do Banco Central a cada carregamento (e a cada 30 min com a página aberta).
- **GitHub Actions** ([.github/workflows/atualizar.yml](.github/workflows/atualizar.yml)): a cada 30 min no pregão e a cada 2 h fora dele, roda `atualizar_dados.py` (Yahoo Finance + InfoMoney + Google Notícias), gera o `dados.js` e publica o site no GitHub Pages. A página aberta recarrega o `dados.js` a cada 10 min.
- Se uma fonte falhar, o script mantém os dados da coleta anterior.
- Opcional: crie o segredo `BRAPI_TOKEN` (token gratuito em brapi.dev) no repositório para ter uma segunda fonte de cotações caso o Yahoo bloqueie o GitHub.

## Ofertas de renda fixa

XP, BTG e as demais plataformas não publicam a prateleira em API aberta (exige login). As ofertas ficam em [ofertas.js](ofertas.js), com taxas de **referência**. Para atualizar para todos: edite o arquivo no GitHub (lápis → salvar); o site republica em ~1 minuto. Para atualizar só no seu navegador: aba Buscador → Gerenciar ofertas.

## Método

- **Sinal técnico** (no estilo do resumo do TradingView): MM10/20/30/50/100/200, IFR 14, estocástico 14, histograma do MACD e momento de 10 dias votam compra/neutro/venda.
- **Previsão de ação** = 70% técnico + 15% notícias da ação + 15% força do setor. **Previsão do Ibovespa** = técnico do índice, amplitude (ações em alta × baixa), notícias, direção dos juros e dólar.
- **Acerto histórico**: o sinal técnico é recalculado em cada pregão dos últimos 2 anos e comparado com o retorno das 4 semanas seguintes, ao lado da referência "sempre alta".
- **Carteira**: método das skills trader-budget (teto por ativo com redistribuição, descarte de fatias abaixo de R$ 100, arredondamento), trader-risk (FGC por emissor, teto, prazo, mínimo, reserva) e trader-rebalance (revisar quando uma classe desviar mais de 5 pontos).
- **Simulador**: método da skill trader-timemachine (v2), adaptado a pregões diários porque o site só tem fechamentos. No passado, o sinal da véspera decide a compra, feita no fechamento do dia, com saída no fechamento que cruzar o stop ou o alvo. Nos futuros, cada dia sorteia um pregão real do período (a mesma data para todas as ações, semente 19), com o stop testado antes do alvo. Não considera IR, dividendos nem rendimento do caixa.
- **Renda fixa**: IR regressivo, isenção de LCI/LCA/CRA/CRI/debênture incentivada, custódia do Tesouro, carência mínima de LCI (12 m) e LCA (9 m), CDI e IPCA futuros pela curva do Focus.

## Versão privada (com a chave do dono)

Igual aos projetos 1 e 1b: esta é a versão **pública** — cada visitante usa a própria chave da Anthropic nas análises com IA. A versão privada fica fora do GitHub, na pasta `23b - Analise financeira (PRIVADO)`: é cópia deste site com um `config.js` que guarda a chave do dono; a página então esconde o campo de chave. Roda só no computador dele (`abrir.bat` sobe um servidor local e antes copia as novidades desta versão com `atualizar-da-publica.ps1`) e busca os dados do mercado do site publicado. Num site estático a chave apareceria para qualquer visitante, por isso ela nunca vai para a internet.

Proteções desta cópia: o `.gitignore` bloqueia `config.js` e o hook `.githooks/pre-commit` recusa qualquer commit com chave `sk-ant-` (ativar num clone novo: `git config core.hooksPath .githooks`).

## Privacidade

Extratos e carteiras são lidos **só no navegador** e guardados no `localStorage`; nada vai para servidor. O `.gitignore` bloqueia `*.pdf`, `*.xlsx`, `*.csv` e `extrato*` para que documentos pessoais nunca entrem no repositório. Os testes usam extratos fictícios.

## Testes

```bash
npm install
npm test        # Jest: leitura de extratos (XP, B3, IR), cálculos (IR, dimensionamento, aporte) e simulador de trades
```
O GitHub Actions roda os testes antes de cada publicação; se algum falhar, o site não é atualizado.

## Rodar localmente

```bash
python atualizar_dados.py   # gera dados.js
```
Depois abra `index.html` no navegador.

Ferramenta de estudo — não é recomendação de investimento.
