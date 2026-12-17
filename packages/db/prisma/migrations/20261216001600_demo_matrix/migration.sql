ALTER TABLE local_batches ADD COLUMN extended_demo boolean NOT NULL DEFAULT false,
 ADD CHECK(NOT extended_demo OR s3_demo);
