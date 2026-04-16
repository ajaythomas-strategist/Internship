// dashboard.js overhaul
// Permission Helpers
const ROLE_RANKS = { 'CEO': 3, 'Admin': 3, 'Manager': 2, 'Team Lead': 1, 'Supervisor': 1, 'Intern': 0, 'Worker': 0 };
function getRank() { return ROLE_RANKS[currentUser.role] || 0; }
function isManagement() { return getRank() >= 1; }

document.addEventListener('DOMContentLoaded', () => {
    const userJson = localStorage.getItem('user');
    if (!userJson) { window.location.href = '/'; return; }
    currentUser = JSON.parse(userJson);
    hydrateUI();
    navTo('dashboard');
    
    // Default Performance Filter to current month
    const now = new Date();
    const ps = document.getElementById('perf-start');
    const pe = document.getElementById('perf-end');
    if(ps) ps.value = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
    if(pe) pe.value = now.toISOString().split('T')[0];

    if(isManagement()) {
        setInterval(loadPresenceRegistry, 60000);
    }
});

function hydrateUI() {
    const avatarEl = document.getElementById('avatar-initials');
    if (currentUser.profile_photo && currentUser.profile_photo.trim() !== '' && currentUser.profile_photo !== 'None') {
        avatarEl.innerHTML = `<img src="${currentUser.profile_photo}" alt="Profile" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
    } else {
        avatarEl.textContent = currentUser.name.charAt(0).toUpperCase();
    }
    document.getElementById('user-identifier').textContent = currentUser.name;
    document.getElementById('user-role').textContent = currentUser.role;
    
    if (isManagement()) {
        document.getElementById('admin-nav-item').style.display = 'block';
    }
}

function navTo(moduleName) {
    document.querySelectorAll('.nav-link, .nav-mobile-item').forEach(l => l.classList.remove('active'));
    document.querySelectorAll('.nav-link').forEach(l => {
        if(l.getAttribute('onclick') === `navTo('${moduleName}')`) l.classList.add('active');
    });
    document.querySelectorAll('.module-view').forEach(m => m.classList.remove('active'));
    
    const target = document.getElementById(`module-${moduleName}`);
    if(target) {
        target.classList.add('active');
        if(moduleName === 'dashboard') loadDashboard();
        else if(moduleName === 'attendance') updateAttendanceUI();
        else if(moduleName === 'reports') fetchReportData();
        else if(moduleName === 'leaves') fetchLeaveHistory();
        else if(moduleName === 'files') fetchFiles();
        else if(moduleName === 'calendar') renderCalendar();
        else if(moduleName === 'notifications') fetchNotifications();
        else if(moduleName === 'admin') loadAdminView();
        else if(moduleName === 'tasks') fetchTasks();
    }
}

// --- DASHBOARD MACHINE ---
async function loadDashboard() {
    updateAttendanceUI();
    fetchHeadlineKPIs();
    loadPerformanceReports();
    fetchDashboardQueues();
    if(isManagement()) {
        loadPresenceRegistry();
        fetchDashboardApprovals();
    }
}

async function fetchDashboardApprovals() {
    try {
        const res = await fetch(`/api/pending-users?role=${currentUser.role}&user_id=${currentUser.id}`);
        const data = await res.json();
        const section = document.getElementById('dash-approvals-section');
        const tbody = document.getElementById('dash-pending-body');
        
        if(!data.length) {
            section.style.display = 'none';
            return;
        }
        
        section.style.display = 'block';
        document.getElementById('dash-pending-count').textContent = data.length;
        tbody.innerHTML = '';
        data.forEach(p => {
            tbody.innerHTML += `<tr>
                <td style="font-weight:600;">${p.name}</td>
                <td style="font-size:0.85rem;">${p.identifier}</td>
                <td><span class="status-pill status-info" style="font-size:0.65rem;">${p.role}</span></td>
                <td>
                    <div style="display:flex; gap:8px;">
                        <button class="btn" style="background:#10b981; padding:5px 12px; font-size:0.7rem;" onclick="updateUserStatus('${p.id}', 'Approved')">Approve</button>
                        <button class="btn" style="background:#ef4444; padding:5px 12px; font-size:0.7rem;" onclick="updateUserStatus('${p.id}', 'Reject')">Reject</button>
                    </div>
                </td>
            </tr>`;
        });
    } catch(e) {}
}

async function fetchHeadlineKPIs() {
    try {
        const res = await fetch(`/api/dashboard/stats?user_id=${currentUser.id}&role=${currentUser.role}`);
        const data = await res.json();
        document.getElementById('kpi-dash-work').textContent = data.today_work;
        document.getElementById('kpi-dash-break').textContent = data.today_break;
        document.getElementById('kpi-dash-total').textContent = data.today_total;
        document.getElementById('kpi-dash-overdue').textContent = data.overdue_count;
    } catch(e) {}
}

async function loadPerformanceReports() {
    const start = document.getElementById('perf-start').value;
    const end = document.getElementById('perf-end').value;
    
    const res = await fetch(`/api/admin/reports?role=${currentUser.role}&user_id=${currentUser.id}&start_date=${start}&end_date=${end}`);
    const data = await res.json();
    
    document.getElementById('perf-working-days').textContent = data.working_days;
    document.getElementById('perf-total-hours').textContent = formatSec(data.total_hours + data.break_hours);
    document.getElementById('perf-break-hours').textContent = formatSec(data.break_hours);
    document.getElementById('perf-work-hours').textContent = formatSec(data.total_hours);
    document.getElementById('perf-leaves-taken').textContent = data.total_leaves;
    
    const tbody = document.getElementById('dash-attendance-history').querySelector('tbody');
    tbody.innerHTML = '';
    data.drilldown.forEach(day => {
        tbody.innerHTML += `<tr>
            <td style="font-weight:600;">${day.date}</td>
            <td>${day.total_hrs}h</td>
            <td>${day.break_hrs}h</td>
            <td>${day.tasks.length}</td>
            <td><button class="btn" style="padding:4px 10px; font-size:0.75rem;" onclick="openDayDetailModal('${day.date}')">View Details</button></td>
        </tr>`;
    });
}

async function openDayDetailModal(date) {
    document.getElementById('drill-day-subtitle').textContent = date;
    document.getElementById('day-detail-modal').classList.add('active');
    
    const res = await fetch(`/api/dashboard/day-drilldown?user_id=${currentUser.id}&date=${date}`);
    const data = await res.json();
    
    const attBody = document.getElementById('drill-att-table').querySelector('tbody');
    attBody.innerHTML = '';
    if(!data.attendance.length) attBody.innerHTML = '<tr><td colspan="4" align="center" style="padding:20px; color:var(--text-muted);">No attendance logs for this day</td></tr>';
    data.attendance.forEach(l => {
        attBody.innerHTML += `<tr>
            <td><strong style="color:var(--primary);">${l.type}</strong></td>
            <td>${l.start}</td>
            <td>${l.end}</td>
            <td style="font-weight:700;">${l.dur}</td>
        </tr>`;
    });

    const taskBody = document.getElementById('drill-task-table').querySelector('tbody');
    taskBody.innerHTML = '';
    if(!data.tasks.length) taskBody.innerHTML = '<tr><td colspan="4" align="center" style="padding:20px; color:var(--text-muted);">No task logs for this day</td></tr>';
    data.tasks.forEach(t => {
        taskBody.innerHTML += `<tr>
            <td>${t.title}</td>
            <td>${t.start}</td>
            <td>${t.end}</td>
            <td style="font-weight:700; color:var(--accent);">${t.dur}</td>
        </tr>`;
    });
}

async function loadPresenceRegistry() {
    const regEl = document.getElementById('admin-presence-registry');
    if(!regEl) return;
    regEl.style.display = 'block';
    
    const res = await fetch(`/api/admin/presence-registry?user_id=${currentUser.id}&role=${currentUser.role}`);
    const data = await res.json();
    
    document.getElementById('reg-count-badge').textContent = `${data.count} Logged`;
    const tbody = document.getElementById('presence-registry-table').querySelector('tbody');
    tbody.innerHTML = '';
    
    if(data.logged.length) {
        tbody.innerHTML += `<tr style="background:rgba(37,99,235,0.05);"><td colspan="3" style="font-weight:800; font-size:0.7rem; color:var(--primary); letter-spacing:0.05em;">CURRENTLY LOGGED IN</td></tr>`;
        data.logged.forEach(i => {
            tbody.innerHTML += `<tr>
                <td style="font-weight:600;">${i.name}</td>
                <td><span class="status-pill status-success" style="font-size:0.65rem;">${i.status}</span></td>
                <td style="font-size:0.8rem; color:var(--text-muted);">${i.last_action}</td>
            </tr>`;
        });
    }
    
    if(data.on_leave.length) {
        tbody.innerHTML += `<tr style="background:rgba(217,119,6,0.05);"><td colspan="3" style="font-weight:800; font-size:0.7rem; color:#d97706; letter-spacing:0.05em;">ON LEAVE</td></tr>`;
        data.on_leave.forEach(i => {
            tbody.innerHTML += `<tr>
                <td style="font-weight:600;">${i.name}</td>
                <td><span class="status-pill status-warning" style="font-size:0.65rem;">Leave</span></td>
                <td style="font-size:0.8rem; color:var(--text-muted);">${i.reason}</td>
            </tr>`;
        });
    }

    if(data.not_logged.length) {
        tbody.innerHTML += `<tr style="background:rgba(239,68,68,0.05);"><td colspan="3" style="font-weight:800; font-size:0.7rem; color:#ef4444; letter-spacing:0.05em;">NOT LOGGED IN</td></tr>`;
        data.not_logged.forEach(i => {
            tbody.innerHTML += `<tr>
                <td style="font-weight:600;">${i.name}</td>
                <td><span class="status-pill status-danger" style="font-size:0.65rem;">Absent</span></td>
                <td>N/A</td>
            </tr>`;
        });
    }
}

async function fetchDashboardQueues() {
    try {
        const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local
        const [resReg, resOff] = await Promise.all([
            fetch(`/api/intern/tasks?intern_id=${currentUser.id}&range=5days`),
            fetch(`/api/intern/tasks?intern_id=${currentUser.id}&type=Office&status=Pending`)
        ]);
        
        const regTasks = await resReg.json();
        const offTasks = await resOff.json();
        
        // Tag Categories
        const priorityItems = regTasks.map(t => ({...t, category: 'Priority'}));
        const officeItems = offTasks.filter(t => t.deadline === todayStr || !t.deadline).map(t => ({...t, category: 'Office'}));
        
        const integrated = [...priorityItems, ...officeItems];
        
        // De-duplicate if a task is in both
        const unique = Array.from(new Map(integrated.map(idx => [idx.id, idx])).values());
        
        // Identify Overdue
        unique.forEach(t => {
            if(t.deadline && t.deadline < todayStr && t.status !== 'Completed') {
                t.category = 'Overdue';
            }
        });
        
        // Sort: Overdue (0) -> Office (1) -> Priority (2)
        const catMap = { 'Overdue': 0, 'Office': 1, 'Priority': 2 };
        unique.sort((a,b) => (catMap[a.category] ?? 3) - (catMap[b.category] ?? 3));
        
        const tbody = document.getElementById('dash-integrated-tasks').querySelector('tbody');
        tbody.innerHTML = '';
        if(!unique.length) {
            tbody.innerHTML = '<tr><td colspan="5" align="center" style="padding:40px; color:var(--text-muted); font-size:0.9rem;">No priority tasks assigned for the next 5 days.</td></tr>';
            return;
        }
        
        unique.forEach(t => {
            const catClass = t.category === 'Overdue' ? 'status-danger' : t.category === 'Office' ? 'status-warning' : 'status-success';
            tbody.innerHTML += `<tr>
                <td style="font-weight:600; color:var(--text-main);">${t.title}</td>
                <td><span class="status-pill ${catClass}" style="font-size:0.65rem; border:1px solid rgba(0,0,0,0.05);">${t.category}</span></td>
                <td style="font-size:0.85rem; color:var(--text-muted);">${t.deadline || 'Today'}</td>
                <td><span class="status-pill status-${t.status === 'Completed' ? 'success' : t.status === 'Running' ? 'warning' : 'danger'}" style="font-size:0.65rem;">${t.status}</span></td>
                <td><button class="btn" style="padding:6px 14px; font-size:0.75rem; min-width:80px;" onclick="quickStartTask('${t.id}')">Run</button></td>
            </tr>`;
        });
    } catch(e) {
        console.error("Queue integration failed:", e);
    }
}

// --- ATTENDANCE MACHINE ---
async function updateAttendanceUI() {
    try {
        const res = await fetch(`/api/attendance/current-status?user_id=${currentUser.id}`);
        const data = await res.json();
        
        const statusEls = [document.getElementById('attendance-status-text'), document.getElementById('top-attendance-status')];
        statusEls.forEach(el => { 
            if(el) {
                el.textContent = data.status;
                el.style.color = data.status === 'Clocked In' ? 'var(--success)' : 
                                 data.status === 'On Break' ? 'var(--warning)' : 'var(--danger)';
                el.style.fontWeight = '800';
            }
        });
        
        const controlContainers = [document.getElementById('attendance-controls'), document.getElementById('attendance-controls-quick')];
        controlContainers.forEach(container => {
            if(!container) return;
            container.innerHTML = '';
            if(data.status === 'Clocked Out') {
                container.innerHTML = `<button class="btn" style="background:#10b981 !important; color:white !important; min-width:120px; font-weight:800;" onclick="logAttendance('Clock In')">Clock In</button>`;
            } else if(data.status === 'Clocked In') {
                container.innerHTML = `
                    <button class="btn" style="background:#f59e0b !important; color:white !important; font-weight:800;" onclick="logAttendance('Start Break')">Start Break</button>
                    <button class="btn" style="background:#ef4444 !important; color:white !important; font-weight:800;" onclick="logAttendance('Clock Out')">Clock Out</button>
                `;
            } else if(data.status === 'On Break') {
                container.innerHTML = `<button class="btn" style="background:#10b981 !important; color:white !important; min-width:120px; font-weight:800;" onclick="logAttendance('End Break')">End Break</button>`;
            }
        });
    } catch(e) {}
}

async function logAttendance(action) {
    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(p => {
            performLog(action, p.coords.latitude, p.coords.longitude);
        }, () => performLog(action, null, null));
    } else performLog(action, null, null);
}

async function performLog(action, lat, lng) {
    // FEAT: Auto-pause task on break or logout
    if((action === 'Clock Out' || action === 'Start Break') && activeTask && activeTask.status === 'Running') {
        console.log("Auto-pausing active task before attendance log...");
        await taskAction('pause');
    }

    const res = await fetch('/api/attendance/log', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({user_id: currentUser.id, action, lat, lng})
    });
    if(res.ok) { updateAttendanceUI(); if(currentUser.role === 'Admin') updatePresenceKPI(); fetchDashboardData(); }
}

// --- REPORTS MODULE ---
async function fetchReportData() {
    const start = document.getElementById('report-start').value;
    const end = document.getElementById('report-end').value;
    const res = await fetch(`/api/admin/reports?role=${currentUser.role}&user_id=${currentUser.id}&start_date=${start}&end_date=${end}`);
    const data = await res.json();
    
    document.getElementById('rep-total-interns').textContent = data.total_interns;
    document.getElementById('rep-total-supervisors').textContent = data.total_supervisors;
    document.getElementById('rep-working-days').textContent = data.working_days;
    document.getElementById('rep-total-hours').textContent = formatSec(data.total_hours);
    document.getElementById('rep-break-hours').textContent = formatSec(data.break_hours);
    document.getElementById('rep-total-leaves').textContent = data.total_leaves;
    
    const tbody = document.getElementById('report-intern-list').querySelector('tbody');
    tbody.innerHTML = '';
    data.intern_list.forEach(i => {
        tbody.innerHTML += `<tr>
            <td>${i.name}</td>
            <td>${i.working_days}</td>
            <td>${i.leaves}</td>
            <td>${i.worked_hrs}h</td>
            <td>${i.break_hrs}h</td>
            <td style="font-weight:700;">${i.total_hrs}h</td>
            <td>${i.tasks_done}</td>
            <td><button class="btn" style="padding:5px 10px; font-size:0.7rem;" onclick="openInternDetailsModal('${i.id}', '${i.name}')">View Detail</button></td>
        </tr>`;
    });

    // Populate Supervisor Table
    const supBody = document.getElementById('sup-performance-body');
    if(supBody) {
        supBody.innerHTML = '';
        data.supervisor_breakdown.forEach(s => {
            supBody.innerHTML += `<tr>
                <td>${s.name}</td>
                <td>${s.intern_count}</td>
                <td>${s.works_completed}</td>
                <td style="color:var(--danger); font-weight:600;">${s.pending_works}</td>
            </tr>`;
        });
        if(!data.supervisor_breakdown.length) supBody.innerHTML = '<tr><td colspan="4" align="center">No supervisor data available</td></tr>';
    }
}

async function openInternDetailsModal(id, name) {
    document.getElementById('intern-details-modal').classList.add('active');
    document.getElementById('popup-intern-name').textContent = name;
    document.getElementById('popup-intern-id').textContent = `EMP-${id}`;
    
    const start = document.getElementById('report-start').value;
    const end = document.getElementById('report-end').value;
    const res = await fetch(`/api/admin/reports?role=${currentUser.role}&user_id=${currentUser.id}&intern_id=${id}&start_date=${start}&end_date=${end}`);
    const data = await res.json();
    
    const body = document.getElementById('popup-drill-body');
    body.innerHTML = '';
    
    data.drilldown.forEach(day => {
        const taskList = day.tasks.length ? day.tasks.map(t => `<div style="font-size:11px;">• ${t.title} (${t.duration}h)</div>`).join('') : '<span style="color:var(--text-muted); font-size:11px;">No tasks logged</span>';
        body.innerHTML += `
            <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:12px; font-weight:600;">${day.date}</td>
                <td style="padding:12px;">${day.work_hrs}h</td>
                <td style="padding:12px;">${day.break_hrs}h</td>
                <td style="padding:12px; font-weight:700; color:var(--primary);">${day.total_hrs}h</td>
                <td style="padding:12px;">${taskList}</td>
            </tr>
        `;
    });
    if(!data.drilldown.length) body.innerHTML = '<tr><td colspan="5" align="center" style="padding:40px; color:var(--text-muted);">No activity logged in this range</td></tr>';
}

function formatSec(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}h ${m}m`;
}

// --- TASK CONSOLE ---
async function fetchTasks() {
    const status = document.getElementById('task-filter-status').value;
    const type = document.getElementById('task-filter-type').value;
    const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}&status=${status}&type=${type}`);
    const tasks = await res.json();
    const container = document.getElementById('task-list-container');
    container.innerHTML = '';
    
    tasks.forEach(t => {
        const isActive = activeTask && activeTask.id === t.id;
        container.innerHTML += `
            <div class="task-item-card ${isActive ? 'active' : ''}" onclick='openTask(${JSON.stringify(t).replace(/'/g, "&apos;")})'>
                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                    <div style="font-weight:600;">${t.title}</div>
                    ${t.type === 'Office' ? '<span class="label-office">Office</span>' : ''}
                </div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:5px;">${t.status} • Due ${t.deadline || 'N/A'}</div>
            </div>
        `;
    });
}

function openTask(task) {
    activeTask = task;
    document.getElementById('task-detail-empty').style.display = 'none';
    const view = document.getElementById('task-detail-view');
    view.style.display = 'flex';
    
    document.getElementById('td-title').textContent = task.title;
    document.getElementById('td-desc').textContent = task.description;
    document.getElementById('td-notes').value = task.notes || '';
    document.getElementById('td-type-label').style.display = task.type === 'Office' ? 'inline-block' : 'none';
    
    const pill = document.getElementById('td-status');
    pill.textContent = task.status;
    pill.className = `status-pill status-${task.status === 'Completed' ? 'success' : task.status === 'Running' ? 'warning' : 'danger'}`;
    
    renderSubtasks(task.subtasks);
    
    // Timer handling
    if(task.status === 'Running') {
        if(!activeTimer) {
             taskStartTime = new Date(); // Mock start for UI, logic handled by server logs
             activeTimer = setInterval(updateTaskTimer, 1000);
        }
        document.getElementById('btn-task-start').style.display = 'none';
        document.getElementById('btn-task-pause').style.display = 'block';
    } else {
        document.getElementById('btn-task-start').style.display = 'block';
        document.getElementById('btn-task-pause').style.display = 'none';
        document.getElementById('td-time').textContent = '00:00:00';
        if(activeTimer) { clearInterval(activeTimer); activeTimer = null; }
    }

    // Delegation Visibility
    const delBtn = document.getElementById('btn-task-delegate');
    if(delBtn) delBtn.style.display = isManagement() ? 'block' : 'none';
}

function renderSubtasks(subtasksJson) {
    const list = document.getElementById('td-subtasks-list');
    list.innerHTML = '';
    let subtasks = [];
    try { subtasks = typeof subtasksJson === 'string' ? JSON.parse(subtasksJson) : subtasksJson; } catch(e) { subtasks = []; }
    
    subtasks.forEach((st, idx) => {
        list.innerHTML += `
            <div class="subtask-item">
                <input type="checkbox" ${st.done ? 'checked' : ''} onchange="toggleSubtask(${idx})">
                <span class="subtask-text ${st.done ? 'done' : ''}">${st.text}</span>
            </div>
        `;
    });
}

async function addSubtask() {
    const input = document.getElementById('new-subtask-input');
    if(!input.value || !activeTask) return;
    let subtasks = JSON.parse(activeTask.subtasks || '[]');
    subtasks.push({text: input.value, done: false});
    activeTask.subtasks = JSON.stringify(subtasks);
    await saveTaskDetails();
    input.value = '';
    renderSubtasks(activeTask.subtasks);
}

async function toggleSubtask(idx) {
    let subtasks = JSON.parse(activeTask.subtasks || '[]');
    subtasks[idx].done = !subtasks[idx].done;
    activeTask.subtasks = JSON.stringify(subtasks);
    await saveTaskDetails();
    renderSubtasks(activeTask.subtasks);
}

async function saveTaskDetails() {
    const notes = document.getElementById('td-notes').value;
    await fetch(`/api/tasks/${activeTask.id}/details`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({notes: notes, subtasks: activeTask.subtasks})
    });
}

async function taskAction(action) {
    const statusMap = {'start': 'Running', 'pause': 'Paused', 'stop': 'Completed'};
    const newStatus = statusMap[action];
    const res = await fetch(`/api/intern/tasks/${activeTask.id}/status`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({intern_id: currentUser.id, status: newStatus})
    });
    if(res.ok) {
        activeTask.status = newStatus;
        openTask(activeTask);
        fetchTasks();
    } else {
        const err = await res.json();
        alert(err.error || 'Failed to update task');
    }
}

function updateTaskTimer() {
    if(!taskStartTime) return;
    const diff = new Date() - taskStartTime;
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    document.getElementById('td-time').textContent = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

// --- CALENDAR MULTI-VIEW ---
function setCalendarView(view) {
    currentCalendarView = view;
    document.querySelectorAll('.tab-group .tab-btn').forEach(b => b.classList.toggle('active', b.textContent.toLowerCase() === view));
    renderCalendar();
}

async function renderCalendar() {
    const container = document.getElementById('calendar-main-view');
    const dateLabel = document.getElementById('calendar-current-day');
    const dateStr = currentCalendarDate.toISOString().split('T')[0];
    dateLabel.textContent = currentCalendarDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    container.innerHTML = '<div style="text-align:center; padding:20px;">Fetching events...</div>';
    const res = await fetch(`/api/calendar?user_id=${currentUser.id}&date=${currentCalendarView === 'day' ? dateStr : ''}`);
    const events = await res.json();
    container.innerHTML = '';

    if(currentCalendarView === 'day') {
        const grid = document.createElement('div');
        grid.className = 'calendar-grid';
        for(let h=9; h<=18; h++) {
            const hStr = h.toString().padStart(2,'0') + ':00';
            grid.innerHTML += `<div style="display:flex; border-bottom:1px solid var(--border);">
                <div class="time-label">${h}:00</div>
                <div class="slot-cell" style="flex:1; cursor:pointer;" onclick="openCreateTaskAtSlot('${dateStr}', '${hStr}')">
                    ${events.filter(e => e.time.startsWith(h.toString().padStart(2,'0'))).map(e => `<div class="cal-event">${e.title}</div>`).join('')}
                    <div style="font-size:0.75rem; color:transparent; text-align:right" class="slot-hover-hint">+ Add Task</div>
                </div>
            </div>`;
        }
        container.appendChild(grid);
    } else if(currentCalendarView === 'week') {
        const weekGrid = document.createElement('div');
        weekGrid.className = 'week-grid-container';
        
        // Header
        const header = document.createElement('div');
        header.className = 'week-header';
        header.innerHTML = '<div class="week-time-label"></div>';
        
        const startOfWeek = new Date(currentCalendarDate);
        startOfWeek.setDate(currentCalendarDate.getDate() - currentCalendarDate.getDay() + 1); // Monday
        
        const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
        const dates = [];
        for(let i=0; i<7; i++) {
            const d = new Date(startOfWeek);
            d.setDate(startOfWeek.getDate() + i);
            const dStr = d.toISOString().split('T')[0];
            dates.push(dStr);
            header.innerHTML += `<div class="week-day-col">${days[i]}<br><small>${d.getDate()}</small></div>`;
        }
        weekGrid.appendChild(header);
        
        // Rows
        for(let h=9; h<=18; h++) {
            const hStr = h.toString().padStart(2,'0');
            const row = document.createElement('div');
            row.className = 'week-row';
            row.innerHTML = `<div class="week-time-label">${h}:00</div>`;
            
            for(let i=0; i<7; i++) {
                const cellDate = dates[i];
                const dayEvents = events.filter(e => e.date === cellDate && e.time.startsWith(hStr));
                row.innerHTML += `<div class="week-slot" onclick="openCreateTaskAtSlot('${cellDate}', '${hStr}:00')">
                    ${dayEvents.map(e => `<div class="cal-event" style="font-size:0.6rem; padding:2px;">${e.title}</div>`).join('')}
                </div>`;
            }
            weekGrid.appendChild(row);
        }
        container.appendChild(weekGrid);
    } else {
        // Month/Year List View
        events.forEach(e => {
            container.innerHTML += `
                <div class="cal-list-item">
                    <div>
                        <div style="font-weight:600;">${e.title}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted);">${e.date} ${e.time || ''}</div>
                    </div>
                    <span class="status-pill status-success">${e.type}</span>
                </div>
            `;
        });
        if(!events.length) container.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-muted);">No entries found</div>';
    }
}

// --- ADMIN & BULK ACTIONS ---
async function applyBulkAction() {
    const selected = Array.from(document.querySelectorAll('input[name="intern-select"]:checked')).map(cb => cb.value);
    const actionVal = document.getElementById('bulk-action-select').value;
    if(!selected.length || !actionVal) return alert('Select interns and an action');
    
    let payload = {admin_role: currentUser.role, user_id: currentUser.id, intern_ids: selected, action: ''};
    if(actionVal.startsWith('sup_')) {
        payload.action = 'assign_supervisor';
        payload.supervisor_id = actionVal.replace('sup_', '');
    } else if(actionVal.startsWith('grp_')) {
        payload.action = 'add_group';
        payload.group_id = actionVal.replace('grp_', '');
    } else {
        payload.action = actionVal;
    }

    const res = await fetch('/api/admin/interns/bulk-action', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    if(res.ok) { alert('Bulk action finished'); loadAdminView(); }
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('#module-admin .tab-btn').forEach(b => b.classList.remove('active'));
    
    document.getElementById(`admin-tab-${tab}`).classList.add('active');
    event.currentTarget.classList.add('active');
    
    if(tab === 'leaves') fetchLeaveHistory();
}
async function loadAdminView() {
    if(!isManagement()) return;
    
    // Populate Roster
    const res = await fetch(`/api/admin/roster?role=${currentUser.role}&user_id=${currentUser.id}`);
    const data = await res.json();
    const rosterBody = document.getElementById('admin-roster-body');
    rosterBody.innerHTML = '';
    data.interns.forEach(i => {
        const supName = data.supervisors.find(s => s.id == i.supervisor_id)?.name || 'Unassigned';
        rosterBody.innerHTML += `<tr>
            <td><input type="checkbox" name="intern-select" value="${i.id}" onchange="updateSelCount()"></td>
            <td>${i.name}</td><td>${i.identifier}</td><td>${supName}</td>
            <td><span class="status-pill status-success">Active</span></td>
        </tr>`;
    });

    // Populate Bulk Selects
    const supList = document.getElementById('bulk-sup-list');
    const grList = document.getElementById('bulk-group-list');
    supList.innerHTML = data.supervisors.map(s => `<option value="sup_${s.id}">${s.name} (${s.role})</option>`).join('');
    
    // Groups fetching (hierarchically filtered)
    const grRes = await fetch(`/api/supervisor/groups?supervisor_id=${currentUser.id}`);
    const groups = await grRes.json();
    grList.innerHTML = groups.map(g => `<option value="grp_${g.id}">${g.name}</option>`).join('');

    // Update Notice Targets
    const noticeSups = document.getElementById('notice-supervisors');
    const noticeGrps = document.getElementById('notice-groups');
    noticeSups.innerHTML = data.supervisors.map(s => `<option value="sup_${s.id}">${s.name}'s Hierarchy</option>`).join('');
    noticeGrps.innerHTML = groups.map(g => `<option value="grp_${g.id}">${g.name} Members</option>`).join('');

    // Pending Users
    const pendingRes = await fetch(`/api/pending-users?role=${currentUser.role}&user_id=${currentUser.id}`);
    const pendingData = await pendingRes.json();
    const pendingBody = document.getElementById('admin-pending-users');
    if(pendingBody) {
        pendingBody.innerHTML = '';
        pendingData.forEach(p => {
            pendingBody.innerHTML += `<tr>
                <td>${p.name}</td><td>${p.identifier}</td><td>${p.role}</td>
                <td>
                    <button class="btn" style="background:#10b981; padding:5px 10px;" onclick="updateUserStatus('${p.id}', 'Approved')">Approve</button>
                    <button class="btn" style="background:#ef4444; padding:5px 10px;" onclick="updateUserStatus('${p.id}', 'Rejected')">Reject</button>
                </td>
            </tr>`;
        });
        if(!pendingData.length) pendingBody.innerHTML = '<tr><td colspan="4" align="center">No pending approvals</td></tr>';
    }

    // Populate Supervisors Table
    const supRes = await fetch(`/api/admin/supervisors?role=${currentUser.role}&user_id=${currentUser.id}`);
    const supData = await supRes.json();
    const supTableBody = document.getElementById('admin-supervisor-table').querySelector('tbody');
    supTableBody.innerHTML = '';
    supData.forEach(s => {
        supTableBody.innerHTML += `<tr>
            <td style="font-weight:600;">${s.name}</td><td>${s.identifier}</td>
            <td><span class="status-pill status-info" style="font-size:0.7rem;">${s.role}</span></td>
            <td><button class="btn" onclick="alert('Manage ${s.name} (Implementation Pending)')">Edit</button></td>
        </tr>`;
    });
}

