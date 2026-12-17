# Local receipt worker

With a validated local `DATABASE_URL` and the synthetic-only configuration, the worker inspects the local exchange every five seconds. Without a URL it stays idle. Set up the database and exchange using [local development](../../docs/LOCAL_DEVELOPMENT.md).

The worker records a receipt only after the archive adapter confirms the persisted bytes. It retries failed files on a later pass and emits opaque errors. No inbound bytes are deleted or parsed. Stop with SIGINT or SIGTERM to drain the active poll.

This implements local receipt intake only. The [phase plan](../../docs/PHASES.md) tracks S3, validation and queue processing.
