# Structural interchange checks

`tokenize` reads one fixed-width ISA interchange. `inspectEnvelope` checks group and transaction boundaries, control pairs, counts, usage and the version allowlist supplied by the caller. `compareDelivery` distinguishes repeat bytes from a changed submission with the same control. Inputs must already be archived and verified before any worker calls these functions.

The [ISA parsing reference, section 2.8](https://docs.oracle.com/cd/E19398-01/820-0267/820-0267.pdf#page=17) informs separator positioning. The test-only profile uses abstract structural examples. These checks cannot authorize acceptance, select a partner profile or generate a response. Licensed guides, approved fixtures and partner configuration remain outstanding.
