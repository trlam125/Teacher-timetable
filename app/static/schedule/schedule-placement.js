/* Manual lesson placement and schedule editing actions. */
const pendingLessonPlacements = new Set();
function renderScheduleAfterLessonChange() {
  if (typeof renderScheduleAttemptDetails === "function") renderScheduleAttemptDetails(null);
  const scrollState = captureRefreshScrollState();
  renderSchedule(true);
  renderScheduleCoverage();
  if ($("#statLessons")) $("#statLessons").textContent = data.lessons.length;
  restoreRefreshScrollState(scrollState);
}
function schedulePlacementCellForSlot(slot) {
  const classId = selectedPlacementClassId();
  if (classId != null) {
    const sameClass = document.querySelector(
      `#scheduleGrid .matrix-class-slot[data-slot="${Number(slot)}"][data-class-id="${classId}"]`,
    );
    if (sameClass) return sameClass;
  }
  return document.querySelector(`#scheduleGrid .cell.available[data-slot="${Number(slot)}"]`);
}
function showPlacementConflict(slot, message) {
  const text = message || "Không thể xếp tiết";
  const cell = schedulePlacementCellForSlot(slot);
  if (cell) {
    cell.title = text;
    cell.classList.add("conflict-shake");
    setTimeout(() => cell.classList.remove("conflict-shake"), 600);
  }
  showToast(text, "warning", 3600);
}
// Placement validity is authoritative on the server. The browser only renders
// /placement-options and surfaces the mutation endpoint's validation message.

function buildScheduleAvoidContext() {
  let assignment = null;
  const payload = typeof activeTapAssign !== "undefined" ? activeTapAssign?.payload : null;
  if (payload?.startsWith("assignment:")) {
    assignment = (data.assignments || []).find((row) => row.id === Number(payload.slice(11))) || null;
  } else if (/^\d+$/.test(payload || "")) {
    const lesson = (data.lessons || []).find((row) => row.id === Number(payload));
    if (lesson) {
      assignment = (data.assignments || []).find((row) => row.id === lesson.assignment_id) || null;
    }
  }
  const view = $("#viewType")?.value;
  const entityId = Number($("#viewEntity")?.value);
  const teacherId = assignment?.teacher_id ?? (view === "teacher" ? entityId : null);
  const defaultClassId = assignment?.class_id ?? (view === "class" ? entityId : null);

  const teacher = teacherId != null
    ? (data.teachers || []).find((row) => Number(row.id) === Number(teacherId))
    : null;
  const teacherUnavailable = teacher?.unavailable?.length
    ? new Set(teacher.unavailable.map(Number))
    : null;
  const teacherReason = teacherUnavailable
    ? `Giáo viên ${teacher.name} đã đặt tránh tiết này.`
    : "";

  const gradeById = new Map();
  for (const grade of data.grades || []) {
    if (!grade.blocked_slots?.length) continue;
    gradeById.set(Number(grade.id), {
      reason: `${grade.name} đã khóa tiết này.`,
      blocked: new Set(grade.blocked_slots.map(Number)),
    });
  }

  const classById = new Map();
  for (const schoolClass of data.classes || []) {
    const unavailable = schoolClass.unavailable?.length
      ? new Set(schoolClass.unavailable.map(Number))
      : null;
    const gradeInfo = gradeById.get(Number(schoolClass.grade_id)) || null;
    if (!unavailable && !gradeInfo) continue;
    classById.set(Number(schoolClass.id), {
      unavailable,
      classReason: unavailable ? `Lớp ${schoolClass.name} đã đặt tránh tiết này.` : "",
      gradeInfo,
    });
  }

  return { teacherUnavailable, teacherReason, classById, defaultClassId };
}

