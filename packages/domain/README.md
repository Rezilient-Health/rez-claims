# Domain

The inbound receipt poller owns file stability, SHA-256 verification and receipt ordering. Its storage and persistence ports keep filesystem and PostgreSQL details outside the domain.

After two consecutive equal-size observations or more than sixty seconds of age, the poller reads the candidate and checks the byte count against the listing. A verified archive must exist before recording. Unchanged size and modification time suppress repeat work within one process. Use distinct opaque source keys for new files. Replays after a restart rely on durable receipt uniqueness.

See the [phase plan](../../docs/PHASES.md) for downstream claim handling.
