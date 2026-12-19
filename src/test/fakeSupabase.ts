// In-memory stand-in for the parts of the Supabase query builder used by route
// handlers, for tests only. Tables are plain arrays of rows; filters (eq, in, lte,
// gte, is), order and limit are applied like PostgREST would. `select` returns
// whole rows (column lists are ignored). Every call is recorded in `calls`.

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;
export type DbError = { code?: string; message: string };

export interface FakeCall {
  table: string;
  op: "select" | "delete" | "insert" | "upsert" | "update";
  filters: [string, string, unknown][];
  values?: unknown;
}

export interface FakeDbOptions {
  /** Forces an error for an operation on a table, e.g. { "push_subscriptions.upsert": {...} } */
  errors?: Record<string, DbError>;
  /** Unique column per table, used by upsert's onConflict */
  unique?: Record<string, string>;
}

export function fakeDb(tables: Record<string, Row[]>, options: FakeDbOptions = {}) {
  const calls: FakeCall[] = [];

  function from(table: string) {
    tables[table] ??= [];
    const filters: Filter[] = [];
    const recorded: FakeCall["filters"] = [];
    let op: FakeCall["op"] = "select";
    let values: unknown;
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limit: number | null = null;
    let single = false;

    const builder = {
      select() {
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      insert(v: unknown) {
        op = "insert";
        values = v;
        return builder;
      },
      upsert(v: unknown) {
        op = "upsert";
        values = v;
        return builder;
      },
      update(v: unknown) {
        op = "update";
        values = v;
        return builder;
      },
      eq(column: string, value: unknown) {
        recorded.push([column, "eq", value]);
        filters.push((r) => r[column] === value);
        return builder;
      },
      in(column: string, list: unknown[]) {
        recorded.push([column, "in", list]);
        filters.push((r) => list.includes(r[column]));
        return builder;
      },
      lte(column: string, value: string | number) {
        recorded.push([column, "lte", value]);
        filters.push((r) => (r[column] as string | number) <= value);
        return builder;
      },
      gte(column: string, value: string | number) {
        recorded.push([column, "gte", value]);
        filters.push((r) => (r[column] as string | number) >= value);
        return builder;
      },
      is(column: string, value: null) {
        recorded.push([column, "is", value]);
        filters.push((r) => (r[column] ?? null) === value);
        return builder;
      },
      not(column: string, operator: "is", value: null) {
        recorded.push([column, `not.${operator}`, value]);
        filters.push((r) => (r[column] ?? null) !== value);
        return builder;
      },
      order(column: string, opts: { ascending?: boolean } = {}) {
        orderBy = { column, ascending: opts.ascending ?? true };
        return builder;
      },
      limit(n: number) {
        limit = n;
        return builder;
      },
      maybeSingle() {
        single = true;
        return builder;
      },
      then<T>(resolve: (r: { data: unknown; error: DbError | null }) => T, reject?: (e: unknown) => T) {
        try {
          return Promise.resolve(resolve(run())).catch(reject);
        } catch (e) {
          return reject ? Promise.resolve(reject(e)) : Promise.reject(e);
        }
      },
    };

    function run(): { data: unknown; error: DbError | null } {
      calls.push({ table, op, filters: recorded, values });
      const forced = options.errors?.[`${table}.${op}`];
      if (forced) return { data: null, error: forced };
      const rows = tables[table];
      const matches = (r: Row) => filters.every((f) => f(r));

      if (op === "delete") {
        const removed = rows.filter(matches);
        tables[table] = rows.filter((r) => !matches(r));
        return { data: removed, error: null };
      }
      if (op === "insert" || op === "upsert") {
        const list = (Array.isArray(values) ? values : [values]) as Row[];
        const key = options.unique?.[table];
        for (const row of list) {
          const existing = op === "upsert" && key ? tables[table].findIndex((r) => r[key] === row[key]) : -1;
          if (existing >= 0) tables[table][existing] = { ...tables[table][existing], ...row };
          else tables[table].push({ ...row });
        }
        return { data: list, error: null };
      }
      if (op === "update") {
        const changed = rows.filter(matches);
        for (const r of changed) Object.assign(r, values as Row);
        return { data: changed, error: null };
      }

      let data = rows.filter(matches);
      if (orderBy) {
        const { column, ascending } = orderBy;
        data = [...data].sort((a, b) => {
          const x = a[column] as string | number;
          const y = b[column] as string | number;
          return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
        });
      }
      if (limit !== null) data = data.slice(0, limit);
      return { data: single ? (data[0] ?? null) : data, error: null };
    }

    return builder;
  }

  return { from, calls, tables };
}
