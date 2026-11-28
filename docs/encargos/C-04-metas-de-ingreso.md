Panel de indicadores, Etapa C: metas de ingreso

## Contexto y autorización (Andrés, 28-nov)

C-01 a C-03 dejaron `/taller/indicadores` como panel con reportes descargables (BG-D55, BG-D56, en `main`). Falta el bloque 7 de la hoja de ruta (`blueprints/roadmap/dashboard-financiero.md`): "meta de ingreso del período, ingreso proyectado y avance". Andrés decidió el 28-11-2026:

- **Tipo de meta:** un monto por mes. Se fija para el mes en curso y rige en los meses siguientes hasta que se cambie. Cada mes conserva la suya, así el historial muestra si se cumplió.
- **Quién y dónde:** solo el dueño (`shop.manage`), en una tarjeta nueva de `/taller/mi-taller`. Administración ve el avance en el panel (`dashboard.finance`), pero no la cambia.
- **Proyección:** por días de atención. Ritmo de los días hábiles ya transcurridos × días hábiles del mes. Días hábiles = días con horario de recepción en `shops.reception_hours` que no son feriado (`HOLIDAYS`).
- **Cifra que se compara:** los ingresos del panel. Todos los pagos vigentes del mes, la misma definición que `financeIndicators(...).income.grossClp`.

Agrega la **decisión BG-D58** en `blueprints/bike-garage/blueprint.md` §20.3, como fila nueva después de BG-D57:

> | BG-D58 | **Metas de ingreso por mes** (decisión del dueño, 2026-11-28, rama `feat/metas-ingreso`, encargo `docs/encargos/C-04-metas-de-ingreso.md`): el dueño (`shop.manage`) fija en `/taller/mi-taller` la meta mensual de ingreso, que se guarda en `income_goals` (`schema-goals.ts`, archivo diecisiete de la cadena) con una fila por sucursal y mes (primer día del mes local). La meta vigente de un mes es la fila más reciente con mes ≤ ese mes; 0 significa sin meta. El panel (`dashboard.finance`) muestra siempre el mes en curso, sin importar el rango elegido: meta, ingresos a la fecha (misma definición que "Ingresos" del panel), avance, proyección al cierre por días hábiles (días con horario de recepción que no son feriado; sin horario, días corridos), ritmo necesario por día hábil restante y los últimos seis meses con meta. Sin isla ni JavaScript; el reporte CSV no cambia | Monto fijo único; proyección por días corridos; comparar con el balance neto | Cada mes guarda su meta y el historial no se reescribe; un taller que cierra domingos y feriados no ve una proyección subestimada; los ingresos son la cifra que ya muestran el panel y el CSV | El dueño pide metas por mecánico o por servicio, o metas de balance |

## Lee antes

`AGENTS.md`; `.claude/rules/database.md`; `.claude/rules/server-api.md`; `.claude/rules/taller-domain.md`; `.claude/rules/taller-ui.md`; `.claude/rules/ui-design.md`; `src/server/db/schema-costing.ts` y `src/server/taller/costing.ts` (patrón de tabla por sucursal con upsert y auditoría); `src/server/taller/indicators-finance.ts` (función `income` y `paymentScope`: la definición de ingresos); `src/server/booking/holidays.ts`; `src/lib/time.ts`; `src/pages/taller/mi-taller.astro`; `src/pages/taller/indicadores.astro`; `src/server/taller/indicators-view.ts` y los componentes de `src/components/taller/indicators/`.

## No negociables que tocan este encargo

- Regla de código 5: toda entrada externa pasa por zod antes de tocar `src/server/**`.
- No negociables 8 y 20: `branch_id` NOT NULL en `income_goals`; ninguna consulta sin el `branch_id` del actor; prueba de dos talleres.
- Regla de código 14: ningún dato de un taller en `src/`.
- No negociables 2, 4 y 5: no editar `drizzle/` a mano (solo `pnpm db:generate`), no migrar, no commitear secretos ni `.env`.
- Archivos < 400 líneas, funciones < 50; `now` por parámetro, nunca `new Date()` en `src/server/**`.

## Rama y reparto

Rama `feat/metas-ingreso`, sobre el último commit (árbol limpio). Pruebas primero, en rojo. Corre `pnpm db:generate` una vez después de escribir el esquema y anota en el reporte el archivo generado (debe ser `drizzle/0049_*.sql`, solo `CREATE TABLE income_goals`, su índice único, sus CHECK y sus FK). **No** corras `pnpm db:migrate`, `db:check`, `test:tablet`, `smoke` ni `gate` (sin red). Cierre: `pnpm format && pnpm check && pnpm test && pnpm build` en verde; sin commits ni push (Claude migra la base dev, corre `pnpm gate`, revisa en el navegador y commitea: `feat: set a monthly income goal and track it on the dashboard`).

