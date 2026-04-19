from flask import Flask, request, jsonify, send_from_directory
from datetime import datetime
import os
import gsheets_db as db

app = Flask(__name__, static_folder='static', static_url_path='')

@app.route('/api/debug/routes', methods=['GET'])
def list_routes():
    import urllib
    output = []
    for rule in app.url_map.iter_rules():
        options = {}
        for arg in rule.arguments:
            options[arg] = "[{0}]".format(arg)
        methods = ','.join(rule.methods)
        url = urllib.parse.unquote(f"{rule}")
        output.append({"url": url, "methods": methods, "endpoint": rule.endpoint})
    return jsonify(output), 200

def current_time():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

# Global flag for lazy DB init
_db_initialized = False

def ensure_db():
    global _db_initialized
    if not _db_initialized:
        print("⚡ Lazily initializing database...")
        try:
            db.init_db()
            _db_initialized = True
        except Exception as e:
            print(f"⚠️  Database initialization warning: {e}")

@app.before_request
def before_request():
    # Only init DB for API calls, ignore static assets for speed
    if request.path.startswith('/api'):
        ensure_db()

@app.route('/api/health')
def health():
    return jsonify({"status": "ok", "db_synced": _db_initialized}), 200

@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

@app.route('/api/ping')
def ping():
    return jsonify({"status": "alive", "time": current_time()}), 200

def parse_date(ts):
    if not ts: return None
    try: return datetime.strptime(ts if ' ' in ts else f"{ts} 00:00:00", "%Y-%m-%d %H:%M:%S")
    except: return None

def calculate_duration(start, end):
    s = parse_date(start)
    e = parse_date(end)
    if not s or not e: return 0
    return max(0, (e-s).total_seconds())

def format_sec(sec):
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    return f"{h}h {m}m"

# --- Geofencing Helpers ---
def calculate_distance(lat1, lon1, lat2, lon2):
    import math
    if not lat1 or not lon1 or not lat2 or not lon2: return 0
    R = 6371e3 # metres
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    dphi = math.radians(float(lat2) - float(lat1))
    dlambda = math.radians(float(lon2) - float(lon1))
    a = math.sin(dphi/2) * math.sin(dphi/2) + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda/2) * math.sin(dlambda/2)
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    return R * c # Meters

OFFICE_COORDS = {"lat": 28.6139, "lng": 77.2090} # Delhi Example, can be env
GEOFENCE_RADIUS = 500 # Meters

@app.route('/dashboard')
def dashboard():
    return send_from_directory('static', 'dashboard.html')

@app.route('/chat')
def chat():
    return send_from_directory('static', 'chat.html')

# === 1. User Authentication and Approval ===
@app.route('/api/signup', methods=['POST'])
def signup():
    data = request.get_json()
    identifier = data.get('identifier')
    password = data.get('password')
    name = data.get('name', 'Unknown')
    if not identifier or not password: return jsonify({"error": "Identifier and password required"}), 400
    existing_user = db.fetch_one('Users', 'Identifier', identifier)
    if existing_user: return jsonify({"error": "User already exists"}), 409
    
    db.insert_row('Users', {
        'UserID': db.generate_id('Users', 'UserID'),
        'Name': name,
        'Identifier': identifier,
        'Password': password,
        'Role': 'Intern', # Default role
        'Status': 'Pending',
        'SupervisorID': '',
        'GroupID': '',
        'Mobile': data.get('mobile', '')
    })
    return jsonify({"message": "Signup successful. Waiting for approval."}), 201

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json()
    user = db.fetch_one('Users', 'Identifier', data.get('identifier'))
    if user and str(user['Password']) == str(data.get('password')):
        if user['Status'] not in ['Approved', 'Active']:
            return jsonify({"error": f"Account status is {user['Status']}. Wait."}), 403
        return jsonify({
            "message": "Login successful",
            "user": {
                "id": str(user['UserID']), "name": str(user['Name']), "identifier": str(user['Identifier']),
                "role": str(user['Role']), "status": str(user['Status']), "supervisor_id": str(user['SupervisorID']),
                "profile_photo": str(user.get('ProfilePhoto', ''))
            }
        }), 200
    return jsonify({"error": "Invalid credentials"}), 401

@app.route('/api/auth/logout', methods=['POST'])
def logout():
    return jsonify({"message": "Logged out"}), 200

@app.route('/api/reset-password', methods=['POST'])
def reset_password():
    data = request.get_json()
    if db.update_row('Users', 'Identifier', data.get('identifier'), {'Password': data.get('new_password')}):
        return jsonify({"message": "Password updated successfully"}), 200
    return jsonify({"error": "User not found"}), 404

@app.route('/api/users/<user_id>/profile-photo', methods=['POST'])
def update_profile_photo(user_id):
    if 'file' not in request.files:
        return jsonify({"error": "No file uploaded"}), 400
    file = request.files['file']
    link = db.upload_profile_photo(file, file.filename, user_id)
    return jsonify({"message": "Profile photo updated successfully", "url": link}), 200

# === 2. Role Management & Presence ===
@app.route('/api/admin/intern-presence-detailed', methods=['GET'])
def get_admin_presence_detailed():
    # granular info for admin dashboard
    presence = db.get_detailed_presence()
    return jsonify(presence), 200

@app.route('/api/admin/intern-status', methods=['GET'])
def get_intern_presence():
    presence = db.get_intern_presence(request.args.get('date'))
    return jsonify(presence), 200

@app.route('/api/attendance/current-status', methods=['GET'])
def get_current_attendance_status():
    user_id = request.args.get('user_id')
    if not user_id or str(user_id) == '0' or str(user_id) == 'None':
        return jsonify({"status": "Unauthenticated", "last_action": "None"}), 200
    
    logs = db.fetch_many('AttendanceLogs', 'UserID', user_id)
    if not logs:
        return jsonify({"status": "Clocked Out", "last_action": "None"}), 200
    
    logs.sort(key=lambda x: x['Timestamp'])
    last_log = logs[-1]
    
    # Map raw actions to logical states
    status = "Clocked Out"
    action_raw = last_log.get('Action', '').lower().replace(' ', '_')
    if action_raw in ['clock_in', 'break_end']:
        status = "Clocked In"
    elif action_raw == 'break_start':
        status = "On Break"
        
    return jsonify({"status": status, "last_action": last_log['Action']}), 200

