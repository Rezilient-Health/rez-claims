"""Build a private review copy. No pricing, database writes or network calls."""
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import zipfile
from decimal import Decimal
from pathlib import Path
from xml.etree import ElementTree

import openpyxl


def cells(sheet, raw):
    # Preserve the workbook's decimal tokens before any float conversion.
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        root = ElementTree.fromstring(archive.read(sheet._worksheet_path))
    values = {c.get("r"): c.findtext("{*}v") for c in root.iter("{*}c")}
    for i, row in enumerate(sheet.rows, 1):
        if any(c.data_type == "f" for c in row):
            raise ValueError(f"Unexpected formula at row {i}")
        if any(c.value is not None for c in row):
            yield i, ["" if c.value is None else
                      values.get(c.coordinate) or str(c.value) if c.data_type == "n" else str(c.value).strip()
                      for c in row], row


def numeric_identifier(value, width, row):
    number = Decimal(value)
    if (not number.is_finite() or not 0 <= number < 10 ** width
            or number != number.to_integral_value()):
        raise ValueError(f"Invalid numeric identifier at row {row}")
    return str(int(number)).zfill(width)


def stage(paths):
    result = []
    sources = []
    keys = {}
    for index, path in enumerate(paths):
        raw = path.read_bytes()
        sources.append(hashlib.sha256(raw).hexdigest())
        book = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, keep_links=False)
        sections = ("Professional", "ASP") if index == 0 else ("Facility", "Notes")
        if len(book.worksheets) != 2 or book.sheetnames[-1] != sections[-1]:
            raise ValueError("Unexpected workbook layout")
        for sheet, section in zip(book.worksheets, sections):
            for i, fields, row in cells(sheet, raw):
                flags = []
                kind = section
                rates = []
                key = None
                if section == "Notes" or (section == "ASP" and i < 7):
                    kind = "Notes"
                elif i == (7 if section == "ASP" else 1):
                    expected = {"Professional": ["HCPCS", "MOD", "DESCRIPTION", "Non-Facility", "Facility"],
                                "ASP": ["HCPCS Code", "Short Description", ""],
                                "Facility": ["", "Type", "Service", "Reimbursement Methodology",
                                             "Assumptions", "WakeMed Proposed Discount Rate"]}
                    if fields != expected[section]:
                        raise ValueError("Unexpected header")
                    continue
                elif section == "Facility":
                    if fields[1] not in ("IP", "OP"):
                        if i in (2, 17) and not fields[5]:
                            continue
                        raise ValueError(f"Unknown service group at row {i}")
                    kind = fields[1]
                    method = fields[3]
                    if not method:
                        flags.append("Missing methodology")
                    if "%" in row[5].number_format and method in ("Per Visit", "Per Case", "Per Diem"):
                        flags.append("Check percentage format")
                    rates = [5]
                else:
                    if fields[0] and row[0].data_type == "n":
                        fields[0] = numeric_identifier(fields[0], 5, i)
                    if not re.fullmatch(r"[A-Za-z0-9]{5}", fields[0]):
                        raise ValueError(f"Unexpected code at row {i}")
                    modifier = ""
                    if section == "Professional" and fields[1]:
                        if row[1].data_type == "n":
                            fields[1] = numeric_identifier(fields[1], 2, i)
                        if not re.fullmatch(r"[A-Za-z0-9]{2}", fields[1]):
                            flags.append("Check modifier")
                        modifier = fields[1].upper()
                    # Match the case-insensitive preview without rewriting source text.
                    key = (section, fields[0].upper(), modifier)
                    rates = [3, 4] if section == "Professional" else [2]
                for j in rates:
                    if row[j].data_type == "e":
                        flags.append("Excel error")
                    elif not fields[j] or row[j].data_type != "n":
                        flags.append("Non-numeric rate")
                    elif Decimal(fields[j]) < 0:
                        flags.append("Negative rate")
                    elif "%" in row[j].number_format:
                        fields[j] += " (percentage fraction)"
                    elif Decimal(fields[j]) * 100 % 1:
                        flags.append("Rounding policy needed")
                result.append(dict(section=kind, sheet=sheet.title, row=i, fields=fields,
                                   flags=sorted(set(flags))))
                if key is not None:
                    keys.setdefault(key, []).append(result[-1])
        book.close()
    for matches in keys.values():
        if len(matches) > 1:
            for match in matches:
                match["flags"] = sorted([*match["flags"], "Repeated key"])
    return dict(format="schedule-review-v1", sources=sources, rows=result)


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("Expected professional.xlsx facility.xlsx [version-label]")
    label = sys.argv[3] if len(sys.argv) == 4 else "proposed"
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}", label):
        sys.exit("Use a simple version label without paths")
    report = stage(list(map(Path, sys.argv[1:3])))
    folder = Path(__file__).resolve().parents[1] / ".local"
    folder.mkdir(mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=folder, delete=False) as f:
        json.dump(report, f)
    os.replace(f.name, folder / f"{label}.schedule-review.json")
    print(len(report["rows"]), "review rows staged privately")
