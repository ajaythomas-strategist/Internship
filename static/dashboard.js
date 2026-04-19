let currentUser = null;
const ROLE_RANKS = { 'SuperAdmin': 4, 'Admin': 3, 'Manager': 2, 'Employee': 1, 'Intern': 0 };
let currentModule = 'dashboard';
function getRank() { return currentUser ? (ROLE_RANKS[currentUser.role] || 0) : 0; }
function isManagement() { return getRank() >= 1; }

// GLOBAL ERROR CATCHER
window.onerror = function(msg, url, line) {
    console.error("🛑 GLOBAL JS ERROR:", msg, "at", url, ":", line);
};

document.addEventListener('DOMContentLoaded', async () => {
    console.log("🚀 Dashboard Booting...");
    try {
        const userRaw = localStorage.getItem('user');
        if (!userRaw || userRaw === 'null') {
            window.location.href = '/';
            return;
        }

        currentUser = JSON.parse(userRaw);
        if (!currentUser || !currentUser.id || currentUser.id === '0') {
            console.error("🚫 Invalid Session Data");
            localStorage.removeItem('user');
            window.location.href = '/';
            return;
        }

        console.log("👤 User Authenticated:", currentUser.name, `(${currentUser.role})`);
        
        // 1. HYDRATE IDENTITY
        hydrateUI();
        
        // 2. CONFIGURE NAV
        setupPermissions();
        
        // 3. INITIAL LOAD
        navTo('dashboard');
        
        // 4. PERIODIC TASKS
        if(isManagement()) setInterval(loadPresenceRegistry, 60000);
        setInterval(updateLiveClock, 1000);
        
    } catch (err) {
        console.error("💥 Dashboard Initialization CRASHED:", err);
    }
});

