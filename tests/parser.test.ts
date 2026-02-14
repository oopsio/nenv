import { parseNenv } from "../src/parser.js";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function test(description: string, fn: () => void) {
  try {
    fn();
    console.log(`✓ ${description}`);
  } catch (err) {
    console.error(`✗ ${description}`);
    console.error(`  ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

// Tests
test("parses simple assignment", () => {
  const ast = parseNenv("PORT=3000");

  assert(ast.statements.length === 1, "should have 1 statement");
  assert(ast.statements[0].type === "Assignment", "should be Assignment");

  const assign = ast.statements[0] as any;
  assert(assign.name === "PORT", "variable name should be PORT");
  assert(assign.value.type === "NumberLiteral", "value should be NumberLiteral");
  assert(assign.value.value === 3000, "number value should be 3000");
});

test("parses string assignments", () => {
  const ast = parseNenv('HOST="localhost"');

  assert(ast.statements.length === 1, "should have 1 statement");

  const assign = ast.statements[0] as any;
  assert(assign.value.type === "StringLiteral", "value should be StringLiteral");
  assert(assign.value.value === "localhost", "string value should be localhost");
});

test("parses variable references", () => {
  const ast = parseNenv("URL=${HOST}");

  const assign = ast.statements[0] as any;
  assert(assign.value.type === "VariableRef", "should have VariableRef");
  assert(assign.value.name === "HOST", "variable name should be HOST");
});

test("parses template strings", () => {
  const ast = parseNenv("URL=http://${HOST}:${PORT}");

  const assign = ast.statements[0] as any;
  assert(assign.value.type === "TemplateString", "should be TemplateString");
  assert(assign.value.parts.length >= 2, "should have multiple parts");
});

test("parses binary operations", () => {
  const ast = parseNenv("HALF=100 / 2");

  const assign = ast.statements[0] as any;
  assert(assign.value.type === "BinaryOp", "should be BinaryOp");
  assert(assign.value.operator === "/", "operator should be /");
  assert(assign.value.left.value === 100, "left should be 100");
  assert(assign.value.right.value === 2, "right should be 2");
});

test("parses function calls", () => {
  const ast = parseNenv('NAME=upper("hello")');

  const assign = ast.statements[0] as any;
  assert(assign.value.type === "FunctionCall", "should be FunctionCall");
  assert(assign.value.name === "upper", "function name should be upper");
  assert(assign.value.args.length === 1, "should have 1 argument");
});

test("parses import statements", () => {
  const ast = parseNenv('import ".env.local"');

  assert(ast.statements.length === 1, "should have 1 statement");
  assert(ast.statements[0].type === "ImportStatement", "should be ImportStatement");

  const imp = ast.statements[0] as any;
  assert(imp.path === ".env.local", "path should be .env.local");
});

test("parses export statements", () => {
  const ast = parseNenv("export { PORT, HOST }");

  const exp = ast.statements[0] as any;
  assert(exp.type === "ExportStatement", "should be ExportStatement");
  assert(exp.names !== null, "should have names");
  assert(exp.names!.includes("PORT"), "should export PORT");
  assert(exp.names!.includes("HOST"), "should export HOST");
});

test("parses if blocks", () => {
  const ast = parseNenv(`@if PORT == 3000
  DEBUG=true
@endif`);

  assert(ast.statements.length === 1, "should have 1 statement");
  assert(ast.statements[0].type === "IfBlock", "should be IfBlock");

  const ifBlock = ast.statements[0] as any;
  assert(ifBlock.condition.type === "BinaryOp", "condition should be BinaryOp");
  assert(ifBlock.thenBranch.length > 0, "should have then branch");
});

console.log("\nParser tests completed!");
