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
| Deploy | — (não configurado ainda) |

---

## Variáveis de Ambiente

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_SITE_URL=http://localhost:3000   # usado no emailRedirectTo do signup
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
│   │   ├── Modal.tsx               # Bottom-sheet modal centralizado, z-[60]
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

**`pools`** — uma por usuário (por ora)
- `id`, `user_id`, `name`, `volume` (litros), `type` (vinil/fibra/alvenaria), `created_at`

**`measurements`**
- `id`, `pool_id`, `ph`, `chlorine`, `alkalinity`, `hardness` (nullable), `notes`, `image_url`, `measured_at`

**`tasks`**
- `id`, `user_id`, `title`, `category` (piscina/casa/jardim), `frequency` (diaria/semanal/quinzenal/mensal), `next_due` (date), `status` (pendente/concluida/atrasada), `created_at`

### RLS
Todas as tabelas têm RLS ativo. Cada usuário só acessa os próprios dados.

### Trigger
`trg_advance_task_due` — ao marcar uma tarefa como `concluida`, recalcula `next_due` e redefine `status = 'pendente'` automaticamente.

### Migrations
Aplicadas pelo SQL Editor do Supabase, em ordem (lista completa no README). Destaques:
- `001_initial_schema.sql` — schema + RLS + trigger
- `011_security_fixes.sql` — RPC `apply_product_usage` segura, idempotência, log append-only
- `012_measurements_v2_catalog.sql` — `measurements.total_chlorine/cya/temperature`, `products.catalog_key`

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

**Regras:**
- Nunca devolver quantidade sem fórmula e dados suficientes: retornar `amount: 0` + `blockedReason` (ex.: cloro sem % de cloro ativo; produto de pH sem referência/regra; alcalinidade baixa demais para o modelo de pH).
- Valores de pureza padrão, faixas, limites de CYA e o modelo de pH são **referência — validar**. A estequiometria é exata.
- CYA nunca bloqueia: só alerta e sugere cloro não estabilizado.

---

## Padrões e Convenções

**Server vs Client:**
- Páginas são Server Components assíncronos por padrão
- Só usar `"use client"` quando há estado, eventos ou hooks do browser
- Server Actions ficam em `actions.ts` junto da página que as usa

**Queries:**
- Sempre via `@/lib/supabase/queries` (pasta `src/lib/supabase/queries/`, um arquivo por domínio + `index.ts`)
- Funções de leitura usam `cache()` do React para deduplicação por request
- Mutações (insert/update) chamam `revalidatePath()` para invalidar o cache

**Validação:**
- Toda Server Action valida a entrada com Zod antes de tocar no banco: `parseForm(schema, formData)` / `parse(schema, valor)` de `src/lib/validation/common.ts`
- Schemas em `src/lib/validation/schemas.ts`; enums espelham os CHECK constraints das migrations
- Retorno de erro continua `{ error: string }` (primeira mensagem do Zod, em pt-BR)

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

Próxima: Fase 9 — Piscina completa + múltiplas piscinas.

> Nota: a estrutura de pastas acima está desatualizada. Também existem `calculadoras/`, `produtos/`, `insights/`, `configuracoes/`, `api/push/*`, `components/{calculators,insights,products,push,pwa}`, `lib/chemistry/`, `lib/validation/` e `lib/supabase/queries/`.