function hydrateUI() {
    const ids = {
        'user-identifier': currentUser.name,
        'user-role': currentUser.role
    };
    for(const [id, val] of Object.entries(ids)) {
        const el = document.getElementById(id);
        if(el) el.textContent = val;
    }
    
    const avatarEl = document.getElementById('avatar-initials');
    if(avatarEl) {
        if (currentUser.profile_photo && currentUser.profile_photo !== 'None' && currentUser.profile_photo !== '') {
            avatarEl.innerHTML = `<img src="${currentUser.profile_photo}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
        } else {
            avatarEl.textContent = currentUser.name.charAt(0).toUpperCase();
        }
    }
}

function setupPermissions() {
    const adminLink = document.getElementById('admin-nav-item');
    if(adminLink) adminLink.style.display = isManagement() ? 'block' : 'none';
}

function navTo(moduleName) {
    console.log(`🧭 Navigating to: ${moduleName}`);
    currentModule = moduleName;
    try {
        document.querySelectorAll('.nav-link, .nav-mobile-item').forEach(l => l.classList.remove('active'));
        
        const menuLink = document.querySelector(`a[onclick*="${moduleName}"]`);
        if(menuLink) menuLink.classList.add('active');
        
        document.querySelectorAll('.module-view').forEach(m => m.classList.remove('active'));
    
        const target = document.getElementById(`module-${moduleName}`);
        if(target) {
            target.classList.add('active');
            
            // Content loading wrapped in individual try-catch to prevent blocking nav
            try {
                if(moduleName === 'dashboard') loadDashboard();
                else if(moduleName === 'reports') fetchReportData();
                else if(moduleName === 'leaves') fetchLeaveHistory();
                else if(moduleName === 'attendance') loadAttendanceModule();
                else if(moduleName === 'files') fetchFiles();
                else if(moduleName === 'calendar') renderCalendar();
                else if(moduleName === 'notifications') fetchNotifications();
                else if(moduleName === 'admin') loadAdminView();
                else if(moduleName === 'tasks') fetchTasks();
            } catch(loadErr) {
                console.warn(`Module ${moduleName} failed to load data but view is switched:`, loadErr);
            }
        }
    } catch(e) {
        console.error("Navigation failed:", e);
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
        const res = await fetch(`/api/admin/intern-status?status=Pending&role=${currentUser.role}&user_id=${currentUser.id}`);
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
        const nowObj = new Date();
        const tomorrowStr = new Date(nowObj.getTime() + 86400000).toISOString().split('T')[0];
        
        const priorityItems = regTasks.map(t => ({...t, category: 'Priority'}));
        const officeItems = offTasks.filter(t => t.deadline === todayStr || t.deadline === tomorrowStr || !t.deadline).map(t => ({...t, category: 'Office'}));
        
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
    console.log("🕒 Updating Attendance UI...");
    try {
        const res = await fetch(`/api/attendance/current-status?user_id=${currentUser.id}`);
        if (!res.ok) throw new Error("Status Fetch Failed");
        const data = await res.json();
        console.log("🕒 Current Status:", data.status);
        
        if (data.status === 'Unauthenticated') {
            window.location.href = '/';
            return;
        }

        const normalizedStatus = (data.status || 'Clocked Out').trim();

        // Update Text Elements
        const statusEls = [
            document.getElementById('attendance-status-text'), 
            document.getElementById('top-attendance-status'),
            document.getElementById('att-module-status')
        ];
        statusEls.forEach(el => { 
            if(el) {
                el.textContent = normalizedStatus;
                if(normalizedStatus === 'Clocked In') {
                    el.className = 'status-pill status-success';
                } else if(normalizedStatus === 'On Break') {
                    el.className = 'status-pill status-warning';
                } else {
                    el.className = 'status-pill status-danger';
                }
            }
        });
        
        const controlContainers = [
            document.getElementById('attendance-controls'), 
            document.getElementById('attendance-controls-quick'),
            document.getElementById('attendance-controls-module')
        ];
        controlContainers.forEach(container => {
            if(!container) return;
            container.innerHTML = '';
            
            if(normalizedStatus === 'Clocked Out' || normalizedStatus === 'None' || !normalizedStatus) {
                container.innerHTML = `<button class="btn" style="background:var(--secondary) !important; color:white !important; min-width:140px;" onclick="logAttendance('clock_in')">
                    <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                    Clock In
                </button>`;
            } else if(normalizedStatus === 'Clocked In') {
                container.innerHTML = `
                    <div style="display:flex; gap:12px;">
                        <button class="btn" style="background:#f59e0b !important; color:white !important; min-width:100px;" onclick="logAttendance('break_start')">
                            <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path></svg>
                            Take Break
                        </button>
                        <button class="btn" style="background:#ef4444 !important; color:white !important; min-width:100px;" onclick="logAttendance('clock_out')">
                            <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"></path></svg>
                            Clock Out
                        </button>
                    </div>
                `;
            } else if(normalizedStatus === 'On Break') {
                container.innerHTML = `<button class="btn" style="background:var(--secondary) !important; color:white !important; min-width:140px;" onclick="logAttendance('break_end')">
                    <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l14 9-14 9V3z"></path></svg>
                    Resume Work
                </button>`;
            }
        });
    } catch(err) {
        console.error("❌ Attendance UI Update Failed:", err);
    }
}

async function logAttendance(action) {
    const statusText = document.getElementById('top-attendance-status');
    const originalText = statusText ? statusText.textContent : '';
    if (statusText) statusText.textContent = "📍 Fetching Location...";

    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(p => {
            performLog(action, p.coords.latitude, p.coords.longitude);
        }, (err) => {
            console.warn("Geolocation denied or failed:", err);
            // Alert user that location is optional but recommended
            if(err.code === 1) {
                console.log("Location permission denied by user.");
            }
            performLog(action, null, null); 
        }, { timeout: 8000, enableHighAccuracy: true });
    } else {
        performLog(action, null, null);
    }
}

async function performLog(action, lat, lng) {
    // FEAT: Auto-pause task on break or logout
    if((action === 'clock_out' || action === 'break_start') && activeTask && activeTask.status === 'Running') {
        console.log("Auto-pausing active task before attendance log...");
        await taskAction('pause');
    }

    const res = await fetch('/api/attendance/log', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({user_id: currentUser.id, action, lat, lng})
    });
    if(res.ok) { 
        updateAttendanceUI(); 
        if(isManagement()) loadPresenceRegistry(); 
        fetchHeadlineKPIs();
        fetchTasks(); // Refresh tasks to show paused state
        if (currentModule === 'attendance') loadAttendanceModule();
    }
}

// --- ATTENDANCE MODULE SPECIFIC ---
async function loadAttendanceModule() {
    console.log("📍 Loading Attendance Module Data...");
    updateAttendanceUI();
    
    try {
        const res = await fetch(`/api/attendance/history?user_id=${currentUser.id}`);
        const history = await res.json();
        
        const tbody = document.getElementById('att-module-history').querySelector('tbody');
        tbody.innerHTML = '';
        
        history.slice(0, 10).forEach(log => {
            const statusClass = log.action === 'clock_in' || log.action === 'break_end' ? 'status-success' : log.action === 'break_start' ? 'status-warning' : 'status-danger';
            const actionText = log.action.replace('_', ' ').toUpperCase();
            
            tbody.innerHTML += `
                <tr>
                    <td style="font-weight:600;">${actionText}</td>
                    <td>${log.timestamp}</td>
                    <td>${log.lat ? `${log.lat}, ${log.lng}` : 'N/A'}</td>
                    <td><span class="status-pill ${statusClass}" style="font-size:0.6rem;">Active</span></td>
                </tr>
            `;
        });
        
        // Stats
        const statsRes = await fetch(`/api/dashboard/stats?user_id=${currentUser.id}`);
        const stats = await statsRes.json();
        document.getElementById('att-stat-work').textContent = stats.today_work;
        document.getElementById('att-stat-break').textContent = stats.today_break;
        
        const lastActionMsg = document.getElementById('att-status-msg');
        if(history.length) {
            lastActionMsg.textContent = `Last action: ${history[0].action.replace('_', ' ')} at ${history[0].timestamp}`;
            if(history.find(h => h.action === 'clock_in')) {
                document.getElementById('att-stat-start').textContent = history.find(h => h.action === 'clock_in').timestamp.split(' ')[1];
            }
        }
    } catch(e) {
        console.error("Attendance module load failed:", e);
    }
}

function updateLiveClock() {
    const el = document.getElementById('live-clock');
    if(!el) return;
    const now = new Date();
    el.textContent = now.toLocaleTimeString('en-GB', { hour12: false });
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
    const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}`);
    const data = await res.json(); // { today: [], upcoming: [], previous: [] }
    const container = document.getElementById('task-list-container');
    if(!container) return;
    container.innerHTML = '';
    
    const sections = [
        {title: "Today's Schedule", key: 'today', class: 'today'},
        {title: "Next 3 Days Schedule", key: 'upcoming', class: 'upcoming'},
        {title: "Previously Completed", key: 'previous', class: 'previous'}
    ];

    sections.forEach(sec => {
        const tasks = data[sec.key];
        if(!tasks || tasks.length === 0) return;

        container.innerHTML += `<div class="task-section-header ${sec.class}">${sec.title}</div>`;

        tasks.forEach(t => {
            const isActive = activeTask && activeTask.id === t.id;
            const reworkTag = t.is_rework ? '<span style="background:var(--danger); color:white; padding:2px 6px; border-radius:4px; font-size:10px; margin-left:5px;">REWORK</span>' : '';
            
            container.innerHTML += `
                <div class="task-item-card ${isActive ? 'active' : ''}" onclick='openTask(${JSON.stringify(t).replace(/'/g, "&apos;")})'>
                    <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                        <div style="font-weight:600;">${t.title} ${reworkTag}</div>
                        ${t.type === 'Office Work' ? '<span class="label-office">Office</span>' : t.type === 'Meeting' ? '<span class="label-meeting">Meeting</span>' : ''}
                    </div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:5px;">${t.status} • Due ${t.deadline || 'N/A'}</div>
                </div>
            `;
        });
    });

    if(!data.today.length && !data.upcoming.length && !data.previous.length) {
        container.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-muted); font-size:0.9rem;">No tasks assigned yet</div>';
    }
}

