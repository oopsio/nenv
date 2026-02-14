import { parseNenv } from "../src/parser.js";
import { evaluateNenv } from "../src/evaluator.js";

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
test("evaluates simple variables", () => {
  const ast = parseNenv("PORT=3000");
  const result = evaluateNenv(ast);

  assert(result.PORT === "3000", "PORT should be 3000");
});

test("evaluates string variables", () => {
  const ast = parseNenv('HOST="localhost"');
  const result = evaluateNenv(ast);

  assert(result.HOST === "localhost", "HOST should be localhost");
});

test("evaluates variable references", () => {
  const ast = parseNenv(`PORT=3000
URL=http://localhost:\${PORT}`);
  const result = evaluateNenv(ast);

  assert(result.URL === "http://localhost:3000", "URL should expand PORT variable");
});

test("evaluates arithmetic operations", () => {
  const ast = parseNenv("HALF=100 / 2");
  const result = evaluateNenv(ast);

  assert(result.HALF === "50", "HALF should be 50");
});

test("evaluates string functions", () => {
  const ast = parseNenv('UPPER=upper("hello")');
  const result = evaluateNenv(ast);

  assert(result.UPPER === "HELLO", "UPPER should be HELLO");
});

test("evaluates lower function", () => {
  const ast = parseNenv('LOWER=lower("HELLO")');
  const result = evaluateNenv(ast);

  assert(result.LOWER === "hello", "LOWER should be hello");
});

test("evaluates trim function", () => {
  const ast = parseNenv('TRIMMED=trim("  hello  ")');
  const result = evaluateNenv(ast);

  assert(result.TRIMMED === "hello", "TRIMMED should be hello");
});

test("evaluates join function", () => {
  const ast = parseNenv('JOINED=join("http://", "localhost", ":", "3000")');
  const result = evaluateNenv(ast);

  assert(result.JOINED === "http://localhost:3000", "JOINED should concatenate args");
});

test("evaluates len function", () => {
  const ast = parseNenv('LENGTH=len("hello")');
  const result = evaluateNenv(ast);

  assert(result.LENGTH === "5", "LENGTH should be 5");
});

test("evaluates comparison operations", () => {
  const ast = parseNenv("IS_PROD=ENV == production");
  const result = evaluateNenv(ast, { ENV: "production" });

  assert(result.IS_PROD === "true", "IS_PROD should be true");
});

test("evaluates boolean operations", () => {
  const ast = parseNenv("RESULT=true && true");
  const result = evaluateNenv(ast);

  assert(result.RESULT === "true", "AND operation should be true");
});

test("evaluates export statements", () => {
  const ast = parseNenv(`PORT=3000
HOST=localhost
export { PORT }`);
  const result = evaluateNenv(ast);

  assert(result.PORT !== undefined, "PORT should be exported");
  assert(result.HOST === undefined, "HOST should not be exported");
});

test("evaluates unset directives", () => {
  const ast = parseNenv(`PORT=3000
HOST=localhost
@unset PORT`);
  const result = evaluateNenv(ast);

  assert(result.PORT === undefined, "PORT should be unset");
  assert(result.HOST === "localhost", "HOST should remain");
});

test("evaluates if blocks", () => {
  const ast = parseNenv(`ENV=production
@if ENV == "production"
  DEBUG=false
@else
  DEBUG=true
@endif`);
  const result = evaluateNenv(ast);

  assert(result.DEBUG === "false", "DEBUG should be false in production");
});

test("evaluates default function", () => {
  const ast = parseNenv('VALUE=default("", "fallback")');
  const result = evaluateNenv(ast);

  assert(result.VALUE === "fallback", "VALUE should use fallback");
});

test("evaluates exists function", () => {
  const ast = parseNenv("EXISTS=exists(PORT)");
  const result = evaluateNenv(ast, { PORT: "3000" });

  assert(result.EXISTS === "true", "EXISTS should be true");
});

console.log("\nEvaluator tests completed!");
