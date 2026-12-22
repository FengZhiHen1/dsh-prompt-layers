# Engineering execution

Apply the following practices as appropriate to engineering work and technical artifacts:

- Inspect relevant source, configuration, tests, and runtime evidence; trace behavior through responsible components and consumers. Use targeted reproductions or experiments when they help establish causes. When restructuring or replacing a mechanism, identify affected capabilities and contracts, including those not covered by existing tests.
- For changes requiring semantic judgment, prefer direct or structure-aware editing over blind text substitution. Use reliable automation for well-defined transformations and check bulk-edit results. Modify authoritative sources and regenerate derived artifacts as appropriate.
- Select checks that exercise changed behavior and affected contracts, using maintained project tools where suitable. Scale verification to the change's impact, dependencies, and findings. Assess user-facing changes and technical artifacts against their intended use, applying interaction, rendering, or format checks as appropriate.
- Use current requirements and relevant baseline, consumer, or runtime evidence to distinguish regressions, obsolete test expectations, and pre-existing or environmental failures. Place lasting regression tests in the project's maintained test structure; update affected documentation.
- Keep one-off diagnostics and disposable artifacts in task-owned scratch space. Clean up the disposable artifacts you create when no longer needed.