async function toggleTaskRework() {
    if(!activeTask || !activeTask.assignment_id) return;
    const isNowRework = activeTask.is_rework ? 'No' : 'Yes';
    const res = await fetch(`/api/admin/tasks/${activeTask.assignment_id}/rework`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({role: currentUser.role, is_rework: isNowRework})
    });
    if(res.ok) {
        alert(`Task rework set to ${isNowRework}`);
        activeTask.is_rework = (isNowRework === 'Yes');
        openTask(activeTask);
        fetchTasks();
    }
}

function openTask(task) {
    activeTask = task;
    document.getElementById('task-detail-empty').style.display = 'none';
    const view = document.getElementById('task-detail-view');
    view.style.display = 'flex';
    
    document.getElementById('td-title').textContent = task.title;
    document.getElementById('td-desc').textContent = task.description;
    document.getElementById('td-notes').value = task.notes || '';
    
    const reBtn = document.getElementById('btn-task-rework');
    if(reBtn) {
        reBtn.style.display = isManagement() ? 'block' : 'none';
        reBtn.textContent = task.is_rework ? "Cancel Rework" : "Mark for Rework";
    }
    
    const pill = document.getElementById('td-status');
    pill.textContent = task.is_rework ? "Rework Needed" : task.status;
    pill.className = `status-pill status-${task.is_rework ? 'danger' : task.status === 'Completed' ? 'success' : task.status === 'Running' ? 'warning' : 'danger'}`;
    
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

async function openTaskById(taskId) {
    // If the module is not Tasks, switch to tasks first
    if (currentModule !== 'tasks') switchModule('tasks');
    
    // Fetch a fresh copy or find in list
    const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}`);
    const tasks = await res.json();
    const task = tasks.find(t => t.id == taskId);
    if (task) openTask(task);
    else alert("Task not found or unauthorized");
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
    fetchTasks(); // Refresh to show updated notes/meta
}

async function taskAction(action) {
    const statusMap = {'start': 'Running', 'pause': 'Paused', 'stop': 'Completed'};
    const newStatus = statusMap[action];
    
    // Check if another task is running
    if(action === 'start') {
        const resCheck = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}&status=Running`);
        const runningTasks = await resCheck.json();
        if(runningTasks.length > 0 && runningTasks[0].id !== activeTask.id) {
            alert("You already have an active task. Please pause or stop it first.");
            return;
        }
    }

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
let currentCalendarView = 'day';
let currentCalendarDate = new Date();

function setCalendarView(view) {
    currentCalendarView = view;
    document.querySelectorAll('#module-calendar .tab-btn').forEach(b => {
        b.classList.toggle('active', b.textContent.toLowerCase() === view);
    });
    renderCalendar();
}

