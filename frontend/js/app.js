import {
  pubCol, pubDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, connectBackend
} from './api-client.js';

let fbUser = null;
// ==================== 2. APP STATE ====================
const MONTHS_AR = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const DAYS_AR = ['الأحد','الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];

const nowInit = new Date();
const state = {
  currentUser: null,
  activeTab: 'weekly',
  selectedMonth: nowInit.getMonth(), // 0-11
  selectedYear: nowInit.getFullYear(),
  selectedWeek: getWeekOfMonth(nowInit.getDate()), // 1-5
  dayFilter: 'today', // 'today' | 'all' | 'YYYY-MM-DD'
  todoFilter: 'all',
  users: [],
  departments: [],
  tasks: [],
  completions: {}, // key: `${year}_${month}_${week}_${taskId}` -> { done, updatedBy, updatedAt }
  notes: {},       // key: `${year}_${month}_${week}_${taskId}` -> { text, updatedBy, updatedAt }
  todos: [],
  ideas: [],
  activityLogs: [],
  notifications: [],
  // Media staging for new idea
  stagedImage: null,
  stagedAudio: null,
  mediaRecorder: null,
  recordingChunks: [],
  recordingInterval: null,
  recordingSeconds: 0,
  alertedTodoIds: new Set(),
  dismissedOverdueBannerKey: '',
  dismissedTodoBannerKey: '',
  dismissedOverdueTaskIds: new Set(),
  seenNotificationIds: new Set(),
  dismissedTaskNotifBannerKey: '',
  notificationsLoaded: false,
  hasAutoOpenedNotificationsOnLogin: false,
  isNotificationModalOpen: false,
  charts: {
    donut: null,
    empPerf: null,
    weeksCompare: null
  }
};

// ==================== 3. UTILITIES ====================
function getWeekOfMonth(dayNum) {
  if (dayNum <= 7) return 1;
  if (dayNum <= 14) return 2;
  if (dayNum <= 21) return 3;
  if (dayNum <= 28) return 4;
  return 5;
}

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeInput(str) {
  if (!str) return '';
  const arabicNums = '٠١٢٣٤٥٦٧٨٩';
  return str.trim().replace(/[٠-٩]/g, d => String(arabicNums.indexOf(d)));
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function copyTextToClipboard(text, successMsg = 'تم النسخ بنجاح') {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(successMsg, 'success');
  } catch (e) {
    showToast('تعذر النسخ تلقائياً', 'error');
  }
  document.body.removeChild(ta);
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    warning: 'bg-amber-500 text-white',
    info: 'bg-slate-800 text-white'
  };
  const el = document.createElement('div');
  el.className = `toast-anim swipeable-alert pointer-events-auto px-4 py-3 rounded-2xl shadow-lg text-sm font-bold flex items-center justify-between gap-2 ${colors[type] || colors.info}`;
  el.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="text-white/80 hover:text-white text-xs font-extrabold px-1">✕</button>`;
  el.querySelector('button').addEventListener('click', () => el.remove());
  attachSwipeToDismiss(el, () => el.remove());
  container.appendChild(el);
  setTimeout(() => {
    if (!el.isConnected) return;
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.3s';
    setTimeout(() => el.remove(), 300);
  }, 3600);
}

// Horizontal swipe-to-dismiss helper (works on mobile touch & desktop mouse drag)
function attachSwipeToDismiss(el, onDismiss) {
  if (!el || el.dataset.swipeBound === '1') return;
  el.dataset.swipeBound = '1';

  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let dragging = false;
  let lockedHorizontal = false;

  const onStart = (clientX, clientY, target) => {
    if (target && target.closest('button, a, input, select')) return;
    dragging = true;
    lockedHorizontal = false;
    startX = clientX;
    startY = clientY;
    currentX = 0;
    el.style.transition = 'none';
  };

  const onMove = (clientX, clientY, e) => {
    if (!dragging) return;
    const dx = clientX - startX;
    const dy = clientY - startY;
    if (!lockedHorizontal) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        dragging = false;
        return;
      }
      if (Math.abs(dx) > 8) lockedHorizontal = true;
    }
    if (lockedHorizontal) {
      if (e && e.cancelable) e.preventDefault();
      currentX = dx;
      el.style.transform = `translateX(${dx}px)`;
      el.style.opacity = String(Math.max(0.15, 1 - Math.abs(dx) / 220));
    }
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    if (Math.abs(currentX) >= 85) {
      const dir = currentX > 0 ? 1 : -1;
      el.style.transition = 'transform 0.22s ease-out, opacity 0.22s ease-out';
      el.style.transform = `translateX(${dir * 340}px)`;
      el.style.opacity = '0';
      setTimeout(() => {
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        onDismiss();
      }, 220);
    } else {
      el.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
      el.style.transform = 'translateX(0)';
      el.style.opacity = '1';
    }
  };

  el.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY, e);
  }, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);

  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    onStart(e.clientX, e.clientY, e.target);
    const moveHandler = (ev) => onMove(ev.clientX, ev.clientY, ev);
    const upHandler = () => {
      onEnd();
      window.removeEventListener('mousemove', moveHandler);
      window.removeEventListener('mouseup', upHandler);
    };
    window.addEventListener('mousemove', moveHandler);
    window.addEventListener('mouseup', upHandler);
  });
}

function getTaskAssigneeNames(task) {
  return (task?.assignees || [])
    .map(uid => state.users.find(u => u.id === uid)?.name)
    .filter(Boolean);
}

function getUnreadTaskNotificationsForCurrentUser() {
  if (!state.currentUser) return [];
  return state.notifications
    .filter(n => n.targetUserId === state.currentUser.id && !n.isRead)
    .sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) || 0 : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) || 0 : 0;
      return tb - ta;
    });
}

function formatNotificationTime(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return dt.toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (e) {
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function getTaskTypeLabel(type) {
  const map = {
    continuous: 'مستمرة',
    weekly: 'أسبوعية',
    monthly: 'شهرية (مرة شهرياً)',
    once: 'مرة واحدة فقط'
  };
  return map[type] || type || 'غير محدد';
}

function getDeptNameById(deptId) {
  return state.departments.find(d => d.id === deptId)?.name || 'غير محدد';
}

function formatTaskSchedule(task) {
  if (!task) return 'بدون موعد محدد';
  const type = task.type;
  if (type === 'weekly') {
    const dayIdx = Number(task.weekDay);
    const dayName = Number.isInteger(dayIdx) && DAYS_AR[dayIdx] ? DAYS_AR[dayIdx] : 'غير محدد';
    const time = task.cutoffTime || '';
    return time ? `كل ${dayName} الساعة ${time}` : `كل ${dayName}`;
  }
  if (type === 'monthly') {
    const mWeek = Number(task.monthlyWeek || 1);
    const mDayIdx = Number(task.monthlyDay || 0);
    const mDay = DAYS_AR[mDayIdx] || 'غير محدد';
    const time = task.cutoffTime || '';
    return time ? `الأسبوع ${mWeek} - ${mDay} الساعة ${time}` : `الأسبوع ${mWeek} - ${mDay}`;
  }
  if (type === 'once') {
    const d = task.specificDate || '';
    const time = task.cutoffTime || '';
    if (d && time) return `${d} الساعة ${time}`;
    return d || time || 'بدون موعد محدد';
  }
  const d = task.deadlineDate || '';
  const time = task.deadlineTime || task.cutoffTime || '';
  if (d && time) return `${d} الساعة ${time}`;
  return d || time || 'بدون موعد محدد';
}

function buildTaskDiffSummary(prevTask, nextTask) {
  if (!prevTask || !nextTask) return '';
  const changes = [];

  const prevTitle = (prevTask.title || '').trim();
  const nextTitle = (nextTask.title || '').trim();
  if (prevTitle !== nextTitle) {
    changes.push(`اسم المهمة: "${prevTitle || 'فارغ'}" ← "${nextTitle || 'فارغ'}"`);
  }

  if ((prevTask.deptId || '') !== (nextTask.deptId || '')) {
    changes.push(`القسم: ${getDeptNameById(prevTask.deptId)} ← ${getDeptNameById(nextTask.deptId)}`);
  }

  if ((prevTask.type || '') !== (nextTask.type || '')) {
    changes.push(`نوع المهمة: ${getTaskTypeLabel(prevTask.type)} ← ${getTaskTypeLabel(nextTask.type)}`);
  }

  const prevSchedule = formatTaskSchedule(prevTask);
  const nextSchedule = formatTaskSchedule(nextTask);
  if (
    prevSchedule !== nextSchedule ||
    String(prevTask.weekDay ?? '') !== String(nextTask.weekDay ?? '') ||
    String(prevTask.monthlyWeek ?? '') !== String(nextTask.monthlyWeek ?? '') ||
    String(prevTask.monthlyDay ?? '') !== String(nextTask.monthlyDay ?? '') ||
    String(prevTask.specificDate ?? '') !== String(nextTask.specificDate ?? '') ||
    String(prevTask.deadlineDate ?? '') !== String(nextTask.deadlineDate ?? '') ||
    String(prevTask.cutoffTime ?? '') !== String(nextTask.cutoffTime ?? '') ||
    String(prevTask.deadlineTime ?? '') !== String(nextTask.deadlineTime ?? '')
  ) {
    if (prevSchedule !== nextSchedule) {
      changes.push(`الموعد: ${prevSchedule} ← ${nextSchedule}`);
    } else {
      changes.push(`تم تعديل موعد المهمة (${nextSchedule})`);
    }
  }

  const prevDesc = (prevTask.description || '').trim();
  const nextDesc = (nextTask.description || '').trim();
  if (prevDesc !== nextDesc) {
    changes.push(`الوصف: "${prevDesc || 'بدون وصف'}" ← "${nextDesc || 'بدون وصف'}"`);
  }

  return changes.join(' • ');
}

async function createTaskNotification({ targetUserId, action, taskTitle, details }) {
  if (!state.currentUser || !targetUserId || targetUserId === state.currentUser.id) return;
  try {
    await addDoc(pubCol('notifications'), {
      targetUserId,
      actorId: state.currentUser.id,
      actorName: state.currentUser.name || 'الإدارة',
      action,
      taskTitle: taskTitle || '',
      details: details || '',
      isRead: false,
      createdAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

async function notifyTaskChangeForEdit(prevTask, nextTask) {
  if (!prevTask || !nextTask || !state.currentUser) return;
  const prevSet = new Set(prevTask.assignees || []);
  const nextSet = new Set(nextTask.assignees || []);
  const diff = buildTaskDiffSummary(prevTask, nextTask);
  const ops = [];

  for (const uid of nextSet) {
    if (!prevSet.has(uid)) {
      ops.push(createTaskNotification({
        targetUserId: uid,
        action: 'add',
        taskTitle: nextTask.title || prevTask.title,
        details: 'تم إسناد هذه المهمة لك'
      }));
    }
  }

  for (const uid of prevSet) {
    if (!nextSet.has(uid)) {
      ops.push(createTaskNotification({
        targetUserId: uid,
        action: 'delete',
        taskTitle: prevTask.title || nextTask.title,
        details: 'تمت إزالة هذه المهمة من مهامك'
      }));
    }
  }

  if (diff) {
    for (const uid of nextSet) {
      if (prevSet.has(uid)) {
        ops.push(createTaskNotification({
          targetUserId: uid,
          action: 'edit',
          taskTitle: nextTask.title || prevTask.title,
          details: diff
        }));
      }
    }
  }

  if (ops.length > 0) {
    try {
      await Promise.all(ops);
    } catch (err) {
      console.error('Notification batch error:', err);
    }
  }
}

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch (e) {}
}

function isAdmin() {
  return state.currentUser?.role === 'admin';
}

function isManager() {
  return state.currentUser?.role === 'manager';
}

function isAdminOrManager() {
  return isAdmin() || isManager();
}

// Employee IDs directly managed by the current department manager
function getManagedUserIds() {
  if (!isManager()) return [];
  const existingIds = new Set(state.users.map(u => u.id));
  return (state.currentUser?.managedUserIds || []).filter(id => id !== state.currentUser.id && existingIds.has(id));
}

// All user IDs within the current user's visibility/control scope
function getScopeUserIds() {
  if (isAdmin()) return state.users.map(u => u.id);
  if (isManager()) return Array.from(new Set([state.currentUser.id, ...getManagedUserIds()]));
  return state.currentUser ? [state.currentUser.id] : [];
}

function getScopeUsers() {
  const ids = new Set(getScopeUserIds());
  return state.users.filter(u => ids.has(u.id));
}

function canManageEmployee(uid) {
  if (isAdmin()) return true;
  if (isManager()) return getManagedUserIds().includes(uid);
  return false;
}

function canEditTask(task) {
  if (!task) return false;
  if (isAdmin()) return true;
  if (isManager()) {
    const scope = getScopeUserIds();
    return (task.assignees || []).some(id => scope.includes(id)) || task.createdBy === state.currentUser?.id;
  }
  return false;
}

// A manager can permanently delete a task only if no outsider (outside his team) is assigned to it
function canDeleteTask(task) {
  if (!task) return false;
  if (isAdmin()) return true;
  if (isManager()) {
    const scope = getScopeUserIds();
    const assignees = task.assignees || [];
    if (assignees.length === 0) return task.createdBy === state.currentUser?.id;
    return assignees.every(id => scope.includes(id));
  }
  return false;
}

function compKey(taskId, year = state.selectedYear, month = state.selectedMonth, week = state.selectedWeek) {
  if (typeof week !== 'number') {
    const task = state.tasks.find(t => t.id === taskId);
    const eff = getEffectivePeriodForTask(task, year, month);
    return `${eff.year}_${eff.month}_${eff.week}_${taskId}`;
  }
  return `${year}_${month}_${week}_${taskId}`;
}

function getEffectivePeriodForTask(task, year = state.selectedYear, month = state.selectedMonth) {
  if (typeof state.selectedWeek === 'number') {
    return { year, month, week: state.selectedWeek };
  }
  if (task?.type === 'once' && task.specificDate) {
    const dt = new Date(`${task.specificDate}T12:00:00`);
    if (!isNaN(dt.getTime())) {
      return { year: dt.getFullYear(), month: dt.getMonth(), week: getWeekOfMonth(dt.getDate()) };
    }
  }
  if (task?.type === 'monthly') {
    const mDate = getMonthlyTaskDate(task, year, month);
    if (mDate) {
      return { year, month, week: getWeekOfMonth(mDate.getDate()) };
    }
  }
  return { year, month, week: getWeekOfMonth(new Date().getDate()) };
}

function isTaskInMonth(task, year, month) {
  if (task.type === 'once' && task.specificDate) {
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    return task.specificDate.startsWith(prefix);
  }
  return true;
}

function getDaysInMonth(year, month) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  const days = [];
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(year, month, d);
    days.push({
      dateStr: toDateStr(dt),
      dayNum: d,
      dow: dt.getDay(),
      dayName: DAYS_AR[dt.getDay()]
    });
  }
  return days;
}

function isTaskDone(taskId, year = state.selectedYear, month = state.selectedMonth, week = state.selectedWeek) {
  return Boolean(state.completions[compKey(taskId, year, month, week)]?.done);
}

function getTaskNote(taskId, year = state.selectedYear, month = state.selectedMonth, week = state.selectedWeek) {
  return state.notes[compKey(taskId, year, month, week)]?.text || '';
}

function getVisibleTasksForUser() {
  if (isAdmin()) return state.tasks;
  if (isManager()) {
    const scope = getScopeUserIds();
    return state.tasks.filter(t => (t.assignees || []).some(id => scope.includes(id)) || t.createdBy === state.currentUser?.id);
  }
  return state.tasks.filter(t => (t.assignees || []).includes(state.currentUser?.id));
}

function getDaysInWeek(year, month, week) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  const start = (week - 1) * 7 + 1;
  const end = week === 5 ? lastDay : Math.min(week * 7, lastDay);
  const days = [];
  for (let d = start; d <= end; d++) {
    const dt = new Date(year, month, d);
    days.push({
      dateStr: toDateStr(dt),
      dayNum: d,
      dow: dt.getDay(),
      dayName: DAYS_AR[dt.getDay()]
    });
  }
  return days;
}

// Determine exact date of a monthly task for a given year & month
function getMonthlyTaskDate(task, year, month) {
  if (task.monthlyDay === undefined || task.monthlyDay === '') return null;
  const targetDow = Number(task.monthlyDay);
  const weekNum = Number(task.monthlyWeek || 1);
  const lastDay = new Date(year, month + 1, 0).getDate();

  if (weekNum === 5) {
    // Last occurrence of targetDow in the month
    for (let d = lastDay; d >= 1; d--) {
      const dt = new Date(year, month, d);
      if (dt.getDay() === targetDow) return dt;
    }
  } else {
    const start = (weekNum - 1) * 7 + 1;
    const end = Math.min(weekNum * 7, lastDay);
    for (let d = start; d <= end; d++) {
      const dt = new Date(year, month, d);
      if (dt.getDay() === targetDow) return dt;
    }
  }
  return null;
}

// Determine if task is scheduled on a specific date
function isTaskScheduledOnDate(task, dateStr, dow) {
  if (task.type === 'continuous') return true;
  if (task.type === 'weekly') return Number(task.weekDay) === Number(dow);
  if (task.type === 'monthly') {
    const dt = new Date(`${dateStr}T12:00:00`);
    const mDate = getMonthlyTaskDate(task, dt.getFullYear(), dt.getMonth());
    return mDate ? toDateStr(mDate) === dateStr : false;
  }
  if (task.type === 'once') return task.specificDate === dateStr;
  return true;
}

// Overdue calculation
function getTaskOverdueInfo(task, year = state.selectedYear, month = state.selectedMonth, week = state.selectedWeek) {
  if (typeof week !== 'number') {
    const eff = getEffectivePeriodForTask(task, year, month);
    year = eff.year;
    month = eff.month;
    week = eff.week;
  }
  if (isTaskDone(task.id, year, month, week)) return { overdue: false, ms: 0, label: '' };
  const now = new Date();
  let deadline = null;

  if (task.type === 'continuous' && task.deadlineDate) {
    deadline = new Date(`${task.deadlineDate}T${task.deadlineTime || '23:59'}:00`);
  } else if (task.type === 'once' && task.specificDate) {
    deadline = new Date(`${task.specificDate}T${task.cutoffTime || '23:59'}:00`);
  } else if (task.type === 'weekly' && task.weekDay !== undefined && task.weekDay !== '') {
    const weekDays = getDaysInWeek(year, month, week);
    const match = weekDays.find(d => d.dow === Number(task.weekDay));
    if (match) {
      deadline = new Date(`${match.dateStr}T${task.cutoffTime || '23:59'}:00`);
    }
  } else if (task.type === 'monthly') {
    const mDate = getMonthlyTaskDate(task, year, month);
    if (mDate) {
      const mWeek = getWeekOfMonth(mDate.getDate());
      if (mWeek === week) {
        deadline = new Date(`${toDateStr(mDate)}T${task.cutoffTime || '23:59'}:00`);
      }
    }
  }

  if (!deadline || isNaN(deadline.getTime())) return { overdue: false, ms: 0, label: '' };
  const diff = now.getTime() - deadline.getTime();
  if (diff <= 0) return { overdue: false, ms: 0, label: '' };

  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hrs = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  const parts = [];
  if (days > 0) parts.push(`${days} يوم`);
  if (hrs > 0) parts.push(`${hrs} س`);
  if (remMins > 0 || parts.length === 0) parts.push(`${remMins} د`);
  return { overdue: true, ms: diff, label: parts.join(' و ') };
}

function formatTaskTypeBadge(task) {
  const type = typeof task === 'string' ? task : task.type;
  if (type === 'continuous') return '<span class="px-2 py-0.5 rounded-lg bg-medblue-50 text-medblue-700 text-[11px] font-bold">🔁 مستمرة</span>';
  if (type === 'weekly') return '<span class="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-700 text-[11px] font-bold">📆 أسبوعية</span>';
  if (type === 'monthly') {
    const wLabel = Number(task.monthlyWeek) === 5 ? 'الأخير' : `الأسبوع ${task.monthlyWeek || 1}`;
    const dLabel = DAYS_AR[Number(task.monthlyDay || 0)] || '';
    return `<span class="px-2 py-0.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold">🗓️ شهرية — ${wLabel} (${dLabel})</span>`;
  }
  return '<span class="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 text-[11px] font-bold">1️⃣ مرة واحدة</span>';
}

// ==================== 4. INITIAL SEEDING & REAL-TIME LISTENERS ====================
async function seedInitialDataIfEmpty() {
  if (!fbUser) return;
  const usersSnap = await getDocs(pubCol('users'));
  if (!usersSnap.empty) return; // Already seeded

  const initialUsers = [
    { id: 'u_sameh', name: 'د. سامح', title: 'مدير الصيدليات والإدارة', username: 'sameh', password: '123456', role: 'admin', active: true },
    { id: 'u_sara', name: 'سارة', title: 'مسؤولة التسويق والصيدلية', username: 'sara', password: '123456', role: 'employee', active: true },
    { id: 'u_ahmed', name: 'أحمد', title: 'مسؤول المعمل والمطبوعات', username: 'ahmed', password: '123456', role: 'employee', active: true },
    { id: 'u_shahd', name: 'شهد', title: 'مسؤولة الـ CRM والمتابعة', username: 'shahd', password: '123456', role: 'employee', active: true }
  ];

  const initialDepts = [
    { id: 'd_pharm', name: '💊 تسويق وأنشطة الصيدلية', order: 1 },
    { id: 'd_lab', name: '🧪 تسويق وأنشطة المعمل', order: 2 },
    { id: 'd_crm', name: '📊 الـ CRM والخطط والإحصائيات', order: 3 },
    { id: 'd_print', name: '🖨️ المطبوعات والمشتريات والتجهيزات', order: 4 },
    { id: 'd_admin', name: '🎯 الإدارة والتطوير والمتابعة', order: 5 }
  ];

  const today = new Date();
  const todayStr = toDateStr(today);
  const todayDow = today.getDay();

  // ONLY 3 SAMPLE TEST TASKS as requested
  const initialTasks = [
    {
      id: 't_sample_1',
      title: 'البوستات اليومية الصيدلية',
      deptId: 'd_pharm',
      type: 'continuous',
      assignees: ['u_sara', 'u_sameh'],
      description: 'إعداد وجدولة ونشر المحتوى اليومي على صفحات الصيدلية.',
      deadlineDate: '',
      deadlineTime: '',
      createdAt: Date.now()
    },
    {
      id: 't_sample_2',
      title: 'اجتماع دوري لقسم ال CRM',
      deptId: 'd_crm',
      type: 'weekly',
      weekDay: 4, // الخميس
      cutoffTime: '14:00',
      assignees: ['u_shahd', 'u_sameh'],
      description: 'عقد الاجتماع المنتظم لفريق الـ CRM لمراجعة مؤشرات الأداء.',
      createdAt: Date.now() + 1
    },
    {
      id: 't_sample_3',
      title: 'الاستيكرات الشهرية',
      deptId: 'd_pharm',
      type: 'monthly',
      monthlyWeek: 1,
      monthlyDay: 0, // الأحد
      cutoffTime: '16:00',
      assignees: ['u_sara', 'u_ahmed', 'u_sameh'],
      description: 'تجهيز وتصميم وطباعة وتوزيع استيكرات العروض الشهرية على الفروع.',
      createdAt: Date.now() + 2
    }
  ];

  await Promise.all([
    ...initialUsers.map(u => setDoc(pubDoc('users', u.id), u)),
    ...initialDepts.map(d => setDoc(pubDoc('departments', d.id), d)),
    ...initialTasks.map(t => setDoc(pubDoc('tasks', t.id), t))
  ]);
}

function attachListeners() {
  if (!fbUser) return;
  const onErr = (name) => (err) => {
    console.error(`Firestore error (${name}):`, err);
    showToast('تنبيه: حدث خطأ مؤقت في المزامنة', 'warning');
  };

  onSnapshot(pubCol('users'), (snap) => {
    state.users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    // Real-time revocation check
    if (state.currentUser) {
      const fresh = state.users.find(u => u.id === state.currentUser.id);
      if (!fresh || fresh.active === false) {
        logoutUser('تم إيقاف صلاحية دخولك من قِبل الإدارة.');
        return;
      }
      state.currentUser = fresh;
      updateHeaderUI();
      populateAdminUserSelectors();
    }
    renderCurrentTab();
  }, onErr('users'));

  onSnapshot(pubCol('departments'), (snap) => {
    state.departments = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 99) - (b.order || 99));
    populateDeptDropdowns();
    renderCurrentTab();
  }, onErr('departments'));

  onSnapshot(pubCol('tasks'), (snap) => {
    state.tasks = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    renderCurrentTab();
    updateOverdueIndicators();
  }, onErr('tasks'));

  onSnapshot(pubCol('completions'), (snap) => {
    const map = {};
    snap.docs.forEach(d => { map[d.id] = d.data(); });
    state.completions = map;
    renderCurrentTab();
    updateOverdueIndicators();
  }, onErr('completions'));

  onSnapshot(pubCol('notes'), (snap) => {
    const map = {};
    snap.docs.forEach(d => { map[d.id] = d.data(); });
    state.notes = map;
    renderCurrentTab();
  }, onErr('notes'));

  onSnapshot(pubCol('todos'), (snap) => {
    state.todos = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (state.activeTab === 'todos') renderTodosTab();
    checkTodoReminders();
  }, onErr('todos'));

  onSnapshot(pubCol('ideas'), (snap) => {
    state.ideas = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (state.activeTab === 'ideas') renderIdeasTab();
  }, onErr('ideas'));

  onSnapshot(pubCol('activityLogs'), (snap) => {
    state.activityLogs = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (state.activeTab === 'performance') renderPerformanceTab();
  }, onErr('activityLogs'));

  onSnapshot(pubCol('notifications'), (snap) => {
    state.notifications = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.notificationsLoaded = true;
    if (state.currentUser) {
      const unread = getUnreadTaskNotificationsForCurrentUser();
      if (!state.hasAutoOpenedNotificationsOnLogin) {
        unread.forEach(n => state.seenNotificationIds.add(n.id));
        updateOverdueIndicators();
        state.hasAutoOpenedNotificationsOnLogin = true;
        if (unread.length > 0 || getOverdueTasksForCurrentUser().length > 0) {
          openOverdueModal();
        }
      } else {
        const fresh = unread.filter(n => !state.seenNotificationIds.has(n.id));
        if (fresh.length > 0) {
          fresh.forEach(n => state.seenNotificationIds.add(n.id));
          playChime();
          const actionMeta = {
            add: { icon: '➕', type: 'success' },
            edit: { icon: '✏️', type: 'info' },
            delete: { icon: '🗑️', type: 'warning' }
          };
          fresh.forEach(n => {
            const meta = actionMeta[n.action] || actionMeta.edit;
            showToast(`${meta.icon} ${n.taskTitle}: ${n.details}`, meta.type);
          });
          state.dismissedTaskNotifBannerKey = '';
        }
        updateOverdueIndicators();
        if (state.isNotificationModalOpen) {
          openOverdueModal();
        }
      }
    }
  }, onErr('notifications'));
}

async function bootApp() {
  try {
    fbUser = await connectBackend();
    await seedInitialDataIfEmpty();
    attachListeners();
    initPeriodSelectors();
    attachSwipeToDismiss(document.getElementById('overdue-top-banner'), () => dismissOverdueBanner());
    attachSwipeToDismiss(document.getElementById('todo-alert-banner'), () => dismissTodoBanner());
    attachSwipeToDismiss(document.getElementById('task-notif-banner'), () => dismissTaskNotifBanner());
    document.getElementById('loading-overlay').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    // Check todo reminders every 15s
    setInterval(checkTodoReminders, 15000);
    // Update overdue durations every 60s
    setInterval(() => {
      if (state.currentUser) {
        updateOverdueIndicators();
        if (state.activeTab === 'weekly') renderWeeklyTab();
      }
    }, 60000);
  } catch (err) {
    console.error('Boot error:', err);
    document.getElementById('loading-overlay').innerHTML = `
      <div class="text-center p-6 max-w-md">
        <p class="text-rose-600 font-bold text-lg">تعذر الاتصال بقاعدة البيانات</p>
        <p class="text-slate-500 text-sm mt-2">يرجى التحقق من الاتصال بالإنترنت وإعادة تحديث الصفحة.</p>
      </div>`;
  }
}

// ==================== 5. LOGIN & AUTH ====================
document.getElementById('toggle-login-pw').addEventListener('click', () => {
  const inp = document.getElementById('login-password');
  inp.type = inp.type === 'password' ? 'text' : 'password';
});

document.getElementById('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const errBox = document.getElementById('login-error');
  errBox.classList.add('hidden');

  const username = normalizeInput(document.getElementById('login-username').value).toLowerCase();
  const password = normalizeInput(document.getElementById('login-password').value);

  const user = state.users.find(u => normalizeInput(u.username).toLowerCase() === username && normalizeInput(u.password) === password);
  if (!user) {
    errBox.textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة.';
    errBox.classList.remove('hidden');
    return;
  }
  if (user.active === false) {
    errBox.textContent = 'تم إيقاف صلاحية دخول هذا الحساب. يرجى مراجعة الإدارة.';
    errBox.classList.remove('hidden');
    return;
  }

  state.currentUser = user;
  state.seenNotificationIds = new Set();
  state.dismissedTaskNotifBannerKey = '';
  state.hasAutoOpenedNotificationsOnLogin = false;
  state.isNotificationModalOpen = false;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('login-password').value = '';

  const myUnread = getUnreadTaskNotificationsForCurrentUser();
  myUnread.forEach(n => state.seenNotificationIds.add(n.id));

  updateHeaderUI();
  populateAdminUserSelectors();
  switchTab('weekly');
  updateOverdueIndicators();
  checkTodoReminders();

  // Immediate Notification Center modal on login (overdue tasks or unread task notifications)
  const myOverdue = getOverdueTasksForCurrentUser();
  if (state.notificationsLoaded) {
    state.hasAutoOpenedNotificationsOnLogin = true;
    if (myOverdue.length > 0 || myUnread.length > 0) {
      openOverdueModal();
    }
  } else if (myOverdue.length > 0) {
    state.hasAutoOpenedNotificationsOnLogin = true;
    openOverdueModal();
  }
  showToast(`أهلاً بك، ${user.name}`, 'success');
});

window.logoutUser = function(reasonMsg = '') {
  state.currentUser = null;
  state.seenNotificationIds = new Set();
  state.dismissedTaskNotifBannerKey = '';
  state.hasAutoOpenedNotificationsOnLogin = false;
  state.isNotificationModalOpen = false;
  document.getElementById('task-notif-banner')?.classList.add('hidden');
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  closeModal();
  if (reasonMsg) {
    const errBox = document.getElementById('login-error');
    errBox.textContent = reasonMsg;
    errBox.classList.remove('hidden');
  }
};

function updateHeaderUI() {
  const u = state.currentUser;
  if (!u) return;
  document.getElementById('header-user-name').textContent = u.name;
  const roleBadge = document.getElementById('header-user-role');
  if (u.role === 'admin') {
    roleBadge.textContent = '🛡️ الإدارة (أدمن)';
    roleBadge.className = 'px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 font-bold';
  } else if (u.role === 'manager') {
    roleBadge.textContent = `👔 مدير قسم${u.title ? ` — ${u.title}` : ''}`;
    roleBadge.className = 'px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold';
  } else {
    roleBadge.textContent = `👤 ${u.title || 'موظف'}`;
    roleBadge.className = 'px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold';
  }

  const adminOnlyIds = [
    'btn-manage-depts-header', 'btn-reset-week',
    'btn-backup-json', 'btn-restore-json'
  ];
  adminOnlyIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !isAdmin());
  });

  const managerOrAdminIds = [
    'btn-add-task-header', 'filter-employee',
    'admin-todo-user-wrap', 'admin-idea-user-wrap'
  ];
  managerOrAdminIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !isAdminOrManager());
  });

  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle('hidden', !isAdmin());
  });
  document.querySelectorAll('.manager-or-admin').forEach(el => {
    el.classList.toggle('hidden', !isAdminOrManager());
  });
}

function populateAdminUserSelectors() {
  if (!isAdminOrManager()) return;
  const allowedUsers = isAdmin() ? state.users : getScopeUsers();
  const allowedIds = new Set(allowedUsers.map(u => u.id));
  const roleLabel = (r) => r === 'admin' ? 'أدمن' : (r === 'manager' ? 'مدير قسم' : 'موظف');
  const opts = allowedUsers.map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${roleLabel(u.role)})</option>`).join('');

  const empFilter = document.getElementById('filter-employee');
  const curEmpF = empFilter.value;
  empFilter.innerHTML = `<option value="all">الموظف: الكل</option>${opts}`;
  empFilter.value = (curEmpF && allowedIds.has(curEmpF)) ? curEmpF : 'all';

  const todoSel = document.getElementById('admin-todo-user-select');
  const curTodoU = todoSel.value;
  todoSel.innerHTML = opts;
  todoSel.value = (curTodoU && allowedIds.has(curTodoU)) ? curTodoU : state.currentUser.id;

  const ideaSel = document.getElementById('admin-idea-user-select');
  const curIdeaU = ideaSel.value;
  ideaSel.innerHTML = opts;
  ideaSel.value = (curIdeaU && allowedIds.has(curIdeaU)) ? curIdeaU : state.currentUser.id;
}

