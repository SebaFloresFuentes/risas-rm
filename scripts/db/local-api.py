#!/usr/bin/env python3
"""Sustituto LOCAL y mínimo de Auth y PostgREST para probar el panel sin servicios externos.

Cada petición se ejecuta en la base desechable de scripts/db/harness.sh con el rol y
los claims del token, de modo que RLS, permisos y funciones son los reales. No es
PostgREST: cubre solo las consultas que hace la aplicación. Nunca usar fuera de local.

Uso: RR_LOCAL_PASSWORD=... python3 scripts/db/local-api.py [puerto]
"""
import base64, hashlib, hmac, http.server, json, os, re, subprocess, sys, time, urllib.parse

CONTAINER = os.environ.get("RR_DB", "rr-v101-db")
PASSWORD = os.environ["RR_LOCAL_PASSWORD"]
SECRET = hashlib.sha256(("local:" + PASSWORD).encode()).digest()
USERS = {
    "admin@local.test": ("00000000-0000-4000-8000-00000000000a", "authenticated"),
    "otro@local.test": ("00000000-0000-4000-8000-00000000000b", "authenticated"),
    "automation@local.test": ("00000000-0000-4000-8000-00000000000c", "radarrisas_automation"),
}
LOG = os.environ.get("RR_API_LOG")


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token_for(email):
    uid, role = USERS[email]
    claims = {"sub": uid, "role": role, "email": email, "aud": "authenticated", "exp": int(time.time()) + 36000, "session_id": uid}
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps(claims).encode())
    return f"{head}.{body}.{b64(hmac.new(SECRET, f'{head}.{body}'.encode(), hashlib.sha256).digest())}"