# NEW DASHBOARD ENDPOINTS
@app.route('/api/dashboard/stats', methods=['GET'])
def get_dashboard_stats():
    user_id = request.args.get('user_id')
    role = request.args.get('role')
    today = datetime.now().strftime('%Y-%m-%d')
    now = datetime.now()

    attendance = db.fetch_many('AttendanceLogs', 'UserID', user_id)
    assignments = db.fetch_many('TaskAssignment', 'AssignedTo', user_id)
    
    # 1. Headline KPIs (Today)
    today_logs = sorted([l for l in attendance if l['Timestamp'].startswith(today)], key=lambda x: x['Timestamp'])
    work_sec = 0
    break_sec = 0
    
    start_t = None
    break_t = None
    for l in today_logs:
        if l['Action'] == 'Clock In': start_t = l['Timestamp']
        elif l['Action'] == 'Start Break': break_t = l['Timestamp']
        elif l['Action'] == 'End Break' and break_t:
            break_sec += calculate_duration(break_t, l['Timestamp'])
            break_t = None
        elif l['Action'] == 'Clock Out' and start_t:
            work_sec += calculate_duration(start_t, l['Timestamp'])
            start_t = None
    
    # In-progress sessions
    if start_t and not break_t:
        work_sec += calculate_duration(start_t, datetime.now().strftime('%Y-%m-%d %H:%M:%S'))
    if break_t:
        break_sec += calculate_duration(break_t, datetime.now().strftime('%Y-%m-%d %H:%M:%S'))

    # 2. Overdue Tasks
    overdue = 0
    for a in assignments:
        if a['Status'] != 'Completed' and a['Deadline']:
            try:
                dl = datetime.strptime(a['Deadline'], "%Y-%m-%d")
                if dl < now: overdue += 1
            except: pass

    # 3. Lifetime stats (for the "Total Hours" KPI)
    total_work_sec = 0
    # Simplification: summing durations from all previous clock-outs
    # (A full re-calculation across all days would be more accurate but let's take current logic)
    # Re-use report logic for accuracy
    
    return jsonify({
        "today_work": format_sec(work_sec),
        "today_break": format_sec(break_sec),
        "today_total": format_sec(work_sec + break_sec),
        "overdue_count": overdue
    }), 200

@app.route('/api/dashboard/day-drilldown', methods=['GET'])
def get_day_drilldown():
    user_id = request.args.get('user_id')
    date = request.args.get('date')
    
    attendance = db.fetch_many('AttendanceLogs', 'UserID', user_id)
    day_att = sorted([l for l in attendance if l['Timestamp'].startswith(date)], key=lambda x: x['Timestamp'])
    
    att_detail = []
    start_t = None
    break_t = None
    
    for l in day_att:
        if l['Action'] == 'Clock In': start_t = l['Timestamp']
        elif l['Action'] == 'Clock Out' and start_t:
            att_detail.append({"type": "Clock Session", "start": start_t.split(' ')[1], "end": l['Timestamp'].split(' ')[1], "dur": format_sec(calculate_duration(start_t, l['Timestamp']))})
            start_t = None
        elif l['Action'] == 'Start Break': break_t = l['Timestamp']
        elif l['Action'] == 'End Break' and break_t:
            att_detail.append({"type": "Break", "start": break_t.split(' ')[1], "end": l['Timestamp'].split(' ')[1], "dur": format_sec(calculate_duration(break_t, l['Timestamp']))})
            break_t = None

    task_logs = db.fetch_many('TaskLogs', 'UserID', user_id)
    masters = db.fetch_all('TaskMaster')
    day_tasks = [l for l in task_logs if l['StartTime'].startswith(date)]
    
    task_detail = []
    for l in day_tasks:
        tm = next((t for t in masters if str(t['TaskID']) == str(l['TaskID'])), {"TaskName": "Unknown"})
        task_detail.append({
            "title": tm['TaskName'],
            "start": l['StartTime'].split(' ')[1],
            "end": l['EndTime'].split(' ')[1] if l['EndTime'] else "Running",
            "dur": format_sec(float(l['Duration'] or 0))
        })
        
    return jsonify({"attendance": att_detail, "tasks": task_detail}), 200

# --- Hierarchy Support ---
ROLE_RANKS = {
    'SuperAdmin': 4,
    'Admin': 3,
    'Manager': 2,
    'Employee': 1,
    'Intern': 0
}

def can_manage(manager_role, target_role):
    return ROLE_RANKS.get(manager_role, 0) > ROLE_RANKS.get(target_role, 0)

@app.route('/api/admin/presence-registry', methods=['GET'])
def get_presence_registry():
    viewer_id = request.args.get('user_id')
    viewer_role = request.args.get('role', 'Intern')
    
    # Use hierarchically filtered presence list
    presence_data = db.get_intern_presence(viewer_id=viewer_id)
    
    # Fetch all users/leaves once for additional details
    all_users = {str(u['UserID']): u for u in db.fetch_all('Users')}
    today = datetime.now().strftime('%Y-%m-%d')
    all_leaves = db.fetch_all('Leaves')
    all_attendance = db.fetch_all('AttendanceLogs')
    
    logged = []
    not_logged = []
    on_leave = []
    
    for p in presence_data:
        uid = str(p['id'])
        user_info = all_users.get(uid, {})
        
        # Check Leave
        u_leave = next((l for l in all_leaves if str(l['UserID']) == uid and l['Date'] == today and l['Status'] == 'Approved'), None)
        
        if u_leave:
            on_leave.append({"id": uid, "name": p['name'], "reason": u_leave['Reason']})
        elif p['status'] != 'Not Logged In':
            logged.append({"id": uid, "name": p['name'], "status": p['status'], "last_action": p['last_action']})
        else:
            not_logged.append({"id": uid, "name": p['name']})

    return jsonify({"logged": logged, "not_logged": not_logged, "on_leave": on_leave, "count": len(logged)}), 200

