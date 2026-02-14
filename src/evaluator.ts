import {
  ParsedNenv,
  Statement,
  Expression,
  Assignment,
  ExportStatement,
  ImportStatement,
  UnsetDirective,
  ErrorDirective,
  WarnDirective,
  IfBlock,
  StringLiteral,
  NumberLiteral,
  BooleanLiteral,
  NullLiteral,
  Identifier,
  VariableRef,
  BinaryOp,
  UnaryOp,
  FunctionCall,
  TemplateString,
} from "./ast.js";
import {
  CircularReferenceError,
  EvaluationError,
  DirectiveError,
  ReferenceError,
} from "./errors.js";
import { getTypeChecker } from "./types.js";

export interface EvaluationContext {
  variables: Record<string, string | null>;
  exports: Set<string> | null; // null = export all, Set = export these
  unsets: Set<string>;
  resolvingStack: Set<string>;
}

export function evaluateNenv(
  ast: ParsedNenv,
  env: Record<string, string> = {},
  options?: { strict?: boolean }
): Record<string, string> {
  const context: EvaluationContext = {
    variables: { ...env },
    exports: null,
    unsets: new Set(),
    resolvingStack: new Set(),
  };

  for (const stmt of ast.statements) {
    evaluateStatement(stmt, context, options);
  }

  // Build final result
  const result: Record<string, string> = {};

  if (context.exports === null) {
    // Export all
    for (const [key, value] of Object.entries(context.variables)) {
      if (!context.unsets.has(key) && value !== null) {
        result[key] = value;
      }
    }
  } else {
    // Export only specified
    for (const key of context.exports) {
      if (!context.unsets.has(key) && context.variables[key] !== null) {
        result[key] = context.variables[key]!;
      }
    }
  }

  return result;
}

function evaluateStatement(
  stmt: Statement,
  context: EvaluationContext,
  options?: { strict?: boolean }
): void {
  if (stmt.type === "Assignment") {
    const assign = stmt as Assignment;
    const value = evaluateExpression(assign.value, context, options);

    // Type checking if type annotation present
    if (assign.typeAnnotation) {
      const typeChecker = getTypeChecker();
      
      // Define custom type if not exists
      if (!typeChecker.getType(assign.typeAnnotation.name)) {
        typeChecker.defineType(assign.typeAnnotation.name, assign.typeAnnotation);
      }

      const typeInfo = typeChecker.getType(assign.typeAnnotation.name);
      if (typeInfo && !typeChecker.checkType(value, typeInfo)) {
        const inferredType = inferValueType(value);
        throw new EvaluationError(
          `Type mismatch: expected ${typeChecker.formatType(typeInfo)}, got ${inferredType}`,
          assign.pos.line,
          assign.pos.column,
          assign.filename
        );
      }
    }

    context.variables[assign.name] = value;
  } else if (stmt.type === "ExportStatement") {
    const exp = stmt as ExportStatement;
    if (exp.names === null) {
      context.exports = null; // export all
    } else {
      if (context.exports === null) {
        // Converting from "export all" to specific exports
        context.exports = new Set(exp.names);
      } else {
        exp.names.forEach((name) => context.exports!.add(name));
      }
    }
  } else if (stmt.type === "ImportStatement") {
    // Handled by the import module
    // This is a marker statement
  } else if (stmt.type === "UnsetDirective") {
    const unset = stmt as UnsetDirective;
    unset.names.forEach((name) => {
      context.unsets.add(name);
      delete context.variables[name];
    });
  } else if (stmt.type === "ErrorDirective") {
    const err = stmt as ErrorDirective;
    const msg = evaluateExpression(err.message, context, options);
    throw new DirectiveError(msg, err.pos.line, err.pos.column, err.filename);
  } else if (stmt.type === "WarnDirective") {
    const warn = stmt as WarnDirective;
    const msg = evaluateExpression(warn.message, context, options);
    console.warn(`[Warning] ${msg}`);
  } else if (stmt.type === "IfBlock") {
    const ifBlock = stmt as IfBlock;
    const condition = evaluateExpression(ifBlock.condition, context, options);

    if (isTruthy(condition)) {
      for (const s of ifBlock.thenBranch) {
        evaluateStatement(s, context, options);
      }
    } else if (ifBlock.elseBranch) {
      for (const s of ifBlock.elseBranch) {
        evaluateStatement(s, context, options);
      }
    }
  }
}

