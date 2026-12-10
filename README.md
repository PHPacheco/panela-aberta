# Panela Aberta

Panela Aberta é a aplicação web da Unidade 4 de Processamento de Linguagem Natural, desenvolvida por Pedro Pacheco na FURB. A pessoa informa o que tem em casa e recebe uma recomendação principal, até duas alternativas, os ingredientes disponíveis e ausentes e o modo de preparo na própria página.

## Executar e validar no computador

No Windows, dê dois cliques em [abrir_panela_aberta.bat](abrir_panela_aberta.bat). Se o site já estiver rodando, o atalho abre a página no navegador. Para iniciar o servidor, ele usa Node.js 22 ou superior, instala as dependências se necessário e abre a página quando estiver pronta. Mantenha a janela do servidor aberta durante o uso e pressione Ctrl+C para pará-lo.

Para executar pelo terminal, comece pela raiz do repositório:

```powershell
npm ci
npm test
npm run dev -- --port 8788
```

Abra [a prévia local](http://127.0.0.1:8788) e faça a sequência abaixo.

1. Envie **Tenho banana, aveia, cacau e ovos.** A primeira opção por regras é **Panqueca de banana fit**, com 100% dos ingredientes principais. Abra o modo de preparo e confira a estimativa de **298,7 kcal, 16,2 g de proteínas, 37,7 g de carboidratos e 11,3 g de gorduras** por porção.
2. Em **Refinar busca**, informe **Também tenho cebola. Sem leite e com até 10 minutos.** A busca considera os ingredientes anteriores. Abra **Buscas anteriores** para consultar o primeiro resultado. O **Omelete fit** tem estimativa de **135 kcal, 7 g de proteínas, 3,8 g de carboidratos e 10,1 g de gorduras** por porção na versão sem recheio.
3. Clique em **Nova busca** e informe **Tenho leite de coco, mas não tenho leite.** O leite de coco conta como item disponível e o leite comum não.
4. Comece uma nova busca e informe **Tenho glitter e parafuso.** A página deve informar que não encontrou receitas e pedir ingredientes. Repita os passos em uma tela pequena.
5. Abra **Filtros nutricionais por porção**, preencha o máximo de calorias ou o mínimo de proteína e faça a busca. Você também pode escrever **até 400 kcal e pelo menos 20 g de proteína** no campo principal. Os limites combinam com ingredientes e tempo, permanecem nos refinamentos e podem ser removidos apagando os respectivos campos.

No segundo terminal, na raiz do repositório, rode a verificação HTTP enquanto o servidor estiver aberto:

```powershell
npm run verify -- http://127.0.0.1:8788
```

## Usar a chave Gemini da Aula 13

O [Colab da Aula 13](https://colab.research.google.com/drive/1Q6_1C7RiCd7iW4vW_G70n_r04vXE_MPW?usp=sharing) usa o Gemini 3.1 Flash-Lite e chama a chave de `GOOGLE_API_KEY`. Abra a página de chaves do Google AI Studio com a conta que criou a chave, localize o projeto e copie o valor. [Chaves do Google AI Studio](https://aistudio.google.com/api-keys)

1. No Windows, dê dois cliques em [configurar_gemini.bat](configurar_gemini.bat). Ele abre o arquivo local `.dev.vars` no Bloco de Notas, criando-o na primeira execução a partir de [`.dev.vars.example`](.dev.vars.example).
2. Cole a chave entre as aspas de `GOOGLE_API_KEY` e salve com **Ctrl+S**. Guarde o valor no arquivo local, fora do chat e do GitHub.

```dotenv
GOOGLE_API_KEY="COLE_SUA_CHAVE_AQUI"
```

3. Encerre o servidor anterior com **Ctrl+C**, se estiver aberto, e rode [abrir_panela_aberta.bat](abrir_panela_aberta.bat). Abra **Dados da busca** no rodapé e confira se o provedor configurado é o **Gemini 3.1 Flash-Lite**.
4. Use o exemplo **Banana, aveia, cacau e ovos** e clique em **Encontrar receitas**. Volte a **Dados da busca** para conferir o provedor utilizado. **Regras do catálogo** indica que o servidor usou a busca por regras.

O arquivo `.dev.vars` fica fora do Git. Sem a chave, o backend usa o binding `AI` do Workers AI se estiver disponível. [Segredos no desenvolvimento local](https://developers.cloudflare.com/pages/functions/bindings/#secrets)

Em outro terminal na raiz do repositório, confira a coluna `provedor` com o seguinte comando:

```powershell
npm run verify -- http://127.0.0.1:8788 --require-gemini
```

## Publicar e validar a IA no Cloudflare

1. No Cloudflare, abra **Workers & Pages → Pages → Import an existing Git repository** e selecione `PHPacheco/panela-aberta`. Se a integração estiver limitada a repositórios selecionados, autorize o acesso a `panela-aberta` no GitHub. [Integração com GitHub](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)
2. Selecione `main` como **Production branch** e `None` como **Framework preset**. Deixe **Root directory** e **Build command** em branco. Preencha **Build output directory** com `public` e clique em **Save and Deploy**. O Cloudflare encontra a API em `functions/` e ela já inclui o catálogo. [Configuração da compilação](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [Pages Functions](https://developers.cloudflare.com/pages/functions/get-started/)
3. Para usar o Gemini no ambiente **Production**, abra **Settings → Variables and Secrets**, adicione `GOOGLE_API_KEY` como segredo criptografado e faça um novo deploy. Para usar o Qwen, adicione o binding **Workers AI** com o nome `AI` em **Settings → Bindings**. Configure a opção escolhida também em **Preview** se quiser usá-la nas prévias. [Segredos no Pages](https://developers.cloudflare.com/pages/functions/bindings/#secrets) · [Workers AI no Pages](https://developers.cloudflare.com/pages/functions/bindings/#workers-ai)
4. Abra a URL gerada pelo Cloudflare, refaça o roteiro local e confira que a resposta apresenta uma explicação natural em português. Confira também o modo retornado pela rota. Execute este comando substituindo a URL pela sua:

```powershell
npm run verify -- https://SEU-PROJETO.pages.dev --require-gemini
```

O comando compara a primeira receita, a quantidade de ingredientes faltantes e a latência no modo por regras e no modo automático. A opção `--require-gemini` confirma a configuração e exige respostas do Gemini nos cenários com sugestões. Para validar o Qwen, use `--require-ai` e confira `workers-ai` na coluna `provedor`. Guarde a tabela e a URL como evidências da entrega.

Para usar Workers AI durante a execução local, autentique-se com `npx wrangler login` e inicie o servidor com `npm run dev -- --port 8788 --ai AI`. Cada requisição faz até duas chamadas de inferência. Verifique os limites da sua conta e a latência na prévia. [Cloudflare Workers AI](https://developers.cloudflare.com/pages/functions/bindings/#workers-ai)

## Como funciona

A Pages Function `POST /api/chat` importa 120 receitas de um módulo JavaScript gerado a partir do SQLite. A busca reconhece ingredientes normalizados em português, calcula a cobertura de itens principais e aplica as exclusões e o tempo máximo. Se nenhuma receita elegível couber no prazo, o chat avisa e sugere a que tem o tempo de preparo conhecido mais próximo. Preferências como rapidez e baixo custo recebem peso quando a fonte fornece esses dados. O contexto da conversa fica na aba atual e acompanha as requisições.

O Colab da Aula 12 inspira a recuperação de opções antes da geração. A configuração pode selecionar o Gemini `gemini-3.1-flash-lite` da Aula 13 ou o Qwen `@cf/qwen/qwen3.8-27b` pelo Workers AI. O modelo interpreta preferências, corrige erros ortográficos simples e seleciona entre os candidatos elegíveis. O servidor valida o JSON e o ID, e monta os cartões a partir do catálogo. Em caso de falha na geração da resposta, a recomendação por regras continua disponível. [Colab da Aula 12](https://colab.research.google.com/drive/1KTR9f7OeKopyU2Gh7zjW1P6rIR4crfMg?usp=sharing) · [Gemini 3.1 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite) · [Qwen no Workers AI](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/)

## Estimativas nutricionais e atualização do catálogo

As **120 receitas** têm estimativas de energia, proteínas, carboidratos e gorduras. Para cada nutriente, o cálculo multiplica o valor USDA por 100 g pelo peso comestível dividido por 100, soma os ingredientes e divide pelo rendimento da receita. O rendimento informado pode representar unidades inteiras, como pães. O **Salpicão de frango** não informa rendimento e usa uma porção de referência de **200 g**, calculada pela proporção do peso estimado dos ingredientes.

O [mapeamento por receita](scripts/data/nutrition-mapping.json) registra os alimentos da USDA, as gramagens comestíveis e as aproximações. As medidas típicas usam referências domésticas do SR Legacy quando disponíveis, como 50 g para um ovo grande sem casca e 110 g para uma cebola média. Embalagens, quantidades sem peso e preparações compostas podem usar hipóteses culinárias. Cortes com osso têm a parte não comestível descontada. Para bacalhau pesado ainda salgado, foi adotado um fator aproximado de 0,60 entre o peso informado e o equivalente no registro mais seco da USDA. [USDA SR Legacy](https://fdc.nal.usda.gov/download-datasets/) · [Estudo sobre a umidade do bacalhau salgado](https://www.fhf.no/prosjekter/prosjektbasen/901638/)

Os valores variam conforme o tamanho dos ingredientes, a marca, o recheio e o preparo. As fichas identificam as variantes e os itens excluídos, incluindo gordura de fritura quando a absorção é desconhecida. O cálculo não aplica fatores gerais de retenção de nutrientes ou evaporação de álcool. Para restrições alimentares, confira a fonte e os rótulos dos produtos compostos.

O arquivo nutricional inicial veio do CSV oficial da USDA. Os endereços originais das receitas foram recuperados dos HTML salvos e estão em [recipe-sources.json](scripts/data/recipe-sources.json). Para regenerar o catálogo, execute na raiz do site com a pasta `trabalho-pln` ao lado do repositório:

```powershell
python scripts/export_catalog.py
python scripts/validate_nutrition.py
```

Se o SQLite estiver em outro local, use `python scripts/export_catalog.py --database caminho/recipes.sqlite`.

Para atualizar com a API, obtenha sua chave no [FoodData Central](https://fdc.nal.usda.gov/api-guide/) e defina `USDA_API_KEY` apenas no ambiente local. Em seguida:

```powershell
python scripts/usda_nutrition.py
python scripts/export_catalog.py
```

O comando `usda_nutrition.py --sr-legacy-zip caminho/arquivo.zip` também aceita o [CSV oficial de SR Legacy](https://fdc.nal.usda.gov/download-datasets/). O chat em produção usa o catálogo gerado e dispensa chave USDA no Cloudflare.

Use `python scripts/validate_nutrition.py --sr-legacy-zip caminho/arquivo.zip` para comparar os registros usados com o arquivo oficial e recalcular os valores por porção.

## Avaliação da Unidade 4

| Técnica | Uso na aplicação |
| --- | --- |
| LLM | Gemini pela API do Google ou Qwen por Workers AI para interpretação, ordenação e linguagem da resposta. |
| Prompt engineering e saída estruturada | Dois prompts em português com validação dos campos, IDs e limites do texto. |
| RAG e recuperação de informação | Busca lexical no catálogo da disciplina e geração condicionada aos candidatos recuperados. |
| Agentes e integração com ferramentas | A seleção e a consulta aos dados seguem o fluxo fixo implementado na função. |
| Modelos locais ou quantizados | Os Colabs são referência didática. A aplicação usa inferência remota. |
| Multimodalidade | Entrada e saída textuais. |
| Outras técnicas | Normalização lexical, sinônimos, filtros por regras e cálculo de cobertura. |

No Wrangler local, os quatro cenários HTTP recuperaram a panqueca sem itens faltantes, mantiveram contexto e limite de tempo, distinguiram os dois tipos de leite e pediram dados adicionais na ausência de correspondência. A ordenação por IA, a rejeição de IDs inventados e a resposta por regras passaram nos testes com provedores simulados. A comparação com o modelo real e a latência da prévia dependem da execução do roteiro com um provedor configurado.

O desenvolvimento usou Codex para implementação, revisão e testes de catálogo, nutrição, ranking e integração. A página, a tabela de avaliação e a URL de publicação compõem a documentação da demonstração.
