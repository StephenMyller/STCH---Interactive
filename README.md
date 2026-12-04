# Math Through a Logical Microscope

**An interactive exploration of the logical foundations of mathematics.**

[Read the interactive textbook](https://stephenmyller.github.io/STCH---Interactive/)

## Motivation

Mathematical textbooks routinely omit elementary inferential steps. While this is indispensable for mathematical practice, it can obscure the precise relationship between a mathematical result and the axioms from which it follows.

This project explores a different approach: what would a mathematics textbook look like if the logical structure underlying its proofs could be inspected interactively?

## The Proof Explorer

The textbook is built around a custom interactive Gentzen proof exploration system. Readers can move between ordinary mathematical exposition and explicit natural-deduction derivations, investigating the logical structure of a proof at different levels of detail.

Core features include:

- Interactive expansion of derived inference rules.
- Hierarchical exploration of formal proof trees.
- Tracking of deductive and axiomatic dependencies.
- Integration of mathematical exposition with formal derivations.
- A LaTeX-based authoring workflow supporting both conventional and interactive mathematical presentation.

## Mathematical framework

The mathematical development is based on von Neumann–Bernays–Gödel (NBG) set theory and Gentzen-style natural deduction, with particular attention to the relationship between primitive axioms, definitions, conservative language extensions, and derived inference rules.

## Technical architecture

The project combines LaTeX, Lwarp, MathJax, Python, JavaScript, and GitHub Actions. Mathematical content and formal derivations are authored in LaTeX, while an automated publishing pipeline generates the interactive web edition.

The mathematical content, formal framework, and conceptual design are my own. Software implementation is developed with AI assistance.

The Proof Explorer is designed to expose the structure of authored mathematical proofs rather than to serve as an automated theorem prover or proof checker.

## Project status

This is an ongoing independent research and educational project.

For technical architecture, publishing workflows, and maintenance documentation, see [DEVELOPMENT.md](DEVELOPMENT.md).
