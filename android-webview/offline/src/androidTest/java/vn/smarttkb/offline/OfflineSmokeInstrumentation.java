package vn.smarttkb.offline;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.File;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import android.util.Base64;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Small device smoke test without adding a second UI-testing framework. */
public class OfflineSmokeInstrumentation extends Instrumentation {
    private String mode = "suite";
    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        if (arguments != null) mode = arguments.getString("mode", "suite");
        start();
    }

    private PyObject deviceChecks(File scratch) throws Exception {
        scratch.mkdirs();
        for (String name : new String[]{"device_checks.py", "teaching-project.smarttkb", "school-900.smarttkb", "school-doubles-288.smarttkb"}) {
            try (InputStream input = getContext().getAssets().open(name);
                 java.io.FileOutputStream output = new java.io.FileOutputStream(new File(scratch, name))) {
                byte[] buffer = new byte[8192]; int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            }
        }
        return Python.getInstance().getModule("runpy").callAttr("run_path", new File(scratch,"device_checks.py").getAbsolutePath());
    }

    private Object invoke(PyObject runtime, String operation, JSONObject payload) throws Exception {
        PyObject json = Python.getInstance().getModule("json");
        PyObject arguments = json.callAttr("loads", payload.toString());
        PyObject result = runtime.callAttr("call", operation, arguments);
        return new JSONTokener(json.callAttr("dumps", result).toString()).nextValue();
    }

    private WebView findWebView(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView found = findWebView(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private String evaluate(Activity activity, String script) throws Exception {
        AtomicReference<String> value = new AtomicReference<>("");
        CountDownLatch complete = new CountDownLatch(1);
        runOnMainSync(() -> {
            WebView view = findWebView(activity.findViewById(android.R.id.content));
            if (view == null) { complete.countDown(); return; }
            view.evaluateJavascript(script, text -> {
                try { value.set(String.valueOf(new JSONTokener(text).nextValue())); }
                catch (Exception ignored) { value.set(text); }
                complete.countDown();
            });
        });
        if (!complete.await(5, TimeUnit.SECONDS)) throw new AssertionError("WebView callback timed out");
        return value.get();
    }

    private void waitUi(Activity activity, String predicate) throws Exception {
        long until = SystemClock.elapsedRealtime()+15000;
        while (SystemClock.elapsedRealtime()<until) {
            if (evaluate(activity, "Boolean("+predicate+")").equals("true")) return;
            SystemClock.sleep(50);
        }
        throw new AssertionError("UI timeout: "+predicate+" / "+evaluate(activity,"document.querySelector('#notice').textContent"));
    }

    private String backgroundCheck(Activity activity, PyObject main, File scratch) throws Exception {
        ByteArrayOutputStream inputBytes = new ByteArrayOutputStream();
        try (InputStream input = getContext().getAssets().open("school-900.smarttkb")) {
            byte[] buffer = new byte[8192]; int count;
            while ((count=input.read(buffer))!=-1) inputBytes.write(buffer,0,count);
        }
        JSONObject imported = (JSONObject) invoke(main,"restore_file",new JSONObject()
                .put("base64",Base64.encodeToString(inputBytes.toByteArray(),Base64.NO_WRAP)));
        String id=imported.getJSONArray("ids").getString(0);
        JSONObject before=(JSONObject) invoke(main,"get",new JSONObject().put("id",id));
        evaluate(activity,"document.querySelector('#back').click()");
        waitUi(activity,"document.querySelector('[data-action=open][data-id=\""+id+"\"]')");
        evaluate(activity,"document.querySelector('[data-action=open][data-id=\""+id+"\"]').click()");
        waitUi(activity,"document.querySelector('[data-action=solve]')");
        evaluate(activity,"document.querySelector('[data-action=solve]').click()");
        evaluate(activity,"document.querySelector('#solver-form [name=mode]').value='full';document.querySelector('#solver-form').requestSubmit()");
        waitUi(activity,"localStorage.getItem('solverJob')");
        String job=evaluate(activity,"localStorage.getItem('solverJob')");
        android.app.ActivityManager manager=(android.app.ActivityManager)getTargetContext().getSystemService(Activity.ACTIVITY_SERVICE);
        long until=SystemClock.elapsedRealtime()+5000;
        boolean foreground=false;
        while (SystemClock.elapsedRealtime()<until) {
            for (android.app.ActivityManager.RunningServiceInfo service:manager.getRunningServices(20)) {
                if (service.service.getClassName().equals(SolverService.class.getName())&&service.foreground) foreground=true;
            }
            if(foreground)break;
            SystemClock.sleep(30);
        }
        if(!foreground)throw new AssertionError("Solver did not start its foreground service");
        runOnMainSync(()->activity.moveTaskToBack(true));
        until=SystemClock.elapsedRealtime()+50000;
        JSONObject status;
        do {
            status=(JSONObject)invoke(main,"solver_status",new JSONObject().put("job_id",job));
            if(!status.getString("status").equals("running"))break;
            SystemClock.sleep(100);
        }while(SystemClock.elapsedRealtime()<until);
        if(!status.getString("status").equals("ready"))throw new AssertionError("Background solve: "+status);
        JSONObject unchanged=(JSONObject)invoke(main,"get",new JSONObject().put("id",id));
        if(!before.toString().equals(unchanged.toString()))throw new AssertionError("Background solver wrote before Apply");
        runOnMainSync(()->activity.startActivity(new Intent(activity,OfflineActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)));
        waitUi(activity,"document.querySelector('[data-action=apply-solver]')");
        evaluate(activity,"document.querySelector('[data-action=apply-solver]').click()");
        waitUi(activity,"!document.querySelector('#dialog').open");
        JSONObject saved=(JSONObject)invoke(main,"get",new JSONObject().put("id",id));
        if(saved.getJSONObject("bundle").getJSONObject("tables").getJSONArray("lessons").length()!=900)
            throw new AssertionError("Background result lost periods");
        int revision=saved.getInt("revision");
        invoke(main,"trash",new JSONObject().put("id",id).put("revision",revision).put("action","trash"));
        invoke(main,"trash",new JSONObject().put("id",id).put("revision",revision+1).put("action","delete"));
        return "foreground service, background calculation, explicit Apply and 900 periods";
    }

    @Override public void onStart() {
        Bundle results = new Bundle();
        File scratch = new File(getTargetContext().getCacheDir(), "offline-smoke-" + UUID.randomUUID());
        try {
            Activity activity = startActivitySync(new Intent(getTargetContext(), OfflineActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            long deadline = SystemClock.elapsedRealtime() + 60000;
            String heading = "";
            while (SystemClock.elapsedRealtime() < deadline) {
                AtomicReference<String> value = new AtomicReference<>("");
                CountDownLatch complete = new CountDownLatch(1);
                runOnMainSync(() -> {
                    WebView view = findWebView(activity.findViewById(android.R.id.content));
                    if (view == null) { complete.countDown(); return; }
                    view.evaluateJavascript("document.querySelector('h1') ? document.querySelector('h1').textContent : ''",
                            text -> {
                                try { value.set(String.valueOf(new JSONTokener(text).nextValue())); }
                                catch (Exception ignored) { value.set(text); }
                                complete.countDown();
                            });
                });
                complete.await(3, TimeUnit.SECONDS);
                heading = value.get();
                if (heading.contains("Bộ thời khóa biểu")) break;
                SystemClock.sleep(200);
            }
            if (!heading.contains("Bộ thời khóa biểu")) throw new AssertionError("Offline UI did not load: " + heading);
            PyObject module = Python.getInstance().getModule("app.offline.runtime");
            PyObject checks = deviceChecks(scratch);
            String proofPath = new File(getTargetContext().getFilesDir(), "verification-proof.json").getAbsolutePath();
            if (!mode.equals("suite")) {
                PyObject main = module.get("_runtime");
                if(mode.equals("background")) {
                    results.putString("stream","PASS background: "+backgroundCheck(activity,main,scratch)+"\n");
                    finish(Activity.RESULT_OK,results);return;
                }
                PyObject result;
                if (mode.equals("seed-v1") || mode.equals("seed-lifecycle"))
                    result = checks.callAttr("__getitem__", "seed").call(main, scratch.getAbsolutePath(), proofPath, mode.equals("seed-v1"));
                else result = checks.callAttr("__getitem__", "verify").call(main, proofPath, mode.equals("verify-lifecycle"), mode.equals("verify-upgrade"));
                results.putString("stream", "PASS " + mode + ": " + result + "\n");
                finish(Activity.RESULT_OK, results); return;
            }
            String uiName = "Offline UI " + UUID.randomUUID().toString().substring(0, 8);
            evaluate(activity, "document.querySelector('[data-action=\"new\"]').click()");
            evaluate(activity, "document.querySelector('#new-form [name=name]').value=" + JSONObject.quote(uiName)
                    + ";document.querySelector('#new-form [name=school_name]').value='Truong thu';"
                    + "document.querySelector('#new-form').requestSubmit()");
            deadline = SystemClock.elapsedRealtime() + 15000;
            while (SystemClock.elapsedRealtime() < deadline) {
                if (evaluate(activity, "document.querySelector('h1').textContent").equals(uiName)) break;
                SystemClock.sleep(100);
            }
            if (!evaluate(activity, "document.querySelector('h1').textContent").equals(uiName))
                throw new AssertionError("Create-project UI form did not finish");
            PyObject mainRuntime = module.get("_runtime");
            JSONArray uiProjects = (JSONArray) invoke(mainRuntime, "list", new JSONObject());
            JSONObject uiProject = null;
            for (int index = 0; index < uiProjects.length(); index++) {
                if (uiProjects.getJSONObject(index).getString("name").equals(uiName)) uiProject = uiProjects.getJSONObject(index);
            }
            if (uiProject == null) throw new AssertionError("UI-created project was not persisted");
            String uiId = uiProject.getString("id");
            int uiRevision = uiProject.getInt("revision");
            invoke(mainRuntime, "trash", new JSONObject().put("id", uiId).put("revision", uiRevision).put("action", "trash"));
            invoke(mainRuntime, "trash", new JSONObject().put("id", uiId).put("revision", uiRevision + 1).put("action", "delete"));
            evaluate(activity, "document.querySelector('#back').click()");
            PyObject runtime = module.get("Runtime").call(scratch.getAbsolutePath());
            JSONObject created = (JSONObject) invoke(runtime, "new", new JSONObject()
                    .put("name", "Smoke test").put("school_name", "Trường thử"));
            String id = created.getJSONArray("ids").getString(0);
            JSONObject project = (JSONObject) invoke(runtime, "get", new JSONObject().put("id", id));
            project.getJSONObject("bundle").getJSONObject("project").put("name", "Đã sửa offline");
            JSONObject preview = (JSONObject) invoke(runtime, "preview", new JSONObject().put("id", id)
                    .put("revision", project.getInt("revision")).put("bundle", project.getJSONObject("bundle")));
            invoke(runtime, "apply_preview", new JSONObject().put("token", preview.getString("token")));
            JSONObject backup = (JSONObject) invoke(runtime, "export", new JSONObject().put("id", id).put("kind", "backup"));
            invoke(runtime, "restore_file", new JSONObject().put("base64", backup.getString("base64")));
            JSONArray projects = (JSONArray) invoke(runtime, "list", new JSONObject());
            if (projects.length() != 2) throw new AssertionError("Backup roundtrip did not preserve projects");
            JSONObject check = (JSONObject) invoke(runtime, "integrity", new JSONObject().put("id", id));
            if (!check.getBoolean("valid")) throw new AssertionError("Local rules failed: " + check);
            ByteArrayOutputStream fixture = new ByteArrayOutputStream();
            try (InputStream input = getContext().getAssets().open("teaching-project.smarttkb")) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1) fixture.write(buffer, 0, count);
            }
            JSONObject imported = (JSONObject) invoke(runtime, "restore_file", new JSONObject()
                    .put("base64", Base64.encodeToString(fixture.toByteArray(), Base64.NO_WRAP)));
            String teachingId = imported.getJSONArray("ids").getString(0);
            JSONObject started = (JSONObject) invoke(runtime, "start_solver", new JSONObject().put("id", teachingId)
                    .put("revision", 1).put("mode", "full").put("seconds", 3));
            String jobId = started.getString("job_id");
            deadline = SystemClock.elapsedRealtime() + 15000;
            JSONObject status;
            do {
                status = (JSONObject) invoke(runtime, "solver_status", new JSONObject().put("job_id", jobId));
                if (!status.getString("status").equals("running")) break;
                SystemClock.sleep(50);
            } while (SystemClock.elapsedRealtime() < deadline);
            if (!status.getString("status").equals("ready") || status.getJSONObject("result").getInt("unscheduled") != 0)
                throw new AssertionError("On-device scheduler failed: " + status);
            if (!status.getString("engine").equals("cp_sat")) throw new AssertionError("Native CP-SAT missing");
            JSONObject scheduled = (JSONObject) invoke(runtime, "apply_solver", new JSONObject().put("job_id", jobId));
            JSONArray lessons = scheduled.getJSONObject("bundle").getJSONObject("tables").getJSONArray("lessons");
            if (lessons.length() != 3) throw new AssertionError("On-device scheduler lost periods");
            JSONObject pinned = (JSONObject) invoke(runtime, "manual", new JSONObject().put("id", teachingId)
                    .put("revision", scheduled.getInt("revision")).put("action", "pin")
                    .put("options", new JSONObject().put("lesson_id", lessons.getJSONObject(0).getInt("id"))));
            check = (JSONObject) invoke(runtime, "integrity", new JSONObject().put("id", teachingId));
            if (!check.getBoolean("valid")) throw new AssertionError("Pinned schedule is invalid: " + check);
            JSONObject excel = (JSONObject) invoke(runtime, "export", new JSONObject().put("id", teachingId).put("kind", "excel"));
            if (!excel.getString("base64").startsWith("UEs")) throw new AssertionError("Excel is not an XLSX archive");
            PyObject extended = checks.callAttr("__getitem__", "extended").call(runtime, scratch.getAbsolutePath());
            String nativeResults=Python.getInstance().getModule("json").callAttr("dumps",extended).toString();
            try(java.io.FileOutputStream output=new java.io.FileOutputStream(new File(getTargetContext().getExternalFilesDir(null),"native-results.json"))) {
                output.write(nativeResults.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            JSONObject uiBundle = new JSONObject(new String(fixture.toByteArray(), java.nio.charset.StandardCharsets.UTF_8));
            uiBundle.getJSONObject("project").put("name", "UI bản dự phòng");
            evaluate(activity, "window.__testExcel=" + excel + ";window.__testBundle=" + uiBundle + ";window.__uiTestResult='running'");
            ByteArrayOutputStream uiScript = new ByteArrayOutputStream();
            try (InputStream input = getContext().getAssets().open("ui_checks.js")) {
                byte[] buffer = new byte[4096]; int count;
                while ((count = input.read(buffer)) != -1) uiScript.write(buffer,0,count);
            }
            evaluate(activity, uiScript.toString("UTF-8"));
            deadline = SystemClock.elapsedRealtime()+60000;
            String uiResult;
            do {
                uiResult = evaluate(activity,"window.__uiTestResult");
                if (!uiResult.equals("running")) break;
                SystemClock.sleep(100);
            } while (SystemClock.elapsedRealtime()<deadline);
            if (!uiResult.startsWith("PASS:")) throw new AssertionError(uiResult);
            waitForIdleSync();
            SystemClock.sleep(250);
            android.graphics.Bitmap screenshot=getUiAutomation().takeScreenshot();
            if(screenshot==null)throw new AssertionError("Could not capture audit UI screenshot");
            try(java.io.FileOutputStream output=new java.io.FileOutputStream(new File(getTargetContext().getExternalFilesDir(null),"offline-quotas.png"))) {
                screenshot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,output);
            } finally { screenshot.recycle(); }
            results.putString("stream", "PASS: offline UI, CP-SAT JNI, SQLite, backup, schedule, pin, Excel, quotas, editing and large schools. " + extended + "\n");
            finish(Activity.RESULT_OK, results);
        } catch (Throwable error) {
            results.putString("stream", "FAIL: " + android.util.Log.getStackTraceString(error) + "\n");
            results.putString("shortMsg", error.toString());
            finish(Activity.RESULT_CANCELED, results);
        } finally {
            // Only this test's unique cache directory, never the user's projects.
            for (String suffix : new String[]{"", "-wal", "-shm", "-journal"}) {
                new File(scratch, "smarttkb-offline.sqlite3" + suffix).delete();
            }
            for (String name : new String[]{"device_checks.py", "teaching-project.smarttkb", "school-900.smarttkb", "school-doubles-288.smarttkb"}) new File(scratch,name).delete();
            scratch.delete();
        }
    }
}
