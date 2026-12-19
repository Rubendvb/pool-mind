# Pool Mind — Levantamento de Melhorias e Novas Features

> Análise gerada em 2026-11-28, comparando o código atual (commit `0dede00`) com a especificação "Arquitetura e Especificação de um Aplicativo de Gestão e Manutenção de Piscinas".
> Complementa `ANALYSIS.md` (2026-05) e `ROADMAP.md` (fases 1–6 concluídas).
>
> **Atualizado em 2026-12-05:** fases 7–15 concluídas. As seções 1 e 2 são o retrato de 2026-11-28; o status atual está nas tabelas da §3 e da §11, e o que falta está em "O que falta" no `ROADMAP.md`.

---

## Índice

1. [Resumo executivo](#1-resumo-executivo)
2. [Bugs e riscos encontrados](#2-bugs-e-riscos-encontrados)
3. [Gap analysis por módulo](#3-gap-analysis-por-módulo)
4. [Arquitetura recomendada](#4-arquitetura-recomendada)
5. [Motor químico v2](#5-motor-químico-v2)
6. [Regras de segurança química](#6-regras-de-segurança-química)
7. [Modelo de dados alvo](#7-modelo-de-dados-alvo)
8. [Fluxos de diagnóstico](#8-fluxos-de-diagnóstico)
9. [Sitemap alvo](#9-sitemap-alvo)
10. [API pública v1](#10-api-pública-v1)
11. [Segurança e requisitos não funcionais](#11-segurança-e-requisitos-não-funcionais)
12. [Roadmap proposto](#12-roadmap-proposto)
13. [Critérios de aceite do próximo MVP](#13-critérios-de-aceite-do-próximo-mvp)
14. [Pendências de decisão e validação](#14-pendências-de-decisão-e-validação)
15. [Cobertura da especificação](#15-cobertura-da-especificação)

---

## 1. Resumo executivo

**O que já existe:** o Pool Mind é um PWA B2C de **uma piscina por usuário**, feito em Next.js 16 + Supabase com RLS. Ele tem:
- medições de pH, cloro livre, alcalinidade e dureza;
- dosagem por produto do usuário (regras do fabricante → fórmula custom → ajuste por concentração → fallback genérico);
- estoque com débito atômico via RPC;
- custo por aplicação e relatório mensal;
- tarefas recorrentes via trigger;
- push diário via cron;
- calculadoras de volume, conversão, regra de três e sandbox de dosagem;
- gráficos de evolução e soft delete.

**Diagnóstico geral:**

| Área | Maturidade | Comentário |
|---|---|---|
| Base técnica (stack, RLS, Server Actions, testes de domínio) | 🟢 Boa | Fundação sólida, padrões consistentes |
| Motor químico | 🟠 Insuficiente para produto comercial | Faixa universal, pH linear, fallbacks com erros de estequiometria, sem bloqueio por falta de dados |
| Segurança química | 🔴 Inexistente | Sem incompatibilidades, EPI, intervalos ou CYA |
| Cadastro e hidráulica | 🟠 Mínimo | Piscina = nome + volume + 3 revestimentos; sem equipamentos |
| Multi-tenant / B2B | 🔴 Inexistente | Tudo por `user_id`; `getPool()` com `limit(1)` |
| Auditoria | 🟠 Parcial | Log de aplicações existe, mas é editável via RLS `FOR ALL` |

**Prioridades:**
1. Corrigir os 10 bugs da seção 2, incluindo 3 críticos: cron que não roda, lembrete com dado de outro usuário e RPC `SECURITY DEFINER` com `user_id` vindo do cliente.
2. Reescrever o motor químico como módulo determinístico que **bloqueia** quando faltam dados.
3. Completar o B2C: geometria, multi-piscina, plano de tratamento, diagnóstico e equipamentos.
4. Só então multi-tenant e B2B.

---

## 2. Bugs e riscos encontrados

| # | Severidade | Onde | Problema | Correção |
|---|---|---|---|---|
| 1 | 🔴 Alta | `src/app/api/push/notify/route.ts:78` + `vercel.json` | O Vercel Cron dispara **GET**, mas a rota só exporta `POST`. O cron diário recebe 405 e **nunca envia notificações**. | Exportar `GET` reaproveitando a checagem de `CRON_SECRET`. Manter `POST` para a chamada manual do app. |
| 2 | 🔴 Alta | `src/app/api/push/notify/route.ts:30` | No modo cron (admin client, que ignora RLS), a query de `measurements` não filtra por usuário. Ela pega a **última medição global**, e o lembrete "medição há X dias" fica errado para todos. | Buscar as piscinas do `userId` e filtrar com `.in("pool_id", poolIds)`. |
| 3 | 🔴 Alta (segurança) | `supabase/migrations/006_financial.sql:42,51` | `apply_product_usage` é `SECURITY DEFINER`, recebe `p_user_id` como parâmetro e não define `search_path`. Qualquer usuário autenticado pode chamar a RPC direto com outro `user_id` e debitar o estoque e gravar log em nome de terceiros (basta saber o UUID do produto). | Nova migration: usar `auth.uid()` internamente, remover `p_user_id`, `SET search_path = public, pg_temp`, `REVOKE EXECUTE ... FROM anon, public; GRANT ... TO authenticated`. |
| 4 | 🟠 Média (química) | `src/lib/chemistry.ts:241` | Fallback de cloro: 10 g por 0,5 ppm por 10.000 L = 20 g/ppm/10 m³. Com tricloro 90% isso entrega ~1,8 ppm por ppm pedido (**~1,8× de sobredosagem**). O correto é ≈ 11,1 g/ppm/10 m³. | Fórmula por cloro disponível (seção 5.3). |
| 5 | 🟠 Média (química) | `src/lib/chemistry.ts:268` | Fallback de dureza: 15 g de CaCl₂ por 10 ppm por 10.000 L. A estequiometria (CaCl₂ anidro, 111 g/mol ÷ CaCO₃ 100 g/mol) dá ≈ 111 g (**~7× de subdosagem**). | Fórmula estequiométrica + pureza (seção 5.3). |
| 6 | 🟠 Média (química) | `src/lib/chemistry.ts:198,207` | O pH usa uma regra linear (`delta/0.2 × 20 g/10 m³`) que ignora a alcalinidade, o que a especificação proíbe. O pH- ignora a concentração do ácido (comentário no código admite isso). | Modelo dependente da TA ou curva do fabricante. Sem dados, bloquear o número. |
| 7 | 🟠 Média | `src/components/dashboard/ApplyDosageButton.tsx:42` + RPC | A quantidade usada está na unidade da dosagem (ex.: `g`), mas é comparada e debitada contra `products.quantity` na unidade do produto (ex.: `kg`) **sem conversão**. Aplicar 500 g de um produto cadastrado com 10 kg dá "estoque insuficiente". Se o produto estiver em `g` e a regra em `kg`, debita 1000× menos. | Converter para a unidade do produto (reaproveitar `toBase` de `src/lib/finance.ts`) antes de chamar a RPC. Validar dimensão massa × volume. |
| 8 | 🟡 Baixa | `src/app/(app)/medicoes/actions.ts` | `addMeasurement`/`editMeasurement` exigem e sobrescrevem o volume da piscina a cada medição. Volume é atributo da piscina. Um valor digitado errado na medição muda todas as dosagens futuras. | Remover `pool_volume` do formulário de medição. O `VolumeEditor` e o cadastro da piscina já cobrem isso. |
| 9 | 🟡 Baixa | `src/lib/chemistry.ts` `overallStatus()` | Ignora `unknown`. Piscina sem dureza medida aparece como "ok". | Retornar também a cobertura (`complete`/`partial`) e exibir "dados incompletos". |
| 10 | 🟡 Baixa | RPC `apply_product_usage` | Sem idempotência (já anotado no ROADMAP). Um duplo submit gera dois débitos. | `idempotency_key uuid unique` em `product_applications`. A RPC retorna o registro existente se a chave já existir. |

| 11 | 🔴 Alta | `src/middleware.ts` | *(Encontrado durante a Fase 7.)* O middleware redireciona para `/login` qualquer rota sem sessão, incluindo `/api/push/notify` (o cron nunca chegava ao handler), `/auth/callback` (a confirmação de e-mail não criava a sessão) e `/sw.js`. | Rotas liberadas no middleware; a rota de push faz a própria autenticação. ✅ |
| 12 | 🟡 Baixa | `src/lib/supabase/types.ts` | *(Encontrado durante a Fase 7.)* Os tipos não incluíam a frequência `unica` (migration 010); casts manuais escondiam o erro. | Tipos atualizados. ✅ |

**Status:** bugs #1–#12 corrigidos na Fase 7.

Observações de menor impacto:
- `product_applications` tem policy `FOR ALL`, então o log "imutável" pode ser alterado ou apagado pelo próprio usuário via API. ✅ Append-only desde a migration 011.
- `measurements.image_url` existe no schema e nos tipos, mas não tem uso. ✅ Fotos nas medições desde a Fase 9.
- O `CLAUDE.md` está desatualizado: não cita produtos, insights, calculadoras, configurações, push nem migrations 003–010. ✅ Atualizado.

---

## 3. Gap analysis por módulo

Legenda: ✅ existe · 🟡 parcial · ❌ não existe

### 3.1 Perfis e multi-tenant (spec §3)

| Requisito | Status | Situação atual / gap |
|---|---|---|
| B2C: múltiplas piscinas | ✅ | Fase 9: seletor + cookie `active_pool_id` |
| Organizações, memberships, papéis | ✅ | Fase 12: organização pessoal + papéis. Fase 13: empresa (`create_business_organization`), equipe em `/pro/equipe` com convite por link (só `admin`/`technician`), troca de papel (dono) e remoção/saída |
| Isolamento entre empresas | ✅ | Fase 12: acesso decidido por `pool_access()` (organização ou compartilhamento); testes de RLS entre usuários em `supabase/tests/` (`npm run test:sql`) |
| Compartilhamento de piscina | ✅ | Fase 12: convite por link de uso único (7 dias, só o hash do token fica no banco), envio por WhatsApp, permissão "Pode editar" ou "Só leitura", remover/sair |
| Cliente final com acesso de leitura | ✅ | Fase 12: permissão "Só leitura" (o papel `client` da organização dá o mesmo nível) |

### 3.2 Módulo A — cadastro, dimensionamento, hidráulica

| Requisito | Status | Situação atual / gap |
|---|---|---|
| Formatos retangular, redonda, oval | ✅ | Fase 9: `pools.shape` + medidas; volume calculado no servidor (`calcPoolGeometry`) |
| Quadrada, formato livre | ✅ | Fase 9: `square` e `free` (formato livre = volume manual) |
| Dimensões, prof. mín/máx/média, área superficial | ✅ | Fase 9: `length_m`, `width_m`, `diameter_m`, `depth_min_m`, `depth_max_m`, `surface_area_m2` |
| Componentes de desconto (prainha, degraus) | 🟡 | Fase 9: ajuste manual em litros (`volume_adjustment_l`); sem cálculo por componente |
| Revestimentos (azulejo, pastilha, pintura, outros) | ✅ | Fase 9: vinil, fibra, alvenaria, azulejo, pastilha, pintura, outro |
| Data de instalação, tipo de utilização | 🟡 | Fase 9: `installed_at`; tipo de utilização não existe |
| Equipamentos (bomba, filtro, válvula, sistema de tratamento) | ✅ | Fase 11: `pool_equipment` (migration 016) e `/piscinas/[id]/equipamentos` |
| Calculadora de filtração (nominal × efetiva) | ✅ | Fase 11: `/piscinas/[id]/filtracao`. Nominal = menor vazão entre bomba e filtro (otimista); efetiva só com vazão medida (teste do balde). Sem fator de perda inventado |
| Horas acumuladas de bomba | ✅ | Fase 11: `pump_runtime_logs` (1 registro/dia) + horas anteriores (`hour_meter_offset`) |

### 3.3 Módulo B — motor químico

| Requisito | Status | Situação atual / gap |
|---|---|---|
| pH, alcalinidade, cloro livre, dureza | ✅ | Colunas fixas em `measurements` |
| Cloro total / combinado | ✅ | Fase 8: `total_chlorine`; combinado = total − livre (`parameters.ts`) |
| CYA, temperatura, salinidade, TDS | 🟡 | Fase 8: `cya` e `temperature`; salinidade e TDS não existem |
| Método, equipamento, responsável | ❌ | — |
| Fotos / anexos | ✅ | Fase 9: foto por medição no bucket privado `measurement-photos` |
| Gráficos de histórico | ✅ | `/insights` (`ParameterChart`) |
| Faixas configuráveis por revestimento/sanitização/CYA | 🟡 | Fase 8: `ranges.ts` com dureza por revestimento e cloro mínimo pelo CYA; nada por sanitização (sal) |
| Faixas com fonte, versão, data de revisão | ✅ | Fase 8: `RANGES_VERSION` e fonte em cada faixa (referência — validar) |
| Ordem de correção (TA → pH → cloro) | ✅ | Fase 8 (etapas) + Fase 10 (plano com liberação por intervalo e remedição) |
| Ficha técnica estruturada de produto | 🟡 | Fase 8: `catalog.ts` tem fórmula, EPI, instruções e intervalo dos produtos de referência, ligados por `products.catalog_key`; o produto do usuário continua com concentração e fórmula custom |
| Dosagem por regras do fabricante | ✅ | `product_dosage_rules` (prioridade 1) |
| Retorno com fórmula, premissas, incerteza, alertas | ✅ | Fase 8: `details` em cada recomendação ("Ver cálculo") |
| Bloqueio por dados insuficientes | ✅ | Todo produto do usuário bloqueia sem a concentração/pureza da embalagem (2026-12-05); pH também exige vínculo ao catálogo ou regra (§13) |
| Segurança química (incompatibilidades, EPI, diluição) | ✅ | Fase 8: EPI e "nunca misturar" no catálogo, alertas de CYA (`safety.ts`); Fase 10: 4 h entre ácido e cloro (referência — validar) |
| Controle de CYA | ✅ | Fase 8 (alertas) + Fase 10 (CYA estimado pelas aplicações desde a última medição) |
| Temporizadores e intervalos por produto | 🟡 | Fase 10: intervalo do catálogo (`retestAfterHours`), padrão de 2 h sem fonte, mínimo de 4 h entre ácido e cloro (referência — validar) |

### 3.4 Módulos C e D — diagnóstico e operação física

| Requisito | Status | Situação atual / gap |
|---|---|---|
| Árvore de diagnóstico (verde, turva/metais, cloraminas, oleosidade) | ✅ | Fase 10: `src/lib/diagnosis/` (árvores declarativas + interpretador puro) e `/diagnostico` |
| Confiança provável × confirmado | ✅ | Fase 10: "confirmado" só com medição < 24 h que comprove a causa |
| Válvula seletora educativa (6 posições + alerta) | ✅ | Fase 11: `/piscinas/[id]/valvula` com diagrama SVG do caminho da água e alerta fixo |
| Pressão do manômetro, retrolavagem, alertas | ✅ | Fase 11: alerta = pressão ≥ filtro limpo + 0,5 kgf/cm² (referência — validar); pressão baixa sugere restrição na sucção. Manutenções em `equipment_maintenance_logs`; tarefas sugeridas por equipamento |

### 3.5 Módulo E — ERP de campo

| Requisito | Status | Situação atual / gap |
|---|---|---|
| CRM (clientes, propriedades, contratos) | ✅ | Fase 13: `clients` → `properties` → `pools.property_id` em `/pro/clientes`. Fase 14: contratos mensais (`service_contracts`) em `/pro/financeiro/clientes/[id]` |
| Agenda, rotas, check-in/out | 🟡 | Fase 13: `service_visits`, agenda semanal `/pro/agenda`, dia em `/pro`, check-in/out no atendimento. Rotas otimizadas e recorrência de visitas: pendentes |
| Relatório PDF + WhatsApp | ✅ | Fase 13: PDF (`@react-pdf/renderer`) no bucket privado `visit-reports`, link assinado de 7 dias, mensagem `wa.me` para o telefone do cliente |
| Estoque: quantidade, validade, alerta | ✅ | `/produtos` + banner + `ShoppingListButton` |
| Estoque: lotes, movimentações, mínimo configurável | ✅ | Fase 14: estoque da empresa (`/pro/estoque`) e pessoal; lotes com validade e custo, movimentações append-only, consumo pelo vencimento mais próximo (`/produtos/[id]`); `products.min_quantity` (sem mínimo: 1 kg/L ou 500 g/ml) |
| Custo de insumos por aplicação | ✅ | `finance.ts` + `ApplicationsReport` + `MonthlyFinanceReport` |
| Custo da visita, margem, orçamento, rentabilidade | ✅ | Fase 14: `/pro/financeiro` (mês, por cliente, equipe), custo por atendimento, orçamentos com PDF + WhatsApp em `/pro/orcamentos`. Só dono/admin. Limites em §12.3 |

### 3.6 Plataforma

| Requisito | Status | Situação atual / gap |
|---|---|---|
| PWA (manifest, SW, ícones, push) | ✅ | `public/manifest.json`, `public/sw.js` |
| Offline para registrar medição | 🟡 | Fase 13: o atendimento em campo funciona offline (fila no IndexedDB + `/api/v1/service-visits/[id]/sync`). O resto do app continua online |
| Testes unitários | 🟡 | Motor químico, finanças, volume, domínios das fases 10–15 e RLS (`npm run test:sql`). Faltam: rota do cron de push, alcalinidade vazia, várias piscinas e texto do aviso legal (§13) |
| E2E (Playwright) | ❌ | — |
| CI | ✅ | `.github/workflows/ci.yml` (lint, tsc, test, build) |
| Logs | 🟡 | `src/lib/logger.ts` estruturado; falta destino (Sentry/Logflare) |
| Auditoria | 🟡 | `product_applications` append-only (Fase 7). Fase 14: `audit_log` de orçamentos, contratos, custos e equipe da empresa; histórico de estoque em `inventory_movements`. Falta auditar o restante (ex.: CRM) |
| Aviso legal (não substitui FDS/profissional) | ✅ | Fase 8: `DosageCard`, `/plano` e `/diagnostico` |
| LGPD (exportar/excluir conta) | ❌ | Adiado junto com o uso por empresas (§11) |

---

## 4. Arquitetura recomendada

### 4.1 Decisão de stack

A spec sugere NestJS + Prisma + S3. **Recomendação: manter Next.js + Supabase e evoluir de forma incremental.**

| Critério | Next.js + Supabase (atual) | NestJS + Prisma + S3 |
|---|---|---|
| Multi-tenant seguro | RLS no banco: o isolamento vale mesmo com bug no app | Isolamento só na aplicação (guards) e fácil de esquecer em uma query |
| Custo / infra | 1 deploy (Vercel) + Supabase gerenciado | API separada, banco, bucket, filas |
| Auth + RBAC | Supabase Auth + `memberships` + policies | Implementar do zero ou com Passport |
| Storage de fotos/PDF | Supabase Storage com policies | S3 + presigned URLs + lógica de acesso |
| Jobs agendados | `pg_cron` / Vercel Cron / Edge Functions | Bull/Redis |
| Reescrita | Nenhuma | Total |

Quando reavaliar: API pública com SLA e volume alto, workers pesados (OCR em lote, rotas otimizadas), ou equipe dedicada de backend.

**Regra de camadas a adotar:**
- **Domínio puro** (`src/lib/chemistry/`, `src/lib/diagnosis/`, `src/lib/hydraulics/`, `src/lib/finance.ts`): sem import de Supabase, React ou Next, 100% testável. Pode ser extraído para um pacote se um backend separado surgir.
- **Dados** (`src/lib/supabase/queries/*.ts` por domínio + `mutations`): única camada que fala com o banco.
- **Aplicação** (Server Actions em `actions.ts` e `src/app/api/v1/*` para integrações): validação com Zod, autorização, orquestração.
- **UI** (Server Components por padrão, Client só com estado).

### 4.2 Diagrama de arquitetura

```mermaid
flowchart LR
  subgraph Client["Dispositivo (PWA)"]
    UI["Next.js App Router<br/>Server + Client Components"]
    SW["Service Worker<br/>cache + push + fila offline"]
  end

  subgraph Vercel["Vercel"]
    SA["Server Actions<br/>(mutações do app)"]
    API["Route Handlers /api/v1<br/>(integrações, PDF, cron)"]
    DOM["Domínio puro<br/>chemistry · diagnosis · hydraulics · finance"]
  end

  subgraph Supabase["Supabase"]
    AUTH["Auth"]
    DB[("PostgreSQL<br/>RLS por organização")]
    ST["Storage<br/>fotos · PDFs"]
    CRON["pg_cron / Edge Functions"]
  end

  EXT1["Web Push (VAPID)"]
  EXT2["WhatsApp (link wa.me<br/>→ Cloud API futuramente)"]

  UI --> SA --> DOM
  UI --> API --> DOM
  SA --> DB
  API --> DB
  API --> ST
  UI --> AUTH
  CRON --> API
  API --> EXT1 --> SW
  API --> EXT2
```

### 4.3 Outras decisões

| Tema | Decisão |
|---|---|
| Validação | Zod em todas as Server Actions e endpoints. Hoje os campos são lidos com `Number(formData.get())` sem schema |
| Erros | Padrão `{ ok: true, data } \| { ok: false, code, message }`; códigos estáveis (`DOSAGE_BLOCKED_MISSING_DATA`, `FORBIDDEN`, ...) |
| Logs | Manter `logger.ts`; enviar para Sentry (erros) e Logflare/Supabase logs |
| Auditoria | Tabela `audit_log` preenchida por trigger genérico. Logs químicos sem UPDATE/DELETE |
| PDF | `@react-pdf/renderer` em route handler; salvar no Storage; link assinado com expiração |
| WhatsApp | Fase 1: `https://wa.me/?text=` com resumo + link assinado do PDF. Fase 2: WhatsApp Cloud API |
| Versionamento de API | Prefixo `/api/v1`; campos novos são aditivos; quebra = `/v2` |
| Versionamento de regras químicas | `reference_ranges.version` + `chemistry_engine_version` gravado em cada recomendação/aplicação |
| Testes | Vitest (domínio, ≥90% em chemistry), testes de RLS com `supabase test db` (pgTAP), Playwright para os fluxos críticos |

---

## 5. Motor químico v2

### 5.1 Princípios

1. **Determinístico:** fórmula documentada + parâmetros versionados. IA nunca calcula dose.
2. **Sem ficha técnica, sem número:** faltou concentração, pureza, curva ou alcalinidade? Retorna `blocked` com a lista de dados faltantes.
3. **Prioridade de fonte** (mantém a lógica atual de `resolveAmount`):
   1. Regra de dosagem do fabricante (`product_dosage_rules`).
   2. Fórmula custom do produto (`dosage_reference_*`).
   3. Fórmula estequiométrica com pureza/composição da ficha técnica.
   4. ~~Fallback genérico~~ → removido como número, mantido só como texto educativo.
4. **Transparência:** toda saída traz fórmula, entradas, premissas, incerteza e alertas.
5. **Uma etapa por vez:** o motor gera um plano ordenado, não uma lista simultânea.

### 5.2 Estrutura de módulos

```
src/lib/chemistry/
  index.ts
  constants.ts       # massas molares, fatores, com fonte em comentário
  ranges.ts          # resolveRange(param, ctx) → ReferenceRange versionado
  status.ts          # buildParameters, overallStatus (+ cobertura)
  units.ts           # conversões (reaproveita toBase de finance.ts)
  dosage/
    types.ts
    alkalinity.ts
    chlorine.ts
    hardness.ts
    ph.ts
    cya.ts
    resolve.ts       # aplica prioridade de fonte (regra → custom → estequiometria → blocked)
  plan.ts            # CorrectionPlan ordenado
  safety.ts          # incompatibilidades, EPI, bloqueios
```

### 5.3 Fórmulas

Convenções: `V` = volume em m³ (litros ÷ 1000); ppm ≡ mg/L; `p` = pureza ou fração ativa (0–1).

| Correção | Fórmula | Base | Limitações |
|---|---|---|---|
| ↑ Alcalinidade (NaHCO₃) | `g = Δppm × V × 1,68 ÷ p` | 1 ppm CaCO₃ = 0,02 meq/L; NaHCO₃ = 84 g/eq → 1,68 g/m³ por ppm | Eleva o pH levemente; remedir pH depois |
| ↓ Alcalinidade (ácido) | Só com curva do fabricante ou processo de aeração documentado | Depende de concentração do ácido e aeração | **Bloquear número sem ficha** |
| ↑ Cloro livre | `g = Δppm × V ÷ c` | `c` = fração de cloro disponível (ex.: 0,90 tricloro, 0,65–0,70 hipoclorito de cálcio, 0,10–0,12 hipoclorito de sódio líquido, este em ml com densidade) | Não considera demanda (matéria orgânica, sol). Remedir |
| CYA adicionado | `ΔCYA ≈ ΔCl × f` | `f` ≈ 0,6 tricloro, ≈ 0,9 dicloro (**validar**) | Acúmulo: CYA não degrada; só sai com troca de água |
| ↑ Dureza (CaCl₂) | `g = Δppm × V × 1,11 ÷ p` | CaCl₂ 111 g/mol ÷ CaCO₃ 100 g/mol; di-hidratado: 1,47 | Não elevar em revestimento/equipamento sem necessidade |
| ↓ CYA / dureza / TDS | `% troca = 1 − alvo ÷ atual` | Diluição | Supõe água de reposição com valor ≈ 0 (pedir a medição da reposição) |
| ↑ pH (Na₂CO₃) | Curva do fabricante **ou** modelo de titulação por TA | A capacidade tampão depende da TA (e de borato/CYA) | Sem TA → `blocked`. Modelo a **validar** com dados de bancada |
| ↓ pH (HCl / bissulfato) | Curva do fabricante **ou** modelo por TA + concentração do ácido | Idem | Sem concentração/densidade → `blocked` |
| Cloro combinado | `CC = CT − CL` | Definição | Exige medição de cloro total |
| Supercloração | Só com CC medido + CYA + metodologia validada | Spec C.3 | Sem dose fixa de choque |

**Exemplo — alcalinidade (entrada → saída):**

```json
// entrada
{ "parameter": "alkalinity", "volumeLiters": 40000, "current": 60, "target": 100,
  "product": { "id": "…", "activeCompound": "NaHCO3", "purity": 0.99 } }

// saída
{ "status": "ok", "amount": 2715, "unit": "g",
  "formula": "g = Δppm × V(m³) × 1,68 ÷ pureza",
  "inputs": { "delta": 40, "volumeM3": 40, "purity": 0.99 },
  "assumptions": ["Medição de alcalinidade confiável e com menos de 24h"],
  "uncertainty": "±10% (precisão típica do kit de titulação)",
  "warnings": ["Pode elevar o pH. Meça o pH novamente após a recirculação."],
  "requiresRetest": true, "engineVersion": "2.0.0" }
```

Conta: 40 × 40 × 1,68 ÷ 0,99 = 2715 g.

**Exemplo — cloro sem concentração (bloqueio):**

```json
{ "status": "blocked", "code": "DOSAGE_BLOCKED_MISSING_DATA",
  "missing": ["product.availableChlorine"],
  "message": "Informe o teor de cloro ativo do produto (ver rótulo) para calcular a dose." }
```

### 5.4 Contrato TypeScript

```ts
export type DosageResult =
  | {
      status: "ok";
      amount: number;
      unit: "g" | "kg" | "ml" | "L";
      formula: string;
      source: "manufacturer_rule" | "product_formula" | "stoichiometry";
      inputs: Record<string, number | string>;
      assumptions: string[];
      uncertainty?: string;
      warnings: SafetyWarning[];
      requiresRetest: boolean;
      retestAfterMinutes?: number;
      engineVersion: string;
    }
  | {
      status: "blocked";
      code:
        | "DOSAGE_BLOCKED_MISSING_DATA"
        | "INVALID_VOLUME"
        | "STALE_MEASUREMENT"
        | "INCOMPATIBLE_PRODUCT"
        | "OUT_OF_SAFE_LIMITS"
        | "NO_TECHNICAL_SHEET";
      missing?: string[];
      message: string;
    };
```

### 5.5 Plano de correção

```mermaid
flowchart TD
  A[Medição recebida] --> B{Dados válidos e recentes?}
  B -- não --> B1[Bloquear e pedir nova medição]
  B -- sim --> C{TA fora da faixa?}
  C -- sim --> C1[Etapa 1: corrigir TA] --> C2[Aguardar recirculação do produto] --> C3[Remedir TA e pH]
  C -- não --> D
  C3 --> D{pH fora da faixa?}
  D -- sim --> D1[Etapa 2: corrigir pH] --> D2[Aguardar intervalo do produto] --> D3[Remedir pH]
  D -- não --> E
  D3 --> E{Cloro livre adequado para o CYA atual?}
  E -- não --> E0{CYA permite produto estabilizado?}
  E0 -- não --> E1[Sugerir cloro não estabilizado]
  E0 -- sim --> E2[Produto do usuário]
  E1 --> E3[Etapa 3: corrigir sanitizante]
  E2 --> E3
  E3 --> F[Remedir para validar]
  E -- sim --> F
  F --> G[Plano concluído]
```

Cada etapa só é liberada quando `released_at <= now()` (intervalo do produto vindo da ficha técnica, nunca um valor universal) e a remedição foi registrada, quando exigida.

### 5.6 Testes obrigatórios

| Grupo | Cenários |
|---|---|
| Normais | Cada fórmula com exemplo calculado à mão (como o 2715 g acima) |
| Limites | Valor exatamente no min/max; delta mínimo; volume 1 L e 2.000.000 L |
| Erros | Volume 0/negativo/NaN; concentração null; produto sem ficha; medição > 48h; produto incompatível com plano ativo; dose acima do limite da ficha |
| Regressão | Bugs #4, #5 e #6 deste documento cobertos por teste |

---

## 6. Regras de segurança química

| Tipo | Regra | Comportamento |
|---|---|---|
| Universal | Nunca misturar produtos fisicamente; cada um diluído e aplicado separadamente | Texto fixo em toda tela de aplicação |
| Universal | Nunca misturar tipos diferentes de cloro (ex.: tricloro + hipoclorito de cálcio, risco de reação violenta) | Bloqueio quando o plano tem dois cloros em etapas adjacentes sem intervalo |
| Universal | Ácidos e cloro: risco de gás cloro | Intervalo obrigatório entre etapas + alerta |
| Universal | Ordem "sempre produto na água, nunca água no produto" quando o fabricante pedir diluição | Exibido só se a ficha permitir diluição |
| Configurável | Faixas de referência por contexto | `reference_ranges` |
| Configurável | Limite de CYA por sanitização (ex.: alvo diferente para gerador de sal) | Sem bloqueio universal em 50 ppm |
| Fabricante | Diluição, EPI, intervalo, dose máxima | `chemical_product_compositions` (FDS/rótulo) |
| Fabricante | Compatibilidade com revestimento/equipamento | `chemical_compatibility_rules` com `target_type = lining/equipment` |

Aviso legal fixo (dashboard, resultado, plano e PDF): *"As recomendações são estimativas baseadas nos dados informados e não substituem as instruções do fabricante, a FDS/FISPQ do produto e a avaliação de um profissional qualificado."*

---

## 7. Modelo de dados alvo

### 7.1 Princípios

- Migrations **aditivas** a partir de `011`, com backfill. Nada de reescrever o schema.
- Medições continuam em **colunas fixas** (e não no EAV `measurement_parameters` da spec): gráficos e consultas ficam mais simples e com tipagem forte. EAV só se surgirem parâmetros definidos pelo usuário.
- Tenant = `organization_id`. O usuário B2C ganha uma organização pessoal no backfill.

### 7.2 Migrations propostas

| Migration | Conteúdo |
|---|---|
| `011_security_fixes` | Corrige `apply_product_usage` (bug #3), `idempotency_key`, remove UPDATE/DELETE de `product_applications` |
| `012_measurements_v2_catalog` ✅ | `measurements.total_chlorine`, `cya`, `temperature`; `products.catalog_key` (catálogo de referência em código, `src/lib/chemistry/catalog.ts`) |
| `013_pool_geometry_photos` ✅ | Geometria em `pools`, revestimentos novos, bucket privado `measurement-photos` |
| `014_treatment_plans` ✅ | `treatment_plans` (1 ativo por piscina), `treatment_steps` (snapshot da recomendação + execução); aplicação de etapa usa `apply_product_usage` com `idempotency_key = step.id` |
| `015_dosage_rule_tables` ✅ | `product_dosage_rules.dose_table` (dose em tabela pela leitura) |
| `016_equipment` ✅ | `pool_equipment`, `filter_pressure_logs`, `equipment_maintenance_logs` (no lugar de `backwash_logs`: filtro de cartucho é lavado, não retrolavado), `pump_runtime_logs` + view `pump_runtime_totals`; logs append-only (sem UPDATE) |
| `017_multitenancy` ✅ | `organizations`, `memberships`, `pool_shares`, `pool_invitations`; `organization_id` **só em `pools`** (produtos, regras, tarefas e push continuam por usuário: o estoque é de quem aplica); funções `pool_access`/`can_*_pool`; policies de piscinas, medições, planos, equipamentos, logs e fotos reescritas; `apply_product_usage` aceita medição de piscina compartilhada com edição |
| `018_field_service` ✅ | Empresa (`create_business_organization`), `org_invitations` + funções de equipe, `clients`, `properties`, `pools.property_id`, `service_visits`, `visit_applications()`, bucket `visit-reports`. Fotos da visita usam a foto da medição |
| `019_erp` ✅ | `products.organization_id` (estoque da empresa) e `min_quantity`; `inventory_lots`, `inventory_movements` e funções de estoque; `apply_product_usage` com lotes, custo no banco e empresa/piscina gravadas na aplicação; `service_contracts`, `org_cost_settings`, `visit_financials`, `budgets`, `budget_items`, `org_visit_costs()`, `org_loose_applications()`, `audit_log`, bucket `budget-documents`. `notifications` adiada (§12.3) |
| `020_intelligence` ✅ | `pools.latitude/longitude/location_label` (cidade), `product_consumption()` |

### 7.3 Diagrama ER (alvo)

```mermaid
erDiagram
  USERS ||--o{ MEMBERSHIPS : has
  ORGANIZATIONS ||--o{ MEMBERSHIPS : has
  ORGANIZATIONS ||--o{ CLIENTS : owns
  CLIENTS ||--o{ PROPERTIES : has
  PROPERTIES ||--o{ POOLS : has
  ORGANIZATIONS ||--o{ POOLS : owns
  POOLS ||--o{ POOL_VOLUME_COMPONENTS : has
  POOLS ||--o{ POOL_EQUIPMENT : has
  POOL_EQUIPMENT ||--o{ FILTER_PRESSURE_LOGS : logs
  POOLS ||--o{ MEASUREMENTS : has
  MEASUREMENTS ||--o{ MEASUREMENT_ATTACHMENTS : has
  POOLS ||--o{ CORRECTION_PLANS : has
  CORRECTION_PLANS ||--o{ CORRECTION_STEPS : has
  CORRECTION_STEPS ||--o{ PRODUCT_APPLICATIONS : executes
  CHEMICAL_PRODUCTS ||--o{ CHEMICAL_PRODUCT_COMPOSITIONS : has
  CHEMICAL_PRODUCTS ||--o{ CHEMICAL_COMPATIBILITY_RULES : constrains
  CHEMICAL_PRODUCTS ||--o{ PRODUCTS : "catalog of"
  ORGANIZATIONS ||--o{ PRODUCTS : stocks
  PRODUCTS ||--o{ INVENTORY_LOTS : has
  INVENTORY_LOTS ||--o{ INVENTORY_MOVEMENTS : moves
  PRODUCTS ||--o{ PRODUCT_APPLICATIONS : used_in
  POOLS ||--o{ SERVICE_VISITS : receives
  SERVICE_VISITS ||--o{ PRODUCT_APPLICATIONS : includes
  SERVICE_VISITS ||--o{ VISIT_PHOTOS : has
  CLIENTS ||--o{ BUDGETS : receives
  BUDGETS ||--o{ BUDGET_ITEMS : has
  POOLS ||--o{ TASKS : has
  POOLS ||--o{ POOL_SHARES : shared_via
  USERS ||--o{ NOTIFICATIONS : receives
```

### 7.4 Entidades principais (campos-chave)

| Tabela | Campos principais | Restrições / observações |
|---|---|---|
| `organizations` | `id`, `name`, `kind (personal\|business)`, `document`, `created_at` | — |
| `memberships` | `organization_id` FK, `user_id` FK, `role (owner\|admin\|technician\|client)` | `unique(organization_id, user_id)` |
| `pool_shares` | `pool_id` FK, `user_id` FK, `permission (read\|write)`, `granted_by` | Acesso explícito entre organizações |
| `pools` (+) | `organization_id`, `property_id` (nullable para B2C), geometria, `lining`, `sanitizer_system` | `check (volume > 0)` mantido |
| `pool_volume_components` | `pool_id`, `label`, `kind (add\|subtract)`, `volume_liters` ou dimensões | Soma aplicada ao volume calculado |
| `measurements` (+) | parâmetros novos nullable, `measured_by` FK users, `method`, `device` | `check` de faixa física em cada parâmetro |
| `chemical_products` | `id`, `name`, `manufacturer`, `category`, `form (solid\|liquid)`, `density`, `label_url`, `sds_url`, `reviewed_at`, `version` | Catálogo global, só leitura para usuários |
| `chemical_product_compositions` | `product_id`, `active_compound`, `fraction`, `available_chlorine`, `cya_factor`, `ppe[]`, `dilution_instructions`, `min_interval_minutes`, `recirculation_minutes`, `retest_after_minutes`, `max_dose_per_m3` | Origem obrigatória: FDS ou rótulo |
| `chemical_compatibility_rules` | `product_a_category`, `product_b_category` ou `target_type/target_value`, `severity (block\|warn)`, `min_separation_minutes`, `reason`, `source` | — |
| `reference_ranges` | `parameter`, `context jsonb` (lining, sanitizer, cya_band), `min`, `max`, `target`, `source`, `version`, `reviewed_at` | `unique(parameter, context, version)` |
| `correction_plans` | `pool_id`, `measurement_id`, `status`, `engine_version`, `created_by` | — |
| `correction_steps` | `plan_id`, `order`, `parameter`, `product_id`, `amount`, `unit`, `result jsonb`, `status`, `released_at`, `done_at` | — |
| `product_applications` (+) | `pool_id`, `step_id`, `visit_id`, `applied_by`, `idempotency_key`, `engine_version` | Append-only (sem UPDATE/DELETE) |
| `service_visits` | `pool_id`, `technician_id`, `scheduled_at`, `check_in_at`, `check_out_at`, `before_measurement_id`, `after_measurement_id`, `status`, `notes`, `report_path` | — |
| `inventory_lots` | `product_id`, `lot_code`, `expires_at`, `quantity`, `unit_cost` | — |
| `inventory_movements` | `lot_id`, `kind (in\|out\|adjust)`, `quantity`, `unit`, `reason`, `application_id`, `created_by` | Append-only |
| `budgets` / `budget_items` | `client_id`, `status`, `valid_until`, `total` / `description`, `qty`, `unit_price`, `kind (service\|product)` | — |
| `audit_log` | `organization_id`, `actor_id`, `table_name`, `row_id`, `action`, `diff jsonb`, `at` | Preenchido por trigger; sem UPDATE/DELETE |

### 7.5 RLS multi-tenant (padrão)

```sql
create function public.has_role(org uuid, roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships
    where organization_id = org and user_id = auth.uid() and role = any(roles)
  );
$$;

create policy pools_select on pools for select using (
  has_role(organization_id, array['owner','admin','technician','client'])
  or exists (select 1 from pool_shares s where s.pool_id = pools.id and s.user_id = auth.uid())
);
```

Índices: `(organization_id, ...)` em todas as tabelas de domínio; `measurements (pool_id, measured_at desc) where deleted_at is null` (já existe); `service_visits (technician_id, scheduled_at)`; `product_applications (pool_id, applied_at desc)`; `inventory_lots (product_id, expires_at)`.

---

## 8. Fluxos de diagnóstico

Implementar em `src/lib/diagnosis/` como **dados declarativos** (árvore em TS/JSON) + interpretador puro + testes. Cada resultado traz: sintoma, causas, confiança (`provável` / `confirmado`), dados faltantes, medições recomendadas, plano, produtos compatíveis, alertas e critério de resolução.

### 8.1 Água verde

```mermaid
flowchart TD
  S[Água verde] --> M{Medição < 24h com CL, pH, TA, CYA?}
  M -- não --> M1[Pedir medições: confiança baixa]
  M -- sim --> P{pH fora da faixa?}
  P -- sim --> P1[Corrigir pH primeiro: plano do motor]
  P -- não --> C{CL baixo para o CYA atual?}
  P1 --> C
  C -- sim --> C1[Causa provável: sanitização insuficiente / algas]
  C -- não --> F{Filtração < tempo de circulação ou pressão alta?}
  F -- sim --> F1[Causa provável: filtração inadequada]
  C1 --> A[Escovar paredes e fundo]
  A --> T[Tratamento sanitizante compatível com o CYA]
  T --> R[Recirculação conforme o produto]
  R --> FL{Ainda turva após o intervalo?}
  FL -- sim --> FL1[Avaliar floculação: verificar compatibilidade]
  FL -- não --> AS[Aspirar e limpar]
  FL1 --> AS --> RM[Remedir]
  RM --> OK{CL na faixa e água transparente?}
  OK -- sim --> D[Resolvido: confirmado]
  OK -- não --> S
```

### 8.2 Turva / aparência metálica

```mermaid
flowchart TD
  S[Turva ou cor metálica] --> W{Abastecimento por poço ou cor marrom/azulada?}
  W -- sim --> MT[Suspeita de metais: Fe, Cu, Mn]
  MT --> T{Teste de metais disponível?}
  T -- não --> T1[Pedir teste; NÃO oxidar/choque antes]
  T -- sim --> SQ[Sequestrante de metais antes de qualquer oxidação]
  W -- não --> F{Filtro com pressão alta ou retrolavagem atrasada?}
  F -- sim --> F1[Retrolavar: ver módulo válvula]
  F -- não --> Q{pH/TA/dureza fora?}
  Q -- sim --> Q1[Plano do motor químico]
  Q -- não --> CL[Avaliar clarificante compatível]
```

### 8.3 Cheiro forte de cloro / irritação

```mermaid
flowchart TD
  S[Cheiro forte / irritação] --> CT{Tem cloro total?}
  CT -- não --> CT1[Pedir CT: não é possível confirmar cloraminas]
  CT -- sim --> CC[CC = CT − CL]
  CC --> H{CC acima do limite configurado?}
  H -- sim --> H1[Cloraminas: confirmado]
  H1 --> SC{CYA e metodologia de supercloração disponíveis?}
  SC -- sim --> SC1[Calcular supercloração pelo motor]
  SC -- não --> SC2[Bloquear dose; orientar ventilação e procurar profissional]
  H -- não --> P{pH fora da faixa?}
  P -- sim --> P1[Irritação provavelmente por pH]
```

### 8.4 Oleosidade e bordas sujas

Checklist (sem dosagem automática): origem (protetor solar, cosméticos, gordura, matéria orgânica) → limpeza mecânica da linha d'água → limpa-bordas compatível com o revestimento → enzimas quando aplicável → limpar o elemento filtrante → reavaliar em X dias.

---

## 9. Sitemap alvo

### 9.1 B2C (rotas existentes em **negrito**)

```
/login
/onboarding                      # novo: piscina → produtos → primeira medição
/ (Dashboard)                    # existe
/piscinas                        # novo: Minhas Piscinas + seletor
  /piscinas/[id]                 # novo: Detalhes (geometria, volume, área)
    /equipamentos                # novo
    /filtracao                   # novo: calculadora + horas de bomba
    /valvula                     # novo: válvula seletora educativa
/medicoes                        # existe → adicionar CT, CYA, temperatura, fotos
  /medicoes/[id]/resultado       # novo: análise da água + plano
/plano/[id]                      # novo: plano de tratamento passo a passo
/diagnostico                     # novo: assistente
/calculadoras                    # existe (piscina, dosagem, conversor, regra de três)
/produtos                        # existe → vincular ao catálogo
/insights                        # existe (histórico, gráficos, financeiro)
/tarefas                         # existe
/notificacoes                    # novo
/configuracoes                   # existe → troca de senha, exportar/excluir dados (LGPD)
```

### 9.2 B2B

```
/pro                             # Dashboard profissional (visitas do dia, alertas)
/pro/clientes  → /[id] → propriedades → piscinas
/pro/agenda    /pro/rotas
/pro/atendimentos/[id]           # check-in, medição antes, aplicações, fotos, medição depois, check-out
/pro/estoque   /pro/produtos
/pro/orcamentos  /pro/financeiro  /pro/relatorios
/pro/equipe    /pro/configuracoes
```

### 9.3 Telas prioritárias: requisitos de estado

Toda tela nova precisa de: skeleton (`loading.tsx`), estado vazio com CTA, erro com retry (`error.tsx`), feedback de sucesso (`useToast`) e status por **cor + ícone + texto** (nunca só cor).

| Tela | Objetivo | Componentes-chave |
|---|---|---|
| Resultado da análise | Mostrar status por parâmetro e a próxima ação única | `ParameterCard` (existe), banner de cobertura, card "Etapa 1 de N", aviso legal |
| Plano de tratamento | Guiar etapa a etapa | Stepper, contador regressivo até liberação, EPI, botão "Registrar aplicação", "Registrar remedição" |
| Calculadora de dosagem | Simular sem salvar | `DosageSandbox` (existe) + exibição de fórmula/premissas/bloqueio |
| Cadastro de piscina | Geometria → volume | Reaproveitar `PoolVolumeCalculator`, mais componentes de desconto |
| Válvula seletora | Educar | 6 cards com ilustração SVG do caminho da água; alerta fixo **"SEMPRE DESLIGUE A BOMBA ANTES DE ALTERAR A POSIÇÃO DA VÁLVULA SELETORA."** |
| Atendimento (B2B) | Executar visita offline | Fluxo linear, salvamento local (fila no SW), sincronização |

---

## 10. API pública v1

As Server Actions continuam sendo o caminho interno da UI. `/api/v1` serve para integrações (PWA offline, app nativo futuro, sondas IoT, parceiros). Autenticação: bearer token do Supabase (JWT do usuário), sempre com RLS. Validação com Zod.

| Método | Rota | Finalidade | Autorização | Erros |
|---|---|---|---|---|
| GET | `/api/v1/pools` | Listar piscinas acessíveis | membro ou `pool_shares` | 401 |
| POST | `/api/v1/pools` | Criar piscina (geometria opcional) | owner/admin | 400, 401, 403 |
| GET | `/api/v1/pools/:id` | Detalhe + última medição | leitura na piscina | 404 |
| POST | `/api/v1/pools/:id/measurements` | Registrar medição | owner/admin/technician | 400 (faixa física), 403 |
| GET | `/api/v1/pools/:id/measurements?cursor=` | Histórico paginado | leitura | — |
| POST | `/api/v1/calculations/dosage` | Calcular dose (não persiste) | autenticado | 200 com `status: "blocked"` quando faltam dados (não é erro HTTP) |
| POST | `/api/v1/treatment-plans` | Gerar plano a partir de uma medição | escrita na piscina | 409 se já houver plano ativo |
| POST | `/api/v1/treatment-plans/:id/steps/:step/apply` | Registrar aplicação (idempotente) | escrita | 409 etapa não liberada, 422 estoque |
| GET | `/api/v1/chemical-products` | Catálogo | autenticado | — |
| POST | `/api/v1/service-visits` | Abrir visita | technician+ | 403 |
| POST | `/api/v1/service-visits/:id/report` | Gerar PDF, salvar no Storage, retornar URL assinada + link wa.me | technician+ | 409 visita não concluída |
| POST | `/api/v1/uploads` | URL de upload assinada para foto | escrita | 413 tamanho |
| GET/POST | `/api/v1/clients`, `/inventory`, `/budgets` | CRUD B2B | admin+ | — |

Formato de erro: `{ "error": { "code": "FORBIDDEN", "message": "…", "details": {…} } }`.

---

## 11. Segurança e requisitos não funcionais

| Requisito | Situação | Ação |
|---|---|---|
| Auth segura | ✅ Supabase Auth | Adicionar troca de senha in-app e opção de MFA para contas B2B |
| RBAC | ✅ | Fase 12: `memberships.role` + `has_org_role()`; níveis por piscina `manage/write/read` em `pool_access()`. Fase 13: tela de equipe; `is_org_staff`/`is_org_admin` nas policies do CRM e da agenda |
| Cabeçalhos HTTP de segurança | 🟡 | CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` e HSTS em toda resposta (`src/lib/security/headers.ts`, aplicado no `next.config.ts`). `frame-ancestors 'none'` impede abrir o app em iframe de outro site. Falta: scripts com nonce (hoje `'unsafe-inline'`, porque o Next injeta scripts inline; o nonce exige montar a CSP no middleware a cada request). Origem nova chamada pelo navegador precisa entrar em `connect-src`/`img-src` |
| Isolamento multi-tenant | ✅ | Fase 12: RLS por organização/compartilhamento + testes SQL que tentam ler e gravar dados de outro usuário (`supabase/tests/017_multitenancy.test.sql`, rodam no CI local com PGlite) |
| Funções `SECURITY DEFINER` | ✅ | Bug #3 corrigido na migration 011; as funções novas seguem o padrão (`auth.uid()`, `search_path` fixo, sem `anon`) |
| LGPD | ❌ | Exportar meus dados (JSON), excluir conta (cascade + anonimizar logs), política de privacidade, base legal para dados de clientes B2B |
| Histórico químico imutável | 🟡 | Aplicações e movimentações de estoque são append-only (Fases 7 e 14); o `audit_log` cobre valores e equipe. Falta `engine_version` em cada registro |
| Proteção contra manipulação de dose | ❌ | Recalcular a dose no servidor ao registrar; gravar `calculated_amount` e `applied_amount`; sinalizar divergência > X% |
| Validação de entrada | 🟡 | Zod em toda action/endpoint; `check` constraints físicas no banco |
| Backup | ✅ Supabase (diário) | Ativar PITR no plano pago antes do B2B |
| Monitoramento | ❌ | Sentry (front + server), alertas de falha do cron |
| Testes | 🟡 | Ver seção 4.3 |
| Desempenho | 🟡 | Paginação do histórico de medições e média diária no gráfico acima de 30 medições (ROADMAP, "O que falta") |
| Offline | 🟡 | Fase 13: fila do atendimento em campo (IndexedDB) com sincronização idempotente. Aplicações de produto continuam online |

---

## 12. Roadmap proposto

Continua a numeração do `ROADMAP.md` (fases 1–6 concluídas).

| Fase | Conteúdo | Depende de | Complexidade | Riscos |
|---|---|---|---|---|
| **7 — Correções e segurança** | Bugs #1–#10; migration 011; testes de `volume.ts`; Zod nas actions; `queries.ts` por domínio; atualizar `CLAUDE.md` | — | Baixa | Nenhum relevante |
| **8 — Motor químico v2** | Seção 5; migrations 013–014; UI com fórmula, premissas e bloqueio; aviso legal | 7 | **Alta** | Constantes sem validação técnica; catálogo de produtos exige curadoria |
| **9 — Piscina completa + multi-piscina** ✅ | Migration 013; seletor de piscina (cookie `pool_id`); Detalhes da Piscina; fotos nas medições; onboarding | 7 | Média | Refatorar todo uso de `getPool()` |
| **10 — Plano de tratamento + diagnóstico** ✅ | Migration 014; stepper com temporizadores; `src/lib/diagnosis/`; controle de CYA | 8 | Alta | Árvores sem validação de especialista |
| **11 — Equipamentos e hidráulica** ✅ | Migration 016; calculadora de filtração; válvula seletora; pressão e retrolavagem; tarefas ligadas a equipamentos | 9 | Média | — |
| **12 — Multi-tenant + compartilhamento** ✅ | Migration 017; papéis (estrutura); convites; compartilhamento familiar; testes de RLS (SQL puro + PGlite, no lugar de pgTAP) | 9 | Alta | Reescrita de policies; regressão de acesso |
| **13 — B2B campo** ✅ | Migration 018; empresa e equipe; CRM (clientes, imóveis); agenda; atendimento offline; PDF + WhatsApp | 12 | Alta | Offline/sincronização |
| **14 — ERP** ✅ | Migration 019; estoque da empresa com lotes e movimentações; contratos; custo da visita; orçamentos com PDF; rentabilidade por mês, cliente e equipe; auditoria | 13 | Alta | — |
| **15 — Inteligência** ✅ | Migration 020; tendências, previsão de esgotamento e clima. **IA adiada para o futuro** (explicar o resultado do motor, nunca calculando, e OCR de fita) | 10 | Média | Alucinação: sempre mostrar os números do motor, não os da IA |

**Quick wins** (encaixam na fase 7):
- troca de senha em `/configuracoes`;
- banner "dados incompletos";
- ícone + texto em todo status;
- link "ver fórmula" na dosagem atual;
- remover `pool_volume` do formulário de medição.

---

### 12.1 Fase 12 — decisões e limites

- **Escopo B2C:** organização pessoal + compartilhamento por piscina. `organization_id` só em `pools`; as demais tabelas da piscina herdam o acesso pelo `pool_id`. Produtos, regras de dosagem e notificações seguem por usuário; tarefas passaram a poder pertencer à piscina na migration 021.
- **Níveis de acesso por piscina** (`pool_access()`): dono/admin da organização → `manage` (editar/excluir a piscina, volume, convites); técnico ou convite "Pode editar" → `write` (medições, planos, aplicações, equipamentos e registros); cliente ou convite "Só leitura" → `read`.
- **Segurança química entre pessoas:** todo membro vê todos os planos da piscina, então o intervalo de 4 h entre ácido e cloro vale mesmo quando cada etapa é aplicada por uma pessoa diferente.
- **Plano aberto por duas pessoas:** a tela do plano relê os dados do servidor ao voltar para a aba e a cada minuto; a Server Action sempre revalida a etapa, então uma etapa não é registrada duas vezes (mas avise quem aplica fisicamente).
- **Estoque:** a aplicação debita o estoque de quem aplica. Uma etapa de plano criada por outro membro aponta para o produto dele: quem não é o dono do produto usa "Feito" (registra sem débito).
- **CYA estimado** soma as aplicações de todos os membros via `pool_cya_applications()`, que não expõe custo nem observações.
- **Fotos:** um membro vê a foto de uma medição da piscina só se o dono da foto também tiver acesso à piscina (impede apontar uma medição para a foto de terceiros).
- **Convites:** link `/convite/<token>` de uso único, 7 dias, até 10 pendentes por piscina; o login preserva `?next=` (com proteção contra open redirect).
- **Pendências:** ~~tarefas por piscina~~ (feito na migration 021); transferência de piscina entre organizações; `audit_log`.

### 12.2 Fase 13 — decisões e limites

- **Empresa × pessoal:** cada usuário mantém a organização pessoal; a empresa é outra organização (`kind = business`, até 3 por usuário). Piscinas de clientes são criadas na empresa a partir do imóvel (`/piscinas/nova?imovel=…`). Não há transferência de piscina pessoal → empresa (pendente).
- **Papéis:** convite de equipe só para `admin` ou `technician`. O papel `client` da organização daria leitura de **todas** as piscinas da empresa (`pool_access_of`, migration 017), então o cliente final recebe o convite de compartilhamento da Fase 12 (só leitura) na piscina dele — testado em `supabase/tests/018_field_service.test.sql`. Só o dono convida administradores e muda papéis; admin remove técnicos; o dono não sai nem é removido.
- **CRM:** dono/admin escrevem, técnicos só leem. A organização do imóvel vem do cliente e a do atendimento vem da piscina (triggers): nada aponta para outra empresa. Cliente é arquivado, não excluído (excluir apagaria imóveis em cascata). Observações de acesso são vistas pela equipe toda: não guardar senhas.
- **Agenda:** horário sempre de Brasília (UTC−3 fixo, sem horário de verão desde 2019; `fromLocalInput`/`dayKey` em `src/lib/fieldService/agenda.ts`). Técnico agenda só para si ou sem técnico; quem faz check-in num atendimento sem técnico assume. Técnico só altera atendimento seu ou sem técnico; admin altera qualquer um. Ao sair da equipe, os atendimentos abertos da pessoa ficam sem técnico. Sem recorrência automática de visitas nem rotas (pendente).
- **Atendimento offline:** check-in, medição de chegada/saída, serviços (checklist), observações e check-out são eventos com id gerado no aparelho, guardados no IndexedDB e enviados em ordem para `POST /api/v1/service-visits/[id]/sync` (route handler: ids de Server Action mudam a cada deploy). O mesmo `applyVisitEvent` roda no aparelho e no servidor; o servidor para no primeiro erro, e o aparelho mantém o que não foi confirmado. Medições entram com o id do evento (repetir = sucesso). Check-out exige a medição de chegada.
- **Produtos não entram na fila:** a dose depende do estoque, do plano e do intervalo de 4 h entre ácido e cloro, então a correção química do atendimento usa o plano de tratamento (online). O relatório lista as aplicações feitas na piscina entre check-in e check-out por qualquer membro (`visit_applications()`, sem custo nem observações).
- **Página offline:** o atendimento guarda a própria página no cache do SW ao abrir, e `/pro` pré-carrega os atendimentos abertos de hoje. Atendimento nunca aberto com internet neste aparelho não abre offline. O dev server desliga o SW (`IS_DEV_HOST`): testar offline em build de produção.
- **Observações:** `service_visits.notes` é uma só: o que se escreve ao agendar aparece no atendimento e no relatório do cliente (o formulário avisa). Nota interna separada: pendente.
- **Relatório:** PDF gerado no servidor só para atendimento concluído e só pela equipe; salvo em `visit-reports/<empresa>/<atendimento>.pdf` (privado). O cliente recebe link assinado de 7 dias pelo WhatsApp (`wa.me/<telefone>` quando o cliente tem telefone com DDD). Gerar de novo sobrescreve o PDF e cria outro link.
- **Pendências:** contratos e recorrência de visitas, rotas, fotos próprias da visita (hoje: foto da medição), assinatura do cliente, e-mail do relatório, transferência de piscina entre organizações, WhatsApp Cloud API.

### 12.3 Fase 14 — decisões e limites

- **Estoque da empresa × pessoal:** `products.organization_id` nulo = pessoal (a regra da Fase 12 continua). Com empresa: a equipe lê (inclusive o custo de compra), dono/admin cadastram e movimentam. Um produto da empresa só pode ser aplicado pela equipe e em piscina da mesma empresa, com medição; isso vale também para as etapas do plano (RLS).
- **Qual produto a dose usa:** `productsForPool()` (painel, simulador e plano). Piscina da empresa → produtos da empresa; enquanto ela não tiver **nenhum produto ativo**, cada pessoa usa os próprios. Assim que houver um produto ativo, os pessoais saem das doses nessas piscinas. Outras piscinas → só os produtos da pessoa.
- **Lotes são a fonte do estoque:** `products.quantity` = soma dos lotes e `products.expiration_date` = a maior validade entre os lotes com saldo (o motor só descarta o produto quando todo o estoque venceu), mantidos por trigger. O app não altera a quantidade direto: ela só muda por entrada, contagem/descarte (com motivo), aplicação ou desativação do controle, sempre com movimentação. O estoque que já existia virou um lote "Estoque inicial".
- **Ordem de uso:** válidos que vencem antes → sem validade → vencidos. Vencido não bloqueia (a aplicação já aconteceu), mas gera alerta e pode ser descartado. Não dá para escolher o lote ao aplicar.
- **Unidade:** só muda com o estoque zerado; lotes da unidade antiga ficam fechados.
- **Custo da aplicação:** calculado no banco (custo do lote; sem ele, preço do produto). `p_cost` é ignorado. Se alguma parte não tem preço, o custo fica **nulo**, nunca subestimado. A prévia antes de aplicar usa só o preço do produto e pode diferir do valor gravado.
- **De quem é o custo:** a aplicação grava na hora a piscina, a empresa (se quem aplicou é da equipe) e se o estoque era da empresa. Sair da equipe não muda o passado. O produto de quem só tem compartilhamento nunca é custo da empresa; produto pessoal usado pela equipe em piscina da empresa é (dono/admin veem só a soma). Aplicações anteriores à 019 foram atribuídas pela equipe da época da migração.
- **Aplicação em dupla:** se duas pessoas aplicarem a mesma etapa com produto da empresa, o estoque é debitado uma vez; a segunda recebe um aviso.
- **Valores só para dono/admin:** técnicos e clientes leem `service_visits`, então preço e custos ficam em `visit_financials`. As páginas com valores ficam em `/pro/financeiro` e `/pro/orcamentos`, que o service worker não guarda no aparelho; a página do atendimento e a do cliente (guardadas offline) só têm o link.
- **Custo do atendimento:** produtos aplicados entre check-in e check-out + tempo × custo da hora + custo fixo + outros. O custo da hora e o fixo são **copiados ao concluir**: mudar o padrão vale só para os próximos. Sem valor = "não informado" (diferente de zero) e o total avisa que está incompleto. Atendimentos concluídos antes da 019 não têm custo da hora nem fixo até alguém preencher. Cada aplicação conta uma vez: se dois atendimentos da mesma piscina se sobrepõem, vale o que começou por último. Etapas marcadas como "Feito" não têm custo.
- **Receita (prevista, não é caixa):** contratos mensais proporcionais aos dias ativos no mês + preço avulso do atendimento + orçamentos **concluídos** (pela data da conclusão; aprovado ainda não conta). O sistema não cruza as três fontes: o mesmo serviço deve ser lançado em uma só (os formulários avisam).
- **Contratos:** o valor não muda; para reajustar, encerre e crie outro a partir do dia seguinte. Excluir é só para erro de cadastro (tira a receita de todos os meses). Cliente com contrato, orçamento ou atendimento com custos não pode ser excluído, só arquivado.
- **Histórico e piscinas:** excluir uma piscina apaga os atendimentos dela e, com eles, o preço e os custos. O custo dos produtos continua, em "fora de atendimento" e sem cliente. O atendimento guarda o cliente da conclusão; as aplicações fora de atendimento seguem o cliente atual da piscina.
- **Orçamentos:** gravados só por `save_budget` (cabeçalho e itens juntos, total calculado no banco) e `set_budget_status`. Fora do rascunho ficam travados (reabra para editar); vencido não pode ser enviado nem aprovado. O PDF só existe fora do rascunho, e gerar de novo sobrescreve o arquivo: links de 7 dias já enviados passam a mostrar a versão nova. Não é nota fiscal. Aprovação pelo cliente no app: pendente.
- **Auditoria:** `audit_log` (append-only, por trigger) de orçamentos, contratos, custos e equipe, sem os campos de observação; só empresas. Alterações de itens aparecem só pelo total. O CRM fica de fora para não copiar dados pessoais de clientes.
- **Pendências:** notificações no app (`notifications`; hoje só há alertas na tela), perdas e descartes no resultado, custo da hora por pessoa, despesas gerais, impostos e pagamentos, transferência de produtos entre pessoal e empresa ou entre técnicos (um estoque por empresa, sem separação por veículo), recorrência de visitas e rotas (já pendentes da Fase 13).

### 12.4 Fase 15 — decisões e limites

- **Nada desta fase muda uma dose.** Tendência, previsão e clima são só informação. Os limites ficam em `src/lib/intelligence/references.ts` (`INTELLIGENCE_REFS_VERSION`) e são **referência — validar** (o UV 8 segue a escala "muito alto" da OMS).
- **IA adiada (decisão de 2026-11-29):** a explicação do resultado e a leitura da foto da fita ficam para o futuro. Não há código, rota, tabela nem variável de IA no projeto. Regra mantida para quando entrar: a IA nunca calcula dose, e a tela sempre mostra os números do motor.
- **Privacidade (LGPD):** a busca envia à Open-Meteo só o texto digitado, e a previsão, só a coordenada aproximada. Ao usar a localização do aparelho, o navegador envia a coordenada aproximada à BigDataCloud, que também vê o IP da pessoa. Falta incluir a Open-Meteo e a BigDataCloud na política de privacidade (pendente, §11).
- **Tendência:** regressão linear pelo **tempo** das medições dos últimos 30 dias (até 100). Exige 4 medições em pelo menos 7 dias. Pouca variação = estável; muita oscilação ou linha que não explica a variação = "oscilando", sem linha. A linha nunca passa da última medição. Só pH, cloro livre e alcalinidade, os dos gráficos. A tendência usa a faixa do motor (ajustada pelo CYA da última medição); as linhas "Ideal" do gráfico continuam fixas.
- **Previsão de estoque:** uso médio (só aplicações, na unidade atual) dividido pelo período com estoque controlado, até 90 dias. Exige 14 dias de controle e 3 dias diferentes de uso; sem isso, não há previsão. Contagens e descartes não são uso. Acima de 180 dias mostra só "mais de 180 dias". Limites: considera uso constante (sem estação nem visitas agendadas), dias sem estoque contam como sem uso (a previsão fica longa demais) e o estoque já vencido entra na quantidade. Se o controle foi parado com o estoque já zerado, não há registro da parada, e o intervalo conta como sem uso.
- **Clima:** local por piscina (cidade buscada pelo nome **ou localização do aparelho**), opcional, só quem administra altera (todos os membros veem). A localização é pedida só no toque do botão, lida uma vez (sem acompanhar a pessoa) e arredondada **no aparelho** antes do envio; precisão pior que 10 km é recusada. Ela é salva como local da piscina, então vale usar quando estiver nela, e recebe o nome do lugar ("Campinas, São Paulo, BR"), dado pela BigDataCloud. Se o serviço falhar ou passar de 4 s, o local é salvo como "Local marcado pelo aparelho". Locais salvos antes disso mantêm esse texto até alguém usar a localização do aparelho de novo. Exige HTTPS ou `localhost`: não funciona no celular por `http://192.168…`. A coordenada é arredondada para 2 casas (~1 km), e a previsão de 3 dias fica em cache por 1 hora. Alertas de calor/UV (medir mais o cloro) e chuva forte (medir depois). Quem administra cadastra, troca ou remove o local no próprio Início ("Alterar local") ou em `/piscinas/[id]`. O Início sempre explica a falta do clima: sem local, quem administra vê um atalho para informá-lo (ou o aviso de que falta a migration 020); se a Open-Meteo falhar, o card avisa. Crédito à Open-Meteo (CC BY 4.0) e ao GeoNames na tela. Horário de Brasília em todas as cidades. A piscina da empresa não herda o endereço do imóvel.
- **Licença da Open-Meteo:** a API gratuita é **só para uso não comercial** e tem limite por IP. **Decisão (2026-12-05):** o app é de uso pessoal por enquanto, então o plano gratuito basta; uso por empresas fica para o futuro, e só então escolher entre plano pago, esconder o clima nas piscinas da empresa ou trocar de serviço. Antes de usar em empresas ou cobrar pelo app, contrate um plano e defina `OPEN_METEO_API_KEY`, `OPEN_METEO_FORECAST_URL` e `OPEN_METEO_GEOCODING_URL` (o endereço pago da busca de cidades não está nas páginas consultadas: confirme com eles). A chave só vai para endereços definidos por variável.
- **Regras da BigDataCloud:** a API gratuita (sem chave) só pode ser chamada **pelo navegador**, com a posição **atual** do aparelho e com permissão. Nunca chamá-la pelo servidor nem com coordenadas salvas. As páginas consultadas não falam de uso comercial: confirme com eles antes de cobrar pelo app.
- **Pendências:** IA (explicação e leitura da foto da fita), ~~índice de Langelier~~ (feito em 2026-12-05, `lsi.ts`), notificação push dos alertas, política de privacidade.

## 13. Critérios de aceite do próximo MVP (fases 7–9)

- [x] O cron diário envia push (rota responde 200 a GET com `CRON_SECRET`), e cada usuário recebe lembrete baseado na **própria** última medição. _(2026-12-05: implementado em `api/push/notify/route.ts`. 2026-12-18: teste da rota em `api/push/notify/__tests__/route.test.ts`; só apaga inscrição com 404/410, soma os envios de todos os usuários e usa uma tag por tipo de aviso. Usa a medição mais recente entre todas as piscinas acessíveis: uma piscina parada não gera lembrete se outra foi medida.)_
- [x] `apply_product_usage` chamada com um `product_id` de outro usuário falha (teste automatizado). _(`019_erp.test.sql`, "no apply": produto de outra empresa; "no apply of a personal product": produto pessoal de outro usuário, inclusive para a equipe da empresa do dono — 2026-12-18)_
- [x] Aplicar 500 g de um produto cadastrado em kg debita 0,5 kg. _(`applications.ts` converte antes da RPC; teste em `finance.test.ts`)_
- [x] Nenhuma dose numérica aparece sem concentração/pureza conhecida; nesse caso a UI mostra quais dados faltam. _(Decisão de 2026-12-05: produto do usuário sem concentração/pureza da embalagem → `blockedReason`. Sem produto cadastrado, a sugestão genérica de referência continua aparecendo, identificada como tal)_
- [x] Toda dose exibida tem fórmula, entradas e premissas acessíveis em 1 toque. _("Ver cálculo", `DosageDetailsView`; testes em `DosageCard.test.tsx` e `chemistry/dosage.test.ts`)_
- [x] As fórmulas de alcalinidade, cloro e dureza batem com exemplos calculados à mão (testes). _(`chemistry.test.ts`)_
- [x] pH sem alcalinidade medida → dose bloqueada. _(Garantido pela construção: alcalinidade obrigatória no formulário e `not null` no banco; TA baixa demais → `LOW_ALKALINITY`. Campo vazio testado em `validation.test.ts` — 2026-12-18)_
- [ ] Usuário cadastra 2+ piscinas, alterna entre elas, e cada uma tem histórico próprio. _(Implementado na Fase 9; sem teste automatizado)_
- [x] Cadastro por geometria calcula volume e área; o volume manual continua possível. _(`volume.test.ts`, `PoolForm.test.tsx`)_
- [x] Aviso legal visível no resultado e no plano. _(`DosageCard.test.tsx` e `plano/__tests__/page.test.tsx` — 2026-12-18)_
- [x] `npm run lint`, `tsc`, `npm test` e build passam no CI. _(Todos em `ci.yml`, mais `test:sql`; passaram localmente em 2026-12-05)_

---

## 14. Pendências de decisão e validação

| Item | Por quê | Quem |
|---|---|---|
| Constantes de CYA por produto (tricloro/dicloro), modelo de pH por TA, limites de CC e de CYA por sanitização | A spec proíbe inventar valores; precisam de fonte (fabricante, literatura técnica, responsável químico) | Responsável técnico |
| Catálogo inicial de produtos (marcas brasileiras + FDS) | Base para "sem ficha, sem número" | Produto + técnico |
| Ordem B2C-primeiro × B2B-primeiro | Muda a sequência 8–11 × 12–14 | Dono do produto (recomendação: B2C primeiro, porque o motor é a base de ambos) |
| Monetização (planos, Stripe) | Fora do escopo deste levantamento | Dono do produto |
| WhatsApp Cloud API × link `wa.me` | Custo e aprovação da Meta | Dono do produto |

---

## 15. Cobertura da especificação

| Seção da spec | Onde está neste documento | Situação |
|---|---|---|
| 1. Visão geral e requisitos | §1, §3 | Gap mapeado |
| 2. Arquitetura técnica | §4.1, §4.3 | Coberto (decisão justificada) |
| 3. Diagrama de arquitetura | §4.2 | Coberto |
| 4. Modelagem do banco | §7.2, §7.4 | Coberto em nível de campos-chave |
| 5. Diagrama ER | §7.3 | Coberto |
| 6. SQL DDL | §7.5 (RLS) | **Parcial:** o DDL completo será escrito por migration em cada fase |
| 7. Motor de dosagem | §5 | Coberto |
| 8. Código TS e testes | §5.4, §5.6 | **Parcial:** contrato e casos definidos; implementação na fase 8 |
| 9. Segurança química | §6 | Coberto |
| 10. Fluxos de diagnóstico | §8 | Coberto |
| 11. Sitemap B2C/B2B | §9.1, §9.2 | Coberto |
| 12. Protótipos | §9.3 | **Parcial:** requisitos por tela; protótipos visuais a produzir |
| 13. APIs | §10 | Coberto em nível de contrato |
| 14. Não funcionais | §11 | Coberto |
| 15. Roadmap | §12 | Coberto |
| 16. Aceite do MVP | §13 | Coberto |
