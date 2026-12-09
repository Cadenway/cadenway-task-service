# Language

Everything written in this repository is in **English**: source code, identifiers, comments and
docblocks, documentation, agent prompts, rules, skills, hook messages, test titles, commit messages,
branch names, pull request titles and descriptions.

Error messages returned to the applications carry a stable machine `code` and an English human
text (`title`). Text the service writes itself into data (CSV headers and labels, copy suffixes,
first list and onboarding names) is English by default; its French translation lives only in the
language-selected catalog `src/infrastructure/localization/french-catalog.ts`, chosen by the
`language` of the request. Do not add French user-facing copy anywhere else; tests compare French
outputs with that catalog.

No emojis. The conversation with the user follows the user's language.
