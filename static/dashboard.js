// dashboard.js

let currentUser = null;

document.addEventListener('DOMContentLoaded', () => {
    // 1. Verify User Session
    const userJson = localStorage.getItem('user');
    if (!userJson) {
        window.location.href = '/';
        return;
    }
    
    currentUser = JSON.parse(userJson);
    console.log("Logged in as:", currentUser);
    
    // 2. Hydrate UI
    hydrateUI();
    
    // 3. Initiate Module View (Dashboard Default)
    navTo('dashboard');
});

function hydrateUI() {
    // Set Profile Initials or Photo
    const avatarEl = document.getElementById('avatar-initials');
    if (currentUser.profile_photo && currentUser.profile_photo.trim() !== '') {
        avatarEl.innerHTML = `<img src="${currentUser.profile_photo}" alt="Profile" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
    } else {
        const initial = currentUser.name.charAt(0).toUpperCase();
        avatarEl.textContent = initial;
    }
    
    // Set Profile Info
    document.getElementById('user-identifier').textContent = currentUser.name;
    document.getElementById('user-role').textContent = currentUser.role.charAt(0).toUpperCase() + currentUser.role.slice(1);
    
    // Role-based Nav adjustments
    if (currentUser.role.toLowerCase() === 'admin' || currentUser.role.toLowerCase() === 'supervisor') {
        document.getElementById('admin-nav-item').style.display = 'block';
    }
}

async function updateProfilePhoto() {
    const url = prompt("Enter the URL of your new profile photo:");
    if (!url) return;
    
    try {
        const res = await fetch(`/api/users/${currentUser.id}/profile-photo`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ photo_url: url })
        });
        if (res.ok) {
            currentUser.profile_photo = url;
            localStorage.setItem('user', JSON.stringify(currentUser));
            hydrateUI();
        } else {
            alert('Failed to update profile photo.');
        }
    } catch (e) {
        alert('Network error while updating photo.');
    }
}

function navTo(moduleName) {
    // 1. Update Active states on Sidebar
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.remove('active');
    });
    
    // Match nav elements
    const links = document.querySelectorAll('.nav-link');
    for (let link of links) {
        if (link.getAttribute('onclick') === `navTo('${moduleName}')`) {
            link.classList.add('active');
        }
    }
    
    // 2. Update Active states on Mobile Bottom Nav
    document.querySelectorAll('.nav-mobile-item').forEach(item => {
        item.classList.remove('active');
    });
    const mLinks = document.querySelectorAll('.nav-mobile-item');
    for (let link of mLinks) {
         if (link.getAttribute('onclick') === `navTo('${moduleName}')`) {
            link.classList.add('active');
        }
    }
    
    // 3. Hide all modules
    document.querySelectorAll('.module-view').forEach(mod => {
        mod.classList.remove('active');
    });
    
    // 4. Show target module
    const target = document.getElementById(`module-${moduleName}`);
    if(target) {
        target.classList.add('active');
        // Trigger data fetch for specific modules
        if(moduleName === 'attendance') fetchAttendanceLogs();
        if(moduleName === 'leaves') fetchLeaveHistory();
        if(moduleName === 'files') fetchFiles();
        if(moduleName === 'calendar') loadCalendar();
        if(moduleName === 'notifications') fetchNotifications();
        if(moduleName === 'admin') {
            if(currentUser.role.toLowerCase() === 'admin') {
                document.getElementById('panel-admin-only').style.display = 'block';
                document.getElementById('panel-supervisor-only').style.display = 'none';
                loadAdminData();
            } else if (currentUser.role.toLowerCase() === 'supervisor') {
                document.getElementById('panel-admin-only').style.display = 'none';
                document.getElementById('panel-supervisor-only').style.display = 'block';
                loadSupervisorData();
            }
        }
        if(moduleName === 'tasks') {
            if(currentUser.role.toLowerCase() === 'intern') {
                fetchMyTasks();
            }
        }
    }
}

function logout() {
    localStorage.removeItem('user');
    window.location.href = '/';
}

// --- Phase 4: Files Logic ---
async function fetchFiles() {
    try {
        const res = await fetch(`/api/files?user_id=${currentUser.id}`);
        const files = await res.json();
        const list = document.getElementById('file-explorer-list');
        list.innerHTML = '';
        if(files.length === 0) {
            list.innerHTML = '<div style="color:var(--text-muted); text-align:center;">No files found.</div>';
            return;
        }
        files.forEach(f => {
            list.innerHTML += `<div class="card" style="margin-bottom:10px; padding:10px; display:flex; justify-content:space-between; align-items:center;">
                <span>${f.FileName}</span>
                <a href="${f.DriveLink}" target="_blank" class="btn" style="padding:5px 10px; font-size:0.75rem;">View on Drive</a>
            </div>`;
        });
    } catch(err) { console.error(err); }
}

async function uploadFile(e) {
    e.preventDefault();
    const title = document.getElementById('file-title').value;
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.onchange = async () => {
        if(fileInput.files.length === 0) return;
        const formData = new FormData();
        formData.append('file', fileInput.files[0]);
        formData.append('user_id', currentUser.id);
        
        try {
            const res = await fetch('/api/files/upload', {
                method: 'POST',
                body: formData
            });
            if(res.ok) {
                alert('File uploaded to Google Drive!');
                fetchFiles();
            }
        } catch(err) { alert('Upload failed'); }
    };
    fileInput.click();
}

// --- Phase 5: Calendar Logic ---
async function loadCalendar() {
    try {
        const res = await fetch(`/api/calendar?user_id=${currentUser.id}`);
        const events = await res.json();
        const grid = document.getElementById('calendar-grid');
        grid.innerHTML = '';
        if(events.length === 0) {
            grid.innerHTML = '<div style="color:var(--text-muted); grid-column:span 7; align-self:center;">No upcoming deadlines or leaves.</div>';
            return;
        }
        events.forEach(ev => {
            const color = ev.type === 'task' ? 'var(--primary)' : 'var(--accent)';
            grid.innerHTML += `<div style="background:var(--bg-white); border:1px solid ${color}; padding:10px; border-radius:var(--radius-md); text-align:left;">
                <div style="font-size:0.7rem; color:${color}; font-weight:700;">${ev.type.toUpperCase()}</div>
                <div style="font-weight:600; font-size:0.85rem;">${ev.title}</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${ev.date}</div>
            </div>`;
        });
    } catch(err) { console.error(err); }
}

// --- Phase 6: Notifications ---
async function fetchNotifications() {
    try {
        const res = await fetch('/api/notifications');
        const data = await res.json();
        const feed = document.getElementById('notification-feed');
        feed.innerHTML = '';
        data.forEach(n => {
            feed.innerHTML += `<div class="card" style="margin-bottom:10px;">
                <h4 style="margin-bottom:5px;">${n.Title}</h4>
                <p style="font-size:0.9rem; color:var(--text-muted);">${n.Message}</p>
                <div style="font-size:0.75rem; color:var(--primary); margin-top:5px;">${n.Timestamp}</div>
            </div>`;
        });
    } catch(err) { console.error(err); }
}

function broadcastPrompt() {
    const title = prompt("Broadcast Title:");
    const msg = prompt("Message:");
    if(title && msg) {
        fetch('/api/notifications', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({user_id: currentUser.id, title, message: msg})
        }).then(() => fetchNotifications());
    }
}

// --- Phase 2: Attendance Logic ---
function logAttendance(action) {
    document.getElementById('location-status').textContent = 'Fetching location...';
    
    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition((position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            sendAttendanceData(action, lat, lng);
        }, (error) => {
            console.error("Location error:", error);
            sendAttendanceData(action, null, null);
        });
    } else {
        sendAttendanceData(action, null, null);
    }
}

async function sendAttendanceData(action, lat, lng) {
    try {
        const res = await fetch('/api/attendance/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: currentUser.id, action, lat, lng })
        });
        if(res.ok) {
            document.getElementById('attendance-status').textContent = action;
            document.getElementById('location-status').textContent = lat ? `Location: ${lat.toFixed(4)}, ${lng.toFixed(4)}` : 'Location: Not Provided';
            fetchAttendanceLogs();
            alert(`Successfully logged: ${action}`);
        }
    } catch(err) {
        console.error(err);
        alert('Failed to log attendance');
    }
}

async function fetchAttendanceLogs() {
    try {
        const res = await fetch(`/api/attendance/history?user_id=${currentUser.id}`);
        const data = await res.json();
        
        const tbody = document.getElementById('attendance-log-body');
        tbody.innerHTML = '';
        
        if(data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3" align="center" style="color:var(--text-muted);">No attendance records found.</td></tr>';
            return;
        }
        
        // Update current status on top kpi
        document.getElementById('attendance-status').textContent = data[0].action;
        
        data.forEach(log => {
            const tr = document.createElement('tr');
            const locStr = log.lat ? `${log.lat.toFixed(4)}, ${log.lng.toFixed(4)}` : 'N/A';
            tr.innerHTML = `
                <td>${log.timestamp}</td>
                <td><span class="status-pill status-success">${log.action}</span></td>
                <td>${locStr}</td>
            `;
            tbody.appendChild(tr);
        });
    } catch(err) { console.error(err); }
}

// --- Phase 2: Leave Logic ---
async function submitLeave(e) {
    e.preventDefault();
    const date = document.getElementById('leave-date').value;
    const reason = document.getElementById('leave-reason').value;
    
    try {
        const res = await fetch('/api/leaves/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: currentUser.id, date, reason })
        });
        if(res.ok) {
            alert('Leave applied successfully!');
            document.getElementById('leave-form').reset();
            fetchLeaveHistory();
        }
    } catch(err) {
        console.error(err);
        alert('Failed to submit leave.');
    }
}

async function fetchLeaveHistory() {
    try {
        const res = await fetch(`/api/leaves/history?user_id=${currentUser.id}`);
        const data = await res.json();
        
        const tbody = document.getElementById('leave-history-body');
        tbody.innerHTML = '';
        
        if(data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3" align="center" style="color:var(--text-muted);">No leave records found.</td></tr>';
            return;
        }
        
        data.forEach(leave => {
            const tr = document.createElement('tr');
            let statusClass = 'status-warning'; // Pending
            if(leave.status === 'Approved') statusClass = 'status-success';
            if(leave.status === 'Rejected') statusClass = 'status-danger';
            
            tr.innerHTML = `
                <td>${leave.date}</td>
                <td><span class="status-pill ${statusClass}">${leave.status}</span></td>
                <td>${leave.reason}</td>
            `;
            tbody.appendChild(tr);
        });
    } catch(err) { console.error(err); }
}

// --- Phase 3 Block A: Admin Logic ---
async function loadAdminData() {
    // Top box
    try {
        const res1 = await fetch(`/api/pending-users?role=Admin`);
        const pending = await res1.json();
        const tbody = document.getElementById('admin-pending-users');
        tbody.innerHTML = '';
        pending.forEach(u => {
            tbody.innerHTML += `<tr>
                <td>${u.identifier}</td>
                <td>${u.role}</td>
                <td>
                    <button class="btn" style="background:#10b981; padding:5px 10px; font-size:0.8rem;" onclick="updateStatus(${u.id}, 'Approved')">Approve</button>
                    <button class="btn" style="background:#ef4444; padding:5px 10px; font-size:0.8rem;" onclick="updateStatus(${u.id}, 'Rejected')">Reject</button>
                </td>
            </tr>`;
        });
        
        // Roster
        const res2 = await fetch(`/api/admin/roster?role=Admin`);
        const roster = await res2.json();
        
        const selInt = document.getElementById('admin-select-intern');
        const selSup = document.getElementById('admin-select-supervisor');
        selInt.innerHTML = '<option value="">Select Intern</option>';
        selSup.innerHTML = '<option value="">Select Supervisor</option>';
        
        roster.interns.forEach(i => {
            const supTag = i.supervisor_id ? ` (Sup ID: ${i.supervisor_id})` : ' (Unassigned)';
            selInt.innerHTML += `<option value="${i.id}">${i.identifier}${supTag}</option>`;
        });
        roster.supervisors.forEach(s => {
            selSup.innerHTML += `<option value="${s.id}">${s.identifier}</option>`;
        });
    } catch(err) { console.error(err); }
}

async function updateStatus(userId, status) {
    await fetch(`/api/users/${userId}/status`, {
        method: 'POST',
        headers:{'Content-Type': 'application/json'},
        body: JSON.stringify({status: status, role: 'Admin'})
    });
    loadAdminData();
}

async function assignSubToSup() {
    const internId = document.getElementById('admin-select-intern').value;
    const supId = document.getElementById('admin-select-supervisor').value;
    if(!internId || !supId) return alert('Select both');
    
    await fetch(`/api/admin/interns/${internId}/assign`, {
        method: 'POST',
        headers:{'Content-Type': 'application/json'},
        body: JSON.stringify({admin_role: 'Admin', supervisor_id: supId})
    });
    alert('Assigned!');
    loadAdminData();
}

async function createSupervisor() {
    const identifier = document.getElementById('new-sup-id').value;
    const password = document.getElementById('new-sup-pwd').value;
    await fetch('/api/admin/supervisors', {
        method: 'POST',
        headers:{'Content-Type': 'application/json'},
        body: JSON.stringify({admin_role: 'Admin', identifier, password})
    });
    alert('Supervisor created!');
    loadAdminData();
}

// --- Phase 3 Block A: Supervisor Logic ---
async function loadSupervisorData() {
    try {
        const res = await fetch(`/api/supervisor/groups?supervisor_id=${currentUser.id}`);
        const groups = await res.json();
        
        const list = document.getElementById('sup-groups-list');
        const sel = document.getElementById('task-group-target');
        list.innerHTML = '';
        sel.innerHTML = '<option value="">Target Group</option>';
        
        groups.forEach(g => {
            sel.innerHTML += `<option value="${g.id}">${g.name}</option>`;
            
            let html = `<div style="margin-bottom:10px; padding:10px; border:1px solid var(--border); border-radius:var(--radius-md);">
                <strong>${g.name}</strong> - Members: ${g.members.length} <br>`;
            
            html += `<select id="add-to-${g.id}" style="margin-top:5px;"><option value="">Add Intern</option></select>
                <button onclick="addToGroup(${g.id})">Add</button>
            </div>`;
            list.innerHTML += html;
        });
        
        const res2 = await fetch(`/api/supervisor/my-interns?supervisor_id=${currentUser.id}`);
        const interns = await res2.json();
        
        groups.forEach(g => {
            const drp = document.getElementById(`add-to-${g.id}`);
            if(drp) {
                interns.forEach(i => {
                    drp.innerHTML += `<option value="${i.id}">${i.identifier}</option>`;
                });
            }
        });
    } catch(err) { console.error(err); }
}

async function createGroup() {
    const name = document.getElementById('new-group-name').value;
    await fetch('/api/supervisor/groups', {
        method: 'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({supervisor_id: currentUser.id, name})
    });
    loadSupervisorData();
}

async function addToGroup(groupId) {
    const internId = document.getElementById(`add-to-${groupId}`).value;
    if(!internId) return;
    await fetch(`/api/supervisor/groups/${groupId}/members`, {
        method: 'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({intern_ids: [parseInt(internId)]})
    });
    alert('Added!');
    loadSupervisorData();
}

async function deployTask(e) {
    e.preventDefault();
    const title = document.getElementById('task-title').value;
    const desc = document.getElementById('task-desc').value;
    const groupId = document.getElementById('task-group-target').value;
    await fetch('/api/supervisor/tasks', {
        method: 'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({supervisor_id: currentUser.id, group_id: groupId, title, description: desc})
    });
    alert('Deployed!');
}

// --- Phase 3 Block A: Intern Task Engine ---
let activeTaskId = null;
async function fetchMyTasks() {
    try {
        const res = await fetch(`/api/intern/tasks?intern_id=${currentUser.id}`);
        const tasks = await res.json();
        
        const ctn = document.getElementById('task-list-container');
        ctn.innerHTML = '';
        if(tasks.length === 0) ctn.innerHTML = '<div style="color:var(--text-muted); text-align:center;">No Tasks Found</div>';
        
        tasks.forEach(t => {
            const div = document.createElement('div');
            div.className = 'contact-item';
            div.style.background = 'var(--bg-white)';
            div.style.border = '1px solid var(--border)';
            div.style.borderRadius = 'var(--radius-md)';
            div.innerHTML = `
                <div class="contact-info">
                    <div class="contact-name">${t.title}</div>
                    <div class="contact-preview">${t.status} | From ID: ${t.assigned_by}</div>
                </div>
            `;
            div.onclick = () => openTask(t);
            ctn.appendChild(div);
        });
    } catch(err) { console.error(err); }
}

async function openTask(task) {
    document.getElementById('task-detail-empty').style.display = 'none';
    document.getElementById('task-detail-view').style.display = 'flex';
    
    document.getElementById('td-title').textContent = task.title;
    document.getElementById('td-desc').textContent = task.description;
    document.getElementById('td-status').textContent = task.status;
    document.getElementById('td-status').className = `status-pill ${task.status === 'Running' ? 'status-success' : 'status-warning'}`;
    
    activeTaskId = task.id;
    
    // Fetch aggregated time
    try {
        const tr = await fetch(`/api/intern/tasks/${task.id}/logs?intern_id=${currentUser.id}`);
        if(tr.ok) {
            const td = await tr.json();
            const secs = td.total_seconds || 0;
            const h = Math.floor(secs / 3600);
            const m = Math.floor((secs % 3600) / 60);
            document.getElementById('td-time').textContent = `${h}h ${m}m`;
        }
    } catch(err) { console.error(err); }
    
    // Basic state flow for presentation
    document.getElementById('btn-task-start').style.display = (task.status === 'Pending' || task.status === 'Paused') ? 'block' : 'none';
    document.getElementById('btn-task-pause').style.display = (task.status === 'Running') ? 'block' : 'none';
    document.getElementById('btn-task-stop').style.display = (task.status !== 'Completed') ? 'block' : 'none';
}

async function taskAction(action) {
    let newStatus = 'Pending';
    if(action==='start') newStatus = 'Running';
    if(action==='pause') newStatus = 'Paused';
    if(action==='stop') newStatus = 'Completed';
    
    await fetch(`/api/intern/tasks/${activeTaskId}/status`, {
        method: 'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({intern_id: currentUser.id, status: newStatus})
    });
    
    alert(`Task ${newStatus}!`);
    fetchMyTasks();
    document.getElementById('task-detail-empty').style.display = 'flex';
    document.getElementById('task-detail-view').style.display = 'none';
}
