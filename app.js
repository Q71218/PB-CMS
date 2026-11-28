const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwDMvl8S9aR_kjMpiYDK7ww610Fc58gnFtztDdvnPBvDlWq2gJlkuAXdD9rGy74k_IW/exec';

const DEFAULT_COURSE_PLANS = [
  { name: '單堂', lessons: 1, price: 500 },
  { name: '4堂', lessons: 4, price: 2200 },
  { name: '8堂', lessons: 8, price: 4000 },
  { name: '1VS1', lessons: 1, price: 1200 }
];

const QUICK_NOTES = ['正手穩定', '反拍進步', '截擊加強', '發球過淺', '步伐積極'];

let state = {
  apiUrl: '',
  venueCode: '',
  token: '',
  role: '',
  displayName: '',
  venueName: '',
  payMode: 'new',
  walkinMode: 'existing',
  stuDirFilter: 'ACTIVE',
  expandedStuId: '',
  selectedSchIdx: 0,
  leaveCutoffHours: 48,
  coursePlans: [...DEFAULT_COURSE_PLANS],
  draftPlans: [],
  scheduledDates: [],
  quickSchTargetId: '',
  quickSchDates: [],
  schedules: [],
  allStudents: [],
  coaches: [],
  activeRoster: [],
  attendanceMap: {},
  noteMap: {},
  openNoteMap: {}
};

window.addEventListener('DOMContentLoaded', function() {
  const defaultValid = DEFAULT_API_URL && DEFAULT_API_URL.startsWith('http');
  const savedUrl = defaultValid ? DEFAULT_API_URL : (localStorage.getItem('pb_api_url') || '');
  state.apiUrl = savedUrl;
  const apiInput = document.getElementById('apiUrlInput');
  if (apiInput) apiInput.value = savedUrl;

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
  document.getElementById('qSchStartDate').value = today;
  document.getElementById('singleAddDate').value = today;
  document.getElementById('leaveDateInput').value = getLocalDateStr(2);

  renderEnrollPlans(false);
  updateFeeSummaryBadge();
  syncEnrollReadyState();
});

function toggleSection(id) {
  document.getElementById(id).classList.toggle('hidden');
}

