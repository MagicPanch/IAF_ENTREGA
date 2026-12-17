# Repository Guidelines

## Project Structure and Roadmap

This workspace is in the discovery phase for an AI-assisted personal finance wallet. The root-level [Hoja_de_Ruta.pdf](Hoja_de_Ruta.pdf) describes the phases, deliverables, and risks. Application source, tests, and assets have yet to be added.

Phase 1 covers custody architecture, regulatory review, and UX prototypes for translating signing requests into plain language. The MVP roadmap calls for modular smart accounts (ERC-4337 and ERC-7579), an AI orchestration layer using Model Context Protocol (MCP), and a mobile app. The roadmap lists React Native and Flutter as candidates.

## Build, Test, and Development Commands

There are currently no build, test, lint, or local run commands. Review the roadmap before starting implementation. When adding a runnable component, document how to install its dependencies, run it locally, and execute its checks.

## Coding Style and Naming

When the first component is added, document its indentation, naming conventions, and formatter or linter alongside its setup instructions. In design documents, use roadmap terms consistently, such as `UserOperation`, session keys, and signing review.

## Testing Guidelines

The workspace has no test framework, test naming convention, or coverage threshold yet. The MVP acceptance milestone is an end-to-end `UserOperation` on a testnet with sponsored gas. Later QA milestones include fuzzing, EVM bytecode analysis, and verification of accounting invariants. In designs that touch transaction execution, preserve the roadmap's requirement for deterministic on-chain limits on AI-initiated operations.

## Commits and Pull Requests

Git history and a pull request template are unavailable in this workspace. Use short, descriptive commit summaries. In a pull request, identify the roadmap milestone, describe the change and how it was verified, and include screenshots for changes to signing or confirmation screens.
