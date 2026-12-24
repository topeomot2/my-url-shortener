# my-url-shortener

Built by an AI software factory ([tx-factory](https://github.com/topeomot2/tx-factory)).
Features start as spec issues; agents write the specs, tests and code, and
the checks make sure they followed the process.

## Start a feature

1. Open a new issue with the **Spec** template, from GitHub, the `gh` CLI
   or any coding agent (`specs/_templates/` shows the shape).
2. Fix anything the Spec lint comment points out.
3. Add the `approved` label. The factory picks it up within 5 minutes and
   opens a pull request for you to merge.

A new app comes first: add it on a `spec/<topic>` branch, because its
config files are locked for the factory.

See `AGENTS.md` for how the repo works and `docs/rules/automation.md` for
what runs on its own and how to stop it.

Repository: https://github.com/topeomot2/my-url-shortener
