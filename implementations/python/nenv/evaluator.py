import os
import re
from .errors import CircularReferenceError, EvaluationError, DirectiveError, ReferenceError


VAR_RE = re.compile(r"\$\{?(\w+)\}?")


def evaluate_nenv(ast, env=None, options=None):
    ctx = {
        "variables": dict(env or {}),
        "exports": None,
        "unsets": set(),
        "resolving": set(),
    }
    for s in ast["statements"]:
        _stmt(s, ctx)
    out = {}
    if ctx["exports"] is None:
        for k, v in ctx["variables"].items():
            if k not in ctx["unsets"] and v is not None:
                out[k] = v
    else:
        for k in ctx["exports"]:
            if k not in ctx["unsets"] and ctx["variables"].get(k) is not None:
                out[k] = ctx["variables"][k]
    return out


def _stmt(s, c):
    t = s["type"]
    if t == "Assignment":
        c["variables"][s["name"]] = _expr(s["value"], c)
    elif t == "ExportStatement":
        if s["names"] is None:
            c["exports"] = None
        elif c["exports"] is None:
            c["exports"] = set(s["names"])
        else:
            c["exports"].update(s["names"])
    elif t == "UnsetDirective":
        for n in s["names"]:
            c["unsets"].add(n)
            c["variables"].pop(n, None)
    elif t == "ErrorDirective":
        raise DirectiveError(_expr(s["message"], c), s["pos"]["line"], s["pos"]["column"], s["filename"])
    elif t == "WarnDirective":
        print(f"[Warning] {_expr(s['message'], c)}")
    elif t == "IfBlock":
        br = s["thenBranch"] if _truthy(_expr(s["condition"], c)) else (s["elseBranch"] or [])
        for x in br: _stmt(x, c)


def _expr(e, c):
    t = e["type"]
    if t == "StringLiteral": return e["value"]
    if t == "NumberLiteral": return str(e["value"])
    if t == "BooleanLiteral": return "true" if e["value"] else "false"
    if t == "NullLiteral": return "null"
    if t == "Identifier":
        if e["name"] not in c["variables"]:
            raise ReferenceError(f"Undefined variable: {e['name']}", e["pos"]["line"], e["pos"]["column"], e["filename"])
        return c["variables"].get(e["name"], "null")
    if t == "VariableRef":
        name = e["name"]
        if name in c["resolving"]:
            raise CircularReferenceError(list(c["resolving"]) + [name], e["filename"])
        v = c["variables"].get(name)
        if v is None and name not in c["variables"]:
            return os.environ.get(name, "")
        if isinstance(v, str) and v.startswith("$"):
            c["resolving"].add(name)
            r = _resolve(v, c)
            c["resolving"].remove(name)
            return r
        return v if v is not None else "null"
    if t == "BinaryOp": return _bin(e, c)
    if t == "UnaryOp": return _un(e, c)
    if t == "FunctionCall": return _call(e, c)
    if t == "TemplateString":
        out = []
        for p in e["parts"]:
            out.append(p if isinstance(p, str) else _expr(p, c))
        return "".join(out)
    raise EvaluationError(f"Unknown expression type: {t}", e.get("pos",{}).get("line",0), e.get("pos",{}).get("column",0), e.get("filename","unknown"))


def _bin(op, c):
    l = _expr(op["left"], c); r = _expr(op["right"], c); o = op["operator"]
    try:
        if o == "+": return str(float(l) + float(r))
        if o == "-": return str(float(l) - float(r))
        if o == "*": return str(float(l) * float(r))
        if o == "/":
            if float(r) == 0: raise EvaluationError("Division by zero", op["pos"]["line"], op["pos"]["column"], op["filename"])
            return str(float(l) / float(r))
        if o == "%": return str(float(l) % float(r))
    except ValueError:
        if o == "+": return str(l) + str(r)
        raise
    if o == "==": return str(l == r).lower()
    if o == "!=": return str(l != r).lower()
    if o == "<": return str(float(l) < float(r)).lower()
    if o == ">": return str(float(l) > float(r)).lower()
    if o == "<=": return str(float(l) <= float(r)).lower()
    if o == ">=": return str(float(l) >= float(r)).lower()
    if o == "&&": return str(_truthy(l) and _truthy(r)).lower()
    if o == "||": return l if _truthy(l) else r
    if o == "??": return r if l in ("null", "") else l
    raise EvaluationError(f"Unknown operator: {o}", op["pos"]["line"], op["pos"]["column"], op["filename"])


def _un(op, c):
    v = _expr(op["operand"], c)
    if op["operator"] == "!": return str(not _truthy(v)).lower()
    if op["operator"] == "-": return str(-float(v))
    raise EvaluationError(f"Unknown unary operator: {op['operator']}", op["pos"]["line"], op["pos"]["column"], op["filename"])


def _call(call, c):
    args = [_expr(a, c) for a in call["args"]]
    n = call["name"]
    def arity(x):
        raise EvaluationError(f"{n}() expects {x} argument{'s' if x != 1 else ''}, got {len(args)}", call["pos"]["line"], call["pos"]["column"], call["filename"])
    if n == "upper":
        if len(args) != 1: arity(1)
        return args[0].upper()
    if n == "lower":
        if len(args) != 1: arity(1)
        return args[0].lower()
    if n == "trim":
        if len(args) != 1: arity(1)
        return args[0].strip()
    if n == "len":
        if len(args) != 1: arity(1)
        return str(len(args[0]))
    if n == "join":
        if len(args) < 1: raise EvaluationError("join() expects at least 1 argument", call["pos"]["line"], call["pos"]["column"], call["filename"])
        return "".join(args)
    if n == "env":
        if len(args) != 1: arity(1)
        return os.environ.get(args[0], "")
    if n == "default":
        if len(args) != 2: arity(2)
        return args[1] if args[0] in ("", "null") else args[0]
    if n == "exists":
        if len(args) != 1: arity(1)
        return str(args[0] in c["variables"]).lower()
    raise EvaluationError(f"Unknown function: {n}()", call["pos"]["line"], call["pos"]["column"], call["filename"])


def _resolve(s, c):
    def sub(m):
        name = m.group(1)
        if name in c["resolving"]:
            raise CircularReferenceError(list(c["resolving"]) + [name])
        if name in c["variables"]:
            v = c["variables"][name]
            return "null" if v is None else str(v)
        return os.environ.get(name, "")
    return VAR_RE.sub(sub, s)


def _truthy(v):
    return v not in ("false", "0", "", "null")
