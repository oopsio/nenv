import { Lexer, Token, TokenType } from "./lexer.js";
import {
  ParsedNenv,
  Statement,
  Assignment,
  ExportStatement,
  ImportStatement,
  UnsetDirective,
  ErrorDirective,
  WarnDirective,
  IfBlock,
  Expression,
  BinaryOp,
  UnaryOp,
  FunctionCall,
  TemplateString,
  StringLiteral,
  NumberLiteral,
  BooleanLiteral,
  NullLiteral,
  Identifier,
  VariableRef,
  Position,
} from "./ast.js";
import { SyntaxError } from "./errors.js";

export class Parser {
  private tokens: Token[] = [];
  private pos = 0;
  private filename: string;

  constructor(
    source: string,
    filename: string = "unknown"
  ) {
    const lexer = new Lexer(source, filename);
    this.tokens = lexer.tokenize();
    this.filename = filename;
  }

  parse(): ParsedNenv {
    const statements: Statement[] = [];

    this.skipNewlines();

    while (!this.isEOF()) {
      const stmt = this.parseStatement();
      if (stmt) {
        statements.push(stmt);
      }
      this.skipNewlines();
    }

    return {
      type: "Program",
      statements,
      pos: { line: 1, column: 1 },
      filename: this.filename,
    };
  }

  private parseStatement(): Statement | null {
    const token = this.current();

    if (!token || token.type === "EOF" || token.type === "NEWLINE") {
      return null;
    }

    // @directive
    if (token.type === "AT") {
      return this.parseDirective();
    }

    // import / export / unset
    if (token.type === "KEYWORD") {
      if (token.value === "import") {
        return this.parseImport();
      }
      if (token.value === "export") {
        return this.parseExport();
      }
      if (token.value === "unset") {
        return this.parseUnset();
      }
    }

    // identifier = expression (assignment)
    if (token.type === "IDENTIFIER") {
      return this.parseAssignment();
    }

    throw this.error(`Unexpected token: ${token.value}`);
  }

  private parseDirective(): Statement {
    const pos = this.currentPos();
    this.consume("AT");

    const directive = this.current();
    if (!directive || directive.type !== "KEYWORD") {
      throw this.error(`Expected directive keyword after @`);
    }

    const name = directive.value;
    this.advance();

    if (name === "if") {
      return this.parseIfBlock();
    }

    if (name === "unset") {
      const names = this.parseIdentifierList();
      this.skipNewlines();
      return {
        type: "UnsetDirective",
        names,
        pos,
        filename: this.filename,
      };
    }

    if (name === "error") {
      const message = this.parseExpression();
      this.skipNewlines();
      return {
        type: "ErrorDirective",
        message,
        pos,
        filename: this.filename,
      };
    }

    if (name === "warn") {
      const message = this.parseExpression();
      this.skipNewlines();
      return {
        type: "WarnDirective",
        message,
        pos,
        filename: this.filename,
      };
    }

    throw this.error(`Unknown directive: @${name}`);
  }

  private parseIfBlock(): IfBlock {
    const pos = this.currentPos();

    const condition = this.parseExpression();
    this.skipNewlines();

    const thenBranch: Statement[] = [];
    while (!this.isEOF() && this.current()?.value !== "endif" && this.current()?.value !== "else") {
      const stmt = this.parseStatement();
      if (stmt) {
        thenBranch.push(stmt);
      }
      this.skipNewlines();
    }

    let elseBranch: Statement[] | null = null;

    if (this.current()?.value === "else") {
      this.advance();
      this.skipNewlines();

      elseBranch = [];
      while (!this.isEOF() && this.current()?.value !== "endif") {
        const stmt = this.parseStatement();
        if (stmt) {
          elseBranch.push(stmt);
        }
        this.skipNewlines();
      }
    }

    if (!this.current() || this.current()?.value !== "endif") {
      throw this.error(`Expected @endif`);
    }
    this.advance();
    this.skipNewlines();

    return {
      type: "IfBlock",
      condition,
      thenBranch,
      elseBranch,
      pos,
      filename: this.filename,
    };
  }

  private parseImport(): ImportStatement {
    const pos = this.currentPos();
    this.consume("KEYWORD", "import");

    const str = this.current();
    if (!str || str.type !== "STRING") {
      throw this.error(`Expected string path after import`);
    }

    const path = str.value;
    this.advance();
    this.skipNewlines();

    return {
      type: "ImportStatement",
      path,
      pos,
      filename: this.filename,
    };
  }