function populateDeptDropdowns() {
  const opts = state.departments.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');
  const fDept = document.getElementById('filter-dept');
  const curF = fDept.value;
  fDept.innerHTML = `<option value="all">القسم: الكل</option>${opts}`;
  fDept.value = curF || 'all';

  const mDept = document.getElementById('matrix-dept');
  const curM = mDept.value;
  mDept.innerHTML = `<option value="all">كل الأقسام</option>${opts}`;
  mDept.value = curM || 'all';
}

// ==================== 6. TABS NAVIGATION ====================
window.switchTab = function(tabName) {
  if (tabName === 'employees' && !isAdmin()) {
    tabName = 'weekly';
  }
  if (tabName === 'performance' && !isAdminOrManager()) {
    tabName = 'weekly';
  }
  state.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  const activePanel = document.getElementById(`tab-${tabName}`);
  if (activePanel) activePanel.classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    const isAct = btn.dataset.tab === tabName;
    const isAdminOnly = btn.classList.contains('admin-only');
    const isMgrOrAdmin = btn.classList.contains('manager-or-admin');
    btn.className = `tab-btn ${isAdminOnly ? 'admin-only' : ''} ${isMgrOrAdmin ? 'manager-or-admin' : ''} whitespace-nowrap px-4 py-2 rounded-xl text-sm font-bold transition flex items-center gap-1.5 ${
      isAct ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
    }`;
    if (isAdminOnly && !isAdmin()) btn.classList.add('hidden');
    if (isMgrOrAdmin && !isAdminOrManager()) btn.classList.add('hidden');
  });

  renderCurrentTab();
};

