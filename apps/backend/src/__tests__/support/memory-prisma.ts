import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * A small in-memory stand-in for the Prisma client, built from prisma/schema.prisma, so a test can
 * follow data through many modules without a database. It covers the query features this code base
 * uses and throws on anything else. It does not check SQL, indexes, migrations or concurrency.
 */
type Row = Record<string, any>;
interface Field { name: string; type: string; list: boolean; optional: boolean; attrs: string; from?: string[]; to?: string[]; relation?: string }
interface Model { fields: Map<string, Field>; uniques: string[][] }

const names = (text: string | undefined) => (text ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function parseSchema(source: string): { models: Map<string, Model>; enums: Set<string> } {
  const models = new Map<string, Model>();
  for (const [, model, body] of source.matchAll(/^model (\w+) \{\r?\n([\s\S]*?)^\}/gm)) {
    const fields = new Map<string, Field>();
    const uniques: string[][] = [];
    for (const line of body.split(/\r?\n/).map((l) => l.replace(/\/\/.*$/, '').trim())) {
      const block = /^@@(?:unique|id)\(\[([^\]]+)\]/.exec(line);
      if (block) uniques.push(names(block[1]));
      const parsed = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
      if (!parsed) continue;
      const [, name, type, list, optional, attrs] = parsed;
      fields.set(name, {
        name, type, list: Boolean(list), optional: Boolean(optional), attrs,
        ...(/@relation/.test(attrs)
          ? {
              relation: /@relation\((?:name:\s*)?"([^"]+)"/.exec(attrs)?.[1],
              ...(/fields:/.test(attrs)
                ? { from: names(/fields:\s*\[([^\]]+)\]/.exec(attrs)?.[1]), to: names(/references:\s*\[([^\]]+)\]/.exec(attrs)?.[1]) }
                : {}),
            }
          : {}),
      });
      if (/@(id|unique)\b/.test(attrs)) uniques.push([name]);
    }
    models.set(model, { fields, uniques });
  }
  return { models, enums: new Set([...source.matchAll(/^enum (\w+)/gm)].map((m) => m[1])) };
}