function moveCalendar(direction) {
    if (direction === 0) {
        currentCalendarDate = new Date();
    } else {
        if (currentCalendarView === 'day') {
            currentCalendarDate.setDate(currentCalendarDate.getDate() + direction);
        } else if (currentCalendarView === 'week') {
            currentCalendarDate.setDate(currentCalendarDate.getDate() + (direction * 7));
        } else if (currentCalendarView === 'month') {
            currentCalendarDate.setMonth(currentCalendarDate.getMonth() + direction);
        } else if (currentCalendarView === 'schedule') {
            currentCalendarDate.setDate(currentCalendarDate.getDate() + (direction * 30));
        }
    }
    renderCalendar();
}

async function renderCalendar() {
    const container = document.getElementById('calendar-main-view');
    const dateLabel = document.getElementById('calendar-current-day');
    
    // Update Label
    if (currentCalendarView === 'day') {
        dateLabel.textContent = currentCalendarDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    } else if (currentCalendarView === 'week') {
        const start = new Date(currentCalendarDate);
        start.setDate(currentCalendarDate.getDate() - currentCalendarDate.getDay());
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        dateLabel.textContent = `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    } else if (currentCalendarView === 'month') {
        dateLabel.textContent = currentCalendarDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    } else {
        dateLabel.textContent = "Upcoming Schedule";
    }

    container.innerHTML = '<div style="display:flex; justify-content:center; align-items:center; height:300px;"><div class="spinner"></div></div>';
    
    // Fetch Data Range
    let start, end;
    if (currentCalendarView === 'day') {
        const d = currentCalendarDate.toISOString().split('T')[0];
        start = d; end = d;
    } else if (currentCalendarView === 'week') {
        const s = new Date(currentCalendarDate);
        s.setDate(currentCalendarDate.getDate() - currentCalendarDate.getDay());
        const e = new Date(s);
        e.setDate(s.getDate() + 6);
        start = s.toISOString().split('T')[0];
        end = e.toISOString().split('T')[0];
    } else if (currentCalendarView === 'month') {
        const first = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth(), 1);
        const last = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth() + 1, 0);
        const s = new Date(first); s.setDate(first.getDate() - first.getDay());
        const e = new Date(last); e.setDate(last.getDate() + (6 - last.getDay()));
        start = s.toISOString().split('T')[0];
        end = e.toISOString().split('T')[0];
    } else {
        start = new Date().toISOString().split('T')[0];
        const e = new Date(); e.setDate(e.getDate() + 60);
        end = e.toISOString().split('T')[0];
    }

    const res = await fetch(`/api/calendar?user_id=${currentUser.id}&start_date=${start}&end_date=${end}`);
    const events = await res.json();
    container.innerHTML = '';

    if (currentCalendarView === 'day') renderDayGrid(container, events);
    else if (currentCalendarView === 'week') renderWeekGrid(container, events);
    else if (currentCalendarView === 'month') renderMonthGrid(container, events);
    else renderScheduleList(container, events);
}

function renderDayGrid(container, events) {
    const dateStr = currentCalendarDate.toISOString().split('T')[0];
    const grid = document.createElement('div');
    grid.className = 'calendar-grid-day';
    for(let h=0; h<=23; h++) {
        const hStr = h.toString().padStart(2,'0') + ':00';
        grid.innerHTML += `<div class="time-row">
            <div class="time-cell">${h}:00</div>
            <div class="event-cell" onclick="openCreateTaskAtSlot('${dateStr}', '${hStr}')">
                <span style="color:var(--text-muted); font-size:0.75rem;">+ Schedule</span>
                ${events.filter(e => e.time && e.time.startsWith(h.toString().padStart(2,'0'))).map(e => `<div class="cal-event-pill" onclick="event.stopPropagation(); openTaskById('${e.id}')">${e.title}</div>`).join('')}
            </div>
        </div>`;
    }
    container.appendChild(grid);
}

function renderWeekGrid(container, events) {
    const grid = document.createElement('div');
    grid.className = 'calendar-grid-week';
    const startOfWeek = new Date(currentCalendarDate);
    startOfWeek.setDate(currentCalendarDate.getDate() - currentCalendarDate.getDay());
    
    const header = document.createElement('div');
    header.className = 'week-grid-header';
    header.innerHTML = '<div></div>';
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    for(let i=0; i<7; i++) {
        const d = new Date(startOfWeek);
        d.setDate(startOfWeek.getDate() + i);
        header.innerHTML += `<div class="day-col-head ${d.toDateString() === new Date().toDateString()?'today':''}">
            <div class="day-name">${days[i]}</div>
            <div class="day-num">${d.getDate()}</div>
        </div>`;
    }
    grid.appendChild(header);

    const body = document.createElement('div');
    body.className = 'week-grid-body';
    for(let h=0; h<=23; h++) {
        const hStr = h.toString().padStart(2,'0');
        const row = document.createElement('div');
        row.className = 'week-time-row';
        row.innerHTML = `<div class="time-cell">${h}:00</div>`;
        for(let i=0; i<7; i++) {
            const d = new Date(startOfWeek);
            d.setDate(startOfWeek.getDate() + i);
            const dStr = d.toISOString().split('T')[0];
            const dayEvents = events.filter(e => e.date === dStr && e.time && e.time.startsWith(hStr));
            row.innerHTML += `<div class="week-event-cell" onclick="openCreateTaskAtSlot('${dStr}', '${hStr}:00')">
                <span style="color:var(--text-muted); font-size:0.75rem; display:block; text-align:center;">+</span>
                ${dayEvents.map(e => `<div class="cal-event-pill mini" onclick="event.stopPropagation(); openTaskById('${e.id}')">${e.title}</div>`).join('')}
            </div>`;
        }
        body.appendChild(row);
    }
    grid.appendChild(body);
    container.appendChild(grid);
}

function renderMonthGrid(container, events) {
    const grid = document.createElement('div');
    grid.className = 'month-grid-container';
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    days.forEach(d => grid.innerHTML += `<div class="month-head-cell">${d}</div>`);
    
    const first = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth(), 1);
    const start = new Date(first); start.setDate(first.getDate() - first.getDay());
    
    for(let i=0; i<42; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const dStr = d.toISOString().split('T')[0];
        const isCurrent = d.getMonth() === currentCalendarDate.getMonth();
        const isToday = d.toDateString() === new Date().toDateString();
        const dayEvents = events.filter(e => e.date === dStr);
        
        grid.innerHTML += `<div class="month-day-cell ${isCurrent?'':'muted'} ${isToday?'today':''}" onclick="currentCalendarDate=new Date('${dStr}'); setCalendarView('day')">
            <div class="day-label">${d.getDate()}</div>
            <div class="month-event-stack">
                ${dayEvents.slice(0,2).map(e => `<div class="month-event-bar ${e.type==='Meeting'?'mtg':''}" title="${e.title}">${e.title}</div>`).join('')}
                ${dayEvents.length > 2 ? `<div style="font-size:0.6rem; color:var(--text-muted); font-weight:600; padding-left:4px;">+${dayEvents.length-2} more</div>` : ''}
            </div>
        </div>`;
    }
    container.appendChild(grid);
}

function renderScheduleList(container, events) {
    if(!events.length) {
        container.innerHTML = '<div style="text-align:center; padding:50px; color:var(--text-muted);">No upcoming events</div>';
        return;
    }
    const list = document.createElement('div');
    list.className = 'schedule-list-view';
    const grouped = {};
    events.forEach(e => { if(!grouped[e.date]) grouped[e.date] = []; grouped[e.date].push(e); });
    
    Object.keys(grouped).sort().forEach(date => {
        const d = new Date(date);
        const daySection = document.createElement('div');
        daySection.className = 'schedule-day-section';
        daySection.innerHTML = `
            <div class="schedule-date-header">
                <span class="day-num">${d.getDate()}</span>
                <span class="day-text">${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short' })}</span>
            </div>
            <div class="schedule-events-container">
                ${grouped[date].map(e => `
                    <div class="schedule-item" onclick="openTaskById('${e.id}')">
                        <div class="item-time">${e.time || 'All Day'}</div>
                        <div class="item-dot ${e.type==='Meeting'?'mtg':''}"></div>
                        <div class="item-title">${e.title}</div>
                    </div>`).join('')}
            </div>`;
        list.appendChild(daySection);
    });
    container.appendChild(list);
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

// --- ADMIN CONSOLE ---
// --- ADMIN CONSOLE ---
async function loadAdminView() {
    if(!isManagement()) return;
    
    // Fetch common data for dropdowns (Supervisors and Groups)
    try {
        const resRoster = await fetch(`/api/admin/roster?role=${currentUser.role}&user_id=${currentUser.id}`);
        const rosterData = await resRoster.json();
        window.adminRosterData = rosterData;
    } catch(e) { console.error("Failed to load roster:", e); }
    
    // Load tabs based on active state
    const activeTab = document.querySelector('.admin-tab-content.active');
    if(activeTab) {
        const tabId = activeTab.id.replace('admin-tab-', '');
        if(tabId === 'approvals') loadAdminApprovals();
        else if(tabId === 'users') loadUsersView();
        else if(tabId === 'groups') loadGroupsView();
    }
}

async function loadAdminApprovals() {
    const res = await fetch(`/api/pending-users?role=${currentUser.role}&user_id=${currentUser.id}`);
    const pending = await res.json();
    
    const tbody = document.getElementById('admin-pending-users');
    if(!tbody) return;
    tbody.innerHTML = '';
    
    if(!pending.length) {
        tbody.innerHTML = '<tr><td colspan="6" align="center" style="padding:40px; color:var(--text-muted);">No users waiting for approval.</td></tr>';
        return;
    }
    
    const roster = window.adminRosterData || { supervisors: [] };
    const supervisorOptions = roster.supervisors.map(s => `<option value="${s.id}">${s.name} (${s.role})</option>`).join('');
    const roleOptions = Object.keys(ROLE_RANKS).map(r => `<option value="${r}" ${r === 'Intern' ? 'selected' : ''}>${r}</option>`).join('');

    pending.forEach(u => {
        tbody.innerHTML += `
            <tr id="pending-row-${u.id}">
                <td style="padding:12px;"><input type="checkbox" name="approval-select" value="${u.id}"></td>
                <td style="padding:12px; font-weight:600;">${u.name}</td>
                <td style="padding:12px;">${u.identifier}</td>
                <td style="padding:12px;">
                    <select class="approval-role-select" style="padding:5px; border-radius:5px; border:1px solid var(--border);">
                        ${roleOptions}
                    </select>
                </td>
                <td style="padding:12px;">
                    <select class="approval-sup-select" style="padding:5px; border-radius:5px; border:1px solid var(--border);">
                        <option value="">None</option>
                        ${supervisorOptions}
                    </select>
                </td>
                <td style="padding:12px;">
                    <button class="btn" style="background:var(--success); padding:5px 10px; font-size:0.75rem;" onclick="singleApproval('${u.id}', 'Approved')">Approve</button>
                </td>
            </tr>
        `;
    });
}

function toggleAllApprovals(master) {
    document.querySelectorAll('input[name="approval-select"]').forEach(cb => cb.checked = master.checked);
}

async function bulkApprovalAction(status) {
    const selected = Array.from(document.querySelectorAll('input[name="approval-select"]:checked'));
    if(!selected.length) return alert("Select at least one user.");
    
    if(!confirm(`Are you sure you want to set ${selected.length} users to ${status}?`)) return;
    
    for(const cb of selected) {
        await singleApproval(cb.value, status, true);
    }
    alert("Bulk action completed.");
    loadAdminView();
}

async function singleApproval(userId, status, isBulk = false) {
    const row = document.getElementById(`pending-row-${userId}`);
    const role = row.querySelector('.approval-role-select').value;
    const supervisorId = row.querySelector('.approval-sup-select').value;
    
    const resStatus = await fetch(`/api/users/${userId}/status`, {
        method: 'POST', 
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({role: currentUser.role, user_id: currentUser.id, status: status})
    });
    
    if(resStatus.ok && status === 'Approved') {
        await fetch(`/api/users/${userId}/role`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({role: role})
        });
        if(supervisorId) {
            await fetch('/api/admin/bulk-assign', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({user_ids: [userId], supervisor_id: supervisorId})
            });
        }
    }
    if(!isBulk) loadAdminView();
}

async function loadGroupsView() {
    const roster = window.adminRosterData || { supervisors: [] };
    const supSelect = document.getElementById('new-group-supervisor');
    if(supSelect) {
        supSelect.innerHTML = '<option value="">Select Supervisor/Manager</option>' + 
            roster.supervisors.map(s => `<option value="${s.id}">${s.name} (${s.role})</option>`).join('');
    }
    
    const res = await fetch(`/api/admin/roster?role=${currentUser.role}&user_id=${currentUser.id}`);
    const data = await res.json();
    const list = document.getElementById('admin-groups-list');
    if(list) {
        list.innerHTML = data.groups.map(g => `
            <div class="card" style="display:flex; justify-content:space-between; align-items:center;">
                <div>
                    <div style="font-weight:700;">${g.name}</div>
                    <div style="font-size:0.8rem; color:var(--text-muted);">Supervisor: ${g.supervisor_name || 'None'}</div>
                </div>
                <button class="btn" style="background:var(--danger); padding:5px 10px; font-size:0.75rem;" onclick="deleteGroup('${g.id}')">Delete</button>
            </div>
        `).join('') || '<div style="text-align:center; padding:20px; color:var(--text-muted);">No groups found.</div>';
    }
}

async function createGroup() {
    const name = document.getElementById('new-group-name').value;
    const supervisorId = document.getElementById('new-group-supervisor').value;
    if(!name) return alert("Group name is required.");
    
    const res = await fetch('/api/admin/groups', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: name, supervisor_id: supervisorId, admin_role: currentUser.role, user_id: currentUser.id})
    });
    if(res.ok) {
        alert("Group created.");
        document.getElementById('new-group-name').value = '';
        loadAdminView();
    }
}

async function deleteGroup(groupId) {
    if(!confirm("Delete this group? Members will not be deleted but will lose group association.")) return;
    const res = await fetch(`/api/admin/groups/${groupId}`, { 
        method: 'DELETE',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({admin_role: currentUser.role, user_id: currentUser.id})
    });
    if(res.ok) loadAdminView();
}

function switchAdminTab(tab) {
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('#module-admin .tab-btn').forEach(b => b.classList.remove('active'));
    
    const targetTab = document.getElementById(`admin-tab-${tab}`);
    if(targetTab) targetTab.classList.add('active');
    
    const btn = Array.from(document.querySelectorAll('#module-admin .tab-btn')).find(b => b.getAttribute('onclick').includes(tab));
    if(btn) btn.classList.add('active');
    
}
function updateSelCount() {
    const el = document.getElementById('sel-count');
    if(el) el.textContent = document.querySelectorAll('input[name="user-select"]:checked').length;
}

function toggleAllUsers(master) {
    document.querySelectorAll('input[name="user-select"]').forEach(cb => cb.checked = master.checked);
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
    const res = await fetch(`/api/intern/leaves?user_id=${currentUser.id}&role=${currentUser.role}`);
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
    const res = await fetch('/api/intern/leaves', {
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
function logout() { 
    fetch('/api/auth/logout', {method:'POST'});
    localStorage.removeItem('user'); 
    window.location.href = '/'; 
}
// --- TASK CREATION AT SLOT ---
// --- ADVANCED SCHEDULER LOGIC ---
let pendingSlotDate = null;
let pendingSlotTime = null;

function openCreateTaskAtSlot(date, time) {
    pendingSlotDate = date;
    pendingSlotTime = time;
    document.getElementById('scheduler-choice-modal').classList.add('active');
}

function closeSchedulerChoice() {
    document.getElementById('scheduler-choice-modal').classList.remove('active');
}

async function handleSchedulerChoice(choice) {
    closeSchedulerChoice();
    if(choice === 'meeting') {
        openCreateTaskModal();
        document.getElementById('ct-type').value = 'Meeting';
        document.getElementById('ct-deadline').value = pendingSlotDate;
        document.getElementById('ct-timeslot').value = pendingSlotTime;
    } else if(choice === 'task-new') {
        openCreateTaskModal();
        document.getElementById('ct-type').value = 'Task';
        document.getElementById('ct-deadline').value = pendingSlotDate;
        document.getElementById('ct-timeslot').value = pendingSlotTime;
    } else if(choice === 'task-existing') {
        showExistingTaskPicker();
    }
}

async function showExistingTaskPicker() {
    const modal = document.getElementById('existing-task-modal');
    modal.classList.add('active');
    
    const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}&status=Pending`);
    const tasks = await res.json();
    
    const list = document.getElementById('existing-task-list');
    list.innerHTML = '';
    
    if(!tasks.length) {
        list.innerHTML = '<div style="padding:20px; text-align:center; color:var(--text-muted);">No pending tasks available to assign.</div>';
        return;
    }
    
    tasks.forEach(t => {
        list.innerHTML += `
            <div class="card" style="margin-bottom:10px; padding:12px; cursor:pointer; border:1px solid var(--border);" onclick="assignTaskToSlot('${t.id}')">
                <div style="font-weight:600; margin-bottom:4px;">${t.title}</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${t.description || 'No description'}</div>
            </div>
        `;
    });
}

async function assignTaskToSlot(taskId) {
    const res = await fetch(`/api/tasks/${taskId}/schedule`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            date: pendingSlotDate,
            time: pendingSlotTime
        })
    });
    
    if(res.ok) {
        document.getElementById('existing-task-modal').classList.remove('active');
        renderCalendar();
        alert('Task assigned to slot successfully.');
    }
}