function renderCurrentTab() {
  if (!state.currentUser) return;
  populateAdminUserSelectors();
  if (state.activeTab === 'weekly') renderWeeklyTab();
  else if (state.activeTab === 'todos') renderTodosTab();
  else if (state.activeTab === 'ideas') renderIdeasTab();
  else if (state.activeTab === 'performance') renderPerformanceTab();
  else if (state.activeTab === 'summary') renderSummaryTab();
  else if (state.activeTab === 'employees') renderEmployeesTab();
}

// ==================== 7. TAB 1: WEEKLY TASKS ====================
function initPeriodSelectors() {
  const mSel = document.getElementById('select-month');
  mSel.innerHTML = MONTHS_AR.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  mSel.value = state.selectedMonth;

  const ySel = document.getElementById('select-year');
  const curY = nowInit.getFullYear();
  ySel.innerHTML = [curY - 1, curY, curY + 1].map(y => `<option value="${y}">${y}</option>`).join('');
  ySel.value = state.selectedYear;

  // Default todo date
  document.getElementById('todo-date').value = toDateStr(nowInit);
}

window.onPeriodChange = function() {
  state.selectedMonth = Number(document.getElementById('select-month').value);
  state.selectedYear = Number(document.getElementById('select-year').value);
  renderWeeklyTab();
  if (state.activeTab === 'summary') renderSummaryTab();
};

window.selectWeek = function(w) {
  state.selectedWeek = w;
  if (w === 'month') {
    state.dayFilter = 'week';
  } else if (w === 'all_tasks') {
    state.dayFilter = 'all';
  }
  renderWeeklyTab();
};

window.selectDayFilter = function(val) {
  state.dayFilter = val;
  renderWeeklyTab();
};

window.filterOverdueQuick = function() {
  state.dayFilter = 'all';
  document.getElementById('filter-status').value = 'overdue';
  renderWeeklyTab();
};

window.filterByDeptQuick = function(deptId) {
  document.getElementById('filter-dept').value = deptId;
  document.getElementById('btn-clear-dept-filter').classList.remove('hidden');
  renderWeeklyTab();
};

window.clearDeptFilter = function() {
  document.getElementById('filter-dept').value = 'all';
  document.getElementById('btn-clear-dept-filter').classList.add('hidden');
  renderWeeklyTab();
};