  private parseExport(): ExportStatement {
    const pos = this.currentPos();
    this.consume("KEYWORD", "export");

    // export { NAME1, NAME2 }
    if (this.current()?.type === "LBRACE") {
      this.advance();
      const names = this.parseIdentifierList();
      this.consume("RBRACE");
      this.skipNewlines();

      return {
        type: "ExportStatement",
        names,
        pos,
        filename: this.filename,
      };
    }

    // export with assignment: export NAME = VALUE
    if (this.current()?.type === "IDENTIFIER") {
      throw this.error(`Use format: export { NAME }  or export NAME = VALUE is not supported yet`);
    }

    // export (no args) - export all
    this.skipNewlines();
    return {
      type: "ExportStatement",
      names: null,
      pos,
      filename: this.filename,
    };
  }

  private parseUnset(): UnsetDirective {
    const pos = this.currentPos();
    this.consume("KEYWORD", "unset");

    const names = this.parseIdentifierList();
    this.skipNewlines();

    return {
      type: "UnsetDirective",
      names,
      pos,
      filename: this.filename,
    };
  }

  private parseAssignment(): Assignment {
    const pos = this.currentPos();
    const name = this.current()!.value;
    this.consume("IDENTIFIER");

    // Check for type annotation: NAME: TYPE = VALUE
    let typeAnnotation: any = undefined;
    if (this.current()?.type === "COLON") {
      this.advance();
      typeAnnotation = this.parseTypeAnnotation();
    }

    this.consume("ASSIGN");

    const value = this.parseExpression();

    this.skipNewlines();

    return {
      type: "Assignment",
      name,
      typeAnnotation,
      value,
      pos,
      filename: this.filename,
    };
  }

  private parseTypeAnnotation(): any {
    const pos = this.currentPos();
    
    // Parse base type name
    if (this.current()?.type !== "IDENTIFIER") {
      throw this.error(`Expected type name`);
    }

    const typeName = this.current()!.value;
    this.advance();

    // Check for generics: Type<T, U>
    let generic: any[] | undefined;
    if (this.current()?.type === "LT") {
      this.advance();
      generic = [];

      while (this.current()?.type !== "GT") {
        generic.push(this.parseTypeAnnotation());

        if (this.current()?.type === "COMMA") {
          this.advance();
        } else if (this.current()?.type !== "GT") {
          throw this.error(`Expected , or > in type parameters`);
        }
      }

      this.consume("GT");
    }

    // Check for function signature: {fn(a: Type): ReturnType}
    let signature: any | undefined;
    if (this.current()?.type === "LBRACE") {
      this.advance();

      if (this.current()?.type === "IDENTIFIER") {
        const fnName = this.current()!.value;
        this.advance();

        this.consume("LPAREN");
        const params: any[] = [];

        while (this.current()?.type !== "RPAREN") {
          if (this.current()?.type === "IDENTIFIER") {
            const paramName = this.current()!.value;
            this.advance();

            this.consume("COLON");
            const paramType = this.parseTypeAnnotation();

            params.push({
              type: "TypeParameter",
              name: paramName,
              constraint: paramType,
              pos,
              filename: this.filename,
            });

            if (this.current()?.type === "COMMA") {
              this.advance();
            } else if (this.current()?.type !== "RPAREN") {
              throw this.error(`Expected , or ) in function parameters`);
            }
          } else {
            break;
          }
        }

        this.consume("RPAREN");
        this.consume("COLON");
        const returnType = this.parseTypeAnnotation();

        signature = {
          type: "FunctionSignature",
          name: fnName,
          params,
          returnType,
          pos,
          filename: this.filename,
        };
      }

      this.consume("RBRACE");
    }

    return {
      type: "TypeAnnotation",
      name: typeName,
      generic,
      signature,
      pos,
      filename: this.filename,
    };
  }

  private parseExpression(): Expression {
    return this.parseLogicalOr();
  }