function openCreateTaskModal() {
    document.getElementById('create-task-form').reset();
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



// Global Notification Checker
setInterval(async () => {
    const now = new Date();
    const res = await fetch(`/api/calendar?user_id=${currentUser.id}&date=${now.toISOString().split('T')[0]}`);
    const events = await res.json();
    
    events.forEach(e => {
        if(e.type === 'Meeting' && e.time) {
            const [h, m] = e.time.split(':');
            const meetTime = new Date();
            meetTime.setHours(parseInt(h), parseInt(m), 0, 0);
            
            const diffMin = (meetTime - now) / 60000;
            if(diffMin > 4.5 && diffMin < 5.5) {
                if(Notification.permission === "granted") {
                    new Notification("Upcoming Meeting", { body: `"${e.title}" starts in 5 minutes!` });
                } else {
                    alert(`REMINDER: "${e.title}" starts in 5 minutes!`);
                }
            }
        }
    });
}, 60000);

if (Notification.permission !== "denied") {
    Notification.requestPermission();
}

// --- ADMIN USERS VIEW ---
async function loadUsersView() {
    const res = await fetch(`/api/admin/users?role=${currentUser.role}&user_id=${currentUser.id}`);
    const users = await res.json();
    const body = document.getElementById('admin-users-body');
    if(!body) return;
    
    window.allSystemUsers = users; 
    renderUsersTable(users);
}

function renderUsersTable(users) {
    const body = document.getElementById('admin-users-body');
    if(!body) return;
    body.innerHTML = '';
    
    // Preparation for supervisors dropdown from the cached roster data
    const roster = window.adminRosterData || { supervisors: [] };
    const supervisorOptions = roster.supervisors
        .map(u => `<option value="${u.id}">${u.name}</option>`)
        .join('');

    const roleOptions = Object.keys(ROLE_RANKS).map(r => `<option value="${r}">${r}</option>`).join('');

    users.forEach(u => {
        const row = document.createElement('tr');
        row.style.borderBottom = '1px solid rgba(0,0,0,0.05)';
        row.innerHTML = `
            <td style="padding:12px;"><input type="checkbox" name="user-select" value="${u.id}" onchange="updateSelCount()"></td>
            <td style="padding:12px; font-family:monospace; font-size:0.8rem; color:var(--text-muted);">${u.id}</td>
            <td style="padding:12px;"><strong>${u.name}</strong></td>
            <td style="padding:12px; font-size:0.85rem;">${u.identifier}</td>
            <td style="padding:12px;">
                <select onchange="updateUserField('${u.id}', 'role', this.value)" style="border:none; background:transparent; font-size:0.85rem; cursor:pointer;" class="inline-select">
                    ${roleOptions}
                </select>
            </td>
            <td style="padding:12px;">
                <select onchange="updateUserField('${u.id}', 'supervisor_id', this.value)" style="border:none; background:transparent; font-size:0.85rem; cursor:pointer;" class="inline-select">
                    <option value="">None</option>
                    ${supervisorOptions}
                </select>
            </td>
            <td style="padding:12px;"><span class="badge" style="background:rgba(79,70,229,0.1); color:var(--primary);">${u.groups || 'General'}</span></td>
            <td style="padding:12px;">
                <select onchange="updateUserField('${u.id}', 'status', this.value)" style="border:1px solid var(--border); padding:4px 8px; border-radius:12px; font-weight:700; font-size:0.75rem; font-family:inherit;
                    background:${u.status==='Active'?'rgba(16,185,129,0.1)':u.status==='Suspend'?'rgba(245,158,11,0.1)':'rgba(239,68,68,0.1)'};
                    color:${u.status==='Active'?'var(--success)':u.status==='Suspend'?'var(--warning)':'var(--danger)'};">
                    <option value="Pending" ${u.status==='Pending'?'selected':''}>Pending</option>
                    <option value="Active" ${u.status==='Active'?'selected':''}>Active</option>
                    <option value="Suspend" ${u.status==='Suspend'?'selected':''}>Suspend</option>
                    <option value="Deactivate" ${u.status==='Deactivate'?'selected':''}>Deactivate</option>
                </select>
            </td>
        `;
        
        // Fix initial values
        row.querySelector('select[onchange*="role"]').value = u.role;
        const sSelect = row.querySelector('select[onchange*="supervisor_id"]');
        if(sSelect) sSelect.value = u.supervisor_id || "";
        
        body.appendChild(row);
    });
}

async function updateUserField(userId, field, value) {
    const payload = {
        admin_role: currentUser.role,
        user_id: currentUser.id,
        user_ids: [userId],
        action: 'set_field',
        field: field,
        value: value
    };
    
    const res = await fetch('/api/admin/bulk-action', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    });
    
    if(res.ok) {
        console.log(`Updated ${field} for user ${userId}`);
    } else {
        alert('Failed to update field');
        loadUsersView();
    }
}

