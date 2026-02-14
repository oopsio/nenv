KEYWORDS = {
    "import", "export", "true", "false", "null", "if", "else", "endif", "unset", "error", "warn"
}


class Lexer:
    def __init__(self, source: str, filename: str = "unknown") -> None:
        self.source = source
        self.filename = filename
        self.pos = 0
        self.line = 1
        self.column = 1
        self.tokens = []

    def tokenize(self):
        from .errors import SyntaxError
        while self.pos < len(self.source):
            self._skip_ws()
            if self.pos >= len(self.source):
                break
            ch = self.source[self.pos]
            if ch == "\n":
                self.tokens.append(self._token("NEWLINE", "\n"))
                self._adv()
                self.line += 1
                self.column = 1
                continue
            if ch == "#" or (ch == "/" and self._peek() == "/"):
                self._skip_line_comment(); continue
            if ch == "/" and self._peek() == "*":
                self._skip_block_comment(); continue
            if ch in ('"', "'", "`"):
                self._read_string(ch); continue
            if ch.isdigit():
                self._read_number(); continue
            if self._is_id_start(ch):
                self._read_identifier(); continue
            two = ch + (self._peek() or "")
            if two in ("==", "!=", "<=", ">=", "&&", "||", "??"):
                mp = {"==":"EQ","!=":"NE","<=":"LE",">=":"GE","&&":"AND","||":"OR","??":"QUESTION_QUESTION"}
                self.tokens.append(self._token(mp[two], two)); self._adv(); self._adv(); continue
            one = {
                "=":"ASSIGN","!":"NOT","<":"LT",">":"GT","+":"PLUS","-":"MINUS","*":"STAR","/":"SLASH","%":"PERCENT",
                "(":"LPAREN",")":"RPAREN","{":"LBRACE","}":"RBRACE","[":"LBRACKET","]":"RBRACKET",",":"COMMA","$":"DOLLAR",":":"COLON",";":"SEMICOLON","@":"AT"
            }
            if ch in one:
                self.tokens.append(self._token(one[ch], ch)); self._adv(); continue
            raise SyntaxError(f"Unexpected character: {ch}", self.line, self.column, self.filename)
        self.tokens.append(self._token("EOF", ""))
        return self.tokens

    def _read_string(self, quote: str):
        from .errors import SyntaxError
        sl, sc = self.line, self.column
        self._adv()
        out = []
        tpl = quote == "`"
        while self.pos < len(self.source) and self.source[self.pos] != quote:
            ch = self.source[self.pos]
            if ch == "\n":
                if not tpl:
                    raise SyntaxError("Unterminated string literal", sl, sc, self.filename)
                self.line += 1; self.column = 0
            if ch == "\\" and self._peek() is not None:
                self._adv()
                esc = self.source[self.pos]
                out.append({"n":"\n","t":"\t","r":"\r","\\":"\\",quote:quote}.get(esc, esc))
            else:
                out.append(ch)
            self._adv()
        if self.pos >= len(self.source):
            raise SyntaxError("Unterminated string literal", sl, sc, self.filename)
        self._adv()
        self.tokens.append({"type":"STRING","value":"".join(out),"line":sl,"column":sc})

    def _read_number(self):
        sl, sc = self.line, self.column
        out = []
        while self.pos < len(self.source) and (self.source[self.pos].isdigit() or self.source[self.pos] == "."):
            out.append(self.source[self.pos]); self._adv()
        self.tokens.append({"type":"NUMBER","value":"".join(out),"line":sl,"column":sc})

    def _read_identifier(self):
        sl, sc = self.line, self.column
        out = []
        while self.pos < len(self.source) and self._is_id_cont(self.source[self.pos]):
            out.append(self.source[self.pos]); self._adv()
        value = "".join(out)
        kind = "KEYWORD" if value in KEYWORDS else "IDENTIFIER"
        self.tokens.append({"type":kind,"value":value,"line":sl,"column":sc})

    def _skip_line_comment(self):
        while self.pos < len(self.source) and self.source[self.pos] != "\n":
            self._adv()

    def _skip_block_comment(self):
        self._adv(); self._adv()
        while self.pos < len(self.source) - 1:
            if self.source[self.pos] == "*" and self.source[self.pos+1] == "/":
                self._adv(); self._adv(); return
            if self.source[self.pos] == "\n":
                self.line += 1; self.column = 0
            self._adv()

    def _skip_ws(self):
        while self.pos < len(self.source) and self.source[self.pos] in (" ", "\t", "\r"):
            self._adv()

    def _is_id_start(self, ch):
        return ch.isalpha() or ch in ("_", "$")

    def _is_id_cont(self, ch):
        return self._is_id_start(ch) or ch.isdigit()

    def _peek(self, offset=1):
        idx = self.pos + offset
        return self.source[idx] if idx < len(self.source) else None

    def _adv(self):
        if self.pos < len(self.source):
            self.pos += 1; self.column += 1

    def _token(self, t, v):
        return {"type":t, "value":v, "line":self.line, "column":self.column}