  private parseLogicalOr(): Expression {
    let left = this.parseLogicalAnd();

    while (this.current()?.type === "OR") {
      const op = this.current()!;
      this.advance();
      const right = this.parseLogicalAnd();

      left = {
        type: "BinaryOp",
        operator: "||",
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseLogicalAnd(): Expression {
    let left = this.parseNullish();

    while (this.current()?.type === "AND") {
      const op = this.current()!;
      this.advance();
      const right = this.parseNullish();

      left = {
        type: "BinaryOp",
        operator: "&&",
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseNullish(): Expression {
    let left = this.parseComparison();

    while (this.current()?.type === "QUESTION_QUESTION") {
      const op = this.current()!;
      this.advance();
      const right = this.parseComparison();

      left = {
        type: "BinaryOp",
        operator: "??",
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseComparison(): Expression {
    let left = this.parseAdditive();

    while (this.current()?.type === "EQ" || this.current()?.type === "NE" ||
           this.current()?.type === "LT" || this.current()?.type === "GT" ||
           this.current()?.type === "LE" || this.current()?.type === "GE") {
      const op = this.current()!;
      const opMap: Record<string, "==" | "!=" | "<" | ">" | "<=" | ">="> = {
        "==": "==",
        "!=": "!=",
        "<": "<",
        ">": ">",
        "<=": "<=",
        ">=": ">=",
      };
      this.advance();
      const right = this.parseAdditive();

      left = {
        type: "BinaryOp",
        operator: opMap[op.value],
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseAdditive(): Expression {
    let left = this.parseMultiplicative();

    while (this.current()?.type === "PLUS" || this.current()?.type === "MINUS") {
      const op = this.current()!;
      const opMap: Record<string, "+" | "-"> = {
        "+": "+",
        "-": "-",
      };
      this.advance();
      const right = this.parseMultiplicative();

      left = {
        type: "BinaryOp",
        operator: opMap[op.value],
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseMultiplicative(): Expression {
    let left = this.parseUnary();

    while (this.current()?.type === "STAR" || this.current()?.type === "SLASH" || this.current()?.type === "PERCENT") {
      const op = this.current()!;
      const opMap: Record<string, "*" | "/" | "%"> = {
        "*": "*",
        "/": "/",
        "%": "%",
      };
      this.advance();
      const right = this.parseUnary();

      left = {
        type: "BinaryOp",
        operator: opMap[op.value],
        left,
        right,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return left;
  }

  private parseUnary(): Expression {
    if (this.current()?.type === "NOT") {
      const op = this.current()!;
      this.advance();
      const operand = this.parseUnary();

      return {
        type: "UnaryOp",
        operator: "!",
        operand,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    if (this.current()?.type === "MINUS") {
      const op = this.current()!;
      this.advance();
      const operand = this.parseUnary();

      return {
        type: "UnaryOp",
        operator: "-",
        operand,
        pos: this.posFromToken(op),
        filename: this.filename,
      };
    }

    return this.parsePostfix();
  }

  private parsePostfix(): Expression {
    let left = this.parsePrimary();

    while (true) {
      if (this.current()?.type === "LPAREN" && (left.type === "Identifier" || left.type === "VariableRef")) {
        // Function call
        this.advance();
        const args = this.parseArguments();
        this.consume("RPAREN");

        const funcName = left.type === "Identifier" ? (left as Identifier).name : (left as VariableRef).name;
        left = {
          type: "FunctionCall",
          name: funcName,
          args,
          pos: left.pos,
          filename: this.filename,
        };
      } else {
        break;
      }
    }

    return left;
  }

  private parsePrimary(): Expression {
    const token = this.current();

    if (!token) {
      throw this.error(`Unexpected end of input`);
    }

    // Numbers
    if (token.type === "NUMBER") {
      const value = parseFloat(token.value);
      const node: NumberLiteral = {
        type: "NumberLiteral",
        value,
        pos: this.posFromToken(token),
        filename: this.filename,
      };
      this.advance();
      return node;
    }

    // Strings (also for template strings with ${...})
    if (token.type === "STRING") {
      const pos = this.posFromToken(token);
      const value = token.value;
      this.advance();

      // Check if it contains ${...}
      if (value.includes("${")) {
        return this.parseTemplateString(value, pos);
      }

      const node: StringLiteral = {
        type: "StringLiteral",
        value,
        pos,
        filename: this.filename,
      };
      return node;
    }

    // Booleans
    if (token.type === "BOOLEAN" || (token.type === "KEYWORD" && (token.value === "true" || token.value === "false"))) {
      const value = token.value === "true";
      const node: BooleanLiteral = {
        type: "BooleanLiteral",
        value,
        pos: this.posFromToken(token),
        filename: this.filename,
      };
      this.advance();
      return node;
    }

    // Null
    if (token.type === "NULL" || (token.type === "KEYWORD" && token.value === "null")) {
      const node: NullLiteral = {
        type: "NullLiteral",
        pos: this.posFromToken(token),
        filename: this.filename,
      };
      this.advance();
      return node;
    }

    // Identifiers or variable references
    if (token.type === "IDENTIFIER") {
      const name = token.value;
      const pos = this.posFromToken(token);
      this.advance();

      // Check if followed by (
      if (this.current()?.type === "LPAREN") {
        this.advance();
        const args = this.parseArguments();
        this.consume("RPAREN");

        return {
          type: "FunctionCall",
          name,
          args,
          pos,
          filename: this.filename,
        };
      }

      return {
        type: "Identifier",
        name,
        pos,
        filename: this.filename,
      };
    }

    // Variable references: $VAR or ${VAR}
    if (token.type === "DOLLAR") {
      const pos = this.posFromToken(token);
      this.advance();

      if (this.current()?.type === "LBRACE") {
        this.advance();
        const varName = this.parseVariableName();
        this.consume("RBRACE");

        return {
          type: "VariableRef",
          name: varName,
          pos,
          filename: this.filename,
        };
      } else if (this.current()?.type === "IDENTIFIER") {
        const name = this.current()!.value;
        this.advance();

        return {
          type: "VariableRef",
          name,
          pos,
          filename: this.filename,
        };
      } else {
        throw this.error(`Expected variable name after $`);
      }
    }

    // Parenthesized expressions
    if (token.type === "LPAREN") {
      this.advance();
      const expr = this.parseExpression();
      this.consume("RPAREN");
      return expr;
    }

    throw this.error(`Unexpected token: ${token.value}`);
  }

  private parseTemplateString(template: string, pos: Position): TemplateString {
    const parts: (string | Expression)[] = [];
    let current = "";
    let i = 0;

    while (i < template.length) {
      if (template[i] === "$" && template[i + 1] === "{") {
        // Save the current string part
        if (current) {
          parts.push(current);
          current = "";
        }

        // Find the matching }
        i += 2;
        let depth = 1;
        let varExpr = "";

        while (i < template.length && depth > 0) {
          if (template[i] === "{") depth++;
          else if (template[i] === "}") depth--;

          if (depth > 0) {
            varExpr += template[i];
          }

          i++;
        }

        // Parse the expression
        const exprParser = new Parser(varExpr, this.filename);
        const expr = exprParser.parseExpression();
        parts.push(expr);
      } else {
        current += template[i];
        i++;
      }
    }

    if (current) {
      parts.push(current);
    }

    return {
      type: "TemplateString",
      parts,
      pos,
      filename: this.filename,
    };
  }

  private parseVariableName(): string {
    if (this.current()?.type !== "IDENTIFIER") {
      throw this.error(`Expected identifier in variable reference`);
    }

    const name = this.current()!.value;
    this.advance();

    // Handle nested like HOST:PORT (colon for nested access)
    while (this.current()?.type === "COLON") {
      this.advance();
      if (this.current()?.type === "IDENTIFIER") {
        // Keep as is for now
        this.advance();
      }
    }

    return name;
  }

  private parseArguments(): Expression[] {
    const args: Expression[] = [];

    while (this.current() && this.current()?.type !== "RPAREN") {
      args.push(this.parseExpression());

      if (this.current()?.type === "COMMA") {
        this.advance();
      } else if (this.current()?.type !== "RPAREN") {
        throw this.error(`Expected , or ) in function arguments`);
      }
    }

    return args;
  }

  private parseIdentifierList(): string[] {
    const names: string[] = [];

    while (this.current()?.type === "IDENTIFIER") {
      names.push(this.current()!.value);
      this.advance();

      if (this.current()?.type === "COMMA") {
        this.advance();
      }
    }

    return names;
  }

  private skipNewlines(): void {
    while (this.current()?.type === "NEWLINE") {
      this.advance();
    }
  }

  private current(): Token | undefined {
    return this.tokens[this.pos];
  }

  private advance(): void {
    if (this.pos < this.tokens.length) {
      this.pos++;
    }
  }

  private consume(type: TokenType, value?: string): Token {
    const token = this.current();

    if (!token || token.type !== type) {
      throw this.error(`Expected ${type}, got ${token?.type}`);
    }

    if (value && token.value !== value) {
      throw this.error(`Expected ${value}, got ${token.value}`);
    }

    this.advance();
    return token;
  }

  private isEOF(): boolean {
    return !this.current() || this.current()?.type === "EOF";
  }

  private currentPos(): Position {
    const token = this.current();
    return token
      ? { line: token.line, column: token.column }
      : { line: 0, column: 0 };
  }

  private posFromToken(token: Token): Position {
    return { line: token.line, column: token.column };
  }

  private error(message: string): SyntaxError {
    const token = this.current();
    return new SyntaxError(
      message,
      token?.line ?? 0,
      token?.column ?? 0,
      this.filename
    );
  }
}

export function parseNenv(source: string, filename?: string) {
  const parser = new Parser(source, filename);
  return parser.parse();
}
