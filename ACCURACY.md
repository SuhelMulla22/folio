# Offline extraction benchmark

150 attempted, 150 processed, 0 failed. Full records 144/150 (96.00%). Top-level fields 1944/1950 (99.69%).

Field | Exact matches
---|---:
supplier | 150/150 (100.00%)
gstin | 144/150 (96.00%)
buyer | 150/150 (100.00%)
number | 150/150 (100.00%)
date | 150/150 (100.00%)
pos | 150/150 (100.00%)
taxable | 150/150 (100.00%)
cgst | 150/150 (100.00%)
sgst | 150/150 (100.00%)
igst | 150/150 (100.00%)
round | 150/150 (100.00%)
total | 150/150 (100.00%)
lines | 150/150 (100.00%)

Layout | Full records | Supplier GSTIN | All fields
---|---:|---:|---:
standard | 95/95 (100.00%) | 95/95 (100.00%) | 1235/1235 (100.00%)
bill | 37/37 (100.00%) | 37/37 (100.00%) | 481/481 (100.00%)
photo | 9/15 (60.00%) | 9/15 (60.00%) | 189/195 (96.92%)
scan | 3/3 (100.00%) | 3/3 (100.00%) | 39/39 (100.00%)
digital | 132/132 (100.00%) | 132/132 (100.00%) | 1716/1716 (100.00%)

Intended rules detected 31/31 (100.00%). Additional documents routed to review without a planted issue — 6.

Run npm run benchmark after npm ci. The offline run reads the packaged bytes with PDF.js or English Tesseract and the labelled parser, with model calls disabled. Digital combines standard and bill. Photo is a tilted JPEG, scan is a raster-only PDF. Each of 13 fields has equal weight. The entire ordered line array counts as one field. Failed documents score zero. All comparisons are exact before edits, including intentional mistakes.

The client and year determine scope. Duplicate checks use previously extracted identities. Planted labels enter scoring only after validation. See data/benchmark.json for the mismatched keys and data/manifest.json for truth, extracted fields, validation messages and file digests.

Inspect O and 0 in the original whenever a GSTIN fails. Folio never substitutes a character to force a checksum match. Generated labels, synthetic lighting and a small supplier vocabulary limit generalization. Recreating images can change font rasterization. Model-enabled extraction needs a separate evaluation.