async function createSupervisor() {
    const payload = {
        admin_role: currentUser.role,
        user_id: currentUser.id,
        name: document.getElementById('new-sup-name').value,
        identifier: document.getElementById('new-sup-id').value,
        password: document.getElementById('new-sup-pwd').value,
        role: document.getElementById('new-sup-role').value
    };
    if(!payload.name || !payload.identifier || !payload.password) return alert('Fill all fields');

    const res = await fetch('/api/admin/supervisors', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    if(res.ok) {
        alert('Staff Account Created');
        loadAdminView();
    } else {
        const error = await res.json();
        alert(error.error || 'Failed to create');
    }
}

async function updateUserStatus(userId, status) {
    const res = await fetch(`/api/users/${userId}/status`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({role: currentUser.role, user_id: currentUser.id, status: status})
    });
    if(res.ok) {
        alert(`User ${status}`);
        loadAdminView();
        if(document.getElementById('dash-approvals-section')) fetchDashboardApprovals();
    }
}

function updateSelCount() {
    document.getElementById('sel-count').textContent = document.querySelectorAll('input[name="intern-select"]:checked').length;
}

function toggleAllInterns(master) {
    document.querySelectorAll('input[name="intern-select"]').forEach(cb => cb.checked = master.checked);
    updateSelCount();
}