function scheduleAvoidReason(slot, cellClassId = null, context = null) {
  const ctx = context || buildScheduleAvoidContext();
  const classId = cellClassId ?? ctx.defaultClassId;
  const classInfo = classId != null ? ctx.classById.get(Number(classId)) : null;
  const hasTeacher = ctx.teacherUnavailable ? ctx.teacherUnavailable.has(slot) : false;
  const hasClass = classInfo?.unavailable ? classInfo.unavailable.has(slot) : false;
  const hasGrade = classInfo?.gradeInfo ? classInfo.gradeInfo.blocked.has(slot) : false;
  if (!hasTeacher && !hasClass && !hasGrade) return "";
  const reasons = [];
  if (hasTeacher) reasons.push(ctx.teacherReason);
  if (hasClass) reasons.push(classInfo.classReason);
  if (hasGrade) reasons.push(classInfo.gradeInfo.reason);
  return reasons.join(" ");
}

function markScheduleAvoidSlots() {
  const grid = document.getElementById("scheduleGrid");
  if (!grid) return;
  const cells = grid.querySelectorAll(".cell.available[data-slot]");
  if (!cells.length) return;
  const ctx = buildScheduleAvoidContext();
  for (const cell of cells) {
    const slot = Number(cell.dataset.slot);
    const cellClassId = cell.dataset.classId ? Number(cell.dataset.classId) : null;
    const reason = scheduleAvoidReason(slot, cellClassId, ctx);
    const prevReason = cell.dataset.avoidReason || "";
    const hasReason = Boolean(reason);
    if (!hasReason && !prevReason && !cell.classList.contains("entity-unavailable-slot")) {
      continue;
    }
    if (hasReason && reason === prevReason && cell.classList.contains("entity-unavailable-slot")) {
      continue;
    }
    cell.classList.toggle("entity-unavailable-slot", hasReason);
    if (hasReason) {
      cell.dataset.avoidReason = reason;
      if (cell.getAttribute("tabindex") !== "0") cell.setAttribute("tabindex", "0");
      if (cell.getAttribute("role") !== "button") cell.setAttribute("role", "button");
      if (cell.getAttribute("aria-label") !== "Tiết tránh. Bấm để xem lý do.") {
        cell.setAttribute("aria-label", "Tiết tránh. Bấm để xem lý do.");
      }
    } else if (prevReason) {
      delete cell.dataset.avoidReason;
      cell.removeAttribute("tabindex");
      cell.removeAttribute("role");
      cell.removeAttribute("aria-label");
    }
  }
}

let placementOptionsRequestSerial = 0;

function clearPlacementTargetState() {
  placementOptionsRequestSerial += 1;
  const workspace = document.querySelector(".workspace");
  workspace?.classList.remove(
    "placement-options-loading",
    "placement-options-ready",
  );
  document
    .querySelectorAll(
      "#scheduleGrid .cell.available.placement-valid-slot, #scheduleGrid .cell.available.placement-invalid-slot",
    )
    .forEach((cell) => {
      cell.classList.remove("placement-valid-slot", "placement-invalid-slot");
      delete cell.dataset.placementInvalidReason;
    });
}

// In the class matrix every displayed class shares the same slot number.
// Placement must target the selected assignment's class, never another column.
function selectedPlacementClassId() {
  const payload = typeof activeTapAssign !== "undefined" ? activeTapAssign?.payload : null;
  if (!payload) return null;
  const assignmentId = payload.startsWith("assignment:")
    ? Number(payload.slice("assignment:".length))
    : Number((data.lessons || []).find((lesson) => Number(lesson.id) === Number(payload))?.assignment_id);
  const assignment = (data.assignments || []).find((item) => Number(item.id) === assignmentId);
  return assignment ? Number(assignment.class_id) : null;
}
function matrixCellAcceptsPlacement(cell) {
  const classId = cell?.dataset?.classId;
  return !classId || selectedPlacementClassId() === Number(classId);
}

