# Static analysis conventions

TypeScript files in `src/` and `test/` are ECMAScript modules. Their top-level
declarations are module-scoped, so the ESLint `no-implicit-globals` rule is
disabled only for those TypeScript paths to avoid DeepSource JS-0067 false
positives. This exception does not apply to JavaScript relay scripts or disable
any other rule. The project uses Oxlint for local linting.

The identity relay uses `.mjs` ECMAScript modules; its parser configuration
specifies module syntax without excluding the relay from static analysis.

Generated Prisma contract artifacts, migrations and the generated TypeScript
client are excluded from DeepSource analysis; the CI generation and migration
checks still validate them. Test patterns identify tests and do not exclude them
from analysis.
