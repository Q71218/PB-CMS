const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwDMvl8S9aR_kjMpiYDK7ww610Fc58gnFtztDdvnPBvDlWq2gJlkuAXdD9rGy74k_IW/exec';

const QUICK_NOTES = ['正手穩定', '反拍進步', '截擊加強', '發球過淺', '步伐積極'];

let state = {
  apiUrl: '',
  venueCode: '',
  token: '',
  role: '',
  displayName: '',
  venueName: '',
  payMode: 'new',
  stuDirFilter: 'ACTIVE',
  selectedSchIdx: 0,
  scheduledDates: [],
  schedules: [],
  allStudents: [],
  activeRoster: [],
  attendanceMap: {},
  noteMap: {},
  openNoteMap: {} // 控制哪張卡片展開備註欄
};

window.addEventListener('DOMContentLoaded', function() {
  const defaultValid = DEFAULT_API_URL && DEFAULT_API_URL.startsWith('http');
  const savedUrl = defaultValid ? DEFAULT_API_URL : (localStorage.getItem('pb_api_url') || '');
  document.getElementById('apiUrlInput').value = savedUrl;
  if (!savedUrl) document.getElementById('apiConfigBox').classList.remove('hidden');

  const params = new URLSearchParams(window.location.search);
  const urlVenue = (params.get('venue') || params.get('v') || '').trim().toUpperCase();
  const savedVenue = (localStorage.getItem('pb_last_venue') || '').trim().toUpperCase();

  if (urlVenue) {
    document.getElementById('venueCodeInput').value = urlVenue;
    document.getElementById('venueInputGroup').classList.add('hidden');
    const tip = document.getElementById('venueParamTip');
    tip.textContent = `場館：${urlVenue}`;
    tip.classList.remove('hidden');
  } else if (savedVenue) {
    document.getElementById('venueCodeInput').value = savedVenue;
  }

  const today = getLocalDateStr(0);
  document.getElementById('attDateInput').value = today;
  document.getElementById('schStartDate').value = today;
  document.getElementById('singleAddDate').value = today;
  document.getElementById('leaveDateInput').value = getLocalDateStr(1);
});

function toggleApiConfig() {
  document.getElementById('apiConfigBox').classList.toggle('hidden');
}

