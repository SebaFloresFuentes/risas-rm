// Static, read-only compatibility analysis between the code that production
// would run after a promotion and the database objects defined by the
// migrations declared as applied in production.
//
// Limitations (reported, never treated as compatible): SQL is analysed with
// expressions, not a full parser; dynamic SQL (`execute`) and non-literal RPC
// names are "unresolved"; RPC argument names and grants are not compared. The
// result does not replace a check against the real production catalogue.

const IDENT = '(?:"?[A-Za-z_][\\w$]*"?\\.)?"?[A-Za-z_][\\w$]*"?';
const unquote = (s) => s.replace(/"/g, '').toLowerCase();
const qualify = (name) => {
  const n = unquote(name);
  return n.includes('.') ? n : `public.${n}`;
};
const bare = (name) => name.split('.').pop();

function stripSqlComments(sql) {
  // Drops `--` comments outside single-quoted strings; dollar-quoted bodies keep
  // their structure because only line comments are removed.
  return sql.split('\n').map((line) => {
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] === "'") quoted = !quoted;
      else if (!quoted && line[i] === '-' && line[i + 1] === '-') return line.slice(0, i);
    }
    return line;
  }).join('\n');
}

function balanced(text, open) {
  // Returns the content between text[open] === '(' and its matching ')'.
  let depth = 0; let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '(') depth += 1;
    else if (c === ')') { depth -= 1; if (depth === 0) return { body: text.slice(open + 1, i), end: i }; }
  }
  return { body: text.slice(open + 1), end: text.length };
}

