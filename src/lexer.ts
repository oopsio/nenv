import { SyntaxError } from "./errors.js";

export type TokenType =
  | "EOF"
  | "NEWLINE"
  | "IDENTIFIER"
  | "STRING"
  | "NUMBER"
  | "BOOLEAN"
  | "NULL"
  | "ASSIGN"
  | "LPAREN"
  | "RPAREN"
  | "LBRACE"
  | "RBRACE"
  | "COMMA"
  | "DOLLAR"
  | "LBRACKET"
  | "RBRACKET"
  | "COLON"
  | "SEMICOLON"
  | "PLUS"
  | "MINUS"
  | "STAR"
  | "SLASH"
  | "PERCENT"
  | "EQ"
  | "NE"
  | "LT"
  | "GT"
  | "LE"
  | "GE"
  | "AND"
  | "OR"
  | "NOT"
  | "QUESTION_QUESTION"
  | "AT"
  | "KEYWORD";

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

const KEYWORDS = new Set([
  "import",
  "export",
  "true",
  "false",
  "null",
  "if",
  "else",
  "endif",
  "unset",
  "error",
  "warn",
]);

export class Lexer {
  private pos = 0;
  private line = 1;
  private column = 1;
  private tokens: Token[] = [];

  constructor(
    private source: string,
    private filename: string = "unknown"
  ) {}

  tokenize(): Token[] {
    while (this.pos < this.source.length) {
      this.skipWhitespaceExceptNewline();

      if (this.pos >= this.source.length) break;

      const ch = this.source[this.pos];

      // Newline
      if (ch === "\n") {
        this.tokens.push(this.makeToken("NEWLINE", "\n"));
        this.advance();
        this.line++;
        this.column = 1;
        continue;
      }

      // Comments
      if (ch === "#" || (ch === "/" && this.peek() === "/")) {
        this.skipLineComment();
        continue;
      }

      if (ch === "/" && this.peek() === "*") {
        this.skipBlockComment();
        continue;
      }

      // Strings
      if (ch === '"' || ch === "'" || ch === "`") {
        this.readString(ch);
        continue;
      }

      // Numbers
      if (this.isDigit(ch)) {
        this.readNumber();
        continue;
      }

      // Identifiers & Keywords
      if (this.isIdStart(ch)) {
        this.readIdentifier();
        continue;
      }

      // Operators & punctuation
      switch (ch) {
        case "=":
          if (this.peek() === "=") {
            this.tokens.push(this.makeToken("EQ", "=="));
            this.advance();
            this.advance();
          } else {
            this.tokens.push(this.makeToken("ASSIGN", "="));
            this.advance();
          }
          break;

        case "!":
          if (this.peek() === "=") {
            this.tokens.push(this.makeToken("NE", "!="));
            this.advance();
            this.advance();
          } else {
            this.tokens.push(this.makeToken("NOT", "!"));
            this.advance();
          }
          break;

        case "<":
          if (this.peek() === "=") {
            this.tokens.push(this.makeToken("LE", "<="));
            this.advance();
            this.advance();
          } else {
            this.tokens.push(this.makeToken("LT", "<"));
            this.advance();
          }
          break;

        case ">":
          if (this.peek() === "=") {
            this.tokens.push(this.makeToken("GE", ">="));
            this.advance();
            this.advance();
          } else {
            this.tokens.push(this.makeToken("GT", ">"));
            this.advance();
          }
          break;

        case "&":
          if (this.peek() === "&") {
            this.tokens.push(this.makeToken("AND", "&&"));
            this.advance();
            this.advance();
          } else {
            throw new SyntaxError(`Unexpected character: &`, this.line, this.column, this.filename);
          }
          break;

        case "|":
          if (this.peek() === "|") {
            this.tokens.push(this.makeToken("OR", "||"));
            this.advance();
            this.advance();
          } else {
            throw new SyntaxError(`Unexpected character: |`, this.line, this.column, this.filename);
          }
          break;

        case "?":
          if (this.peek() === "?") {
            this.tokens.push(this.makeToken("QUESTION_QUESTION", "??"));
            this.advance();
            this.advance();
          } else {
            throw new SyntaxError(`Unexpected character: ?`, this.line, this.column, this.filename);
          }
          break;

        case "+":
          this.tokens.push(this.makeToken("PLUS", "+"));
          this.advance();
          break;

        case "-":
          this.tokens.push(this.makeToken("MINUS", "-"));
          this.advance();
          break;

        case "*":
          this.tokens.push(this.makeToken("STAR", "*"));
          this.advance();
          break;

        case "/":
          this.tokens.push(this.makeToken("SLASH", "/"));
          this.advance();
          break;

        case "%":
          this.tokens.push(this.makeToken("PERCENT", "%"));
          this.advance();
          break;

        case "(":
          this.tokens.push(this.makeToken("LPAREN", "("));
          this.advance();
          break;

        case ")":
          this.tokens.push(this.makeToken("RPAREN", ")"));
          this.advance();
          break;

        case "{":
          this.tokens.push(this.makeToken("LBRACE", "{"));
          this.advance();
          break;

        case "}":
          this.tokens.push(this.makeToken("RBRACE", "}"));
          this.advance();
          break;

        case "[":
          this.tokens.push(this.makeToken("LBRACKET", "["));
          this.advance();
          break;

        case "]":
          this.tokens.push(this.makeToken("RBRACKET", "]"));
          this.advance();
          break;

        case ",":
          this.tokens.push(this.makeToken("COMMA", ","));
          this.advance();
          break;

        case "$":
          this.tokens.push(this.makeToken("DOLLAR", "$"));
          this.advance();
          break;

        case ":":
          this.tokens.push(this.makeToken("COLON", ":"));
          this.advance();
          break;

        case ";":
          this.tokens.push(this.makeToken("SEMICOLON", ";"));
          this.advance();
          break;

        case "@":
          this.tokens.push(this.makeToken("AT", "@"));
          this.advance();
          break;

        default:
          throw new SyntaxError(`Unexpected character: ${ch}`, this.line, this.column, this.filename);
      }
    }

    this.tokens.push(this.makeToken("EOF", ""));
    return this.tokens;
  }

