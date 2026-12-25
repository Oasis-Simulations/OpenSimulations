# Contributing

Three kinds of help count most, and the first two need no code.

**1. Tell us what is wrong with a unit.** You have stood in front of a real one. Open it in the studio or with `pnpm gallery`, and write an issue: which unit, what is wrong, what it should be, and how you know (a public document with its page, a photograph that you took and may share, or your experience: say which). One line is enough.

**2. Send a one-line that comes in wrong.** Only one that you may share. Better: draw the same habit in a small invented file.

**3. Build something.** A unit, an importer, a sample, a fix.

## Set up

You need Node 22 or newer.

```sh
corepack enable
pnpm install
pnpm dev             # the studio, http://localhost:5173
pnpm gallery         # one unit at a time, http://localhost:5180
```

Before a pull request:

```sh
pnpm format
pnpm samples:check   # the samples fit the format
pnpm typecheck
pnpm test            # or only a part: pnpm test packages/import
pnpm build
```

GitHub runs the same checks on every pull request. After a change in `samples/build.ts`, run `pnpm samples`. pnpm stops when `node_modules` does not fit the `package.json` files any more. Then run `pnpm install`.

## How the code is arranged

The [table in the README](README.md#how-it-works) says what each package does. Three things hold everywhere:

- The plant in `core` is the truth. The panes show the state that it gives, and never work out one of their own.
- `core`, `layout` and every `spec.ts` are free of the browser and of three.js, and give the same result every time.
- A unit is a pair: a `spec.ts` with its size, its parts and its ports, and a `model.tsx` that draws them. [Equipment packs](docs/PACKS.md) explains both, and [`examples/custom-pack`](examples/custom-pack) is a small one to copy.

## Rules

- **Generic only.** No maker's name, logo or screen design on a unit. A maker may stand in a list of sources. Branded units belong in a pack of your own: [docs/PACKS.md](docs/PACKS.md).
- **Nothing private.** No drawing, name or tag list of a real site or customer.
- **Nothing copied that you may not share.** Read manuals, cite them, and leave them where they are. Textures and models need CC0 or a licence that goes with MIT.
- **Every size has a source or a reason.** Say `typical` when there is no single source.
- **[Live and dead](docs/SAFETY.md) has no exceptions.** Nothing here may say that something real is safe, isolated or without voltage, and a state that nobody knows is shown as not known.
- **A new dependency needs a reason** in the pull request, and an exact version.
- **Plain words**, for users and in comments. A comment says why.

## A pull request

1. The checks above pass, and a bug comes with a test that failed before.
2. For something that can be seen or clicked, open it, look at it, and add a picture. Passing tests do not prove that it looks right.
3. One subject for each pull request.

By contributing you agree that your work is under the licence of this repository, MIT.
