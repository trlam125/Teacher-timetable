"""Device-only checks, loaded by instrumentation; excluded from the app APK."""
import base64
import copy
import json
from pathlib import Path
import threading
import time


def extended(runtime, directory):
    from app.offline import cpsat
    from app.scheduling.solver.cp_sat import load_cp_sat, solve_cp_sat
    from app.scheduling.solver.context import SearchBudget, cancellable_search
    from app.scheduling.solver.problem import build_problem
    from app.services.schedule_operations.blocks import add_generated_lessons
    from app.offline.bundle import export_project, canonical
    from app.offline.validation import project_database, integrity
    assert load_cp_sat() is cpsat, "Android must load the native C++ adapter"
    # A direct JNI solve proves native CP-SAT ran, independently of the GA fallback.
    m = cpsat.CpModel()
    x, y = m.NewIntVar(0,20,"x"), m.NewBoolVar("y")
    m.Add(2*x+y <= 19)
    m.AddBoolOr([y])
    m.Minimize(-x)
    s = cpsat.CpSolver()
    assert s.Solve(m) == cpsat.OPTIMAL
    assert s.Value(x)==9 and s.Value(y)==1
    from java import jclass
    results = {"ortools_version":str(jclass("vn.smarttkb.offline.NativeCpSat").version()),
               "native_sanity": "OPTIMAL, x=9, y=1", "schools": []}
    for filename, mode, count in (("school-900.smarttkb","full",900),
                                  ("school-doubles-288.smarttkb","rebuild",288)):
        bundle = json.loads((Path(directory)/filename).read_text())
        with project_database(bundle) as (db,project):
            started = time.monotonic()
            deadline = started+90
            problem = build_problem(db,project,mode,None,budget=SearchBudget(deadline))
            assert not isinstance(problem,dict), problem
            phases = []
            result = solve_cp_sat(problem,SearchBudget(deadline),search_phases=phases)
            assert result and result["unscheduled"]==0, (filename,phases,result and result["unscheduled"])
            add_generated_lessons(db,project,result["lessons"])
            db.flush()
            saved = export_project(db,project)
        assert integrity(saved)["valid"]
        assert len(saved["tables"]["lessons"])==count
        pins=lambda b:{(r["assignment_id"],r["slot"]) for r in b["tables"]["lessons"] if r["locked"]}
        assert pins(bundle)==pins(saved)
        results["schools"].append({"file":filename,"periods":count,"seconds":round(time.monotonic()-started,3),"phases":phases})
        key=runtime.import_bundles([{"bundle":saved}])["ids"][0]
        excel=runtime.export_file(key,"excel")
        audit=runtime.audit_file(excel["filename"],excel["base64"])
        assert audit["summary"]["recognized_lessons"]==count
        # Recalculate quotas and edited entities using the same parsers as the web.
        first=audit["viewer"]["cells"][0]
        limits={"class_subject":[],"assignments":[{"teacher":first["teacher_name"],"subject":first["subject_name"],"class_name":first["class_name"],"periods":999}]}
        checked=runtime.save_audit_limits(audit["token"],limits)
        assert checked["workload"]["summary"]["assignment_mismatches"]==1
        cells=copy.deepcopy(audit["viewer"]["cells"])
        cells[0]["teacher_name"]="GV sửa trên Android"
        edited=runtime.edit_audit(audit["token"],cells)
        assert edited["viewer"]["cells"][0]["teacher_name"]=="GV sửa trên Android"
    # Explicit native interruption, no model-result publication after cancellation.
    event=threading.Event();event.set()
    with cancellable_search(event):
        solver=cpsat.CpSolver()
        solver.parameters.max_time_in_seconds=60
        assert solver.Solve(m)==cpsat.UNKNOWN
    results["native_cancel"]="UNKNOWN after pre-cancelled native time limit"
    import random
    rng=random.Random(417)
    hard=cpsat.CpModel()
    variables=[hard.NewBoolVar("") for _ in range(650)]
    for i in range(len(variables)):
        for j in range(i):
            if rng.random()<0.06: hard.Add(variables[i]+variables[j]<=1)
    hard.Minimize(-sum(variables))
    import java
    from types import SimpleNamespace
    event=threading.Event()
    real_jclass=java.jclass
    native=real_jclass("vn.smarttkb.offline.NativeCpSat")
    timer=threading.Timer(0.25,event.set)
    timings=[]
    def live_solve(*args):
        timer.start()  # Start only after Python serialized the model, at the JNI boundary.
        started=time.monotonic()
        response=native.solve(*args)
        timings.append(time.monotonic()-started)
        return response
    proxy=SimpleNamespace(create=native.create,cancel=native.cancel,release=native.release,solve=live_solve)
    java.jclass=lambda name:proxy if name=="vn.smarttkb.offline.NativeCpSat" else real_jclass(name)
    try:
        started=time.monotonic()
        with cancellable_search(event):
            solver=cpsat.CpSolver();solver.parameters.max_time_in_seconds=30
            status=solver.Solve(hard)
        elapsed=time.monotonic()-started
        assert event.is_set() and timings and timings[0]<3 and status!=cpsat.OPTIMAL, (status,elapsed,timings)
        results["native_live_cancel_seconds"]=round(timings[0],3)
    finally:
        java.jclass=real_jclass
        timer.cancel()
        if timer.ident is not None: timer.join()
    return results


def seed(runtime, directory, proof_path, legacy=False):
    from app.offline.bundle import canonical
    bundle=json.loads((Path(directory)/"teaching-project.smarttkb").read_text())
    bundle["project"]["name"]="Kiểm thử giữ dữ liệu"
    key=runtime.import_bundles([{"bundle":bundle}])["ids"][0]
    runtime.manual(key,1,"place",assignment_id=1,slot=0)
    credentials={"challenge_id":"a"*43,"device_secret":"b"*43,"grant":"c"*43}
    runtime.stage_upload(key,2,credentials,"synthetic@example.invalid")
    if not legacy:
        excel=runtime.export_file(key,"excel")
        audit=runtime.audit_file(excel["filename"],excel["base64"])
        runtime.save_audit_limits(audit["token"],{"class_subject":[{"grade":"6","subject":"Toán","periods":2}],"assignments":[]})
    proof={"project":runtime.get(key),"history":runtime.history(key),"outbox":runtime.pending_uploads()}
    Path(proof_path).write_text(canonical(proof))
    return {"seeded":key,"legacy":legacy}


def verify(runtime, proof_path, quotas=False, cleanup=False):
    from app.offline.bundle import canonical
    proof=json.loads(Path(proof_path).read_text())
    key=proof["project"]["id"]
    assert canonical(runtime.get(key))==canonical(proof["project"]), "project/revision changed"
    assert canonical(runtime.history(key))==canonical(proof["history"]), "history changed"
    assert canonical(runtime.pending_uploads())==canonical(proof["outbox"]), "outbox changed"
    if quotas:
        audit=runtime.audit_result()
        assert audit and audit["limits"]["class_subject"][0]["periods"]==2, "draft or quotas lost"
    with runtime.connection() as db:
        assert db.execute("SELECT version FROM metadata").fetchone()[0]==2
    if cleanup:
        for item in proof["outbox"]:
            runtime.call("discard_upload",{"operation_id":item["id"]})
        runtime.trash(key,proof["project"]["revision"],"trash")
        runtime.trash(key,proof["project"]["revision"]+1,"delete")
        Path(proof_path).unlink()
    return {"preserved":True,"quotas":quotas}