  private readString(quote: string): void {
    const startLine = this.line;
    const startCol = this.column;
    this.advance(); // consume opening quote

    let value = "";
    const isTemplate = quote === "`";

    while (this.pos < this.source.length && this.source[this.pos] !== quote) {
      const ch = this.source[this.pos];

      if (ch === "\n") {
        if (!isTemplate) {
          throw new SyntaxError(
            `Unterminated string literal`,
            startLine,
            startCol,
            this.filename
          );
        }
        this.line++;
        this.column = 0;
      }

      if (ch === "\\" && this.peek() !== undefined) {
        this.advance();
        const escaped = this.source[this.pos];
        switch (escaped) {
          case "n":
            value += "\n";
            break;
          case "t":
            value += "\t";
            break;
          case "r":
            value += "\r";
            break;
          case "\\":
            value += "\\";
            break;
          case quote:
            value += quote;
            break;
          default:
            value += escaped;
        }
      } else {
        value += ch;
      }

      this.advance();
    }

    if (this.pos >= this.source.length) {
      throw new SyntaxError(
        `Unterminated string literal`,
        startLine,
        startCol,
        this.filename
      );
    }

    this.advance(); // consume closing quote

    if (isTemplate) {
      this.tokens.push({
        type: "STRING",
        value,
        line: startLine,
        column: startCol,
      });
    } else {
      this.tokens.push({
        type: "STRING",
        value,
        line: startLine,
        column: startCol,
      });
    }
  }

  private readNumber(): void {
    const startLine = this.line;
    const startCol = this.column;
    let value = "";

    while (this.pos < this.source.length && (this.isDigit(this.source[this.pos]) || this.source[this.pos] === ".")) {
      value += this.source[this.pos];
      this.advance();
    }

    this.tokens.push({
      type: "NUMBER",
      value,
      line: startLine,
      column: startCol,
    });
  }

  private readIdentifier(): void {
    const startLine = this.line;
    const startCol = this.column;
    let value = "";

    while (this.pos < this.source.length && (this.isIdContinue(this.source[this.pos]))) {
      value += this.source[this.pos];
      this.advance();
    }

    let type: TokenType = "IDENTIFIER";
    if (KEYWORDS.has(value)) {
      type = "KEYWORD";
    } else if (value === "true" || value === "false") {
      type = "BOOLEAN";
    } else if (value === "null") {
      type = "NULL";
    }

    this.tokens.push({
      type,
      value,
      line: startLine,
      column: startCol,
    });
  }

  private skipLineComment(): void {
    while (this.pos < this.source.length && this.source[this.pos] !== "\n") {
      this.advance();
    }
  }

  private skipBlockComment(): void {
    this.advance(); // /
    this.advance(); // *

    while (this.pos < this.source.length - 1) {
      if (this.source[this.pos] === "*" && this.source[this.pos + 1] === "/") {
        this.advance();
        this.advance();
        return;
      }

      if (this.source[this.pos] === "\n") {
        this.line++;
        this.column = 0;
      }

      this.advance();
    }
  }

  private skipWhitespaceExceptNewline(): void {
    while (this.pos < this.source.length) {
      const ch = this.source[this.pos];
      if (ch === " " || ch === "\t" || ch === "\r") {
        this.advance();
      } else {
        break;
      }
    }
  }

  private isDigit(ch: string): boolean {
    return ch >= "0" && ch <= "9";
  }

  private isIdStart(ch: string): boolean {
    return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$";
  }

  private isIdContinue(ch: string): boolean {
    return this.isIdStart(ch) || this.isDigit(ch);
  }

  private advance(): void {
    if (this.pos < this.source.length) {
      this.pos++;
      this.column++;
    }
  }

  private peek(offset = 1): string | undefined {
    return this.source[this.pos + offset];
  }

  private makeToken(type: TokenType, value: string): Token {
    return {
      type,
      value,
      line: this.line,
      column: this.column,
    };
  }
}
