# Pool Mind — Roadmap Técnico e Funcional

## Visão geral do produto

Pool Mind é uma plataforma inteligente para controle químico e automação da manutenção de piscinas. Seu diferencial é abandonar cálculos genéricos e adotar cálculos reais baseados nos produtos específicos do usuário, com gestão financeira (custos reais de aplicação), automação e UX mobile-first (PWA).

## Estratégia de evolução

A evolução se dará em fases incrementais, priorizando:

1. **Modelagem de domínio (Produtos):** integrar estoque real aos cálculos.
2. **Inteligência química e financeira:** cálculos por produto, apuração de custos reais.
3. **Ferramentas utilitárias:** calculadoras de volume e dosagem rápida.
4. **Insights e automação:** relatórios avançados, alertas e integrações futuras.
5. **Estabilidade e polish:** fechar gaps de UX, bugs e qualidade antes de crescer.
6. **Features de retenção:** edição, alertas, notificações automáticas, exportação.
7. **Inteligência:** IA, tendências, Langelier, múltiplas piscinas.
8. **SaaS / Crescimento:** modo profissional B2B, OCR, gamificação, monetização.

Stack: **Next.js 16 (App Router), Server Actions, Supabase (RLS), TypeScript strict, Tailwind v4.**

---

## Roadmap por Fases

### ✅ Fase 1 — Produtos Inteligentes e Estoque

_Integrar o estoque de produtos físicos do usuário na plataforma._

- CRUD completo de produtos (tela `/produtos`)
- Atributos base: categoria química, concentração, validade, estoque, fabricante
- Ativar/Inativar produtos
- Tabela `products` com RLS restrito ao `user_id`

---

### ✅ Fase 2 — Dosagem Personalizada por Produto

_O grande diferencial técnico: cálculos baseados nas regras de cada produto._

- Campos de dosagem no produto: `dosage_reference_amount`, `dosage_reference_liters`, `dosage_effect_value`, `dosage_effect_type`
- `calcDosages` utiliza fórmula real do produto; fallback genérico com ajuste por concentração
- Resultados precisos: "Adicione 48g do seu Cloro HTH 90%"

---

### ✅ Fase 3 — Inteligência Financeira e Consumo

_Transformar dados químicos em inteligência financeira._

- Atributos de preço nos produtos: `price`, `price_unit`, `package_quantity`
- Tabela `product_applications` (log imutável)
- RPC `apply_product_usage`: valida posse, debita estoque e insere log atomicamente
- `ApplyDosageButton` na dashboard para registrar aplicação com custo calculado
- `ApplicationsReport` em Insights com histórico real de aplicações e total gasto

---

### ✅ Fase 4 — Calculadoras e Utilitários

_Ferramentas essenciais para o dia a dia sem sair do app._

- `/calculadoras/piscina`: volume para retangular, redonda e oval (profundidade média ou variável)
- Conversão de unidades (L/m³)
- Regra de três simples e composta (com abas)
- Simulador de dosagem sandbox (sem salvar)
- `VolumeEditor` no dashboard para atualizar volume diretamente
- Botão "Usar este volume" na calculadora que salva no pool

---

### ✅ Fase 5 — Estabilidade e Polish

_Fechar os gaps da versão atual antes de adicionar novas features._

#### Bugs críticos

- [x] Validar `volume > 0` antes de chamar `calcDosages` — banner de aviso em `ChemicalSection`
- [x] Tratar `hardness = 0` como `null` (unknown) — corrigido em `chemistry.ts`
- [x] Limpar push subscription no logout — `LogoutButton` chama `DELETE /api/push/subscribe` antes de `signOut`
- [x] Comparação de datas de tarefas com timezone — `getTasks` usa `Intl.DateTimeFormat` com `America/Sao_Paulo`
- [x] `CompleteTaskButton` não tratava erro retornado por `completeTask` — corrigido
- [x] `DosageSandbox` já recebia produtos como prop (confirmado); `ApplyDosageButton` já exibia erros da RPC

#### UX — Quick Wins

- [x] **Toast de feedback** — `ToastProvider` no layout; `useToast` em todos os componentes de mutação
- [x] **Botão de submit com loading** — já implementado na maioria; `CompleteTaskButton` tem spinner
- [x] **Estado vazio com CTA** — já implementado em medições, tarefas e produtos
- [x] **`measured_at` editável** — campo `datetime-local` no formulário de nova medição
- [x] **Confirmação de exclusão** — já padronizada com `Modal` em medições e produtos

#### Arquitetura

- [x] **Retorno de erro nas Server Actions** — já implementado na maioria; `CompleteTaskButton` corrigido
- [x] **`error.tsx`** — criado em `(app)/error.tsx` (cobre todas as subrotas do grupo)
- [x] **Separar `queries.ts`** por domínio — feito na Fase 7 (`src/lib/supabase/queries/`)
- [x] **Script `gen:types`** — `npm run gen:types` adicionado ao `package.json`