async function publishNotice() {
    const target = document.getElementById('notice-target').value;
    const payload = {
        user_id: currentUser.id,
        title: document.getElementById('notice-title').value,
        message: document.getElementById('notice-msg').value,
        role: target === 'All' ? 'All' : 'Intern'
    };
    if(target.startsWith('sup_')) payload.supervisor_id = target.replace('sup_', '');
    if(target.startsWith('grp_')) payload.group_id = target.replace('grp_', '');

    const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    if(res.ok) { alert('Notice Published'); navTo('dashboard'); }
}

// --- PRESENCE MODAL DETAILS ---
async function openPresenceModal() {
    document.getElementById('presence-modal').classList.add('active');
    const res = await fetch('/api/admin/intern-presence-detailed');
    presenceListData = await res.json();
    renderPresenceTable();
}

function renderPresenceTable() {
    const tbody = document.getElementById('presence-table-body');
    const filter = document.getElementById('presence-filter').value;
    const search = document.getElementById('presence-search').value.toLowerCase();
    tbody.innerHTML = '';
    
    presenceListData.forEach(p => {
        if(search && !p.name.toLowerCase().includes(search)) return;
        if(filter !== 'all' && p.status !== filter) return;
        
        tbody.innerHTML += `
            <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:12px;"><b>${p.name}</b><br><small style="color:var(--text-muted);">EMP-${p.id}</small></td>
                <td style="padding:12px;"><span class="status-pill status-${p.status === 'Clocked In' ? 'success' : 'danger'}">${p.status}</span></td>
                <td style="padding:12px;">${p.current_task}</td>
                <td style="padding:12px;">${p.current_duration}</td>
                <td style="padding:12px; font-weight:600;">${p.total_duration}</td>
            </tr>
        `;
    });
}

