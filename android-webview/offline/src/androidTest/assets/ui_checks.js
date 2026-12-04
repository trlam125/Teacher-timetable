(async () => {
  const real = window.AndroidBridge;
  const response = data => ({ok:true,data});
  window.AndroidBridge = {request(id, operation, payload) {
    const body = JSON.parse(payload);
    if (operation === "open_file") return setTimeout(() => nativeReply(id,response(window.__testExcel)),0);
    if (operation !== "remote") return real.request(id,operation,payload);
    let data;
    switch (body.endpoint) {
      case "challenge": data={challenge_id:"fixture-challenge",resend_after:0,message:"Mã kiểm thử cục bộ"}; break;
      case "verify": data={grant:"fixture-grant",email:"synthetic@example.invalid"}; break;
      case "projects": data={projects:[{id:7,name:"Bộ lịch thử online",school_name:"Trường kiểm thử",revision:"a".repeat(64)}]}; break;
      case "backups": data={backups:[{id:"backup-old",created_at:1700000000}]}; break;
      case "download":
        if (body.body.backup_id!=="backup-old" || String(body.body.project_ids)!=="7") throw Error("Wrong backup selected");
        data={projects:[{email:"synthetic@example.invalid",project_id:7,revision:"a".repeat(64),bundle:window.__testBundle}]}; break;
      default: throw Error("Unexpected remote operation: "+body.endpoint);
    }
    setTimeout(() => nativeReply(id,response({status:200,body:data})),0);
  }};
  async function until(predicate) {
    const deadline=Date.now()+15000;
    while(Date.now()<deadline){if(predicate())return;await new Promise(r=>setTimeout(r,40));}
    throw Error("UI condition timed out: "+document.querySelector('#notice').textContent);
  }
  const el=s=>document.querySelector(s);
  const click=s=>{const e=el(s);if(!e)throw Error("Missing control: "+s);e.click();};
  try {
    click('[data-action="transfer-download"]');await until(()=>el('#email-form'));
    el('#email-form [name=email]').value='synthetic@example.invalid';el('#email-form').requestSubmit();
    await until(()=>el('#code-form'));el('#code-form [name=code]').value='123456';el('#code-form').requestSubmit();
    await until(()=>el('#download-form'));click('[data-action="online-backups"]');
    await until(()=>el('[name="backup-7"]'));
    el('[name="backup-7"]').value='backup-old';el('[name=project]').checked=true;el('#download-form').requestSubmit();
    await until(()=>!el('#dialog').open && document.querySelector('main').textContent.includes('UI bản dự phòng'));
    click('[data-action="audit-file"]');await until(()=>el('[data-action="audit-edit"]'));
    click('[data-action="audit-edit"]');await until(()=>el('#audit-edit-form'));
    el('#audit-edit-form input[name^="teacher-"]').value='GV sửa giao diện';el('#audit-edit-form').requestSubmit();
    await until(()=>el('[data-action="audit-limits"]'));
    click('[data-action="audit-limits"]');await until(()=>el('#audit-limits-form'));
    click('[data-action="limit-add"][data-section="class_subject"]');
    await until(()=>el('[data-limit="class_subject"]'));
    const row=el('[data-limit="class_subject"]');
    row.querySelector('[data-key=grade]').value='6';row.querySelector('[data-key=subject]').value='Toán';row.querySelector('[data-key=periods]').value='999';
    el('#audit-limits-form').requestSubmit();
    await until(()=>el('#dialog-content').textContent.includes('Đối chiếu số tiết')&&el('#dialog-content').textContent.includes('Thiếu'));
    window.__uiTestResult='PASS: email/code UI, backup version, import, edit, quota and workload';
  } catch (error) {window.__uiTestResult='FAIL: '+error.stack;}
  finally {window.AndroidBridge=real;}
})();