function applyPlacementTargetOptions(validSlots, message = "") {
  const valid = validSlots instanceof Set ? validSlots : new Set(validSlots || []);
  const workspace = document.querySelector(".workspace");
  workspace?.classList.remove("placement-options-loading");
  workspace?.classList.add("placement-options-ready");
  const grid = document.getElementById("scheduleGrid");
  if (!grid) return;
  const matrix = grid.querySelector(".class-matrix-timetable");
  const targetClassId = matrix ? selectedPlacementClassId() : null;
  if (matrix && targetClassId != null) {
    grid
      .querySelectorAll(".cell.available.placement-valid-slot, .cell.available.placement-invalid-slot")
      .forEach((cell) => {
        if (Number(cell.dataset.classId) !== targetClassId) {
          cell.classList.remove("placement-valid-slot", "placement-invalid-slot");
          delete cell.dataset.placementInvalidReason;
        }
      });
    const invalidFallback = message || "Ô này không hợp lệ với các ràng buộc hiện tại.";
    grid
      .querySelectorAll(`.matrix-class-slot[data-class-id="${targetClassId}"]`)
      .forEach((cell) => {
        const slot = Number(cell.dataset.slot);
        const allowed = valid.has(slot);
        cell.classList.toggle("placement-valid-slot", allowed);
        cell.classList.toggle("placement-invalid-slot", !allowed);
        if (!allowed) cell.dataset.placementInvalidReason = invalidFallback;
        else delete cell.dataset.placementInvalidReason;
      });
    return;
  }
  grid
    .querySelectorAll(".cell.available[data-slot]")
    .forEach((cell) => {
      const slot = Number(cell.dataset.slot);
      const allowed = valid.has(slot) && matrixCellAcceptsPlacement(cell);
      cell.classList.toggle("placement-valid-slot", allowed);
      cell.classList.toggle("placement-invalid-slot", !allowed);
      if (!allowed) {
        cell.dataset.placementInvalidReason =
          !matrixCellAcceptsPlacement(cell)
            ? "Chỉ có thể xếp tiết vào cột của lớp đã phân công."
            : message || "Ô này không hợp lệ với các ràng buộc hiện tại.";
      } else {
        delete cell.dataset.placementInvalidReason;
      }
    });
}

async function loadPlacementOptionsForTap(payload, moveScope = null) {
  if (window.READ_ONLY || !payload || payload.startsWith("scheduled-assignment:"))
    return null;
  if (!activeTapAssign || activeTapAssign.payload !== payload) return null;

  const isNew = payload.startsWith("assignment:");
  const rawId = isNew ? payload.slice("assignment:".length) : payload;
  if (!/^\d+$/.test(rawId)) return null;

  const requestId = ++placementOptionsRequestSerial;
  activeTapAssign.placementLoading = true;
  activeTapAssign.validSlots = null;
  activeTapAssign.placementMessage = "";
  if (typeof renderTapAssignBar === "function") renderTapAssignBar();
  const workspace = document.querySelector(".workspace");
  workspace?.classList.remove("placement-options-ready");
  workspace?.classList.add("placement-options-loading");
  document
    .querySelectorAll(
      "#scheduleGrid .cell.available.placement-valid-slot, #scheduleGrid .cell.available.placement-invalid-slot",
    )
    .forEach((cell) =>
      cell.classList.remove("placement-valid-slot", "placement-invalid-slot"),
    );

  const body = isNew
    ? { assignment_id: Number(rawId) }
    : { lesson_id: Number(rawId), move_scope: moveScope || "group" };

  try {
    const response = await fetch(`/api/projects/${PROJECT_ID}/placement-options`, {
      method: "POST",
      headers: operationHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    });
    const result = await readApiResponse(response);
    if (
      requestId !== placementOptionsRequestSerial ||
      !activeTapAssign ||
      activeTapAssign.payload !== payload
    )
      return null;

    activeTapAssign.placementLoading = false;
    if (!response.ok) {
      const message = apiErrorMessage(
        result,
        "Không thể kiểm tra các ô có thể xếp.",
      );
      activeTapAssign.validSlots = new Set();
      activeTapAssign.placementMessage = message;
      applyPlacementTargetOptions(activeTapAssign.validSlots, message);
      if (typeof renderTapAssignBar === "function") renderTapAssignBar();
      showToast(message, "error", 4200);
      return null;
    }

    const validSlots = new Set(
      (result.valid_slots || []).map(Number).filter(Number.isInteger),
    );
    activeTapAssign.validSlots = validSlots;
    activeTapAssign.placementMessage = String(result.message || "");
    activeTapAssign.groupSize = Number(result.group_size || 1);
    activeTapAssign.moveScope = isNew
      ? activeTapAssign.moveScope
      : result.move_scope || moveScope || "group";
    applyPlacementTargetOptions(validSlots, activeTapAssign.placementMessage);
    if (typeof renderTapAssignBar === "function") renderTapAssignBar();
    if (!validSlots.size && activeTapAssign.placementMessage) {
      showToast(activeTapAssign.placementMessage, "warning", 3600);
    }
    return result;
  } catch (error) {
    if (
      requestId !== placementOptionsRequestSerial ||
      !activeTapAssign ||
      activeTapAssign.payload !== payload
    )
      return null;
    activeTapAssign.placementLoading = false;
    const message = requestFailureMessage(
      error,
      "Mất kết nối. Chưa thể kiểm tra vị trí xếp.",
    );
    activeTapAssign.validSlots = new Set();
    activeTapAssign.placementMessage = message;
    applyPlacementTargetOptions(activeTapAssign.validSlots, message);
    if (typeof renderTapAssignBar === "function") renderTapAssignBar();
    showToast(message, "error", 4200);
    return null;
  }
}

