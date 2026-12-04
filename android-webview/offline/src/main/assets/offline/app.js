"use strict";
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const main = $("#main"), dialog = $("#dialog"), dialogContent = $("#dialog-content");
  const waiting = new Map();
  let sequence = 0, current = null, currentTab = "schedule", inTrash = false, armed = null;
  let transfer = null, toastTimer = null, audit = null, auditPage = 0;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const modes = {free:"Tiết đơn",preferred_double:"Ưu tiên tiết đôi",required_double:"Bắt buộc tiết đôi",max_two_consecutive:"Tối đa 2 tiết/buổi, liền nhau"};
  window.nativeReply = (id, response) => {
    const task = waiting.get(id);
    if (!task) return;
    waiting.delete(id); clearTimeout(task.timer);
    if (response.ok) task.resolve(response.data);
    else task.reject(new Error(response.message || "Không thực hiện được thao tác."));
  };
  function call(operation, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!window.AndroidBridge) { reject(new Error("Hãy mở giao diện trong ứng dụng Smart TKB Offline.")); return; }
      const id = String(++sequence);
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error("Thao tác chưa có phản hồi. Dữ liệu đã lưu được giữ nguyên.")); }, operation.endsWith("file") ? 600000 : 120000);
      waiting.set(id, {resolve, reject, timer});
      AndroidBridge.request(id, operation, JSON.stringify(payload));
    });
  }
  function notice(message, error = false) {
    clearTimeout(toastTimer);
    const element = $("#notice"); element.textContent = message; element.className = error ? "error" : ""; element.hidden = false;
    toastTimer = setTimeout(() => { element.hidden = true; }, error ? 10000 : 5000);
  }
  function modal(title, body, actions = "") {
    delete dialogContent.dataset.solverJob;
    dialogContent.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2><button class="close" data-action="close" aria-label="Đóng">×</button></div>${body}${actions ? `<div class="actions">${actions}</div>` : ""}`;
    if (!dialog.open) dialog.showModal();
  }
  function button(action, label, extra = "", cls = "") { return `<button type="button" data-action="${action}" ${extra} class="${cls}">${escape(label)}</button>`; }
  function close() { dialog.close(); }
  async function remote(endpoint, body) {
    const result = await call("remote", {endpoint, body});
    if (result.status < 200 || result.status >= 300) {
      const detail = result.body.detail;
      const message = result.status===404 ? "Máy chủ chưa có chức năng chuyển dữ liệu hoặc không tìm thấy bộ lịch. Hãy kiểm tra bản cập nhật backend và tài khoản nguồn."
        : typeof detail === "string" ? detail : detail?.message || "Máy chủ từ chối yêu cầu. Hãy kiểm tra dữ liệu hoặc xác minh lại email.";
      const error = new Error(message); error.status = result.status; error.detail = detail; throw error;
    }
    return result.body;
  }
  function fields(project = {}) {
    return `<div class="fields"><label class="wide">Tên bộ thời khóa biểu<input name="name" required maxlength="200" value="${escape(project.name)}"></label><label class="wide">Tên trường<input name="school_name" required maxlength="200" value="${escape(project.school_name)}"></label><label>Số ngày/tuần<input name="days" type="number" min="1" max="7" required value="${project.days || 6}"></label><label>Số buổi/ngày<select name="sessions"><option value="1" ${project.sessions === 1 ? "selected" : ""}>1 buổi</option><option value="2" ${project.sessions !== 1 ? "selected" : ""}>2 buổi</option></select></label><label>Số tiết/buổi<input name="periods_per_session" type="number" min="1" max="12" required value="${project.periods_per_session || 5}"></label></div>`;
  }
  async function home(trash = false) {
    current = null; armed = null; inTrash = trash; $("#back").hidden = true;
    $("#subtitle").textContent = "Dữ liệu trên điện thoại";
    const projects = await call("list", {trash});
    main.innerHTML = `<h1>${trash ? "Thùng rác" : "Bộ thời khóa biểu"}</h1><p class="muted">${trash ? "Giữ nguyên dữ liệu đến khi bạn xóa vĩnh viễn." : "Tạo, xếp và chỉnh lịch ngay trên điện thoại. Mạng chỉ cần khi chuyển dữ liệu với tài khoản online."}</p><div class="toolbar">${trash ? button("home","Về danh sách") : button("new","Tạo bộ lịch","","primary") + button("transfer-download","Nhập từ online") + button("restore-file","Khôi phục tệp") + button("trash-list","Thùng rác") + button("outbox","Lượt đồng bộ chờ")}</div><div class="project-list">${projects.length ? projects.map(p => `<article class="project-card"><h2>${escape(p.name)}</h2><p class="muted">${escape(p.school_name)}</p><p>${p.classes} lớp · ${p.teachers} giáo viên · ${p.lessons} tiết đã xếp</p><small>${p.source ? escape(p.source.email) + (p.dirty ? " · Có thay đổi chưa đồng bộ" : " · Đã đồng bộ") : "Chỉ lưu trên điện thoại"}</small><div class="card-actions">${trash ? button("restore-project","Khôi phục",`data-id="${p.id}" data-revision="${p.revision}"`) + button("delete-project","Xóa vĩnh viễn",`data-id="${p.id}" data-revision="${p.revision}"`,"danger") : button("open","Mở bộ lịch",`data-id="${p.id}"`,"primary") + button("trash-project","Đưa vào thùng rác",`data-id="${p.id}" data-revision="${p.revision}"`)}</div></article>`).join("") : `<div class="empty"><h2>${trash ? "Thùng rác trống" : "Chưa có bộ lịch"}</h2><p>${trash ? "Các bộ lịch đã xóa sẽ xuất hiện ở đây." : "Tạo bộ lịch mới hoặc nhập dữ liệu từ tài khoản online để bắt đầu."}</p></div>`}</div>`;
    if(!trash)$(".toolbar",main).insertAdjacentHTML("beforeend",button("audit-file","Kiểm tra/nhập tệp lịch"));
  }
  const schemas = {
    teachers:{title:"Giáo viên", fields:[['name','Họ và tên','text'],['short_name','Tên ngắn','text'],['department_id','Tổ chuyên môn','departments?'],['unavailable_json','Tiết tránh','slots']],defaults:{max_periods_day:5}},
    subjects:{title:"Môn học",fields:[['name','Tên môn','text'],['short_name','Tên ngắn','text']],defaults:{max_consecutive:2}},
    classes:{title:"Lớp",fields:[['name','Tên lớp','text'],['grade_id','Khối','grades?'],['homeroom_teacher_id','Giáo viên chủ nhiệm','teachers?'],['homeroom_teacher_name','Tên chủ nhiệm khác (nếu có)','optional'],['unavailable_json','Tiết tránh','slots']],defaults:{}},
    grades:{title:"Khối",fields:[['name','Tên khối','text'],['blocked_slots_json','Tiết khóa theo khối','slots']],defaults:{}},
    departments:{title:"Tổ chuyên môn",fields:[['name','Tên tổ','text']],defaults:{}},
    grade_subject_requirements:{title:"Chương trình khối",fields:[['grade_id','Khối','grades'],['subject_id','Môn','subjects'],['periods_per_week','Số tiết/tuần','number'],['block_mode','Chế độ tiết','mode']],defaults:{}},
    assignments:{title:"Phân công",fields:[['class_id','Lớp','classes'],['subject_id','Môn','subjects'],['teacher_id','Giáo viên','teachers'],['periods_per_week','Số tiết/tuần','number'],['block_mode','Chế độ tiết','mode']],defaults:{consecutive_pattern:""}},
    teacher_preferences:{title:"Nguyện vọng",fields:[['teacher_id','Giáo viên','teachers?'],['submitted_name','Người gửi','text'],['submitted_email','Email liên hệ','optional'],['preferred_json','Tiết mong muốn','slots'],['unavailable_json','Tiết muốn tránh','slots'],['note','Nội dung','textarea'],['status','Trạng thái','status']],defaults:{}}
  };
  const tables = () => current.bundle.tables;
  const cloneBundle = () => JSON.parse(JSON.stringify(current.bundle));
  const rowName = (table,id) => tables()[table].find(r=>r.id===id)?.name || "Chưa chọn";
  function assignmentName(row) { return `${rowName("classes",row.class_id)} · ${rowName("subjects",row.subject_id)} · ${rowName("teachers",row.teacher_id)}`; }
  function itemName(table,row) {
    if (table === "assignments") return assignmentName(row);
    if (table === "grade_subject_requirements") return `${rowName("grades",row.grade_id)} · ${rowName("subjects",row.subject_id)}`;
    if (table === "teacher_preferences") return row.submitted_name || rowName("teachers",row.teacher_id);
    return row.name;
  }
  async function openProject(id) { current = await call("get",{id}); armed=null; renderProject(); }
  function renderProject() {
    $("#back").hidden=false; $("#subtitle").textContent=current.bundle.project.name;
    main.innerHTML=`<h1>${escape(current.bundle.project.name)}</h1><p class="muted">${escape(current.bundle.project.school_name)}</p><div class="toolbar">${button("solve","Xếp tự động","","primary")}${button("transfer-upload","Đồng bộ lên")}${button("export-excel","Xuất Excel")}${button("export-backup","Sao lưu tệp")}${button("history","Lịch sử & sao lưu")}${button("check","Kiểm tra dữ liệu")}${button("clone","Tạo bản sao")}</div><nav class="tabs" aria-label="Dữ liệu bộ lịch">${button("tab","Thời khóa biểu",'data-tab="schedule"',currentTab==="schedule"?"active":"")}${Object.entries(schemas).map(([key,s])=>button("tab",s.title,`data-tab="${key}"`,currentTab===key?"active":"")).join("")}${button("tab","Cấu hình",'data-tab="settings"',currentTab==="settings"?"active":"")}</nav><section id="panel" class="panel"></section>`;
    renderPanel();
  }
  function renderPanel() {
    const panel=$("#panel");
    if(currentTab==="schedule") {renderSchedule();return;}
    if(currentTab==="settings") {
      panel.innerHTML=`<h2>Cấu hình bộ lịch</h2><form id="settings-form">${fields(current.bundle.project)}<label class="check-row"><input type="checkbox" name="editing" ${current.bundle.post_schedule_editing?"checked":""}>Chỉnh sửa sau xếp lịch</label>${slotField("blocked_slots_json","Tiết khóa toàn trường",current.bundle.project.blocked_slots_json)}<div class="actions"><button type="submit" class="primary">Xem trước và lưu</button></div></form>`;return;
    }
    const schema=schemas[currentTab], rows=tables()[currentTab];
    panel.innerHTML=`<div class="toolbar"><h2 class="grow">${escape(schema.title)} <small>(${rows.length})</small></h2>${button("edit-row","Thêm mới",`data-table="${currentTab}"`,"primary")}</div>${currentTab==="grade_subject_requirements"?'<p class="hint">Khi đổi số tiết hoặc chế độ, phân công cùng môn trong khối được cập nhật theo. Các môn chưa có phân công sẽ được báo trong Kiểm tra dữ liệu.</p>':""}<div class="data-list">${rows.map(row=>`<div class="data-row"><div class="description"><strong>${escape(itemName(currentTab,row))}</strong><small>${escape(row.short_name||row.note|| (row.periods_per_week?`${row.periods_per_week} tiết/tuần · ${modes[row.block_mode]}`:""))}</small></div>${button("edit-row","Sửa",`data-table="${currentTab}" data-row="${row.id}"`)}${button("delete-row","Xóa",`data-table="${currentTab}" data-row="${row.id}"`,"danger")}</div>`).join("") || '<p class="muted">Chưa có dữ liệu. Bấm Thêm mới để nhập.</p>'}</div>`;
  }
  function slotField(name,label,value="[]") {
    const p=current.bundle.project, selected=new Set(JSON.parse(value||"[]"));
    let html="";
    for(let day=0;day<p.days;day++) for(let session=0;session<p.sessions;session++) for(let period=0;period<p.periods_per_session;period++) {
      const slot=(day*p.sessions+session)*p.periods_per_session+period;
      html+=`<label><input type="checkbox" name="${name}" value="${slot}" ${selected.has(slot)?"checked":""}>${day===6?"CN":"T"+(day+2)} ${session===0?"S":"C"}${period+1}</label>`;
    }
    return `<details class="wide"><summary>${escape(label)} (${selected.size} tiết)</summary><div class="slots">${html}</div></details>`;
  }
  function renderField(key,label,type,value) {
    if(type==="slots")return slotField(key,label,value);
    let control="";
    if(type==="mode")control=`<select name="${key}">${Object.entries(modes).map(([v,l])=>`<option value="${v}" ${value===v?"selected":""}>${l}</option>`).join("")}</select>`;
    else if(type==="status")control=`<select name="${key}">${[["pending","Chờ xử lý"],["approved","Đã chấp thuận"],["rejected","Không chấp thuận"]].map(([v,l])=>`<option value="${v}" ${value===v?"selected":""}>${l}</option>`).join("")}</select>`;
    else if(type==="textarea")control=`<textarea name="${key}" rows="4" maxlength="4000">${escape(value)}</textarea>`;
    else if(["text","optional","number"].includes(type))control=`<input name="${key}" type="${type==="number"?"number":"text"}" ${type==="optional"?"":"required"} ${type==="number"?'min="1" max="168"':'maxlength="'+(key==="short_name"?20:key==="submitted_email"?255:120)+'"'} value="${escape(value??(type==="number"?1:""))}">`;
    else {const nullable=type.endsWith("?"), table=type.replace("?","");control=`<select name="${key}" ${nullable?"":"required"}>${nullable?'<option value="">Chưa chọn</option>':'<option value="">Chọn…</option>'}${tables()[table].map(row=>`<option value="${row.id}" ${value===row.id?"selected":""}>${escape(row.name)}</option>`).join("")}</select>`;}
    return `<label>${escape(label)}${control}</label>`;
  }
  function editRow(table,id) {
    const schema=schemas[table], row=tables()[table].find(r=>r.id===id)||{};
    let extra="";
    if(table==="teachers") {const selected=new Set(tables().teacher_subjects.filter(r=>r.teacher_id===id).map(r=>r.subject_id));extra=`<label class="wide">Các môn được dạy<select name="subject_ids" multiple>${tables().subjects.map(r=>`<option value="${r.id}" ${selected.has(r.id)?"selected":""}>${escape(r.name)}</option>`).join("")}</select><small>Cần khai báo môn trước khi phân công giáo viên.</small></label>`;}
    modal(`${id?"Sửa":"Thêm"} ${schema.title.toLowerCase()}`,`<form id="row-form" data-table="${table}" data-row="${id||""}"><div class="fields">${schema.fields.map(f=>renderField(...f,row[f[0]])).join("")}${extra}</div><div class="actions"><button type="submit" class="primary">Xem trước và lưu</button></div></form>`);
  }
  async function saveCandidate(candidate) {
    const preview=await call("preview",{id:current.id,revision:current.revision,bundle:candidate});
    modal("Xem trước thay đổi",`<p>${escape(preview.message)}</p>`,button("apply-preview","Áp dụng thay đổi",`data-token="${preview.token}"`,"primary")+button("close","Quay lại"));
  }
  function nextId(rows){return Math.max(0,...rows.map(r=>r.id))+1;}
  function deleteRelated(bundle,table,id) {
    const t=bundle.tables;
    const affected=t.assignments.filter(a=>(table==="teachers"&&a.teacher_id===id)||(table==="subjects"&&a.subject_id===id)||(table==="classes"&&a.class_id===id)||(table==="assignments"&&a.id===id));
    const aids=new Set(affected.map(a=>a.id));
    t.assignments=t.assignments.filter(a=>!aids.has(a.id));
    t.lessons=t.lessons.filter(a=>!aids.has(a.assignment_id));t.fixed_lessons=t.fixed_lessons.filter(a=>!aids.has(a.assignment_id));
    if(table==="subjects"||table==="teachers")t.teacher_subjects=t.teacher_subjects.filter(r=>r[table==="subjects"?"subject_id":"teacher_id"]!==id);
    if(table==="subjects"||table==="grades")t.grade_subject_requirements=t.grade_subject_requirements.filter(r=>r[table==="subjects"?"subject_id":"grade_id"]!==id);
    if(table==="teachers"){t.teacher_preferences=t.teacher_preferences.filter(r=>r.teacher_id!==id);t.classes.forEach(r=>{if(r.homeroom_teacher_id===id)r.homeroom_teacher_id=null;});}
    if(table==="grades")t.classes.forEach(r=>{if(r.grade_id===id)r.grade_id=null;});
    if(table==="departments")t.teachers.forEach(r=>{if(r.department_id===id)r.department_id=null;});
    t[table]=t[table].filter(r=>r.id!==id);
  }
  function renderSchedule() {
    const panel=$("#panel"), p=current.bundle.project;
    const view=localStorage.getItem("scheduleView")||"classes", rows=tables()[view];
    let target=Number(localStorage.getItem("scheduleTarget"))||rows[0]?.id;
    if(!rows.some(r=>r.id===target))target=rows[0]?.id;
    const selected=Object.fromEntries(tables().assignments.map(r=>[r.id,r]));
    const matching=tables().lessons.filter(l=>selected[l.assignment_id]?.[view==="classes"?"class_id":"teacher_id"]===target);
    const cells=new Map();matching.forEach(l=>{const old=cells.get(l.slot)||[];cells.set(l.slot,[...old,l]);});
    let grid=`<thead><tr><th>Tiết</th>${Array.from({length:p.days},(_,i)=>`<th>${i===6?"Chủ nhật":"Thứ "+(i+2)}</th>`).join("")}</tr></thead><tbody>`;
    for(let session=0;session<p.sessions;session++)for(let period=0;period<p.periods_per_session;period++){
      grid+=`<tr class="${period===0?"session-start":""}"><td class="period">${session===0?"Sáng":"Chiều"}<br>${period+1}</td>`;
      for(let day=0;day<p.days;day++){
        const slot=(day*p.sessions+session)*p.periods_per_session+period, lessons=cells.get(slot)||[], l=lessons[0], a=l?selected[l.assignment_id]:null;
        const blocked=JSON.parse(p.blocked_slots_json).includes(slot);
        grid+=`<td><button data-action="slot" data-slot="${slot}" ${l?`data-lesson="${l.id}"`:""} class="${l?"occupied":""} ${l?.locked?"pinned":""} ${blocked?"blocked":""}">${l?escape(rowName("subjects",a.subject_id))+(l.locked?" 📌":"")+`<small>${escape(rowName(view==="classes"?"teachers":"classes",a[view==="classes"?"teacher_id":"class_id"]))}</small>`:blocked?"Khóa":"—"}${lessons.length>1?`<small class="error">${lessons.length} tiết trùng</small>`:""}</button></td>`;
      }grid+="</tr>";
    }grid+="</tbody>";
    const counts=new Map();tables().lessons.forEach(l=>counts.set(l.assignment_id,(counts.get(l.assignment_id)||0)+1));
    const missing=tables().assignments.filter(a=>a[view==="classes"?"class_id":"teacher_id"]===target&&(counts.get(a.id)||0)<a.periods_per_week);
    panel.innerHTML=`<div class="toolbar"><select id="schedule-view" aria-label="Xem lịch theo"><option value="classes" ${view==="classes"?"selected":""}>Theo lớp</option><option value="teachers" ${view==="teachers"?"selected":""}>Theo giáo viên</option></select><select id="schedule-target" aria-label="Lớp hoặc giáo viên">${rows.map(r=>`<option value="${r.id}" ${r.id===target?"selected":""}>${escape(r.name)}</option>`).join("")}</select></div>${armed?`<p class="hint">${armed.action==="move"?"Chọn ô đích để chuyển cụm tiết.":"Chọn ô để đặt tiết từ kho."} ${button("cancel-armed","Hủy chọn")}</p>`:""}${rows.length?`<div class="table-scroll"><table class="schedule">${grid}</table></div><h3>Kho tiết chưa xếp</h3><div class="tray">${missing.map(a=>button("arm-place",`${rowName("subjects",a.subject_id)} · còn ${a.periods_per_week-(counts.get(a.id)||0)} tiết`,`data-assignment="${a.id}"`)).join("")||'<p class="muted">Không còn tiết chưa xếp trong chế độ xem này.</p>'}</div><p class="muted">Chạm tiết để ghim, chuyển hoặc đưa về kho. Cụm tiết đôi được di chuyển cùng nhau.</p>`:'<p class="muted">Thêm lớp, giáo viên, môn và phân công để bắt đầu xếp lịch.</p>'}`;
  }
  async function manual(action,options){current=await call("manual",{id:current.id,revision:current.revision,action,options});armed=null;close();renderProject();}
  async function slotClick(element){
    const slot=Number(element.dataset.slot),lessonId=Number(element.dataset.lesson);
    if(armed){await manual(armed.action,{...armed.options,slot});return;}
    if(!lessonId)return;
    const lesson=tables().lessons.find(r=>r.id===lessonId),a=tables().assignments.find(r=>r.id===lesson.assignment_id);
    modal("Chỉnh tiết",`<p>${escape(assignmentName(a))}</p>`,button("pin",lesson.locked?"Bỏ cố định":"Cố định tiết",`data-lesson="${lessonId}"`)+button("arm-move","Chuyển cụm tiết",`data-lesson="${lessonId}" ${lesson.locked?"disabled":""}`)+button("remove-lesson","Đưa về kho",`data-lesson="${lessonId}" ${lesson.locked?"disabled":""}`,"danger"));
  }
  async function beginTransfer(purpose,pending=null){
    const info=await call("info");if(!info.transferConfigured)throw new Error("Bản cài đặt chưa được cấu hình máy chủ chuyển dữ liệu.");
    transfer={purpose,projectId:current?.id,revision:current?.revision,pendingOperation:pending?.id};
    const email=pending?.email||(purpose==="upload"?current?.source?.email||localStorage.getItem("lastEmail")||"":localStorage.getItem("lastEmail")||"");
    modal(purpose==="upload"?"Đồng bộ lên tài khoản online":"Nhập dữ liệu từ online",`<p>Nhập email tài khoản chứa bộ lịch. Mã xác minh sẽ được gửi về hộp thư đó cho riêng lượt chuyển dữ liệu này.</p><form id="email-form"><div class="fields"><label class="wide">Email tài khoản<input name="email" type="email" autocomplete="email" required maxlength="255" value="${escape(email)}"></label></div><div class="actions"><button type="submit" class="primary">Gửi mã xác minh</button></div></form>`);
  }
  function showCode(message=""){
    modal("Xác minh email",`<p>${escape(message||"Nếu email thuộc tài khoản hiện có, mã sẽ được gửi đến hộp thư.")}</p><p><strong>${escape(transfer.email)}</strong></p><form id="code-form"><div class="fields"><label class="wide">Mã xác minh gồm 6 số<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="12" required></label></div><div class="actions">${button("resend-code","Gửi lại mã",`id="resend" ${Date.now()<transfer.resendAt?"disabled":""}`)}<button type="submit" class="primary">Xác minh</button></div></form>`);
    const state=transfer;setTimeout(()=>{if(transfer===state&&$("#resend"))$("#resend").disabled=false;},Math.max(0,transfer.resendAt-Date.now()));
  }
  async function sendCode(){
    transfer.device_secret=await call("new_secret");
    const response=await remote("challenge",{email:transfer.email,purpose:transfer.purpose,device_secret:transfer.device_secret});
    transfer.challenge_id=response.challenge_id;transfer.resendAt=Date.now()+response.resend_after*1000;
    showCode(response.message);
  }
  const credentials=()=>({challenge_id:transfer.challenge_id,device_secret:transfer.device_secret,grant:transfer.grant});
  async function verifiedChoices(){
    if(transfer.pendingOperation){
      const staged=await call("refresh_upload",{operation_id:transfer.pendingOperation,credentials:credentials(),email:transfer.email});
      await sendStaged(staged);return;
    }
    const result=await remote("projects",credentials());transfer.projects=result.projects;
    if(transfer.purpose==="download"){
      modal("Chọn bộ lịch để nhập",`<p>${escape(transfer.email)} · Chỉ hiển thị bộ lịch thuộc tài khoản đã xác minh.</p><form id="download-form">${result.projects.map(p=>`<div class="data-row"><label class="check-row"><input type="checkbox" name="project" value="${p.id}"><span>${escape(p.name)}<small>${escape(p.school_name)}</small></span></label>${button("online-backups","Chọn phiên bản",`data-project="${p.id}"`)}<div id="versions-${p.id}"></div></div>`).join("")||'<p class="hint">Tài khoản chưa sở hữu bộ lịch nào để nhập.</p>'}<p class="hint">Nhập thành bộ lịch mới trên máy. Để lấy bản dự phòng, chọn đúng một bộ lịch.</p><div class="actions"><button type="submit" class="primary" ${result.projects.length?"":"disabled"}>Nhập về điện thoại</button></div></form>`);
    }else{
      const source=current.source;
      const original=source&&source.email.toLowerCase()===transfer.email.toLowerCase()?result.projects.find(p=>p.id===source.project_id):null;
      transfer.original=original;
      const changed=original&&original.revision!==source.revision;
      modal("Xác nhận đồng bộ lên",`<p><strong>${escape(current.bundle.project.name)}</strong><br>Tài khoản nhận: ${escape(transfer.email)}</p>${changed?'<p class="hint warning">Bản online đã thay đổi sau lần nhập/đồng bộ trước. Có thể giữ cả hai bằng cách tải lên thành bản mới.</p>':""}<form id="upload-form">${original?`<label class="check-row"><input type="radio" name="destination" value="replace" ${changed?"":"checked"}><span>Cập nhật ${escape(original.name)}<small>Thay thế dữ liệu online; giữ bản dự phòng trước khi thay.</small></span></label>`:""}<label class="check-row"><input type="radio" name="destination" value="new" ${!original||changed?"checked":""}><span>Tải lên thành bộ lịch mới<small>Giữ các bộ lịch online đang có.</small></span></label><div class="actions"><button type="submit" class="primary">Đồng bộ lên</button></div></form>`);
    }
  }
  async function sendStaged(staged){
    const receipt=await remote("upload",staged.request);
    const saved=await call("complete_upload",{operation_id:staged.id,receipt});
    close();transfer=null;
    if(current?.id===saved.id){current=saved;renderProject();}else await home();
    notice("Đã đồng bộ lên tài khoản online.");
  }
  async function showOutbox(){
    const items=await call("pending_uploads");
    modal("Lượt đồng bộ chờ",`<p>Các lượt gửi chưa nhận được xác nhận được giữ để thử lại đúng dữ liệu đã gửi. Quyền chuyển dữ liệu có hạn 5 phút.</p>${items.map(r=>`<div class="data-row"><div class="description">${escape(new Date(r.created_at*1000).toLocaleString("vi-VN"))}</div>${button("retry-upload","Thử lại",`data-operation="${r.id}"`)}${button("discard-upload","Bỏ lượt chờ",`data-operation="${r.id}"`,"danger")}</div>`).join("")||'<p class="muted">Không có lượt đồng bộ chờ.</p>'}`);
  }
  async function pollSolver(jobId,show=true){
    const status=await call("solver_status",{job_id:jobId});
    if(status.status==="running"){
      if(show || dialog.open&&dialogContent.dataset.solverJob===jobId){
        modal("Đang xếp thời khóa biểu",`<p>Đã chạy ${Math.floor(Date.now()/1000-status.started)} giây. Lịch đã lưu chỉ thay đổi sau khi bạn áp dụng kết quả.</p><div class="progress" role="progressbar" aria-label="Đang tìm phương án"></div>`,button("cancel-solver","Hủy xếp",`data-job="${jobId}"`));
        dialogContent.dataset.solverJob=jobId;
      }
      setTimeout(()=>pollSolver(jobId,false).catch(error=>notice(error.message,true)),700);return;
    }
    await call("screen_awake",{enabled:false});localStorage.removeItem("solverJob");
    if(status.status==="ready"){
      modal("Kết quả xếp lịch",`<p>Còn <strong>${status.result.unscheduled}</strong> tiết chưa xếp.</p><p>${status.result.proven_infeasible?"Bộ giải đã xác định không thể xếp đủ trong phạm vi ràng buộc đang xét.":status.result.time_limit_reached?"Đã hết thời gian tìm; có thể thử xếp lại với thời gian dài hơn.":"Đã hoàn tất lượt tìm phương án."}</p>${status.engine==="portable_fallback"?'<p class="hint warning">Bản thử nghiệm đang dùng bộ xếp dự phòng cục bộ. Chất lượng trên dữ liệu lớn cần được đối chiếu thêm với bản web.</p>':""}`,button("apply-solver","Áp dụng kết quả",`data-job="${jobId}"`,"primary")+button("close","Giữ lịch hiện tại"));
    }else{close();notice(status.message||"Đã dừng xếp.",status.status==="error");}
  }
  async function showHistory(){
    const rows=await call("history",{id:current.id});
    modal("Lịch sử & sao lưu",`<p>Mỗi lần áp dụng thay đổi có bản dự phòng trên máy. Xuất tệp sao lưu để giữ dữ liệu ngoài ứng dụng.</p>${rows.map(r=>`<div class="data-row"><div class="description"><strong>${escape(r.title)}</strong><small>${escape(new Date(r.created_at*1000).toLocaleString("vi-VN"))}</small></div>${button("undo","Khôi phục",`data-history="${r.id}"`)}</div>`).join("")||'<p class="muted">Chưa có bản dự phòng.</p>'}`);
  }
  function checkDetails(report){
    const groups={assignment_reference_issues:"Liên kết dữ liệu",duplicate_assignment_issues:"Phân công trùng",grade_requirement_issues:"Chương trình khối",teacher_subject_issues:"Môn được dạy của giáo viên",class_capacity_issues:"Sức chứa lịch của lớp",fixed_definition_issues:"Tiết cố định",assignment_availability_issues:"Vị trí có thể xếp",teacher_capacity_issues:"Sức chứa lịch giáo viên"};
    const pieces=(report.invalid_lesson_conflicts||[]).map(r=>`<li>${escape(r.message)}</li>`);
    for(const [key,label] of Object.entries(groups)){
      const rows=report.input_validation?.[key]||[];if(!rows.length)continue;
      pieces.push(`<li><strong>${label}: ${rows.length} vấn đề</strong><ul>${rows.map(r=>{const a=tables().assignments.find(a=>a.id===r.assignment_id);const description=r.message||r.reason||[r.class_name|| (r.class_id?rowName("classes",r.class_id):""),r.subject_name|| (r.subject_id?rowName("subjects",r.subject_id):""),r.teacher_name|| (r.teacher_id?rowName("teachers",r.teacher_id):"")].filter(Boolean).join(" · ");const kind={missing:"Chưa phân công theo chương trình",mismatch:"Chưa khớp chương trình",extra:"Ngoài chương trình khối"}[r.issue_type]||"Cần kiểm tra lại dữ liệu liên quan";return `<li>${escape(a?assignmentName(a):description||kind)}${r.required_periods?` · yêu cầu ${r.required_periods} tiết/tuần`:""}${r.issue_type?` · ${escape(kind)}`:""}</li>`;}).join("")}</ul></li>`);
    }
    pieces.push(...(report.count_errors||[]).map(r=>`<li>${escape(assignmentName(tables().assignments.find(a=>a.id===r.assignment_id)))}: ${r.actual}/${r.expected} tiết.</li>`));
    return pieces.length?`<ul>${pieces.join("")}</ul>`:'<p class="muted">Không phát hiện xung đột.</p>';
  }
  async function auditFile(){
    const existing=await call("audit_result");
    if(existing){audit=existing;showAudit();return;}
    await newAuditFile();
  }
  async function newAuditFile(){
    const file=await call("open_file");audit=await call("audit_file",file);auditPage=0;showAudit();
  }
  function showAudit(){
    const r=audit;
    modal("Kiểm tra tệp thời khóa biểu",`<p>${escape(r.filename)}: nhận diện ${r.summary.recognized_lessons}/${r.summary.read_lessons} tiết, ${r.summary.errors} lỗi và ${r.summary.warnings} cảnh báo.</p><div class="actions">${button("audit-edit","Sửa môn / giáo viên")}${button("audit-limits","Định mức số tiết")}${button("audit-workload","Xem đối chiếu số tiết")}${button("audit-new","Chọn tệp khác")}</div><p class="hint">Tệp và định mức được lưu trên máy. Khi nhập thành bộ lịch mới, cần bổ sung chương trình và ràng buộc trước khi xếp lại.</p>${r.issues.slice(0,100).map(x=>`<div class="data-row"><div class="description"><strong>${escape(x.title)}</strong><p>${escape(x.detail)}</p><small>${escape([x.source,x.slot_label].filter(Boolean).join(" · "))}</small></div></div>`).join("")||'<p>Không phát hiện lỗi trong tệp.</p>'}${r.issues.length>100?'<p>Đang hiển thị 100 vấn đề đầu tiên. Sửa dữ liệu rồi kiểm tra lại.</p>':""}`,r.can_import?button("import-schedule-file","Nhập thành bộ lịch mới",`data-token="${r.token}"`,"primary"):button("close","Đóng"));
  }
  function auditSlotLabel(slot){
    const {periods,sessions}=audit.viewer,day=Math.floor(slot/(periods*sessions));
    return `${day===6?"Chủ nhật":`Thứ ${day+2}`} · Buổi ${Math.floor(slot/periods)%sessions+1} · Tiết ${slot%periods+1}`;
  }
  function showAuditEdit(){
    const cells=audit.viewer.cells,start=auditPage*30;
    modal("Sửa dữ liệu nhận diện",`<p>Sửa tên môn và giáo viên. Lớp và vị trí tiết giữ theo tệp nguồn. Sau khi lưu, ứng dụng kiểm tra lại xung đột.</p><form id="audit-edit-form">${cells.slice(start,start+30).map(c=>`<fieldset data-draft="${c.draft_id}"><legend>${escape(c.class_name)} · ${escape(auditSlotLabel(c.slot))}</legend><small>${escape(c.source)} · ${escape(c.raw_text)}</small><label>Môn học<input name="subject-${c.draft_id}" value="${escape(c.subject_name)}" required maxlength="200"></label><label>Giáo viên<input name="teacher-${c.draft_id}" value="${escape(c.teacher_name)}" required maxlength="200"></label></fieldset>`).join("")}<p>Trang ${auditPage+1}/${Math.max(1,Math.ceil(cells.length/30))}</p><div class="actions"><button type="submit" class="primary">Lưu và kiểm tra lại</button>${button("audit-page","Trang trước",`data-page="${auditPage-1}" ${auditPage===0?"disabled":""}`)}${button("audit-page","Trang sau",`data-page="${auditPage+1}" ${start+30>=cells.length?"disabled":""}`)}${button("audit-summary","Quay lại")}</div></form>`);
  }
  function auditEditedCells(){
    const form=$("#audit-edit-form");
    return audit.viewer.cells.map(c=>({draft_id:c.draft_id,subject_name:form?.elements[`subject-${c.draft_id}`]?.value??c.subject_name,teacher_name:form?.elements[`teacher-${c.draft_id}`]?.value??c.teacher_name}));
  }
  async function saveAuditEdits(){audit=await call("edit_audit",{token:audit.token,cells:auditEditedCells()});}
  let limitDraft=null;
  function showAuditLimits(reset=true){
    if(reset){
      limitDraft=JSON.parse(JSON.stringify(audit.limits));
      const seen=new Set(limitDraft.assignments.map(r=>JSON.stringify([r.teacher,r.subject,r.class_name])));
      for(const c of audit.viewer.cells){const key=JSON.stringify([c.teacher_name,c.subject_name,c.class_name]);if(!seen.has(key)&&limitDraft.assignments.length<500){seen.add(key);limitDraft.assignments.push({teacher:c.teacher_name,subject:c.subject_name,class_name:c.class_name,periods:""});}}
    }
    const row=(section,r,i)=>`<fieldset data-limit="${section}" data-index="${i}"><legend>${section==="class_subject"?"Định mức khối / môn":"Phân công giáo viên"} ${i+1}</legend>${(section==="class_subject"?[["grade","Khối"],["subject","Môn"]]:[["teacher","Giáo viên"],["class_name","Lớp"],["subject","Môn"]]).map(([k,l])=>`<label>${l}<input data-key="${k}" value="${escape(r[k])}" maxlength="120"></label>`).join("")}<label>Tiết/tuần<input data-key="periods" type="number" min="0" max="1000" step="0.5" value="${escape(r.periods)}" placeholder="Chưa khai báo"></label>${button("limit-remove","Xóa dòng",`data-section="${section}" data-index="${i}"`,"danger")}</fieldset>`;
    modal("Định mức số tiết",`<p>Nhập số tiết bắt buộc mỗi tuần. Ô trống là chưa khai báo. Tổng giáo viên tự cộng từ các phân công; có mục chưa khai báo thì tổng chưa được xác minh.</p><form id="audit-limits-form"><details open><summary>Theo khối và môn</summary>${limitDraft.class_subject.map((r,i)=>row("class_subject",r,i)).join("")}${button("limit-add","Thêm khối / môn",'data-section="class_subject"')}</details><details><summary>Phân công giáo viên (${limitDraft.assignments.length})</summary>${limitDraft.assignments.map((r,i)=>row("assignments",r,i)).join("")}${button("limit-add","Thêm phân công",'data-section="assignments"')}</details><div class="actions"><button type="submit" class="primary">Lưu và đối chiếu</button>${button("audit-summary","Quay lại")}</div></form>`);
  }
  function readLimitDraft(){
    document.querySelectorAll('[data-limit]').forEach(el=>{const r=limitDraft[el.dataset.limit][Number(el.dataset.index)];el.querySelectorAll('[data-key]').forEach(input=>r[input.dataset.key]=input.value.trim());});
  }
  function showAuditWorkload(){
    const w=audit.workload, labels={missing:"Thiếu",extra:"Thừa",ok:"Đủ",unverified:"Chưa xác minh",not_set:"Chưa khai báo"};
    const result=r=>`<div class="data-row"><div class="description"><strong>${escape(r.class_name||r.name)} ${escape(r.subject||"")}</strong><p>${r.actual??"?"} / ${r.periods??"?"} tiết · ${labels[r.status]||escape(r.status)}</p></div></div>`;
    modal("Đối chiếu số tiết",`<p>Khối/môn lệch: ${w.summary.class_subject_mismatches} · Phân công lệch: ${w.summary.assignment_mismatches}. Chỉ đối chiếu các mức bạn đã nhập.</p><details open><summary>Lớp và môn</summary>${w.classes.map(result).join("")||'<p>Chưa có định mức khối / môn.</p>'}</details><details open><summary>Giáo viên và phân công</summary>${w.teachers.map(r=>`${result(r)}<div class="quota-details">${r.detail.map(result).join("")}</div>`).join("")}</details>`,button("audit-limits","Sửa định mức")+button("audit-summary","Quay lại"));
  }
  const actions={
    "audit-new":()=>newAuditFile(),"audit-summary":()=>showAudit(),"audit-edit":()=>{auditPage=0;showAuditEdit();},
    "audit-page":async e=>{await saveAuditEdits();auditPage=Number(e.dataset.page);showAuditEdit();},
    "audit-limits":()=>showAuditLimits(),"audit-workload":()=>showAuditWorkload(),
    "limit-add":e=>{readLimitDraft();const rows=limitDraft[e.dataset.section];if(rows.length>=500)throw new Error("Tối đa 500 dòng mỗi bảng.");rows.push({periods:""});showAuditLimits(false);},
    "limit-remove":e=>{readLimitDraft();limitDraft[e.dataset.section].splice(Number(e.dataset.index),1);showAuditLimits(false);},
    "online-backups":async e=>{const id=Number(e.dataset.project),r=await remote("backups",{...credentials(),project_id:id});$(`#versions-${id}`).innerHTML=`<label>Phiên bản<select name="backup-${id}"><option value="">Bản hiện tại</option>${r.backups.map(b=>`<option value="${escape(b.id)}">Bản dự phòng · ${escape(new Date(b.created_at*1000).toLocaleString("vi-VN"))}</option>`).join("")}</select></label>${r.backups.length?"":'<p class="muted">Chưa có bản dự phòng.</p>'}`;},
    close:()=>close(),home:()=>home(),"trash-list":()=>home(true),open:e=>openProject(e.dataset.id),
    new:()=>modal("Tạo bộ thời khóa biểu",`<form id="new-form">${fields()}<div class="actions"><button type="submit" class="primary">Tạo bộ lịch</button></div></form>`),
    tab:e=>{currentTab=e.dataset.tab;armed=null;renderProject();},
    "edit-row":e=>editRow(e.dataset.table,Number(e.dataset.row)||null),
    "delete-row":async e=>{if(!confirm("Xóa mục này và dữ liệu liên quan? Bạn sẽ được xem trước ảnh hưởng trước khi lưu."))return;const candidate=cloneBundle();deleteRelated(candidate,e.dataset.table,Number(e.dataset.row));await saveCandidate(candidate);},
    "apply-preview":async e=>{current=await call("apply_preview",{token:e.dataset.token});close();renderProject();notice("Đã lưu dữ liệu trên điện thoại.");},
    "trash-project":async e=>{if(confirm("Đưa bộ lịch vào thùng rác? Có thể khôi phục sau.")){await call("trash",{id:e.dataset.id,revision:Number(e.dataset.revision),action:"trash"});await home();}},
    "restore-project":async e=>{await call("trash",{id:e.dataset.id,revision:Number(e.dataset.revision),action:"restore"});await home(true);},
    "delete-project":async e=>{if(confirm("Xóa vĩnh viễn bộ lịch và mọi bản dự phòng của bộ lịch này trên máy?")){await call("trash",{id:e.dataset.id,revision:Number(e.dataset.revision),action:"delete"});await home(true);}},
    "restore-file":async()=>{const file=await call("open_file");const result=await call("restore_file",file);close();await openProject(result.ids[0]);notice("Đã khôi phục thành bộ lịch mới.");},
    "export-backup":async()=>{const file=await call("export",{id:current.id,kind:"backup"});await call("save_file",file);notice("Đã xuất tệp sao lưu.");},
    "export-excel":async()=>{const file=await call("export",{id:current.id,kind:"excel"});await call("save_file",file);notice("Đã lưu tệp Excel.");},
    clone:async()=>{const result=await call("clone",{id:current.id});await openProject(result.ids[0]);notice("Đã tạo bản sao trên máy.");},
    history:showHistory,undo:async e=>{if(confirm("Khôi phục bản này? Dữ liệu hiện tại sẽ được giữ trong một bản dự phòng mới.")){current=await call("undo",{id:current.id,revision:current.revision,history_id:Number(e.dataset.history)});close();renderProject();}},
    check:async()=>{const report=await call("integrity",{id:current.id});modal("Kiểm tra dữ liệu và lịch",`<p>${escape(report.message)}</p><p>Còn ${report.missing_periods} tiết chưa xếp.</p>${checkDetails(report)}`);},
    "audit-file":auditFile,"import-schedule-file":async e=>{const result=await call("import_schedule_file",{token:e.dataset.token});close();await openProject(result.ids[0]);notice("Đã nhập thành bộ lịch mới trên điện thoại.");},
    slot:slotClick,"arm-place":e=>{armed={action:"place",options:{assignment_id:Number(e.dataset.assignment)}};renderSchedule();},"arm-move":e=>{armed={action:"move",options:{lesson_id:Number(e.dataset.lesson)}};close();renderSchedule();},"cancel-armed":()=>{armed=null;renderSchedule();},
    pin:e=>manual("pin",{lesson_id:Number(e.dataset.lesson)}),"remove-lesson":e=>manual("remove",{lesson_id:Number(e.dataset.lesson)}),
    solve:()=>modal("Xếp thời khóa biểu",`<form id="solver-form"><div class="fields"><label class="wide">Cách xếp<select name="mode"><option value="missing">Giữ lịch hiện tại, xếp phần thiếu</option><option value="rebuild">Giữ tiết ghim, xếp lại phần còn lại</option><option value="full">Xếp lại toàn bộ, bỏ ghim hiện tại</option></select></label><label>Thời gian tìm<select name="seconds"><option value="30">30 giây</option><option value="60">1 phút</option><option value="120">2 phút</option><option value="150">2 phút 30 giây</option></select></label></div><p class="hint">Kết quả được kiểm tra trước khi áp dụng. Bạn có thể hủy để giữ lịch hiện tại.</p><div class="actions"><button type="submit" class="primary">Bắt đầu xếp</button></div></form>`),
    "cancel-solver":e=>call("cancel_solver",{job_id:e.dataset.job}),"apply-solver":async e=>{current=await call("apply_solver",{job_id:e.dataset.job});close();currentTab="schedule";renderProject();notice("Đã lưu kết quả xếp.");},
    "transfer-download":()=>beginTransfer("download"),"transfer-upload":()=>beginTransfer("upload"),"resend-code":sendCode,
    outbox:showOutbox,"retry-upload":async e=>{
      try{await sendStaged(await call("upload_request",{operation_id:e.dataset.operation}));}
      catch(error){if(error.status!==403)throw error;const pending=(await call("pending_uploads")).find(r=>r.id===e.dataset.operation);await beginTransfer("upload",pending);notice("Quyền gửi đã hết hạn. Xác minh lại email để thử lại cùng lượt đồng bộ.");}
    },"discard-upload":async e=>{if(confirm("Bỏ lượt gửi chờ này? Dữ liệu trên điện thoại vẫn được giữ; nếu máy chủ đã nhận, bản online cũng được giữ.")){await call("discard_upload",{operation_id:e.dataset.operation});await showOutbox();}}
  };
  document.addEventListener("click",async event=>{
    const element=event.target.closest("[data-action]");if(!element||element.disabled)return;
    const handler=actions[element.dataset.action];if(!handler)return;
    element.disabled=true;
    try{await handler(element);}catch(error){notice(error.message,true);}finally{element.disabled=false;}
  });
  document.addEventListener("change",event=>{
    if(event.target.id==="schedule-view"){localStorage.setItem("scheduleView",event.target.value);localStorage.removeItem("scheduleTarget");armed=null;renderSchedule();}
    if(event.target.id==="schedule-target"){localStorage.setItem("scheduleTarget",event.target.value);armed=null;renderSchedule();}
  });
  document.addEventListener("input",event=>{if(event.target.name==="code")event.target.value=event.target.value.replace(/\D/g,"").slice(0,6);});
  document.addEventListener("submit",async event=>{
    event.preventDefault();const form=event.target, submit=form.querySelector('[type="submit"]');if(submit?.disabled)return;
    if(submit)submit.disabled=true;
    try{
      const data=new FormData(form);
      if(form.id==="new-form"){
        const result=await call("new",{name:data.get("name").trim(),school_name:data.get("school_name").trim(),days:Number(data.get("days")),sessions:Number(data.get("sessions")),periods_per_session:Number(data.get("periods_per_session"))});close();await openProject(result.ids[0]);
      }else if(form.id==="settings-form"){
        const candidate=cloneBundle();for(const key of ["name","school_name"])candidate.project[key]=data.get(key).trim();for(const key of ["days","sessions","periods_per_session"])candidate.project[key]=Number(data.get(key));candidate.project.blocked_slots_json=JSON.stringify(data.getAll("blocked_slots_json").map(Number));candidate.post_schedule_editing=data.has("editing");await saveCandidate(candidate);
      }else if(form.id==="row-form"){
        const table=form.dataset.table,schema=schemas[table],candidate=cloneBundle(),id=Number(form.dataset.row)||nextId(candidate.tables[table]);
        const old=candidate.tables[table].find(r=>r.id===id),row={...schema.defaults,...old,id};
        for(const [key,,type] of schema.fields){const raw=data.get(key);row[key]=type==="slots"?JSON.stringify(data.getAll(key).map(Number)):type==="number"||type.endsWith("?")||["teachers","classes","subjects","grades"].includes(type)?raw?Number(raw):null:String(raw||"").trim();}
        if(table==="teacher_preferences"&&!row.created_at)row.created_at=new Date().toISOString();
        if(old)candidate.tables[table]=candidate.tables[table].map(r=>r.id===id?row:r);else candidate.tables[table].push(row);
        if(table==="teachers"){
          candidate.tables.teacher_subjects=candidate.tables.teacher_subjects.filter(r=>r.teacher_id!==id);
          for(const subjectId of data.getAll("subject_ids").map(Number))candidate.tables.teacher_subjects.push({id:nextId(candidate.tables.teacher_subjects),teacher_id:id,subject_id:subjectId});
        }
        if(table==="grade_subject_requirements"){
          const classes=new Set(candidate.tables.classes.filter(r=>r.grade_id===row.grade_id).map(r=>r.id));
          candidate.tables.assignments.forEach(a=>{if(classes.has(a.class_id)&&a.subject_id===row.subject_id){a.periods_per_week=row.periods_per_week;a.block_mode=row.block_mode;}});
        }
        await saveCandidate(candidate);
      }else if(form.id==="email-form"){
        transfer.email=data.get("email").trim().toLowerCase();localStorage.setItem("lastEmail",transfer.email);await sendCode();
      }else if(form.id==="code-form"){
        const result=await remote("verify",{challenge_id:transfer.challenge_id,device_secret:transfer.device_secret,code:data.get("code")});transfer.grant=result.grant;transfer.email=result.email;await verifiedChoices();
      }else if(form.id==="download-form"){
        const ids=data.getAll("project").map(Number);if(!ids.length||ids.length>10)throw new Error("Chọn từ 1 đến 10 bộ lịch.");
        const backups=ids.map(id=>data.get(`backup-${id}`)).filter(Boolean);if(backups.length&&ids.length!==1)throw new Error("Chỉ chọn một bộ lịch khi lấy bản dự phòng.");
        const result=await remote("download",{...credentials(),project_ids:ids,backup_id:backups[0]||null});
        await call("import",{items:result.projects.map(p=>({bundle:p.bundle,source:{email:p.email,project_id:p.project_id,revision:p.revision}}))});close();transfer=null;await home();notice("Đã nhập dữ liệu về điện thoại. Có thể tiếp tục dùng offline.");
      }else if(form.id==="upload-form"){
        const asNew=data.get("destination")==="new";
        if(!asNew&&!confirm("Thay thế dữ liệu của bộ lịch online bằng bản trên điện thoại? Máy chủ sẽ giữ bản dự phòng trước khi thay."))return;
        const staged=await call("stage_upload",{id:transfer.projectId,revision:transfer.revision,credentials:credentials(),email:transfer.email,as_new:asNew,confirmed_remote_revision:asNew?null:transfer.original?.revision});
        await sendStaged(staged);
      }else if(form.id==="audit-edit-form"){
        await saveAuditEdits();showAudit();notice("Đã lưu và kiểm tra lại dữ liệu nhận diện.");
      }else if(form.id==="audit-limits-form"){
        readLimitDraft();audit=await call("save_audit_limits",{token:audit.token,limits:limitDraft});showAuditWorkload();
      }else if(form.id==="solver-form"){
        if(data.get("mode")==="full"&&tables().lessons.some(r=>r.locked)&&!confirm("Xếp lại toàn bộ sẽ bỏ các ghim hiện tại khi áp dụng kết quả. Tiếp tục?"))return;
        const result=await call("start_solver",{id:current.id,revision:current.revision,mode:data.get("mode"),seconds:Number(data.get("seconds"))});localStorage.setItem("solverJob",result.job_id);await call("screen_awake",{enabled:true});await pollSolver(result.job_id);
      }
    }catch(error){notice(error.message,true);}finally{if(submit)submit.disabled=false;}
  });
  $("#back").addEventListener("click",()=>home().catch(error=>notice(error.message,true)));
  window.appBack=()=>{if(dialog.open)close();else if(current)home().catch(error=>notice(error.message,true));};
  home().then(async()=>{const job=localStorage.getItem("solverJob");if(job)try{await pollSolver(job);}catch{localStorage.removeItem("solverJob");notice("Lượt xếp trước đã bị ngắt khi ứng dụng dừng. Lịch đã lưu được giữ nguyên; bạn có thể xếp lại.");}}).catch(error=>{main.innerHTML=`<p class="error">${escape(error.message)}</p>`;});
})();
