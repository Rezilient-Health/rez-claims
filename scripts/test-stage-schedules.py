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
    a.active["D2"] = "=2+2"
    a.save(paths[0])
    try:
        stage(paths)
    except ValueError as err:
        assert "formula" in str(err)
    else:
        raise AssertionError("Formula accepted")