#### Acessibilidade

- [x] `aria-label` e `aria-current` em cada link do `BottomNav`
- [x] `StatusDot` com `role="img"` e `aria-label` por status
- [x] Focus trap no `Modal` — implementado com `useRef` + interceptação de `Tab`; `role="dialog"` e `aria-modal` adicionados

#### Banco

- [x] Migration `007_performance_indexes.sql` — índices compostos em `measurements`, `tasks` e `product_applications`

---

### ✅ Fase 6 — Features de Retenção

_Funcionalidades que aumentam o uso contínuo e reduzem o churn._

#### Medições e tarefas

- [x] **Edição de medições** — `EditMeasurementButton` abre modal com `defaultValues`; salva via `editMeasurement` action
- [x] **Edição de tarefas** — `EditTaskButton` em `TaskItem`; `updateTask` action com revalidação de `/tarefas` e `/`
- [x] **Notas de medição exibidas** no histórico — já exibidas como texto truncado na linha de data/status

#### Estoque e alertas

- [x] **Banner de estoque baixo** — alerta visual em `/produtos` com lista de nomes; thresholds: ≤1 para kg/L, ≤500 para g/ml
- [x] **Lista de compras automática** — `ShoppingListButton` gera lista formatada e copia para clipboard via `navigator.clipboard`
- [x] **Notificações push automáticas via cron** — `vercel.json` com schedule `0 11 * * *` (08:00 BRT); `/api/push/notify` verifica `Authorization: Bearer CRON_SECRET`; modo cron usa `createAdminClient()` e processa todos os usuários

#### Dashboard

- [x] **Medição Rápida no dashboard** — `NewMeasurementButton` substituiu o emoji 🌊 no `action` slot do Header

#### Banco

- [x] **Soft delete** em `measurements` e `products` — migration `008_soft_delete.sql`; `deleteMeasurement` e `deleteProduct` fazem `UPDATE deleted_at = now()`; queries filtram `WHERE deleted_at IS NULL`
- [x] **`createAdminClient`** — cliente Supabase com service_role para uso em cron routes

#### Cleanup

- [x] **`CostReport.tsx` removido** — era dead code; `ApplicationsReport` já cobre o mesmo propósito

#### Pendente (adiado)

- [ ] **Relatório PDF mensal** — não feito (o PDF da Fase 13 é só do atendimento da empresa)
- [x] **Idempotência na RPC `apply_product_usage`** — `idempotency_key` (migration 011, Fase 7)

---

### Fases 7–15 — Alinhamento com a especificação SaaS (2026-11-28)

_Detalhamento completo, bugs, modelo de dados, motor químico v2 e critérios de aceite em [`docs/LEVANTAMENTO_MELHORIAS.md`](docs/LEVANTAMENTO_MELHORIAS.md)._

| Fase | Conteúdo | Depende de | Complexidade |
|---|---|---|---|
| 7 — Correções e segurança ✅ | Cron GET + filtro por usuário, RPC `apply_product_usage` com `auth.uid()`, conversão de unidades no débito de estoque, idempotência, fallbacks químicos incorretos, Zod, `queries.ts` por domínio | — | Baixa |
| 8 — Motor químico v2 ✅ | `src/lib/chemistry/` determinístico, fórmulas estequiométricas, bloqueio sem ficha técnica, faixas versionadas, catálogo de produtos, aviso legal | 7 | Alta |
| 9 — Piscina completa + multi-piscina ✅ | Geometria persistida, seletor de piscina, detalhes, fotos, onboarding | 7 | Média |
| 10 — Plano de tratamento + diagnóstico ✅ | Plano passo a passo com temporizadores, árvores de diagnóstico, controle de CYA (migration 014) | 8 | Alta |
| 11 — Equipamentos e hidráulica ✅ | Equipamentos, filtração nominal × efetiva, válvula seletora, pressão e retrolavagem, horas de bomba, tarefas sugeridas (migration 016) | 9 | Média |
| 12 — Multi-tenant ✅ | Organização pessoal, papéis (estrutura), compartilhamento de piscina por convite com permissão de leitura/edição, RLS reescrita e testada (migration 017) | 9 | Alta |
| 13 — B2B campo ✅ | Empresa e equipe por convite, clientes e imóveis, agenda, atendimento em campo offline, relatório PDF + WhatsApp (migration 018) | 12 | Alta |
| 14 — ERP ✅ | Estoque da empresa com lotes e movimentações, contratos, custo da visita, orçamentos com PDF, rentabilidade por mês/cliente/equipe, auditoria (migration 019) | 13 | Alta |
| 15 — Inteligência ✅ | Tendências, previsão de estoque e clima (migration 020). IA (explicação do motor e leitura da foto da fita) adiada para o futuro | 10 | Média |

