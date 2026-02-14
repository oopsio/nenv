import { TypeAnnotation, Assignment } from "./ast.js";
import { EvaluationError } from "./errors.js";

export type NenvType = 
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "unknown"
  | string; // Custom types

export interface TypeInfo {
  type: NenvType;
  generic?: TypeInfo[];
  signature?: FunctionSignatureInfo;
  constraint?: NenvType;
}

export interface FunctionSignatureInfo {
  name: string;
  params: TypeInfo[];
  returnType: TypeInfo;
}

export class TypeChecker {
  private types: Map<string, TypeInfo> = new Map();
  private customTypes: Map<string, TypeAnnotation> = new Map();

  constructor() {
    // Register built-in types
    this.registerBuiltinTypes();
  }

  private registerBuiltinTypes(): void {
    // Built-in primitive types
    this.types.set("string", { type: "string" });
    this.types.set("number", { type: "number" });
    this.types.set("boolean", { type: "boolean" });
    this.types.set("null", { type: "null" });
  }

  /**
   * Define a custom type
   */
  defineType(name: string, annotation: TypeAnnotation): void {
    this.customTypes.set(name, annotation);
    this.types.set(name, this.annotationToTypeInfo(annotation));
  }

  /**
   * Get type info for a type name
   */
  getType(name: string): TypeInfo | undefined {
    return this.types.get(name);
  }

  /**
   * Check if a value matches a type
   */
  checkType(value: string, type: TypeInfo): boolean {
    // Try to infer the type of the value
    const valueType = this.inferType(value);

    return this.isAssignableTo(valueType, type);
  }

  /**
   * Infer the type of a value
   */
  private inferType(value: string): TypeInfo {
    if (value === "null" || value === "") {
      return { type: "null" };
    }

    if (value === "true" || value === "false") {
      return { type: "boolean" };
    }

    if (/^-?\d+(\.\d+)?$/.test(value)) {
      return { type: "number" };
    }

    return { type: "string" };
  }

  /**
   * Check if one type is assignable to another
   */
  private isAssignableTo(from: TypeInfo, to: TypeInfo): boolean {
    // Same type
    if (from.type === to.type) {
      return true;
    }

    // null is assignable to any type
    if (from.type === "null") {
      return true;
    }

    // Type coercion rules
    if (from.type === "number" && to.type === "string") {
      return true; // Numbers can be converted to strings
    }

    if (from.type === "boolean" && to.type === "string") {
      return true; // Booleans can be converted to strings
    }

    if (to.type === "unknown") {
      return true; // unknown accepts anything
    }

    // Custom type checking
    if (typeof from.type === "string" && this.customTypes.has(from.type)) {
      return this.checkCustomType(from, to);
    }

    return false;
  }

  /**
   * Check if a value matches a custom type
   */
  private checkCustomType(from: TypeInfo, to: TypeInfo): boolean {
    // For now, exact match
    return from.type === to.type;
  }

  /**
   * Convert type annotation to type info
   */
  private annotationToTypeInfo(annotation: TypeAnnotation): TypeInfo {
    const generic = annotation.generic
      ? annotation.generic.map((g) => this.annotationToTypeInfo(g))
      : undefined;

    let signature: FunctionSignatureInfo | undefined;
    if (annotation.signature) {
      const sig = annotation.signature;
      signature = {
        name: sig.name,
        params: sig.params.map((p) => 
          p.constraint ? this.annotationToTypeInfo(p.constraint) : { type: "unknown" }
        ),
        returnType: this.annotationToTypeInfo(sig.returnType),
      };
    }

    return {
      type: annotation.name,
      generic,
      signature,
      constraint: annotation.constraint,
    };
  }

  /**
   * Format type as string for error messages
   */
  formatType(type: TypeInfo): string {
    if (type.generic && type.generic.length > 0) {
      const generics = type.generic.map((g) => this.formatType(g)).join(", ");
      return `${type.type}<${generics}>`;
    }

    if (type.signature) {
      const params = type.signature.params
        .map((p) => this.formatType(p))
        .join(", ");
      const returnType = this.formatType(type.signature.returnType);
      return `${type.signature.name}(${params}): ${returnType}`;
    }

    return type.type;
  }

  /**
   * Get all custom types
   */
  getCustomTypes(): Map<string, TypeAnnotation> {
    return this.customTypes;
  }
}

/**
 * Global type checker instance
 */
let globalChecker: TypeChecker | null = null;

export function getTypeChecker(): TypeChecker {
  if (!globalChecker) {
    globalChecker = new TypeChecker();
  }
  return globalChecker;
}

export function resetTypeChecker(): void {
  globalChecker = null;
}
