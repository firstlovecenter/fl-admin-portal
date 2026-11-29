# image-resize Lambda (`fl-synago-image-resize`)

Writes one screen-size display copy beside every photo in the `fl-admin-apps`
bucket. The original is never modified, so full resolution is never lost.

| | Key |
| --- | --- |
| Original | `uploads/<member>/<date>_<rand>_<name>.jpg` (or any `cloudinary/...` key) |
| Display copy | `display/uploads/<member>/<date>_<rand>_<name>.jpg.webp` |

- WebP, quality 80, at most 1600px on the long side, never enlarged.
- EXIF orientation is applied (`rotate()`); EXIF and GPS are stripped.
- Only `.jpg`, `.jpeg`, `.png`, `.webp` keys get a copy. PDFs and other files
  are skipped, and keys under `display/` are never processed (no loops).
- Stored with `Content-Type: image/webp` and
  `Cache-Control: public, max-age=31536000, immutable`.

The key rules are shared with `api/src/resolvers/utils/photo-urls.ts` and the
web helper. This folder is zipped on its own, so they are restated here; keep
them in step.

## Triggers

1. **S3 event** — `s3:ObjectCreated:*` on the `uploads/` prefix, defined in
   `fl-infrastructure` (`envs/prod`). Works for any client that uploads.
2. **Backfill** — `api/src/scripts/backfill-display-copies.js` invokes the
   function directly with the same S3 event shape for existing photos.

The handler processes records one at a time and throws if any record failed,
so S3 retries and the backfill both see failures.

## Runtime

- Node.js 22, **x86_64** (CI runs `npm install --production` on ubuntu x64,
  which installs sharp's linux-x64 binary).
- Suggested 2048 MB memory, 60 s timeout. IAM: `s3:GetObject` on the bucket,
  `s3:PutObject` on `display/*`, CloudWatch Logs.
- No secrets or environment variables are needed: the bucket comes from the
  event.

## Deployment

Deployed by `.github/workflows/deploy-background-functions.yml` like the other
background jobs: a push to `main` updates `fl-synago-image-resize`. The
function itself (config, role, S3 trigger) is created by Terraform in
`fl-infrastructure`, which must be applied first.

## Checking a change

`npm test` from `api/` runs `index.test.js` with sharp mocked, and
`display-copy.test.js` with the real sharp pipeline (orientation applied,
1600px cap, no enlargement, EXIF/GPS stripped). CI does not install
per-function dependencies, so `display-copy.test.js` skips there; to include
it locally:

```bash
cd api/src/functions/background/image-resize && npm install
cd ../../../.. && npx jest src/functions/background/image-resize
```
