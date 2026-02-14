export interface Position {
  line: number;
  column: number;
}

export interface Node {
  type: string;
  pos: Position;
  filename: string;
}

// Literals & Identifiers
export interface StringLiteral extends Node {
  type: "StringLiteral";
  value: string;
}

export interface NumberLiteral extends Node {
  type: "NumberLiteral";
  value: number;
}

export interface BooleanLiteral extends Node {
  type: "BooleanLiteral";
  value: boolean;
}

export interface NullLiteral extends Node {
  type: "NullLiteral";
}

export interface Identifier extends Node {
  type: "Identifier";
  name: string;
}

export interface VariableRef extends Node {
  type: "VariableRef";
  name: string;
}

// Expressions
export interface BinaryOp extends Node {
  type: "BinaryOp";
  operator: "+" | "-" | "*" | "/" | "%" | "==" | "!=" | "<" | ">" | "<=" | ">=" | "&&" | "||" | "??";
  left: Expression;
  right: Expression;
}

export interface UnaryOp extends Node {
  type: "UnaryOp";
  operator: "!" | "-";
  operand: Expression;
}

export interface FunctionCall extends Node {
  type: "FunctionCall";
  name: string;
  args: Expression[];
}

export interface TemplateString extends Node {
  type: "TemplateString";
  parts: (string | Expression)[];
}

export type Expression = 
  | StringLiteral
  | NumberLiteral
  | BooleanLiteral
  | NullLiteral
  | Identifier
  | VariableRef
  | BinaryOp
  | UnaryOp
  | FunctionCall
  | TemplateString;

// Statements
export interface Assignment extends Node {
  type: "Assignment";
  name: string;
  typeAnnotation?: TypeAnnotation;
  value: Expression;
}

export interface ExportStatement extends Node {
  type: "ExportStatement";
  names: string[] | null; // null means export all
}

export interface ImportStatement extends Node {
  type: "ImportStatement";
  path: string;
}

export interface UnsetDirective extends Node {
  type: "UnsetDirective";
  names: string[];
}

export interface ErrorDirective extends Node {
  type: "ErrorDirective";
  message: Expression;
}

export interface WarnDirective extends Node {
  type: "WarnDirective";
  message: Expression;
}

export interface IfBlock extends Node {
  type: "IfBlock";
  condition: Expression;
  thenBranch: Statement[];
  elseBranch: Statement[] | null;
}

export type Statement =
  | Assignment
  | ExportStatement
  | ImportStatement
  | UnsetDirective
  | ErrorDirective
  | WarnDirective
  | IfBlock;

// Type System
export interface TypeAnnotation extends Node {
  type: "TypeAnnotation";
  name: string;
  generic?: TypeAnnotation[];
  signature?: FunctionSignature;
  constraint?: string;
}

export interface FunctionSignature extends Node {
  type: "FunctionSignature";
  name: string;
  params: TypeParameter[];
  returnType: TypeAnnotation;
}

export interface TypeParameter extends Node {
  type: "TypeParameter";
  name: string;
  constraint?: TypeAnnotation;
}

// Program
export interface ParsedNenv extends Node {
  type: "Program";
  statements: Statement[];
}