function getLocalDateStr(addDays) {
  const d = new Date(Date.now() + addDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 清理時間顯示（避免試算表回傳 Sat Dec 30 1899 10:00:00...）
function cleanTimeLabel(raw) {
  const s = String(raw || '').trim();
  const match = s.match(/(\d{1,2}:\d{2})/);
  return match ? match[1] : s;
}

function showMsg(elId, text, isError) {
  const el = document.getElementById(elId);
  el.textContent = text;
  el.className = 'msg ' + (isError ? 'msg-err' : 'msg-ok');
  el.classList.remove('hidden');
}

function hideMsg(elId) {
  document.getElementById(elId).classList.add('hidden');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function callApi(apiUrl, bodyObj) {
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(bodyObj)
  });
  return await res.json();
}

function copyVenueShareLink() {
  const baseUrl = window.location.origin + window.location.pathname;
  const shareUrl = `${baseUrl}?venue=${encodeURIComponent(state.venueCode)}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(shareUrl).then(() => showMsg('appMsg', `已複製：${shareUrl}`, false));
  } else {
    prompt('請複製專屬網址：', shareUrl);
  }
}

async function doLogin() {
  hideMsg('loginMsg');
  const apiUrl = document.getElementById('apiUrlInput').value.trim();
  const venueCode = document.getElementById('venueCodeInput').value.trim().toUpperCase();
  const account = document.getElementById('accountInput').value.trim();
  const pin = document.getElementById('pinInput').value.trim();

  if (!apiUrl || !venueCode || !account || !pin) {
    showMsg('loginMsg', '請填寫完整登入資訊', true);
    return;
  }

  const btn = document.getElementById('loginBtn');
  btn.disabled = true;
  btn.textContent = '登入中...';

  try {
    const data = await callApi(apiUrl, {
      action: 'login',
      venueCode: venueCode,
      payload: { account: account, pin: pin }
    });

    if (!data.ok) {
      showMsg('loginMsg', data.message || '登入失敗', true);
      return;
    }

    localStorage.setItem('pb_api_url', apiUrl);
    localStorage.setItem('pb_last_venue', data.venueCode);

    state.apiUrl = apiUrl;
    state.venueCode = data.venueCode;
    state.token = data.token;
    state.role = data.user.role;
    state.displayName = data.user.displayName;
    state.venueName = data.venueName || data.venueCode;

    document.getElementById('loginCard').classList.add('hidden');
    document.getElementById('appCard').classList.remove('hidden');
    document.getElementById('venueTitle').textContent = state.venueName;

    const roleLabel = state.role === 'Admin' ? '場館' : (state.role === 'Coach' ? '教練' : '學員');
    document.getElementById('userBadge').textContent = roleLabel;
    document.getElementById('welcomeText').textContent = state.displayName;

    document.getElementById('adminView').classList.add('hidden');
    document.getElementById('attendanceView').classList.add('hidden');
    document.getElementById('studentView').classList.add('hidden');

    if (state.role === 'Admin') {
      document.getElementById('adminView').classList.remove('hidden');
      switchAdminTab('enroll');
      await loadDaySchedule();
    } else if (state.role === 'Coach') {
      document.getElementById('attendanceView').classList.remove('hidden');
      await loadDaySchedule();
    } else {
      document.getElementById('studentView').classList.remove('hidden');
      switchStudentTab('leave');
      await loadStudentStatus();
    }
  } catch (err) {
    showMsg('loginMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = '登入';
  }
}

function doLogout() {
  state.token = '';
  state.role = '';
  hideMsg('appMsg');
  document.getElementById('appCard').classList.add('hidden');
  document.getElementById('loginCard').classList.remove('hidden');
}

// ================= 場館管理員功能 =================
function switchAdminTab(tab) {
  hideMsg('appMsg');
  document.getElementById('navEnroll').classList.toggle('active', tab === 'enroll');
  document.getElementById('navStudents').classList.toggle('active', tab === 'students');
  document.getElementById('navAtt').classList.toggle('active', tab === 'att');
  document.getElementById('navCoach').classList.toggle('active', tab === 'coach');

  document.getElementById('adminEnrollTab').classList.toggle('hidden', tab !== 'enroll');
  document.getElementById('adminStudentsTab').classList.toggle('hidden', tab !== 'students');
  document.getElementById('attendanceView').classList.toggle('hidden', tab !== 'att');
  document.getElementById('adminCoachTab').classList.toggle('hidden', tab !== 'coach');

  if (tab === 'students') renderStudentDirectory();
}

function isStudentEnded_(stu) {
  const st = String(stu.status || 'ACTIVE').trim().toUpperCase();
  const rem = Number(stu.remaining_lessons ?? 0);
  return st === 'ENDED' || st === 'CLOSED' || rem <= 0;
}

function setStudentDirFilter(filter) {
  state.stuDirFilter = filter;
  document.getElementById('stuFilterActiveBtn').classList.toggle('active', filter === 'ACTIVE');
  document.getElementById('stuFilterEndedBtn').classList.toggle('active', filter === 'ENDED');
  renderStudentDirectory();
}

function renderStudentDirectory() {
  const activeList = state.allStudents.filter(s => !isStudentEnded_(s));
  const endedList = state.allStudents.filter(s => isStudentEnded_(s));

  document.getElementById('countActive').textContent = activeList.length;
  document.getElementById('countEnded').textContent = endedList.length;

  const keyword = (document.getElementById('stuSearchInput').value || '').trim().toLowerCase();
  const sourceList = state.stuDirFilter === 'ACTIVE' ? activeList : endedList;

  const filtered = sourceList.filter(s => {
    if (!keyword) return true;
    const text = `${s.student_id || ''} ${s.name || ''} ${s.phone || ''} ${s.class_group || ''}`.toLowerCase();
    return text.includes(keyword);
  });

  const box = document.getElementById('studentDirectoryList');
  if (filtered.length === 0) {
    box.innerHTML = `<div class="student-item muted">目前無符合資料</div>`;
    return;
  }

  box.innerHTML = filtered.map(s => {
    const sid = String(s.student_id || '');
    const name = escapeHtml(s.name || sid);
    const phone = String(s.phone || '').trim();
    const group = escapeHtml(s.class_group || '未分班');
    const purchased = Number(s.purchased_lessons ?? 0);
    const attended = Number(s.attended_lessons ?? 0);
    const remain = Number(s.remaining_lessons ?? 0);
    const unpaid = Number(s.unpaid_amount ?? 0);
    const ended = isStudentEnded_(s);

    const tagClass = ended ? 'remain-ended' : (remain <= 1 ? 'remain-low' : '');
    const nextActionStatus = ended ? 'ACTIVE' : 'ENDED';
    const nextActionLabel = ended ? '恢復進行' : '設為結束';

    return `
      <div class="student-item">
        <div class="student-head">
          <div>
            <div class="student-name">${name} <span class="muted">${group}</span></div>
            <div class="muted">已上 ${attended} / 總購 ${purchased} 堂</div>
          </div>
          <div class="head-right">
            ${unpaid > 0 ? `<span class="unpaid-tag">欠 $${unpaid}</span>` : ''}
            <span class="remain-tag ${tagClass}">剩 ${remain} 堂</span>
          </div>
        </div>
        <div class="dir-actions">
          ${phone
            ? `<a class="phone-link" href="tel:${escapeHtml(phone)}">📞 ${escapeHtml(phone)}</a>`
            : `<span class="muted">無電話</span>`}
          <div>
            <button type="button" class="btn-sm" onclick="quickRenewStudent('${escapeHtml(sid)}')">＋ 續購</button>
            <button type="button" class="btn-sm" onclick="changeStudentStatus('${escapeHtml(sid)}', '${nextActionStatus}')">${nextActionLabel}</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function quickRenewStudent(sid) {
  switchAdminTab('enroll');
  setPayMode('existing');
  document.getElementById('payStudentSelect').value = sid;
}

async function changeStudentStatus(sid, nextStatus) {
  hideMsg('appMsg');
  try {
    const data = await callApi(state.apiUrl, {
      action: 'setStudentStatus',
      venueCode: state.venueCode,
      token: state.token,
      payload: { studentId: sid, status: nextStatus }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '更新失敗', true);
      return;
    }
    await loadDaySchedule();
    renderStudentDirectory();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

function setPayMode(mode) {
  state.payMode = mode;
  document.getElementById('modeNewBtn').classList.toggle('active', mode === 'new');
  document.getElementById('modeExistBtn').classList.toggle('active', mode === 'existing');
  document.getElementById('newStudentBox').classList.toggle('hidden', mode !== 'new');
  document.getElementById('existingStudentBox').classList.toggle('hidden', mode !== 'existing');
}

function applyPlan(name, lessons, fee) {
  document.getElementById('payPlanInput').value = name;
  document.getElementById('payAddLessons').value = lessons;
  document.getElementById('payAmountDue').value = fee;
  document.getElementById('payAmountPaid').value = fee;
}

function toggleWeekday(btn) {
  btn.classList.toggle('active');
}

function generateScheduleDates() {
  const startStr = document.getElementById('schStartDate').value;
  const count = Number(document.getElementById('payAddLessons').value || 0);
  if (!startStr || count <= 0) {
    showMsg('appMsg', '請設定首堂日期與堂數', true);
    return;
  }

  const activeDays = Array.from(document.querySelectorAll('#weekdayChips .chip.active'))
    .map(el => Number(el.getAttribute('data-day')));

  if (activeDays.length === 0) {
    showMsg('appMsg', '請選擇每週上課日', true);
    return;
  }

  const result = [];
  let cursor = new Date(startStr + 'T12:00:00');
  let guard = 0;

  while (result.length < count && guard < 365) {
    if (activeDays.includes(cursor.getDay())) {
      const ds = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      result.push(ds);
    }
    cursor = new Date(cursor.getTime() + 86400000);
    guard++;
  }

  state.scheduledDates = result;
  renderScheduledTags();
  hideMsg('appMsg');
}

function addSingleScheduleDate() {
  const d = document.getElementById('singleAddDate').value;
  if (!d) return;
  if (!state.scheduledDates.includes(d)) {
    state.scheduledDates.push(d);
    state.scheduledDates.sort();
    renderScheduledTags();
  }
}

function removeScheduleDate(dateStr) {
  state.scheduledDates = state.scheduledDates.filter(d => d !== dateStr);
  renderScheduledTags();
}

function renderScheduledTags() {
  const box = document.getElementById('scheduledDateTags');
  box.innerHTML = state.scheduledDates.map(d => `
    <span class="date-tag">
      ${d.slice(5)}
      <button type="button" onclick="removeScheduleDate('${d}')">×</button>
    </span>
  `).join('');
}

async function submitPayment() {
  hideMsg('appMsg');
  const isNew = state.payMode === 'new';
  const payload = {
    isNewStudent: isNew,
    studentId: isNew ? '' : document.getElementById('payStudentSelect').value,
    studentName: document.getElementById('newStuName').value.trim(),
    phone: document.getElementById('newStuPhone').value.trim(),
    classGroup: document.getElementById('newStuGroup').value.trim(),
    createLogin: document.getElementById('createLoginCheck').checked,
    studentPin: document.getElementById('newStuPin').value.trim(),
    planName: document.getElementById('payPlanInput').value.trim(),
    addLessons: Number(document.getElementById('payAddLessons').value || 0),
    amountDue: Number(document.getElementById('payAmountDue').value || 0),
    amountPaid: Number(document.getElementById('payAmountPaid').value || 0),
    paymentMethod: document.getElementById('payMethodSelect').value,
    note: document.getElementById('payNoteInput').value.trim(),
    timeSlot: cleanTimeLabel(document.getElementById('schTimeSlot').value) || '10:00',
    scheduledDates: state.scheduledDates
  };

  const btn = document.getElementById('submitPayBtn');
  btn.disabled = true;
  btn.textContent = '處理中...';

  try {
    const data = await callApi(state.apiUrl, {
      action: 'recordPayment',
      venueCode: state.venueCode,
      token: state.token,
      payload: payload
    });

    if (!data.ok) {
      showMsg('appMsg', data.message || '登記失敗', true);
      return;
    }

    document.getElementById('newStuName').value = '';
    document.getElementById('newStuPhone').value = '';
    document.getElementById('payNoteInput').value = '';
    state.scheduledDates = [];
    renderScheduledTags();

    await loadDaySchedule();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = '確認報名並排課';
  }
}

async function createCoachAccount() {
  hideMsg('appMsg');
  const account = document.getElementById('coachAccInput').value.trim();
  const pin = document.getElementById('coachPinInput').value.trim();
  const displayName = document.getElementById('coachNameInput').value.trim() || account;
  const assignedClasses = document.getElementById('coachClassesInput').value.trim() || 'ALL';

  const btn = document.getElementById('createCoachBtn');
  btn.disabled = true;

  try {
    const data = await callApi(state.apiUrl, {
      action: 'createCoachAccount',
      venueCode: state.venueCode,
      token: state.token,
      payload: { account, pin, displayName, assignedClasses }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '建立失敗', true);
      return;
    }
    document.getElementById('coachAccInput').value = '';
    document.getElementById('coachNameInput').value = '';
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ================= 極簡點名板 =================
function shiftAttDate(offsetDays) {
  if (offsetDays === 0) {
    document.getElementById('attDateInput').value = getLocalDateStr(0);
  } else {
    const cur = document.getElementById('attDateInput').value || getLocalDateStr(0);
    const d = new Date(new Date(cur + 'T12:00:00').getTime() + offsetDays * 86400000);
    document.getElementById('attDateInput').value =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  loadDaySchedule();
}

function toggleWalkinBox() {
  document.getElementById('walkinBox').classList.toggle('hidden');
}

async function loadDaySchedule() {
  hideMsg('appMsg');
  const classDate = document.getElementById('attDateInput').value;
  const listEl = document.getElementById('rosterList');
  listEl.innerHTML = '<div class="muted">讀取中...</div>';

  try {
    const data = await callApi(state.apiUrl, {
      action: 'getDaySchedule',
      venueCode: state.venueCode,
      token: state.token,
      payload: { classDate }
    });

    if (!data.ok) {
      listEl.innerHTML = '';
      showMsg('appMsg', data.message || '讀取失敗', true);
      return;
    }

    state.schedules = data.schedules || [];
    state.allStudents = data.allStudents || [];

    const stuOptions = state.allStudents.map(s => {
      const sid = escapeHtml(s.student_id);
      const name = escapeHtml(s.name);
      const rem = Number(s.remaining_lessons ?? 0);
      return `<option value="${sid}">${name}（剩 ${rem} 堂）</option>`;
    }).join('');

    document.getElementById('payStudentSelect').innerHTML = stuOptions || '<option value="">尚無學員</option>';
    document.getElementById('walkinStudentSelect').innerHTML = '<option value="">選擇學員...</option>' + stuOptions;

    if (state.role === 'Admin') renderStudentDirectory();

    state.selectedSchIdx = 0;
    renderScheduleTabs();
    selectScheduleTab(0);
  } catch (err) {
    listEl.innerHTML = '';
    showMsg('appMsg', '讀取錯誤：' + err.message, true);
  }
}

function renderScheduleTabs() {
  const box = document.getElementById('scheduleTabs');
  if (state.schedules.length === 0) {
    box.innerHTML = `<span class="muted">本日無排課場次</span>`;
    return;
  }

  box.innerHTML = state.schedules.map((sch, idx) => {
    const cleanSlot = cleanTimeLabel(sch.timeSlot);
    const activeCls = idx === state.selectedSchIdx ? 'active' : '';
    return `
      <button type="button" class="sch-tab ${activeCls}" onclick="selectScheduleTab(${idx})">
        ${escapeHtml(cleanSlot)} ${escapeHtml(sch.classGroup)} (${sch.students.length})
      </button>
    `;
  }).join('');
}

function selectScheduleTab(idx) {
  state.selectedSchIdx = idx;
  renderScheduleTabs();

  state.attendanceMap = {};
  state.noteMap = {};
  state.openNoteMap = {};

  if (idx >= 0 && state.schedules[idx]) {
    state.activeRoster = [...state.schedules[idx].students];
  } else {
    state.activeRoster = [];
  }

  state.activeRoster.forEach(s => {
    const sid = String(s.student_id || '');
    state.attendanceMap[sid] = s.hasLeaveToday ? 'LEAVE' : 'PRESENT';
    state.noteMap[sid] = s.hasLeaveToday ? '已線上請假' : '';
    state.openNoteMap[sid] = Boolean(s.hasLeaveToday);
  });

  renderRoster();
}

function addWalkinStudent() {
  const sid = document.getElementById('walkinStudentSelect').value;
  if (!sid) return;
  if (state.activeRoster.some(s => String(s.student_id) === sid)) return;

  const found = state.allStudents.find(s => String(s.student_id) === sid);
  if (!found) return;

  state.activeRoster.push({
    student_id: found.student_id,
    name: found.name,
    class_group: found.class_group,
    remaining_lessons: Number(found.remaining_lessons || 0),
    unpaid_amount: Number(found.unpaid_amount || 0),
    hasLeaveToday: false
  });
  state.attendanceMap[sid] = 'PRESENT';
  state.noteMap[sid] = '';
  state.openNoteMap[sid] = false;
  renderRoster();
}

function setAttendanceStatus(sid, status) {
  state.attendanceMap[sid] = status;
  renderRoster();
}

function toggleNoteDrawer(sid) {
  state.openNoteMap[sid] = !state.openNoteMap[sid];
  renderRoster();
}

function setStudentNote(sid, value) {
  state.noteMap[sid] = value;
}

function appendQuickNote(sid, tag) {
  const cur = (state.noteMap[sid] || '').trim();
  state.noteMap[sid] = cur ? `${cur}、${tag}` : tag;
  renderRoster();
}

function renderRoster() {
  const listEl = document.getElementById('rosterList');
  if (state.activeRoster.length === 0) {
    listEl.innerHTML = '<div class="student-item muted">無排定學員，可點下方「＋ 現場臨時加人」</div>';
    return;
  }

  listEl.innerHTML = state.activeRoster.map(s => {
    const sid = String(s.student_id || '');
    const name = escapeHtml(s.name || sid);
    const remain = Number(s.remaining_lessons ?? 0);
    const unpaid = Number(s.unpaid_amount ?? 0);
    const curStatus = state.attendanceMap[sid] || 'PRESENT';
    const curNote = (state.noteMap[sid] || '').trim();
    const isNoteOpen = Boolean(state.openNoteMap[sid]);
    const lowClass = remain <= 1 ? 'remain-low' : '';

    return `
      <div class="student-item">
        <div class="student-head">
          <div class="student-name">
            ${name}
            ${s.hasLeaveToday ? '<span class="leave-badge">已請假</span>' : ''}
          </div>
          <div class="head-right">
            ${unpaid > 0 ? `<span class="unpaid-tag">欠 $${unpaid}</span>` : ''}
            <span class="remain-tag ${lowClass}">剩 ${remain}</span>
            <button type="button" class="note-toggle ${curNote ? 'has-note' : ''}" onclick="toggleNoteDrawer('${sid}')">
              📝 ${curNote ? '已填' : '備註'}
            </button>
          </div>
        </div>

        <div class="status-group">
          <button type="button" class="status-btn ${curStatus === 'PRESENT' ? 'active-PRESENT' : ''}"
            onclick="setAttendanceStatus('${sid}', 'PRESENT')">出席 -1</button>
          <button type="button" class="status-btn ${curStatus === 'LEAVE' ? 'active-LEAVE' : ''}"
            onclick="setAttendanceStatus('${sid}', 'LEAVE')">請假 0</button>
          <button type="button" class="status-btn ${curStatus === 'ABSENT' ? 'active-ABSENT' : ''}"
            onclick="setAttendanceStatus('${sid}', 'ABSENT')">曠課 -1</button>
        </div>

        ${isNoteOpen ? `
          <div class="note-drawer">
            <div class="chip-row">
              ${QUICK_NOTES.map(t => `<button type="button" class="chip" onclick="appendQuickNote('${sid}', '${t}')">${t}</button>`).join('')}
            </div>
            <input type="text" class="note-input" placeholder="輸入備註..." value="${escapeHtml(curNote)}" oninput="setStudentNote('${sid}', this.value)" />
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

async function submitAttendance() {
  hideMsg('appMsg');
  const classDate = document.getElementById('attDateInput').value;
  if (!classDate || state.activeRoster.length === 0) {
    showMsg('appMsg', '沒有可送出的名單', true);
    return;
  }

  const sch = state.schedules[state.selectedSchIdx] || { classGroup: '一般課程', timeSlot: '' };

  const records = state.activeRoster.map(s => {
    const sid = String(s.student_id || '');
    return {
      studentId: sid,
      status: state.attendanceMap[sid] || 'PRESENT',
      note: (state.noteMap[sid] || '').trim()
    };
  });

  const btn = document.getElementById('submitAttBtn');
  btn.disabled = true;
  btn.textContent = '送出中...';

  try {
    const data = await callApi(state.apiUrl, {
      action: 'submitAttendance',
      venueCode: state.venueCode,
      token: state.token,
      payload: {
        classDate: classDate,
        classGroup: sch.classGroup,
        timeSlot: cleanTimeLabel(sch.timeSlot),
        records: records
      }
    });

    if (!data.ok) {
      showMsg('appMsg', data.message || '送出失敗', true);
      return;
    }

    showMsg('appMsg', data.message, false);
    await loadDaySchedule();
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = '送出點名';
  }
}

// ================= 學員個人功能 =================
function switchStudentTab(tab) {
  hideMsg('appMsg');
  document.getElementById('stuTabLeave').classList.toggle('active', tab === 'leave');
  document.getElementById('stuTabLog').classList.toggle('active', tab === 'log');
  document.getElementById('studentLeaveTab').classList.toggle('hidden', tab !== 'leave');
  document.getElementById('studentLogTab').classList.toggle('hidden', tab !== 'log');
}

function setLeaveReason(text) {
  document.getElementById('leaveReasonInput').value = text;
}

async function loadStudentStatus() {
  hideMsg('appMsg');
  const sumEl = document.getElementById('studentSummaryBox');
  const recEl = document.getElementById('studentRecordsBox');
  sumEl.innerHTML = '載入中...';

  try {
    const data = await callApi(state.apiUrl, {
      action: 'getMyStatus',
      venueCode: state.venueCode,
      token: state.token
    });

    if (!data.ok || !data.student) {
      sumEl.innerHTML = '';
      showMsg('appMsg', data.message || '查無學員資料', true);
      return;
    }

    const cutoff = data.cutoffHours ?? 12;
    document.getElementById('leaveRuleTip').textContent = `最晚開課前 ${cutoff} 小時請假（不扣堂）`;

    const stu = data.student;
    const unpaid = Number(stu.unpaid_amount ?? 0);
    sumEl.innerHTML = `
      <div style="font-size:13px;opacity:0.9;">${escapeHtml(stu.name)}｜${escapeHtml(stu.class_group || '')}</div>
      <div class="hero-num">剩餘 ${stu.remaining_lessons ?? 0} 堂</div>
      <div style="font-size:12px;opacity:0.85;">已購 ${stu.purchased_lessons ?? 0} ／ 已上 ${stu.attended_lessons ?? 0} 堂</div>
      ${unpaid > 0 ? `<div style="margin-top:6px;background:#fef3c7;color:#92400e;padding:3px 8px;border-radius:6px;display:inline-block;font-size:12px;font-weight:700;">待繳 $${unpaid}</div>` : ''}
    `;

    recEl.innerHTML = (data.records || []).map(r => `
      <div class="student-item" style="padding:10px;">
        <div>${escapeHtml(r.class_date)} ${escapeHtml(cleanTimeLabel(r.time_slot))}｜<b>${escapeHtml(r.status)}</b>（扣 ${r.deduct_lessons} 堂）</div>
        ${r.coach_note ? `<div class="coach-note-box">${escapeHtml(r.coach_note)}</div>` : ''}
      </div>
    `).join('') || '<p class="muted">尚無紀錄</p>';
  } catch (err) {
    sumEl.innerHTML = '';
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

async function submitLeaveRequest() {
  hideMsg('appMsg');
  const classDate = document.getElementById('leaveDateInput').value;
  const classTime = document.getElementById('leaveTimeInput').value;
  const reason = document.getElementById('leaveReasonInput').value.trim();

  const btn = document.getElementById('submitLeaveBtn');
  btn.disabled = true;

  try {
    const data = await callApi(state.apiUrl, {
      action: 'submitLeaveRequest',
      venueCode: state.venueCode,
      token: state.token,
      payload: { classDate, classTime, reason }
    });

    if (!data.ok) {
      showMsg('appMsg', data.message || '請假未通過', true);
      return;
    }

    document.getElementById('leaveReasonInput').value = '';
    await loadStudentStatus();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
  }
}