function evaluateExpression(
  expr: Expression,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  if (expr.type === "StringLiteral") {
    return (expr as StringLiteral).value;
  }

  if (expr.type === "NumberLiteral") {
    return String((expr as NumberLiteral).value);
  }

  if (expr.type === "BooleanLiteral") {
    return (expr as BooleanLiteral).value ? "true" : "false";
  }

  if (expr.type === "NullLiteral") {
    return "null";
  }

  if (expr.type === "Identifier") {
    const id = expr as Identifier;
    const value = context.variables[id.name];
    if (value === undefined) {
      throw new ReferenceError(
        `Undefined variable: ${id.name}`,
        expr.pos.line,
        expr.pos.column,
        expr.filename
      );
    }
    return value ?? "null";
  }

  if (expr.type === "VariableRef") {
    const ref = expr as VariableRef;

    // Check for circular reference
    if (context.resolvingStack.has(ref.name)) {
      const chain = Array.from(context.resolvingStack);
      chain.push(ref.name);
      throw new CircularReferenceError(chain, expr.filename);
    }

    const value = context.variables[ref.name];
    if (value === undefined) {
      // Try process.env as fallback
      return process.env[ref.name] ?? "";
    }

    // If it's a reference, resolve it
    if (typeof value === "string" && value.startsWith("$")) {
      context.resolvingStack.add(ref.name);
      const resolved = resolveString(value, context, options);
      context.resolvingStack.delete(ref.name);
      return resolved;
    }

    return value ?? "null";
  }

  if (expr.type === "BinaryOp") {
    return evaluateBinaryOp(expr as BinaryOp, context, options);
  }

  if (expr.type === "UnaryOp") {
    return evaluateUnaryOp(expr as UnaryOp, context, options);
  }

  if (expr.type === "FunctionCall") {
    return evaluateFunctionCall(expr as FunctionCall, context, options);
  }

  if (expr.type === "TemplateString") {
    return evaluateTemplateString(expr as TemplateString, context, options);
  }

  // Fallback for unhandled expression types
  const anyExpr = expr as any;
  throw new EvaluationError(
    `Unknown expression type: ${anyExpr.type}`,
    anyExpr.pos?.line ?? 0,
    anyExpr.pos?.column ?? 0,
    anyExpr.filename ?? "unknown"
  );
}

function evaluateBinaryOp(
  op: BinaryOp,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  const left = evaluateExpression(op.left, context, options);
  const right = evaluateExpression(op.right, context, options);

  switch (op.operator) {
    case "+":
      return String(Number(left) + Number(right));

    case "-":
      return String(Number(left) - Number(right));

    case "*":
      return String(Number(left) * Number(right));

    case "/":
      if (Number(right) === 0) {
        throw new EvaluationError("Division by zero", op.pos.line, op.pos.column, op.filename);
      }
      return String(Number(left) / Number(right));

    case "%":
      return String(Number(left) % Number(right));

    case "==":
      return (left === right).toString();

    case "!=":
      return (left !== right).toString();

    case "<":
      return (Number(left) < Number(right)).toString();

    case ">":
      return (Number(left) > Number(right)).toString();

    case "<=":
      return (Number(left) <= Number(right)).toString();

    case ">=":
      return (Number(left) >= Number(right)).toString();

    case "&&":
      return (isTruthy(left) && isTruthy(right)).toString();

    case "||":
      return isTruthy(left) ? left : right;

    case "??":
      return left === "null" || left === "" ? right : left;

    default:
      throw new EvaluationError(
        `Unknown operator: ${op.operator}`,
        op.pos.line,
        op.pos.column,
        op.filename
      );
  }
}

function evaluateUnaryOp(
  op: UnaryOp,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  const operand = evaluateExpression(op.operand, context, options);

  switch (op.operator) {
    case "!":
      return (!isTruthy(operand)).toString();

    case "-":
      return String(-Number(operand));

    default:
      throw new EvaluationError(
        `Unknown unary operator: ${op.operator}`,
        op.pos.line,
        op.pos.column,
        op.filename
      );
  }
}

function evaluateFunctionCall(
  call: FunctionCall,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  const args = call.args.map((arg) => evaluateExpression(arg, context, options));

  switch (call.name) {
    case "upper":
      if (args.length !== 1) {
        throw new EvaluationError(
          `upper() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return args[0].toUpperCase();

    case "lower":
      if (args.length !== 1) {
        throw new EvaluationError(
          `lower() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return args[0].toLowerCase();

    case "trim":
      if (args.length !== 1) {
        throw new EvaluationError(
          `trim() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return args[0].trim();

    case "len":
      if (args.length !== 1) {
        throw new EvaluationError(
          `len() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return String(args[0].length);

    case "join":
      if (args.length < 1) {
        throw new EvaluationError(
          `join() expects at least 1 argument`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return args.join("");

    case "env":
      if (args.length !== 1) {
        throw new EvaluationError(
          `env() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return process.env[args[0]] ?? "";

    case "default":
      if (args.length !== 2) {
        throw new EvaluationError(
          `default() expects 2 arguments, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return args[0] === "" || args[0] === "null" ? args[1] : args[0];

    case "exists":
      if (args.length !== 1) {
        throw new EvaluationError(
          `exists() expects 1 argument, got ${args.length}`,
          call.pos.line,
          call.pos.column,
          call.filename
        );
      }
      return (args[0] in context.variables).toString();

    default:
      throw new EvaluationError(
        `Unknown function: ${call.name}()`,
        call.pos.line,
        call.pos.column,
        call.filename
      );
  }
}

function evaluateTemplateString(
  template: TemplateString,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  let result = "";

  for (const part of template.parts) {
    if (typeof part === "string") {
      result += part;
    } else {
      result += evaluateExpression(part, context, options);
    }
  }

  return result;
}

function resolveString(
  str: string,
  context: EvaluationContext,
  options?: { strict?: boolean }
): string {
  // Simple variable substitution for $VAR or ${VAR}
  let result = str;
  const varRegex = /\$\{?(\w+)\}?/g;

  result = result.replace(varRegex, (match, varName) => {
    if (context.resolvingStack.has(varName)) {
      const chain = Array.from(context.resolvingStack);
      chain.push(varName);
      throw new CircularReferenceError(chain);
    }

    const value = context.variables[varName];
    if (value === undefined) {
      return process.env[varName] ?? "";
    }

    return value ?? "null";
  });

  return result;
}

function isTruthy(value: string): boolean {
  return value !== "false" && value !== "0" && value !== "" && value !== "null";
}
