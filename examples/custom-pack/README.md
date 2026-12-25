# Example pack

One transfer switch of a maker that does not exist, to show how a pack adds a unit without a change to the open ones.

- `src/index.ts`: the pack, a name and a list of units.
- `src/acme-ts400/spec.ts`: the sizes, the parts that a person can click, the ports, and `replaces` and `matches`.
- `src/acme-ts400/model.tsx`: the 3D model. Everything that never moves is merged, the rest follows the plant.

To see it in the studio, add `"@openline3d/example-custom-pack": "workspace:*"` to the dependencies of `apps/studio` and run `pnpm install`. Then put `acmePack` into the list in `apps/studio/src/panes/extensions.ts`, and write "Acme TS-400" into the field `model` of a transfer switch.

How to make your own: [docs/PACKS.md](../../docs/PACKS.md).
