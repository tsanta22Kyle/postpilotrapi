# Deleted asset cleanup

Deletion retains an asset tombstone and schedules cleanup after the presigned
upload URL's expiry plus one minute. Each successful cleanup atomically writes
a new durable cleanup intent due 24 hours later. The queue recovery service
eventually enqueues pending intents, including when Redis was unavailable at
commit time. A separate in-process recovery scans up to 100 tombstones every
30 seconds, in cursor order, and creates a replacement intent due in one hour
when the current intent is missing or terminal. It does not reset an active
PENDING, RUNNING or CANCEL_REQUESTED job. Expired leases are handled by the
queue recovery service before tombstone recovery can replace terminal jobs.

Each daily pass makes at least five B2 version-list requests per tombstone, one
per possible object variant, plus additional pagination and version-deletion
requests. Every pass adds a durable job and may retain a completed BullMQ job.
Tombstones and job history have no automatic retention limit; storage and
provider request costs grow with deleted assets and elapsed time. Operators
must monitor queue lag, B2 errors, failed jobs, tombstone count and these costs.
Any later compaction policy must preserve the tombstone and one recoverable
cleanup intent, and must be reviewed against retention obligations.

This is eventual repeated cleanup, not a guaranteed erasure deadline. It
depends on the backend workers, PostgreSQL, Redis and B2 recovering, and on
operational monitoring. A PUT begun before a signed URL expires can finish
after an earlier cleanup pass; a subsequent pass removes that version. Existing
signed GET URLs may work until their expiry or object deletion. Do not claim
that deletion is instantaneous or that a hard compliance deadline is met.
