# Coding standards

They apply to every TypeScript file in `worker/`, `web/`, `shared/` and `simulator/`, tests
included. `pnpm check` (and CI) enforces what a tool can check, `pnpm fix` repairs what it can (see the last
section); the rest is for review.

## 1. Modules are small and focused

- A module does one thing, and its name says what. Prefer more small files to a few large ones; a line limit is a
  symptom, not the goal.
- A file that mixes kinds of things is split by kind: response types, the HTTP client, its errors and each group of
  endpoints are separate modules (`web/src/api/` is the model). A folder's `index.ts` re-exports what other code
  imports, so callers do not depend on the inside of the folder.
- Do not duplicate code. When the same logic, setup or markup appears twice, it moves to one place both use
  (test setup goes into a fixture or helper module).

## 2. Order inside a module

1. Imports.
2. Types and interfaces, right after the imports.
3. Constants (including one-line helpers such as `const describe = (code: string) => …`), classes, and statements
   that run when the module loads.
4. Exported functions and components.
5. Internal (not exported) functions and components.

## 3. Blank lines

- Statements and declarations that take one line each may follow each other without a blank line:

  ```ts
  export type Role = "admin" | "scheduler";
  export type PlaylistSource = "sheet" | "database";
  ```

- A statement or declaration that spans more than one line (a type, a function, a hook call, an `if` block, a
  multi-line `return`) has a blank line above and below it, unless it is the first or last statement of its block.
  Leading comments belong to the statement they describe; the blank line goes above the comment.
- A one-line `if` that leaves the block (`return`, `throw`, `continue`, `break`) is followed by a blank line:

  ```tsx
  if (!data) return <p className="loading">{T.loading}</p>;

  const pending = …;
  ```

- The imports end with a blank line, and so do the types. Imports themselves are not separated.

## 4. TypeScript

- Arrays are written `T[]` (and `readonly T[]`), never `Array<T>`.
- No nested ternaries. Use an early return, a small function, a lookup object or `if`/`else`.
- No deprecated symbols (for example React's `FormEvent`: use `SubmitEvent`, `ChangeEvent` or `SyntheticEvent`).

## 5. React components

- One component per file as a rule. A component with parts gets a folder named after it; its parts are files in that
  folder.
- A small part that is tightly coupled to one component and used nowhere else may stay in that component's file,
  below the exported component. Do not split for the sake of splitting.
- When a component's returned JSX grows past what reads at a glance (roughly a screen), its sections become named
  components.

## 6. Enforcement

| Rule                                   | Checked by                                                          |
| -------------------------------------- | ------------------------------------------------------------------- |
| Module order (§2), blank lines (§3)    | `scripts/standards.mjs`; `pnpm fix` fixes them                      |
| `T[]` arrays                           | Biome `style/useConsistentArrayType`, and `scripts/standards.mjs` for the object types Biome allows; `pnpm fix` fixes them |
| No nested ternaries                    | Biome `style/noNestedTernary`                                       |
| No deprecated symbols                  | `scripts/standards.mjs` (what the editor strikes through)           |
| Focused modules, components, no duplication | review                                                         |
