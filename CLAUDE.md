## Checks

Before finishing any change, run `npx vitest run --coverage` and keep every test passing with 100% coverage of `src/`. Keep functions small and simple, write no comments or docstrings, and keep the dependency direction set in `.dependency-cruiser.cjs` (`npx depcruise src`). Fix the code, never the checks.

Documentation lives where this repo already keeps it; update those places and add no new documentation files.
