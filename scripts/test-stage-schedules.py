from pathlib import Path
from tempfile import TemporaryDirectory
import runpy
from io import BytesIO
from zipfile import ZipFile
from openpyxl import Workbook

stage = runpy.run_path(str(Path(__file__).with_name("stage-schedules.py")))["stage"]
with TemporaryDirectory() as directory:
    paths = [Path(directory) / name for name in ("a.xlsx", "b.xlsx")]
    a = Workbook()
    a.active.append(["HCPCS", "MOD", "DESCRIPTION", "Non-Facility", "Facility"])
    a.active.append([123, 26, "Synthetic", 1.234, 2])
    asp = a.create_sheet("ASP")
    asp.append(["Note"])
    asp["A7"], asp["B7"], asp["C7"] = "HCPCS Code", "Short Description", " "
    asp.append(["X0001", "Example", "#VALUE!"])
    a.save(paths[0])
    b = Workbook()
    b.active.append([None, "Type", "Service", "Reimbursement Methodology", "Assumptions",
                     "WakeMed Proposed Discount Rate"])
    b.active.append([None, "OP", "Synthetic", "Per Visit", None, 0.1])
    b.active["F2"].number_format = "0%"
    b.create_sheet("Notes").append(["Example"])
    b.save(paths[1])
    rows = stage(paths)["rows"]
    assert rows[0]["fields"][:2] == ["00123", "26"]
    assert rows[0]["fields"][3] == "1.234"
    assert rows[2]["flags"] == ["Excel error"]
    assert rows[3]["flags"] == ["Check percentage format"]
    assert rows[4]["section"] == "Notes"
    def rejects(reason):
        try:
            stage(paths)
        except ValueError as error:
            assert reason in str(error), str(error)
        else:
            raise AssertionError(f"Expected {reason}")

    for book, sheet, number, section, path in [
        (a, a.active, 1, "Professional", paths[0]),
        (a, asp, 7, "ASP", paths[0]),
        (b, b.active, 1, "Facility", paths[1]),
    ]:
        saved = path.read_bytes()
        original = [c.value for c in sheet[number]]
        for cell in sheet[number]:
            cell.value = None
        book.save(path)
        rejects(f"Missing {section} header")
        for cell, value in zip(sheet[number], original):
            cell.value = value
        path.write_bytes(saved)

    # Modify the actual XML so a float round trip cannot erase the test case.
    saved = paths[0].read_bytes()
    for before, after, reason in [
        (b'A1:E2', b'A1:E1', 'dimension omits data at row 2'),
        (b'>123<', b'>123.000000000000000001<', 'Invalid numeric identifier'),
        (b'>1.234<', b'>123456789.2300000000000000000001<', None),
    ]:
        with ZipFile(BytesIO(saved)) as source, ZipFile(paths[0], 'w') as target:
            for name in source.namelist():
                data = source.read(name)
                if name == 'xl/worksheets/sheet1.xml':
                    assert before in data
                    data = data.replace(before, after)
                target.writestr(name, data)
        if reason:
            rejects(reason)
        else:
            first = stage(paths)["rows"][0]
            assert first["fields"][3] == "123456789.2300000000000000000001"
            assert first["flags"] == ["Rounding policy needed"]
    paths[0].write_bytes(saved)

    b.active.append([None, "OP", " synthetic ", "Per Case", None, 2])
    b.active.append([None, "IP", "Synthetic", "Per Case", None, 2])
    b.active.append([None, "OP", None, "Per Case", None, 2])
    b.save(paths[1])
    facility = stage(paths)["rows"][3:7]
    assert facility[0]["flags"] == ["Check percentage format", "Repeated key"]
    assert facility[1]["flags"] == ["Repeated key"]
    assert facility[2]["flags"] == []
    assert facility[3]["flags"] == ["Missing facility service"]
    # A fractional identifier must never be truncated into a valid match.
    for sheet, coord, value in [
        (a.active, "A2", 123.9), (a.active, "B2", 26.9),
        (a.active, "A2", -1), (a.active, "B2", 100),
        (a.active, "A2", 100000), (a.active, "A2", "１２３４５"),
        (asp, "A8", 123.75),
    ]:
        previous = sheet[coord].value
        sheet[coord] = value
        a.save(paths[0])
        try:
            stage(paths)
        except ValueError as err:
            assert f"row {sheet[coord].row}" in str(err)
        else:
            raise AssertionError(f"Invalid identifier accepted at {coord}")
        sheet[coord] = previous
    a.active.append(["a0123", "tc", "Synthetic", 1, 2])
    a.active.append(["A0123", "TC", "Synthetic", 1, 2])
    a.active.append([5, 1, "Example", -1, 2])
    a.active.append(["A9999", "XYZ", "Example", 1, 2])
    a.save(paths[0])
    rows = stage(paths)["rows"]
    assert rows[1]["flags"] == rows[2]["flags"] == ["Repeated key"]
    assert rows[1]["fields"][:2] == ["a0123", "tc"]
    assert rows[3]["fields"][:2] == ["00005", "01"]
    assert rows[3]["flags"] == ["Negative rate"]
    assert rows[4]["flags"] == ["Check modifier"]
    a.active["D2"] = "=2+2"
    a.save(paths[0])
    try:
        stage(paths)
    except ValueError as err:
        assert "formula" in str(err)
    else:
        raise AssertionError("Formula accepted")