function splitTopLevel(text) {
  const parts = []; let depth = 0; let quote = null; let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const NON_COLUMN = /^(constraint|primary|unique|check|foreign|exclude|like)\b/i;

/** Parses one migration into an ordered list of schema events. */
export function parseMigration(file, rawSql) {
  const sql = stripSqlComments(rawSql);
  const events = [];
  const fnRe = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+(${IDENT})\\s*\\(`, 'gi');
  for (const m of sql.matchAll(fnRe)) {
    const after = sql.slice(m.index);
    const tag = after.match(/\bas\s+(\$[A-Za-z_]*\$)/i);
    let body = '';
    if (tag) {
      const start = m.index + tag.index + tag[0].length;
      const end = sql.indexOf(tag[1], start);
      body = sql.slice(start, end === -1 ? undefined : end);
    }
    events.push({ kind: 'function', name: qualify(m[1]), body, file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`alter\\s+function\\s+(${IDENT})\\s*\\([^)]*\\)\\s*rename\\s+to\\s+(${IDENT})`, 'gi'))) {
    const from = qualify(m[1]);
    const schema = from.split('.')[0];
    events.push({ kind: 'rename-function', name: from, to: `${schema}.${bare(unquote(m[2]))}`, file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`drop\\s+function\\s+(?:if\\s+exists\\s+)?(${IDENT})`, 'gi'))) {
    events.push({ kind: 'drop-function', name: qualify(m[1]), file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${IDENT})\\s*\\(`, 'gi'))) {
    const open = m.index + m[0].length - 1;
    const columns = splitTopLevel(balanced(sql, open).body)
      .filter((part) => !NON_COLUMN.test(part))
      .map((part) => unquote(part.match(/^"?[\w$]+"?/)?.[0] ?? ''))
      .filter(Boolean);
    events.push({ kind: 'table', name: qualify(m[1]), columns, file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?(?:materialized\\s+)?view\\s+(?:if\\s+not\\s+exists\\s+)?(${IDENT})`, 'gi'))) {
    events.push({ kind: 'view', name: qualify(m[1]), file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`create\\s+type\\s+(${IDENT})`, 'gi'))) {
    events.push({ kind: 'type', name: qualify(m[1]), file, at: m.index });
  }
  for (const m of sql.matchAll(/create\s+role\s+"?(\w+)"?/gi)) {
    events.push({ kind: 'role', name: m[1].toLowerCase(), file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\s+"?(\\w+)"?[\\s\\S]*?\\son\\s+(${IDENT})[\\s\\S]*?execute\\s+(?:function|procedure)\\s+(${IDENT})`, 'gi'))) {
    events.push({ kind: 'trigger', name: m[1].toLowerCase(), table: qualify(m[2]), fn: qualify(m[3]), file, at: m.index });
  }
  for (const m of sql.matchAll(new RegExp(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?(${IDENT})([^;]*);`, 'gi'))) {
    const table = qualify(m[1]);
    for (const c of m[2].matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?/gi)) events.push({ kind: 'add-column', name: table, column: c[1].toLowerCase(), file, at: m.index });
    for (const c of m[2].matchAll(/drop\s+column\s+(?:if\s+exists\s+)?"?(\w+)"?/gi)) events.push({ kind: 'drop-column', name: table, column: c[1].toLowerCase(), file, at: m.index });
    for (const c of m[2].matchAll(/rename\s+column\s+"?(\w+)"?\s+to\s+"?(\w+)"?/gi)) events.push({ kind: 'rename-column', name: table, column: c[1].toLowerCase(), to: c[2].toLowerCase(), file, at: m.index });
  }
  return events.sort((a, b) => a.at - b.at);
}

/** Applies migrations in order and returns the resulting object catalogue. */
export function buildCatalogue(migrations) {
  const cat = { functions: new Map(), tables: new Map(), views: new Map(), types: new Map(), roles: new Map(), triggers: new Map() };
  for (const { file, sql } of migrations) {
    for (const e of parseMigration(file, sql)) {
      if (e.kind === 'function') cat.functions.set(e.name, { body: e.body, file });
      else if (e.kind === 'rename-function') { const f = cat.functions.get(e.name); cat.functions.delete(e.name); cat.functions.set(e.to, { body: f?.body ?? '', file }); }
      else if (e.kind === 'drop-function') cat.functions.delete(e.name);
      else if (e.kind === 'table') cat.tables.set(e.name, { columns: new Set(e.columns), file, columnFiles: new Map(e.columns.map((c) => [c, file])) });
      else if (e.kind === 'view') cat.views.set(e.name, { file });
      else if (e.kind === 'type') cat.types.set(e.name, { file });
      else if (e.kind === 'role') cat.roles.set(e.name, { file });
      else if (e.kind === 'trigger') cat.triggers.set(`${e.table}:${e.name}`, { ...e });
      else if (e.kind === 'add-column') { const t = cat.tables.get(e.name); if (t) { t.columns.add(e.column); t.columnFiles.set(e.column, file); } }
      else if (e.kind === 'drop-column') cat.tables.get(e.name)?.columns.delete(e.column);
      else if (e.kind === 'rename-column') { const t = cat.tables.get(e.name); if (t?.columns.delete(e.column)) { t.columns.add(e.to); t.columnFiles.set(e.to, file); } }
    }
  }
  return cat;
}

const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'containedBy', 'order', 'not', 'filter']);
const WRITES = new Set(['insert', 'update', 'upsert']);
const stringLiteral = (arg) => arg.match(/^\s*(['"`])([^'"`$]*)\1\s*$/)?.[2] ?? null;

/** Extracts database usage from one JavaScript/TypeScript source file. */
export function extractUsage(file, source, knownFunctionNames = new Set()) {
  const usage = { rpcs: [], tables: [], columns: [], unresolved: [], unchecked: [] };
  const lineOf = (i) => source.slice(0, i).split('\n').length;
  // Literal string arguments equal to a known SQL function name, or with the
  // project RPC naming pattern, are treated as RPC calls through any helper.
  for (const m of source.matchAll(/(['"`])([A-Za-z_][\w]*)\1/g)) {
    const name = m[2].toLowerCase();
    if (knownFunctionNames.has(name) || /^radarrisas_\w+_v\d+$/.test(name)) usage.rpcs.push({ name, file, line: lineOf(m.index) });
  }
  for (const m of source.matchAll(/\.rpc\s*\(/g)) {
    const { body } = balanced(source, m.index + m[0].length - 1);
    const first = splitTopLevel(body)[0] ?? '';
    const name = stringLiteral(first);
    if (name === null) usage.unresolved.push({ file, line: lineOf(m.index), reason: 'nombre de RPC no literal' });
  }
  for (const m of source.matchAll(/rest\/v1\/rpc\/\$\{/g)) usage.unresolved.push({ file, line: lineOf(m.index), reason: 'URL REST de RPC con nombre dinámico' });
  for (const m of source.matchAll(/rest\/v1\/rpc\/([A-Za-z_]\w*)/g)) usage.rpcs.push({ name: m[1].toLowerCase(), file, line: lineOf(m.index) });
  for (const m of source.matchAll(/rest\/v1\/(?!rpc\/)([A-Za-z_]\w*)/g)) usage.tables.push({ name: `public.${m[1].toLowerCase()}`, file, line: lineOf(m.index) });

  for (const m of source.matchAll(/(?<![\w$])(?!Array\.|Buffer\.|Uint8Array\.)[\w$]*\s*\.from\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const { body, end } = balanced(source, open);
    const name = stringLiteral(body);
    if (name === null) continue; // Array.from and similar non-table calls.
    const table = qualify(name);
    usage.tables.push({ name: table, file, line: lineOf(m.index) });
    // Follow the call chain: .select('a,b').eq('c', x).order('d') ...
    let i = end + 1;
    for (;;) {
      const next = source.slice(i).match(/^\s*\.\s*([A-Za-z_]\w*)\s*\(/);
      if (!next) break;
      const method = next[1];
      const callOpen = i + next[0].length - 1;
      const call = balanced(source, callOpen);
      const args = splitTopLevel(call.body);
      const line = lineOf(callOpen);
      if (method === 'select' && args.length) {
        const list = stringLiteral(args[0]);
        if (list === null) usage.unchecked.push({ file, line, reason: `select no literal en ${table}` });
        else for (const token of splitTopLevel(list)) {
          if (token === '*' ) continue;
          const embedded = token.match(/^(?:\w+:)?!?(\w+)(?:!\w+)?\s*\(/);
          if (embedded) { usage.tables.push({ name: qualify(embedded[1]), file, line }); usage.unchecked.push({ file, line, reason: `columnas anidadas de ${embedded[1]}` }); continue; }
          const column = token.replace(/^\w+:/, '').replace(/::\w+$/, '').split(/->>?/)[0].trim();
          if (/^\w+$/.test(column)) usage.columns.push({ table, column: column.toLowerCase(), file, line });
        }
      } else if (FILTERS.has(method) && args.length) {
        const column = stringLiteral(args[0]);
        if (column && /^\w+$/.test(column)) usage.columns.push({ table, column: column.toLowerCase(), file, line });
      } else if (WRITES.has(method) && args.length) {
        const obj = args[0].trim();
        if (!obj.startsWith('{')) usage.unchecked.push({ file, line, reason: `${method} con objeto no literal en ${table}` });
        else for (const part of splitTopLevel(obj.slice(1, -1))) {
          if (part.startsWith('...')) { usage.unchecked.push({ file, line, reason: `${method} con propagación en ${table}` }); continue; }
          const key = part.match(/^["']?(\w+)["']?\s*(?::|$)/)?.[1];
          if (key) usage.columns.push({ table, column: key.toLowerCase(), file, line });
        }
      }
      i = call.end + 1;
    }
  }
  return usage;
}

function bodyDependencies(body, catalogue) {
  const deps = { functions: new Set(), tables: new Set(), roles: new Set(), dynamic: false };
  const text = body.toLowerCase().replace(/"/g, '');
  const known = (map, word) => {
    const q = word.includes('.') ? word : `public.${word}`;
    if (map.has(q)) return q;
    if (!word.includes('.')) { for (const k of map.keys()) if (bare(k) === word) return k; }
    return null;
  };
  for (const m of text.matchAll(/\b((?:[a-z_]\w*\.)?[a-z_]\w*)\s*\(/g)) { const k = known(catalogue.functions, m[1]); if (k) deps.functions.add(k); }
  for (const m of text.matchAll(/\b((?:[a-z_]\w*\.)?[a-z_]\w*)\b/g)) {
    const k = known(catalogue.tables, m[1]) ?? known(catalogue.views, m[1]);
    if (k) deps.tables.add(k);
  }
  for (const m of text.matchAll(/'([a-z_]\w*)'/g)) if (catalogue.roles.has(m[1])) deps.roles.add(m[1]);
  if (/\bexecute\s+(?!function\b|procedure\b)/.test(text)) deps.dynamic = true;
  return deps;
}

/**
 * Compares usage against the production catalogue. Objects defined only by
 * branch migrations are "missing"; production objects redefined by the branch
 * are "modified" (the promoted code may expect the new behaviour).
 */
export function analyse({ usage, production, branch, reviewedDispatchers = [] }) {
  const missing = new Map(); const modified = new Map(); const unknown = new Map();
  const unresolved = []; const reviewed = [];
  const add = (map, key, value) => { if (!map.has(key)) map.set(key, value); };
  const visited = new Set();
  const lookup = (kind, name) => {
    const q = name.includes('.') ? name : `public.${name}`;
    if (kind === 'table') return { prod: production.tables.get(q) ?? production.views.get(q), branch: branch.tables.get(q) ?? branch.views.get(q), key: q };
    return { prod: production[kind === 'function' ? 'functions' : 'roles'].get(kind === 'role' ? name : q), branch: branch[kind === 'function' ? 'functions' : 'roles'].get(kind === 'role' ? name : q), key: kind === 'role' ? name : q };
  };
  const visit = (kind, name, via) => {
    const { prod, branch: def, key } = lookup(kind, name);
    const id = `${kind}:${key}`;
    if (visited.has(id)) return; visited.add(id);
    if (!prod && !def) { add(unknown, id, { kind, name: key, via }); return; }
    if (!prod) add(missing, id, { kind, name: key, definedIn: def.file, via });
    else if (kind === 'function' && def && def.file !== prod.file && def.body !== prod.body) add(modified, id, { kind, name: key, redefinedIn: def.file, via });
    if (kind === 'function') {
      const fn = def ?? prod;
      const deps = bodyDependencies(fn.body, branch);
      if (deps.dynamic && (!prod || def.body !== prod.body)) unresolved.push({ file: fn.file, reason: `SQL dinámico en ${key}` });
      for (const f of deps.functions) if (f !== key) visit('function', f, key);
      for (const t of deps.tables) visit('table', t, key);
      for (const r of deps.roles) visit('role', r, key);
    }
    if (kind === 'table') {
      for (const trigger of branch.triggers.values()) {
        if (trigger.table !== key) continue;
        const inProd = production.triggers.get(`${trigger.table}:${trigger.name}`);
        if (!inProd) add(modified, `trigger:${trigger.table}:${trigger.name}`, { kind: 'trigger', name: trigger.name, table: key, redefinedIn: trigger.file, via: key });
        visit('function', trigger.fn, `trigger ${trigger.name}`);
      }
    }
  };
  for (const r of usage.rpcs) visit('function', r.name, `${r.file}:${r.line}`);
  for (const t of usage.tables) visit('table', t.name, `${t.file}:${t.line}`);
  for (const c of usage.columns) {
    const prodTable = production.tables.get(c.table);
    const branchTable = branch.tables.get(c.table);
    if (production.views.has(c.table) || branch.views.has(c.table)) continue;
    if (prodTable?.columns.has(c.column)) continue;
    const id = `column:${c.table}.${c.column}`;
    if (branchTable?.columns.has(c.column)) add(missing, id, { kind: 'column', name: `${c.table}.${c.column}`, definedIn: branchTable.columnFiles.get(c.column), via: `${c.file}:${c.line}` });
    else add(unknown, id, { kind: 'column', name: `${c.table}.${c.column}`, via: `${c.file}:${c.line}` });
  }
  for (const u of usage.unresolved) {
    const ok = reviewedDispatchers.find((d) => d.file === u.file);
    (ok ? reviewed : unresolved).push(ok ? { ...u, justification: ok.justification } : u);
  }
  const result = {
    missing: [...missing.values()], unknown: [...unknown.values()], unresolved,
    modified: [...modified.values()], reviewedDispatchers: reviewed, unchecked: usage.unchecked,
  };
  result.compatible = result.missing.length === 0 && result.unknown.length === 0 && result.unresolved.length === 0;
  return result;
}

/** Resolves the scripts reachable from workflow `run:` commands. */
export function workflowEntryScripts(workflowText, packageScripts) {
  // Line-based: `run:` may follow `- ` and block scalars continue while the
  // indentation is deeper than the key.
  const lines = workflowText.split('\n');
  const commands = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
    if (!m) continue;
    const keyIndent = lines[i].indexOf('run:');
    if (!/^[|>][-+]?\s*$/.test(m[2])) { commands.push(m[2]); continue; }
    const block = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === '' || lines[i + 1].search(/\S/) > keyIndent)) block.push(lines[(i += 1)]);
    commands.push(block.join('\n'));
  }
  const scripts = new Set(); const seen = new Set();
  const expand = (command) => {
    for (const part of command.split(/&&|\n|;/)) {
      const npm = part.match(/npm\s+run\s+([\w:.-]+)/);
      if (npm && !seen.has(npm[1])) { seen.add(npm[1]); if (packageScripts[npm[1]]) expand(packageScripts[npm[1]]); }
      if (/node\s+--test\b/.test(part)) continue;
      for (const m of part.matchAll(/node\s+(?:--[\w-]+(?:=\S+)?\s+)*((?:\.\/)?scripts\/[\w/.-]+\.m?js)/g)) scripts.add(m[1].replace(/^\.\//, ''));
    }
  };
  for (const c of commands) {
    if (/^\s*npm\s+test\b/.test(c)) continue;
    expand(c);
  }
  return [...scripts].sort();
}

/** Relative import specifiers of a module (static and literal dynamic). */
export function relativeImports(source) {
  const out = new Set();
  for (const m of source.matchAll(/(?:import|export)\s[^'"`]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|new\s+URL\(\s*['"](\.{1,2}\/[^'"]+\.m?js)['"]/g)) out.add(m[1] ?? m[2] ?? m[3]);
  return [...out];
}
