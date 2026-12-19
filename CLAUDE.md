# Pool Mind — Contexto do Projeto

PWA de controle químico e manutenção de piscinas. Permite registrar medições dos parâmetros da água, receber diagnósticos automáticos com recomendações de dosagem de produtos, e gerenciar tarefas recorrentes de manutenção (piscina, jardim, casa).

---

## Stack

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 16 — App Router, Server Components, Server Actions |
| Linguagem | TypeScript (strict) |
| Estilo | Tailwind CSS v4 — CSS-first com `@theme` |
| Banco | Supabase (PostgreSQL) com Row Level Security |
| Auth | Supabase Auth — e-mail/senha com callback em `/auth/callback` |
| Deploy | Vercel em `cle1` (Cleveland), mesma área do Supabase (`us-east-2`, Ohio): manter as duas juntas (`vercel.json`) |

---

## Variáveis de Ambiente

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_SITE_URL=http://localhost:3000   # base dos links de e-mail (cadastro e senha); sem ela: VERCEL_PROJECT_PRODUCTION_URL, depois localhost:3000 (`siteUrl()`)
OPEN_METEO_API_KEY= / OPEN_METEO_FORECAST_URL= / OPEN_METEO_GEOCODING_URL=   # opcionais (plano pago)
```

---

## Estrutura de Pastas

```
src/
├── app/
│   ├── layout.tsx                  # Root layout (sem BottomNav)
│   ├── globals.css                 # Tema: paleta ocean-*, status-*, glassmorphism
│   ├── middleware.ts               # Protege todas as rotas; redireciona para /login
│   ├── auth/callback/route.ts      # Troca code por sessão após confirmação de e-mail
│   ├── login/
│   │   ├── page.tsx                # Página pública de login/cadastro
│   │   ├── LoginForm.tsx           # Client Component com toggle login/signup
│   │   └── actions.ts              # signInWithEmail, signUpWithEmail, signOut
│   └── (app)/                      # Route group — rotas protegidas com BottomNav
│       ├── layout.tsx              # Injeta <BottomNav />
│       ├── loading.tsx             # Skeleton do dashboard
│       ├── page.tsx                # Dashboard (Suspense streaming)
│       ├── actions.ts              # createPool (Server Action)
│       ├── medicoes/
│       │   ├── page.tsx            # Histórico de medições
│       │   ├── loading.tsx
│       │   └── actions.ts          # addMeasurement
│       └── tarefas/
│           ├── page.tsx            # Lista de tarefas por categoria
│           ├── loading.tsx
│           └── actions.ts          # addTask, completeTask
│
├── components/
│   ├── ui/
│   │   ├── Modal.tsx               # <dialog> nativo (showModal, top layer, closedby="any")
│   │   ├── ParameterCard.tsx       # Card de parâmetro com barra de progresso
│   │   ├── Skeleton.tsx            # DashboardSkeleton, ListSkeleton
│   │   └── StatusBadge.tsx         # <StatusBadge> e <StatusDot> por ParameterStatus
│   ├── layout/
│   │   ├── BottomNav.tsx           # Nav fixa com links + LogoutButton
│   │   ├── Header.tsx              # Título + subtítulo + action slot
│   │   └── LogoutButton.tsx        # Chama signOut via form action
│   ├── dashboard/
│   │   ├── ChemicalSection.tsx     # Server Component — busca última medição e renderiza parâmetros + dosagens
│   │   ├── TasksPreview.tsx        # Server Component — busca tarefas urgentes
│   │   ├── CreatePoolForm.tsx      # Client Component — onboarding de nova piscina
│   │   ├── DosageCard.tsx          # Lista de recomendações de correção
│   │   └── OverallStatusCard.tsx   # Status geral da água (ok/warning/danger/unknown)
│   ├── measurements/
│   │   └── NewMeasurementButton.tsx  # Client Component — abre Modal com formulário
│   └── tasks/
│       ├── TaskItem.tsx            # Item de tarefa com CompleteTaskButton
│       ├── CompleteTaskButton.tsx  # Client Component — chama completeTask
│       └── NewTaskButton.tsx       # Client Component — abre Modal com formulário
│
├── lib/
│   ├── chemistry/                  # Motor químico v2 (ver seção "Motor Químico v2")
│   ├── mocks.ts                    # Dados falsos (não usados em produção, úteis para testes)
│   └── supabase/
│       ├── client.ts               # createBrowserClient — uso em Client Components
│       ├── server.ts               # createServerClient com cookies — uso em Server Components
│       ├── queries/                # Leituras por domínio + index.ts (com React cache())
│       └── types.ts                # Tipos TypeScript do schema (Database)
│
└── types/
    └── index.ts                    # Pool, Measurement, Task, ChemicalParameter, DosageRecommendation
