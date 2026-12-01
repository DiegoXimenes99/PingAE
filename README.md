<div align="center">
  <img src="logo.png" alt="PingAE" width="112" />

  # PingAE

  **Informação local, compartilhada pela comunidade.**

  Um mapa colaborativo para consultar e compartilhar relatos sobre o que acontece perto de você.

  <br />

  ![React](https://img.shields.io/badge/React-interface-149eca?logo=react&logoColor=white)
  ![TypeScript](https://img.shields.io/badge/TypeScript-tipos-3178c6?logo=typescript&logoColor=white)
  ![Supabase](https://img.shields.io/badge/Supabase-dados-3ecf8e?logo=supabase&logoColor=white)
  ![Leaflet](https://img.shields.io/badge/Leaflet-mapa-199900?logo=leaflet&logoColor=white)
</div>

---

## Sobre o projeto

O PingAE organiza relatos geolocalizados em um mapa. As pessoas podem consultar ocorrências, publicar informações, comentar e confirmar ou contestar relatos. Os pings ficam associados a uma região e, conforme a categoria, podem ter prazo de validade ou permanecer ativos até novos relatos e confirmações.

O status é calculado a partir da participação da comunidade. Em geral, são necessários pelo menos 3 participantes e 70% de concordância. Para a categoria **Local perigoso**, o critério é mais rigoroso: pelo menos 5 participantes e 75% de concordância. O ping não expira automaticamente; novos relatos e confirmações ajudam a manter a informação atualizada. Esses sinais não são uma verificação oficial do acontecimento.

## O que dá para fazer

- Consultar pings atuais e históricos no mapa.
- Buscar e filtrar relatos por categoria, texto ou ocorrência.
- Publicar um ping em um ponto ou desenhar uma área no mapa.
- Encontrar relatos semelhantes e associar uma nova contribuição ao mesmo evento.
- Confirmar ou contestar pings e conversar nos comentários.
- Acompanhar prazos, notificações, perfil e contribuições.
- Alternar entre tema claro e escuro.

## Como funciona a localização

A região de referência selecionada no perfil orienta a lista regional. No site, essa lista considera pings em um raio de **7 km** da região. O mapa e a lista são camadas diferentes: o limite da lista não é um raio de exibição do mapa.

Na busca de relatos semelhantes, o banco também considera proximidade e tempo. A distância depende do tipo: áreas usam **350 m**, tiros e ruído de tiros **400 m**, enchentes **300 m** e a maioria dos demais eventos **150 m**. Esses valores servem para sugerir relatos do mesmo evento, não para limitar os 7 km da lista.

## Tecnologias

| Parte | Tecnologia | Uso |
|---|---|---|
| Interface web | React, TypeScript e Vite | Telas, componentes e build do site |
| Mapa web | Leaflet, React-Leaflet e OpenStreetMap | Camadas, marcadores e desenho de áreas |
| Dados e autenticação | Supabase e PostgreSQL | Contas, pings, comentários, votos e regras de acesso |

O front-end conversa com o Supabase pela API. O banco aplica políticas de acesso com **RLS** (*Row Level Security*) e funções SQL para validar ações. Não existe um servidor próprio em Express neste projeto.

## Executar o site localmente

Você precisa de Node.js e npm.

```bash
npm install
```

Crie `.env.local` na raiz com as credenciais públicas do projeto Supabase:

```dotenv
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=SUA_CHAVE_PUBLICAVEL
VITE_MAP_TILE_URL=https://tile.openstreetmap.org/{z}/{x}/{y}.png
```

Inicie o servidor local:

```bash
npm run dev
```

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Configurar o banco

O esquema e as funções estão em [`supabase/setup_ping_rj.sql`](supabase/setup_ping_rj.sql). Em um projeto Supabase vazio, execute o arquivo completo uma vez no SQL Editor. Para atualizar um banco já configurado com a regra especial de Local perigoso, execute uma vez [`supabase/upgrade_dangerous_place_validation.sql`](supabase/upgrade_dangerous_place_validation.sql).

O banco usa autenticação, tabelas relacionais, funções SQL, gatilhos e políticas RLS. A interface usa a chave **publishable**; nunca inclua uma chave `secret` ou `service_role` em arquivos `VITE_*`, no aplicativo mobile ou no repositório.

## Publicar no GitHub Pages

O workflow em [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) compila e publica o site quando há um push para `main`.

1. No GitHub, abra **Settings → Pages** e selecione **GitHub Actions** como fonte.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os valores do projeto Supabase.
3. Envie o código para a branch `main`. O workflow ajusta o caminho-base do Vite conforme o nome do repositório e publica a pasta `dist`.

Essas variáveis são incorporadas ao JavaScript do site e podem ser vistas por quem abrir a página. A chave publishable foi feita para uso no cliente; a proteção dos dados depende das políticas RLS e das funções no banco. Nunca configure uma chave administrativa nessas variáveis.

## Aplicativo mobile

O app Expo para Android/iOS é mantido separadamente e não faz parte deste repositório do site. GitHub Pages publica apenas a versão web; para instalar a versão Android fora do Expo Go, é necessário gerar um build nativo.

## Estrutura do repositório

```text
.
├── src/                         # Interface web e componentes
├── supabase/setup_ping_rj.sql   # Estrutura, funções e políticas do banco
├── .github/workflows/           # Build e publicação no GitHub Pages
└── README.md
```

## Segurança e limites

- Os relatos são sinais comunitários, não confirmação oficial dos fatos.
- RLS limita operações conforme a conta autenticada.
- A chave publicável pode aparecer no código entregue ao navegador; chaves administrativas devem permanecer privadas.
- Relatos expirados vão para o histórico. A falta de atualização não significa que o lugar está seguro.
- O mapa usa tiles do OpenStreetMap com atribuição. Para uso em produção, respeite os termos do provedor de mapas.

---

<div align="center">
  <sub>PingAE — mapa comunitário de relatos locais</sub>
</div>