function getLocalDateStr(addDays) {
  const d = new Date(Date.now() + addDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function cleanTimeLabel(raw) {
  const s = String(raw || '').trim();
  const match = s.match(/(\d{1,2}:\d{2})/);
  return match ? match[1] : s;
}

function formatPhoneDisplay(raw) {
  let s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return '';
  if (/^9\d{8}$/.test(s)) s = '0' + s;
  return s;
}

function formatCutoffLabel(hours) {
  const h = Number(hours || 48);
  if (h >= 24 && h % 24 === 0) {
    return `${h / 24} 天`;
  }
  return `${h} 小時`;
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

function saveApiConfig() {
  const val = document.getElementById('apiUrlInput').value.trim();
  if (!val || !val.startsWith('http')) {
    showMsg('appMsg', '請輸入正確的 https:// API 網址', true);
    return;
  }
  localStorage.setItem('pb_api_url', val);
  state.apiUrl = val;
  showMsg('appMsg', '已儲存 API 設定', false);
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
  const apiUrl = state.apiUrl || DEFAULT_API_URL;
  const venueCode = document.getElementById('venueCodeInput').value.trim().toUpperCase();
  const rawAccount = document.getElementById('accountInput').value.trim();
  const rawPin = document.getElementById('pinInput').value.trim();
  const account = formatPhoneDisplay(rawAccount) || rawAccount;
  const pin = formatPhoneDisplay(rawPin) || rawPin;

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

    localStorage.setItem('pb_last_venue', data.venueCode);

    state.apiUrl = apiUrl;
    state.venueCode = data.venueCode;
    state.token = data.token;
    state.role = data.user.role;
    state.displayName = data.user.displayName;
    state.venueName = data.venueName || data.venueCode;

    document.body.classList.toggle('student-theme', state.role === 'Student');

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
      await Promise.all([loadDaySchedule(), loadCoaches(), loadCoursePlans(), loadVenueSettings()]);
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
    btn.textContent = '立即登入';
  }
}

function doLogout() {
  state.token = '';
  state.role = '';
  document.body.classList.remove('student-theme');
  hideMsg('appMsg');
  document.getElementById('appCard').classList.add('hidden');
  document.getElementById('loginCard').classList.remove('hidden');
}

function switchAdminTab(tab) {
  hideMsg('appMsg');
  ['Enroll', 'Students', 'Att', 'Coach', 'Sys'].forEach(k => {
    document.getElementById('nav' + k).classList.toggle('active', tab === k.toLowerCase());
  });

  document.getElementById('adminEnrollTab').classList.toggle('hidden', tab !== 'enroll');
  document.getElementById('adminStudentsTab').classList.toggle('hidden', tab !== 'students');
  document.getElementById('attendanceView').classList.toggle('hidden', tab !== 'att');
  document.getElementById('adminCoachTab').classList.toggle('hidden', tab !== 'coach');
  document.getElementById('adminSysTab').classList.toggle('hidden', tab !== 'sys');

  if (tab === 'students') renderStudentDirectory();
  if (tab === 'coach') loadCoaches();
  if (tab === 'sys') {
    renderSettingsPlanEditor();
    loadVenueSettings();
  }
}

// ================= 場館請假規則設定 =================
async function loadVenueSettings() {
  if (state.role !== 'Admin') return;
  try {
    const data = await callApi(state.apiUrl, {
      action: 'getVenueSettings',
      venueCode: state.venueCode,
      token: state.token
    });
    if (data.ok && data.settings) {
      state.leaveCutoffHours = Number(data.settings.leaveCutoffHours ?? 48);
      const sel = document.getElementById('leaveCutoffSelect');
      if (sel) {
        const valStr = String(state.leaveCutoffHours);
        if (!Array.from(sel.options).some(o => o.value === valStr)) {
          const opt = document.createElement('option');
          opt.value = valStr;
          opt.textContent = `最晚開課前 ${formatCutoffLabel(state.leaveCutoffHours)}`;
          sel.appendChild(opt);
        }
        sel.value = valStr;
      }
    }
  } catch (err) {}
}

async function saveVenueSettings() {
  hideMsg('appMsg');
  const cutoffHours = Number(document.getElementById('leaveCutoffSelect').value || 48);
  try {
    const data = await callApi(state.apiUrl, {
      action: 'saveVenueSettings',
      venueCode: state.venueCode,
      token: state.token,
      payload: { leaveCutoffHours: cutoffHours }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '儲存失敗', true);
      return;
    }
    state.leaveCutoffHours = cutoffHours;
    showMsg('appMsg', `已儲存：最晚開課前 ${formatCutoffLabel(cutoffHours)} 請假`, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

// ================= 預設課程管理（單堂 / 4堂 / 8堂 / 1VS1 + 自由課 同列） =================
async function loadCoursePlans() {
  if (state.role !== 'Admin') return;
  try {
    const data = await callApi(state.apiUrl, {
      action: 'getCoursePlans',
      venueCode: state.venueCode,
      token: state.token
    });
    if (data.ok && Array.isArray(data.plans) && data.plans.length > 0) {
      state.coursePlans = data.plans;
      renderEnrollPlans(false);
      renderSettingsPlanEditor();
    }
  } catch (err) {}
}

function renderEnrollPlans(isCustomSelected) {
  const grid = document.getElementById('enrollPlanGrid');
  if (!grid) return;
  const curName = document.getElementById('payPlanInput').value.trim();
  const plansToShow = state.coursePlans.slice(0, 4);

  const presetHtml = plansToShow.map((p, i) => {
    const activeCls = (!isCustomSelected && p.name === curName) ? 'active' : '';
    return `
      <button type="button" class="plan-btn ${activeCls}" onclick="applyPlanByIndex(${i})">
        <span>${escapeHtml(p.name)}</span><strong>$${Number(p.price)}</strong>
      </button>
    `;
  }).join('');

  const customActiveCls = isCustomSelected ? 'active' : '';
  const customHtml = `
    <button id="customPlanBtn" type="button" class="plan-btn custom-btn ${customActiveCls}" onclick="selectCustomPlan()">
      <span>自由課</span><strong>自訂</strong>
    </button>
  `;

  grid.innerHTML = presetHtml + customHtml;
}

function applyPlanByIndex(idx) {
  const p = state.coursePlans[idx];
  if (!p) return;
  document.getElementById('payPlanInput').value = p.name;
  document.getElementById('payAddLessons').value = p.lessons;
  document.getElementById('payAmountDue').value = p.price;
  document.getElementById('payAmountPaid').value = p.price;

  renderEnrollPlans(false);
  updateFeeSummaryBadge();
}

function selectCustomPlan() {
  document.getElementById('payPlanInput').value = '';
  document.getElementById('payAddLessons').value = 1;
  document.getElementById('payAmountDue').value = '';
  document.getElementById('payAmountPaid').value = '';
  document.getElementById('feeDetailDrawer').classList.remove('hidden');
  renderEnrollPlans(true);
  document.getElementById('payPlanInput').focus();
  updateFeeSummaryBadge();
}

function renderSettingsPlanEditor() {
  const box = document.getElementById('settingsPlanEditorList');
  if (!box) return;
  state.draftPlans = state.coursePlans.map(p => ({ ...p }));

  box.innerHTML = state.draftPlans.map((p, idx) => `
    <div class="plan-edit-row">
      <input type="text" placeholder="課程名稱" value="${escapeHtml(p.name)}" onchange="state.draftPlans[${idx}].name = this.value" />
      <input type="number" min="1" placeholder="堂數" value="${Number(p.lessons)}" onchange="state.draftPlans[${idx}].lessons = Number(this.value || 1)" />
      <input type="number" min="0" placeholder="金額" value="${Number(p.price)}" onchange="state.draftPlans[${idx}].price = Number(this.value || 0)" />
      <button type="button" class="btn-sm" onclick="removeSettingPlanRow(${idx})">×</button>
    </div>
  `).join('');
}

function addSettingPlanRow() {
  state.draftPlans.push({ name: '', lessons: 1, price: 500 });
  const box = document.getElementById('settingsPlanEditorList');
  const idx = state.draftPlans.length - 1;
  const row = document.createElement('div');
  row.className = 'plan-edit-row';
  row.innerHTML = `
    <input type="text" placeholder="課程名稱" onchange="state.draftPlans[${idx}].name = this.value" />
    <input type="number" min="1" placeholder="堂數" value="1" onchange="state.draftPlans[${idx}].lessons = Number(this.value || 1)" />
    <input type="number" min="0" placeholder="金額" value="500" onchange="state.draftPlans[${idx}].price = Number(this.value || 0)" />
    <button type="button" class="btn-sm" onclick="this.parentElement.remove()">×</button>
  `;
  box.appendChild(row);
}

function removeSettingPlanRow(idx) {
  state.draftPlans.splice(idx, 1);
  state.coursePlans = state.draftPlans.filter(p => String(p.name || '').trim() !== '');
  renderSettingsPlanEditor();
}

async function saveCoursePlans() {
  hideMsg('appMsg');
  const rows = Array.from(document.querySelectorAll('#settingsPlanEditorList .plan-edit-row'));
  const plans = rows.map(r => {
    const inputs = r.querySelectorAll('input');
    return {
      name: inputs[0].value.trim(),
      lessons: Math.max(1, Number(inputs[1].value || 1)),
      price: Math.max(0, Number(inputs[2].value || 0))
    };
  }).filter(p => Boolean(p.name));

  if (plans.length === 0) {
    showMsg('appMsg', '請至少填寫一組課程名稱', true);
    return;
  }

  try {
    const data = await callApi(state.apiUrl, {
      action: 'saveCoursePlans',
      venueCode: state.venueCode,
      token: state.token,
      payload: { plans }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '儲存失敗', true);
      return;
    }
    state.coursePlans = data.plans || plans;
    renderEnrollPlans(false);
    renderSettingsPlanEditor();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

// ================= 學員名冊 =================
function isStudentEnded_(stu) {
  const st = String(stu.status || 'ACTIVE').trim().toUpperCase();
  const rem = Number(stu.remaining_lessons ?? 0);
  return st === 'ENDED' || st === 'CLOSED' || rem <= 0;
}

function setStudentDirFilter(filter) {
  state.stuDirFilter = filter;
  state.expandedStuId = '';
  document.getElementById('stuFilterActiveBtn').classList.toggle('active', filter === 'ACTIVE');
  document.getElementById('stuFilterEndedBtn').classList.toggle('active', filter === 'ENDED');
  renderStudentDirectory();
}

function toggleStudentDirRow(sid) {
  state.expandedStuId = (state.expandedStuId === sid) ? '' : sid;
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
    const phone = formatPhoneDisplay(s.phone);
    const text = `${s.student_id || ''} ${s.name || ''} ${phone} ${s.class_group || ''} ${s.admin_note || ''}`.toLowerCase();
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
    const phone = formatPhoneDisplay(s.phone);
    const group = escapeHtml(s.class_group || '未分班');
    const adminNote = escapeHtml(s.admin_note || '');
    const purchased = Number(s.purchased_lessons ?? 0);
    const attended = Number(s.attended_lessons ?? 0);
    const remain = Number(s.remaining_lessons ?? 0);
    const unpaid = Number(s.unpaid_amount ?? 0);
    const ended = isStudentEnded_(s);
    const isExpanded = (state.expandedStuId === sid);

    const tagClass = ended ? 'remain-ended' : (remain <= 1 ? 'remain-low' : '');
    const nextActionStatus = ended ? 'ACTIVE' : 'ENDED';
    const nextActionLabel = ended ? '恢復進行' : '設為結束';

    return `
      <div class="dir-row ${isExpanded ? 'expanded' : ''}">
        <div class="dir-summary" onclick="toggleStudentDirRow('${escapeHtml(sid)}')">
          <div class="student-name">
            ${name}
            <span class="muted">${group}</span>
            ${adminNote ? '<span class="muted">📝</span>' : ''}
          </div>
          <div class="head-right">
            ${unpaid > 0 ? `<span class="unpaid-tag">欠 $${unpaid}</span>` : ''}
            <span class="remain-tag ${tagClass}">剩 ${remain} 堂</span>
            <span class="dir-chevron">${isExpanded ? '▲' : '▼'}</span>
          </div>
        </div>

        ${isExpanded ? `
          <div class="dir-detail">
            <div class="muted">編號：${escapeHtml(sid)} ｜ 已上 ${attended} / 總購 ${purchased} 堂</div>
            ${adminNote ? `<div class="muted" style="margin-top:4px;">備註：${adminNote}</div>` : ''}

            <div class="dir-actions">
              ${phone
                ? `<a class="phone-link" href="tel:${escapeHtml(phone)}">📞 ${escapeHtml(phone)}</a>`
                : `<span class="muted">無電話</span>`}
              <div style="display:flex;flex-wrap:wrap;gap:4px;">
                <button type="button" class="btn-sm" onclick="openEditStudent('${escapeHtml(sid)}')">✏️ 修改</button>
                <button type="button" class="btn-sm" onclick="openQuickSchedule('${escapeHtml(sid)}', '${name}', '${group}', ${remain})">📅 排課</button>
                <button type="button" class="btn-sm" onclick="quickRenewStudent('${escapeHtml(sid)}')">＋ 續購</button>
                <button type="button" class="btn-sm" onclick="changeStudentStatus('${escapeHtml(sid)}', '${nextActionStatus}')">${nextActionLabel}</button>
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function openEditStudent(sid) {
  const stu = state.allStudents.find(s => String(s.student_id) === sid);
  if (!stu) return;

  closeQuickSchedule();
  document.getElementById('editStuId').value = stu.student_id;
  document.getElementById('editStuTitle').textContent = `✏️ 修改學員（${stu.student_id}）`;
  document.getElementById('editStuName').value = stu.name || '';
  document.getElementById('editStuPhone').value = formatPhoneDisplay(stu.phone);
  document.getElementById('editStuGroup').value = stu.class_group || '';
  document.getElementById('editStuRemain').value = Number(stu.remaining_lessons ?? 0);
  document.getElementById('editStuNote').value = stu.admin_note || '';

  const modal = document.getElementById('editStudentModal');
  modal.classList.remove('hidden');
  modal.scrollIntoView({ behavior: 'smooth' });
}

function closeEditStudent() {
  document.getElementById('editStudentModal').classList.add('hidden');
}

async function submitEditStudent() {
  hideMsg('appMsg');
  const studentId = document.getElementById('editStuId').value.trim();
  const name = document.getElementById('editStuName').value.trim();
  const phone = formatPhoneDisplay(document.getElementById('editStuPhone').value);
  const classGroup = document.getElementById('editStuGroup').value.trim();
  const remainingLessons = document.getElementById('editStuRemain').value;
  const adminNote = document.getElementById('editStuNote').value.trim();

  if (!studentId || !name) {
    showMsg('appMsg', '請填寫學員姓名', true);
    return;
  }

  try {
    const data = await callApi(state.apiUrl, {
      action: 'updateStudentInfo',
      venueCode: state.venueCode,
      token: state.token,
      payload: { studentId, name, phone, classGroup, remainingLessons, adminNote }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '修改失敗', true);
      return;
    }
    closeEditStudent();
    await loadDaySchedule();
    renderStudentDirectory();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

function openQuickSchedule(sid, name, group, remain) {
  closeEditStudent();
  state.quickSchTargetId = sid;
  state.quickSchDates = [];
  document.getElementById('quickSchTitle').textContent = `📅 為「${name}」補排上課日`;
  document.getElementById('qSchGroup').value = group || '週六初階班';
  document.getElementById('qSchCount').value = remain > 0 ? remain : 8;
  document.getElementById('qSchDateTags').innerHTML = '';
  document.getElementById('quickScheduleModal').classList.remove('hidden');
  document.getElementById('quickScheduleModal').scrollIntoView({ behavior: 'smooth' });
}

function closeQuickSchedule() {
  document.getElementById('quickScheduleModal').classList.add('hidden');
}

function genQuickSchDates() {
  const startStr = document.getElementById('qSchStartDate').value;
  const count = Number(document.getElementById('qSchCount').value || 0);
  const activeDays = Array.from(document.querySelectorAll('#qWeekdayChips .chip.active'))
    .map(el => Number(el.getAttribute('data-day')));
  if (!startStr || count <= 0 || activeDays.length === 0) return;

  const result = [];
  let cursor = new Date(startStr + 'T12:00:00');
  let guard = 0;
  while (result.length < count && guard < 365) {
    if (activeDays.includes(cursor.getDay())) {
      result.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`);
    }
    cursor = new Date(cursor.getTime() + 86400000);
    guard++;
  }
  state.quickSchDates = result;
  document.getElementById('qSchDateTags').innerHTML = result.map(d =>
    `<span class="date-tag">${d.slice(5)}</span>`
  ).join('');
}

async function submitQuickSchedule() {
  hideMsg('appMsg');
  if (!state.quickSchTargetId || state.quickSchDates.length === 0) {
    showMsg('appMsg', '請先按「產生日期」', true);
    return;
  }
  try {
    const data = await callApi(state.apiUrl, {
      action: 'addStudentSchedulesOnly',
      venueCode: state.venueCode,
      token: state.token,
      payload: {
        studentId: state.quickSchTargetId,
        timeSlot: cleanTimeLabel(document.getElementById('qSchTimeSlot').value) || '10:00',
        classGroup: document.getElementById('qSchGroup').value.trim(),
        scheduledDates: state.quickSchDates
      }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '排課失敗', true);
      return;
    }
    closeQuickSchedule();
    await loadDaySchedule();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

function quickRenewStudent(sid) {
  switchAdminTab('enroll');
  setPayMode('existing');
  document.getElementById('payStudentSelect').value = sid;
  syncEnrollReadyState();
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
    state.expandedStuId = '';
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

  if (mode === 'existing') {
    document.getElementById('payStudentSelect').value = '';
  }
  syncEnrollReadyState();
}

function syncEnrollReadyState() {
  const btn = document.getElementById('submitPayBtn');
  if (!btn) return;
  if (state.payMode === 'existing') {
    const chosen = document.getElementById('payStudentSelect').value.trim();
    btn.disabled = !chosen;
    btn.textContent = chosen ? '確認續購入帳' : '請先選擇續購學員';
  } else {
    const stuName = document.getElementById('newStuName').value.trim();
    btn.disabled = !stuName;
    btn.textContent = stuName ? '確認報名入帳' : '請先填寫學員姓名';
  }
}

function updateFeeSummaryBadge() {
  const plan = document.getElementById('payPlanInput').value.trim() || '自由課';
  const lessons = Number(document.getElementById('payAddLessons').value || 0);
  const due = Number(document.getElementById('payAmountDue').value || 0);
  const method = document.getElementById('payMethodSelect').value || '現金';
  const badge = document.getElementById('feeSummaryBadge');
  if (badge) {
    badge.textContent = `${plan} · ${lessons}堂 · $${due} · ${method} ▼`;
  }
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

  const meta = document.getElementById('schCountBadge');
  if (meta) {
    meta.textContent = state.scheduledDates.length > 0 ? `已排 ${state.scheduledDates.length} 天 ▼` : '選填 ▼';
  }
}

async function submitPayment() {
  hideMsg('appMsg');
  const isNew = state.payMode === 'new';
  const chosenExistingId = document.getElementById('payStudentSelect').value;

  if (!isNew && !chosenExistingId) {
    showMsg('appMsg', '請先選擇要續購的學員', true);
    return;
  }

  const planNameVal = document.getElementById('payPlanInput').value.trim() || '自由課';
  const phoneVal = formatPhoneDisplay(document.getElementById('newStuPhone').value);

  const payload = {
    isNewStudent: isNew,
    studentId: isNew ? '' : chosenExistingId,
    studentName: document.getElementById('newStuName').value.trim(),
    phone: phoneVal,
    classGroup: document.getElementById('newStuGroup').value.trim(),
    adminNote: document.getElementById('newStuAdminNote').value.trim(),
    createLogin: document.getElementById('createLoginCheck').checked,
    planName: planNameVal,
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
    document.getElementById('newStuAdminNote').value = '';
    document.getElementById('payNoteInput').value = '';
    state.scheduledDates = [];
    renderScheduledTags();

    await loadDaySchedule();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    syncEnrollReadyState();
  }
}

async function loadCoaches() {
  if (state.role !== 'Admin') return;
  const box = document.getElementById('coachListBox');
  box.innerHTML = '<div class="muted">載入中...</div>';

  try {
    const data = await callApi(state.apiUrl, {
      action: 'getCoaches',
      venueCode: state.venueCode,
      token: state.token
    });
    if (!data.ok) {
      box.innerHTML = '';
      return;
    }
    state.coaches = data.coaches || [];
    document.getElementById('coachListHeader').textContent = `本館教練清單（${state.coaches.length} 位）`;

    if (state.coaches.length === 0) {
      box.innerHTML = '<div class="student-item muted">尚未建立教練</div>';
      return;
    }

    box.innerHTML = state.coaches.map(c => {
      const phone = formatPhoneDisplay(c.account);
      return `
        <div class="student-item">
          <div class="student-head" style="margin-bottom:0;">
            <div>
              <div class="student-name">${escapeHtml(c.displayName)} <span class="muted">${escapeHtml(phone)}</span></div>
              <div class="muted">班別：${escapeHtml(c.assignedClasses)}</div>
            </div>
            <div class="head-right">
              <span class="remain-tag ${c.isActive ? '' : 'remain-ended'}">${c.isActive ? '啟用' : '停用'}</span>
              <button type="button" class="btn-sm" onclick="startEditCoach('${escapeHtml(c.userId)}')">✏️ 修改</button>
              <button type="button" class="btn-sm" onclick="toggleCoachActive('${escapeHtml(c.userId)}', ${!c.isActive})">
                ${c.isActive ? '停用' : '啟用'}
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    box.innerHTML = '';
  }
}

function startEditCoach(userId) {
  const c = state.coaches.find(item => String(item.userId) === String(userId));
  if (!c) return;
  const phone = formatPhoneDisplay(c.account);
  document.getElementById('editCoachId').value = c.userId;
  document.getElementById('editCoachTitle').textContent = `✏️ 修改教練（帳密同手機）`;
  document.getElementById('editCoachName').value = c.displayName;
  document.getElementById('editCoachPhone').value = phone;
  document.getElementById('editCoachClasses').value = c.assignedClasses;
  document.getElementById('editCoachPanel').classList.remove('hidden');
  document.getElementById('editCoachPanel').scrollIntoView({ behavior: 'smooth' });
}

function cancelEditCoach() {
  document.getElementById('editCoachPanel').classList.add('hidden');
}

async function submitEditCoach() {
  hideMsg('appMsg');
  const userId = document.getElementById('editCoachId').value.trim();
  const displayName = document.getElementById('editCoachName').value.trim();
  const account = formatPhoneDisplay(document.getElementById('editCoachPhone').value);
  const assignedClasses = document.getElementById('editCoachClasses').value.trim() || 'ALL';

  if (!userId || !displayName || !account) {
    showMsg('appMsg', '請填寫教練姓名與手機號碼', true);
    return;
  }

  try {
    const data = await callApi(state.apiUrl, {
      action: 'updateCoachAccount',
      venueCode: state.venueCode,
      token: state.token,
      payload: { userId, displayName, account, assignedClasses }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '修改失敗', true);
      return;
    }
    cancelEditCoach();
    await loadCoaches();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  }
}

async function createCoachAccount() {
  hideMsg('appMsg');
  const displayName = document.getElementById('coachNameInput').value.trim();
  const account = formatPhoneDisplay(document.getElementById('coachAccInput').value);
  const assignedClasses = document.getElementById('coachClassesInput').value.trim() || 'ALL';

  if (!displayName || !account) {
    showMsg('appMsg', '請填寫教練姓名與手機號碼', true);
    return;
  }

  const btn = document.getElementById('createCoachBtn');
  btn.disabled = true;

  try {
    const data = await callApi(state.apiUrl, {
      action: 'createCoachAccount',
      venueCode: state.venueCode,
      token: state.token,
      payload: { account, displayName, assignedClasses }
    });
    if (!data.ok) {
      showMsg('appMsg', data.message || '建立失敗', true);
      return;
    }
    document.getElementById('coachAccInput').value = '';
    document.getElementById('coachNameInput').value = '';
    await loadCoaches();
    showMsg('appMsg', data.message, false);
  } catch (err) {
    showMsg('appMsg', '連線錯誤：' + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function toggleCoachActive(userId, nextState) {
  try {
    const data = await callApi(state.apiUrl, {
      action: 'toggleCoachActive',
      venueCode: state.venueCode,
      token: state.token,
      payload: { userId: userId, isActive: nextState }
    });
    if (data.ok) {
      await loadCoaches();
      showMsg('appMsg', data.message, false);
    }
  } catch (err) {}
}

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

function setWalkinMode(mode) {
  state.walkinMode = mode;
  document.getElementById('wkExistBtn').classList.toggle('active', mode === 'existing');
  document.getElementById('wkNewBtn').classList.toggle('active', mode === 'new');
  document.getElementById('wkExistPanel').classList.toggle('hidden', mode !== 'existing');
  document.getElementById('wkNewPanel').classList.toggle('hidden', mode !== 'new');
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

    const prevRenew = document.getElementById('payStudentSelect').value;
    document.getElementById('payStudentSelect').innerHTML =
      '<option value="">請選擇續購學員...</option>' + stuOptions;
    if (prevRenew && state.allStudents.some(s => String(s.student_id) === prevRenew)) {
      document.getElementById('payStudentSelect').value = prevRenew;
    } else {
      document.getElementById('payStudentSelect').value = '';
    }
    syncEnrollReadyState();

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
    box.innerHTML = `<span class="muted">本日無排課</span>`;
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

function addWalkinExisting() {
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

async function addWalkinNewGuest() {
  hideMsg('appMsg');
  const name = document.getElementById('wkNewName').value.trim();
  const phone = formatPhoneDisplay(document.getElementById('wkNewPhone').value);
  const saveToDir = document.getElementById('wkSaveToDirCheck').checked;

  if (!name) {
    showMsg('appMsg', '請輸入姓名', true);
    return;
  }

  if (saveToDir) {
    try {
      const data = await callApi(state.apiUrl, {
        action: 'quickRegisterWalkin',
        venueCode: state.venueCode,
        token: state.token,
        payload: { name, phone, classGroup: '現場臨時體驗' }
      });
      if (!data.ok) {
        showMsg('appMsg', data.message || '建檔失敗', true);
        return;
      }
      const stu = data.student;
      state.allStudents.push(stu);
      state.activeRoster.push({
        student_id: stu.student_id,
        name: stu.name,
        remaining_lessons: 0,
        unpaid_amount: 0,
        hasLeaveToday: false
      });
      state.attendanceMap[stu.student_id] = 'PRESENT';
      state.noteMap[stu.student_id] = '現場新客體驗';
      state.openNoteMap[stu.student_id] = true;
    } catch (err) {
      showMsg('appMsg', '連線錯誤：' + err.message, true);
      return;
    }
  } else {
    const tempId = 'GUEST_' + Date.now().toString().slice(-4);
    state.activeRoster.push({
      student_id: tempId,
      name: name,
      isGuest: true,
      remaining_lessons: 0,
      unpaid_amount: 0,
      hasLeaveToday: false
    });
    state.attendanceMap[tempId] = 'PRESENT';
    state.noteMap[tempId] = phone ? `體驗(${phone})` : '單次體驗';
    state.openNoteMap[tempId] = true;
  }

  document.getElementById('wkNewName').value = '';
  document.getElementById('wkNewPhone').value = '';
  renderRoster();
  showMsg('appMsg', `已加入「${name}」`, false);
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
    listEl.innerHTML = '<div class="student-item muted">無排定學員</div>';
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
            ${s.isGuest ? '<span class="guest-badge">體驗</span>' : ''}
            ${s.hasLeaveToday ? '<span class="leave-badge">已請假</span>' : ''}
          </div>
          <div class="head-right">
            ${unpaid > 0 ? `<span class="unpaid-tag">欠 $${unpaid}</span>` : ''}
            ${s.isGuest ? '' : `<span class="remain-tag ${lowClass}">剩 ${remain}</span>`}
            <button type="button" class="note-toggle ${curNote ? 'has-note' : ''}" onclick="toggleNoteDrawer('${sid}')">
              📝 ${curNote ? '已填' : '備註'}
            </button>
          </div>
        </div>

        <div class="status-group">
          <button type="button" class="status-btn ${curStatus === 'PRESENT' ? 'active-PRESENT' : ''}"
            onclick="setAttendanceStatus('${sid}', 'PRESENT')">出席${s.isGuest ? '' : ' -1'}</button>
          <button type="button" class="status-btn ${curStatus === 'LEAVE' ? 'active-LEAVE' : ''}"
            onclick="setAttendanceStatus('${sid}', 'LEAVE')">請假 0</button>
          <button type="button" class="status-btn ${curStatus === 'ABSENT' ? 'active-ABSENT' : ''}"
            onclick="setAttendanceStatus('${sid}', 'ABSENT')">曠課${s.isGuest ? '' : ' -1'}</button>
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
      guestName: s.isGuest ? s.name : '',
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

    const cutoff = Number(data.cutoffHours ?? 48);
    state.leaveCutoffHours = cutoff;
    document.getElementById('leaveRuleTip').textContent = `最晚開課前 ${formatCutoffLabel(cutoff)} 請假（不扣堂）`;

    const leadDays = Math.max(1, Math.ceil(cutoff / 24));
    document.getElementById('leaveDateInput').value = getLocalDateStr(leadDays);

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