from pathlib import Path
from tempfile import TemporaryDirectory
import runpy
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