@app.route('/api/pending-users', methods=['GET'])
def pending_users():
    viewer_role = request.args.get('role')
    viewer_id = request.args.get('user_id')
    if ROLE_RANKS.get(viewer_role, 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    
    all_pending = db.fetch_many('Users', 'Status', 'Pending')
    
    # Hierarchy filter: SuperAdmins see all, others only see those they can manage based on chain
    if viewer_role in ['SuperAdmin', 'Admin']:
        filtered = all_pending
    else:
        subs = db.get_all_subordinates_recursive(viewer_id)
        filtered = [u for u in all_pending if str(u['UserID']) in subs]
        
    users = [{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier'], "role": u['Role'], "status": u['Status']} for u in filtered]
    return jsonify(users), 200

@app.route('/api/users/<user_id>/status', methods=['POST'])
def update_status(user_id):
    data = request.get_json()
    viewer_role = data.get('role')
    if ROLE_RANKS.get(viewer_role, 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    
    if db.update_row('Users', 'UserID', user_id, {'Status': data.get('status')}): return jsonify({"message": "OK"}), 200
    return jsonify({"error": "User not found"}), 404

@app.route('/api/users/<user_id>/role', methods=['POST'])
def update_user_role(user_id):
    data = request.get_json()
    role = data.get('role')
    db.update_row('Users', 'UserID', user_id, {'Role': role})
    return jsonify({"message": f"User role updated to {role}"}), 200

@app.route('/api/admin/bulk-assign', methods=['POST'])
def bulk_assign():
    data = request.get_json()
    user_ids = data.get('user_ids', [])
    supervisor_id = data.get('supervisor_id')
    group_id = data.get('group_id')
    
    for uid in user_ids:
        if supervisor_id:
            db.update_row('Users', 'UserID', uid, {'SupervisorID': supervisor_id})
        if group_id:
            # Check if already in group
            existing = [m for m in db.fetch_many('GroupMembers', 'GroupID', group_id) if str(m['InternID']) == str(uid)]
            if not existing:
                db.insert_row('GroupMembers', {'GroupID': group_id, 'InternID': uid})
                
    return jsonify({"message": "Assignments updated successfully"}), 200

# --- Admin specific ---
@app.route('/api/admin/bulk-action', methods=['POST'])
def bulk_action_users():
    data = request.get_json()
    viewer_role = data.get('admin_role')
    viewer_id = data.get('user_id')
    if ROLE_RANKS.get(viewer_role, 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    
    target_ids = data.get('user_ids', [])
    action = data.get('action')
    
    if action == 'set_field':
        field = data.get('field')
        value = data.get('value')
        # Map frontend field names to DB column names if necessary
        db_field = field
        if field == 'supervisor_id': db_field = 'SupervisorID'
        elif field == 'role': db_field = 'Role'
        elif field == 'status': db_field = 'Status'
        
        for u_id in target_ids:
            db.update_row('Users', 'UserID', u_id, {db_field: value})
            
    elif action.startswith('status_') or action in ['Active', 'Suspend', 'Dismissal', 'Deactivate']:
        new_status = action.replace('status_', '')
        for u_id in target_ids:
            db.update_row('Users', 'UserID', u_id, {'Status': new_status})
    elif action == 'assign_supervisor':
        sup_id = data.get('supervisor_id')
        for u_id in target_ids:
            db.update_row('Users', 'UserID', u_id, {'SupervisorID': sup_id})
    elif action == 'bulk_assign': # Specific endpoint for approval flow
        sup_id = data.get('supervisor_id')
        for u_id in target_ids:
            db.update_row('Users', 'UserID', u_id, {'SupervisorID': sup_id})
    elif action == 'add_group':
        group_id = data.get('group_id')
        for u_id in target_ids:
            if not next((m for m in db.fetch_many('GroupMembers', 'GroupID', group_id) if str(m['InternID']) == str(u_id)), None):
                db.insert_row('GroupMembers', {'GroupID': group_id, 'InternID': u_id})
            
    return jsonify({"message": "Bulk action completed"}), 200

# REWORK LOGIC
@app.route('/api/admin/tasks/<assignment_id>/rework', methods=['POST'])
def toggle_rework(assignment_id):
    data = request.get_json()
    if ROLE_RANKS.get(data.get('role'), 0) < 2: return jsonify({"error": "Unauthorized"}), 403
    
    is_rework = data.get('is_rework', 'No') # 'Yes' or 'No'
    db.update_row('TaskAssignment', 'AssignmentID', assignment_id, {'IsRework': is_rework})
    return jsonify({"message": f"Rework set to {is_rework}"}), 200

# === GROUP MANAGEMENT ===
@app.route('/api/admin/groups', methods=['GET', 'POST'])
def handle_groups():
    role = request.args.get('role') if request.method == 'GET' else request.get_json().get('admin_role')
    uid = request.args.get('user_id') if request.method == 'GET' else request.get_json().get('user_id')
    
    if ROLE_RANKS.get(role, 0) < 2: return jsonify({"error": "Unauthorized"}), 403

    if request.method == 'POST':
        data = request.get_json()
        gid = str(db.generate_id('Groups', 'GroupID'))
        db.insert_row('Groups', {
            'GroupID': gid,
            'GroupName': data.get('name'),
            'SupervisorID': data.get('supervisor_id', '')
        })
        return jsonify({"message": "Group created", "id": gid}), 201
    
    all_groups = db.fetch_all('Groups')
    all_users = {str(u['UserID']): u['Name'] for u in db.fetch_all('Users')}
    
    if role in ['SuperAdmin', 'Admin']:
        filtered = all_groups
    else:
        filtered = [g for g in all_groups if str(g['SupervisorID']) == str(uid)]
        
    out = []
    for g in filtered:
        out.append({
            "id": g['GroupID'],
            "name": g['GroupName'],
            "supervisor_id": g['SupervisorID'],
            "supervisor_name": all_users.get(str(g['SupervisorID']), 'None')
        })
    return jsonify(out), 200

@app.route('/api/admin/groups/<group_id>', methods=['DELETE'])
def delete_group(group_id):
    data = request.get_json()
    if ROLE_RANKS.get(data.get('admin_role'), 0) < 3: return jsonify({"error": "Unauthorized"}), 403
    # Use update to mark as deleted since we lack a direct delete_row
    db.update_row('Groups', 'GroupID', group_id, {'GroupName': f"[DELETED] {group_id}"})
    return jsonify({"message": "Group deleted"}), 200

@app.route('/api/admin/supervisors', methods=['POST', 'GET'])
def manage_supervisors():
    viewer_role = request.args.get('role') if request.method == 'GET' else request.get_json().get('admin_role')
    viewer_id = request.args.get('user_id') if request.method == 'GET' else request.get_json().get('user_id')
    
    if request.method == 'POST':
        data = request.get_json()
        target_role = data.get('role', 'Intern')
        if not can_manage(viewer_role, target_role): return jsonify({"error": "Unauthorized to create this role"}), 403
        
        if db.fetch_one('Users', 'Identifier', data.get('identifier')): return jsonify({"error": "User already exists"}), 409
        db.insert_row('Users', {
            'UserID': db.generate_id('Users', 'UserID'), 'Name': data.get('name', 'Staff'), 'Identifier': data.get('identifier'),
            'Password': data.get('password'), 'Role': target_role, 'Status': 'Approved', 'SupervisorID': viewer_id,
            'GroupID': '', 'Mobile': data.get('mobile', '')
        })
        return jsonify({"message": f"{target_role} created"}), 201
    
    # GET: Return supervisors in hierarchy
    all_users = db.fetch_all('Users')
    viewer = next((u for u in all_users if str(u['UserID']) == str(viewer_id)), None)
    if viewer_role in ['SuperAdmin', 'Admin']:
        if viewer and viewer['Role'] != 'SuperAdmin' and viewer['Role'] != 'Admin':
            subs = db.get_all_subordinates_recursive(viewer_id)
            target_users = [u for u in all_users if str(u['UserID']) in subs and u['Role'] == 'Intern']
        else:
            target_users = [u for u in all_users if u['Role'] == 'Intern']
    else:
        target_users = [u for u in all_users if u['Role'] == 'Intern']
        
    return jsonify([{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier'], "role": u['Role']} for u in target_users]), 200

@app.route('/api/admin/users', methods=['GET'])
def get_all_users_admin():
    viewer_role = request.args.get('role')
    viewer_id = request.args.get('user_id')
    if ROLE_RANKS.get(viewer_role, 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    
    users = db.fetch_all('Users')
    memberships = db.fetch_all('GroupMembers')
    groups = {g['GroupID']: g['GroupName'] for g in db.fetch_all('Groups')}
    
    out = []
    for u in users:
        # Get Group Names
        u_groups = [groups[m['GroupID']] for m in memberships if str(m['InternID']) == str(u['UserID']) and m['GroupID'] in groups]
        # Get Supervisor Name
        sup = next((s for s in users if str(s['UserID']) == str(u.get('SupervisorID', ''))), None)
        
        out.append({
            "id": str(u['UserID']),
            "name": str(u['Name']),
            "identifier": str(u['Identifier']),
            "role": str(u['Role']),
            "status": str(u['Status']),
            "supervisor": sup['Name'] if sup else "None",
            "supervisor_id": str(u.get('SupervisorID', '')),
            "groups": ", ".join(u_groups)
        })
    return jsonify(out), 200

@app.route('/api/admin/roster', methods=['GET'])
def get_roster():
    # Keep roster for backward compat or specific needs
    viewer_role = request.args.get('role')
    viewer_id = request.args.get('user_id')
    if ROLE_RANKS.get(viewer_role, 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    
    all_users = db.fetch_all('Users')
    sups = [{'id': u['UserID'], 'name': u['Name'], 'role': u['Role']} for u in all_users if ROLE_RANKS.get(u['Role'], 0) > 0]
    groups = [{'id': g['GroupID'], 'name': g['GroupName']} for g in db.fetch_all('Groups')]
    
    return jsonify({"supervisors": sups, "groups": groups}), 200

# === 3. Reports & Analytics ===
@app.route('/api/admin/reports', methods=['GET'])
def get_reports():
    viewer_role = request.args.get('role')
    viewer_id = request.args.get('user_id')
    target_intern_id = request.args.get('intern_id') 
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')

    if ROLE_RANKS.get(viewer_role, -1) == -1: return jsonify({"error": "Unauthorized"}), 403
    
    # Data Fetching
    all_users = db.fetch_all('Users')
    
    # 1. Determine Scope
    if viewer_role in ['SuperAdmin', 'Admin']:
        scope_ids = [str(u['UserID']) for u in all_users]
    elif viewer_role in ['Intern', 'Employee']:
        scope_ids = [str(viewer_id)]
    else:
        # Manager
        subs = db.get_all_subordinates_recursive(viewer_id)
        scope_ids = [str(viewer_id)] + subs

    interns = [u for u in all_users if u['Role'] in ['Intern', 'Employee'] and u['Status'] == 'Approved' and str(u['UserID']) in scope_ids]
    intern_ids = [str(i['UserID']) for i in interns]
    supervisors = [u for u in all_users if ROLE_RANKS.get(u['Role'], 0) > 0 and str(u['UserID']) in scope_ids]
    
    # If drilling down, verify target is in scope
    if target_intern_id and str(target_intern_id) not in scope_ids:
        return jsonify({"error": "Access Denied to this user"}), 403

    attendance_logs = db.fetch_all('AttendanceLogs')
    task_logs = db.fetch_all('TaskLogs')
    task_assignments = db.fetch_all('TaskAssignment')
    leaves = db.fetch_all('Leaves')

    # NEW: Supervisor Metrics for those in scope
    sup_metrics = []
    for s in supervisors:
        s_id = str(s['UserID'])
        s_interns = [u for u in all_users if str(u.get('SupervisorID')) == s_id]
        s_works = 0
        s_pending = 0
        for i in s_interns:
            s_works += len([a for a in task_assignments if str(a['AssignedTo']) == str(i['UserID']) and a['Status'] == 'Completed'])
            s_pending += len([a for a in task_assignments if str(a['AssignedTo']) == str(i['UserID']) and a['Status'] != 'Completed'])
        sup_metrics.append({"name": s['Name'], "role": s['Role'], "intern_count": len(s_interns), "works_completed": s_works, "pending_works": s_pending})

    report = {
        "total_interns": len(interns),
        "total_supervisors": len(supervisors),
        "supervisor_breakdown": sup_metrics,
        "working_days": 0,
        "total_hours": 0,
        "break_hours": 0,
        "total_leaves": 0,
        "intern_list": []
    }

    def in_range(ts):
        if not ts: return True
        dt = ts.split(' ')[0]
        if start_date and dt < start_date: return False
        if end_date and dt > end_date: return False
        return True

    # 1. Attendance Metrics
    filtered_attendance = [l for l in attendance_logs if str(l['UserID']) in intern_ids and in_range(l['Timestamp'])]
    unique_working_days = set()
    user_attendance_map = {}

    for l in filtered_attendance:
        uid = str(l['UserID'])
        date = l['Timestamp'].split(' ')[0]
        unique_working_days.add(f"{uid}-{date}")
        if uid not in user_attendance_map: user_attendance_map[uid] = []
        user_attendance_map[uid].append(l)

    report["working_days"] = len(unique_working_days)

    # Calculate Hours (Aggregated for all interns or specific one)
    for uid in intern_ids:
        u_logs = sorted(user_attendance_map.get(uid, []), key=lambda x: x['Timestamp'])
        u_worked_sec = 0
        u_break_sec = 0
        
        day_sessions = {}
        for l in u_logs:
            d = l['Timestamp'].split(' ')[0]
            if d not in day_sessions: day_sessions[d] = []
            day_sessions[d].append(l)
        
        for d, logs in day_sessions.items():
            start_time = None
            break_start = None
            for l in logs:
                if l['Action'] == 'Clock In': start_time = l['Timestamp']
                elif l['Action'] == 'Start Break': break_start = l['Timestamp']
                elif l['Action'] == 'End Break' and break_start:
                    u_break_sec += calculate_duration(break_start, l['Timestamp'])
                    break_start = None
                elif l['Action'] == 'Clock Out' and start_time:
                    u_worked_sec += calculate_duration(start_time, l['Timestamp'])
                    start_time = None
        
        report["total_hours"] += u_worked_sec
        report["break_hours"] += u_break_sec
        
        # Intern List Item (Individual Metrics)
        u_tasks = [a for a in task_assignments if str(a['AssignedTo']) == uid and a['Status'] == 'Completed']
        u_leaves = len([l for l in leaves if str(l['UserID']) == uid and in_range(l['Date']) and l['Status'] == 'Approved'])
        u_days = len(set(l['Timestamp'].split(' ')[0] for l in user_attendance_map.get(uid, [])))
        
        intern_info = next(i for i in interns if str(i['UserID']) == uid)
        report["intern_list"].append({
            "id": uid, 
            "name": intern_info['Name'], 
            "working_days": u_days,
            "worked_hrs": round(u_worked_sec / 3600, 1), 
            "break_hrs": round(u_break_sec / 3600, 1),
            "total_hrs": round((u_worked_sec + u_break_sec) / 3600, 1),
            "leaves": u_leaves,
            "tasks_done": len(u_tasks)
        })

    # 2. Leaves
    report["total_leaves"] = len([l for l in leaves if str(l['UserID']) in intern_ids and in_range(l['Date']) and l['Status'] == 'Approved'])

    # 3. Drilldown Logic (Improved for Popup)
    if target_intern_id:
        drill = []
        u_logs = sorted(user_attendance_map.get(target_intern_id, []), key=lambda x: x['Timestamp'])
        day_sessions = {}
        
        # Group attendance by day
        for l in u_logs:
            d = l['Timestamp'].split(' ')[0]
            if d not in day_sessions: day_sessions[d] = {"work_sec": 0, "break_sec": 0, "logs": []}
            day_sessions[d]["logs"].append(l)

        for d, data in day_sessions.items():
            s_time, b_start = None, None
            for l in data["logs"]:
                if l['Action'] == 'Clock In': s_time = l['Timestamp']
                elif l['Action'] == 'Start Break': b_start = l['Timestamp']
                elif l['Action'] == 'End Break' and b_start:
                    data["break_sec"] += calculate_duration(b_start, l['Timestamp'])
                    b_start = None
                elif l['Action'] == 'Clock Out' and s_time:
                    data["work_sec"] += calculate_duration(s_time, l['Timestamp'])
                    s_time = None
            
            # Tasks on this day
            day_tasks = []
            u_assignments = [a for a in task_assignments if str(a['AssignedTo']) == target_intern_id]
            for a in u_assignments:
                # Check if task has any activity logs on this day
                t_logs = [tl for tl in task_logs if str(tl['TaskID']) == str(a['TaskID']) and str(tl['UserID']) == target_intern_id and tl['Timestamp'].startswith(d)]
                if t_logs:
                    tm = db.fetch_one('TaskMaster', 'TaskID', str(a['TaskID']))
                    dur = sum(int(tl.get('Duration', 0)) for tl in t_logs)
                    day_tasks.append({"title": tm['TaskName'], "duration": round(dur / 3600, 2)})

            drill.append({
                "date": d,
                "work_hrs": round(data["work_sec"] / 3600, 2),
                "break_hrs": round(data["break_sec"] / 3600, 2),
                "total_hrs": round((data["work_sec"] + data["break_sec"]) / 3600, 2),
                "tasks": day_tasks
            })
        
        # Sort Ascending by Date
        report["drilldown"] = sorted(drill, key=lambda x: x['date'])

    return jsonify(report), 200

# === 4. Group & Task Management ===
@app.route('/api/tasks/create', methods=['POST'])
def create_task():
    data = request.get_json()
    creator_id = data.get('creator_id')
    task_id = db.generate_id('TaskMaster', 'TaskID')
    db.insert_row('TaskMaster', {
        'TaskID': task_id, 
        'TaskName': data.get('title'), 
        'Description': data.get('description', ''), 
        'ExpectedTime': data.get('expected_time', ''),
        'TaskType': data.get('task_type', 'Regular'),
        'Notes': '',
        'Subtasks': '[]'
    })
    
    target_user_id = data.get('target_user_id')
    target_group_id = data.get('target_group_id')
    target_supervisor_id = data.get('target_supervisor_id')
    
    intern_ids = []
    if target_user_id:
        intern_ids = [target_user_id]
    elif target_group_id:
        intern_ids = [m['InternID'] for m in db.fetch_many('GroupMembers', 'GroupID', target_group_id)]
    elif target_supervisor_id:
        intern_ids = [u['UserID'] for u in db.fetch_many('Users', 'SupervisorID', target_supervisor_id)]
    
    for i_id in intern_ids:
        db.insert_row('TaskAssignment', {
            'AssignmentID': db.generate_id('TaskAssignment', 'AssignmentID'), 
            'TaskID': task_id, 
            'AssignedTo': i_id, 
            'AssignedBy': creator_id, 
            'Deadline': data.get('deadline', ''), 
            'Status': 'Pending'
        })
    return jsonify({"message": "Task created and assigned"}), 201

@app.route('/api/tasks/<task_id>/details', methods=['PUT'])
def update_task_details(task_id):
    data = request.get_json()
    upd = {}
    if 'notes' in data: upd['Notes'] = data['notes']
    if 'subtasks' in data: upd['Subtasks'] = data['subtasks'] # Expecting JSON string or list
    if 'task_type' in data: upd['TaskType'] = data['task_type']
    
    if db.update_row('TaskMaster', 'TaskID', task_id, upd):
        return jsonify({"message": "Updated"}), 200
    return jsonify({"error": "Task not found"}), 404

@app.route('/api/supervisor/groups', methods=['GET'])
def get_supervisor_groups():
    sid = request.args.get('supervisor_id')
    groups = db.fetch_all('Groups')
    if sid:
        # Filter groups where this supervisor is assigned or has members (simplified for now)
        return jsonify([g for g in groups]), 200 # Usually you'd filter by permission, but Super Admin needs all.
    return jsonify(groups), 200

@app.route('/api/supervisor/groups/<group_id>/members', methods=['POST'])
def add_group_members(group_id):
    for i_id in request.get_json().get('intern_ids', []):
        if not next((m for m in db.fetch_many('GroupMembers', 'GroupID', group_id) if str(m['InternID']) == str(i_id)), None):
            db.insert_row('GroupMembers', {'GroupID': group_id, 'InternID': i_id})

@app.route('/api/supervisor/my-interns', methods=['GET'])
def get_my_interns():
    interns = [{"id": u['UserID'], "identifier": u['Identifier']} for u in db.fetch_many('Users', 'SupervisorID', request.args.get('supervisor_id')) if u['Status'] == 'Approved']
    return jsonify(interns), 200

# === 4. Attendance & Breaks ===
def get_running_task(user_id):
    running = [l for l in db.fetch_all('TaskLogs') if str(l['UserID']) == str(user_id) and l['Status'] == 'Running']
    return running[-1] if running else None

def calculate_duration(start_time_str, end_time_str):
    if not start_time_str or not end_time_str: return 0
    try: return int((datetime.strptime(end_time_str, "%Y-%m-%d %H:%M:%S") - datetime.strptime(start_time_str, "%Y-%m-%d %H:%M:%S")).total_seconds())
    except: return 0

@app.route('/api/attendance/log', methods=['POST'])
def log_attendance():
    data = request.get_json()
    user_id = data.get('user_id')
    action = data.get('action') 
    timestamp = current_time()
    lat = data.get('lat')
    lng = data.get('lng')
    
    is_off_site = "No"
    distance = 0
    if lat and lng:
        distance = calculate_distance(lat, lng, OFFICE_COORDS['lat'], OFFICE_COORDS['lng'])
        if distance > GEOFENCE_RADIUS:
            is_off_site = "Yes"

    db.insert_row('AttendanceLogs', {
        'LogID': db.generate_id('AttendanceLogs', 'LogID'), 
        'UserID': user_id, 
        'Action': action, 
        'Timestamp': timestamp, 
        'Latitude': lat or '', 
        'Longitude': lng or '',
        'IsOffSite': is_off_site
    })
    
    running_task_log = get_running_task(user_id)
    if action == 'break_start' and running_task_log:
        db.update_row('TaskLogs', 'LogID', running_task_log['LogID'], {'EndTime': timestamp, 'Duration': calculate_duration(running_task_log['StartTime'], timestamp), 'Status': 'Paused'})
        db.update_row('TaskAssignment', 'TaskID', running_task_log['TaskID'], {'Status': 'Paused'})
    elif action == 'break_end':
        paused_logs = [l for l in db.fetch_many('TaskLogs', 'UserID', user_id) if l['Status'] == 'Paused']
        if paused_logs:
            last_paused = paused_logs[-1]
            db.insert_row('TaskLogs', {'LogID': db.generate_id('TaskLogs', 'LogID'), 'TaskID': last_paused['TaskID'], 'UserID': user_id, 'StartTime': timestamp, 'EndTime': '', 'Duration': 0, 'Status': 'Running', 'AttemptNo': last_paused['AttemptNo']})
            db.update_row('TaskAssignment', 'TaskID', last_paused['TaskID'], {'Status': 'Running'})
    elif action == 'clock_out' and running_task_log:
        db.update_row('TaskLogs', 'LogID', running_task_log['LogID'], {'EndTime': timestamp, 'Duration': calculate_duration(running_task_log['StartTime'], timestamp), 'Status': 'Paused'})
        db.update_row('TaskAssignment', 'TaskID', running_task_log['TaskID'], {'Status': 'Paused'})
    return jsonify({"message": f"Successfully logged {action}"}), 201

@app.route('/api/attendance/history', methods=['GET'])
def get_attendance():
    logs = db.fetch_many('AttendanceLogs', 'UserID', request.args.get('user_id'))
    out = [{"timestamp": l['Timestamp'], "action": l['Action'], "lat": float(l['Latitude']) if l['Latitude'] else None, "lng": float(l['Longitude']) if l['Longitude'] else None} for l in logs]
    out.sort(key=lambda x: x['timestamp'], reverse=True)
    return jsonify(out), 200

# === 4.5 Leave Management ===
@app.route('/api/intern/leaves', methods=['GET', 'POST'])
def handle_intern_leaves():
    if request.method == 'POST':
        data = request.get_json()
        db.insert_row('Leaves', {
            'LeaveID': db.generate_id('Leaves', 'LeaveID'),
            'UserID': data.get('user_id'),
            'Date': data.get('date'),
            'Reason': data.get('reason'),
            'Status': 'Pending',
            'Timestamp': current_time()
        })
        return jsonify({"message": "Leave application submitted"}), 201
    else:
        user_id = request.args.get('user_id')
        leaves = db.fetch_many('Leaves', 'UserID', user_id)
        leaves.sort(key=lambda x: x['Date'], reverse=True)
        return jsonify(leaves), 200

@app.route('/api/admin/leaves', methods=['GET'])
def get_admin_leaves():
    leaves = db.fetch_all('Leaves')
    # Join with user names for better UI
    out = []
    for l in leaves:
        u = db.fetch_one('Users', 'UserID', l['UserID'])
        l['UserName'] = u['Name'] if u else 'Unknown'
        out.append(l)
    out.sort(key=lambda x: x['Date'], reverse=True)
    return jsonify(out), 200

@app.route('/api/admin/leaves/<leave_id>/approve', methods=['POST'])
def approve_leave(leave_id):
    data = request.get_json()
    db.update_row('Leaves', 'LeaveID', leave_id, {'Status': data.get('status', 'Approved')})
    return jsonify({"message": f"Leave {data.get('status', 'Approved')}"}), 200

# === 5. Task Management System ===
@app.route('/api/supervisor/tasks', methods=['POST'])
def assign_task():
    data = request.get_json()
    task_id = data.get('task_id')
    t_type = data.get('type', 'Task')
    if t_type == 'Regular': t_type = 'Task'

    if not task_id:
        task_id = db.generate_id('TaskMaster', 'TaskID')
        db.insert_row('TaskMaster', {
            'TaskID': task_id, 
            'TaskName': data.get('title'), 
            'Description': data.get('description', ''), 
            'TaskType': t_type,
            'ExpectedTime': '',
            'Notes': '',
            'Subtasks': '[]'
        })
    
    intern_ids = [m['InternID'] for m in db.fetch_many('GroupMembers', 'GroupID', data.get('group_id'))] if data.get('group_id') else [data.get('user_id')] if data.get('user_id') else []
    for i_id in intern_ids:
        db.insert_row('TaskAssignment', {'AssignmentID': db.generate_id('TaskAssignment', 'AssignmentID'), 'TaskID': task_id, 'AssignedTo': i_id, 'AssignedBy': data.get('supervisor_id'), 'Deadline': data.get('deadline', ''), 'Status': 'Pending'})
    return jsonify({"message": f"Task assigned"}), 201

@app.route('/api/intern/tasks', methods=['GET'])
def get_intern_tasks():
    intern_id = request.args.get('intern_id')
    status_filter = request.args.get('status')
    type_filter = request.args.get('type')
    date_range = request.args.get('range') # '5days'
    
    # Filter and Segment Tasks
    today_str = datetime.now().strftime("%Y-%m-%d")
    next_3_days = [(datetime.now() + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(1, 4)]
    
    out = {"today": [], "upcoming": [], "previous": []}
    
    tasks = db.fetch_many('TaskAssignment', 'AssignedTo', intern_id)
    for a in tasks:
        tm = db.fetch_one('TaskMaster', 'TaskID', str(a.get('TaskID', '')))
        if not tm: continue
        
        t_type = tm.get('TaskType', 'Task')
        deadline = a.get('Deadline', '')
        status = a.get('Status', 'Pending')
        
        task_data = {
            "id": str(a['TaskID']), 
            "assignment_id": str(a['AssignmentID']),
            "title": str(tm['TaskName']), 
            "status": status, 
            "deadline": deadline, 
            "type": t_type,
            "description": str(tm.get('Description', '')),
            "notes": str(tm.get('Notes', '')),
            "subtasks": str(tm.get('Subtasks', '[]')),
            "is_rework": a.get('IsRework', 'No') == 'Yes'
        }
        
        if status == 'Completed':
            out["previous"].append(task_data)
        elif deadline == today_str:
            out["today"].append(task_data)
        elif deadline in next_3_days:
            out["upcoming"].append(task_data)
        elif not deadline:
            out["today"].append(task_data) # Default to today if no deadline
        else:
            # Older pending tasks or far future
            if deadline < today_str: out["today"].append(task_data) # Overdue
            else: out["upcoming"].append(task_data)

    return jsonify(out), 200

@app.route('/api/intern/tasks/<task_id>/status', methods=['POST'])
def update_task_status(task_id):
    data = request.get_json()
    intern_id, status, timestamp = data.get('intern_id'), data.get('status'), current_time()
    
    if status == 'Running' and get_running_task(intern_id) and str(get_running_task(intern_id)['TaskID']) != str(task_id): return jsonify({"error": "Already running task"}), 400
    if status in ['Paused', 'Completed'] and get_running_task(intern_id) and str(get_running_task(intern_id)['TaskID']) == str(task_id):
        log = get_running_task(intern_id)
        db.update_row('TaskLogs', 'LogID', log['LogID'], {'EndTime': timestamp, 'Duration': calculate_duration(log['StartTime'], timestamp), 'Status': status})
    if status == 'Running' and not get_running_task(intern_id):
        db.insert_row('TaskLogs', {'LogID': db.generate_id('TaskLogs', 'LogID'), 'TaskID': task_id, 'UserID': intern_id, 'StartTime': timestamp, 'EndTime': '', 'Duration': 0, 'Status': 'Running', 'AttemptNo': db.get_next_attempt(task_id, intern_id)})
    db.update_row('TaskAssignment', 'TaskID', task_id, {'Status': status})
    return jsonify({"message": f"Task {status}"}), 200

@app.route('/api/intern/tasks/<task_id>/logs', methods=['GET'])
def get_task_logs(task_id):
    return jsonify({"total_seconds": sum(int(l.get('Duration', 0)) for l in db.fetch_all('TaskLogs') if str(l['TaskID']) == str(task_id) and str(l['UserID']) == str(request.args.get('intern_id')) and l.get('Duration'))}), 200

# === 6. Leaves System ===
@app.route('/api/leaves/apply', methods=['POST'])
def apply_leave():
    db.insert_row('Leaves', {'LeaveID': db.generate_id('Leaves', 'LeaveID'), 'UserID': request.get_json().get('user_id'), 'Date': request.get_json().get('date'), 'Reason': request.get_json().get('reason'), 'Status': 'Pending'})
    return jsonify({"message": "Leave submitted"}), 201

@app.route('/api/leaves/history', methods=['GET'])
def get_leaves():
    uid = request.args.get('user_id')
    role = request.args.get('role')
    
    # Management roles check (using Rank >= 1)
    if ROLE_RANKS.get(role, 0) >= 1:
        all_leaves = db.fetch_all('Leaves')
        all_users = db.fetch_all('Users')
        out = []
        for l in all_leaves:
            user = next((u for u in all_users if str(u['UserID']) == str(l['UserID'])), None)
            if not user: continue
            # If Supervisor/Manager/TeamLead, filter by subordination if applicable
            if role in ['Supervisor', 'Manager', 'Team Lead'] and str(user.get('SupervisorID')) != str(uid): continue
            out.append({"id": l['LeaveID'], "user_name": user['Name'], "date": l['Date'], "status": l['Status'], "reason": l['Reason']})
        return jsonify(out), 200
        
    return jsonify([ {"date": l['Date'], "status": l['Status'], "reason": l['Reason']} for l in db.fetch_many('Leaves', 'UserID', uid) ]), 200

@app.route('/api/leaves/<leave_id>/status', methods=['POST'])
def update_leave_status(leave_id):
    data = request.get_json()
    if ROLE_RANKS.get(data.get('role'), 0) < 1: return jsonify({"error": "Unauthorized"}), 403
    if db.update_row('Leaves', 'LeaveID', leave_id, {'Status': data.get('status')}):
        return jsonify({"message": "Leave updated"}), 200
    return jsonify({"error": "Not found"}), 404

# === 7. Files Management ===
@app.route('/api/files', methods=['GET'])
def get_files():
    user_id = request.args.get('user_id')
    files = db.fetch_many('Files', 'UserID', user_id)
    return jsonify(files), 200

@app.route('/api/files/upload', methods=['POST'])
def upload_file_api():
    if 'file' not in request.files: return jsonify({"error": "No file"}), 400
    file = request.files['file']
    user_id = request.form.get('user_id')
    task_id = request.form.get('task_id', '')
    if not user_id: return jsonify({"error": "user_id required"}), 400
    
    link = db.upload_file_to_drive(file, file.filename, user_id, task_id)
    return jsonify({"message": "File uploaded", "link": link}), 201

# === 8. Calendar API ===
@app.route('/api/tasks/<task_id>/schedule', methods=['PUT'])
def schedule_task(task_id):
    data = request.get_json()
    if db.update_row('TaskAssignment', 'TaskID', task_id, {'Deadline': data.get('date'), 'TimeSlot': data.get('time')}):
        return jsonify({"message": "Task scheduled"}), 200
    return jsonify({"error": "Failed to schedule task"}), 500


@app.route('/api/calendar', methods=['GET'])
def get_calendar():
    user_id = request.args.get('user_id')
    date_filter = request.args.get('date') # Single date YYYY-MM-DD
    start_filter = request.args.get('start_date') # YYYY-MM-DD
    end_filter = request.args.get('end_date') # YYYY-MM-DD
    
    tasks = db.fetch_many('TaskAssignment', 'AssignedTo', user_id)
    leaves = db.fetch_many('Leaves', 'UserID', user_id)
    events = []
    
    for t in tasks:
        tm = db.fetch_one('TaskMaster', 'TaskID', str(t['TaskID']))
        if tm:
            deadline_date = t.get('Deadline', 'N/A')
            
            # Filtering Logic
            if date_filter and not deadline_date.startswith(date_filter): continue
            if start_filter and deadline_date < start_filter: continue
            if end_filter and deadline_date > end_filter: continue
            
            events.append({
                "id": t['AssignmentID'],
                "title": tm['TaskName'], 
                "date": deadline_date, 
                "time": tm.get('ExpectedTime', t.get('TimeSlot', '')), 
                "type": tm.get('TaskType', 'Task'),
                "status": t.get('Status', 'Pending')
            })
    
    for l in leaves:
        if date_filter and not l['Date'].startswith(date_filter): continue
        if start_filter and l['Date'] < start_filter: continue
        if end_filter and l['Date'] > end_filter: continue
        
        events.append({
            "id": l['LeaveID'],
            "title": f"Leave ({l['Status']})", 
            "date": l['Date'], 
            "type": "Leave",
            "status": l['Status']
        })
        
    return jsonify(events), 200

# === 9. Chat (Messaging) ===
@app.route('/api/chat/contacts', methods=['GET'])
def get_chat_contacts():
    user_id = request.args.get('user_id')
    user = db.fetch_one('Users', 'UserID', user_id)
    if not user: return jsonify([]), 404
    
    contacts_map = {}
    all_users = db.fetch_all('Users')
    
    # Management sees everyone, Interns see Hierarchy
    if ROLE_RANKS.get(user['Role'], 0) >= 2: # Manager/CEO/Admin
        for u in all_users:
            if str(u['UserID']) == str(user_id): continue
            contacts_map[str(u['UserID'])] = {"id": u['UserID'], "name": u['Name'], "role": u['Role'], "type": "user", "avatar": u['Name'][:2].upper()}
    else:
        # 1. Immediate Supervisor
        if user.get('SupervisorID'):
            sup = next((u for u in all_users if str(u['UserID']) == str(user['SupervisorID'])), None)
            if sup: contacts_map[str(sup['UserID'])] = {"id": sup['UserID'], "name": sup['Name'], "role": sup['Role'], "type": "user", "avatar": sup['Name'][:2].upper()}
        # 2. Direct Reports
        reports = [u for u in all_users if str(u.get('SupervisorID')) == str(user_id)]
        for r in reports: contacts_map[str(r['UserID'])] = {"id": r['UserID'], "name": r['Name'], "role": r['Role'], "type": "user", "avatar": r['Name'][:2].upper()}
        # 3. Peers
        if user.get('SupervisorID'):
            peers = [u for u in all_users if str(u.get('SupervisorID')) == str(user['SupervisorID']) and str(u['UserID']) != str(user_id)]
            for p in peers: contacts_map[str(p['UserID'])] = {"id": p['UserID'], "name": p['Name'], "role": p['Role'], "type": "user", "avatar": p['Name'][:2].upper()}

    contacts = list(contacts_map.values())
    
    # Groups
    groups = []
    if ROLE_RANKS.get(user['Role'], 0) >= 2:
        groups = db.fetch_all('Groups')
    else:
        memberships = db.fetch_many('GroupMembers', 'InternID', user_id)
        for m in memberships:
            g = db.fetch_one('Groups', 'GroupID', m['GroupID'])
            if g: groups.append(g)
            
    for g in groups:
        contacts.append({"id": f"g{g['GroupID']}", "name": g['Name'], "type": "group", "avatar": g['Name'][:2].upper()})
    
    return jsonify(contacts), 200

@app.route('/api/chat/messages', methods=['GET', 'POST'])
def chat_messages():
    if request.method == 'POST':
        data = request.get_json()
        db.insert_row('Messages', {
            'MessageID': db.generate_id('Messages', 'MessageID'),
            'SenderID': str(data.get('sender_id')),
            'ReceiverID': str(data.get('receiver_id', '')),
            'GroupID': str(data.get('group_id', '')).replace('g',''),
            'Message': data.get('text'),
            'Timestamp': current_time()
        })
        return jsonify({"message": "Sent"}), 201
    
    sid = str(request.args.get('user_id'))
    rid = str(request.args.get('other_id', ''))
    gid = str(request.args.get('group_id', '')).replace('g','')
    all_msgs = db.fetch_all('Messages')
    all_users = db.fetch_all('Users')
    user_names = {str(u['UserID']): u['Name'] for u in all_users}

    if gid:
        filtered = [m for m in all_msgs if str(m.get('GroupID')) == gid]
    else:
        filtered = [m for m in all_msgs if (str(m.get('SenderID')) == sid and str(m.get('ReceiverID')) == rid) or (str(m.get('SenderID')) == rid and str(m.get('ReceiverID')) == sid)]
    
    for m in filtered:
        m['SenderName'] = user_names.get(str(m.get('SenderID')), 'Unknown')

    return jsonify(filtered), 200

# === 10. Notifications ===
@app.route('/api/notifications', methods=['GET', 'POST'])
def manage_notifications():
    if request.method == 'POST':
        data = request.get_json()
        db.insert_row('Notifications', {
            'NotificationID': db.generate_id('Notifications', 'NotificationID'),
            'Title': data.get('title'), 'Message': data.get('message'),
            'Type': data.get('type', 'Alert'), 
            'TargetRole': data.get('role', 'All'),
            'TargetGroup': data.get('group_id', ''),
            'TargetSupervisorID': data.get('supervisor_id', ''),
            'CreatedBy': data.get('user_id'), 'Timestamp': current_time()
        })
        return jsonify({"message": "Notification broadcasted"}), 201
    
    user_id = request.args.get('user_id')
    user = db.fetch_one('Users', 'UserID', user_id)
    all_notifs = db.fetch_all('Notifications')
    
    if not user: return jsonify(all_notifs[::-1]), 200
    
    # Filter notifications based on target
    filtered = []
    for n in all_notifs:
        if n['TargetRole'] == 'All' or n['TargetRole'] == user['Role']:
            if n['TargetGroup'] and n['TargetGroup'] != '':
                # Check if user is in group
                if not next((m for m in db.fetch_many('GroupMembers', 'GroupID', n['TargetGroup']) if str(m['InternID']) == str(user_id)), None):
                    continue
            if n['TargetSupervisorID'] and n['TargetSupervisorID'] != '':
                if str(user.get('SupervisorID')) != str(n['TargetSupervisorID']):
                    continue
            filtered.append(n)
            
    return jsonify(filtered[::-1]), 200

if __name__ == '__main__':
    # Port Fallback Logic
    primary_port = int(os.environ.get("PORT", 3000))
    ports = [primary_port, 8080, 8000]
    started = False
    
    for p in ports:
        if started: break
        try:
            # Shift to Universal Interface (0.0.0.0) for both IPv4/IPv6 compatibility
            print(f"🚀 Launching Server: http://0.0.0.0:{p}")
            app.run(debug=True, host='0.0.0.0', port=p, use_reloader=False)
            started = True
        except Exception as e:
            error_msg = f"❌ Port {p} failed: {e}\n"
            print(error_msg)
            with open("app_startup.log", "a") as f:
                f.write(f"[{datetime.now()}] {error_msg}\n")
    
    if not started:
        print("🛑 CRITICAL: Could not bind to any standard port.")