## Reglas de negocio decididas

| Tema | Regla |
|---|---|
| Tabla | `income_goals` en `src/server/db/schema-goals.ts` (nuevo, importa solo de `./schema.ts`): `id uuid` pk `defaultRandom()`; `branch_id uuid not null` FK `branches` restrict; `month date not null` (primer día del mes, fecha local); `amount_clp integer not null`; `updated_by uuid not null` FK `users` restrict; `created_at`, `updated_at`. Índice único `uq_income_goals_branch_month (branch_id, month)`; CHECK `income_goals_month_check` `extract(day from month) = 1`; CHECK `income_goals_amount_check` `amount_clp between 0 and 2000000000`. `export const goalTables = [incomeGoals] as const;` y `...goalTables` en `scripts/db-check.ts` después de `...costingTables`. |
| Meta vigente | Para un mes `M` (`AAAA-MM-01`): la fila de la sucursal con el `month` más reciente ≤ `M`. Sin fila, o con `amount_clp = 0`, el mes no tiene meta. |
| Fijar la meta | Solo `shop.manage`; sin permiso, `{ ok: false, code: "forbidden" }` sin escribir. El monto llega como texto del formulario: se quitan espacios, `$` y puntos de miles; debe quedar solo dígitos, entero entre 0 y 2.000.000.000. Si no, `{ ok: false, code: "validation_error", fields: { amount: "Escribe un monto en pesos, sin decimales." } }`. Se hace upsert de la fila del mes en curso (`localToday(now)` → primer día) con `onConflictDoUpdate` sobre (`branch_id`, `month`), en una transacción con `recordAudit` (`action: "income_goal.saved"`, `entity: "income_goal"`, `details: { month, amountClp }`). Los meses anteriores nunca se tocan. |
| Ingresos del mes | Suma de `payments.amount_clp` vigentes (`voided_at` nulo) de la sucursal con `received_at` en [primer día del mes 00:00, día siguiente a hoy 00:00) en `America/Santiago`. Debe coincidir con `financeIndicators(db, actor, { from: primerDía, to: hoy }, now).income.grossClp` (prueba que lo compara). Para el historial, una sola consulta agrupada por mes local (`date_trunc('month', received_at at time zone <TIMEZONE>)`, con `TIMEZONE` como parámetro). |
| Días hábiles | Días del mes cuyo día de semana ISO (`"1"` lunes … `"7"` domingo, las claves de `WeekHours`) tiene horario no nulo en `shops.reception_hours` del taller de la sucursal y que no están en `HOLIDAYS`. Transcurridos: hábiles ≤ hoy (hoy cuenta). Restantes: hábiles > hoy. Si el mes no tiene ningún día hábil (taller sin horario), se usan los días corridos para los tres conteos. |
| Proyección | `round(ingresos ÷ transcurridos × total)`; con 0 transcurridos, `null`. |
| Avance y ritmo | Avance `round(ingresos × 100 ÷ meta)` (puede pasar de 100). Ritmo esperado a hoy `round(transcurridos × 100 ÷ total)`. Ritmo necesario: si ingresos ≥ meta, 0; si quedan días hábiles, `ceil((meta − ingresos) ÷ restantes)`; si no quedan, `null`. |
| Estado | `sin_meta` (sin meta); `cumplida` (ingresos ≥ meta); `sin_ritmo` (proyección `null`); `en_camino` (proyección ≥ meta); `bajo_ritmo` (el resto). Textos: "Sin meta", "Meta cumplida", "Recién empieza el mes", "En camino", "Bajo el ritmo". Clases existentes, nunca solo color: `cumplida` y `en_camino` → `status status--activo`; `bajo_ritmo` → `status status--bajo`; `sin_meta` y `sin_ritmo` → `status`. |
| Historial | Los seis meses completos anteriores al mes en curso que tienen meta vigente (> 0), del más reciente al más antiguo: mes, meta vigente de ese mes, ingresos y cumplimiento `round(ingresos × 100 ÷ meta)`. |
| Panel | Sección nueva después de "Visión general": `SectionHeader` con sobretítulo "Meta del mes", título "Cómo va el mes" y bajada "Siempre el mes en curso, sin importar el rango elegido.". Con meta: la etiqueta de estado; cinco datos (`dl.panel-facts` o `KpiTile` sin delta): Meta, Ingresos a la fecha, Avance, Proyección al cierre, Ritmo necesario ("$X por día hábil", "Meta cumplida" o "—"); una barra SVG de avance (`<svg role="img" aria-label="Avance N % de la meta; ritmo esperado a hoy M %">`, pista `--hatch`, relleno `--ink`, una marca vertical en el ritmo esperado, ancho recortado a 100 %) con el texto "Ritmo esperado a hoy: M %" debajo; la línea "Al <día> de <mes> · <transcurridos> de <total> días hábiles"; y, si hay historial, una tabla `dense` con caption "Últimos meses" (Mes, Meta, Ingresos, Cumplimiento). Sin meta: "Aún no hay meta para este mes." y, solo si el usuario tiene `shop.manage`, el enlace `a.btn.ghost` "Fijar meta en Mi taller" a `/taller/mi-taller#meta`. Montos con `formatClp`, `tabular-nums`. Nada de `<script>` ni `style=""` en línea. |
| Mi taller | Tarjeta nueva "Meta de ingreso" (`id="meta"`) con su propio formulario POST (`accion=meta`, campo `amount`, `inputmode="numeric"`, etiqueta "Meta mensual de ingreso (CLP)", valor actual formateado sin `$`), ayuda: "Se compara con los ingresos del panel (todos los pagos del mes). Rige desde este mes y se repite hasta que la cambies. Escribe 0 para no usar meta.", y, si hay meta, "Vigente desde <mes año>". Botón "Guardar meta" (es su propia zona: `.btn` primario). Éxito → 303 a `/taller/mi-taller?hecho=meta` con el aviso "Meta guardada." como los otros `hecho`; error → 422 con el mensaje bajo el campo y el valor enviado. El POST ya pasa por `isAllowedOrigin` y `shop.manage`. |