function filterUsersTable(query) {
    const q = query.toLowerCase();
    const filtered = window.allSystemUsers.filter(u => 
        u.name.toLowerCase().includes(q) || u.identifier.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)
    );
    renderUsersTable(filtered);
}

async function updateUserRole(userId, newRole) {
    const res = await fetch(`/api/users/${userId}/role`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({admin_role: currentUser.role, user_id: currentUser.id, new_role: newRole})
    });
    if(res.ok) alert('Role updated successfully');
}

// --- TIME INDICATOR ---
function updateCalendarTimeIndicator() {
    const now = new Date();
    const h = now.getHours();
    const m = now.getMinutes();
    
    // Day View
    const dayGrid = document.querySelector('.calendar-grid-day');
    if(dayGrid && currentCalendarDate.toDateString() === now.toDateString()) {
        removeOldIndicator();
        const top = (h * 60) + m; // 1px = 1min
        const line = document.createElement('div');
        line.id = 'cal-time-indicator';
        line.style.top = `${top}px`;
        dayGrid.appendChild(line);
    }
    
    // Week View
    const weekGrid = document.querySelector('.week-grid-body');
    if(weekGrid) {
        removeOldIndicator();
        const startOfWeek = new Date(currentCalendarDate);
        startOfWeek.setDate(currentCalendarDate.getDate() - currentCalendarDate.getDay());
        const dayIdx = now.getDay();
        const isCurrentWeek = now >= startOfWeek && now < new Date(startOfWeek.getTime() + 7*24*60*60*1000);
        
        if(isCurrentWeek) {
            const top = (h * 60) + m;
            const line = document.createElement('div');
            line.id = 'cal-time-indicator-week';
            line.style.top = `${top}px`;
            // Calculate left based on 80px offset + (dayIdx * colWidth)
            const colWidth = (weekGrid.offsetWidth - 80) / 7;
            line.style.left = `${80 + (dayIdx * colWidth)}px`;
            line.style.width = `${colWidth}px`;
            weekGrid.appendChild(line);
        }
    }
}

function removeOldIndicator() {
    const old = document.getElementById('cal-time-indicator');
    if(old) old.remove();
    const oldW = document.getElementById('cal-time-indicator-week');
    if(oldW) oldW.remove();
}

setInterval(updateCalendarTimeIndicator, 60000);