```

---

## Banco de Dados (Supabase)

### Tabelas

**`pools`** — várias por usuário; a ativa fica no cookie `active_pool_id`
- `id`, `user_id` (quem criou), `organization_id` (preenchido por trigger com a organização pessoal), `name`, `volume` (litros — fonte de verdade das dosagens), `type` (revestimento: vinil/fibra/alvenaria/azulejo/pastilha/pintura/outro), `created_at`
- Geometria: `shape` (rectangular/square/round/oval/free), `length_m`, `width_m`, `diameter_m`, `depth_min_m`, `depth_max_m`, `volume_adjustment_l`, `surface_area_m2`, `installed_at`

**`measurements`**
- `id`, `pool_id`, `ph`, `chlorine`, `alkalinity`, `hardness` (nullable), `total_chlorine`, `cya`, `temperature` (nullable), `notes`, `image_url` (caminho no Storage `measurement-photos/<uid>/<uuid>.jpg`), `measured_at`, `deleted_at`

**`tasks`**
- `id`, `user_id` (quem criou, fixo), `pool_id` (nulo = tarefa pessoal, aparece em todas as piscinas), `title`, `category` (piscina/casa/jardim), `frequency` (unica/diaria/semanal/quinzenal/mensal), `next_due` (date), `status` (pendente/concluida/atrasada), `created_at`
- Com piscina: todos os membros leem, quem tem `write` cria/edita/conclui/exclui (021). `getTasks(poolId)` traz as da piscina + as pessoais

**`organizations`/`memberships`** — organização pessoal de cada usuário (`owner`) + empresas (`kind = business`, criadas por `create_business_organization`); papéis `owner/admin/technician/client`. Escrita só via funções (o nome da empresa é atualizável por dono/admin). Nunca dar o papel `client` a um cliente final: ele leria todas as piscinas da empresa — use `pool_shares` read

**`org_invitations`** (equipe; papéis `admin`/`technician`; hash do token, 7 dias, uso único) · **`clients`** → **`properties`** → `pools.property_id` (CRM da empresa; org copiada por trigger) · **`service_visits`** (atendimento: `scheduled → in_progress → done | cancelled`, check-in/out, medições de chegada/saída, `checklist`, `notes`, `report_path`; org copiada da piscina por trigger)

**`products`** — `organization_id` nulo = pessoal; preenchido = estoque da empresa (equipe lê, dono/admin escrevem). `quantity` (soma dos lotes; nulo = não controlado) e, com estoque controlado, `expiration_date` vêm de **`inventory_lots`** por trigger. **`inventory_movements`** é append-only. Estoque só muda por `add_stock_entry`/`adjust_lot`/`stop_stock_tracking`/`apply_product_usage`

**Financeiro da empresa (só dono/admin)**: `service_contracts` (valor mensal fixo), `org_cost_settings`, `visit_financials` (valores copiados ao concluir), `budgets`/`budget_items` (escritos só por `save_budget`/`set_budget_status`), `audit_log`. Nunca colocar preço ou custo em `service_visits`: técnicos e clientes leem essa tabela

**`pool_shares`** (`pool_id`, `user_id`, `permission` read/write) e **`pool_invitations`** (hash SHA-256 do token, expira em 7 dias, uso único)

### RLS
Todas as tabelas têm RLS ativo. Dados pessoais (tarefas, push, aplicações, produtos sem empresa) por `user_id`; produtos da empresa pelo papel na organização; regras, lotes e movimentações seguem o produto (`can_read_product`/`can_manage_product`). Dados da piscina (piscina, medições, planos, equipamentos, logs, fotos) por `pool_access(pool_id)` → `manage` | `write` | `read` | null (organização ou compartilhamento); policies usam `can_read_pool`/`can_write_pool`/`can_manage_pool` (SECURITY DEFINER, evitam recursão). Testes de RLS: `npm run test:sql` (PGlite + `supabase/tests/*.test.sql`).

### Trigger
`trg_advance_task_due` — ao marcar uma tarefa como `concluida`, recalcula `next_due` e redefine `status = 'pendente'` automaticamente.

### Migrations
Aplicadas pelo SQL Editor do Supabase, em ordem (lista completa no README). Destaques:
- `001_initial_schema.sql` — schema + RLS + trigger
- `011_security_fixes.sql` — RPC `apply_product_usage` segura, idempotência, log append-only
- `012_measurements_v2_catalog.sql` — `measurements.total_chlorine/cya/temperature`, `products.catalog_key`
- `013_pool_geometry_photos.sql` — geometria da piscina, revestimentos novos, bucket privado `measurement-photos`
- `014_treatment_plans.sql` — `treatment_plans` (1 ativo por piscina) e `treatment_steps`; RLS checa posse da piscina/produto; só colunas de execução são atualizáveis (grants por coluna); sem DELETE
- `016_equipment.sql` — `pool_equipment` (tipo e piscina fixos após criar; grants por coluna), `filter_pressure_logs` (sempre em kgf/cm²), `equipment_maintenance_logs`, `pump_runtime_logs` (1 por dia; total somado na view `pump_runtime_totals`, `security_invoker`); RLS checa posse via piscina e o tipo do equipamento; logs append-only (sem UPDATE, só DELETE)
- `018_field_service.sql` — empresa + equipe (`create_org_invitation`/`accept_org_invitation`/`org_members`/`set_org_member_role`/`remove_org_member`), `clients`, `properties`, `pools.property_id`, `service_visits` (técnico só altera o seu ou sem técnico), `visit_applications()`, bucket privado `visit-reports` (`<org>/<visita>.pdf`, só equipe); helpers `is_org_staff`/`is_org_admin`
- `019_erp.sql` — estoque da empresa, lotes/movimentações, `apply_product_usage` por lote (custo calculado no banco, `p_cost` ignorado; grava `pool_id`, `organization_id` e `company_stock`), contratos, custos, orçamentos, `org_visit_costs()`/`org_loose_applications()` (cada aplicação conta uma vez), `audit_log`, bucket `budget-documents` (só admin). UPDATE de `products` por coluna, sem `quantity`: manter igual a `PRODUCT_UPDATABLE_COLUMNS` (testado); sem DELETE
- `021_task_pools.sql` — `tasks.pool_id` (nulo = pessoal), policies por `can_read_pool`/`can_write_pool`, `user_id` fixo (UPDATE por coluna); backfill só de tarefas `piscina` de quem tem exatamente uma piscina
- `022_index_hygiene.sql` — só índices: remove 3 duplicados (só se o gêmeo idêntico existir) e indexa `service_visits.before/after_measurement_id` e `treatment_plans.measurement_id` (parciais, NOT NULL), varridos a cada medição apagada na exclusão de piscina. Idempotente, opcional, rollback no fim do arquivo
- `020_intelligence.sql` — cidade em `pools` (`latitude/longitude/location_label`: tudo ou nada, GRANT próprio, fora do `poolSchema`) e `product_consumption()` (SECURITY INVOKER)
- `017_multitenancy.sql` — organizações (backfill + trigger em `auth.users`), `pools.organization_id`, `pool_shares`, `pool_invitations`, funções de acesso, policies reescritas, RPCs `create_pool_invitation`/`get_pool_invitation`/`accept_pool_invitation`/`pool_members`/`my_pool_access`/`pool_cya_applications`; `apply_product_usage` aceita medição de piscina com `write`

---

## Motor Químico v2 (`src/lib/chemistry/`)

Importado como `@/lib/chemistry`. Módulos:
- `constants.ts` — massas molares e fatores estequiométricos (derivação em comentário)
- `catalog.ts` — produtos de referência com fórmula exata (bicarbonato, barrilha, ácido muriático, bissulfato, cloreto de cálcio, tricloro, dicloro, hipocloritos, ácido cianúrico); `products.catalog_key` vincula o produto do usuário
- `carbonate.ts` — modelo de equilíbrio do carbonato para dose de pH (depende da alcalinidade e do CYA)
- `ranges.ts` — faixas de referência versionadas (`RANGES_VERSION`); dureza por revestimento, cloro mínimo = 7,5% do CYA
- `parameters.ts` — `buildParameters(m, { poolType })`, `overallStatus`, `isIncomplete`
- `dosage.ts` — `calcDosages(m, volume, products, rules, { poolType })`
- `safety.ts` — alertas de CYA, troca parcial de água

Prioridade de fonte da dose: regra do fabricante → fórmula do produto → produto de referência vinculado → concentração do produto → produto de referência padrão.

Etapas: alcalinidade (1) → pH (2, calculado com a TA projetada) → cloro (3) → dureza/CYA (4). Cada recomendação traz `step` e `details` (fórmula, entradas, premissas, alertas, EPI, incerteza, versões).

Cada recomendação traz `effect` (parâmetro corrigido) e `requiresRetest` (dose calculada com valor projetado, ex.: pH com a TA esperada após a etapa 1).

`lsi.ts` — `calcLsi`: índice de Langelier (forma simplificada de pHs) com a alcalinidade de carbonato de `carbonate.ts` (`carbonateAlkalinityPpm`, o CYA reduz o índice), TDS assumido (`TYPICAL_TDS`) e faixa `lsi` em `ranges.ts`. Sem dureza ou temperatura da água → `missing`, sem número. Só informativo (`LsiCard` no Início, texto por revestimento: no vinil/fibra a água levemente corrosiva não fala de rejunte e usa tom neutro): nunca entra na dosagem. A dureza do app é tratada como dureza cálcica

`cya.ts` — `estimateCya`: CYA adicionado por aplicações de tricloro/dicloro/estabilizante desde a última medição de CYA (atribuídas à piscina via `measurement_id`). Só informativo: nunca entra na dosagem. Entradas via `getCyaInputs` (última medição de CYA + aplicações da janela de 180 dias numa só ida ao banco; `estimateCya` descarta o que veio antes da medição)

**Regras:**
- Nunca devolver quantidade sem fórmula e dados suficientes: retornar `amount: 0` + `blockedReason` (ex.: cloro sem % de cloro ativo; produto de pH sem referência/regra; alcalinidade baixa demais para o modelo de pH).
- Valores de pureza padrão, faixas, limites de CYA e o modelo de pH são **referência — validar**. A estequiometria é exata.
- CYA nunca bloqueia: só alerta e sugere cloro não estabilizado.
- Todo produto do usuário (alcalinidade, pH, cloro, dureza, estabilizador) exige a concentração/pureza da embalagem (decisão do usuário 2026-12-05): sem ela → `blockedReason`, mesmo vinculado ao catálogo, e o formulário de produto não preenche o valor típico. Regra do fabricante ou fórmula do produto continuam valendo. Sem produto cadastrado, a referência genérica continua aparecendo. O valor típico do catálogo só serve para essa referência e para a estimativa informativa de CYA (`cya.ts`)

---

## Padrões e Convenções

**Server vs Client:**
- Páginas são Server Components assíncronos por padrão
- Só usar `"use client"` quando há estado, eventos ou hooks do browser
- Server Actions ficam em `actions.ts` junto da página que as usa

**Queries:**
- Sempre via `@/lib/supabase/queries` (pasta `src/lib/supabase/queries/`, um arquivo por domínio + `index.ts`)
- `getPool()` devolve a **piscina ativa** (cookie `active_pool_id`, validado contra as piscinas do usuário; senão a mais antiga). `getPools()` lista todas. Trocar a ativa: `setActivePool` em `src/app/(app)/piscinas/actions.ts`
- Nunca filtrar piscina por `user_id` (piscinas podem ser compartilhadas): RLS limita a leitura; antes de gravar, Server Actions chamam `requirePoolAccess(supabase, poolId, "write" | "manage")` (`src/lib/supabase/access.ts`) — um UPDATE barrado pela RLS afeta 0 linhas sem erro
- Dados da empresa (Fase 13): `requireOrgRole(supabase, orgId, STAFF_ROLES | ADMIN_ROLES)` antes de gravar; páginas `/pro` usam `getProContext()` (`src/lib/supabase/proContext.ts`, empresa ativa no cookie `active_org_id`); leituras da empresa via `forActiveOrg((orgId, userId) => ...)` no mesmo `Promise.all` do `getProContext()` (começa com o id do cookie; o `ProHeader` grava o cookie com `RememberActiveOrg` quando falta)
- Produtos para doses: sempre `productsForPool()`/`getProductsForPool(pool.organization_id)`; `getProducts()` traz só os pessoais e `getVisibleProducts()` traz tudo o que a RLS permite (só para buscar por id). Nunca filtrar produto por `user_id`
- Tabelas com UPDATE por coluna: não usar `upsert` (tentaria alterar a chave); fazer update e, se não alterou nenhuma linha, insert. Listas que somam dinheiro usam `fetchAll` (o PostgREST corta em 1000 linhas)
- UI: `getPoolAccess(poolId)` / `getPoolAccessMap()` + `canWrite`/`canManage` de `@/lib/sharing` para esconder ações; `<SharedPoolNotice>` nas páginas da piscina
- Funções de leitura usam `cache()` do React para deduplicação por request
- Mutações (insert/update) chamam `revalidatePath()` para invalidar o cache
- Desempenho: usuário em leituras via `getCurrentUser()` (`src/lib/supabase/user.ts`, `getClaims()`: local com chaves JWT assimétricas); Server Actions e route handlers continuam com `getUser()`. Consultas independentes sempre no mesmo `Promise.all` (dependente da piscina ativa: `forActivePool((id) => ...)`, que já começa com o id do cookie e só usa o resultado se `getPool()` confirmar a mesma piscina; leituras feitas por componentes abaixo da página: `preloadActivePool`; páginas `/piscinas/[id]/*` e detalhes `[id]` começam tudo pelo id da URL, junto com a checagem; páginas com `ActivePoolSwitcher` já carregam `getPoolAccessMap()` e `getMyOrganizations()` nele, e ele grava o cookie com `RememberActivePool` quando o aparelho não tem um válido). Exceção: em `/plano`, `getCarryOverSteps` roda **depois** de `getActivePlan` (intervalo ácido ↔ cloro)
- `staleTimes.dynamic = 30` (`next.config.ts`): abas vistas há menos de 30 s vêm da memória do navegador. Toda mutação precisa de `revalidatePath()` ou, via `fetch`, de `router.refresh()`

**Validação:**
- Toda Server Action valida a entrada com Zod antes de tocar no banco: `parseForm(schema, formData)` / `parse(schema, valor)` de `src/lib/validation/common.ts`
- Schemas em `src/lib/validation/schemas.ts`; enums espelham os CHECK constraints das migrations
- Retorno de erro continua `{ error: string }` (primeira mensagem do Zod, em pt-BR)
- Erro do banco nunca vai cru para a tela: `dbErrorMessage(error, padrão?)` (`src/lib/supabase/errors.ts`). `RAISE EXCEPTION` das nossas funções (P0001, sempre em pt-BR) passa direto; o resto vira texto genérico e vai para o log. Erros do Supabase Auth: `authErrorMessage` (`src/lib/auth/errors.ts`); no log só `authErrorLog(error)` (código e status, nunca o e-mail)
- Action que devolve dados **ou** erro: declarar o tipo de retorno (`Promise<{ id: string } | { error: string }>`) e checar com `"error" in result`. Sem isso, o tipo inferido depende da ordem dos arquivos e o CI pode falhar com o `tsc` local passando. Conferir com `npx tsc --noEmit --incremental false` (o cache incremental esconde o erro)

**Senha:** recuperação por link (`requestPasswordReset` no login, `sendPasswordResetLink` em `/redefinir-senha`). `/auth/callback` aceita `code` (PKCE, mesmo navegador) e `token_hash` (modelo de e-mail próprio) e, para `next=/redefinir-senha`, grava o cookie httpOnly `pm_recovery` (id do usuário, 30 min, só nesse caminho). `updatePassword` exige esse cookie: sessão sozinha não troca a senha. Depois da troca, `signOut({ scope: "others" })`

**Push:** `/api/push/subscribe` só aceita endpoints dos serviços de push conhecidos (`isAllowedPushEndpoint`; o cron faz POST para eles). O cron só apaga a inscrição com 404/410 do serviço de push. Endpoint inscrito em outra conta → 42501 no upsert → 409, e o cliente renova a inscrição (`003_push_subscriptions.test.sql`)

**Chamadas a `/api` pelo navegador:** sem sessão, o middleware redireciona para `/login` e o `fetch` recebe 200 com HTML. Tratar `res.redirected` (ou resposta que não é JSON) como sessão expirada, nunca como sucesso

**Segurança HTTP:**
- Cabeçalhos (CSP etc.) em `src/lib/security/headers.ts`, aplicados no `next.config.ts`. Toda origem nova acessada **pelo navegador** (fetch, imagem, websocket) precisa entrar na CSP, senão é bloqueada; chamadas feitas pelo servidor não precisam

**Modais:** sempre `Modal` (`<dialog>` nativo). Não travar o scroll do `body` nem criar portal: o top layer e o `overscroll-behavior` do `globals.css` cuidam disso. Em testes com jsdom, chamar `installDialogStub()` (`src/test/dialogStub.ts`)

**Tailwind v4:**
- Cores customizadas definidas em `globals.css` com `@theme { --color-ocean-* }`
- Classes utilitárias: `.glass` e `.glass-strong` para glassmorphism
- Não há `tailwind.config.js` — configuração é toda via CSS

**Tipos:**
- Tipos da app em `src/types/index.ts` (snake_case, alinhados com o schema do banco)
- Tipos gerados do Supabase em `src/lib/supabase/types.ts` (mantidos manualmente)

---

## O que está pendente

Roadmap atual (fases 7–15) e bugs conhecidos em `docs/LEVANTAMENTO_MELHORIAS.md` e `ROADMAP.md`.

Fase 7 ✅ concluída (requer aplicar a migration `011_security_fixes.sql`):
- Cron de push: `GET` exportado, rota liberada no middleware (autentica por `CRON_SECRET`), medições filtradas por usuário
- Middleware: `/auth/callback` e `/sw.js` liberados (confirmação de e-mail e atualização do SW funcionavam só com sessão)
- RPC `apply_product_usage` com `auth.uid()`, `search_path` fixo, idempotência, log append-only; `products.quantity numeric(12,3)`
- Conversão de unidade no débito de estoque; custo calculado no servidor
- Fallbacks químicos estequiométricos; pH sem regra/fórmula do produto → `blockedReason`
- Zod em todas as Server Actions; `queries.ts` separado por domínio

Fase 8 ✅ concluída (requer aplicar a migration `012_measurements_v2_catalog.sql`): motor químico v2 com catálogo de referência — ver seção acima.

Fase 9 ✅ concluída (requer aplicar a migration `013_pool_geometry_photos.sql`):
- Várias piscinas por usuário, seletor no cabeçalho, páginas `/piscinas`, `/piscinas/nova`, `/piscinas/[id]` (exclusão exige digitar o nome)
- Cadastro por formato e medidas: o volume é calculado no servidor (`poolSchema` + `calcPoolGeometry` em `src/lib/calculators/volume.ts`); formato livre = volume manual
- Fotos nas medições: upload direto do navegador para `measurement-photos/<uid>/` (comprimido para 1600 px), exibidas com URL assinada (`getPhotoUrls`); servidor só aceita caminhos da pasta do usuário (`isOwnPhotoPath`)

Fase 10 ✅ concluída (requer aplicar a migration `014_treatment_plans.sql`):
- Plano de tratamento em `/plano`: gerado no servidor a partir da última medição (`createTreatmentPlan`), etapas com snapshot da recomendação. Liberação em `src/lib/treatment/plan.ts` (`stepStates`, com `now` injetado): intervalo da etapa anterior concluída (`retestAfterHours` do catálogo, padrão 2 h), mínimo de 4 h entre ácido e cloro (vale também para etapas de planos anteriores da piscina — `fetchCarryOverSteps` —, para que cancelar/atualizar o plano não burle o intervalo). Etapa com `requires_retest` nunca é aplicada com a dose projetada: pede medição e depois "Atualizar plano". A Server Action `completePlanStep` revalida a regra com o relógio do servidor
- Aplicar etapa usa `applyProduct` (`src/lib/supabase/applications.ts`, compartilhado com o dashboard) com `idempotency_key = step.id`; etapas bloqueadas/redução só podem ser "feito" ou "pular"
- Diagnóstico em `/diagnostico`: árvores declarativas em `src/lib/diagnosis/trees.ts` + interpretador `runDiagnosis` (água verde, turva/metais, cloraminas, oleosidade). Nunca calcula dose: encaminha para o plano. Suspeita de metais → `noShock`
- Dashboard: atalho do plano, link do diagnóstico e card de CYA estimado (`CyaEstimateCard`). Com plano ativo, o "Aplicar" do `DosageCard` vira link para o plano (evita débito duplo)

Fase 11 ✅ concluída (requer aplicar a migration `016_equipment.sql`):
- Equipamentos em `/piscinas/[id]/equipamentos` (bomba, filtro, válvula, tratamento, aquecedor): cadastro, pressão do filtro, manutenções, horas de bomba e tarefas sugeridas (presets viram tarefas normais `piscina`; sem mudar o schema de `tasks`). Actions em `piscinas/[id]/equipamentos/actions.ts` checam posse da piscina/equipamento antes de gravar
- Domínio puro em `src/lib/equipment/`: `calcFiltration` (nominal = menor vazão entre bomba e filtro, otimista; efetiva só com vazão medida — sem fator de perda inventado), `flowFromBucketTest`, `pressureStatus` (alerta com filtro limpo + `BACKWASH_PRESSURE_RISE_KGF`; sem pressão de referência não há alerta), `pumpHours`, catálogo/presets e as 6 posições da válvula. Valores em `references.ts` (`EQUIPMENT_REFS_VERSION`) são **referência — validar**
- `/piscinas/[id]/filtracao` (calculadora + horas de bomba) e `/piscinas/[id]/valvula` (diagrama SVG por posição + alerta fixo "SEMPRE DESLIGUE A BOMBA…"). Detalhes da piscina linkam as três e avisam filtro com pressão alta

Fase 12 ✅ concluída (requer aplicar a migration `017_multitenancy.sql`):
- Compartilhamento em `/piscinas/[id]/compartilhar` (convite por link + WhatsApp, permissão, remover, convites pendentes) e aceite em `/convite/[token]`; membro sai em `/piscinas/[id]`. Middleware/login/callback preservam `?next=` (`safeNextPath`)
- Domínio puro em `src/lib/sharing/` (níveis, mensagens, token, links); actions de compartilhar em `piscinas/[id]/compartilhar/actions.ts`
- Leitor não vê botões de escrita (dashboard, medições, plano, equipamentos); volume só muda com `manage`; estoque é de quem aplica (etapa com produto de outro membro → "Feito")
- Decisões e limites: `docs/LEVANTAMENTO_MELHORIAS.md` §12.1

Fase 13 ✅ concluída (requer aplicar a migration `018_field_service.sql`):
- Área profissional em `/pro` (Hoje, Agenda, Clientes, Equipe), entrada por Configurações e pelo dashboard; convite de equipe em `/pro/convite/[token]`. Seletor de piscina agrupa pessoais / empresa / compartilhadas; `getPool()` cai na piscina pessoal mais antiga
- Domínio puro em `src/lib/fieldService/` (`team`, `agenda` em horário de Brasília, `visit` — máquina de estados `applyVisitEvent` + fila `applySyncResults`/`compactQueue` —, `report`)
- Atendimento `/pro/atendimentos/[id]` (`VisitRunner`): eventos com id do aparelho no IndexedDB (`src/lib/offline/visitQueue.ts`) → `POST /api/v1/service-visits/[id]/sync` (route handler, idempotente, para no primeiro erro). Produtos não entram na fila: correção pelo plano (online). Página guardada no cache do SW (`OFFLINE_CACHE` = `CACHE` do `sw.js`, hoje `pool-mind-v5`; `sw.test.ts` confere)
- Relatório: `POST /api/v1/service-visits/[id]/report` → PDF (`src/lib/reports/visitPdf.tsx`, `@react-pdf/renderer`, Helvetica: sem emoji/setas) no bucket `visit-reports`, link assinado de 7 dias + `wa.me`
- Decisões e limites: `docs/LEVANTAMENTO_MELHORIAS.md` §12.2

Fase 14 ✅ concluída (requer aplicar a migration `019_erp.sql` junto com o deploy):
- Estoque da empresa em `/pro/estoque`; lotes, entradas, contagem/descarte e movimentações em `/produtos/[id]` (pessoal e empresa). Piscina da empresa usa os produtos da empresa (ou os pessoais, enquanto ela não tiver produto ativo)
- `/pro/financeiro` (mês, por cliente, equipe, custos padrão, histórico), `/pro/financeiro/atendimentos/[id]` (custo e preço), `/pro/financeiro/clientes/[id]` (contratos e orçamentos), `/pro/orcamentos` + PDF em `POST /api/v1/budgets/[id]/pdf` (`src/lib/reports/budgetPdf.tsx`)
- Domínio puro em `src/lib/erp/` (`stock`, `budget` — `BUDGET_TRANSITIONS` igual ao SQL, testado —, `profit`, `audit`). Nada é estimado: valor desconhecido fica fora da soma e aparece em `missing`; em branco ≠ zero (usar `DecimalField`, não `CurrencyInput`, quando zero importa)
- Páginas com valores só em `/pro/financeiro` e `/pro/orcamentos` (`NO_STORE` no `sw.js`): as demais podem ficar guardadas no aparelho
- Formulários novos: `useModalForm` e `FormParts` em `components/pro/`
- Decisões e limites: `docs/LEVANTAMENTO_MELHORIAS.md` §12.3

Fase 15 ✅ concluída (requer aplicar a migration `020_intelligence.sql`):
- Domínio puro em `src/lib/intelligence/` (`trend`, `depletion`, `weather`; limites em `references.ts`, **referência — validar**). Nada aqui muda uma dose
- **IA adiada para o futuro (decisão do usuário, 2026-11-29):** explicação do resultado e leitura da foto da fita. Não implementar sem pedido; quando entrar, a IA nunca calcula e os números vêm do motor
- Clima: `src/lib/weather/openMeteo.ts` (API gratuita = uso **não comercial**), `WeatherCard`, local em `/piscinas/[id]`: cidade (`searchCities`) ou aparelho (`getDeviceLocation`, só no clique, arredondado antes de enviar; nome do lugar pela BigDataCloud, **só pelo navegador e com a posição atual**, nunca pelo servidor nem com coordenada salva), salvo por `setPoolLocation`; no Início, `PoolLocationButton` abre o mesmo formulário no `Modal` (`<dialog>` nativo no top layer, por isso o `.glass` não o prende). Manter os créditos na tela
- Previsão de estoque: `getConsumption()` + `forecastAll` em `/insights`, `/produtos`, `/produtos/[id]` e `/pro/estoque`. Tendências em `/insights`
- Decisões e limites: `docs/LEVANTAMENTO_MELHORIAS.md` §12.4

Fases 7–15 e a modernização do front-end concluídas. Tarefas por piscina feitas (requer aplicar a migration `021_task_pools.sql`; antes dela o app mostra a lista antiga). Índice de Langelier feito. O que falta: `ROADMAP.md`, "O que falta".

> Nota: a estrutura de pastas acima está desatualizada. Também existem `calculadoras/`, `produtos/`, `insights/`, `configuracoes/`, `api/push/*`, `components/{calculators,insights,products,push,pwa}`, `lib/chemistry/`, `lib/validation/`, `lib/supabase/queries/`, `app/(app)/piscinas/`, `components/pools/`, `lib/photos*.ts`, `app/(app)/plano/`, `app/(app)/diagnostico/`, `components/{treatment,diagnosis}/`, `lib/treatment/`, `lib/diagnosis/`, `app/(app)/piscinas/[id]/{equipamentos,filtracao,valvula,compartilhar}/`, `app/(app)/convite/[token]/`, `components/{equipment,sharing}/`, `lib/equipment/`, `lib/sharing/`, `supabase/tests/`, `scripts/test-sql.mjs`, `app/(app)/pro/`, `app/api/v1/service-visits/`, `components/pro/`, `lib/fieldService/`, `lib/offline/`, `lib/reports/`, `lib/supabase/proContext.ts`, `lib/erp/`, `app/(app)/produtos/[id]/`, `app/(app)/pro/{estoque,orcamentos,financeiro}/`, `app/api/v1/budgets/` e `lib/{intelligence,weather}/`.