async function placeLessonPayload(raw, slot) {
  if (window.READ_ONLY || !raw || pendingLessonPlacements.size) return false;
  const numericSlot = Number(slot);
  const isNew = raw.startsWith("assignment:");
  const rawId = isNew ? raw.slice("assignment:".length) : raw;
  if (!/^\d+$/.test(rawId)) return false;

  const id = Number(rawId);
  let assignment = null;
  let lesson = null;
  if (isNew) {
    assignment = data.assignments.find((item) => Number(item.id) === id);
    if (!assignment) return false;
  } else {
    lesson = data.lessons.find((item) => Number(item.id) === id);
    if (!lesson || lesson.locked) return false;
    assignment = data.assignments.find(
      (item) => Number(item.id) === Number(lesson.assignment_id),
    );
    if (!assignment) return false;
  }

  const selectedState =
    activeTapAssign && activeTapAssign.payload === raw ? activeTapAssign : null;
  if (selectedState?.placementLoading) {
    showToast("Đang kiểm tra các ô có thể xếp…", "info", 1800);
    return false;
  }
  if (selectedState?.validSlots instanceof Set && !selectedState.validSlots.has(numericSlot)) {
    const message =
      schedulePlacementCellForSlot(numericSlot)?.dataset.placementInvalidReason ||
      selectedState.placementMessage ||
      "Ô này không hợp lệ với các ràng buộc hiện tại.";
    showPlacementConflict(numericSlot, message);
    return false;
  }

  const moveScope =
    !isNew && assignment.block_mode === "required_double" ? "group" : "single";

  if (!isNew) {
    const currentStart =
      moveScope === "group"
        ? Math.min(
          ...requiredDoubleBlockLessons(id).map((item) => Number(item.slot)),
        )
        : Number(lesson.slot);
    if (Number.isFinite(currentStart) && currentStart === numericSlot) return false;
  }

  const endpoint = isNew
    ? `/api/projects/${PROJECT_ID}/lessons`
    : `/api/projects/${PROJECT_ID}/move`;
  const payload = isNew
    ? { assignment_id: id, slot: numericSlot }
    : { lesson_id: id, slot: numericSlot, move_scope: moveScope };

  pendingLessonPlacements.add(raw);
  try {
    const r = await fetch(endpoint, {
      method: "POST",
      headers: operationHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    const j = await readApiResponse(r);
    if (!r.ok) {
      showPlacementConflict(numericSlot, apiErrorMessage(j, "Không thể xếp tiết"));
      return false;
    }

    // Chỉ cập nhật giao diện sau khi máy chủ đã chấp nhận. Danh sách ô hợp lệ
    // và trạng thái required_double đều do máy chủ tính, nên giao diện không
    // duy trì một bộ luật xếp lịch thứ hai.
    if (j.schedule_validation) {
      data.schedule_validation = j.schedule_validation;
    }
    if (isNew) {
      if (Array.isArray(j.added_lessons) && j.added_lessons.length) {
        data.lessons.push(...j.added_lessons);
      } else {
        data.lessons.push({
          id: Number(j.id),
          assignment_id: id,
          slot: numericSlot,
          block_id: j.block_id || null,
          locked: false,
        });
      }
    } else {
      const removed = new Set((j.removed_ids || []).map(Number));
      data.lessons = data.lessons.filter((item) => !removed.has(Number(item.id)));
      data.lessons.push(...(j.moved_lessons || []));
    }
    renderScheduleAfterLessonChange();

    try {
      await refresh(true, ["lessons"]);
    } catch (refreshError) {
      const refreshMessage =
        refreshError?.message || requestFailureMessage(refreshError);
      showToast(
        `Đã lưu thay đổi nhưng chưa thể đồng bộ lại dữ liệu: ${refreshMessage}`,
        "warning",
        5000,
      );
    }

    // Giữ thanh "Đang xếp" cho tới khi trình duyệt đã có ít nhất một lần
    // vẽ giao diện lịch mới. Sau đó finishTapAssignToSchedule mới đóng thanh.
    await new Promise((resolve) =>
      requestAnimationFrame(() => setTimeout(resolve, 0)),
    );
    return true;
  } catch (error) {
    showPlacementConflict(numericSlot, requestFailureMessage(error));
    return false;
  } finally {
    pendingLessonPlacements.delete(raw);
  }
}
async function removeLesson(id) {
  setTrayActionStatus("loading", "Đang đưa tiết về khay…");
  try {
    const r = await fetch(`/api/projects/${PROJECT_ID}/lessons/${id}`, {
      method: "DELETE",
      headers: operationHeaders(),
    });
    const j = await readApiResponse(r);
    if (r.ok) {
      await refreshAfterSuccessfulMutation(
        ["lessons"],
        "Đã đưa tiết về khay. Hãy tải lại trang để xem.",
      );
      setTrayActionStatus("success", j.message || "Đã đưa tiết về khay", 1800);
      return true;
    }
    setTrayActionStatus("error", apiErrorMessage(j, "Không thể gỡ tiết"), 3600);
    return false;
  } catch (error) {
    setTrayActionStatus(
      "error",
      requestFailureMessage(
        error,
        "Mất kết nối. Chưa thể đưa tiết về khay.",
      ),
      3600,
    );
    return false;
  }
}
async function setFixed(assignmentId, slot, button) {
  const original = button?.innerHTML || lessonActionIcon("pin");
  if (button) {
    button.disabled = true;
    button.textContent = "…";
  }
  try {
    const r = await fetch(`/api/projects/${PROJECT_ID}/fixed`, {
      method: "POST",
      headers: operationHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ assignment_id: assignmentId, slot }),
    });
    const j = await readApiResponse(r);
    if (r.ok) {
      const refreshed = await refreshAfterSuccessfulMutation(
        ["lessons"],
        "Đã cố định tiết. Hãy tải lại trang để xem.",
      );
      if (!refreshed && button?.isConnected) {
        button.innerHTML = lessonActionIcon("pin");
        button.classList.add("is-pinned");
        button.setAttribute("aria-pressed", "true");
        button.title = "Đã cố định. Hãy tải lại trang để xem.";
        button.setAttribute("aria-label", button.title);
        button.disabled = true;
      }
    } else {
      restoreTransientActionButton(
        button,
        original,
        apiErrorMessage(j, "Không thể cố định tiết"),
      );
    }
  } catch (error) {
    restoreTransientActionButton(button, original, requestFailureMessage(error));
  }
}
async function unfixGroup(assignmentId, slot, button) {
  const original = button?.innerHTML || lessonActionIcon("pin");
  if (button) {
    button.disabled = true;
    button.textContent = "…";
  }
  try {
    const r = await fetch(
      `/api/projects/${PROJECT_ID}/fixed/${assignmentId}/${slot}`,
      { method: "DELETE", headers: operationHeaders() },
    );
    const j = await readApiResponse(r);
    if (r.ok) {
      const refreshed = await refreshAfterSuccessfulMutation(
        ["lessons"],
        "Đã bỏ cố định. Hãy tải lại trang để xem.",
      );
      if (!refreshed && button?.isConnected) {
        button.innerHTML = lessonActionIcon("pin");
        button.classList.remove("is-pinned");
        button.setAttribute("aria-pressed", "false");
        button.title = "Đã bỏ cố định. Hãy tải lại trang để xem.";
        button.setAttribute("aria-label", button.title);
        button.disabled = true;
      }
    } else {
      restoreTransientActionButton(
        button,
        original,
        apiErrorMessage(j, "Không thể bỏ cố định"),
      );
    }
  } catch (error) {
    restoreTransientActionButton(button, original, requestFailureMessage(error));
  }
}
async function returnAssignmentToTray(id) {
  setTrayActionStatus("loading", "Đang đưa các tiết chưa cố định về khay…");
  try {
    const r = await fetch(
      `/api/projects/${PROJECT_ID}/assignments/${id}/lessons`,
      { method: "DELETE", headers: operationHeaders() },
    );
    const j = await readApiResponse(r);
    if (!r.ok) {
      setTrayActionStatus(
        "error",
        apiErrorMessage(j, "Không thể đưa phân công về khay"),
        3600,
      );
      return false;
    }

    await refreshAfterSuccessfulMutation(
      ["lessons"],
      "Đã đưa các tiết chưa cố định về khay. Hãy tải lại trang để xem.",
    );
    setTrayActionStatus(
      "success",
      j.message || `Đã đưa ${Number(j.removed) || 0} tiết chưa cố định về khay.`,
      2600,
    );
    return true;
  } catch (error) {
    setTrayActionStatus(
      "error",
      requestFailureMessage(
        error,
        "Mất kết nối. Chưa thể đưa phân công về khay.",
      ),
      3600,
    );
    return false;
  }
}