window.renderWeeklyTab = function() {
  const visibleTasks = getVisibleTasksForUser();
  const todayStr = toDateStr(new Date());
  const todayDow = new Date().getDay();
  const isMonthMode = state.selectedWeek === 'month';
  const isAllTasksMode = state.selectedWeek === 'all_tasks';

  // Show reset-week button only for Admin on numeric weeks 1..5
  const resetBtn = document.getElementById('btn-reset-week');
  if (resetBtn) resetBtn.classList.toggle('hidden', !(isAdmin() && typeof state.selectedWeek === 'number'));

  // 1. Render 5-Week Bar + Whole Month + All Tasks
  const weekRanges = ['1 - 7', '8 - 14', '15 - 21', '22 - 28', '29 - نهاية'];
  const monthTasks = visibleTasks.filter(t => isTaskInMonth(t, state.selectedYear, state.selectedMonth));
  const monthDone = monthTasks.filter(t => {
    const eff = getEffectivePeriodForTask(t, state.selectedYear, state.selectedMonth);
    return isTaskDone(t.id, eff.year, eff.month, eff.week);
  }).length;
  const monthPct = monthTasks.length ? Math.round((monthDone / monthTasks.length) * 100) : 0;

  const allDone = visibleTasks.filter(t => isTaskDone(t.id)).length;
  const allPct = visibleTasks.length ? Math.round((allDone / visibleTasks.length) * 100) : 0;

  const weeksBar = document.getElementById('weeks-bar');
  const weekButtonsHtml = [1, 2, 3, 4, 5].map(w => {
    const doneCount = visibleTasks.filter(t => isTaskDone(t.id, state.selectedYear, state.selectedMonth, w)).length;
    const pct = visibleTasks.length ? Math.round((doneCount / visibleTasks.length) * 100) : 0;
    const active = state.selectedWeek === w;
    return `
      <button onclick="selectWeek(${w})" class="p-2.5 rounded-xl border text-right transition ${
        active ? 'bg-brand-700 text-white border-brand-700 shadow-sm' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
      }">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold">الأسبوع ${w}</span>
          <span class="text-[11px] font-extrabold px-1.5 py-0.5 rounded-md ${active ? 'bg-white/20 text-white' : 'bg-brand-100 text-brand-800'}">${pct}%</span>
        </div>
        <div class="text-[11px] mt-0.5 ${active ? 'text-brand-100' : 'text-slate-400'}">${weekRanges[w - 1]}</div>
      </button>`;
  }).join('');

  const monthBtnHtml = `
    <button onclick="selectWeek('month')" class="p-2.5 rounded-xl border text-right transition ${
      isMonthMode ? 'bg-medblue-600 text-white border-medblue-600 shadow-sm' : 'bg-medblue-50/60 hover:bg-medblue-100/70 text-medblue-900 border-medblue-200'
    }">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold">📅 الشهر كله</span>
        <span class="text-[11px] font-extrabold px-1.5 py-0.5 rounded-md ${isMonthMode ? 'bg-white/20 text-white' : 'bg-medblue-100 text-medblue-800'}">${monthPct}%</span>
      </div>
      <div class="text-[11px] mt-0.5 ${isMonthMode ? 'text-medblue-100' : 'text-medblue-600/80'}">${MONTHS_AR[state.selectedMonth]} (${monthTasks.length})</div>
    </button>`;

  const allTasksBtnHtml = `
    <button onclick="selectWeek('all_tasks')" class="p-2.5 rounded-xl border text-right transition ${
      isAllTasksMode ? 'bg-slate-800 text-white border-slate-800 shadow-sm' : 'bg-slate-100/80 hover:bg-slate-200/70 text-slate-800 border-slate-300'
    }">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold">🌐 كل المهام</span>
        <span class="text-[11px] font-extrabold px-1.5 py-0.5 rounded-md ${isAllTasksMode ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}">${allPct}%</span>
      </div>
      <div class="text-[11px] mt-0.5 ${isAllTasksMode ? 'text-slate-300' : 'text-slate-500'}">الإجمالي (${visibleTasks.length})</div>
    </button>`;

  weeksBar.innerHTML = weekButtonsHtml + monthBtnHtml + allTasksBtnHtml;

  // 2. Render Day Filter Strip
  const btnToday = document.getElementById('btn-day-today');
  const btnWeek = document.getElementById('btn-day-week');
  const btnAll = document.getElementById('btn-day-all');
  btnToday.className = `px-3 py-1.5 rounded-xl text-xs font-bold transition border ${state.dayFilter === 'today' ? 'bg-brand-700 text-white border-brand-700' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`;
  if (btnWeek) {
    btnWeek.textContent = isMonthMode ? '📅 كل أيام الشهر' : '📅 كل الأسبوع';
    btnWeek.className = `px-3 py-1.5 rounded-xl text-xs font-bold transition border ${state.dayFilter === 'week' ? 'bg-brand-700 text-white border-brand-700' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`;
  }
  btnAll.className = `px-3 py-1.5 rounded-xl text-xs font-bold transition border ${state.dayFilter === 'all' ? 'bg-brand-700 text-white border-brand-700' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`;

  const periodTasks = isMonthMode ? monthTasks : visibleTasks;
  const stripDays = isMonthMode
    ? getDaysInMonth(state.selectedYear, state.selectedMonth)
    : getDaysInWeek(state.selectedYear, state.selectedMonth, typeof state.selectedWeek === 'number' ? state.selectedWeek : getWeekOfMonth(new Date().getDate()));

  document.getElementById('days-strip').innerHTML = stripDays.map(d => {
    const count = periodTasks.filter(t => isTaskScheduledOnDate(t, d.dateStr, d.dow)).length;
    const isSel = state.dayFilter === d.dateStr;
    const isToday = d.dateStr === todayStr;
    return `
      <button onclick="selectDayFilter('${d.dateStr}')" class="shrink-0 px-3 py-2 rounded-xl border text-center transition ${
        isSel ? 'bg-medblue-600 text-white border-medblue-600 shadow-sm' :
        isToday ? 'bg-brand-50 text-brand-800 border-brand-300' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
      }">
        <div class="text-[11px] font-bold">${d.dayName}</div>
        <div class="text-sm font-extrabold">${d.dayNum}</div>
        <div class="text-[10px] font-bold mt-0.5 ${isSel ? 'text-medblue-100' : 'text-slate-400'}">${count} مهام</div>
      </button>`;
  }).join('');

  // 3. Apply Day Filter first for List
  let dayFiltered = periodTasks;
  if (state.dayFilter === 'today') {
    dayFiltered = periodTasks.filter(t => isTaskScheduledOnDate(t, todayStr, todayDow));
  } else if (state.dayFilter === 'week') {
    dayFiltered = isMonthMode
      ? periodTasks
      : periodTasks.filter(t => stripDays.some(d => isTaskScheduledOnDate(t, d.dateStr, d.dow)));
  } else if (state.dayFilter !== 'all') {
    const dt = new Date(`${state.dayFilter}T12:00:00`);
    dayFiltered = periodTasks.filter(t => isTaskScheduledOnDate(t, state.dayFilter, dt.getDay()));
  }

  // 4. KPIs (based on current selected period: week / whole month / all tasks)
  const total = periodTasks.length;
  const done = periodTasks.filter(t => isTaskDone(t.id)).length;
  const pending = total - done;
  const overdueCount = periodTasks.filter(t => getTaskOverdueInfo(t).overdue).length;

  document.getElementById('kpi-total').textContent = total;
  document.getElementById('kpi-done').textContent = done;
  document.getElementById('kpi-pending').textContent = pending;
  document.getElementById('kpi-overdue').textContent = overdueCount;

  // 5. Donut Chart
  const donutTitleEl = document.getElementById('donut-chart-title');
  if (donutTitleEl) {
    donutTitleEl.textContent = isMonthMode
      ? `نسبة إنجاز شهر ${MONTHS_AR[state.selectedMonth]}`
      : (isAllTasksMode ? 'نسبة إنجاز كل المهام' : `نسبة إنجاز الأسبوع ${state.selectedWeek}`);
  }
  const pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById('donut-pct-label').textContent = `${pct}%`;
  renderDonutChart(done, pending);

  // 6. Department Breakdown
  const deptList = document.getElementById('dept-progress-list');
  deptList.innerHTML = state.departments.map(dept => {
    const dTasks = periodTasks.filter(t => t.deptId === dept.id);
    const dDone = dTasks.filter(t => isTaskDone(t.id)).length;
    const dPct = dTasks.length ? Math.round((dDone / dTasks.length) * 100) : 0;
    return `
      <button onclick="filterByDeptQuick('${dept.id}')" class="w-full text-right group">
        <div class="flex items-center justify-between text-xs font-bold mb-1">
          <span class="text-slate-700 group-hover:text-brand-700 transition">${escapeHtml(dept.name)}</span>
          <span class="text-slate-500">${dDone}/${dTasks.length} (${dPct}%)</span>
        </div>
        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div class="h-full bg-gradient-to-r from-brand-600 to-medblue-600 rounded-full transition-all duration-300" style="width:${dPct}%"></div>
        </div>
      </button>`;
  }).join('');

  // 7. Apply Search & Dropdown Filters
  const q = (document.getElementById('filter-search').value || '').trim().toLowerCase();
  const fStatus = document.getElementById('filter-status').value;
  const fType = document.getElementById('filter-type').value;
  const fDept = document.getElementById('filter-dept').value;
  const fEmp = isAdminOrManager() ? document.getElementById('filter-employee').value : 'all';

  const finalTasks = dayFiltered.filter(t => {
    const tDone = isTaskDone(t.id);
    const tOver = getTaskOverdueInfo(t).overdue;
    const tNote = getTaskNote(t.id).toLowerCase();
    if (q && !t.title.toLowerCase().includes(q) && !tNote.includes(q) && !(t.description || '').toLowerCase().includes(q)) return false;
    if (fStatus === 'done' && !tDone) return false;
    if (fStatus === 'pending' && tDone) return false;
    if (fStatus === 'overdue' && !tOver) return false;
    if (fType !== 'all' && t.type !== fType) return false;
    if (fDept !== 'all' && t.deptId !== fDept) return false;
    if (fEmp !== 'all' && !(t.assignees || []).includes(fEmp)) return false;
    return true;
  });

  // 8. Render Task Cards
  const container = document.getElementById('tasks-list-container');
  if (finalTasks.length === 0) {
    container.innerHTML = `
      <div class="md:col-span-2 bg-white rounded-2xl p-10 border border-dashed border-slate-300 text-center">
        <p class="text-slate-500 font-bold">لا توجد مهام مطابقة للفلاتر الحالية.</p>
        ${state.dayFilter === 'today' ? `<button onclick="selectDayFilter('all')" class="mt-3 px-4 py-2 rounded-xl bg-brand-50 text-brand-700 text-xs font-bold">عرض كل المهام المسجلة</button>` : ''}
      </div>`;
    return;
  }

  container.innerHTML = finalTasks.map(t => {
    const doneState = isTaskDone(t.id);
    const overInfo = getTaskOverdueInfo(t);
    const dept = state.departments.find(d => d.id === t.deptId);
    const note = getTaskNote(t.id);
    const assigneeNames = (t.assignees || []).map(uid => state.users.find(u => u.id === uid)?.name).filter(Boolean);

    const cardBg = doneState
      ? 'bg-emerald-50/70 border-emerald-300'
      : overInfo.overdue
        ? 'bg-rose-50/80 border-rose-400 ring-1 ring-rose-300'
        : 'bg-rose-50/35 border-rose-200/80';

    let scheduleText = '';
    if (t.type === 'weekly' && t.weekDay !== undefined) scheduleText = `كل ${DAYS_AR[t.weekDay]} • ${t.cutoffTime || '23:59'}`;
    else if (t.type === 'monthly') {
      const mDate = getMonthlyTaskDate(t, state.selectedYear, state.selectedMonth);
      scheduleText = mDate ? `${toDateStr(mDate)} • ${t.cutoffTime || '23:59'}` : `شهرياً • ${t.cutoffTime || '23:59'}`;
    }
    else if (t.type === 'once' && t.specificDate) scheduleText = `${t.specificDate} • ${t.cutoffTime || '23:59'}`;
    else if (t.deadlineDate) scheduleText = `موعد: ${t.deadlineDate} ${t.deadlineTime || ''}`;

    return `
      <div class="card-hover rounded-2xl p-4 border ${cardBg} flex flex-col justify-between gap-3">
        <div onclick="toggleTaskCompletion('${t.id}')" class="cursor-pointer space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2.5">
              <div class="mt-0.5 w-6 h-6 rounded-lg flex items-center justify-center shrink-0 font-extrabold text-sm ${
                doneState ? 'bg-emerald-600 text-white' : 'bg-white border-2 border-rose-300 text-transparent'
              }">✓</div>
              <div>
                <h4 class="font-extrabold text-slate-800 text-sm sm:text-base leading-snug ${doneState ? 'line-through text-emerald-900/70' : ''}">
                  ${escapeHtml(t.title)}
                </h4>
                ${t.description ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(t.description)}</p>` : ''}
              </div>
            </div>
            <span class="shrink-0 px-2.5 py-1 rounded-xl text-xs font-extrabold ${
              doneState ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-700'
            }">${doneState ? 'تمت ✓' : 'لم تتم'}</span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 pt-1">
            ${dept ? `<span class="px-2 py-0.5 rounded-lg bg-white/80 border border-slate-200 text-[11px] font-bold text-slate-700">${escapeHtml(dept.name)}</span>` : ''}
            ${formatTaskTypeBadge(t)}
            ${scheduleText ? `<span class="px-2 py-0.5 rounded-lg bg-white/80 text-[11px] font-bold text-slate-600">⏰ ${escapeHtml(scheduleText)}</span>` : ''}
            ${overInfo.overdue ? `<span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold animate-pulse">متأخرة 🚨 (${overInfo.label})</span>` : ''}
          </div>

          ${assigneeNames.length ? `
            <div class="flex flex-wrap items-center gap-1 pt-0.5">
              <span class="text-[11px] text-slate-400 font-bold">المسؤول:</span>
              ${assigneeNames.map(n => `<span class="px-2 py-0.5 rounded-md bg-brand-50 text-brand-800 text-[11px] font-bold">${escapeHtml(n)}</span>`).join('')}
            </div>` : ''}

          ${note ? `<div class="bg-white/90 border border-slate-200 rounded-xl p-2 text-xs text-slate-700"><span class="font-bold text-brand-700">📝 ملاحظة:</span> ${escapeHtml(note)}</div>` : ''}
        </div>

        <!-- Quick Actions -->
        <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-200/60">
          <button onclick="openNoteModal('${t.id}')" title="ملاحظة أسبوعية" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-brand-50 border border-slate-200 text-xs font-bold text-slate-700 transition">📝 ملاحظة</button>
          <button onclick="openDeadlineModal('${t.id}')" title="ضبط موعد الانتهاء" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-medblue-50 border border-slate-200 text-xs font-bold text-slate-700 transition">⏰ موعد</button>
          ${canEditTask(t) ? `
            <button onclick="openTaskModal('${t.id}')" title="تعديل" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 text-xs font-bold text-slate-700 transition">✏️</button>
          ` : ''}
          ${canDeleteTask(t) ? `
            <button onclick="confirmDeleteTask('${t.id}')" title="حذف" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-xs font-bold text-rose-600 transition">🗑️</button>
          ` : ''}
        </div>
      </div>`;
  }).join('');
};

function renderDonutChart(done, pending) {
  const ctx = document.getElementById('weekly-donut-chart');
  if (!ctx) return;
  if (state.charts.donut) state.charts.donut.destroy();
  state.charts.donut = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['تمت', 'متبقية'],
      datasets: [{
        data: [done, pending === 0 && done === 0 ? 1 : pending],
        backgroundColor: [done === 0 && pending === 0 ? '#e2e8f0' : '#10b981', done === 0 && pending === 0 ? '#e2e8f0' : '#fecdd3'],
        borderWidth: 0
      }]
    },
    options: { cutout: '74%', plugins: { legend: { display: false }, tooltip: { enabled: done + pending > 0 } } }
  });
}

window.toggleTaskCompletion = async function(taskId, year = state.selectedYear, month = state.selectedMonth, week = state.selectedWeek) {
  if (!fbUser || !state.currentUser) return;
  const task = state.tasks.find(t => t.id === taskId);
  if (typeof week !== 'number') {
    const eff = getEffectivePeriodForTask(task, year, month);
    year = eff.year;
    month = eff.month;
    week = eff.week;
  }
  const key = compKey(taskId, year, month, week);
  const newVal = !isTaskDone(taskId, year, month, week);

  await setDoc(pubDoc('completions', key), {
    done: newVal,
    taskId, year, month, week,
    updatedBy: state.currentUser.name,
    updatedAt: Date.now()
  });

  // Log Activity
  await addDoc(pubCol('activityLogs'), {
    actorId: state.currentUser.id,
    actorName: state.currentUser.name,
    taskId,
    taskTitle: task?.title || 'مهمة',
    status: newVal ? 'تمت ✓' : 'لم تتم',
    weekLabel: `أسبوع ${week} - ${MONTHS_AR[month]}`,
    timestamp: Date.now()
  });
};

// ==================== 8. OVERDUE SYSTEM ====================
function getOverdueTasksForCurrentUser() {
  return getVisibleTasksForUser()
    .map(t => ({ task: t, info: getTaskOverdueInfo(t) }))
    .filter(x => x.info.overdue)
    .sort((a, b) => b.info.ms - a.info.ms);
}

function updateOverdueIndicators() {
  if (!state.currentUser) return;
  const allOverdue = getOverdueTasksForCurrentUser();
  const activeOverdue = allOverdue.filter(({ task }) => !state.dismissedOverdueTaskIds.has(task.id));
  const unreadNotifs = getUnreadTaskNotificationsForCurrentUser();
  const totalBadgeCount = allOverdue.length + unreadNotifs.length;
  const badge = document.getElementById('header-overdue-badge');
  const banner = document.getElementById('overdue-top-banner');
  const notifBanner = document.getElementById('task-notif-banner');

  if (totalBadgeCount > 0) {
    badge.textContent = totalBadgeCount;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }

  const sig = activeOverdue.map(x => x.task.id).sort().join(',');
  if (activeOverdue.length > 0 && state.dismissedOverdueBannerKey !== sig) {
    const overdueEmpNames = Array.from(new Set(
      activeOverdue.flatMap(({ task }) => getTaskAssigneeNames(task))
    ));
    const namesSuffix = overdueEmpNames.length
      ? ` — الموظف المتأخر: ${overdueEmpNames.join('، ')}`
      : '';
    banner.classList.remove('hidden');
    document.getElementById('overdue-banner-text').textContent =
      `تنبيه: لديك ${activeOverdue.length} مهام متأخرة عن موعدها${namesSuffix}`;
  } else {
    banner.classList.add('hidden');
  }

  if (notifBanner) {
    const notifSig = unreadNotifs.map(n => n.id).sort().join(',');
    if (unreadNotifs.length > 0 && state.dismissedTaskNotifBannerKey !== notifSig) {
      const latest = unreadNotifs[0];
      const actionLabelMap = { add: 'إضافة', edit: 'تعديل', delete: 'حذف' };
      const actLabel = actionLabelMap[latest.action] || 'تحديث';
      const bannerText = unreadNotifs.length === 1
        ? `${actLabel} مهمة "${latest.taskTitle}": ${latest.details}`
        : `لديك ${unreadNotifs.length} تحديثات جديدة على المهام — آخرها (${actLabel}): "${latest.taskTitle}"`;
      document.getElementById('task-notif-banner-text').textContent = bannerText;
      notifBanner.classList.remove('hidden');
    } else {
      notifBanner.classList.add('hidden');
    }
  }
}

window.dismissTaskNotifBanner = function() {
  const unreadNotifs = getUnreadTaskNotificationsForCurrentUser();
  state.dismissedTaskNotifBannerKey = unreadNotifs.map(n => n.id).sort().join(',');
  document.getElementById('task-notif-banner')?.classList.add('hidden');
};

window.markNotificationAsRead = async function(notifId) {
  if (!notifId) return;
  const target = state.notifications.find(n => n.id === notifId);
  if (target) target.isRead = true;
  updateOverdueIndicators();
  if (state.isNotificationModalOpen) {
    openOverdueModal();
  }
  try {
    await updateDoc(pubDoc('notifications', notifId), { isRead: true });
  } catch (err) {
    console.error('Failed to mark notification as read:', err);
    if (target) target.isRead = false;
    updateOverdueIndicators();
    showToast('تعذر تحديث حالة التنبيه', 'error');
  }
};

window.markAllNotificationsAsRead = async function() {
  const unread = getUnreadTaskNotificationsForCurrentUser();
  if (unread.length === 0) return;
  const ids = unread.map(n => n.id);
  unread.forEach(n => { n.isRead = true; });
  state.dismissedTaskNotifBannerKey = '';
  updateOverdueIndicators();
  if (state.isNotificationModalOpen) {
    openOverdueModal();
  }
  try {
    await Promise.all(ids.map(id => updateDoc(pubDoc('notifications', id), { isRead: true })));
    showToast('تم تحديد الكل كمقروء ✓', 'success');
  } catch (err) {
    console.error('Failed to mark all notifications as read:', err);
    showToast('تعذر تحديد بعض التنبيهات كمقروءة', 'error');
  }
};

window.dismissOverdueBanner = function() {
  const activeOverdue = getOverdueTasksForCurrentUser().filter(({ task }) => !state.dismissedOverdueTaskIds.has(task.id));
  state.dismissedOverdueBannerKey = activeOverdue.map(x => x.task.id).sort().join(',');
  document.getElementById('overdue-top-banner').classList.add('hidden');
};

window.dismissSingleOverdueAlert = function(taskId) {
  state.dismissedOverdueTaskIds.add(taskId);
  updateOverdueIndicators();
  openOverdueModal();
};

window.restoreDismissedOverdueAlerts = function() {
  state.dismissedOverdueTaskIds.clear();
  state.dismissedOverdueBannerKey = '';
  updateOverdueIndicators();
  openOverdueModal();
};

window.openOverdueModal = function() {
  const allOverdue = getOverdueTasksForCurrentUser();
  const activeOverdue = allOverdue.filter(({ task }) => !state.dismissedOverdueTaskIds.has(task.id));
  const hiddenCount = allOverdue.length - activeOverdue.length;
  const unreadNotifs = getUnreadTaskNotificationsForCurrentUser();
  const totalOpenCount = unreadNotifs.length + activeOverdue.length;

  const badgeStyles = {
    add: { label: '➕ إضافة', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200', cardCls: 'bg-emerald-50/70 border-emerald-200' },
    edit: { label: '✏️ تعديل', cls: 'bg-sky-100 text-sky-800 border-sky-200', cardCls: 'bg-sky-50/70 border-sky-200' },
    delete: { label: '🗑️ حذف', cls: 'bg-rose-100 text-rose-800 border-rose-200', cardCls: 'bg-rose-50/70 border-rose-200' }
  };

  let body = '';
  if (unreadNotifs.length === 0 && activeOverdue.length === 0) {
    body = `<div class="text-center py-8 space-y-3">
        <div class="text-emerald-700 font-bold">
          ${allOverdue.length === 0 ? '🎉 ممتاز! لا توجد تنبيهات جديدة أو مهام متأخرة حالياً.' : '✅ تم إخفاء جميع التنبيهات الحالية.'}
        </div>
        ${hiddenCount > 0 ? `<button onclick="restoreDismissedOverdueAlerts()" class="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200">إعادة إظهار التنبيهات المخفية (${hiddenCount})</button>` : ''}
      </div>`;
  } else {
    const taskUpdatesHtml = unreadNotifs.length > 0
      ? `<div class="space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-sm font-extrabold text-slate-800">🔄 تحديثات المهام (${unreadNotifs.length})</h4>
            <button onclick="markAllNotificationsAsRead()" class="px-3 py-1.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs font-bold transition">
              تحديد الكل كمقروء ✓
            </button>
          </div>
          <p class="text-[11px] font-bold text-slate-400 text-center">💡 اسحب أي إشعار يميناً أو يساراً لتحديده كمقروء ↔️</p>
          ${unreadNotifs.map(n => {
            const meta = badgeStyles[n.action] || badgeStyles.edit;
            const timeText = formatNotificationTime(n.createdAt);
            return `
            <div data-notif-card="${escapeHtml(n.id)}" class="swipeable-alert p-3.5 rounded-2xl border ${meta.cardCls} flex items-start justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-extrabold border ${meta.cls}">${meta.label}</span>
                  <span class="font-extrabold text-slate-800 text-sm">${escapeHtml(n.taskTitle || 'مهمة')}</span>
                </div>
                <div class="text-xs font-bold text-slate-700 leading-relaxed">${escapeHtml(n.details || '')}</div>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold text-slate-500">
                  <span>👤 بواسطة: ${escapeHtml(n.actorName || 'الإدارة')}</span>
                  ${timeText ? `<span>🕒 ${escapeHtml(timeText)}</span>` : ''}
                </div>
              </div>
              <button onclick="markNotificationAsRead('${escapeHtml(n.id)}')" title="تحديد كمقروء" class="w-7 h-7 rounded-xl bg-white/80 hover:bg-slate-200 text-slate-600 text-xs font-extrabold flex items-center justify-center shrink-0">✕</button>
            </div>`;
          }).join('')}
        </div>`
      : '';

    const overdueHtml = activeOverdue.length > 0
      ? `<div class="space-y-2.5 ${unreadNotifs.length > 0 ? 'pt-4 border-t border-slate-200' : ''}">
          <h4 class="text-sm font-extrabold text-rose-700">🚨 المهام المتأخرة (${activeOverdue.length})</h4>
          <p class="text-[11px] font-bold text-slate-400 text-center">💡 يمكنك سحب أي تنبيه يميناً أو يساراً لإخفائه ↔️</p>
          ${activeOverdue.map(({ task, info }) => {
            const empNames = getTaskAssigneeNames(task);
            const empText = empNames.length ? empNames.join('، ') : 'غير مسند';
            return `
            <div data-overdue-card="${task.id}" class="swipeable-alert p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2">
              <div class="min-w-0 flex-1">
                <div class="font-extrabold text-slate-800 text-sm">${escapeHtml(task.title)}</div>
                <div class="text-xs font-extrabold text-brand-800 mt-1">👤 الموظف المتأخر: ${escapeHtml(empText)}</div>
                <div class="text-xs text-rose-700 font-bold mt-0.5">⏰ متأخرة منذ: ${info.label}</div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button onclick="toggleTaskCompletion('${task.id}'); closeModal();" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">إنجاز ✓</button>
                <button onclick="dismissSingleOverdueAlert('${task.id}')" title="إخفاء التنبيه" class="w-7 h-7 rounded-xl bg-white/80 hover:bg-rose-200 text-rose-700 text-xs font-extrabold flex items-center justify-center">✕</button>
              </div>
            </div>`;
          }).join('')}
          ${hiddenCount > 0 ? `<div class="text-center pt-2"><button onclick="restoreDismissedOverdueAlerts()" class="text-xs font-bold text-slate-500 hover:text-brand-700 underline">إظهار التنبيهات المخفية (${hiddenCount})</button></div>` : ''}
        </div>`
      : (hiddenCount > 0 ? `<div class="text-center pt-2"><button onclick="restoreDismissedOverdueAlerts()" class="text-xs font-bold text-slate-500 hover:text-brand-700 underline">إظهار تنبيهات المهام المتأخرة المخفية (${hiddenCount})</button></div>` : '');

    body = `<div class="space-y-4">${taskUpdatesHtml}${overdueHtml}</div>`;
  }

  openModal(`🔔 مركز التنبيهات (${totalOpenCount})`, body);
  state.isNotificationModalOpen = true;

  // Bind swipe-to-dismiss on each notification card to mark it as read
  document.querySelectorAll('[data-notif-card]').forEach(card => {
    const nid = card.getAttribute('data-notif-card');
    attachSwipeToDismiss(card, () => markNotificationAsRead(nid));
  });

  // Bind swipe-to-dismiss on each overdue card inside the modal
  document.querySelectorAll('[data-overdue-card]').forEach(card => {
    const tid = card.getAttribute('data-overdue-card');
    attachSwipeToDismiss(card, () => dismissSingleOverdueAlert(tid));
  });
};

// ==================== 9. TAB 2: DAILY TO-DO LIST ====================
function getTargetTodoUserId() {
  if (isAdminOrManager()) {
    const sel = document.getElementById('admin-todo-user-select');
    const chosen = sel?.value;
    if (chosen && getScopeUserIds().includes(chosen)) return chosen;
  }
  return state.currentUser.id;
}

window.setTodoDateQuick = function(type) {
  const d = new Date();
  if (type === 'tomorrow') d.setDate(d.getDate() + 1);
  document.getElementById('todo-date').value = toDateStr(d);
};

window.setTodoTimePreset = function(preset) {
  const d = new Date();
  if (preset === '30m') d.setMinutes(d.getMinutes() + 30);
  else if (preset === '60m') d.setMinutes(d.getMinutes() + 60);
  else {
    document.getElementById('todo-time').value = preset;
    return;
  }
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  document.getElementById('todo-time').value = `${hh}:${mm}`;
};

window.setTodoFilter = function(f) {
  state.todoFilter = f;
  renderTodosTab();
};

window.handleAddTodo = async function(e) {
  e.preventDefault();
  if (!fbUser || !state.currentUser) return;
  const text = document.getElementById('todo-text').value.trim();
  if (!text) return;
  await addDoc(pubCol('todos'), {
    userId: getTargetTodoUserId(),
    text,
    date: document.getElementById('todo-date').value || toDateStr(new Date()),
    priority: document.getElementById('todo-priority').value,
    alertTime: document.getElementById('todo-time').value || '',
    done: false,
    createdAt: Date.now()
  });
  document.getElementById('todo-text').value = '';
  document.getElementById('todo-time').value = '';
  showToast('تمت إضافة المهمة اليومية', 'success');
};

window.toggleTodo = async function(id, curDone) {
  await updateDoc(pubDoc('todos', id), { done: !curDone });
};

window.deleteTodo = async function(id) {
  await deleteDoc(pubDoc('todos', id));
};

window.clearCompletedTodos = async function() {
  const uid = getTargetTodoUserId();
  const doneItems = state.todos.filter(t => t.userId === uid && t.done);
  await Promise.all(doneItems.map(t => deleteDoc(pubDoc('todos', t.id))));
  showToast('تم مسح المهام المكتملة', 'info');
};

window.copyTodayTodos = function() {
  const uid = getTargetTodoUserId();
  const todayStr = toDateStr(new Date());
  const items = state.todos.filter(t => t.userId === uid && t.date === todayStr);
  if (!items.length) return showToast('لا توجد مهام لليوم للنسخ', 'warning');
  const lines = [`📝 قائمة مهام اليوم (${todayStr}):`, ...items.map(t => `${t.done ? '✅' : '⬜'} ${t.priority === 'high' ? '🔥 ' : ''}${t.text}${t.alertTime ? ` (⏰ ${t.alertTime})` : ''}`)];
  copyTextToClipboard(lines.join('\n'), 'تم نسخ قائمة اليوم');
};

window.renderTodosTab = function() {
  const uid = getTargetTodoUserId();
  const userTodos = state.todos.filter(t => t.userId === uid);
  const doneCount = userTodos.filter(t => t.done).length;
  const pct = userTodos.length ? Math.round((doneCount / userTodos.length) * 100) : 0;

  document.getElementById('todo-progress-text').textContent = `${doneCount} / ${userTodos.length} (${pct}%)`;
  document.getElementById('todo-progress-bar').style.width = `${pct}%`;

  document.querySelectorAll('.todo-filter-btn').forEach(b => {
    const act = b.dataset.todofilter === state.todoFilter;
    b.className = `todo-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold border transition ${act ? 'bg-brand-700 text-white border-brand-700' : 'bg-white text-slate-600 border-slate-200'}`;
  });

  const filtered = userTodos.filter(t => {
    if (state.todoFilter === 'pending') return !t.done;
    if (state.todoFilter === 'done') return t.done;
    if (state.todoFilter === 'timed') return Boolean(t.alertTime);
    return true;
  });

  const list = document.getElementById('todos-list');
  if (!filtered.length) {
    list.innerHTML = `<div class="text-center py-8 text-slate-400 font-bold text-sm">لا توجد مهام في هذه القائمة.</div>`;
    return;
  }

  list.innerHTML = filtered.map(t => `
    <div class="p-3.5 rounded-2xl border flex items-center justify-between gap-3 transition ${
      t.done ? 'bg-emerald-50/60 border-emerald-200' : 'bg-white border-slate-200'
    }">
      <div onclick="toggleTodo('${t.id}', ${t.done})" class="flex items-center gap-3 cursor-pointer flex-1">
        <div class="w-6 h-6 rounded-lg flex items-center justify-center text-sm font-extrabold shrink-0 ${
          t.done ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300 text-transparent'
        }">✓</div>
        <div>
          <div class="text-sm font-bold ${t.done ? 'line-through text-slate-400' : 'text-slate-800'}">
            ${t.priority === 'high' ? '<span class="text-rose-600">🔥</span> ' : ''}${escapeHtml(t.text)}
          </div>
          <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
            <span>📅 ${t.date}</span>
            ${t.alertTime ? `<span class="text-amber-700 font-bold">⏰ ${t.alertTime}</span>` : ''}
          </div>
        </div>
      </div>
      <button onclick="deleteTodo('${t.id}')" class="p-2 rounded-xl hover:bg-rose-50 text-rose-500 text-xs font-bold">🗑️</button>
    </div>`).join('');
};

function checkTodoReminders() {
  if (!state.currentUser) return;
  const now = new Date();
  const myTodos = state.todos.filter(t => t.userId === state.currentUser.id && !t.done && t.alertTime);
  const due = myTodos.filter(t => {
    const dt = new Date(`${t.date}T${t.alertTime}:00`);
    return !isNaN(dt.getTime()) && now.getTime() >= dt.getTime();
  });

  const badge = document.getElementById('tab-todo-badge');
  const banner = document.getElementById('todo-alert-banner');

  if (due.length > 0) {
    const sig = due.map(t => t.id).sort().join(',');
    badge.textContent = due.length;
    badge.classList.remove('hidden');
    if (state.dismissedTodoBannerKey !== sig) {
      banner.classList.remove('hidden');
      document.getElementById('todo-banner-text').textContent = `تنبيه (${state.currentUser.name}): لديك ${due.length} مهام في To Do List حان موعدها الآن (${due[0].text})`;
    } else {
      banner.classList.add('hidden');
    }
    let playSound = false;
    due.forEach(t => {
      if (!state.alertedTodoIds.has(t.id)) {
        state.alertedTodoIds.add(t.id);
        playSound = true;
      }
    });
    if (playSound) playChime();
  } else {
    badge.classList.add('hidden');
    banner.classList.add('hidden');
  }
}

window.dismissTodoBanner = function() {
  const now = new Date();
  const due = state.todos.filter(t => {
    if (t.userId !== state.currentUser?.id || t.done || !t.alertTime) return false;
    const dt = new Date(`${t.date}T${t.alertTime}:00`);
    return !isNaN(dt.getTime()) && now.getTime() >= dt.getTime();
  });
  state.dismissedTodoBannerKey = due.map(t => t.id).sort().join(',');
  document.getElementById('todo-alert-banner').classList.add('hidden');
};

// ==================== 10. TAB 3: MY IDEAS ====================
function getTargetIdeaUserId() {
  if (isAdminOrManager()) {
    const sel = document.getElementById('admin-idea-user-select');
    const chosen = sel?.value;
    if (chosen && getScopeUserIds().includes(chosen)) return chosen;
  }
  return state.currentUser.id;
}

window.handleIdeaImageSelect = function(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxW = 900;
      const scale = Math.min(1, maxW / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      state.stagedImage = canvas.toDataURL('image/jpeg', 0.72);
      renderIdeaMediaPreview();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
};

window.handleIdeaAudioUpload = function(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 700000) {
    return showToast('حجم الملف الصوتي كبير (الحد الأقصى 700 كيلوبايت)', 'warning');
  }
  const reader = new FileReader();
  reader.onload = (ev) => {
    state.stagedAudio = ev.target.result;
    renderIdeaMediaPreview();
  };
  reader.readAsDataURL(file);
};

window.toggleVoiceRecording = async function() {
  const btn = document.getElementById('btn-record-voice');
  const timerEl = document.getElementById('voice-timer');

  if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
    state.mediaRecorder.stop();
    clearInterval(state.recordingInterval);
    btn.classList.remove('bg-rose-600', 'text-white', 'border-rose-600');
    timerEl.classList.add('hidden');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recordingChunks = [];
    state.mediaRecorder = new MediaRecorder(stream);
    state.mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) state.recordingChunks.push(ev.data); };
    state.mediaRecorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(state.recordingChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onload = (ev) => {
        state.stagedAudio = ev.target.result;
        renderIdeaMediaPreview();
      };
      reader.readAsDataURL(blob);
    };
    state.mediaRecorder.start();
    state.recordingSeconds = 0;
    timerEl.textContent = '00:00';
    timerEl.classList.remove('hidden');
    btn.classList.add('bg-rose-600', 'text-white', 'border-rose-600');
    state.recordingInterval = setInterval(() => {
      state.recordingSeconds++;
      const m = String(Math.floor(state.recordingSeconds / 60)).padStart(2, '0');
      const s = String(state.recordingSeconds % 60).padStart(2, '0');
      timerEl.textContent = `${m}:${s}`;
    }, 1000);
  } catch (err) {
    showToast('تعذر الوصول للميكروفون', 'error');
  }
};

function renderIdeaMediaPreview() {
  const wrap = document.getElementById('idea-media-preview');
  if (!state.stagedImage && !state.stagedAudio) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');
  wrap.innerHTML = `
    ${state.stagedImage ? `<div class="relative"><img src="${state.stagedImage}" class="w-20 h-20 object-cover rounded-xl border" /><button type="button" onclick="clearStagedMedia('image')" class="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-600 text-white text-xs font-bold">✕</button></div>` : ''}
    ${state.stagedAudio ? `<div class="flex items-center gap-2 bg-white p-2 rounded-xl border"><audio controls src="${state.stagedAudio}" class="h-8"></audio><button type="button" onclick="clearStagedMedia('audio')" class="text-rose-600 font-bold text-xs px-1">✕</button></div>` : ''}
  `;
}

window.clearStagedMedia = function(type) {
  if (type === 'image') state.stagedImage = null;
  if (type === 'audio') state.stagedAudio = null;
  renderIdeaMediaPreview();
};

window.handleSaveIdea = async function(e) {
  e.preventDefault();
  if (!fbUser || !state.currentUser) return;
  const title = document.getElementById('idea-title').value.trim();
  if (!title) return;

  try {
    await addDoc(pubCol('ideas'), {
      userId: getTargetIdeaUserId(),
      authorName: state.currentUser.name,
      title,
      category: document.getElementById('idea-category').value,
      description: document.getElementById('idea-desc').value.trim(),
      imageData: state.stagedImage || '',
      audioData: state.stagedAudio || '',
      starred: false,
      comments: [],
      createdAt: Date.now()
    });
    document.getElementById('idea-form').reset();
    state.stagedImage = null;
    state.stagedAudio = null;
    renderIdeaMediaPreview();
    showToast('تم حفظ الفكرة بنجاح 💡', 'success');
  } catch (err) {
    showToast('تعذر حفظ الفكرة (تأكد من حجم الصورة أو الصوت)', 'error');
  }
};

window.toggleIdeaStar = async function(id, cur) {
  await updateDoc(pubDoc('ideas', id), { starred: !cur });
};

window.deleteIdea = async function(id) {
  await deleteDoc(pubDoc('ideas', id));
  showToast('تم حذف الفكرة', 'info');
};

window.addIdeaComment = async function(e, ideaId) {
  e.preventDefault();
  const input = document.getElementById(`comment-input-${ideaId}`);
  const text = input.value.trim();
  if (!text) return;
  const idea = state.ideas.find(i => i.id === ideaId);
  const comments = [...(idea?.comments || []), {
    author: state.currentUser.name,
    role: state.currentUser.role,
    text,
    createdAt: Date.now()
  }];
  await updateDoc(pubDoc('ideas', ideaId), { comments });
  input.value = '';
};

window.openLightbox = function(src) {
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox-download').href = src;
  document.getElementById('lightbox-modal').classList.remove('hidden');
};
window.closeLightbox = function() {
  document.getElementById('lightbox-modal').classList.add('hidden');
};

window.renderIdeasTab = function() {
  const uid = getTargetIdeaUserId();
  const q = (document.getElementById('idea-search').value || '').trim().toLowerCase();
  const fMedia = document.getElementById('idea-filter-media').value;
  const fCat = document.getElementById('idea-filter-cat').value;

  const list = state.ideas.filter(i => {
    if (i.userId !== uid) return false;
    if (q && !i.title.toLowerCase().includes(q) && !(i.description || '').toLowerCase().includes(q)) return false;
    if (fMedia === 'starred' && !i.starred) return false;
    if (fMedia === 'image' && !i.imageData) return false;
    if (fMedia === 'audio' && !i.audioData) return false;
    if (fCat !== 'all' && i.category !== fCat) return false;
    return true;
  });

  const container = document.getElementById('ideas-list');
  if (!list.length) {
    container.innerHTML = `<div class="md:col-span-2 text-center py-10 text-slate-400 font-bold text-sm">لا توجد أفكار مسجلة حالياً.</div>`;
    return;
  }

  container.innerHTML = list.map(i => `
    <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col justify-between gap-3">
      <div class="space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="px-2 py-0.5 rounded-lg bg-brand-50 text-brand-700 text-[11px] font-bold">${escapeHtml(i.category)}</span>
            <h4 class="font-extrabold text-slate-800 text-base mt-1">${escapeHtml(i.title)}</h4>
          </div>
          <div class="flex items-center gap-1">
            <button onclick="toggleIdeaStar('${i.id}', ${Boolean(i.starred)})" class="p-1.5 rounded-lg hover:bg-amber-50 text-lg">${i.starred ? '⭐' : '☆'}</button>
            <button onclick="deleteIdea('${i.id}')" class="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500 text-xs">🗑️</button>
          </div>
        </div>
        ${i.description ? `<p class="text-sm text-slate-600 whitespace-pre-line">${escapeHtml(i.description)}</p>` : ''}
        ${i.imageData ? `<img onclick="openLightbox('${i.imageData}')" src="${i.imageData}" class="w-full max-h-48 object-cover rounded-xl border cursor-pointer hover:opacity-90 transition" />` : ''}
        ${i.audioData ? `<audio controls src="${i.audioData}" class="w-full h-10"></audio>` : ''}
      </div>

      <!-- Comments -->
      <div class="pt-3 border-t border-slate-100 space-y-2">
        <div class="text-xs font-bold text-slate-500">💬 التعليقات (${(i.comments || []).length})</div>
        <div class="space-y-1.5 max-h-36 overflow-y-auto">
          ${(i.comments || []).map(c => `
            <div class="p-2 rounded-xl text-xs ${c.role === 'admin' ? 'bg-medblue-50 text-medblue-900' : (c.role === 'manager' ? 'bg-indigo-50 text-indigo-900' : 'bg-slate-50 text-slate-700')}">
              <span class="font-extrabold">${escapeHtml(c.author)}:</span> ${escapeHtml(c.text)}
            </div>`).join('')}
        </div>
        <form onsubmit="addIdeaComment(event, '${i.id}')" class="flex gap-1.5 pt-1">
          <input id="comment-input-${i.id}" type="text" placeholder="أضف تعليقاً أو توجيهاً..."
            class="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs outline-none focus:border-brand-600" />
          <button type="submit" class="px-3 py-1.5 rounded-xl bg-brand-700 text-white text-xs font-bold">إرسال</button>
        </form>
      </div>
    </div>`).join('');
};

// ==================== 11. TAB 4: EMPLOYEE PERFORMANCE (ADMIN & MANAGER) ====================
window.renderPerformanceTab = function() {
  if (!isAdminOrManager()) return;
  const targetUsers = isAdmin()
    ? state.users
    : state.users.filter(u => getManagedUserIds().includes(u.id));

  document.getElementById('perf-period-subtitle').textContent =
    `${typeof state.selectedWeek === 'number' ? `الأسبوع ${state.selectedWeek}` : (state.selectedWeek === 'month' ? 'الشهر كله' : 'كل المهام')} — ${MONTHS_AR[state.selectedMonth]} ${state.selectedYear}` +
    (isManager() ? ` • فريقك التابع (${targetUsers.length} موظفين)` : '');

  const stats = targetUsers.map(u => {
    const uTasks = state.tasks.filter(t => (t.assignees || []).includes(u.id));
    const done = uTasks.filter(t => isTaskDone(t.id)).length;
    const overdue = uTasks.filter(t => getTaskOverdueInfo(t).overdue).length;
    const pct = uTasks.length ? Math.round((done / uTasks.length) * 100) : 0;
    return { user: u, total: uTasks.length, done, pending: uTasks.length - done, overdue, pct };
  });

  // Bar Chart
  const ctx = document.getElementById('emp-perf-chart');
  if (state.charts.empPerf) state.charts.empPerf.destroy();
  state.charts.empPerf = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: stats.map(s => s.user.name),
      datasets: [{
        label: 'نسبة الإنجاز %',
        data: stats.map(s => s.pct),
        backgroundColor: '#0f766e',
        borderRadius: 10
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { y: { beginAtZero: true, max: 100 } },
      plugins: { legend: { display: false } }
    }
  });

  // Overdue Now (scoped to admin all tasks or manager visible tasks)
  const scopedTasks = isAdmin() ? state.tasks : getVisibleTasksForUser();
  const allOverdue = scopedTasks
    .map(t => ({ task: t, info: getTaskOverdueInfo(t) }))
    .filter(x => x.info.overdue)
    .sort((a, b) => b.info.ms - a.info.ms);

  const overEl = document.getElementById('perf-overdue-list');
  overEl.innerHTML = allOverdue.length === 0
    ? `<div class="text-sm text-emerald-700 font-bold">🎉 لا توجد مهام متأخرة حالياً.</div>`
    : allOverdue.map(({ task, info }) => {
        const names = (task.assignees || []).map(id => state.users.find(u => u.id === id)?.name).filter(Boolean).join('، ');
        return `
          <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <span class="font-extrabold text-slate-800">${escapeHtml(task.title)}</span>
              <span class="text-xs text-slate-500 mr-2">(${escapeHtml(names || 'غير مسند')})</span>
            </div>
            <span class="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-extrabold">تأخير: ${info.label}</span>
          </div>`;
      }).join('');

  // Team Cards
  const teamCardsEl = document.getElementById('perf-team-cards');
  if (stats.length === 0) {
    teamCardsEl.innerHTML = `
      <div class="md:col-span-2 lg:col-span-3 bg-white rounded-2xl p-8 border border-dashed border-slate-300 text-center">
        <p class="text-slate-600 font-bold text-sm">لم يتم ربط موظفين بحساب مدير القسم حتى الآن.</p>
        <p class="text-xs text-slate-400 mt-1">يمكن للأدمن تحديد الموظفين التابعين لك من تبويب «إدارة الموظفين والصلاحيات».</p>
      </div>`;
  } else {
    teamCardsEl.innerHTML = stats.map(s => `
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h4 class="font-extrabold text-slate-800">${escapeHtml(s.user.name)}</h4>
            <p class="text-xs text-slate-500">${escapeHtml(s.user.title || '')}</p>
          </div>
          <span class="text-lg font-extrabold text-brand-700">${s.pct}%</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div class="bg-emerald-50 text-emerald-700 rounded-xl p-2 font-bold">تمت: ${s.done}</div>
          <div class="bg-slate-100 text-slate-700 rounded-xl p-2 font-bold">متبقية: ${s.pending}</div>
          <div class="bg-rose-50 text-rose-700 rounded-xl p-2 font-bold">متأخرة: ${s.overdue}</div>
        </div>
        <div class="flex items-center gap-1.5 pt-2 border-t border-slate-100">
          <button onclick="openEmployeeTasksModal('${s.user.id}')" class="flex-1 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold transition">📋 المهام</button>
          <button onclick="jumpToEmployeeTodos('${s.user.id}')" class="flex-1 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-800 text-xs font-bold transition">📝 To Do List</button>
          <button onclick="jumpToEmployeeIdeas('${s.user.id}')" class="flex-1 py-1.5 rounded-xl bg-medblue-50 hover:bg-medblue-100 text-medblue-800 text-xs font-bold transition">💡 أفكاري</button>
        </div>
      </div>`).join('');
  }

  // Activity Log (filtered for manager to his team/tasks only)
  const scopeIds = new Set(getScopeUserIds());
  const scopeNames = new Set(getScopeUsers().map(u => u.name));
  const visibleTaskIds = new Set(scopedTasks.map(t => t.id));
  const visibleTaskTitles = new Set(scopedTasks.map(t => t.title));

  const filteredLogs = isAdmin()
    ? state.activityLogs
    : state.activityLogs.filter(l =>
        (l.actorId && scopeIds.has(l.actorId)) ||
        scopeNames.has(l.actorName) ||
        (l.taskId && visibleTaskIds.has(l.taskId)) ||
        visibleTaskTitles.has(l.taskTitle)
      );

  const logEl = document.getElementById('activity-log-list');
  logEl.innerHTML = filteredLogs.length === 0
    ? `<div class="text-xs text-slate-400">لا توجد حركات مسجلة بعد.</div>`
    : filteredLogs.slice(0, 30).map(l => `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span class="font-extrabold text-brand-800">${escapeHtml(l.actorName)}</span>
            <span class="text-slate-600">حدّث مهمة</span>
            <span class="font-bold text-slate-800">«${escapeHtml(l.taskTitle)}»</span>
            <span class="px-1.5 py-0.5 rounded bg-white border font-bold ${l.status.includes('✓') ? 'text-emerald-700' : 'text-rose-700'}">${escapeHtml(l.status)}</span>
          </div>
          <span class="text-slate-400">${new Date(l.timestamp).toLocaleString('ar-EG')}</span>
        </div>`).join('');
};

window.jumpToEmployeeTodos = function(uid) {
  if (!canManageEmployee(uid) && uid !== state.currentUser?.id) return;
  document.getElementById('admin-todo-user-select').value = uid;
  switchTab('todos');
};
window.jumpToEmployeeIdeas = function(uid) {
  if (!canManageEmployee(uid) && uid !== state.currentUser?.id) return;
  document.getElementById('admin-idea-user-select').value = uid;
  switchTab('ideas');
};

// Employee Tasks Management Modal (from Performance Tab — Admin & Department Manager for his team)
window.openEmployeeTasksModal = function(uid, searchQ = '') {
  if (!canManageEmployee(uid)) {
    showToast('ليس لديك صلاحية التحكم في مهام هذا الموظف', 'error');
    return;
  }
  const u = state.users.find(x => x.id === uid);
  if (!u) return;

  const scopedPool = isAdmin() ? state.tasks : getVisibleTasksForUser();
  const assigned = scopedPool.filter(t => (t.assignees || []).includes(uid));
  const unassigned = scopedPool.filter(t => !(t.assignees || []).includes(uid));
  const q = (searchQ || '').trim().toLowerCase();

  const assignedHtml = assigned.length === 0
    ? `<div class="text-xs text-slate-400 p-3 bg-slate-50 rounded-xl text-center">لا توجد مهام مسندة لهذا الموظف حالياً.</div>`
    : assigned.map(t => {
        const dept = state.departments.find(d => d.id === t.deptId)?.name || '';
        return `
          <div class="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-extrabold text-slate-800 truncate">${escapeHtml(t.title)}</div>
              <div class="flex flex-wrap items-center gap-1 mt-1">
                ${dept ? `<span class="text-[10px] text-slate-500 font-bold">${escapeHtml(dept)}</span>` : ''}
                ${formatTaskTypeBadge(t)}
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button onclick="unassignTaskFromEmployee('${t.id}', '${uid}')" title="إزالة من الموظف" class="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[11px] font-bold">إزالة</button>
              ${canDeleteTask(t) ? `<button onclick="confirmDeleteTaskFromEmpModal('${t.id}', '${uid}')" title="حذف المهمة نهائياً" class="px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 text-[11px] font-bold">🗑️</button>` : ''}
            </div>
          </div>`;
      }).join('');

  const otherGroupsHtml = state.departments.map(d => {
    const dTasks = unassigned.filter(t => t.deptId === d.id && (!q || t.title.toLowerCase().includes(q)));
    if (!dTasks.length) return '';
    return `
      <div class="space-y-1.5">
        <div class="text-[11px] font-extrabold text-brand-700">${escapeHtml(d.name)}</div>
        ${dTasks.map(t => `
          <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-slate-700 truncate">${escapeHtml(t.title)}</span>
            <button onclick="assignTaskToEmployee('${t.id}', '${uid}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-brand-700 hover:bg-brand-800 text-white text-[11px] font-bold">+ إسناد</button>
          </div>`).join('')}
      </div>`;
  }).join('');

  openModal(`📋 إدارة مهام — ${escapeHtml(u.name)}`, `
    <div class="space-y-4">
      <button onclick="openTaskModal(null, '${uid}')" class="w-full py-2.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs sm:text-sm font-bold shadow-sm transition">
        ➕ إنشاء مهمة جديدة لهذا الموظف
      </button>

      <div>
        <div class="text-xs font-extrabold text-slate-700 mb-2">المهام المسندة حالياً (${assigned.length})</div>
        <div class="space-y-2 max-h-48 overflow-y-auto">${assignedHtml}</div>
      </div>

      <div class="pt-3 border-t border-slate-200">
        <div class="flex items-center justify-between gap-2 mb-2">
          <span class="text-xs font-extrabold text-slate-700">إضافة من المهام المسجلة</span>
          <input type="text" value="${escapeHtml(searchQ)}" oninput="openEmployeeTasksModal('${uid}', this.value)" placeholder="🔍 بحث سريع..."
            class="px-2.5 py-1 rounded-lg border border-slate-300 text-xs outline-none focus:border-brand-600" />
        </div>
        <div class="space-y-2.5 max-h-48 overflow-y-auto">
          ${otherGroupsHtml || '<div class="text-xs text-slate-400 text-center py-3">لا توجد مهام أخرى متاحة للإسناد.</div>'}
        </div>
      </div>
    </div>`);
};

window.assignTaskToEmployee = async function(taskId, uid) {
  if (!canManageEmployee(uid)) return;
  const t = state.tasks.find(x => x.id === taskId);
  if (!t || !canEditTask(t)) return;
  const alreadyAssigned = (t.assignees || []).includes(uid);
  const next = Array.from(new Set([...(t.assignees || []), uid]));
  await updateDoc(pubDoc('tasks', taskId), { assignees: next });
  if (!alreadyAssigned) {
    await createTaskNotification({
      targetUserId: uid,
      action: 'add',
      taskTitle: t.title,
      details: 'تم إسناد هذه المهمة لك'
    });
  }
  showToast('تم إسناد المهمة للموظف', 'success');
  setTimeout(() => openEmployeeTasksModal(uid), 150);
};

window.unassignTaskFromEmployee = async function(taskId, uid) {
  if (!canManageEmployee(uid)) return;
  const t = state.tasks.find(x => x.id === taskId);
  if (!t) return;
  const wasAssigned = (t.assignees || []).includes(uid);
  const next = (t.assignees || []).filter(id => id !== uid);
  await updateDoc(pubDoc('tasks', taskId), { assignees: next });
  if (wasAssigned) {
    await createTaskNotification({
      targetUserId: uid,
      action: 'delete',
      taskTitle: t.title,
      details: 'تمت إزالة هذه المهمة من مهامك'
    });
  }
  showToast('تمت إزالة المهمة من الموظف', 'info');
  setTimeout(() => openEmployeeTasksModal(uid), 150);
};

window.confirmDeleteTaskFromEmpModal = function(taskId, uid) {
  const t = state.tasks.find(x => x.id === taskId);
  if (!canManageEmployee(uid) || !canDeleteTask(t)) {
    showToast('لا يمكن حذف مهمة مشتركة مع موظفين خارج فريقك', 'warning');
    return;
  }
  openModal('🗑️ تأكيد الحذف النهائي', `
    <p class="text-sm text-slate-600 mb-5">هل أنت متأكد من حذف هذه المهمة نهائياً من النظام بالكامل؟</p>
    <div class="flex items-center gap-2 justify-end">
      <button onclick="openEmployeeTasksModal('${uid}')" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold">إلغاء</button>
      <button onclick="executeDeleteTaskFromEmpModal('${taskId}', '${uid}')" class="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold">نعم، حذف نهائي</button>
    </div>`);
};

window.executeDeleteTaskFromEmpModal = async function(taskId, uid) {
  const t = state.tasks.find(x => x.id === taskId);
  if (!canManageEmployee(uid) || !canDeleteTask(t)) return;
  await deleteDoc(pubDoc('tasks', taskId));
  await Promise.all((t.assignees || []).map(targetUserId => createTaskNotification({
    targetUserId,
    action: 'delete',
    taskTitle: t.title,
    details: 'تم حذف المهمة نهائياً من النظام'
  })));
  showToast('تم حذف المهمة نهائياً', 'info');
  setTimeout(() => openEmployeeTasksModal(uid), 150);
};

// ==================== 12. TAB 5: SUMMARY & WEEKS COMPARISON ====================
window.renderSummaryTab = function() {
  const visible = getVisibleTasksForUser();

  // 5-Week Chart
  const pcts = [1, 2, 3, 4, 5].map(w => {
    const d = visible.filter(t => isTaskDone(t.id, state.selectedYear, state.selectedMonth, w)).length;
    return visible.length ? Math.round((d / visible.length) * 100) : 0;
  });

  const ctx = document.getElementById('weeks-compare-chart');
  if (state.charts.weeksCompare) state.charts.weeksCompare.destroy();
  state.charts.weeksCompare = new Chart(ctx, {
    type: 'line',
    data: {
      labels: ['الأسبوع 1', 'الأسبوع 2', 'الأسبوع 3', 'الأسبوع 4', 'الأسبوع 5'],
      datasets: [{
        label: 'نسبة الإنجاز %',
        data: pcts,
        borderColor: '#0284c7',
        backgroundColor: 'rgba(2, 132, 199, 0.12)',
        fill: true,
        tension: 0.35,
        pointRadius: 5
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100 } } }
  });

  // Matrix Table
  const q = (document.getElementById('matrix-search').value || '').trim().toLowerCase();
  const fDept = document.getElementById('matrix-dept').value;
  const fType = document.getElementById('matrix-type').value;

  const filtered = visible.filter(t => {
    if (q && !t.title.toLowerCase().includes(q)) return false;
    if (fDept !== 'all' && t.deptId !== fDept) return false;
    if (fType !== 'all' && t.type !== fType) return false;
    return true;
  });

  document.getElementById('matrix-tbody').innerHTML = filtered.map(t => {
    const dept = state.departments.find(d => d.id === t.deptId)?.name || '';
    return `
      <tr class="hover:bg-slate-50">
        <td class="p-3 font-bold text-slate-800">${escapeHtml(t.title)}</td>
        <td class="p-3 text-xs text-slate-500">${escapeHtml(dept)}</td>
        ${[1, 2, 3, 4, 5].map(w => {
          const d = isTaskDone(t.id, state.selectedYear, state.selectedMonth, w);
          return `<td class="p-2 text-center">
            <button onclick="toggleTaskCompletion('${t.id}', ${state.selectedYear}, ${state.selectedMonth}, ${w})"
              class="w-8 h-8 rounded-xl font-extrabold text-xs transition ${d ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-700 hover:bg-rose-200'}">
              ${d ? '✓' : '✗'}
            </button>
          </td>`;
        }).join('')}
      </tr>`;
  }).join('');

  // Detailed Report
  const detW = Number(document.getElementById('detail-week-select').value);
  const doneList = visible.filter(t => isTaskDone(t.id, state.selectedYear, state.selectedMonth, detW));
  const pendList = visible.filter(t => !isTaskDone(t.id, state.selectedYear, state.selectedMonth, detW));

  document.getElementById('detail-done-list').innerHTML = doneList.length
    ? doneList.map(t => `<li class="flex items-center gap-2 text-emerald-900 font-bold"><span>✓</span><span>${escapeHtml(t.title)}</span></li>`).join('')
    : `<li class="text-slate-400 text-xs">لا توجد مهام منجزة في هذا الأسبوع.</li>`;

  document.getElementById('detail-pending-list').innerHTML = pendList.length
    ? pendList.map(t => `<li class="flex items-center gap-2 text-rose-900 font-bold"><span>✗</span><span>${escapeHtml(t.title)}</span></li>`).join('')
    : `<li class="text-emerald-700 text-xs font-bold">🎉 تم إنجاز جميع المهام!</li>`;
};

// ==================== 13. TAB 6: EMPLOYEES & PERMISSIONS (ADMIN) ====================
window.renderEmployeesTab = function() {
  if (!isAdmin()) return;
  document.getElementById('employees-grid').innerHTML = state.users.map(u => {
    const assignedCount = state.tasks.filter(t => (t.assignees || []).includes(u.id)).length;
    const managedNames = u.role === 'manager'
      ? (u.managedUserIds || []).map(id => state.users.find(x => x.id === id)?.name).filter(Boolean)
      : [];
    const roleBadgeCls = u.role === 'admin'
      ? 'bg-brand-100 text-brand-800'
      : (u.role === 'manager' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-700');
    const roleBadgeTxt = u.role === 'admin' ? 'أدمن' : (u.role === 'manager' ? '👔 مدير قسم' : 'موظف');

    return `
      <div class="bg-slate-50/70 rounded-2xl p-4 border ${u.active === false ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200'} space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <h4 class="font-extrabold text-slate-800">${escapeHtml(u.name)}</h4>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${roleBadgeCls}">
                ${roleBadgeTxt}
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(u.title || '')}</p>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-extrabold ${u.active === false ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-700'}">
            ${u.active === false ? 'موقوف' : 'نشط'}
          </span>
        </div>

        <div class="bg-white rounded-xl p-2.5 border border-slate-200 text-xs space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">المستخدم:</span><span class="font-bold">${escapeHtml(u.username)}</span></div>
          <div class="flex justify-between"><span class="text-slate-400">كلمة المرور:</span><span class="font-bold">••••••</span></div>
          <div class="flex justify-between"><span class="text-slate-400">المهام المسندة:</span><span class="font-bold text-brand-700">${assignedCount}</span></div>
          ${u.role === 'manager' ? `
            <div class="pt-1.5 mt-1 border-t border-slate-100">
              <span class="text-slate-400 block mb-1">الفريق التابع (${managedNames.length}):</span>
              <div class="flex flex-wrap gap-1">
                ${managedNames.length
                  ? managedNames.map(n => `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold">${escapeHtml(n)}</span>`).join('')
                  : '<span class="text-[10px] text-amber-600 font-bold">لم يتم تحديد موظفين بعد</span>'}
              </div>
            </div>` : ''}
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button onclick="copyUserCreds('${u.id}')" class="flex-1 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold">📋 نسخ الدخول</button>
          <button onclick="openAssignTasksModal('${u.id}')" class="flex-1 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-800 text-xs font-bold">📌 تخصيص المهام</button>
        </div>
        ${u.role === 'manager' ? `
          <button onclick="openManagerTeamModal('${u.id}')" class="w-full py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition">
            👥 تحديد الموظفين التابعين لمدير القسم
          </button>` : ''}
        <div class="flex items-center gap-1.5">
          <button onclick="openEmployeeModal('${u.id}')" class="flex-1 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-slate-200 text-xs font-bold">✏️ تعديل</button>
          ${u.id !== state.currentUser.id ? `
            <button onclick="toggleUserActive('${u.id}', ${u.active !== false})" class="flex-1 py-1.5 rounded-xl text-xs font-bold ${u.active === false ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
              ${u.active === false ? '✅ تفعيل الدخول' : '🚫 إيقاف الدخول'}
            </button>` : ''}
        </div>
      </div>`;
  }).join('');
};