def claims_from(header):
    token = (header or "").removeprefix("Bearer ").strip()
    parts = token.split(".")
    if len(parts) != 3:
        return {"role": "anon"}
    expected = b64(hmac.new(SECRET, f"{parts[0]}.{parts[1]}".encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expected, parts[2]):
        raise ApiError(401, "PGRST301", "token inválido")
    return json.loads(base64.urlsafe_b64decode(parts[1] + "=="))


def lit(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, (dict, list)):
        value = json.dumps(value)
    return "'" + str(value).replace("\x00", "").replace("'", "''") + "'"


def ident(name):
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", name):
        raise ApiError(400, "PGRST100", f"identificador no admitido: {name}")
    return f'"{name}"'


def psql(script):
    started = time.time()
    done = subprocess.run(
        ["docker", "exec", "-i", "-e", "PGPASSWORD=postgres", CONTAINER, "psql", "-qAt", "-v", "ON_ERROR_STOP=1",
         "-v", "VERBOSITY=verbose", "-h", "127.0.0.1", "-U", "postgres", "-d", "postgres"],
        input=script, capture_output=True, text=True, timeout=60)
    if done.returncode:
        found = re.search(r"ERROR:\s+(\w{5}):\s+(.*)", done.stderr)
        code, message = (found.group(1), found.group(2)) if found else ("XX000", done.stderr[-300:])
        status = {"42501": 403, "PT409": 409, "23505": 409}.get(code, 400)
        raise ApiError(status, code, message)
    return done.stdout, time.time() - started


def run_as(claims, statement):
    role = claims.get("role", "anon")
    if role not in ("anon", "authenticated", "radarrisas_automation"):
        raise ApiError(403, "42501", "rol no admitido")
    out, seconds = psql(
        f"begin;\n\\o /dev/null\nselect set_config('request.jwt.claims', {lit(json.dumps(claims))}, true);\n"
        f"set local role {role};\n\\o\n{statement};\ncommit;\n")
    return out.strip(), seconds


def split_top(text):
    parts, depth, quoted, current = [], 0, False, ""
    for ch in text:
        if ch == '"':
            quoted = not quoted
        if not quoted and ch == "(":
            depth += 1
        if not quoted and ch == ")":
            depth -= 1
        if ch == "," and depth == 0 and not quoted:
            parts.append(current)
            current = ""
        else:
            current += ch
    return parts + [current] if current else parts


def condition(column, expression):
    negate = expression.startswith("not.")
    if negate:
        expression = expression[4:]
    op, _, value = expression.partition(".")
    if len(value) > 1 and value[0] == value[-1] == '"':
        value = value[1:-1]
    col = ident(column)
    if op == "is":
        sql = f"{col} is {dict(null='null', true='true', false='false')[value]}"
    elif op == "in":
        items = [v.strip('"') for v in split_top(value.strip("()"))]
        sql = f"{col} in ({', '.join(map(lit, items))})" if items else "false"
    elif op in ("eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"):
        symbol = dict(eq="=", neq="<>", gt=">", gte=">=", lt="<", lte="<=", like="like", ilike="ilike")[op]
        sql = f"{col} {symbol} {lit(value.replace('*', '%') if 'like' in op else value)}"
    else:
        raise ApiError(400, "PGRST100", f"operador no admitido: {op}")
    return f"not ({sql})" if negate else sql


def where_clause(params):
    clauses = []
    for key, value in params:
        if key in ("select", "order", "limit", "offset", "columns", "on_conflict"):
            continue
        if key == "or":
            options = []
            for item in split_top(value[1:-1]):
                column, _, expression = item.partition(".")
                options.append(condition(column, expression))
            clauses.append("(" + " or ".join(options) + ")")
        else:
            clauses.append(condition(key, value))
    return (" where " + " and ".join(clauses)) if clauses else ""


def columns(select):
    if not select or select.strip() == "*":
        return "*"
    return ", ".join(ident(c.strip()) for c in select.split(","))


def order_clause(order):
    if not order:
        return ""
    terms = []
    for term in order.split(","):
        bits = term.split(".")
        terms.append(ident(bits[0]) + (" desc" if "desc" in bits[1:] else " asc"))
    return " order by " + ", ".join(terms)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body=None, extra=None):
        payload = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        headers = {
            "Content-Type": "application/json", "Content-Length": str(len(payload)), "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS",
            "Access-Control-Expose-Headers": "Content-Range", **(extra or {}),
        }
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(length) or b"null")

    def handle_any(self):
        url = urllib.parse.urlsplit(self.path)
        params = urllib.parse.parse_qsl(url.query, keep_blank_values=True)
        query = dict(params)
        try:
            data = self.body() if self.command in ("POST", "PATCH", "PUT") else None
            if url.path.startswith("/auth/v1/"):
                return self.auth(url.path[9:], query, data)
            if not url.path.startswith("/rest/v1/"):
                return self.reply(404, {"message": "no encontrado"})
            claims = claims_from(self.headers.get("Authorization"))
            target = url.path[9:]
            seconds = self.rpc(claims, target[4:], data or {}) if target.startswith("rpc/") else self.table(claims, target, params, query, data)
            if LOG:
                with open(LOG, "a") as handle:
                    handle.write(f"{self.command} {target} {claims.get('role')} {seconds * 1000:.0f}ms\n")
        except ApiError as error:
            if LOG:
                with open(LOG, "a") as handle:
                    handle.write(f"ERROR {self.command} {url.path} {error.code} {error.message}\n")
            self.reply(error.status, {"code": error.code, "message": error.message, "details": None, "hint": None})

    def auth(self, action, query, data):
        def user(email):
            uid, _ = USERS[email]
            return {"id": uid, "email": email, "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}, "created_at": "2026-01-01T00:00:00Z"}

        if action == "token":
            if query.get("grant_type") == "refresh_token":
                email = base64.urlsafe_b64decode(data["refresh_token"]).decode()
            else:
                email = data.get("email", "")
                if email not in USERS or data.get("password") != PASSWORD:
                    return self.reply(400, {"error": "invalid_grant", "error_description": "Invalid login credentials", "code": "invalid_credentials", "msg": "Invalid login credentials"})
            return self.reply(200, {"access_token": token_for(email), "token_type": "bearer", "expires_in": 36000, "expires_at": int(time.time()) + 36000,
                                    "refresh_token": base64.urlsafe_b64encode(email.encode()).decode(), "user": user(email)})
        if action == "user":
            claims = claims_from(self.headers.get("Authorization"))
            return self.reply(200, user(claims["email"])) if claims.get("email") in USERS else self.reply(401, {"message": "sin sesión"})
        if action == "logout":
            return self.reply(204)
        return self.reply(404, {"message": "no encontrado"})

    def rpc(self, claims, name, args):
        meta, _ = psql(
            "select jsonb_build_object('set', p.proretset, 'ret', format_type(p.prorettype, null), 'names', coalesce(to_jsonb(p.proargnames), '[]'),"
            " 'types', coalesce((select jsonb_agg(format_type(t.oid, null) order by t.ord) from unnest(p.proargtypes) with ordinality t(oid, ord)), '[]'))"
            f" from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = {lit(name)} limit 1;")
        if not meta.strip():
            raise ApiError(404, "PGRST202", f"Could not find the function public.{name}")
        meta = json.loads(meta)
        types = dict(zip(meta["names"], meta["types"]))
        assignments = []
        for key, value in args.items():
            kind = types.get(key)
            if kind is None:
                raise ApiError(404, "PGRST202", f"parámetro desconocido: {key}")
            if value is not None and kind.endswith("[]"):
                rendered = f"array[{', '.join(map(lit, value))}]::{kind}" if value else f"'{{}}'::{kind}"
            elif value is not None and kind in ("jsonb", "json"):
                rendered = f"{lit(json.dumps(value))}::{kind}"
            else:
                rendered = f"{lit(value)}::{kind}"
            assignments.append(f"{ident(key)} => {rendered}")
        call = f"public.{ident(name)}({', '.join(assignments)})"
        if meta["set"]:
            statement = f"select coalesce(jsonb_agg(to_jsonb(r)), '[]') from {call} r"
        elif meta["ret"] == "void":
            statement = f"select 'null' from (select {call}) x"
        else:
            statement = f"select coalesce(to_jsonb({call}), 'null')"
        out, seconds = run_as(claims, statement)
        result = json.loads(out.splitlines()[-1]) if out else None
        if "vnd.pgrst.object" in (self.headers.get("Accept") or "") and isinstance(result, list):
            result = result[0] if result else None
        self.reply(200, result)
        return seconds

    def table(self, claims, name, params, query, data):
        table = f"public.{ident(name)}"
        where = where_clause(params)
        single = "vnd.pgrst.object" in (self.headers.get("Accept") or "")
        returning = "return=representation" in (self.headers.get("Prefer") or "")
        if self.command in ("GET", "HEAD"):
            limit = f" limit {int(query['limit'])}" if "limit" in query else ""
            offset = f" offset {int(query['offset'])}" if "offset" in query else ""
            selected = columns(query.get("select"))
            count = "count=exact" in (self.headers.get("Prefer") or "")
            total_sql = f"(select count(*) from {table}{where})" if count else "null"
            rows_sql = "'[]'::jsonb" if self.command == "HEAD" else (
                f"(select coalesce(jsonb_agg(to_jsonb(r)), '[]') from (select {selected} from {table}{where}{order_clause(query.get('order'))}{limit}{offset}) r)")
            out, seconds = run_as(claims, f"select jsonb_build_object('rows', {rows_sql}, 'total', {total_sql})")
            result = json.loads(out.splitlines()[-1])
            rows, total = result["rows"], result["total"]
            start = int(query.get("offset", 0))
            span = f"{start}-{start + len(rows) - 1}" if rows else "*"
            extra = {"Content-Range": f"{span}/{total if total is not None else '*'}"}
        else:
            if self.command == "PATCH":
                sets = ", ".join(f"{ident(k)} = {lit(v)}" for k, v in data.items())
                statement = f"update {table} set {sets}{where}"
            elif self.command == "POST":
                records = data if isinstance(data, list) else [data]
                keys = list(records[0])
                values = ", ".join("(" + ", ".join(lit(r.get(k)) for k in keys) + ")" for r in records)
                statement = f"insert into {table} ({', '.join(map(ident, keys))}) values {values}"
            else:
                statement = f"delete from {table}{where}"
            if returning:
                statement = f"with r as ({statement} returning {columns(query.get('select'))}) select coalesce(jsonb_agg(to_jsonb(r)), '[]') from r"
            out, seconds = run_as(claims, statement)
            rows = json.loads(out.splitlines()[-1]) if returning and out else []
            extra = {}
        if single:
            if len(rows) != 1:
                self.reply(406, {"code": "PGRST116", "message": "JSON object requested, multiple (or no) rows returned", "details": f"The result contains {len(rows)} rows"})
            else:
                self.reply(200, rows[0], extra)
        else:
            self.reply(200 if self.command != "POST" else 201, rows, extra)
        return seconds

    do_GET = do_HEAD = do_POST = do_PATCH = do_DELETE = handle_any

    def do_OPTIONS(self):
        self.reply(204)


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 54399), Handler).serve_forever()