## Qué hacer

**`src/server/db/schema-goals.ts` (nuevo)** según la tabla. Luego `pnpm db:generate`.

**`src/server/taller/income-goal-rules.ts` (nuevo, funciones puras, sin base):** `parseGoalAmount(text: string): number | null`; `monthStart(date: string): string`; `businessDays(month: string, hours: WeekHours, holidays: ReadonlyMap<string, string>): string[]` y `monthDayCounts(month, today, hours, holidays): { total; elapsed; remaining }` (con la regla de respaldo de días corridos); `projectIncome`, `requiredDaily`, `goalStatus` y `GOAL_STATUS_LABELS`. Día de semana con luxon en `TIMEZONE`.

**`src/server/taller/income-goals.ts` (nuevo, < 400 líneas):**
- `setIncomeGoal(db: AppDb, actor: SessionUser, input: { amount: string }, now: Date): Promise<{ ok: true } | { ok: false; code: "forbidden" } | { ok: false; code: "validation_error"; fields: { amount: string } }>`, con zod sobre `input`.
- `myIncomeGoal(db, actor, now): Promise<{ amountClp: number | null; sinceMonth: string | null } | null>` (`null` sin `shop.manage`).
- `incomeGoalProgress(db, actor, now): Promise<IncomeGoalProgress | null>` (`null` sin `dashboard.finance`), con `month`, `today`, `goalClp`, `incomeClp`, `progressPct`, `expectedPct`, `days: { total; elapsed; remaining }`, `projectedClp`, `requiredDailyClp`, `status` e `history`.
- El horario del taller sale de `shops.reception_hours` por `branches.shop_id` de `actor.branchId`.

**`src/server/taller/income-goal-view.ts` (nuevo):** `incomeGoalView(progress: IncomeGoalProgress, canManage: boolean)` → modelo ya formateado (textos, montos, clases de estado, porcentaje de la barra, filas del historial, fechas en `es-CL`), para que el componente no importe `src/server/**`.

**`src/components/taller/indicators/IncomeGoal.astro` (nuevo)**, estilos en su `<style is:global>` bajo `.taller`, solo tokens. Uso en **`src/pages/taller/indicadores.astro`** (calcular `incomeGoalProgress` y `incomeGoalView(progress, can(user.role, "shop.manage"))`; la página sigue < 400 líneas).

**`src/pages/taller/mi-taller.astro`:** rama `accion=meta` en el POST, la tarjeta y el aviso `hecho=meta`.