async function returnAllToTray(button) {
  if (
    !(await confirmAction(
      "Đưa toàn bộ tiết chưa cố định về khay? Các tiết đã cố định sẽ được giữ nguyên. Phân công và số tiết/tuần không thay đổi.",
      { title: "Đưa lịch về khay", confirmText: "Đưa về khay" },
    ))
  )
    return;
  setInlineActionState(button, "loading", {
    idle: "Đưa tiết về khay",
    loading: "Đang đưa về khay...",
  });
  try {
    const r = await fetch(`/api/projects/${PROJECT_ID}/lessons`, {
      method: "DELETE",
      headers: operationHeaders(),
    });
    const j = await readApiResponse(r);
    if (r.ok) {
      await refreshAfterSuccessfulMutation(
        ["lessons"],
        "Đã đưa các tiết về khay. Hãy tải lại trang để xem.",
      );
      setInlineActionState(
        button,
        "success",
        { idle: "Đưa tiết về khay", success: "Đã đưa về khay" },
        1800,
      );
      showToast(
        j.message || "Đã đưa các tiết chưa cố định về khay.",
        "success",
        2600,
      );
    } else {
      setInlineActionState(
        button,
        "error",
        { idle: "Đưa tiết về khay", error: "Chưa đưa được" },
        2200,
      );
      showToast(
        apiErrorMessage(j, "Không thể đưa lịch về khay."),
        "error",
        5000,
      );
    }
  } catch (error) {
    setInlineActionState(
      button,
      "error",
      { idle: "Đưa tiết về khay", error: "Chưa hoàn tất" },
      2200,
    );
    showToast(requestFailureMessage(error), "error", 5000);
  }
}
async function returnPayloadToTray(raw) {
  if (window.READ_ONLY || !raw || raw.startsWith("assignment:")) return false;
  if (raw.startsWith("scheduled-assignment:")) {
    return returnAssignmentToTray(Number(raw.split(":")[1]));
  }
  if (/^\d+$/.test(raw)) return removeLesson(Number(raw));
  return false;
}