---

### Depois da Fase 15 — Modernização do front-end

_Auditoria de 2026-11-28 com a skill [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) (`legacy-scan` + guia `dialog`). Só entra depois das fases 13–15; até lá, código novo de interface já segue a skill, e o código antigo fica como está._

- [x] **`Modal` → `<dialog>` nativo** (`src/components/ui/Modal.tsx`, 14 usos) — abrir com `showModal()`; remover `role="dialog"`, `aria-modal`, armadilha de foco manual, handler de `Esc` e `overflow-hidden` no `body` (o navegador já cuida de foco, camada superior, `Esc`/voltar e devolve o foco a quem abriu); usar `overscroll-behavior: contain` no dialog. Testar no celular
- [x] **Autocomplete no login** (`src/app/login/LoginForm.tsx`) — senha com `current-password` no login e `new-password` no cadastro; e-mail com `email` (gerenciadores de senha preenchem e salvam)
- [x] **Scrollbar padrão** (`src/app/globals.css`) — `scrollbar-width`/`scrollbar-color` (o Firefox ignora `::-webkit-scrollbar`); manter as regras `-webkit-` dentro de `@supports not (scrollbar-color: auto)`
- [x] **Enter seguro para IME** (`src/components/dashboard/VolumeEditor.tsx`) — ignorar o Enter quando `isComposing` (teclados CJK)

