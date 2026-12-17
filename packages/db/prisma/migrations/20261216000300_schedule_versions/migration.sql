BEGIN;
CREATE TABLE fee_schedules (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 version TEXT UNIQUE NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PROPOSED','SIGNED','SUPERSEDED')),
 effective_from DATE NOT NULL,
 effective_through DATE NOT NULL CHECK(effective_through >= effective_from),
 signed_by TEXT,
 source_doc_ref TEXT NOT NULL,
 source_sha256 CHAR(64) NOT NULL CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
 import_hash CHAR(64) NOT NULL CHECK(import_hash ~ '^[0-9a-f]{64}$'),
 CHECK((status='PROPOSED')=(signed_by IS NULL))
);
CREATE TABLE fee_schedule_entries (
 schedule_id UUID NOT NULL REFERENCES fee_schedules(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 entry_id TEXT NOT NULL,
 setting TEXT NOT NULL CHECK(setting IN ('PROFESSIONAL','OUTPATIENT','INPATIENT')),
 code_system TEXT NOT NULL,
 code_start TEXT NOT NULL,
 code_end TEXT NOT NULL,
 modifiers TEXT[] NOT NULL,
 basis TEXT NOT NULL CHECK(basis IN ('PER_UNIT','FLAT','PER_DIEM','PERCENT_OF_CHARGES','DRG')),
 rate_cents INTEGER CHECK(rate_cents>=0),
 percent_bps INTEGER CHECK(percent_bps>=0),
 PRIMARY KEY(schedule_id,entry_id),
 CHECK(length(code_start)=length(code_end) AND code_start COLLATE "C" <= code_end COLLATE "C"),
 CHECK((basis='PERCENT_OF_CHARGES')=(percent_bps IS NOT NULL) AND (rate_cents IS NULL)=(percent_bps IS NOT NULL))
);
COMMIT;
