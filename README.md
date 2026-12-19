# Pool Mind

![CI](https://github.com/Rubendvb/pool-mind/actions/workflows/ci.yml/badge.svg)

PWA de controle químico e manutenção de piscinas. Registre medições, receba diagnósticos automáticos com dosagens calculadas por volume e gerencie tarefas recorrentes de manutenção.

---

## Funcionalidades

- **Dashboard** — status geral da água com cards de parâmetros (pH, cloro, alcalinidade, dureza), recomendações de correção com botão de aplicação de dosagem, prévia das próximas tarefas e editor de volume da piscina
- **Produtos** — gestão do inventário de produtos químicos, com controle de estoque, categoria, validade, regras de dosagem personalizada e atributos ativos
- **Calculadoras e Utilitários** — central de ferramentas: cálculo exato de volume, simulador de dosagem rápida, conversão de medidas e regra de três simples e composta (com abas)
- **Medições** — histórico completo com formulário de registro e exclusão; campo de dureza opcional
- **Tarefas** — checklist por categoria (piscina, jardim, casa) com frequência recorrente; ao concluir, o banco recalcula automaticamente a próxima data via trigger
- **Insights** — gráficos de evolução dos parâmetros, relatório de aplicações de produtos com custo em R$, relatório de consumo estimado e configuração de notificações push
- **Autenticação** — login e cadastro por e-mail/senha com confirmação; sessão gerenciada via cookie
- **PWA** — instalável no celular, com service worker e manifest configurados

---

## Stack

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 16 — App Router, Server Components, Server Actions |
| Linguagem | TypeScript 5 (strict) |
| Estilo | Tailwind CSS v4 — configuração CSS-first com `@theme` |
| Banco | Supabase (PostgreSQL) com Row Level Security |
| Auth | Supabase Auth — e-mail/senha |
| Gráficos | Recharts |
| Push | Web Push API + VAPID |
| Testes | Vitest |

---

## Pré-requisitos

- Node.js 18+
- Conta no [Supabase](https://supabase.com)

---

## Instalação

```bash
git clone <repo>
cd pool-mind
npm install
```

### Variáveis de ambiente

Copie o arquivo de exemplo e preencha com seus valores:

```bash
cp .env.example .env.local
```

Todas as variáveis estão documentadas em `.env.example` com instruções para cada uma.

Para gerar as chaves VAPID:

```bash
node -e "const wp=require('web-push'); const k=wp.generateVAPIDKeys(); console.log(k)"
```

### Banco de dados

Execute os arquivos de migração no **SQL Editor** do Supabase, em ordem:

```
supabase/migrations/001_initial_schema.sql
supabase/migrations/002_hardness_nullable.sql
supabase/migrations/003_push_subscriptions.sql
supabase/migrations/004_products.sql
supabase/migrations/005_product_dosage.sql
supabase/migrations/006_financial.sql
supabase/migrations/007_performance_indexes.sql
supabase/migrations/008_soft_delete.sql
supabase/migrations/009_product_dosage_rules.sql
supabase/migrations/010_task_once.sql
supabase/migrations/011_security_fixes.sql
supabase/migrations/012_measurements_v2_catalog.sql
supabase/migrations/013_pool_geometry_photos.sql
supabase/migrations/014_treatment_plans.sql
supabase/migrations/015_dosage_rule_tables.sql
supabase/migrations/016_equipment.sql
supabase/migrations/017_multitenancy.sql
supabase/migrations/018_field_service.sql
supabase/migrations/019_erp.sql
supabase/migrations/020_intelligence.sql
supabase/migrations/021_task_pools.sql
supabase/migrations/022_index_hygiene.sql
```

A migration 013 também cria o bucket privado `measurement-photos` no Supabase Storage, com regras que só deixam cada usuário acessar a própria pasta.
A migration 014 cria os planos de tratamento (`treatment_plans`, `treatment_steps`).
A migration 015 adiciona `product_dosage_rules.dose_table` (regra de dosagem em tabela pela leitura, como no rótulo do fabricante).
A migration 016 cria os equipamentos da piscina (`pool_equipment`) e os registros de pressão do filtro, manutenção e horas de bomba (`filter_pressure_logs`, `equipment_maintenance_logs`, `pump_runtime_logs`).
A migration 017 cria organizações (cada usuário ganha uma organização pessoal, inclusive os já existentes), compartilhamento de piscina (`pool_shares`) e convites por link (`pool_invitations`), e reescreve as regras de acesso (RLS) de piscinas, medições, planos, equipamentos e fotos. Ela também cria um gatilho em `auth.users` para criar a organização pessoal no cadastro.
A migration 018 cria a área profissional (empresa, equipe por convite, clientes, imóveis, atendimentos) e o bucket privado `visit-reports` para os relatórios em PDF.
A migration 019 cria o estoque da empresa, os lotes e as movimentações (o estoque atual vira um lote "Estoque inicial"), contratos, custos por atendimento, orçamentos, auditoria e o bucket privado `budget-documents`. Aplique a 019 **junto com a publicação do código da Fase 14**: depois dela, a versão anterior do app não consegue mais salvar a edição de produtos.
A migration 020 cria a cidade da piscina (alertas do clima) e `product_consumption()` (previsão de estoque). Sem ela, o app continua funcionando, mas sem previsão de estoque e sem salvar a cidade.
A migration 021 liga as tarefas à piscina (`tasks.pool_id`): tarefas da piscina ficam visíveis para os membros dela, e as sem piscina continuam pessoais. Tarefas de piscina de quem tem uma só piscina vão para ela. Sem a migration, a tela de tarefas mostra a lista antiga.
A migration 022 só mexe em índices: remove 3 duplicados (cada um tem um gêmeo idêntico, que fica) e cria 3 índices que deixam rápida a exclusão de piscinas com muitas medições. Não altera tabelas nem dados, pode rodar mais de uma vez e é opcional para o app funcionar. O SQL para desfazer está no fim do arquivo.

As variáveis opcionais de clima (`OPEN_METEO_*`) estão explicadas no `.env.example`. A API gratuita da Open-Meteo é só para uso não comercial.

Em seguida, vá em **Authentication → URL Configuration** e adicione às Redirect URLs:

```
http://localhost:3000/auth/callback**
```

O `**` permite o parâmetro `?next=`: quem abre um link de convite sem conta volta para o convite depois de confirmar o e-mail. Em produção, adicione também o endereço publicado (ex.: `https://seu-dominio/auth/callback**`).

**Recuperação de senha.** "Esqueci minha senha" (no login) e "Alterar senha" (em Configurações) enviam um link pelo e-mail. O link passa por `/auth/callback` e abre `/redefinir-senha`, que só troca a senha nos 30 minutos seguintes e no mesmo navegador. Pelo app, uma sessão aberta, sozinha, não troca a senha: a prova de que a pessoa abriu o link é um cookie assinado pelo servidor. Depois da troca, as sessões nos outros aparelhos são encerradas.

- A assinatura usa `AUTH_RECOVERY_SECRET` ou, sem ela, uma chave derivada da `SUPABASE_SERVICE_ROLE_KEY` (a mesma do cron de push). Em produção, uma das duas precisa estar configurada; sem nenhuma, o link abre a página, mas ela só oferece enviar outro link.

- Pelo modelo de e-mail padrão do Supabase, o link só funciona no navegador onde foi pedido. Para funcionar em qualquer navegador (por exemplo, pedido no app instalado no iPhone e aberto no Safari), troque o link do modelo de e-mail **Reset Password** do Supabase Auth por `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/redefinir-senha`. O `/auth/callback` aceita os dois formatos.
- Recomendado: ligar **Secure password change** nas opções do provedor Email do Supabase Auth. Com ela, trocar a senha pela API exige login recente ou reautenticação. Sem ela, qualquer sessão válida pode trocar a senha chamando a API do Supabase direto, sem passar pela tela do app.

---

## Rodando localmente

```bash
npm run dev
```

Acesse `http://localhost:3000`.

---

## Scripts

| Comando | Descrição |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm start` | Servidor de produção |
| `npm test` | Executa os testes (Vitest) |
| `npm run test:watch` | Testes em modo watch |
| `npm run test:coverage` | Relatório de cobertura |
| `npm run test:sql` | Aplica todas as migrations num Postgres em memória (PGlite) e roda os testes de RLS em `supabase/tests/` |
| `npm run lint` | ESLint |

---

## Estrutura de pastas

```
src/
├── app/
│   ├── layout.tsx                  # Root layout — registra o service worker
│   ├── globals.css                 # Tema, paleta ocean-*, glassmorphism
│   ├── middleware.ts               # Proteção de rotas; redireciona para /login
│   ├── auth/callback/route.ts      # Callback de confirmação de e-mail
│   ├── login/                      # Página pública de autenticação
│   ├── api/push/                   # API de push notifications
│   │   ├── subscribe/route.ts      # Salva/remove subscription
│   │   └── notify/route.ts         # Dispara notificações pendentes
│   └── (app)/                      # Rotas protegidas (requer sessão)
│       ├── layout.tsx              # Injeta BottomNav
│       ├── page.tsx                # Dashboard com Suspense streaming
│       ├── produtos/               # Gestão do inventário químico
│       ├── calculadoras/           # Central de ferramentas e utilitários
│       ├── medicoes/               # Histórico e registro de medições
│       ├── tarefas/                # Lista e gestão de tarefas
│       └── insights/               # Gráficos, custos e notificações
│
├── components/
│   ├── ui/                         # Modal, ParameterCard, StatusBadge, Skeleton, CurrencyInput
│   ├── layout/                     # BottomNav, Header, LogoutButton
│   ├── dashboard/                  # ChemicalSection, TasksPreview, DosageCard, CreatePoolForm, ApplyDosageButton, VolumeEditor
│   ├── measurements/               # NewMeasurementButton, DeleteMeasurementButton
│   ├── products/                   # ProductItem, ProductFormButton, DeleteProductButton, ToggleProductButton
│   ├── calculators/                # PoolVolumeCalculator, ConverterCalculator, DosageSandbox, RuleOfThreeCalculator, CompoundRuleOfThreeCalculator, RuleOfThreeTabs
│   ├── tasks/                      # TaskItem, NewTaskButton, CompleteTaskButton
│   ├── insights/                   # ParameterChart, ParameterChartClient, CostReport, ApplicationsReport
│   ├── push/                       # NotificationSetup
│   └── pwa/                        # ServiceWorkerRegister
│
├── lib/
│   ├── chemistry.ts                # buildParameters, calcDosages, overallStatus
│   ├── currency.ts                 # Formatação de moeda (BRL)
│   ├── finance.ts                  # Cálculos de custo de aplicações de produtos
│   ├── mocks.ts                    # Dados estáticos para desenvolvimento
│   ├── calculators/
│   │   └── volume.ts               # Cálculo de volume de piscina por formato
│   ├── __tests__/
│   │   └── chemistry.test.ts       # Testes unitários (Vitest)
│   └── supabase/
│       ├── client.ts               # createBrowserClient (Client Components)
│       ├── server.ts               # createServerClient com cookies (Server Components)
│       ├── queries.ts              # Queries com React cache()
│       └── types.ts                # Tipos TypeScript do schema
│
└── types/
    └── index.ts                    # Pool, Measurement, Task, ChemicalParameter, DosageRecommendation
```

---

## Regras de negócio

### Parâmetros químicos

| Parâmetro | Faixa ideal | Unidade |
|---|---|---|
| pH | 7.2 – 7.6 | — |
| Cloro livre | 1.0 – 3.0 | mg/L |
| Alcalinidade | 80 – 120 | mg/L |
| Dureza | 200 – 400 | mg/L (opcional) |

**Status:** `ok` dentro da faixa; `warning` dentro de ±25% da amplitude; `danger` fora desse limite. Dureza `null` → `unknown`. Status geral: `danger` > `warning` > `ok`.

### Dosagens

Calculadas em `src/lib/chemistry.ts` proporcionalmente ao volume:

| Problema | Produto | Referência |
|---|---|---|
| pH baixo | pH+ Barrilha | 20g / 10.000L por 0,2 de delta |
| pH alto | pH− Ácido Muriático | 20ml / 10.000L por 0,2 de delta |
| Cloro baixo | Triclorado 90% | 10g / 10.000L por 0,5 mg/L |
| Alcalinidade baixa | Bicarbonato de Sódio | 15g / 10.000L por 10 mg/L |

Prioridade `urgent`: delta de pH > 0,4; cloro < 0,5 mg/L ou > 5 mg/L.

> **Nota de Evolução:** As fórmulas descritas acima são **genéricas** (fallback). A plataforma está migrando para **Dosagem Personalizada** baseada no inventário real do usuário (Fase 2 do [ROADMAP.md](./ROADMAP.md)), onde cada cálculo de correção utilizará a concentração e a regra estipulada em cada produto cadastrado.

### Recorrência de tarefas

O trigger `trg_advance_task_due` recalcula `next_due` e redefine `status = 'pendente'` automaticamente ao marcar uma tarefa como `concluida`. Tarefas com `next_due < hoje` são marcadas `atrasada` em memória na query `getTasks()`.

### Notificações push

`POST /api/push/notify` verifica, para o usuário autenticado: tarefas com `next_due <= hoje` e última medição há ≥ 7 dias. Requer subscriptions salvas via `POST /api/push/subscribe`.

---

## Padrões do projeto

## Scripts disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia o servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm run lint` | Lint com ESLint |
| `npm test` | Testes unitários com Vitest |
| `npm run test:coverage` | Testes com relatório de cobertura |
| `npm run gen:types` | Regenera `src/lib/supabase/types.ts` a partir do schema local do Supabase |

> **Importante:** Execute `npm run gen:types` sempre que alterar o schema do banco (migrations). Requer o CLI do Supabase instalado e o projeto rodando localmente (`supabase start`).

---

## Padrões do projeto

**Server vs. Client Components:** páginas são Server Components assíncronos; `"use client"` apenas para estado ou eventos do browser; Server Actions ficam em `actions.ts` junto da rota.

**Cache:** funções de leitura usam `cache()` do React para deduplicação por request; mutações chamam `revalidatePath()`; dashboard usa Suspense para streaming paralelo.

**Tailwind v4:** sem `tailwind.config.js`; configuração via `@theme` em `globals.css`; classes utilitárias `.glass`, `.glass-strong` e `.nav-bar`.

**Tipos:** `src/types/index.ts` para tipos da aplicação (snake_case, alinhados com o banco); `src/lib/supabase/types.ts` para o schema do Supabase (mantidos manualmente).