function filterPresenceList() { renderPresenceTable(); }
function closePresenceModal() { document.getElementById('presence-modal').classList.remove('active'); }

// --- LEAVES & APPROVALS ---
async function fetchLeaveHistory() {
    const res = await fetch(`/api/leaves/history?user_id=${currentUser.id}&role=${currentUser.role}`);
    const data = await res.json();
    
    if (currentUser.role === 'Admin' || currentUser.role === 'Supervisor') {
        const adminBody = document.getElementById('admin-leaves-body');
        if(adminBody) {
            adminBody.innerHTML = '';
            data.filter(l => l.status === 'Pending').forEach(l => {
                adminBody.innerHTML += `<tr>
                    <td>${l.user_name}</td><td>${l.date}</td><td>${l.reason}</td>
                    <td>
                        <button class="btn" style="background:var(--success); padding:5px 10px;" onclick="updateLeaveStatus('${l.id}', 'Approved')">Approve</button>
                        <button class="btn" style="background:var(--danger); padding:5px 10px;" onclick="updateLeaveStatus('${l.id}', 'Rejected')">Reject</button>
                    </td>
                </tr>`;
            });
        }
    } else {
        const histBody = document.getElementById('leave-history-table').querySelector('tbody');
        histBody.innerHTML = data.map(l => `<tr><td>${l.date}</td><td>${l.reason}</td><td><span class="status-pill status-${l.status==='Approved'?'success':l.status==='Pending'?'warning':'danger'}">${l.status}</span></td></tr>`).join('');
    }
}