- [x] **Cabeçalhos de segurança** (`src/lib/security/headers.ts`) — CSP (`frame-ancestors 'none'`, Supabase e BigDataCloud em `connect-src`), `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (localização só no app) e HSTS. Pendente: scripts com nonce

_Feito em 2026-12-05. Modal: fecha também ao tocar fora (`closedby="any"`, com fallback para o Safari) e o título virou `<h1>`; o `PoolLocationButton` não precisa mais de portal. Testar no celular (Android e iPhone)._

Descartados na auditoria: `toSorted()`/`toReversed()` (o `tsconfig` mira ES2017 e o Next suporta Firefox 111, sem esses métodos) e toast com `popover` (o atual já usa `aria-live`). O `legacy-scan` cobre ~20% dos guias: rodar de novo antes de começar.

---

### Backlog anterior — Inteligência (absorvido pelas fases 8–15)

_Tornar o app preditivo e contextual._

#### IA química

- [ ] _(adiado: IA)_ **Diagnóstico por IA (Claude API)** — botão "Explicar situação da piscina" que gera análise em linguagem natural: estado atual, causas prováveis, plano de ação passo a passo
- [ ] _(adiado: IA)_ **Sugestão inteligente de correção** — IA considera produtos em estoque ao recomendar (ex: "Você tem Cloro HTH, use 48g antes do tratamento de pH")

#### Análise de dados

- [x] **Linha de tendência no gráfico** (Fase 15) — regressão linear simples indicando se parâmetro está subindo ou descendo
- [x] **Previsão de esgotamento** (Fase 15) — "Com base no consumo médio, seu cloro acaba em ~X dias"
- [x] **Índice de Saturação de Langelier (ISL)** — feito em 2026-12-05 (ver "O que falta"); cálculo avançado de equilíbrio (pH + alcalinidade + dureza + temperatura + TDS); ISL ideal: −0.3 a +0.3

#### Contexto externo

- [x] **Integração climática** (Fase 15) — Open-Meteo API (gratuita) para alertar quando temperatura alta vai acelerar consumo de cloro

#### Múltiplas piscinas

- [x] **Suporte a múltiplas piscinas por usuário** (Fase 9) — seletor de piscina ativa e cookie `active_pool_id`. Falta ligar as tarefas à piscina (ver "O que falta")

#### Performance

- [ ] **Paginação por cursor** no histórico de medições e aplicações
- [ ] **Views materializadas** no Supabase para médias mensais e total de gastos (atualizadas via trigger)
- [ ] **Downsampling no gráfico** — média diária quando houver mais de 30 medições
- [x] **Offline cache** no service worker — páginas em network-first com cópia no aparelho (`public/sw.js`), não Stale-While-Revalidate

#### Qualidade

- [x] **Testes de `finance.ts`** — cálculo de custo por unidade (lógica de dinheiro crítica)
- [x] **Testes de `calculators/volume.ts`** — fórmulas geométricas para cada formato de piscina
- [x] **Separar `chemistry.ts`** — motor v2 em `src/lib/chemistry/` (Fase 8)
- [x] **Constantes de dosagem nomeadas** — `chemistry/constants.ts` e `catalog.ts` (Fase 8)

---

### Backlog anterior — SaaS / Crescimento (absorvido pelas fases 12–15)

_Oportunidades de monetização e expansão de mercado._

#### OCR e automação de entrada

- [ ] _(adiado: IA)_ **OCR de fita de teste** — usuário fotografa a fita; app usa Vision API (Google ou Claude multimodal) para ler valores de pH/cloro automaticamente e pré-preencher o formulário

#### Modo profissional (B2B)

- [x] **Gestão multitenancy para piscineiros** (fases 13–14) — clientes, atendimentos, relatório PDF por WhatsApp e financeiro. Falta o envio do relatório por e-mail
- [ ] **Planos de assinatura** — mensal/anual por número de piscinas gerenciadas (Stripe)

#### Social e retenção

- [x] **Compartilhamento familiar** (Fase 12) — convidar outro usuário para co-gerenciar a mesma piscina (sistema de invites + modelo de permissão)
- [ ] **Gamificação** — badges por consistência: "30 dias com água ideal", "Nunca perdeu tarefa em 3 meses", "Químico Expert"; histórico de conquistas

#### Ecossistema

- [ ] **Marketplace afiliados** — ao recomendar produto não disponível em estoque, exibir link de compra (Amazon/Mercado Livre) com comissão de afiliado
- [ ] **API pública + Webhooks** — endpoint para apps de terceiros consultarem estado da piscina e receberem alertas; base para assistentes de voz e automação residencial
- [ ] **IoT e sondas automáticas** — webhook aberto para sondas de pH/ORP/cloro (Flipr, Violet, PoolLab) enviarem leituras automaticamente

---

## O que falta (2026-12-05)

_Fases 1–15 e a modernização do front-end concluídas. Uso atual: pessoal. Detalhes em [`docs/LEVANTAMENTO_MELHORIAS.md`](docs/LEVANTAMENTO_MELHORIAS.md)._

### Uso pessoal (em ordem)

- [x] **Tarefas por piscina** (migration 021) — tarefa ligada à piscina ativa ou pessoal ("Sem piscina", aparece em todas); membros da piscina veem, quem edita a piscina altera; tarefas de equipamento vão para a piscina do equipamento. O push diário continua contando só as tarefas que a pessoa criou
- [x] **Índice de Saturação de Langelier** (`src/lib/chemistry/lsi.ts`, card no Início) — mostra se a água corrói ou incrusta (pH, alcalinidade de carbonato, dureza cálcica, temperatura da água). Sem dureza ou temperatura, pede a medição, sem inventar valor; TDS assumido em 1000 mg/L (muda o índice em menos de 0,1); faixa −0,3 a +0,3 (referência — validar); não muda dose
- [ ] **Push dos alertas de clima** — hoje o aviso de calor ou chuva só aparece na tela
- [ ] **Histórico longo** — paginação das medições e média diária no gráfico acima de 30 medições
- [x] **Dose sem pureza cadastrada** — decidido em 2026-12-05: todo produto do usuário (alcalinidade, pH, cloro, dureza, estabilizador) bloqueia sem a concentração/pureza da embalagem; o formulário não preenche o valor típico

### Qualidade e segurança

- [ ] **Testes que faltam** — várias piscinas com histórico próprio (levantamento §13). Rota do cron de push, alcalinidade obrigatória e texto do aviso legal testados na auditoria de 2026-12-18
- [ ] **Limite de tentativas** — login, cadastro e "Esqueci minha senha" dependem só dos limites do Supabase Auth; avaliar Vercel WAF/rate limit nas rotas
- [ ] **Fila offline no logout** — a fila de atendimentos (IndexedDB) fica no aparelho ao sair (pode ter trabalho não enviado); num aparelho compartilhado, a próxima conta poderia enviá-la
- [ ] **Intervalo ácido ↔ cloro fora do plano** — o "Aplicar" do Início não confere o intervalo de 4 h que o plano exige
- [ ] **`middleware` → `proxy`** — convenção do Next 16 (aviso no build); migrar com teste de fumaça das rotas públicas
- [ ] **Testes de ponta a ponta** (Playwright) — entrar, medir, aplicar produto
- [ ] **Erros em produção** — o `logger` não envia para nenhum serviço (Sentry ou similar); alerta de falha do cron
- [ ] **Dose recalculada no servidor** — ao registrar uma aplicação, recalcular e gravar dose calculada × aplicada
- [ ] **CSP com nonce** — tirar o `'unsafe-inline'` dos scripts

### Adiado por decisão do usuário

- **IA** (2026-11-29): explicar o resultado e ler a foto da fita
- **Empresas** (`/pro`): LGPD, licença da Open-Meteo, recorrência de visitas, rotas, assinatura do cliente, e-mail do relatório, impostos, transferência de piscina entre organizações
- **Crescimento**: planos pagos (Stripe), gamificação, marketplace de afiliados, API pública, sondas automáticas
