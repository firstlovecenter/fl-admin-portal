# Bacenta Data Scripts

This directory contains utility scripts for working with bacenta data in the First Love Admin Portal.

## Bacenta Aggregation Script

The `run-bacenta-aggregation.js` script allows you to run the bacenta aggregation process from the command line. This is useful for:

- Testing aggregation logic without deploying to production
- Running manual aggregations for specific time periods
- Fixing data issues by re-running aggregations
- Debugging aggregation queries

### Usage

```bash
# Make the script executable (first time only)
chmod +x run-bacenta-aggregation.js

# Run all aggregations for the current week
node run-bacenta-aggregation.js

# Show help information
node run-bacenta-aggregation.js --help

# Run only specific aggregation levels
node run-bacenta-aggregation.js --governorship --council

# Run aggregation for a specific week and year
node run-bacenta-aggregation.js --all --week 42 --year 2023

# Zero out null bussing records only
node run-bacenta-aggregation.js --zero-nulls
```

### Available Options

- `--help`, `-h`: Show help information
- `--all`: Run all aggregations (default if no specific aggregation is selected)
- `--governorship`: Run only governorship aggregation
- `--council`: Run only council aggregation
- `--stream`: Run only stream aggregation
- `--campus`: Run only campus aggregation
- `--oversight`: Run only oversight aggregation
- `--denomination`: Run only denomination aggregation
- `--zero-nulls`: Zero out null bussing records
- `--week <number>`: Specify week (defaults to current week)
- `--year <number>`: Specify year (defaults to current year)

### Environment Setup

The script uses the same environment variables as the main application. Make sure your `.env` file is properly configured with:

```
NEO4J_URI=bolt://your-neo4j-host:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your-password
```

## Photo display-copy backfill

`backfill-display-copies.js` makes the screen-size WebP display copy
(`display/<key>.webp`, 1600px, q80) for photos already in `fl-admin-apps`,
by invoking the `fl-synago-image-resize` Lambda. New uploads get theirs from
the S3 trigger; this covers everything uploaded before it.

- **Dry run by default**: lists the bucket and prints counts and an estimated
  cost. Nothing is invoked without `--execute`.
- **Idempotent**: keys that already have a display copy are skipped, so a
  stopped run is resumed by running it again.
- **No local egress**: the Lambda reads originals inside AWS; nothing is
  downloaded to your machine. Originals are never modified.
- **Throttled**: `--concurrency` invokes at a time (default 4), `--batch`
  keys per invoke (default 5), optional `--pause-ms` between invokes.

```bash
# Dry run (read-only)
node api/src/scripts/backfill-display-copies.js

# Small real run first, then the rest
node api/src/scripts/backfill-display-copies.js --execute --limit 50
node api/src/scripts/backfill-display-copies.js --execute --concurrency 8
```

Run it only after the Terraform apply and the Lambda code deploy. Uses the
default AWS credential chain; needs `s3:ListBucket` on the bucket and
`lambda:InvokeFunction` on the function. Other flags: `--bucket`, `--prefix`
(repeatable; default `uploads/` and `cloudinary/`), `--function-name`,
`--region`.

## Troubleshooting

If you encounter errors when running the script:

1. Check that Neo4j is running and accessible
2. Verify your environment variables are correctly set
3. Ensure you have the necessary permissions to access the database
4. Check for any syntax errors in the aggregation queries