const isPlain = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v);
const comparable = (v: any) => (v instanceof Date ? v.getTime() : v);
const same = (a: any, b: any) => comparable(a ?? null) === comparable(b ?? null);
const OPERATORS = new Set(['equals', 'not', 'in', 'notIn', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith', 'endsWith', 'mode', 'has', 'hasSome']);

export function createMemoryPrisma() {
  const { models } = parseSchema(readFileSync(path.resolve(__dirname, '../../../prisma/schema.prisma'), 'utf8'));
  let tables = new Map<string, Row[]>([...models.keys()].map((name) => [name, []]));
  let clock = Date.now();
  const rows = (model: string) => tables.get(model)!;
  const modelOf = (key: string) => key[0].toUpperCase() + key.slice(1);

  function related(model: string, field: Field, row: Row): Row[] {
    if (field.from) return rows(field.type).filter((r) => field.from!.every((k, i) => row[k] != null && same(r[field.to![i]], row[k])));
    const back = [...models.get(field.type)!.fields.values()].find((f) => f.type === model && f.from && f.relation === field.relation);
    if (!back) throw new Error(`memory-prisma: no other side for ${model}.${field.name}`);
    return rows(field.type).filter((r) => back.from!.every((k, i) => same(r[k], row[back.to![i]])));
  }

  function scalarMatches(value: any, filter: any, where: string): boolean {
    if (!isPlain(filter)) return same(value, filter);
    if (Object.keys(filter).some((k) => !OPERATORS.has(k))) throw new Error(`memory-prisma: unsupported filter on ${where}: ${JSON.stringify(filter)}`);
    const lower = (v: any) => (filter.mode === 'insensitive' && typeof v === 'string' ? v.toLowerCase() : v);
    const v = lower(value);
    return Object.entries(filter).every(([op, raw]) => {
      if (raw === undefined || op === 'mode') return true;
      const arg: any = lower(raw);
      switch (op) {
        case 'equals': return same(v, arg);
        case 'not': return isPlain(arg) ? !scalarMatches(value, arg, where) : !same(v, arg);
        case 'in': return arg.some((x: any) => same(v, lower(x)));
        case 'notIn': return !arg.some((x: any) => same(v, lower(x)));
        case 'has': return Array.isArray(v) && v.includes(arg);
        case 'hasSome': return Array.isArray(v) && arg.some((x: any) => v.includes(x));
        default:
          if (v == null) return false;
          if (op === 'contains') return String(v).includes(arg);
          if (op === 'startsWith') return String(v).startsWith(arg);
          if (op === 'endsWith') return String(v).endsWith(arg);
          if (op === 'lt') return comparable(v) < comparable(arg);
          if (op === 'lte') return comparable(v) <= comparable(arg);
          if (op === 'gt') return comparable(v) > comparable(arg);
          return comparable(v) >= comparable(arg);
      }
    });
  }

  const list = (value: any): any[] => (Array.isArray(value) ? value : [value]);

  function matches(model: string, row: Row, where: Row | undefined): boolean {
    return Object.entries(where ?? {}).every(([key, filter]) => {
      if (filter === undefined) return true;
      if (key === 'AND') return list(filter).every((w) => matches(model, row, w));
      if (key === 'OR') return list(filter).some((w) => matches(model, row, w));
      if (key === 'NOT') return !list(filter).some((w) => matches(model, row, w));
      const field = models.get(model)!.fields.get(key);
      if (!field) {
        // Compound unique key, such as assignmentId_studentId.
        if (isPlain(filter) && models.get(model)!.uniques.some((u) => u.join('_') === key)) return matches(model, row, filter);
        throw new Error(`memory-prisma: unknown field ${model}.${key}`);
      }
      if (!models.has(field.type)) return scalarMatches(row[key], filter, `${model}.${key}`);
      const others = related(model, field, row);
      if (filter === null) return others.length === 0;
      const test = (w: any) => (r: Row) => matches(field.type, r, w);
      if (!field.list) {
        if ('is' in filter) return filter.is === null ? others.length === 0 : others.some(test(filter.is));
        if ('isNot' in filter) return filter.isNot === null ? others.length > 0 : !others.some(test(filter.isNot));
        return others.some(test(filter));
      }
      return (filter.some === undefined || others.some(test(filter.some)))
        && (filter.none === undefined || !others.some(test(filter.none)))
        && (filter.every === undefined || others.every(test(filter.every)));
    });
  }

  function sort(model: string, found: Row[], orderBy: any): Row[] {
    const rules = orderBy ? list(orderBy).flatMap((o) => Object.entries<any>(o)) : [];
    return [...found].sort((a, b) => {
      for (const [key, rule] of rules) {
        const field = models.get(model)!.fields.get(key);
        if (field && models.has(field.type)) continue; // Order by a relation: not needed for these tests.
        const direction = (isPlain(rule) ? rule.sort : rule) === 'desc' ? -1 : 1;
        const [x, y] = [comparable(a[key]), comparable(b[key])];
        if (x !== y) return (x == null ? 1 : y == null ? -1 : x < y ? -1 : 1) * direction;
      }
      return 0;
    });
  }

  function project(model: string, row: Row, args: Row = {}): Row {
    const out: Row = {};
    const picked = args.select as Row | undefined;
    for (const field of models.get(model)!.fields.values()) {
      const wanted = picked ? picked[field.name] : models.has(field.type) ? args.include?.[field.name] : true;
      if (!wanted) continue;
      if (!models.has(field.type)) {
        out[field.name] = structuredClone(row[field.name]);
        continue;
      }
      const sub = wanted === true ? {} : wanted;
      const found = query(field.type, sub, related(model, field, row));
      out[field.name] = field.list ? found : found[0] ?? null;
    }
    const counts = picked?._count ?? args.include?._count;
    if (counts) {
      out._count = Object.fromEntries(Object.entries<any>(counts.select ?? {}).map(([key, sub]) => {
        const field = models.get(model)!.fields.get(key)!;
        return [key, related(model, field, row).filter((r) => matches(field.type, r, sub === true ? {} : sub.where)).length];
      }));
    }
    return out;
  }

  function query(model: string, args: Row = {}, source = rows(model)): Row[] {
    let found = sort(model, source.filter((row) => matches(model, row, args.where)), args.orderBy);
    if (args.cursor) found = found.slice(Math.max(0, found.findIndex((row) => matches(model, row, args.cursor))));
    if (args.distinct) {
      const seen = new Set<string>();
      found = found.filter((row) => { const k = JSON.stringify(list(args.distinct).map((d) => row[d])); return !seen.has(k) && Boolean(seen.add(k)); });
    }
    const from = args.skip ?? 0;
    return found.slice(from, args.take === undefined ? undefined : from + args.take).map((row) => project(model, row, args));
  }

  function defaultFor(field: Field): any {
    if (/@updatedAt/.test(field.attrs)) return new Date(clock);
    const raw = /@default\((.*?)\)(?:\s|$)/.exec(field.attrs)?.[1];
    if (raw === undefined) return field.list ? [] : null;
    if (/^(uuid|cuid|dbgenerated)\(/.test(raw)) return randomUUID();
    if (raw.startsWith('now(')) return new Date(clock);
    if (raw === '[]') return [];
    if (raw === 'true' || raw === 'false') return raw === 'true';
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    const text = raw.replace(/^"|"$/g, '');
    return field.type === 'Json' ? JSON.parse(text.replace(/\\"/g, '"')) : text;
  }

  function scalarValue(field: Field, value: any, current?: any): any {
    if (field.type === 'Json') return value === undefined || value?.constructor?.name === 'DbNull' ? null : JSON.parse(JSON.stringify(value));
    if (isPlain(value)) {
      if ('set' in value) return value.set;
      if ('increment' in value) return (current ?? 0) + value.increment;
      if ('decrement' in value) return (current ?? 0) - value.decrement;
      if ('push' in value) return [...(current ?? []), ...list(value.push)];
      throw new Error(`memory-prisma: unsupported value for ${field.name}: ${JSON.stringify(value)}`);
    }
    return field.type === 'DateTime' && typeof value === 'string' ? new Date(value) : value;
  }

  function write(model: string, row: Row, data: Row): void {
    const after: Array<() => void> = [];
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      const field = models.get(model)!.fields.get(key);
      if (!field) throw new Error(`memory-prisma: unknown field ${model}.${key}`);
      if (!models.has(field.type)) { row[key] = scalarValue(field, value, row[key]); continue; }
      if (field.from) {
        const target = value.connect ? rows(field.type).find((r) => matches(field.type, r, value.connect)) : value.create ? insert(field.type, value.create) : undefined;
        if (!target) throw new Error(`memory-prisma: unsupported write to ${model}.${key}`);
        field.from.forEach((k, i) => { row[k] = target[field.to![i]]; });
        continue;
      }
      const back = [...models.get(field.type)!.fields.values()].find((f) => f.type === model && f.from && f.relation === field.relation)!;
      const link = () => Object.fromEntries(back.from!.map((k, i) => [k, row[back.to![i]]]));
      if (Object.keys(value).some((k) => !['create', 'createMany', 'deleteMany'].includes(k))) throw new Error(`memory-prisma: unsupported write to ${model}.${key}: ${Object.keys(value)}`);
      after.push(() => {
        if (value.deleteMany) remove(field.type, { AND: [link(), ...list(value.deleteMany)] });
        for (const child of [...list(value.create ?? []), ...list(value.createMany?.data ?? [])]) insert(field.type, { ...child, ...link() });
      });
    }
    after.forEach((fn) => fn());
  }

  function checkUnique(model: string, row: Row): void {
    for (const unique of models.get(model)!.uniques) {
      if (unique.some((k) => row[k] == null)) continue;
      if (rows(model).some((r) => r !== row && unique.every((k) => same(r[k], row[k])))) {
        throw Object.assign(new Error(`Unique constraint failed on ${model}(${unique})`), { code: 'P2002' });
      }
    }
  }

  function insert(model: string, data: Row): Row {
    clock = Math.max(Date.now(), clock + 1);
    const row: Row = {};
    for (const field of models.get(model)!.fields.values()) if (!models.has(field.type)) row[field.name] = defaultFor(field);
    rows(model).push(row);
    try {
      write(model, row, data);
      checkUnique(model, row);
      for (const field of models.get(model)!.fields.values()) {
        if (!models.has(field.type) && !field.optional && !field.list && row[field.name] == null) throw new Error(`memory-prisma: ${model}.${field.name} is required`);
      }
    } catch (err) {
      rows(model).splice(rows(model).indexOf(row), 1);
      throw err;
    }
    return row;
  }

  function change(model: string, row: Row, data: Row): Row {
    write(model, row, data);
    checkUnique(model, row);
    clock = Math.max(Date.now(), clock + 1);
    if (models.get(model)!.fields.has('updatedAt') && data.updatedAt === undefined) row.updatedAt = new Date(clock);
    return row;
  }

  function remove(model: string, where: Row): number {
    const gone = rows(model).filter((row) => matches(model, row, where));
    tables.set(model, rows(model).filter((row) => !gone.includes(row)));
    return gone.length;
  }

  function aggregate(found: Row[], args: Row): Row {
    const out: Row = {};
    if (args._count) out._count = args._count === true ? found.length : Object.fromEntries(Object.keys(args._count).map((k) => [k, k === '_all' ? found.length : found.filter((r) => r[k] != null).length]));
    for (const op of ['_avg', '_sum', '_min', '_max'] as const) {
      if (!args[op]) continue;
      out[op] = Object.fromEntries(Object.keys(args[op]).map((k) => {
        const values = found.map((r) => r[k]).filter((v) => v != null);
        if (values.length === 0) return [k, null];
        if (op === '_min' || op === '_max') return [k, values.reduce((a, b) => ((comparable(a) < comparable(b)) === (op === '_min') ? a : b))];
        const sum = values.reduce((a, b) => a + b, 0);
        return [k, op === '_sum' ? sum : sum / values.length];
      }));
    }
    return out;
  }

  const notFound = () => Object.assign(new Error('No record found'), { code: 'P2025' });

  function delegate(model: string) {
    const target = (where: Row) => rows(model).find((row) => matches(model, row, where));
    const first = async (args: Row = {}) => query(model, { ...args, take: 1 })[0] ?? null;
    const firstOrThrow = async (args: Row = {}) => { const row = await first(args); if (!row) throw notFound(); return row; };
    return {
      findMany: async (args: Row = {}) => query(model, args),
      findFirst: first, findUnique: first, findFirstOrThrow: firstOrThrow, findUniqueOrThrow: firstOrThrow,
      count: async (args: Row = {}) => rows(model).filter((row) => matches(model, row, args.where)).length,
      aggregate: async (args: Row) => aggregate(rows(model).filter((row) => matches(model, row, args.where)), args),
      groupBy: async (args: Row) => {
        const groups = new Map<string, Row[]>();
        for (const row of rows(model).filter((r) => matches(model, r, args.where))) {
          const key = JSON.stringify(list(args.by).map((k) => row[k]));
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()].map((g) => ({ ...Object.fromEntries(list(args.by).map((k) => [k, g[0][k]])), ...aggregate(g, args) }));
      },
      create: async (args: Row) => project(model, insert(model, args.data), args),
      createMany: async (args: Row) => {
        let count = 0;
        for (const data of list(args.data)) {
          try { insert(model, data); count += 1; } catch (err: any) { if (!args.skipDuplicates || err.code !== 'P2002') throw err; }
        }
        return { count };
      },
      update: async (args: Row) => { const row = target(args.where); if (!row) throw notFound(); return project(model, change(model, row, args.data), args); },
      updateMany: async (args: Row) => {
        const found = rows(model).filter((row) => matches(model, row, args.where));
        found.forEach((row) => change(model, row, args.data));
        return { count: found.length };
      },
      upsert: async (args: Row) => { const row = target(args.where); return project(model, row ? change(model, row, args.update) : insert(model, args.create), args); },
      delete: async (args: Row) => { const row = target(args.where); if (!row) throw notFound(); remove(model, args.where); return project(model, row, args); },
      deleteMany: async (args: Row = {}) => ({ count: remove(model, args.where ?? {}) }),
    };
  }

  const delegates = new Map<string, ReturnType<typeof delegate>>();
  const client: any = new Proxy({}, {
    get(_target, key) {
      if (typeof key !== 'string' || key === 'then') return undefined;
      if (key === '$transaction') {
        return async (work: any) => {
          if (typeof work !== 'function') return Promise.all(work);
          const before = structuredClone([...tables]);
          try { return await work(client); } catch (err) { tables = new Map(before); throw err; }
        };
      }
      // Row locks and vector search have no counterpart here.
      if (key.startsWith('$query')) return async () => [];
      if (key.startsWith('$')) return async () => 0;
      const model = modelOf(key);
      if (!models.has(model)) return undefined;
      if (!delegates.has(model)) delegates.set(model, delegate(model));
      return delegates.get(model);
    },
  });
  return client;
}