window.copyUserCreds = function(uid) {
  const u = state.users.find(x => x.id === uid);
  if (!u) return;
  copyTextToClipboard(`بيانات الدخول للوحة مهام د. سامح:\nالاسم: ${u.name}\nاسم المستخدم: ${u.username}\nكلمة المرور: ${u.password}`, 'تم نسخ بيانات الدخول');
};

window.toggleUserActive = async function(uid, currentlyActive) {
  await updateDoc(pubDoc('users', uid), { active: !currentlyActive });
  showToast(currentlyActive ? 'تم إيقاف دخول الموظف فورياً' : 'تم تفعيل حساب الموظف', 'info');
};

// ==================== 14. MODALS (TASK, NOTE, DEADLINE, DEPTS, EMPLOYEE, ASSIGN, PDF) ====================
function openModal(title, htmlContent) {
  state.isNotificationModalOpen = false;
  const box = document.getElementById('modal-content');
  box.innerHTML = `
    <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
      <h3 class="text-base sm:text-lg font-extrabold text-slate-800">${title}</h3>
      <button onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold">✕</button>
    </div>
    ${htmlContent}`;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

window.closeModal = function() {
  state.isNotificationModalOpen = false;
  document.getElementById('modal-backdrop').classList.add('hidden');
};

// Add / Edit Task Modal
window.openTaskModal = function(taskId = null, preAssignUserId = null) {
  if (!isAdminOrManager()) return;
  const t = taskId ? state.tasks.find(x => x.id === taskId) : null;
  if (t && !canEditTask(t)) {
    showToast('ليس لديك صلاحية تعديل هذه المهمة', 'error');
    return;
  }
  const deptOpts = state.departments.map(d => `<option value="${d.id}" ${t?.deptId === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
  const assignableUsers = isAdmin() ? state.users : getScopeUsers();
  const empChecks = assignableUsers.map(u => {
    const isChecked = t ? (t.assignees || []).includes(u.id) : (preAssignUserId ? u.id === preAssignUserId : false);
    return `
    <label class="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer text-xs font-bold">
      <input type="checkbox" name="task-assignees" value="${u.id}" ${isChecked ? 'checked' : ''} class="accent-brand-700" />
      <span>${escapeHtml(u.name)}${u.id === state.currentUser?.id && isManager() ? ' (أنا)' : ''}</span>
    </label>`;
  }).join('');

  const html = `
    <form onsubmit="saveTaskForm(event, '${taskId || ''}')" class="space-y-4">
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">اسم المهمة</label>
        <input id="m-task-title" type="text" required value="${escapeHtml(t?.title || '')}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-brand-600" />
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">القسم</label>
          <select id="m-task-dept" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold outline-none">${deptOpts}</select>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">نوع المهمة</label>
          <select id="m-task-type" onchange="toggleTaskTypeFields()" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold outline-none">
            <option value="continuous" ${(!t || t.type === 'continuous') ? 'selected' : ''}>🔁 مستمرة</option>
            <option value="weekly" ${t?.type === 'weekly' ? 'selected' : ''}>📆 أسبوعية</option>
            <option value="monthly" ${t?.type === 'monthly' ? 'selected' : ''}>🗓️ شهرية (مرة شهرياً)</option>
            <option value="once" ${t?.type === 'once' ? 'selected' : ''}>1️⃣ مرة واحدة فقط</option>
          </select>
        </div>
      </div>

      <div id="m-type-weekly" class="hidden grid grid-cols-2 gap-3 bg-purple-50/60 p-3 rounded-xl border border-purple-200">
        <div>
          <label class="block text-xs font-bold text-purple-800 mb-1">يوم الأسبوع</label>
          <select id="m-task-weekday" class="w-full px-3 py-2 rounded-xl border bg-white text-sm font-bold">
            ${DAYS_AR.map((d, i) => `<option value="${i}" ${Number(t?.weekDay) === i ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold text-purple-800 mb-1">آخر ساعة للتسليم</label>
          <input id="m-task-weekly-time" type="time" value="${t?.cutoffTime || '17:00'}" class="w-full px-3 py-2 rounded-xl border bg-white text-sm font-bold" />
        </div>
      </div>

      <div id="m-type-monthly" class="hidden space-y-2.5 bg-teal-50/70 p-3 rounded-xl border border-teal-200">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label class="block text-xs font-bold text-teal-900 mb-1">الأسبوع خلال الشهر</label>
            <select id="m-task-monthly-week" onchange="updateMonthlyPreview()" class="w-full px-2.5 py-2 rounded-xl border bg-white text-xs font-bold">
              <option value="1" ${Number(t?.monthlyWeek || 1) === 1 ? 'selected' : ''}>الأسبوع 1 (1–7)</option>
              <option value="2" ${Number(t?.monthlyWeek) === 2 ? 'selected' : ''}>الأسبوع 2 (8–14)</option>
              <option value="3" ${Number(t?.monthlyWeek) === 3 ? 'selected' : ''}>الأسبوع 3 (15–21)</option>
              <option value="4" ${Number(t?.monthlyWeek) === 4 ? 'selected' : ''}>الأسبوع 4 (22–28)</option>
              <option value="5" ${Number(t?.monthlyWeek) === 5 ? 'selected' : ''}>الأسبوع 5 / الأخير</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-teal-900 mb-1">اليوم خلال الأسبوع</label>
            <select id="m-task-monthly-day" onchange="updateMonthlyPreview()" class="w-full px-2.5 py-2 rounded-xl border bg-white text-xs font-bold">
              ${DAYS_AR.map((d, i) => `<option value="${i}" ${Number(t?.monthlyDay || 0) === i ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-teal-900 mb-1">آخر وقت للتسليم</label>
            <input id="m-task-monthly-time" type="time" value="${t?.cutoffTime || '17:00'}" class="w-full px-2.5 py-2 rounded-xl border bg-white text-xs font-bold" />
          </div>
        </div>
        <div id="m-monthly-preview" class="text-xs font-extrabold text-teal-800 bg-white/80 rounded-lg px-3 py-1.5 border border-teal-200/70"></div>
      </div>

      <div id="m-type-once" class="hidden grid grid-cols-2 gap-3 bg-amber-50/60 p-3 rounded-xl border border-amber-200">
        <div>
          <label class="block text-xs font-bold text-amber-800 mb-1">التاريخ المحدد</label>
          <input id="m-task-once-date" type="date" value="${t?.specificDate || toDateStr(new Date())}" class="w-full px-3 py-2 rounded-xl border bg-white text-sm font-bold" />
        </div>
        <div>
          <label class="block text-xs font-bold text-amber-800 mb-1">آخر ساعة للتسليم</label>
          <input id="m-task-once-time" type="time" value="${t?.cutoffTime || '17:00'}" class="w-full px-3 py-2 rounded-xl border bg-white text-sm font-bold" />
        </div>
      </div>

      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">وصف مختصر (اختياري)</label>
        <textarea id="m-task-desc" rows="2" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm outline-none">${escapeHtml(t?.description || '')}</textarea>
      </div>

      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1.5">المسؤولون عن المهمة</label>
        <div class="grid grid-cols-2 gap-2">${empChecks}</div>
      </div>

      <button type="submit" class="w-full py-3 rounded-xl bg-brand-700 hover:bg-brand-800 text-white font-bold text-sm shadow">
        ${t ? 'حفظ التعديلات' : 'إضافة المهمة'}
      </button>
    </form>`;

  openModal(t ? '✏️ تعديل المهمة' : '➕ إضافة مهمة جديدة', html);
  toggleTaskTypeFields();
};

window.toggleTaskTypeFields = function() {
  const type = document.getElementById('m-task-type')?.value;
  document.getElementById('m-type-weekly')?.classList.toggle('hidden', type !== 'weekly');
  document.getElementById('m-type-monthly')?.classList.toggle('hidden', type !== 'monthly');
  document.getElementById('m-type-once')?.classList.toggle('hidden', type !== 'once');
  if (type === 'monthly') updateMonthlyPreview();
};

window.updateMonthlyPreview = function() {
  const el = document.getElementById('m-monthly-preview');
  if (!el) return;
  const mWeek = Number(document.getElementById('m-task-monthly-week')?.value || 1);
  const mDay = Number(document.getElementById('m-task-monthly-day')?.value || 0);
  const dt = getMonthlyTaskDate({ monthlyWeek: mWeek, monthlyDay: mDay }, state.selectedYear, state.selectedMonth);
  if (dt) {
    el.textContent = `📅 موعدها في ${MONTHS_AR[state.selectedMonth]} ${state.selectedYear}: ${DAYS_AR[dt.getDay()]} ${dt.getDate()} ${MONTHS_AR[state.selectedMonth]}`;
  }
};

window.saveTaskForm = async function(e, taskId) {
  e.preventDefault();
  if (!isAdminOrManager()) return;
  const type = document.getElementById('m-task-type').value;
  const checkedAssignees = Array.from(document.querySelectorAll('input[name="task-assignees"]:checked')).map(c => c.value);

  // If a department manager edits a shared task, preserve assignees outside his scope
  let assignees = checkedAssignees;
  if (isManager()) {
    const scope = new Set(getScopeUserIds());
    assignees = checkedAssignees.filter(id => scope.has(id));
    if (taskId) {
      const existing = state.tasks.find(x => x.id === taskId);
      const outsiders = (existing?.assignees || []).filter(id => !scope.has(id));
      assignees = Array.from(new Set([...outsiders, ...assignees]));
    }
  }

  const data = {
    title: document.getElementById('m-task-title').value.trim(),
    deptId: document.getElementById('m-task-dept').value,
    type,
    description: document.getElementById('m-task-desc').value.trim(),
    assignees,
    weekDay: type === 'weekly' ? Number(document.getElementById('m-task-weekday').value) : '',
    monthlyWeek: type === 'monthly' ? Number(document.getElementById('m-task-monthly-week').value) : '',
    monthlyDay: type === 'monthly' ? Number(document.getElementById('m-task-monthly-day').value) : '',
    specificDate: type === 'once' ? document.getElementById('m-task-once-date').value : '',
    cutoffTime: type === 'weekly'
      ? document.getElementById('m-task-weekly-time').value
      : (type === 'monthly'
        ? document.getElementById('m-task-monthly-time').value
        : (type === 'once' ? document.getElementById('m-task-once-time').value : ''))
  };

  if (taskId) {
    const prevTask = state.tasks.find(x => x.id === taskId);
    await updateDoc(pubDoc('tasks', taskId), data);
    if (prevTask) {
      await notifyTaskChangeForEdit(prevTask, { ...prevTask, ...data });
    }
    showToast('تم تحديث المهمة', 'success');
  } else {
    data.createdBy = state.currentUser.id;
    data.createdAt = Date.now();
    await addDoc(pubCol('tasks'), data);
    await Promise.all((data.assignees || []).map(targetUserId => createTaskNotification({
      targetUserId,
      action: 'add',
      taskTitle: data.title,
      details: 'تمت إضافة مهمة جديدة وإسنادها لك'
    })));
    showToast('تمت إضافة المهمة بنجاح', 'success');
  }
  closeModal();
};

window.confirmDeleteTask = function(taskId) {
  const t = state.tasks.find(x => x.id === taskId);
  if (!canDeleteTask(t)) {
    showToast('لا يمكنك حذف هذه المهمة لأنها تتضمن موظفين خارج فريقك', 'warning');
    return;
  }
  openModal('🗑️ تأكيد الحذف', `
    <p class="text-sm text-slate-600 mb-5">هل أنت متأكد من حذف هذه المهمة نهائياً؟</p>
    <div class="flex items-center gap-2 justify-end">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold">إلغاء</button>
      <button onclick="executeDeleteTask('${taskId}')" class="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold">نعم، حذف</button>
    </div>`);
};

window.executeDeleteTask = async function(taskId) {
  const t = state.tasks.find(x => x.id === taskId);
  if (!canDeleteTask(t)) return;
  await deleteDoc(pubDoc('tasks', taskId));
  await Promise.all((t.assignees || []).map(targetUserId => createTaskNotification({
    targetUserId,
    action: 'delete',
    taskTitle: t.title,
    details: 'تم حذف المهمة نهائياً من النظام'
  })));
  closeModal();
  showToast('تم حذف المهمة', 'info');
};

// Weekly Note Modal
window.openNoteModal = function(taskId) {
  const t = state.tasks.find(x => x.id === taskId);
  const curNote = getTaskNote(taskId);
  openModal(`📝 ملاحظة أسبوعية — ${escapeHtml(t?.title || '')}`, `
    <form onsubmit="saveNoteForm(event, '${taskId}')" class="space-y-4">
      <textarea id="m-note-text" rows="4" placeholder="اكتب ملاحظتك لهذا الأسبوع..." class="w-full p-3 rounded-xl border border-slate-300 text-sm outline-none focus:border-brand-600">${escapeHtml(curNote)}</textarea>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-brand-700 text-white font-bold text-sm">حفظ الملاحظة</button>
    </form>`);
};

window.saveNoteForm = async function(e, taskId) {
  e.preventDefault();
  await setDoc(pubDoc('notes', compKey(taskId)), {
    text: document.getElementById('m-note-text').value.trim(),
    updatedBy: state.currentUser.name,
    updatedAt: Date.now()
  });
  closeModal();
  showToast('تم حفظ الملاحظة', 'success');
};

// Quick Deadline Modal
window.openDeadlineModal = function(taskId) {
  const t = state.tasks.find(x => x.id === taskId);
  if (!t) return;
  openModal(`⏰ ضبط موعد الانتهاء — ${escapeHtml(t.title)}`, `
    <form onsubmit="saveDeadlineForm(event, '${taskId}')" class="space-y-4">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">التاريخ</label>
          <input id="m-dl-date" type="date" value="${t.type === 'once' ? (t.specificDate || '') : (t.deadlineDate || '')}" class="w-full px-3 py-2 rounded-xl border text-sm font-bold" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">الوقت</label>
          <input id="m-dl-time" type="time" value="${t.cutoffTime || t.deadlineTime || '17:00'}" class="w-full px-3 py-2 rounded-xl border text-sm font-bold" />
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-medblue-600 text-white font-bold text-sm">حفظ الموعد</button>
    </form>`);
};

window.saveDeadlineForm = async function(e, taskId) {
  e.preventDefault();
  const t = state.tasks.find(x => x.id === taskId);
  if (!t) return;
  const prevTask = { ...t };
  const d = document.getElementById('m-dl-date').value;
  const tm = document.getElementById('m-dl-time').value;
  const patch = t.type === 'once' ? { specificDate: d, cutoffTime: tm } : ((t.type === 'weekly' || t.type === 'monthly') ? { cutoffTime: tm } : { deadlineDate: d, deadlineTime: tm });
  await updateDoc(pubDoc('tasks', taskId), patch);
  await notifyTaskChangeForEdit(prevTask, { ...prevTask, ...patch });
  closeModal();
  showToast('تم تحديث الموعد', 'success');
};

// Manage Departments Modal
window.openDeptsModal = function() {
  if (!isAdmin()) return;
  const listHtml = state.departments.map(d => `
    <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
      <span class="text-sm font-bold text-slate-700">${escapeHtml(d.name)}</span>
      <button onclick="deleteDept('${d.id}')" class="text-rose-600 text-xs font-bold px-2 py-1 hover:bg-rose-50 rounded-lg">حذف</button>
    </div>`).join('');

  openModal('🏷️ إدارة الأقسام', `
    <div class="space-y-4">
      <form onsubmit="addDeptForm(event)" class="flex gap-2">
        <input id="m-new-dept" type="text" required placeholder="اسم القسم الجديد..." class="flex-1 px-3 py-2 rounded-xl border text-sm outline-none" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-brand-700 text-white text-sm font-bold">إضافة</button>
      </form>
      <div class="space-y-2 max-h-64 overflow-y-auto">${listHtml}</div>
    </div>`);
};

window.addDeptForm = async function(e) {
  e.preventDefault();
  const name = document.getElementById('m-new-dept').value.trim();
  if (!name) return;
  await addDoc(pubCol('departments'), { name, order: state.departments.length + 1 });
  openDeptsModal();
  showToast('تمت إضافة القسم', 'success');
};

window.deleteDept = async function(id) {
  await deleteDoc(pubDoc('departments', id));
  openDeptsModal();
};

// Add / Edit Employee Modal
window.openEmployeeModal = function(uid = null) {
  if (!isAdmin()) return;
  const u = uid ? state.users.find(x => x.id === uid) : null;
  const eligibleTeam = state.users.filter(x => x.role !== 'admin' && x.id !== uid);
  const managedSet = new Set(u?.managedUserIds || []);

  openModal(u ? '✏️ تعديل بيانات الموظف' : '➕ إضافة موظف / مدير قسم / أدمن', `
    <form onsubmit="saveEmployeeForm(event, '${uid || ''}')" class="space-y-3.5">
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">الاسم الكامل</label>
        <input id="m-emp-name" type="text" required value="${escapeHtml(u?.name || '')}" class="w-full px-3 py-2.5 rounded-xl border text-sm font-bold" />
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">المسمى الوظيفي</label>
        <input id="m-emp-title" type="text" value="${escapeHtml(u?.title || '')}" class="w-full px-3 py-2.5 rounded-xl border text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">اسم المستخدم</label>
          <input id="m-emp-user" type="text" required value="${escapeHtml(u?.username || '')}" class="w-full px-3 py-2.5 rounded-xl border text-sm font-bold" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">كلمة المرور</label>
          <input id="m-emp-pw" type="text" required value="${escapeHtml(u?.password || '')}" class="w-full px-3 py-2.5 rounded-xl border text-sm font-bold" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1">الصلاحية</label>
        <select id="m-emp-role" onchange="toggleManagerScopeField()" class="w-full px-3 py-2.5 rounded-xl border text-sm font-bold">
          <option value="employee" ${(!u || u.role === 'employee') ? 'selected' : ''}>موظف</option>
          <option value="manager" ${u?.role === 'manager' ? 'selected' : ''}>👔 مدير قسم (صلاحية متابعة وتعيين وحذف مهام فريقه فقط)</option>
          <option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>🛡️ أدمن (إدارة كاملة للنظام)</option>
        </select>
      </div>
      <div id="m-manager-team-wrap" class="${u?.role === 'manager' ? '' : 'hidden'} bg-indigo-50/70 p-3 rounded-xl border border-indigo-200 space-y-2">
        <label class="block text-xs font-extrabold text-indigo-900">👥 الموظفون التابعون لمدير القسم (يتحكم في مهامهم فقط):</label>
        <div class="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto">
          ${eligibleTeam.length
            ? eligibleTeam.map(m => `
              <label class="flex items-center gap-2 p-2 rounded-xl bg-white border border-indigo-100 cursor-pointer text-xs font-bold">
                <input type="checkbox" name="m-managed-users" value="${m.id}" ${managedSet.has(m.id) ? 'checked' : ''} class="accent-indigo-700" />
                <span>${escapeHtml(m.name)}</span>
              </label>`).join('')
            : '<span class="col-span-2 text-xs text-slate-500">لا يوجد موظفون آخرون حالياً.</span>'}
        </div>
      </div>
      <button type="submit" class="w-full py-3 rounded-xl bg-brand-700 text-white font-bold text-sm">حفظ البيانات</button>
    </form>`);
};

window.toggleManagerScopeField = function() {
  const role = document.getElementById('m-emp-role')?.value;
  document.getElementById('m-manager-team-wrap')?.classList.toggle('hidden', role !== 'manager');
};

window.saveEmployeeForm = async function(e, uid) {
  e.preventDefault();
  const role = document.getElementById('m-emp-role').value;
  const managedUserIds = role === 'manager'
    ? Array.from(document.querySelectorAll('input[name="m-managed-users"]:checked')).map(c => c.value)
    : [];
  const data = {
    name: document.getElementById('m-emp-name').value.trim(),
    title: document.getElementById('m-emp-title').value.trim(),
    username: normalizeInput(document.getElementById('m-emp-user').value).toLowerCase(),
    password: normalizeInput(document.getElementById('m-emp-pw').value),
    role,
    managedUserIds,
    active: true
  };
  if (uid) {
    await updateDoc(pubDoc('users', uid), data);
    showToast('تم تحديث بيانات الموظف', 'success');
  } else {
    await addDoc(pubCol('users'), data);
    showToast('تمت إضافة الحساب بنجاح', 'success');
  }
  closeModal();
};

// Quick Modal for Admin to assign which employees belong to a Department Manager
window.openManagerTeamModal = function(managerId) {
  if (!isAdmin()) return;
  const mgr = state.users.find(x => x.id === managerId);
  if (!mgr) return;
  const eligible = state.users.filter(x => x.role !== 'admin' && x.id !== managerId);
  const currentSet = new Set(mgr.managedUserIds || []);

  openModal(`👥 فريق مدير القسم — ${escapeHtml(mgr.name)}`, `
    <form onsubmit="saveManagerTeam(event, '${managerId}')" class="space-y-4">
      <p class="text-xs text-slate-600">اختر الموظفين الذين يحق لـ <strong>${escapeHtml(mgr.name)}</strong> تعيين ومتابعة وحذف مهامهم فقط:</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto">
        ${eligible.length
          ? eligible.map(emp => `
            <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer text-xs font-bold">
              <input type="checkbox" name="mgr-team-cb" value="${emp.id}" ${currentSet.has(emp.id) ? 'checked' : ''} class="accent-indigo-700" />
              <div>
                <div class="text-slate-800">${escapeHtml(emp.name)}</div>
                <div class="text-[10px] text-slate-400 font-normal">${escapeHtml(emp.title || (emp.role === 'manager' ? 'مدير قسم' : 'موظف'))}</div>
              </div>
            </label>`).join('')
          : '<p class="text-xs text-slate-400 col-span-2 text-center py-4">لا يوجد موظفون متاحون حالياً.</p>'}
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm">حفظ الفريق التابع</button>
    </form>`);
};

window.saveManagerTeam = async function(e, managerId) {
  e.preventDefault();
  if (!isAdmin()) return;
  const managedUserIds = Array.from(document.querySelectorAll('input[name="mgr-team-cb"]:checked')).map(c => c.value);
  await updateDoc(pubDoc('users', managerId), { managedUserIds });
  closeModal();
  showToast('تم تحديث الفريق التابع لمدير القسم بنجاح', 'success');
};

// Assign Tasks Modal
window.openAssignTasksModal = function(uid) {
  const u = state.users.find(x => x.id === uid);
  if (!u) return;
  const groups = state.departments.map(d => {
    const dTasks = state.tasks.filter(t => t.deptId === d.id);
    if (!dTasks.length) return '';
    return `
      <div class="space-y-1.5">
        <div class="text-xs font-extrabold text-brand-700">${escapeHtml(d.name)}</div>
        ${dTasks.map(t => `
          <label class="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer text-xs font-bold">
            <input type="checkbox" name="assign-task-cb" value="${t.id}" ${(t.assignees || []).includes(uid) ? 'checked' : ''} class="accent-brand-700" />
            <span>${escapeHtml(t.title)}</span>
          </label>`).join('')}
      </div>`;
  }).join('');

  openModal(`📌 تخصيص المهام — ${escapeHtml(u.name)}`, `
    <form onsubmit="saveAssignTasks(event, '${uid}')" class="space-y-4">
      <div class="space-y-3 max-h-80 overflow-y-auto">${groups || '<p class="text-xs text-slate-400">لا توجد مهام مسجلة.</p>'}</div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-brand-700 text-white font-bold text-sm">حفظ التخصيص</button>
    </form>`);
};

window.saveAssignTasks = async function(e, uid) {
  e.preventDefault();
  const checkedIds = new Set(Array.from(document.querySelectorAll('input[name="assign-task-cb"]:checked')).map(c => c.value));
  const ops = [];
  for (const t of state.tasks) {
    const cur = new Set(t.assignees || []);
    const wasAssigned = cur.has(uid);
    const willBeAssigned = checkedIds.has(t.id);
    if (wasAssigned === willBeAssigned) continue;
    if (willBeAssigned) cur.add(uid); else cur.delete(uid);
    ops.push(
      updateDoc(pubDoc('tasks', t.id), { assignees: Array.from(cur) }).then(() =>
        createTaskNotification({
          targetUserId: uid,
          action: willBeAssigned ? 'add' : 'delete',
          taskTitle: t.title,
          details: willBeAssigned ? 'تم إسناد هذه المهمة لك' : 'تمت إزالة هذه المهمة من مهامك'
        })
      )
    );
  }
  await Promise.all(ops);
  closeModal();
  showToast('تم تحديث مهام الموظف', 'success');
};

// Reset Week Confirmation
window.confirmResetWeek = function() {
  if (!isAdmin()) return;
  openModal('🔄 تصفير الأسبوع', `
    <p class="text-sm text-slate-600 mb-5">هل تريد تصفير حالة جميع المهام في <strong>الأسبوع ${state.selectedWeek} (${MONTHS_AR[state.selectedMonth]})</strong> لبدء أسبوع جديد؟</p>
    <div class="flex justify-end gap-2">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold">إلغاء</button>
      <button onclick="executeResetWeek()" class="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold">تأكيد التصفير</button>
    </div>`);
};

window.executeResetWeek = async function() {
  await Promise.all(state.tasks.map(t => setDoc(pubDoc('completions', compKey(t.id)), { done: false, updatedBy: state.currentUser.name, updatedAt: Date.now() })));
  closeModal();
  showToast('تم تصفير الأسبوع بنجاح', 'info');
};

// ==================== 15. REPORTS (PDF, EXCEL CSV, WHATSAPP, JSON BACKUP) ====================
window.openPdfModal = function(defaultType = 'weekly') {
  openModal('📄 تصدير تقرير PDF', `
    <div class="space-y-4">
      <div>
        <label class="block text-xs font-bold text-slate-600 mb-1.5">اختر نوع التقرير</label>
        <select id="pdf-type" class="w-full px-3 py-2.5 rounded-xl border text-sm font-bold">
          <option value="weekly" ${defaultType === 'weekly' ? 'selected' : ''}>تقرير أسبوعي (عمودي A4)</option>
          <option value="monthly" ${defaultType === 'monthly' ? 'selected' : ''}>تقرير شهري — مقارنة الأسابيع الـ 5 (أفقي A4)</option>
          ${isAdminOrManager() ? `<option value="employees" ${defaultType === 'employees' ? 'selected' : ''}>تقرير أداء الموظفين (عمودي A4)</option>` : ''}
        </select>
      </div>
      <label class="flex items-center gap-2 text-sm font-bold text-slate-700 cursor-pointer">
        <input id="pdf-include-notes" type="checkbox" checked class="accent-brand-700" />
        <span>تضمين الملاحظات الأسبوعية في التقرير</span>
      </label>
      <button onclick="generateAndPrintPdf()" class="w-full py-3 rounded-xl bg-medblue-600 hover:bg-medblue-700 text-white font-bold text-sm shadow">
        🖨️ طباعة / حفظ كـ PDF
      </button>
    </div>`);
};

window.generateAndPrintPdf = function() {
  const type = document.getElementById('pdf-type').value;
  const includeNotes = document.getElementById('pdf-include-notes').checked;
  const visible = getVisibleTasksForUser();
  const printArea = document.getElementById('print-area');

  let html = `
    <div style="font-family: 'Cairo', sans-serif; direction: rtl; color: #0f172a;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #0f766e; padding-bottom:10px; margin-bottom:16px;">
        <div>
          <h1 style="font-size:20px; font-weight:800; color:#0f766e; margin:0;">لوحة متابعة المهام — صيدليات ومعامل د. سامح</h1>
          <p style="font-size:12px; color:#475569; margin:4px 0 0;">${MONTHS_AR[state.selectedMonth]} ${state.selectedYear} — الأسبوع ${state.selectedWeek}</p>
        </div>
        <div style="font-size:11px; color:#64748b; text-align:left;">تاريخ الإصدار: ${new Date().toLocaleDateString('ar-EG')}</div>
      </div>`;

  if (type === 'weekly') {
    const doneCount = visible.filter(t => isTaskDone(t.id)).length;
    const pct = visible.length ? Math.round((doneCount / visible.length) * 100) : 0;
    html += `<p style="font-weight:700; margin-bottom:10px;">ملخص الأسبوع ${state.selectedWeek}: تم إنجاز ${doneCount} من ${visible.length} (${pct}%)</p>
      <table style="width:100%; font-size:12px;">
        <thead><tr style="background:#f1f5f9;"><th>المهمة</th><th>القسم</th><th>الحالة</th>${includeNotes ? '<th>الملاحظة</th>' : ''}</tr></thead>
        <tbody>${visible.map(t => {
          const d = isTaskDone(t.id);
          const dept = state.departments.find(x => x.id === t.deptId)?.name || '';
          return `<tr><td>${escapeHtml(t.title)}</td><td>${escapeHtml(dept)}</td><td style="font-weight:700; color:${d ? '#047857' : '#be123c'}">${d ? 'تمت ✓' : 'لم تتم'}</td>${includeNotes ? `<td>${escapeHtml(getTaskNote(t.id))}</td>` : ''}</tr>`;
        }).join('')}</tbody>
      </table>`;
  } else if (type === 'monthly') {
    html += `<table style="width:100%; font-size:11px;">
      <thead><tr style="background:#f1f5f9;"><th>المهمة</th><th>أ1</th><th>أ2</th><th>أ3</th><th>أ4</th><th>أ5</th></tr></thead>
      <tbody>${visible.map(t => `<tr><td>${escapeHtml(t.title)}</td>${[1,2,3,4,5].map(w => `<td style="text-align:center; font-weight:700;">${isTaskDone(t.id, state.selectedYear, state.selectedMonth, w) ? '✓' : '✗'}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
  } else {
    const pdfUsers = isAdmin() ? state.users : state.users.filter(u => getManagedUserIds().includes(u.id));
    html += `<table style="width:100%; font-size:12px;">
      <thead><tr style="background:#f1f5f9;"><th>الموظف</th><th>المسمى</th><th>الإجمالي</th><th>تمت</th><th>متبقية</th><th>النسبة</th></tr></thead>
      <tbody>${pdfUsers.map(u => {
        const ut = state.tasks.filter(t => (t.assignees || []).includes(u.id));
        const dn = ut.filter(t => isTaskDone(t.id)).length;
        const pc = ut.length ? Math.round((dn / ut.length) * 100) : 0;
        return `<tr><td>${escapeHtml(u.name)}</td><td>${escapeHtml(u.title || '')}</td><td>${ut.length}</td><td>${dn}</td><td>${ut.length - dn}</td><td style="font-weight:700;">${pc}%</td></tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  html += `</div>`;
  printArea.innerHTML = html;
  closeModal();
  setTimeout(() => window.print(), 200);
};

window.exportCsvExcel = function() {
  const visible = getVisibleTasksForUser();
  const rows = [['المهمة', 'القسم', 'النوع', 'الأسبوع 1', 'الأسبوع 2', 'الأسبوع 3', 'الأسبوع 4', 'الأسبوع 5']];
  visible.forEach(t => {
    const dept = state.departments.find(d => d.id === t.deptId)?.name || '';
    rows.push([
      t.title, dept, t.type,
      ...[1,2,3,4,5].map(w => isTaskDone(t.id, state.selectedYear, state.selectedMonth, w) ? 'تمت' : 'لم تتم')
    ]);
  });
  const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `تقرير_المهام_${MONTHS_AR[state.selectedMonth]}_${state.selectedYear}.csv`;
  a.click();
  showToast('تم تحميل ملف Excel (CSV)', 'success');
};

window.copyWhatsAppReport = function() {
  const visible = getVisibleTasksForUser();
  const periodLabel = typeof state.selectedWeek === 'number'
    ? `الأسبوع ${state.selectedWeek}`
    : (state.selectedWeek === 'month' ? 'الشهر كله' : 'كل المهام');
  const text = [
    `📊 *تقرير متابعة المهام — صيدليات ومعامل د. سامح*`,
    `📅 ${MONTHS_AR[state.selectedMonth]} ${state.selectedYear} — ${periodLabel}`,
    `✅ الإنجاز: *${done.length} / ${visible.length} (${pct}%)*`,
    ``,
    `✅ *ما تم إنجازه:*`,
    ...(done.length ? done.map(t => `• ${t.title}`) : ['• لا يوجد']),
    ``,
    `⏳ *المتبقي:*`,
    ...(pending.length ? pending.map(t => `• ${t.title}`) : ['• لا يوجد 🎉'])
  ].join('\n');
  copyTextToClipboard(text, 'تم نسخ تقرير الواتساب بنجاح');
};

window.exportBackupJson = function() {
  if (!isAdmin()) return;
  const backup = {
    exportedAt: new Date().toISOString(),
    users: state.users,
    departments: state.departments,
    tasks: state.tasks,
    completions: state.completions,
    notes: state.notes,
    todos: state.todos,
    ideas: state.ideas
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `نسخة_احتياطية_د_سامح_${toDateStr(new Date())}.json`;
  a.click();
  showToast('تم تحميل النسخة الاحتياطية (JSON)', 'success');
};

window.importBackupJson = function(e) {
  if (!isAdmin()) return;
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const data = JSON.parse(ev.target.result);
      const ops = [];
      (data.users || []).forEach(u => ops.push(setDoc(pubDoc('users', u.id), u)));
      (data.departments || []).forEach(d => ops.push(setDoc(pubDoc('departments', d.id), d)));
      (data.tasks || []).forEach(t => ops.push(setDoc(pubDoc('tasks', t.id), t)));
      Object.entries(data.completions || {}).forEach(([k, v]) => ops.push(setDoc(pubDoc('completions', k), v)));
      Object.entries(data.notes || {}).forEach(([k, v]) => ops.push(setDoc(pubDoc('notes', k), v)));
      await Promise.all(ops);
      showToast('تمت استعادة النسخة الاحتياطية بنجاح', 'success');
    } catch (err) {
      showToast('ملف النسخة الاحتياطية غير صالح', 'error');
    }
  };
  reader.readAsText(file);
};

// Start App
bootApp();
