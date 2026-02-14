from .lexer import Lexer
from .errors import SyntaxError


class Parser:
    def __init__(self, source: str, filename: str = "unknown") -> None:
        self.tokens = Lexer(source, filename).tokenize()
        self.pos = 0
        self.filename = filename

    def parse(self):
        stmts = []
        self._skip_nl()
        while not self._eof():
            s = self._stmt()
            if s is not None:
                stmts.append(s)
            self._skip_nl()
        return {"type":"Program","statements":stmts,"pos":{"line":1,"column":1},"filename":self.filename}

    def _stmt(self):
        t = self._cur()
        if not t or t["type"] in ("EOF", "NEWLINE"):
            return None
        if t["type"] == "AT": return self._directive()
        if t["type"] == "KEYWORD":
            if t["value"] == "import": return self._import()
            if t["value"] == "export": return self._export()
            if t["value"] == "unset": return self._unset()
        if t["type"] == "IDENTIFIER": return self._assignment()
        raise self._err(f"Unexpected token: {t['value']}")

    def _directive(self):
        p = self._pos(); self._eat("AT"); d = self._cur()
        if not d or d["type"] != "KEYWORD": raise self._err("Expected directive keyword after @")
        name = d["value"]; self._adv()
        if name == "if": return self._ifblock(p)
        if name == "unset": return {"type":"UnsetDirective","names":self._ident_list(),"pos":p,"filename":self.filename}
        if name == "error": return {"type":"ErrorDirective","message":self._expr(),"pos":p,"filename":self.filename}
        if name == "warn": return {"type":"WarnDirective","message":self._expr(),"pos":p,"filename":self.filename}
        raise self._err(f"Unknown directive: @{name}")

    def _ifblock(self, p):
        cond = self._expr(); self._skip_nl(); then = []
        while (not self._eof()) and self._cur().get("value") not in ("endif", "else"):
            s = self._stmt();
            if s is not None: then.append(s)
            self._skip_nl()
        els = None
        if self._cur() and self._cur().get("value") == "else":
            self._adv(); self._skip_nl(); els = []
            while (not self._eof()) and self._cur().get("value") != "endif":
                s = self._stmt();
                if s is not None: els.append(s)
                self._skip_nl()
        if not self._cur() or self._cur().get("value") != "endif": raise self._err("Expected @endif")
        self._adv(); self._skip_nl()
        return {"type":"IfBlock","condition":cond,"thenBranch":then,"elseBranch":els,"pos":p,"filename":self.filename}

    def _import(self):
        p = self._pos(); self._eat("KEYWORD", "import"); s = self._cur()
        if not s or s["type"] != "STRING": raise self._err("Expected string path after import")
        path = s["value"]; self._adv(); self._skip_nl()
        return {"type":"ImportStatement","path":path,"pos":p,"filename":self.filename}

    def _export(self):
        p = self._pos(); self._eat("KEYWORD", "export")
        if self._cur() and self._cur()["type"] == "LBRACE":
            self._adv(); names = self._ident_list(); self._eat("RBRACE"); self._skip_nl()
            return {"type":"ExportStatement","names":names,"pos":p,"filename":self.filename}
        if self._cur() and self._cur()["type"] == "IDENTIFIER":
            raise self._err("Use format: export { NAME }  or export NAME = VALUE is not supported yet")
        self._skip_nl(); return {"type":"ExportStatement","names":None,"pos":p,"filename":self.filename}

    def _unset(self):
        p = self._pos(); self._eat("KEYWORD", "unset"); names = self._ident_list(); self._skip_nl()
        return {"type":"UnsetDirective","names":names,"pos":p,"filename":self.filename}

    def _assignment(self):
        p = self._pos(); n = self._cur()["value"]; self._eat("IDENTIFIER"); self._eat("ASSIGN"); v = self._expr(); self._skip_nl()
        return {"type":"Assignment","name":n,"value":v,"pos":p,"filename":self.filename}

    def _expr(self): return self._lor()
    def _lor(self):
        l = self._land()
        while self._cur() and self._cur()["type"] == "OR": l = self._bin("||", l, self._land)
        return l
    def _land(self):
        l = self._nullish()
        while self._cur() and self._cur()["type"] == "AND": l = self._bin("&&", l, self._nullish)
        return l
    def _nullish(self):
        l = self._cmp()
        while self._cur() and self._cur()["type"] == "QUESTION_QUESTION": l = self._bin("??", l, self._cmp)
        return l
    def _cmp(self):
        l = self._add(); mp = {"EQ":"==","NE":"!=","LT":"<","GT":">","LE":"<=","GE":">="}
        while self._cur() and self._cur()["type"] in mp: l = self._bin(mp[self._cur()["type"]], l, self._add)
        return l
    def _add(self):
        l = self._mul(); mp = {"PLUS":"+","MINUS":"-"}
        while self._cur() and self._cur()["type"] in mp: l = self._bin(mp[self._cur()["type"]], l, self._mul)
        return l
    def _mul(self):
        l = self._unary(); mp = {"STAR":"*","SLASH":"/","PERCENT":"%"}
        while self._cur() and self._cur()["type"] in mp: l = self._bin(mp[self._cur()["type"]], l, self._unary)
        return l

    def _unary(self):
        if self._cur() and self._cur()["type"] == "NOT":
            t = self._cur(); self._adv(); return {"type":"UnaryOp","operator":"!","operand":self._unary(),"pos":{"line":t['line'],"column":t['column']},"filename":self.filename}
        if self._cur() and self._cur()["type"] == "MINUS":
            t = self._cur(); self._adv(); return {"type":"UnaryOp","operator":"-","operand":self._unary(),"pos":{"line":t['line'],"column":t['column']},"filename":self.filename}
        return self._postfix()

    def _postfix(self):
        l = self._primary()
        while self._cur() and self._cur()["type"] == "LPAREN" and l["type"] in ("Identifier", "VariableRef"):
            self._adv(); args = self._args(); self._eat("RPAREN")
            l = {"type":"FunctionCall","name":l["name"],"args":args,"pos":l["pos"],"filename":self.filename}
        return l

    def _primary(self):
        t = self._cur()
        if not t: raise self._err("Unexpected end of input")
        pos = {"line":t["line"],"column":t["column"]}
        if t["type"] == "NUMBER": self._adv(); return {"type":"NumberLiteral","value":float(t["value"]),"pos":pos,"filename":self.filename}
        if t["type"] == "STRING":
            self._adv()
            if "${" in t["value"]: return self._template(t["value"], pos)
            return {"type":"StringLiteral","value":t["value"],"pos":pos,"filename":self.filename}
        if t["type"] == "KEYWORD" and t["value"] in ("true", "false"):
            self._adv(); return {"type":"BooleanLiteral","value":t["value"] == "true","pos":pos,"filename":self.filename}
        if t["type"] == "KEYWORD" and t["value"] == "null":
            self._adv(); return {"type":"NullLiteral","pos":pos,"filename":self.filename}
        if t["type"] == "IDENTIFIER":
            name = t["value"]; self._adv()
            if self._cur() and self._cur()["type"] == "LPAREN":
                self._adv(); args = self._args(); self._eat("RPAREN")
                return {"type":"FunctionCall","name":name,"args":args,"pos":pos,"filename":self.filename}
            return {"type":"Identifier","name":name,"pos":pos,"filename":self.filename}
        if t["type"] == "DOLLAR":
            self._adv()
            if self._cur() and self._cur()["type"] == "LBRACE":
                self._adv(); n = self._var_name(); self._eat("RBRACE")
                return {"type":"VariableRef","name":n,"pos":pos,"filename":self.filename}
            if self._cur() and self._cur()["type"] == "IDENTIFIER":
                n = self._cur()["value"]; self._adv(); return {"type":"VariableRef","name":n,"pos":pos,"filename":self.filename}
            raise self._err("Expected variable name after $")
        if t["type"] == "LPAREN":
            self._adv(); e = self._expr(); self._eat("RPAREN"); return e
        raise self._err(f"Unexpected token: {t['value']}")

    def _template(self, txt, pos):
        parts = []; cur = ""; i = 0
        while i < len(txt):
            if txt[i:i+2] == "${":
                if cur: parts.append(cur); cur = ""
                i += 2; depth = 1; e = ""
                while i < len(txt) and depth > 0:
                    if txt[i] == "{": depth += 1
                    elif txt[i] == "}": depth -= 1
                    if depth > 0: e += txt[i]
                    i += 1
                parts.append(Parser(e, self.filename)._expr())
            else:
                cur += txt[i]; i += 1
        if cur: parts.append(cur)
        return {"type":"TemplateString","parts":parts,"pos":pos,"filename":self.filename}

    def _var_name(self):
        if not self._cur() or self._cur()["type"] != "IDENTIFIER": raise self._err("Expected identifier in variable reference")
        n = self._cur()["value"]; self._adv()
        while self._cur() and self._cur()["type"] == "COLON":
            self._adv()
            if self._cur() and self._cur()["type"] == "IDENTIFIER": self._adv()
        return n

    def _args(self):
        out = []
        while self._cur() and self._cur()["type"] != "RPAREN":
            out.append(self._expr())
            if self._cur() and self._cur()["type"] == "COMMA": self._adv()
            elif self._cur() and self._cur()["type"] != "RPAREN": raise self._err("Expected , or ) in function arguments")
        return out

    def _ident_list(self):
        out = []
        while self._cur() and self._cur()["type"] == "IDENTIFIER":
            out.append(self._cur()["value"]); self._adv()
            if self._cur() and self._cur()["type"] == "COMMA": self._adv()
        return out

    def _bin(self, op, l, rhs):
        t = self._cur(); self._adv(); r = rhs()
        return {"type":"BinaryOp","operator":op,"left":l,"right":r,"pos":{"line":t['line'],"column":t['column']},"filename":self.filename}

    def _skip_nl(self):
        while self._cur() and self._cur()["type"] == "NEWLINE": self._adv()
    def _cur(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None
    def _adv(self):
        if self.pos < len(self.tokens): self.pos += 1
    def _eat(self, t, v=None):
        c = self._cur()
        if not c or c["type"] != t: raise self._err(f"Expected {t}, got {c['type'] if c else None}")
        if v is not None and c["value"] != v: raise self._err(f"Expected {v}, got {c['value']}")
        self._adv(); return c
    def _eof(self):
        return (not self._cur()) or self._cur()["type"] == "EOF"
    def _pos(self):
        c = self._cur(); return {"line":c["line"] if c else 0, "column":c["column"] if c else 0}
    def _err(self, msg):
        c = self._cur(); return SyntaxError(msg, c["line"] if c else 0, c["column"] if c else 0, self.filename)


def parse_nenv(source: str, filename: str = "unknown"):
    return Parser(source, filename).parse()