async function updateLeaveStatus(id, status) {
    const res = await fetch(`/api/leaves/${id}/status`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({role: currentUser.role, status: status})
    });
    if(res.ok) fetchLeaveHistory();
}

// --- FILES & UPLOAD ---
async function fetchFiles() {
    const res = await fetch(`/api/files?user_id=${currentUser.id}`);
    const data = await res.json();
    const tbody = document.getElementById('files-table-body');
    if(!tbody) return;
    tbody.innerHTML = data.length ? '' : '<tr><td colspan="4" align="center">No files uploaded yet</td></tr>';
    data.forEach(f => {
        tbody.innerHTML += `<tr>
            <td>${f.FileName}</td><td>${f.Comments || 'N/A'}</td><td><span class="status-pill status-success">${f.Status}</span></td>
            <td><a href="${f.DriveLink}" target="_blank" class="btn" style="padding:5px 10px; text-decoration:none;">View</a></td>
        </tr>`;
    });
}

function triggerFileUpload() { document.getElementById('file-input').click(); }
async function uploadFile(input) {
    if(!input.files.length) return;
    const formData = new FormData();
    formData.append('file', input.files[0]);
    formData.append('user_id', currentUser.id);
    
    const loading = document.createElement('div');
    loading.textContent = "Uploading to Drive...";
    loading.style.padding = "10px";
    input.parentElement.appendChild(loading);

    const res = await fetch('/api/files/upload', { method: 'POST', body: formData });
    loading.remove();
    if(res.ok) { alert('File Uploaded!'); fetchFiles(); } else { alert('Upload failed'); }
}

