"""Build a private review copy. No pricing, database writes or network calls."""
from contextlib import closing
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
    # Read-only iteration trusts the declared dimension. Detect cells that
    # would otherwise disappear from a truncated or inconsistent worksheet.
    values = {}
    seen = set()
    for cell in root.iterfind("./{*}sheetData/{*}row/{*}c"):
        coord = cell.get("r")
        if not coord or coord in seen:
            raise ValueError("Missing or repeated cell coordinate")
        seen.add(coord)
        if cell.find("{*}f") is not None:
            raise ValueError(f"Unexpected formula at row {openpyxl.utils.coordinate_to_tuple(coord)[0]}")
        if cell.find("{*}v") is not None or cell.find("{*}is") is not None:
            values[coord] = cell.findtext("{*}v")
    for i, row in enumerate(sheet.rows, 1):
        if any(c.data_type == "f" for c in row):
            raise ValueError(f"Unexpected formula at row {i}")
        raw_values = [values.pop(c.coordinate, None) if hasattr(c, "coordinate") else None for c in row]
        if any(c.value is not None for c in row):
            fields = []
            for cell, token in zip(row, raw_values):
                if cell.value is None:
                    fields.append("")
                elif cell.data_type == "n":
                    if token is None or not Decimal(token).is_finite():
                        raise ValueError(f"Invalid numeric field at row {i}")
                    fields.append(token)
                else:
                    fields.append(str(cell.value).strip())
            yield i, fields, row
    if values:
        missing = openpyxl.utils.coordinate_to_tuple(next(iter(values)))[0]
        raise ValueError(f"Worksheet dimension omits data at row {missing}")


def fractional_cent(value):
    # Decimal arithmetic can round a long token before the cent comparison.
    _, digits, exponent = Decimal(value).as_tuple()
    return exponent < -2 and any(digits[exponent + 2:])


def numeric_identifier(value, width, row):
    number = Decimal(value)
    if (not number.is_finite() or not 0 <= number < 10 ** width
            or number != number.to_integral_value()):
        raise ValueError(f"Invalid numeric identifier at row {row}")
    return str(int(number)).zfill(width)


def stage(paths):
    if len(paths) != 2:
        raise ValueError("Expected professional and facility workbooks")
    expected = {"Professional": ["HCPCS", "MOD", "DESCRIPTION", "Non-Facility", "Facility"],
                "ASP": ["HCPCS Code", "Short Description", ""],
                "Facility": ["", "Type", "Service", "Reimbursement Methodology",
                             "Assumptions", "WakeMed Proposed Discount Rate"]}
    result = []
    sources = []
    keys = {}
    for index, path in enumerate(paths):
        raw = path.read_bytes()
        sources.append(hashlib.sha256(raw).hexdigest())
        with closing(openpyxl.load_workbook(io.BytesIO(raw), read_only=True, keep_links=False)) as book:
            sections = ("Professional", "ASP") if index == 0 else ("Facility", "Notes")
            if len(book.sheetnames) != 2 or len(book.worksheets) != 2 or book.sheetnames[-1] != sections[-1]:
                raise ValueError("Unexpected workbook layout")
            for sheet, section in zip(book.worksheets, sections):
                header_seen = section == "Notes"
                has_terms = False
                for i, fields, row in cells(sheet, raw):
                    if len(fields) > 6:
                        raise ValueError(f"Unexpected columns in {section} at row {i}")
                    flags = []
                    kind = section
                    rates = []
                    key = None
                    if section == "Notes" or (section == "ASP" and i < 7):
                        kind = "Notes"
                    elif i == (7 if section == "ASP" else 1):
                        if fields != expected[section]:
                            raise ValueError(f"Unexpected {section} header at row {i}")
                        header_seen = True
                        continue
                    elif not header_seen:
                        raise ValueError(f"Missing {section} header before row {i}")
                    elif len(fields) != len(expected[section]):
                        raise ValueError(f"Unexpected columns in {section} at row {i}")
                    elif section == "Facility":
                        if fields[1] not in ("IP", "OP"):
                            if i in (2, 17) and fields[1] and not any(fields[:1] + fields[2:]):
                                continue
                            raise ValueError(f"Unknown service group at row {i}")
                        kind = fields[1]
                        if fields[2]:
                            key = (kind, fields[2].upper())
                        else:
                            flags.append("Missing facility service")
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
                    if rates:
                        has_terms = True
                    if len(result) >= 30000:
                        raise ValueError(f"Review exceeds 30000 rows in {section} at row {i}")
                    for j in rates:
                        if row[j].data_type == "e":
                            flags.append("Excel error")
                        elif not fields[j] or row[j].data_type != "n":
                            flags.append("Non-numeric rate")
                        elif Decimal(fields[j]) < 0:
                            flags.append("Negative rate")
                        elif "%" in row[j].number_format:
                            fields[j] += " (percentage fraction)"
                        elif fractional_cent(fields[j]):
                            flags.append("Rounding policy needed")
                    result.append(dict(section=kind, sheet=sheet.title, row=i, fields=fields,
                                       flags=sorted(set(flags))))
                    if key is not None:
                        keys.setdefault(key, []).append(result[-1])
                if not header_seen:
                    raise ValueError(f"Missing {section} header")
                if section != "Notes" and not has_terms:
                    raise ValueError(f"Missing {section} rate rows")
    for matches in keys.values():
        if len(matches) > 1:
            for match in matches:
                match["flags"] = sorted([*match["flags"], "Repeated key"])
    return dict(format="schedule-review-v1", sources=sources, rows=result)


def save_review(report, folder, label):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}", label):
        raise ValueError("Use a simple version label without paths")
    folder.mkdir(mode=0o700, exist_ok=True)
    target = folder / f"{label}.schedule-review.json"
    # Publish finished bytes atomically. Two simultaneous imports must never
    # overwrite each other or expose a partially written review.
    with tempfile.NamedTemporaryFile(mode="w", dir=folder) as f:
        json.dump(report, f)
        f.flush()
        try:
            os.link(f.name, target)
        except FileExistsError:
            if target.is_symlink() or not target.is_file() or target.read_bytes() != Path(f.name).read_bytes():
                raise ValueError("Review label already used. Choose a new version label.") from None
            return False
    return True


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("Expected professional.xlsx facility.xlsx [version-label]")
    label = sys.argv[3] if len(sys.argv) == 4 else "proposed"
    try:
        report = stage(list(map(Path, sys.argv[1:3])))
        created = save_review(report, Path(__file__).resolve().parents[1] / ".local", label)
    except ValueError as error:
        sys.exit(str(error))
    print(len(report["rows"]), "review rows staged privately" if created else "review rows already staged")
