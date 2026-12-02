# Painel de visitas

Um painel em `nasck.vercel.app/painel`, só para o Alexandre, mostrando quem visitou o portfólio e os apps: dia, cidade, país, de onde veio, tempo de uso e o que viu. Tudo filtrável.

Decisões do usuário (01/12/2026):
- um Postgres para todos os sites;
- entrar com GitHub, aceitando só a conta `NasckDev`;
- painel dentro do portfólio.

## 1. O que o painel mostra

| Informação | Fonte | Observação |
| --- | --- | --- |
| Dia e hora | Servidor, no recebimento | Mostrado no fuso de Brasília |
| Cidade, estado e país | Cabeçalhos de geolocalização da Vercel (`x-vercel-ip-city`, `x-vercel-ip-country-region`, `x-vercel-ip-country`) | O IP não é guardado |
| Origem | `document.referrer` reduzido ao domínio, mais `utm_*` | Exemplos: linkedin.com, google.com, direto |
| Etiqueta | Parâmetro `?de=` de um link gerado no painel | É o jeito de saber "quem": ver a seção 4 |
| Tempo de uso | Segundos com a aba visível, enviados ao sair (`sendBeacon`) | Aba em segundo plano não conta |
| Páginas e apps | Caminho de cada página vista e o site (portfólio, Garrafão, Coverlist…) | |
| Aparelho | User agent reduzido a tipo, sistema e navegador | O user agent completo não é guardado |
| Eventos dos apps | Exemplos do Garrafão: `escolheu_time`, `compartilhou`, `instalou` | Substitui as métricas próprias do Garrafão v2 |

O nome da pessoa não aparece, porque o site não tem como saber quem é o visitante anônimo. Nada de IP, e-mail ou impressão digital do navegador.

## 2. Como os dados chegam

```
portfólio, Garrafão, Coverlist, demos
   │  script pequeno (nasck-analytics, ~2 KB):
   │   - id aleatório do visitante (localStorage, por site)
   │   - pageview na entrada e em cada troca de rota
   │   - tempo visível, enviado ao esconder ou fechar a aba
   │   - track(evento, dados) para eventos dos apps
   ▼
POST nasck.vercel.app/api/a/collect   (api/a/collect.ts)
   ├─ só text/plain (o que o sendBeacon manda), corpo de no máximo 2 KB
   ├─ origem conferida contra a lista de cada site (CORS só para origens conhecidas)
   ├─ eventos só da lista do site (SITE_EVENTS em api/_analytics/payload.ts)
   ├─ caminho sem query; segmentos com cara de id longo ou token viram ":id"; caracteres de controle removidos
   ├─ robôs descartados pelo user agent; o script não roda em navegador automatizado (navigator.webdriver)
   ├─ limite de 240 envios a cada 10 min e 2 mil por dia por IP (só o hash HMAC, via Upstash) e teto global de
   │  20 mil por dia, que só conta envios de IP dentro do limite; com o Redis fora ou sem configurar, vale um
   │  limite em memória por instância
   ├─ geolocalização pelos cabeçalhos da Vercel
   └─ grava no Postgres: toda alteração exige que a sessão seja do mesmo visitante e do mesmo site,
      e o tempo de uso nunca passa do tempo real desde o início da sessão
```

A revisão de segurança de 01/12/2026 não achou nada crítico. Os ajustes que ela pediu estão nesta lista.

Para o painel, uma regra obrigatória: caminho, origem, utm e propriedades são texto vindo de fora. Devem ser mostrados sempre como texto, nunca como HTML nem como `href`. Num export para CSV, valores que começam com `=`, `+`, `-` ou `@` recebem um `'` na frente.

O contador público de visitas do portfólio (Upstash, `api/visits.ts`) continua como está; o de curtidas (`api/votes.ts`) foi removido em 02/12/2026 porque nenhuma página o usava. O painel é um registro à parte, mais detalhado.

## 3. Banco (Postgres da Marketplace da Vercel)

| Tabela | Conteúdo |
| --- | --- |
| `sites` | Id, nome e origem permitida |
| `visitors` | Id aleatório, site, primeira visita e etiqueta da primeira chegada |
| `sessions` | Visitante, início, fim, segundos visíveis, país, estado, cidade, origem, utm, etiqueta, aparelho, sistema, navegador e página de entrada |
| `pageviews` | Sessão, caminho, horário e segundos visíveis |
| `events` | Sessão, nome, dados (`jsonb`) e horário |
| `tags` | Etiqueta (`recrutadora-acme`), nome legível, nota e data de criação |

- Uma sessão termina depois de 30 minutos sem atividade.
- Os dados brutos ficam guardados por 13 meses. O cron diário da Vercel chama `api/a/purge.ts` (protegido por `CRON_SECRET`), que apaga o que passar disso.
- As migrações ficam em `db/migrations/*.sql` e são aplicadas por `scripts/migrate.ts`:
  - rodam no build de **produção** da Vercel, depois do `verify`;
  - num build de Preview, não fazem nada;
  - as variáveis do banco são sensíveis e não saem pela CLI, por isso a migração não roda localmente.

O mesmo banco atende o Garrafão v2: o "último dado bom" da ESPN e, na fase 3, os palpites. Cada um fica no seu esquema.

## 4. Links com etiqueta