**Documentación:** BG-D58 en el blueprint; `README.md` (sección de indicadores: un párrafo sobre la meta); `blueprints/roadmap/dashboard-financiero.md` (Etapa C hecha: metas en `feat/metas-ingreso`, BG-D58; pregunta abierta 3 respondida: "monto por mes que se repite hasta cambiarlo (28-11-2026)"); fila C-04 en la tabla "Etapa C" de `docs/encargos/README.md` (esquema `income_goals`, tag `c-04`); `CLAUDE.md` (fila "Esquema"), `AGENTS.md` (línea 73) y `.claude/rules/database.md` (línea 11 y la lista de arreglos): "dieciséis" → "diecisiete" archivos, `← schema-goals.ts (income_goals, meta mensual por sucursal, BG-D58)` al final de la cadena y `goalTables` en la lista; `docs/ventanas/c-04-metas.md` (nuevo): publicar en Replit propaga la tabla `income_goals` vacía; no cambia ningún CHECK existente, no hay datos que migrar ni script que correr; el dueño fija la meta desde Mi taller.

## Pruebas (nuevas, primero en rojo)

- `tests/unit/income-goal-rules.test.ts`: `parseGoalAmount` ("1.500.000", "$ 2.000.000", "0" válidos; "abc", "-5", "1,5", "2000000001", "" inválidos); `businessDays` de noviembre de 2026 con domingo cerrado y un feriado inyectado; respaldo a días corridos sin horario; proyección con 0 transcurridos → `null`; ritmo necesario con y sin días restantes; los cinco estados.
- `tests/integration/income-goals.test.ts` (PGlite, `now` fijo, por ejemplo `2026-11-18T15:00:00Z`): administración, recepción y mecánico reciben `forbidden` al fijar y no se escribe fila; el dueño fija y queda una fila con `month` `2026-11-01`; fijar de nuevo el mismo mes actualiza la misma fila; una meta de septiembre rige en noviembre; 0 → `sin_meta`; ingresos del mes = `financeIndicators(...).income.grossClp` del mismo rango; un pago anulado y uno de octubre no cuentan; mecánico y recepción → `incomeGoalProgress` `null`, administración lo recibe; historial de seis meses con cumplimiento; fila de auditoría `income_goal.saved` sin datos personales.
- `tests/integration/income-goals-isolation.test.ts` (`seedTwoShops`): la meta y los pagos de un taller no aparecen en el otro.
- `tests/integration/mi-taller-meta-page.test.ts`: dueño POST `accion=meta` → 303 `?hecho=meta`; monto inválido → 422 con el mensaje; origen ajeno → 403; administración → 403.
- `tests/integration/indicadores-goal-page.test.ts`: con meta, el panel muestra el `h2` "Cómo va el mes", "Proyección al cierre" y el `<svg>` con su `aria-label`; sin meta, "Aún no hay meta para este mes." con el enlace para el dueño y sin enlace para administración.
- `e2e/metas-ingreso.spec.ts`: el dueño escribe una meta en Mi taller, ve "Meta guardada.", abre el panel y ve "Cómo va el mes" con el monto; a 820×1180 la página no desborda en horizontal.

## No cambiar

- `indicators.ts`, `indicators-finance.ts`, `indicators-customers.ts`, `indicators-dashboard.ts`, `indicators-series.ts`, `indicators-funnels.ts`, `indicators-view.ts`, `indicators-export*.ts`, `permissions.ts`, `rules.ts`, `my-shop.ts`, `create-shop.ts`, `costing*.ts`.
- Los componentes existentes de `src/components/taller/indicators/`, `TallerLayout.astro`, los CSS globales, `tokens.css`.
- Los demás archivos de esquema y `drizzle/` a mano; `e2e/global-setup.ts`, `e2e/fixtures.ts`, `playwright.config.ts`; `.env.example`.
- Ninguna prueba existente. Si una falla, detente y reporta con el diff.
- Siembra órdenes solo con estados nuevos (`creado`, `diagnostico`, `esperando_aprobacion`, `en_progreso`, `esperando_repuesto`, `en_pausa`, `lista_para_retirar`, `pagado`, `entregada`, `cancelada`), nunca los heredados.

## Verificación

1. Codex: `pnpm format && pnpm check && pnpm test && pnpm build` → exit 0.
2. Claude: `pnpm db:migrate && pnpm db:check` (base dev), `pnpm test isolation`, `pnpm build && pnpm test:tablet e2e/metas-ingreso.spec.ts`, `pnpm format && pnpm gate` → exit 0; capturas 1280×800 y 820×1180 del panel con meta y de la tarjeta de Mi taller.

## Reporte

Archivo por archivo: qué cambió y por qué; archivo generado en `drizzle/`; pruebas nuevas (una línea cada una); tamaño en líneas de `income-goals.ts`, `indicadores.astro` y `mi-taller.astro`; lo que no pudiste resolver.
