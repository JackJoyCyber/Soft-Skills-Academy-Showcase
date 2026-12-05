# Character art

Put approved images in this folder. The app picks them up on the next deployment. You don't
need to change any code or edit a list.

## Adding or replacing an image (in the browser)

1. On GitHub, open this folder (`content/art/`) on a **branch**, not `main`, so the change
   gets its own Vercel preview first.
2. **Add file → Upload files**, drop in the image(s) with the exact names below, and commit.
3. Open the preview deployment. If a file has a wrong name or size, the deployment fails and its
   log says which file and why. Production is untouched.
4. When it looks right, merge to `main`.

To replace an image, upload a new file with the same name. To remove one, delete the file:
the placeholder comes back.

## File names

| Pattern | Example |
| --- | --- |
| `char-{id}-s{stage}-{expression}.png` | `char-avery-s1-thinking.png` |
| `cw-{id}-{pose}.png` | `cw-priya-office.png` |

- Character ids: `avery`, `theo`, `sam`, `elena`, `kai`
- Stages: `1` (New Hire), `2` (Developing), later `3` and `4`
- Expressions: `neutral`, `thinking`, `pleased` ("concerned" always uses neutral plus an effect)
- Coworker ids: `priya`, `marcus`, `dana`; poses: `conversation`, `office`

## Image rules

- PNG (WebP or JPEG also accepted), portrait, at least **1024 × 1536 px** (1536 × 2048 is ideal).
- Full body, head to toe, nothing cropped. No text, logos or watermarks.
- **Transparent background (best):** the app trims the empty space, lines the feet up on the
  shared baseline and scales every character the same way, so they sit together on the ring.
- **No transparency?** The image is shown whole on a soft rounded card instead of as a cut-out.

## What shows when an image is missing

- Missing expression: that stage's **neutral** image plus a small on-screen effect
  (thought dots, sparkle, or an amber "hmm" for concerned).
- Missing stage: the nearest **lower** stage.
- No image for a character yet: the polished SVG placeholder.
- Coworker office pose missing: the conversation pose, otherwise a neutral silhouette.

`npm run content` reports how many of the 26 launch images are present.