O painel tem um gerador de links. Exemplo: você digita "Recrutadora Acme", e o painel cria `nasck.vercel.app/?de=recrutadora-acme` e copia para a área de transferência.

Quando o link é aberto:
- a sessão fica marcada com a etiqueta;
- o visitante também, então as próximas visitas dele aparecem com o mesmo nome;
- os links do portfólio para os apps carregam a etiqueta, para o Garrafão saber que é a mesma "Recrutadora Acme".

No painel, aparece assim: "Recrutadora Acme · 02/12 14:31 · São Paulo, BR · LinkedIn · 6 min · Início → Projetos → Garrafão".

## 5. Login só seu (GitHub)

1. `/painel` sem sessão mostra o botão "Entrar com GitHub".
2. `/api/painel/login` gera um `state` aleatório, guarda num cookie e redireciona para o GitHub.
3. `/api/painel/callback`:
   - confere o `state`;
   - troca o código pelo token;
   - lê o usuário;
   - aceita só se o id numérico for o da conta `NasckDev`. Pelo id, e não pelo login, porque o login pode ser renomeado.
4. A sessão é um cookie `httpOnly`, `Secure` e `SameSite=Lax`, assinado com HMAC e válido por 7 dias. O token do GitHub é descartado.
5. Toda rota `/api/painel/*` confere o cookie. Sem ele, responde 401 e não mostra nenhum dado.
6. A página `/painel`:
   - leva `noindex`;
   - fica fora do sitemap e do `llms.txt`;
   - é carregada sob demanda, então não pesa no portfólio.

Variáveis na Vercel:
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`: do OAuth App "My portifolio" no GitHub;
- `PAINEL_SESSION_SECRET` (pelo menos 32 caracteres) e `CRON_SECRET`: valores aleatórios;
- `PAINEL_GITHUB_ID`: opcional. O padrão é `179167501`, o id numérico da conta NasckDev;
- `DATABASE_URL`: criada pela integração do Neon.

Código: `api/_painel/session.ts` (cookie assinado), `api/_painel/auth.ts` (login, callback, me, logout) e as rotas em `api/painel/*`.

## 6. Telas do painel

Código da tela: `painel/index.html` (entrada própria do Vite, fora do app principal e sem o script de visitas) e `src/painel/*`. Os dados vêm de uma rota só, `api/painel/dados.ts`:

| Pedido | O que devolve |
| --- | --- |
| `GET ?vista=resumo&de=&ate=&site=&pais=&cidade=&origem=&etiqueta=&aparelho=` | Números, visitas por dia, rankings, páginas, eventos, as 200 visitas mais recentes e as opções dos filtros |
| `GET ?vista=visita&id=` | Linha do tempo da visita e as outras visitas da mesma pessoa |
| `GET ?vista=etiquetas` / `POST ?vista=etiquetas` | Links com etiqueta; criar exige JSON e origem `https://nasck.vercel.app` |

Os filtros viram parâmetros da consulta (`api/_painel/queries.ts`), o período máximo é de 400 dias e tudo roda numa transação só de leitura. Sem a sessão do dono, a resposta é 401.

- **Filtros no topo**, guardados na URL para voltar ao mesmo recorte:
  - período: hoje, 7 dias, 30 dias ou intervalo livre;
  - site/app;
  - país;
  - cidade;
  - origem;
  - etiqueta;
  - aparelho.
- **Números do período:** visitas, visitantes únicos, tempo médio, quantos voltaram e cliques para o portfólio vindos dos apps.
- **Visitas por dia:** gráfico de colunas por site.
- **Onde estão:** ranking de países e cidades.
- **De onde vieram:** origens e etiquetas.
- **O que viram:** páginas e apps mais vistos, com o tempo médio de cada um.
- **Lista de visitas:** uma linha por sessão (quando, onde, origem, etiqueta, tempo e páginas). Ao tocar numa linha, abre a linha do tempo da sessão.
- **Links com etiqueta:** criar, copiar e ver quantas vezes cada um foi aberto.
- **Garrafão:** as 7 métricas do plano do post, cada uma com o período e a definição.

O visual segue o do portfólio: os mesmos tokens, tema claro e escuro, responsivo, e axe sem violações sérias nos testes.

## 7. Privacidade

- O portfólio e os apps ganham um aviso curto no rodapé e no "Sobre": "Este site mede visitas de forma anônima (cidade, país, páginas e tempo), sem cookies de terceiros e sem guardar IP".
- A opção "não me contar" grava `optOut` no aparelho. É ela que você usa nos seus próprios testes.
- Nada é enviado para terceiros.

## 8. Ordem de entrega

1. Criar o Postgres pela Vercel e o OAuth App no GitHub. Esses dois passos são seus; eu guio.
2. Rodar as migrações e criar `api/a/collect` com testes: validação, CORS, robôs, limite de envio e sessão de 30 min.
3. Script `nasck-analytics` no portfólio, com o aviso de privacidade.
4. Login com GitHub e as APIs do painel, com testes de acesso negado.
5. Telas do painel, com testes de componente e E2E com axe.
6. Script nos apps: Garrafão v2 desde a fase 0 e Coverlist.

Os passos 1 a 3 já começam a juntar dados antes do lançamento do Garrafão. Por isso o painel vem primeiro.