// --- NOTIFICATIONS ---
async function fetchNotifications() {
    const res = await fetch(`/api/notifications?user_id=${currentUser.id}`);
    const data = await res.json();
    const container = document.getElementById('notifications-feed');
    if(!container) return;
    container.innerHTML = data.length ? '' : '<div style="text-align:center; padding:20px; color:var(--text-muted);">No notifications</div>';
    data.forEach(n => {
        container.innerHTML += `
            <div class="card" style="margin-bottom:15px; border-left:4px solid var(--primary);">
                <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                    <h4 style="margin:0;">${n.Title}</h4>
                    <small style="color:var(--text-muted);">${n.Timestamp}</small>
                </div>
                <p style="margin:0; font-size:0.9rem;">${n.Message}</p>
                <div style="margin-top:10px;"><span class="status-pill status-info" style="font-size:0.7rem;">${n.Type}</span></div>
            </div>
        `;
    });
}

async function applyLeave(e) {
    e.preventDefault();
    const payload = {
        user_id: currentUser.id,
        date: document.getElementById('leave-date').value,
        reason: document.getElementById('leave-reason').value
    };
    const res = await fetch('/api/leaves/apply', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    if(res.ok) {
        alert('Leave Application Submitted');
        document.getElementById('leave-modal').classList.remove('active');
        fetchLeaveHistory();
    }
}

// Standard helpers
function logout() { localStorage.removeItem('user'); window.location.href = '/'; }
// --- TASK CREATION AT SLOT ---
function openCreateTaskAtSlot(date, time) {
    openCreateTaskModal();
    document.getElementById('ct-deadline').value = date;
    document.getElementById('ct-timeslot').value = time;
}

function openCreateTaskModal() {
    document.getElementById('task-modal').classList.add('active');
    populateTaskTargets();
}
function closeTaskModal() { document.getElementById('task-modal').classList.remove('active'); }

async function populateTaskTargets() {
    const sel = document.getElementById('ct-target');
    if(!sel) return;
    sel.innerHTML = '<option value="">Select Target...</option>';
    sel.innerHTML += `<option value="u${currentUser.id}">Self (Me)</option>`;
    
    // Management roles see their subordinates (Leads and Workers)
    if(isManagement()) {
        const res = await fetch(`/api/admin/roster?role=${currentUser.role}&user_id=${currentUser.id}`);
        const data = await res.json();
        
        // Add Team Leads
        if(data.supervisors && data.supervisors.length > 0) {
            sel.innerHTML += '<optgroup label="Team Leads / Managers">';
            data.supervisors.forEach(s => {
                if(s.id != currentUser.id) sel.innerHTML += `<option value="u${s.id}">${s.name} (${s.role})</option>`;
            });
            sel.innerHTML += '</optgroup>';
        }
        
        // Add Workers
        if(data.interns && data.interns.length > 0) {
            sel.innerHTML += '<optgroup label="Workers / Interns">';
            data.interns.forEach(i => sel.innerHTML += `<option value="u${i.id}">${i.name}</option>`);
            sel.innerHTML += '</optgroup>';
        }
    }
}

async function openDelegateModal() {
    if(!activeTask) return;
    const modal = document.getElementById('delegate-modal');
    modal.classList.add('active');
    
    const sel = document.getElementById('delegate-target');
    sel.innerHTML = '<option value="">Select Recipient...</option>';
    
    const res = await fetch(`/api/admin/roster?role=${currentUser.role}&user_id=${currentUser.id}`);
    const data = await res.json();
    
    // Combine all subordinates for delegation
    const allSubs = [...(data.supervisors || []), ...(data.interns || [])];
    allSubs.forEach(s => {
        if(s.id != currentUser.id) sel.innerHTML += `<option value="${s.id}">${s.name} (${s.role || 'Worker'})</option>`;
    });
}

async function executeDelegation() {
    const targetId = document.getElementById('delegate-target').value;
    if(!targetId) return alert('Select someone to delegate to');
    
    const res = await fetch('/api/tasks/reassign', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            assignment_id: activeTask.assignment_id,
            new_user_id: targetId,
            admin_id: currentUser.id
        })
    });
    
    if(res.ok) {
        alert('Task delegated successfully');
        document.getElementById('delegate-modal').classList.remove('active');
        fetchTasks();
        document.getElementById('task-detail-view').style.display = 'none';
        document.getElementById('task-detail-empty').style.display = 'flex';
    } else {
        const err = await res.json();
        alert(err.error || 'Delegation failed');
    }
}

async function deployTask(e) {
    e.preventDefault();
    const targetVal = document.getElementById('ct-target').value;
    const payload = {
        creator_id: currentUser.id,
        title: document.getElementById('ct-title').value,
        description: document.getElementById('ct-desc').value,
        deadline: document.getElementById('ct-deadline').value,
        expected_time: document.getElementById('ct-timeslot').value,
        task_type: document.getElementById('ct-type').value
    };
    if(targetVal.startsWith('u')) payload.target_user_id = targetVal.substring(1);
    
    const res = await fetch('/api/tasks/create', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    if(res.ok) { 
        alert('Assignment Deployed!'); 
        closeTaskModal(); 
        if(document.getElementById('module-tasks').classList.contains('active')) fetchTasks();
        if(document.getElementById('module-calendar').classList.contains('active')) renderCalendar();
    }
}

async function quickStartTask(taskId) {
    // Logic to open task detail and start timer
    navTo('tasks');
    const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}`);
    const tasks = await res.json();
    const task = tasks.find(t => t.id == taskId);
    if(task) openTask(task);
}
